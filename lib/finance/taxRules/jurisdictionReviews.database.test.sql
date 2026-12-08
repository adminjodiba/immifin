-- Run only on a separately authorized disposable database with migration 032 applied.
-- Every row below is synthetic and the transaction is rolled back.
begin;

do $$
declare
  ruleset_id constant uuid := '11111111-1111-4111-8111-111111111111';
  candidate_hash constant text := repeat('a', 64);
  evidence_hash constant text := repeat('b', 64);
  artifact_id constant text := 'synthetic-artifact';
  artifact_path constant text := 'fixtures/synthetic.json';
  recorder constant text := 'synthetic-admin';
  review public.finance_tax_ruleset_jurisdiction_reviews%rowtype;
  caller text;
  attempt record;
begin
  foreach caller in array array['anon', 'authenticated', 'service_role'] loop
    if has_table_privilege(caller, 'public.finance_tax_ruleset_jurisdiction_reviews', 'INSERT, UPDATE, DELETE, TRUNCATE, SELECT')
      or has_function_privilege(caller, 'public.append_finance_jurisdiction_review(uuid,text,text,text,text,text,text,uuid,text,text)', 'EXECUTE') <> (caller = 'service_role')
      or has_function_privilege(caller, 'public.list_finance_jurisdiction_reviews(uuid,text,integer)', 'EXECUTE') <> (caller = 'service_role')
    then raise exception 'Unexpected privileges for %', caller; end if;
  end loop;

  -- Confirm RLS is enabled with zero direct table policies (fail-closed).
  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'finance_tax_ruleset_jurisdiction_reviews' and c.relrowsecurity = true
  ) or exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'finance_tax_ruleset_jurisdiction_reviews'
  ) then
    raise exception 'RLS must be enabled with zero direct policies on finance_tax_ruleset_jurisdiction_reviews';
  end if;

  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256, validation_report
  ) values (
    ruleset_id, 'synthetic-review-fixture', 'synthetic-review-fixture', 2099, '2099.1', 2,
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'GA', 'taxYear', 2099, 'evidencePacketSha256', evidence_hash))),
    candidate_hash, '[]', 'synthetic.json', repeat('c', 64), '{}'
  );

  review := public.append_finance_jurisdiction_review(ruleset_id, 'GA', candidate_hash, artifact_id, artifact_path, evidence_hash, 'PENDING', null, recorder, 'Requested');
  if review.event_number <> 1 or review.tax_year <> 2099 or review.ruleset_version <> '2099.1' then
    raise exception 'Pending event lost its immutable binding';
  end if;

  for attempt in select * from (values
    ('GA', candidate_hash, evidence_hash, 'PENDING', null::uuid, 'JURISDICTION_REVIEW_STALE_HEAD'),
    ('GA', candidate_hash, evidence_hash, 'PENDING', review.id, 'JURISDICTION_REVIEW_INVALID_TRANSITION'),
    ('GA', repeat('e', 64), evidence_hash, 'REJECTED', review.id, 'JURISDICTION_REVIEW_LINEAGE_MISMATCH'),
    ('GA', candidate_hash, repeat('e', 64), 'REJECTED', review.id, 'JURISDICTION_REVIEW_LINEAGE_MISMATCH'),
    ('NC', candidate_hash, evidence_hash, 'PENDING', null::uuid, 'JURISDICTION_REVIEW_LINEAGE_MISMATCH'),
    ('GA', candidate_hash, evidence_hash, 'APPROVED', review.id, 'JURISDICTION_REVIEW_VERIFIER_UNAVAILABLE'),
    ('GA', candidate_hash, evidence_hash, 'REVOKED', review.id, 'JURISDICTION_REVIEW_INVALID_TRANSITION')
  ) as cases(jurisdiction, canonical, evidence, decision, predecessor, expected)
  loop
    begin
      perform public.append_finance_jurisdiction_review(ruleset_id, attempt.jurisdiction, attempt.canonical, artifact_id, artifact_path, attempt.evidence, attempt.decision, attempt.predecessor, recorder, 'Fixture');
      raise exception 'Denied event succeeded';
    exception when raise_exception then
      if sqlerrm <> attempt.expected then raise; end if;
    end;
  end loop;

  review := public.append_finance_jurisdiction_review(ruleset_id, 'GA', candidate_hash, artifact_id, artifact_path, evidence_hash, 'REJECTED', review.id, recorder, 'Administrative rejection');
  review := public.append_finance_jurisdiction_review(ruleset_id, 'GA', candidate_hash, artifact_id, artifact_path, evidence_hash, 'PENDING', review.id, recorder, 'Resubmitted');
  if review.event_number <> 3 or not public.finance_jurisdiction_review_transition_allowed('PENDING', 'APPROVED', 'imported') then
    raise exception 'Resubmission or approval transition is incorrect';
  end if;

  -- The fixture owner seeds a hypothetical approval solely to test revocation.
  -- Neither the application nor service role may insert an approval.
  insert into public.finance_tax_ruleset_jurisdiction_reviews (
    tax_ruleset_id, jurisdiction, tax_year, canonical_ruleset_id, ruleset_version, canonical_sha256,
    evidence_artifact_id, evidence_artifact_path, evidence_sha256, event_number, decision,
    supersedes_id, recorded_by_clerk_user_id, reason, independent_reviewer_id,
    reviewer_decided_at, reviewer_proof_reference, reviewer_proof_sha256
  ) values (
    ruleset_id, 'GA', 2099, 'synthetic-review-fixture', '2099.1', candidate_hash,
    artifact_id, artifact_path, evidence_hash, 4, 'APPROVED', review.id, recorder, 'Synthetic fixture approval',
    'synthetic-independent-reviewer', now(), 'fixtures/synthetic-proof', repeat('d', 64)
  ) returning * into review;

  review := public.append_finance_jurisdiction_review(ruleset_id, 'GA', candidate_hash, null, null, null, 'REVOKED', review.id, recorder, 'Synthetic revocation');
  if review.event_number <> 5 or review.evidence_sha256 is distinct from evidence_hash
    or (select count(*) from public.list_finance_jurisdiction_reviews(ruleset_id, 'GA', 5)) <> 4 then
    raise exception 'Revocation did not preserve the decision history';
  end if;

  begin
    update public.finance_tax_ruleset_jurisdiction_reviews set reason = 'Tampered' where id = review.id;
    raise exception 'History update succeeded';
  exception when raise_exception then
    if sqlerrm <> 'JURISDICTION_REVIEW_APPEND_ONLY' then raise; end if;
  end;

  begin
    delete from public.finance_tax_ruleset_jurisdiction_reviews where id = review.id;
    raise exception 'History deletion succeeded';
  exception when raise_exception then
    if sqlerrm <> 'JURISDICTION_REVIEW_APPEND_ONLY' then raise; end if;
  end;

  begin
    truncate table public.finance_tax_ruleset_jurisdiction_reviews;
    raise exception 'History truncate succeeded';
  exception when raise_exception then
    if sqlerrm <> 'JURISDICTION_REVIEW_APPEND_ONLY' then raise; end if;
  end;

  -- Table-level uniqueness: reject duplicate root (event_number = 1) and competing successor (same supersedes_id).
  begin
    insert into public.finance_tax_ruleset_jurisdiction_reviews (
      tax_ruleset_id, jurisdiction, tax_year, canonical_ruleset_id, ruleset_version, canonical_sha256,
      evidence_artifact_id, evidence_artifact_path, evidence_sha256, event_number, decision,
      supersedes_id, recorded_by_clerk_user_id, reason
    ) values (
      ruleset_id, 'GA', 2099, 'synthetic-review-fixture', '2099.1', candidate_hash,
      artifact_id, artifact_path, evidence_hash, 1, 'PENDING', null, recorder, 'Duplicate root'
    );
    raise exception 'Duplicate root insert succeeded';
  exception when unique_violation then
    null;
  end;

  begin
    insert into public.finance_tax_ruleset_jurisdiction_reviews (
      tax_ruleset_id, jurisdiction, tax_year, canonical_ruleset_id, ruleset_version, canonical_sha256,
      evidence_artifact_id, evidence_artifact_path, evidence_sha256, event_number, decision,
      supersedes_id, recorded_by_clerk_user_id, reason
    ) values (
      ruleset_id, 'GA', 2099, 'synthetic-review-fixture', '2099.1', candidate_hash,
      artifact_id, artifact_path, evidence_hash, 6, 'PENDING', review.supersedes_id, recorder, 'Competing successor'
    );
    raise exception 'Competing successor insert succeeded';
  exception when unique_violation then
    null;
  end;

  -- Runtime role enforcement: anon/authenticated/service_role cannot directly read the table;
  -- anon/authenticated cannot invoke RPCs; service_role can invoke list RPC.
  foreach caller in array array['anon', 'authenticated', 'service_role'] loop
    begin
      execute format('set local role %I', caller);
      perform 1 from public.finance_tax_ruleset_jurisdiction_reviews limit 1;
      raise exception 'Direct table SELECT succeeded for %', caller;
    exception when insufficient_privilege then
      reset role;
    end;
  end loop;

  foreach caller in array array['anon', 'authenticated'] loop
    begin
      execute format('set local role %I', caller);
      perform * from public.list_finance_jurisdiction_reviews(ruleset_id, 'GA', null);
      raise exception 'list_finance_jurisdiction_reviews succeeded for %', caller;
    exception when insufficient_privilege then
      reset role;
    end;
    begin
      execute format('set local role %I', caller);
      perform public.append_finance_jurisdiction_review(ruleset_id, 'GA', candidate_hash, artifact_id, artifact_path, evidence_hash, 'PENDING', review.id, recorder, 'Denied');
      raise exception 'append_finance_jurisdiction_review succeeded for %', caller;
    exception when insufficient_privilege then
      reset role;
    end;
  end loop;

  set local role service_role;
  if (select count(*) from public.list_finance_jurisdiction_reviews(ruleset_id, 'GA', null)) <> 5 then
    reset role;
    raise exception 'service_role could not read review history via list RPC';
  end if;
  reset role;
end;
$$;

rollback;
