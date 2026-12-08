-- Run only on a separately authorized disposable database with migrations 032 and 033 applied.
-- Covers FIN-01-TAX-018B.2C: privilege restrictions, publication rejection & archive rollback,
-- partial authorization, transaction locking, and post-publication revocation ordering.
-- Every row and temporary verifier override below is synthetic and the transaction is rolled back.
begin;

do $$
declare
  prev_id constant uuid := '22222222-2222-4222-8222-222222222220';
  candidate_id constant uuid := '22222222-2222-4222-8222-222222222221';
  zero_auth_id constant uuid := '22222222-2222-4222-8222-222222222222';
  unattested_id constant uuid := '22222222-2222-4222-8222-222222222223';
  bad_hash_id constant uuid := '22222222-2222-4222-8222-222222222224';
  ruleset_key_val constant text := 'synthetic-governed-pub-fixture';
  prev_hash constant text := repeat('0', 64);
  candidate_hash constant text := repeat('a', 64);
  zero_auth_hash constant text := repeat('9', 64);
  unattested_hash constant text := repeat('8', 64);
  bad_hash_val constant text := repeat('7', 64);
  ga_evidence_hash constant text := repeat('b', 64);
  nc_evidence_hash constant text := repeat('c', 64);
  source_hash constant text := repeat('d', 64);
  saved_candidate_payload jsonb;
  saved_prev_payload jsonb;
  evidence_report_val constant jsonb := jsonb_build_object(
    'summary', 'Synthetic official-source verification',
    'methodology', 'Disposable fixture',
    'reviewedSources', jsonb_build_array(jsonb_build_object(
      'authority', 'Synthetic Authority',
      'title', 'Synthetic 2099 Schedule',
      'citation', 'SYN-2099',
      'url', null,
      'publishedDate', null
    )),
    'findings', '[]'::jsonb
  );
  recorder constant text := 'synthetic-admin';
  caller text;
  ga_head public.finance_tax_ruleset_jurisdiction_reviews%rowtype;
  nc_head public.finance_tax_ruleset_jurisdiction_reviews%rowtype;
  published_row public.finance_tax_rulesets%rowtype;
  snapshot jsonb;
  prev_status text;
  lock_count integer;
begin
  -- 1. Privilege restrictions on migration 033 functions.
  foreach caller in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(caller, 'public.finance_jurisdiction_review_verifier_ready()', 'EXECUTE')
      or has_function_privilege(caller, 'public.enforce_finance_governed_jurisdiction_publication()', 'EXECUTE')
      or has_function_privilege(caller, 'public.read_finance_governed_jurisdiction_reviews(uuid)', 'EXECUTE') <> (caller = 'service_role')
    then
      raise exception 'Unexpected migration 033 function privileges for %', caller;
    end if;
  end loop;

  -- Confirm default verifier readiness is disabled before any synthetic override.
  if public.finance_jurisdiction_review_verifier_ready() is distinct from false then
    raise exception 'Verifier readiness must default to false';
  end if;

  -- Seed a currently published ruleset to verify failed publication rolls back its archive update.
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, published_at, published_by_clerk_user_id
  ) values (
    prev_id, ruleset_key_val, ruleset_key_val, 2099, '2099.0', 2, 'published',
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'GA', 'taxYear', 2099, 'evidencePacketSha256', ga_evidence_hash, 'runtimeAuthorization', 'NOT_AUTHORIZED', 'reviewerAttested', false),
      jsonb_build_object('stateCode', 'NC', 'taxYear', 2099, 'evidencePacketSha256', nc_evidence_hash, 'runtimeAuthorization', 'NOT_AUTHORIZED', 'reviewerAttested', false)
    )),
    prev_hash, '[]', 'prev.json', source_hash, '{}', now(), recorder
  );

  -- Seed a V2 candidate requesting partial authorization for GA only (NC remains NOT_AUTHORIZED).
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256, validation_report
  ) values (
    candidate_id, ruleset_key_val, ruleset_key_val, 2099, '2099.1', 2, 'imported',
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'GA', 'taxYear', 2099, 'evidencePacketSha256', ga_evidence_hash, 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', true),
      jsonb_build_object('stateCode', 'NC', 'taxYear', 2099, 'evidencePacketSha256', nc_evidence_hash, 'runtimeAuthorization', 'NOT_AUTHORIZED', 'reviewerAttested', false)
    )),
    candidate_hash, '[]', 'candidate.json', source_hash, '{}'
  );

  perform public.record_finance_tax_ruleset_source_verification(
    candidate_id, candidate_hash, source_hash, 'passed', 'official_source',
    evidence_report_val, encode(extensions.digest(evidence_report_val::text, 'sha256'), 'hex'), recorder
  );

  -- 2. Publication must fail closed while verifier readiness is false, rolling back archive of prev_id.
  begin
    perform public.publish_finance_tax_ruleset(candidate_id, recorder);
    raise exception 'Publication succeeded while verifier was disabled';
  exception when raise_exception then
    if sqlerrm <> 'FINANCE_JURISDICTION_REVIEW_VERIFIER_UNAVAILABLE' then raise; end if;
  end;

  select status into prev_status from public.finance_tax_rulesets where id = prev_id;
  if prev_status <> 'published' then
    raise exception 'Failed publication did not roll back archive of previous ruleset';
  end if;

  -- Temporarily enable verifier readiness inside this rolled-back test transaction only
  -- so approval-matching, partial publication, and revocation ordering can be exercised.
  create or replace function public.finance_jurisdiction_review_verifier_ready()
  returns boolean language sql stable set search_path = '' as $fn$
    select true;
  $fn$;

  -- 3. Missing, PENDING, and REJECTED heads must reject publication and preserve prev_id.
  begin
    perform public.publish_finance_tax_ruleset(candidate_id, recorder);
    raise exception 'Publication succeeded with missing GA approval';
  exception when raise_exception then
    if sqlerrm <> 'FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH' then raise; end if;
  end;

  ga_head := public.append_finance_jurisdiction_review(
    candidate_id, 'GA', candidate_hash, 'ga-art', 'fixtures/ga.json', ga_evidence_hash,
    'PENDING', null, recorder, 'Requested GA review'
  );
  nc_head := public.append_finance_jurisdiction_review(
    candidate_id, 'NC', candidate_hash, 'nc-art', 'fixtures/nc.json', nc_evidence_hash,
    'PENDING', null, recorder, 'Requested NC review'
  );

  begin
    perform public.publish_finance_tax_ruleset(candidate_id, recorder);
    raise exception 'Publication succeeded with PENDING GA head';
  exception when raise_exception then
    if sqlerrm <> 'FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH' then raise; end if;
  end;

  ga_head := public.append_finance_jurisdiction_review(
    candidate_id, 'GA', candidate_hash, 'ga-art', 'fixtures/ga.json', ga_evidence_hash,
    'REJECTED', ga_head.id, recorder, 'Administrative rejection'
  );
  begin
    perform public.publish_finance_tax_ruleset(candidate_id, recorder);
    raise exception 'Publication succeeded with REJECTED GA head';
  exception when raise_exception then
    if sqlerrm <> 'FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH' then raise; end if;
  end;

  ga_head := public.append_finance_jurisdiction_review(
    candidate_id, 'GA', candidate_hash, 'ga-art', 'fixtures/ga.json', ga_evidence_hash,
    'PENDING', ga_head.id, recorder, 'Resubmitted GA review'
  );

  -- Fixture owner seeds synthetic APPROVED heads solely to test exact-subset matching & revocation.
  insert into public.finance_tax_ruleset_jurisdiction_reviews (
    tax_ruleset_id, jurisdiction, tax_year, canonical_ruleset_id, ruleset_version, canonical_sha256,
    evidence_artifact_id, evidence_artifact_path, evidence_sha256, event_number, decision,
    supersedes_id, recorded_by_clerk_user_id, reason, independent_reviewer_id,
    reviewer_decided_at, reviewer_proof_reference, reviewer_proof_sha256
  ) values (
    candidate_id, 'GA', 2099, ruleset_key_val, '2099.1', candidate_hash,
    'ga-art', 'fixtures/ga.json', ga_evidence_hash, 4, 'APPROVED', ga_head.id, recorder,
    'Synthetic GA approval', 'synthetic-independent-reviewer', now(), 'fixtures/ga-proof', repeat('e', 64)
  ) returning * into ga_head;

  -- Extra APPROVED head for NC (which is NOT_AUTHORIZED in payload) must fail closed.
  insert into public.finance_tax_ruleset_jurisdiction_reviews (
    tax_ruleset_id, jurisdiction, tax_year, canonical_ruleset_id, ruleset_version, canonical_sha256,
    evidence_artifact_id, evidence_artifact_path, evidence_sha256, event_number, decision,
    supersedes_id, recorded_by_clerk_user_id, reason, independent_reviewer_id,
    reviewer_decided_at, reviewer_proof_reference, reviewer_proof_sha256
  ) values (
    candidate_id, 'NC', 2099, ruleset_key_val, '2099.1', candidate_hash,
    'nc-art', 'fixtures/nc.json', nc_evidence_hash, 2, 'APPROVED', nc_head.id, recorder,
    'Synthetic NC approval', 'synthetic-independent-reviewer', now(), 'fixtures/nc-proof', repeat('f', 64)
  ) returning * into nc_head;

  begin
    perform public.publish_finance_tax_ruleset(candidate_id, recorder);
    raise exception 'Publication succeeded with unrequested APPROVED NC head';
  exception when raise_exception then
    if sqlerrm <> 'FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH' then raise; end if;
  end;

  -- Revoking NC restores exact subset match (GA APPROVED, NC REVOKED).
  nc_head := public.append_finance_jurisdiction_review(
    candidate_id, 'NC', candidate_hash, null, null, null,
    'REVOKED', nc_head.id, recorder, 'Revoke NC before publication'
  );

  -- 4. Partial authorization succeeds when exact subset matches; row lock is held on finance_tax_rulesets.
  published_row := public.publish_finance_tax_ruleset(candidate_id, recorder);
  if published_row.status <> 'published' then
    raise exception 'Expected published status for candidate_id';
  end if;

  select status into prev_status from public.finance_tax_rulesets where id = prev_id;
  if prev_status <> 'archived' then
    raise exception 'Expected previous published ruleset to be archived';
  end if;

  select count(*) into lock_count
  from pg_locks
  where pid = pg_backend_pid()
    and relation = 'public.finance_tax_rulesets'::regclass
    and mode = 'RowExclusiveLock';
  if lock_count < 1 then
    raise exception 'Expected RowExclusiveLock on public.finance_tax_rulesets during publication transaction';
  end if;

  snapshot := public.read_finance_governed_jurisdiction_reviews(candidate_id);
  if snapshot ->> 'verifierReady' <> 'true'
    or (select count(*) from jsonb_array_elements(snapshot -> 'decisions') as h(d) where d ->> 'jurisdiction' = 'GA' and d ->> 'decision' = 'APPROVED') <> 1
    or (select count(*) from jsonb_array_elements(snapshot -> 'decisions') as h(d) where d ->> 'jurisdiction' = 'NC' and d ->> 'decision' = 'REVOKED') <> 1
  then
    raise exception 'Snapshot did not reflect exact partial-authorization heads: %', snapshot;
  end if;

  -- 5. Post-publication revocation ordering: revoking GA immediately updates current head without mutating ruleset.
  ga_head := public.append_finance_jurisdiction_review(
    candidate_id, 'GA', candidate_hash, null, null, null,
    'REVOKED', ga_head.id, recorder, 'Post-publication GA revocation'
  );

  snapshot := public.read_finance_governed_jurisdiction_reviews(candidate_id);
  if (select count(*) from jsonb_array_elements(snapshot -> 'decisions') as h(d) where d ->> 'jurisdiction' = 'GA') <> 1
    or (select count(*) from jsonb_array_elements(snapshot -> 'decisions') as h(d) where d ->> 'jurisdiction' = 'GA' and d ->> 'decision' = 'REVOKED') <> 1
  then
    raise exception 'Post-publication revocation did not replace GA current head cleanly';
  end if;

  -- Stale-head revocation attempt must fail closed.
  begin
    perform public.append_finance_jurisdiction_review(
      candidate_id, 'GA', candidate_hash, null, null, null,
      'REVOKED', ga_head.supersedes_id, recorder, 'Duplicate stale revocation'
    );
    raise exception 'Stale revocation succeeded';
  exception when raise_exception then
    if sqlerrm <> 'JURISDICTION_REVIEW_STALE_HEAD' then raise; end if;
  end;

  -- 6. Verify immutable ruleset payloads & historical bindings preserved after publication & revocation.
  select canonical_payload into saved_candidate_payload from public.finance_tax_rulesets where id = candidate_id;
  select canonical_payload into saved_prev_payload from public.finance_tax_rulesets where id = prev_id;
  if saved_candidate_payload is null or saved_prev_payload is null
    or (select superseded_by_ruleset_id from public.finance_tax_rulesets where id = prev_id) is distinct from candidate_id
  then
    raise exception 'Historical ruleset binding or payload was not preserved';
  end if;

  begin
    update public.finance_tax_rulesets
    set canonical_payload = jsonb_build_object('tampered', true)
    where id = candidate_id;
    raise exception 'Immutable ruleset payload update succeeded';
  exception when data_exception then
    if sqlerrm <> 'FINANCE_TAX_RULESET_IMMUTABLE' then raise; end if;
  end;

  -- 7. Reject AUTHORIZED packet with reviewerAttested = false even when APPROVED head exists.
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256, validation_report
  ) values (
    unattested_id, ruleset_key_val, ruleset_key_val, 2099, '2099.3', 2, 'imported',
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'GA', 'taxYear', 2099, 'evidencePacketSha256', ga_evidence_hash, 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', false)
    )),
    unattested_hash, '[]', 'unattested.json', source_hash, '{}'
  );
  perform public.record_finance_tax_ruleset_source_verification(
    unattested_id, unattested_hash, source_hash, 'passed', 'official_source',
    evidence_report_val, encode(extensions.digest(evidence_report_val::text, 'sha256'), 'hex'), recorder
  );
  ga_head := public.append_finance_jurisdiction_review(
    unattested_id, 'GA', unattested_hash, 'ga-art', 'fixtures/ga.json', ga_evidence_hash,
    'PENDING', null, recorder, 'Requested'
  );
  insert into public.finance_tax_ruleset_jurisdiction_reviews (
    tax_ruleset_id, jurisdiction, tax_year, canonical_ruleset_id, ruleset_version, canonical_sha256,
    evidence_artifact_id, evidence_artifact_path, evidence_sha256, event_number, decision,
    supersedes_id, recorded_by_clerk_user_id, reason, independent_reviewer_id,
    reviewer_decided_at, reviewer_proof_reference, reviewer_proof_sha256
  ) values (
    unattested_id, 'GA', 2099, ruleset_key_val, '2099.3', unattested_hash,
    'ga-art', 'fixtures/ga.json', ga_evidence_hash, 2, 'APPROVED', ga_head.id, recorder,
    'Synthetic approval', 'synthetic-independent-reviewer', now(), 'fixtures/ga-proof', repeat('e', 64)
  );
  begin
    perform public.publish_finance_tax_ruleset(unattested_id, recorder);
    raise exception 'Publication succeeded with reviewerAttested = false';
  exception when raise_exception then
    if sqlerrm <> 'FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH' then raise; end if;
  end;

  -- 8. Reject APPROVED head whose evidence_sha256 mismatches the packet evidencePacketSha256.
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256, validation_report
  ) values (
    bad_hash_id, ruleset_key_val, ruleset_key_val, 2099, '2099.4', 2, 'imported',
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'GA', 'taxYear', 2099, 'evidencePacketSha256', ga_evidence_hash, 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', true)
    )),
    bad_hash_val, '[]', 'badhash.json', source_hash, '{}'
  );
  perform public.record_finance_tax_ruleset_source_verification(
    bad_hash_id, bad_hash_val, source_hash, 'passed', 'official_source',
    evidence_report_val, encode(extensions.digest(evidence_report_val::text, 'sha256'), 'hex'), recorder
  );
  ga_head := public.append_finance_jurisdiction_review(
    bad_hash_id, 'GA', bad_hash_val, 'ga-art', 'fixtures/ga.json', ga_evidence_hash,
    'PENDING', null, recorder, 'Requested'
  );
  insert into public.finance_tax_ruleset_jurisdiction_reviews (
    tax_ruleset_id, jurisdiction, tax_year, canonical_ruleset_id, ruleset_version, canonical_sha256,
    evidence_artifact_id, evidence_artifact_path, evidence_sha256, event_number, decision,
    supersedes_id, recorded_by_clerk_user_id, reason, independent_reviewer_id,
    reviewer_decided_at, reviewer_proof_reference, reviewer_proof_sha256
  ) values (
    bad_hash_id, 'GA', 2099, ruleset_key_val, '2099.4', bad_hash_val,
    'ga-art', 'fixtures/ga.json', repeat('1', 64), 2, 'APPROVED', ga_head.id, recorder,
    'Synthetic approval with wrong evidence hash', 'synthetic-independent-reviewer', now(), 'fixtures/ga-proof', repeat('e', 64)
  );
  begin
    perform public.publish_finance_tax_ruleset(bad_hash_id, recorder);
    raise exception 'Publication succeeded with mismatched evidence_sha256';
  exception when raise_exception then
    if sqlerrm <> 'FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH' then raise; end if;
  end;

  -- 9. Runtime role execution checks on migration 033 RPCs.
  foreach caller in array array['anon', 'authenticated'] loop
    begin
      execute format('set local role %I', caller);
      perform public.read_finance_governed_jurisdiction_reviews(candidate_id);
      raise exception 'read_finance_governed_jurisdiction_reviews succeeded for %', caller;
    exception when insufficient_privilege then
      reset role;
    end;
    begin
      execute format('set local role %I', caller);
      perform public.publish_finance_tax_ruleset(zero_auth_id, recorder);
      raise exception 'publish_finance_tax_ruleset succeeded for %', caller;
    exception when insufficient_privilege then
      reset role;
    end;
  end loop;

  begin
    set local role service_role;
    perform public.finance_jurisdiction_review_verifier_ready();
    raise exception 'finance_jurisdiction_review_verifier_ready succeeded directly for service_role';
  exception when insufficient_privilege then
    reset role;
  end;

  set local role service_role;
  snapshot := public.read_finance_governed_jurisdiction_reviews(candidate_id);
  if snapshot is null then
    reset role;
    raise exception 'service_role could not read governed snapshot';
  end if;
  reset role;

  -- 10. Zero-authorized V2 candidate succeeds when no APPROVED heads exist (even with verifier disabled).
  create or replace function public.finance_jurisdiction_review_verifier_ready()
  returns boolean language sql stable set search_path = '' as $fn$
    select false;
  $fn$;

  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256, validation_report
  ) values (
    zero_auth_id, ruleset_key_val, ruleset_key_val, 2099, '2099.2', 2, 'imported',
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'GA', 'taxYear', 2099, 'evidencePacketSha256', ga_evidence_hash, 'runtimeAuthorization', 'NOT_AUTHORIZED', 'reviewerAttested', false)
    )),
    zero_auth_hash, '[]', 'zero-auth.json', source_hash, '{}'
  );

  perform public.record_finance_tax_ruleset_source_verification(
    zero_auth_id, zero_auth_hash, source_hash, 'passed', 'official_source',
    evidence_report_val, encode(extensions.digest(evidence_report_val::text, 'sha256'), 'hex'), recorder
  );

  published_row := public.publish_finance_tax_ruleset(zero_auth_id, recorder);
  if published_row.status <> 'published' then
    raise exception 'Zero-authorized V2 ruleset publication failed unexpectedly';
  end if;
end;
$$;

rollback;
