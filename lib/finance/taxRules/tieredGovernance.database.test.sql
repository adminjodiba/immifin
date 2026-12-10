-- FIN-01-TAX-018B.3B — Disposable PostgreSQL 17.6 Integration Regression Test for Migration 035.
\set ON_ERROR_STOP on

begin;

-- 1. Confirm both authorization modes are disabled by default after migration 035
do $$
begin
  if public.finance_jurisdiction_review_technical_verifier_ready() is distinct from false then
    raise exception 'Expected technical verifier ready = false';
  end if;
  if public.finance_jurisdiction_review_professional_verifier_ready() is distinct from false then
    raise exception 'Expected professional verifier ready = false';
  end if;
  if public.finance_jurisdiction_review_verifier_ready() is distinct from false then
    raise exception 'Expected combined verifier ready = false';
  end if;
end $$;

-- 2. Confirm privilege boundaries (anon/authenticated denied, service_role granted RPC only)
do $$
begin
  if has_function_privilege('anon', 'public.record_technical_finance_jurisdiction_approval(uuid, text, text, text, text, text, uuid, text, text, timestamptz, text, text, jsonb)', 'EXECUTE') then
    raise exception 'anon must not execute record_technical_finance_jurisdiction_approval';
  end if;
  if has_function_privilege('authenticated', 'public.record_technical_finance_jurisdiction_approval(uuid, text, text, text, text, text, uuid, text, text, timestamptz, text, text, jsonb)', 'EXECUTE') then
    raise exception 'authenticated must not execute record_technical_finance_jurisdiction_approval';
  end if;
  if not has_function_privilege('service_role', 'public.record_technical_finance_jurisdiction_approval(uuid, text, text, text, text, text, uuid, text, text, timestamptz, text, text, jsonb)', 'EXECUTE') then
    raise exception 'service_role must execute record_technical_finance_jurisdiction_approval';
  end if;
  if has_function_privilege('anon', 'public.record_technical_finance_jurisdiction_approvals_batch(uuid, text, text, text, timestamptz, text, text, jsonb, jsonb)', 'EXECUTE') then
    raise exception 'anon must not execute record_technical_finance_jurisdiction_approvals_batch';
  end if;
  if has_function_privilege('authenticated', 'public.record_technical_finance_jurisdiction_approvals_batch(uuid, text, text, text, timestamptz, text, text, jsonb, jsonb)', 'EXECUTE') then
    raise exception 'authenticated must not execute record_technical_finance_jurisdiction_approvals_batch';
  end if;
  if not has_function_privilege('service_role', 'public.record_technical_finance_jurisdiction_approvals_batch(uuid, text, text, text, timestamptz, text, text, jsonb, jsonb)', 'EXECUTE') then
    raise exception 'service_role must execute record_technical_finance_jurisdiction_approvals_batch';
  end if;
  if has_table_privilege('service_role', 'public.finance_tax_ruleset_jurisdiction_reviews', 'SELECT') then
    raise exception 'service_role must not have direct table SELECT';
  end if;
end $$;

-- 3. Seed an imported V2 candidate ruleset + passed official-source verification + PENDING review head
do $$
declare
  v_ruleset_id uuid := '11111111-1111-4111-8111-111111111035';
  v_canonical_sha text := repeat('c', 64);
  v_source_sha text := repeat('d', 64);
  v_evidence_sha text := repeat('e', 64);
  v_bundle_sha text := repeat('b', 64);
  v_pending_row public.finance_tax_ruleset_jurisdiction_reviews;
  v_approved_row public.finance_tax_ruleset_jurisdiction_reviews;
  v_revoked_row public.finance_tax_ruleset_jurisdiction_reviews;
  v_valid_bundle jsonb;
  v_snapshot jsonb;
begin
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, imported_by_clerk_user_id
  ) values (
    v_ruleset_id, 'us_w2_income_payroll', 'us-federal-w2-2026-v3-test', 2026, '2026.3-test', 2, 'imported',
    jsonb_build_object(
      'stateIncomeTaxRulesets', jsonb_build_array(
        jsonb_build_object(
          'stateCode', 'CA',
          'taxYear', 2026,
          'evidencePacketSha256', v_evidence_sha,
          'runtimeAuthorization', 'AUTHORIZED',
          'reviewerAttested', true
        )
      )
    ),
    v_canonical_sha, '[]'::jsonb, 'test.json', v_source_sha, '{}'::jsonb, 'user_admin_1'
  );

  v_pending_row := public.append_finance_jurisdiction_review(
    v_ruleset_id, 'CA', v_canonical_sha, 'ca-2026-v1', 'artifacts/ca.json', v_evidence_sha,
    'PENDING', null, 'user_admin_1', 'Ready for technical verification'
  );

  v_valid_bundle := jsonb_build_object(
    'schemaVersion', 'immifin.finance.technical-verification-bundle.v1',
    'approvalMode', 'TECHNICAL_FOUNDER_VERIFIED',
    'taxYear', 2026,
    'verifiedAt', '2026-12-08T20:00:00Z',
    'ruleset', jsonb_build_object(
      'canonicalRulesetId', 'us-federal-w2-2026-v3-test',
      'rulesetKey', 'us_w2_income_payroll',
      'version', '2026.3-test',
      'canonicalSha256', v_canonical_sha
    ),
    'implementationRevision', jsonb_build_object('gitCommitSha', '2622f3a', 'engineModules', jsonb_build_array('annualStateTaxEvaluator.ts')),
    'regressionSuite', jsonb_build_object('command', 'test', 'passed', true, 'totalCount', 387, 'failedCount', 0),
    'secondPassVerification', jsonb_build_object('completed', true, 'actorType', 'INTERNAL_TECHNICAL_CROSS_CHECK', 'methodology', 'official source check'),
    'jurisdictions', jsonb_build_array(
      jsonb_build_object(
        'jurisdiction', 'CA',
        'evidenceArtifactId', 'ca-2026-v1',
        'evidenceArtifactPath', 'artifacts/ca.json',
        'evidenceSha256', v_evidence_sha,
        'benchmarkPassed', true,
        'benchmarkCaseCount', 24,
        'secondPassVerified', true,
        'unsupportedComponents', jsonb_build_array('localIncomeTax'),
        'limitations', jsonb_build_array('W-2 resident profile')
      )
    )
  );

  -- 4. While disabled, technical approval RPC MUST fail closed
  begin
    perform public.record_technical_finance_jurisdiction_approval(
      v_ruleset_id, 'CA', v_canonical_sha, 'ca-2026-v1', 'artifacts/ca.json', v_evidence_sha,
      v_pending_row.id, 'user_admin_1', 'Should fail while disabled', now() - interval '1 minute',
      'bundles/ca.json', v_bundle_sha, v_valid_bundle
    );
    raise exception 'Expected technical approval to fail while disabled';
  exception when others then
    if sqlerrm not like '%JURISDICTION_REVIEW_TECHNICAL_VERIFIER_UNAVAILABLE%' then raise; end if;
  end;

  -- 5. Temporarily enable ONLY technical mode inside this rolled-back test transaction
  create or replace function public.finance_jurisdiction_review_technical_verifier_ready()
  returns boolean language sql stable set search_path = '' as $fn$ select true; $fn$;

  -- 6. Fabricated / hash-only bundle (empty object) MUST be rejected even by service_role RPC
  begin
    perform public.record_technical_finance_jurisdiction_approval(
      v_ruleset_id, 'CA', v_canonical_sha, 'ca-2026-v1', 'artifacts/ca.json', v_evidence_sha,
      v_pending_row.id, 'user_admin_1', 'Fabricated bundle', now() - interval '1 minute',
      'bundles/ca.json', v_bundle_sha, '{}'::jsonb
    );
    raise exception 'Expected fabricated bundle to fail';
  exception when others then
    if sqlerrm not like '%JURISDICTION_REVIEW_INVALID_BUNDLE%' then raise; end if;
  end;

  -- 7. Valid technical approval succeeds with approval_mode = TECHNICAL_FOUNDER_VERIFIED and NULL independent_reviewer_id
  v_approved_row := public.record_technical_finance_jurisdiction_approval(
    v_ruleset_id, 'CA', v_canonical_sha, 'ca-2026-v1', 'artifacts/ca.json', v_evidence_sha,
    v_pending_row.id, 'user_admin_1', 'Founder technical authorization', now() - interval '1 minute',
    'bundles/ca.json', v_bundle_sha, v_valid_bundle
  );
  if v_approved_row.approval_mode <> 'TECHNICAL_FOUNDER_VERIFIED'
     or v_approved_row.independent_reviewer_id is not null
     or v_approved_row.verification_bundle_sha256 <> v_bundle_sha then
    raise exception 'Unexpected technical approval row metadata';
  end if;

  -- 8. Professional reviewer impersonation via direct insert MUST fail table check constraint
  begin
    insert into public.finance_tax_ruleset_jurisdiction_reviews (
      tax_ruleset_id, jurisdiction, tax_year, canonical_ruleset_id, ruleset_version,
      canonical_sha256, evidence_artifact_id, evidence_artifact_path, evidence_sha256,
      event_number, decision, supersedes_id, recorded_by_clerk_user_id, reason,
      approval_mode, independent_reviewer_id, reviewer_decided_at,
      verification_bundle_reference, verification_bundle_sha256, verification_bundle_payload
    ) values (
      v_ruleset_id, 'CA', 2026, 'us-federal-w2-2026-v3-test', '2026.3-test',
      v_canonical_sha, 'ca-2026-v1', 'artifacts/ca.json', v_evidence_sha,
      99, 'APPROVED', v_approved_row.id, 'user_admin_1', 'Impersonation attempt',
      'TECHNICAL_FOUNDER_VERIFIED', 'fake_cpa_999', now() - interval '1 minute',
      'bundles/ca.json', v_bundle_sha, v_valid_bundle
    );
    raise exception 'Expected impersonation insert to violate check constraint';
  exception when check_violation then
    null;
  end;

  -- 9. Append-only immutability trigger still blocks UPDATE and DELETE
  begin
    update public.finance_tax_ruleset_jurisdiction_reviews set reason = 'tampered';
    raise exception 'Expected UPDATE to fail';
  exception when others then
    if sqlerrm not like '%JURISDICTION_REVIEW_APPEND_ONLY%' then raise; end if;
  end;

  -- 10. Governed publication succeeds with technical mode enabled and professional mode still disabled
  update public.finance_tax_rulesets
  set status = 'published', published_at = now(), published_by_clerk_user_id = 'user_admin_1'
  where id = v_ruleset_id;

  v_snapshot := public.read_finance_governed_jurisdiction_reviews(v_ruleset_id);
  if v_snapshot ->> 'technicalVerifierReady' <> 'true'
     or v_snapshot ->> 'professionalVerifierReady' <> 'false' then
    raise exception 'Expected snapshot technical=true, professional=false';
  end if;

  -- 11. Post-publication revocation succeeds and supersedes approved head
  v_revoked_row := public.append_finance_jurisdiction_review(
    v_ruleset_id, 'CA', v_canonical_sha, null, null, null,
    'REVOKED', v_approved_row.id, 'user_admin_1', 'Revoked after publication'
  );
  if v_revoked_row.decision <> 'REVOKED' or v_revoked_row.approval_mode is not null then
    raise exception 'Unexpected post-publication revocation row';
  end if;
end $$;

-- 12. Atomic batch technical approval regression (FIN-01-TAX-018B.3C.2)
do $$
declare
  v_batch_ruleset_id uuid := '22222222-2222-4222-8222-222222222035';
  v_canonical_sha text := repeat('a', 64);
  v_source_sha text := repeat('d', 64);
  v_ev_ca text := repeat('1', 64);
  v_ev_ga text := repeat('2', 64);
  v_ev_nc text := repeat('3', 64);
  v_bundle_sha text := repeat('b', 64);
  v_ca_pending public.finance_tax_ruleset_jurisdiction_reviews;
  v_ga_pending public.finance_tax_ruleset_jurisdiction_reviews;
  v_nc_pending public.finance_tax_ruleset_jurisdiction_reviews;
  v_batch_bundle jsonb;
  v_approved_count integer;
begin
  -- Reset technical mode to disabled first and confirm batch RPC fails closed
  create or replace function public.finance_jurisdiction_review_technical_verifier_ready()
  returns boolean language sql stable set search_path = '' as $fn$ select false; $fn$;

  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, imported_by_clerk_user_id
  ) values (
    v_batch_ruleset_id, 'us_w2_income_payroll', 'us-federal-w2-2026-batch-test', 2026, '2026.3-batch', 2, 'imported',
    jsonb_build_object(
      'stateIncomeTaxRulesets', jsonb_build_array(
        jsonb_build_object('stateCode', 'CA', 'taxYear', 2026, 'evidencePacketSha256', v_ev_ca, 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', true),
        jsonb_build_object('stateCode', 'GA', 'taxYear', 2026, 'evidencePacketSha256', v_ev_ga, 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', true),
        jsonb_build_object('stateCode', 'NC', 'taxYear', 2026, 'evidencePacketSha256', v_ev_nc, 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', true)
      )
    ),
    v_canonical_sha, '[]'::jsonb, 'batch.json', v_source_sha, '{}'::jsonb, 'user_admin_1'
  );

  v_ca_pending := public.append_finance_jurisdiction_review(v_batch_ruleset_id, 'CA', v_canonical_sha, 'ca-art', 'artifacts/ca.json', v_ev_ca, 'PENDING', null, 'user_admin_1', 'CA pending');
  v_ga_pending := public.append_finance_jurisdiction_review(v_batch_ruleset_id, 'GA', v_canonical_sha, 'ga-art', 'artifacts/ga.json', v_ev_ga, 'PENDING', null, 'user_admin_1', 'GA pending');
  v_nc_pending := public.append_finance_jurisdiction_review(v_batch_ruleset_id, 'NC', v_canonical_sha, 'nc-art', 'artifacts/nc.json', v_ev_nc, 'PENDING', null, 'user_admin_1', 'NC pending');

  v_batch_bundle := jsonb_build_object(
    'schemaVersion', 'immifin.finance.technical-verification-bundle.v1',
    'approvalMode', 'TECHNICAL_FOUNDER_VERIFIED',
    'taxYear', 2026,
    'verifiedAt', '2026-12-09T10:00:00Z',
    'ruleset', jsonb_build_object('canonicalRulesetId', 'us-federal-w2-2026-batch-test', 'rulesetKey', 'us_w2_income_payroll', 'version', '2026.3-batch', 'canonicalSha256', v_canonical_sha),
    'implementationRevision', jsonb_build_object('gitCommitSha', 'fc67ae6', 'engineModules', jsonb_build_array('annualStateTaxEvaluator.ts')),
    'regressionSuite', jsonb_build_object('command', 'test', 'passed', true, 'totalCount', 395, 'failedCount', 0),
    'secondPassVerification', jsonb_build_object('completed', true, 'actorType', 'INTERNAL_TECHNICAL_CROSS_CHECK', 'methodology', 'official source check'),
    'jurisdictions', jsonb_build_array(
      jsonb_build_object('jurisdiction', 'CA', 'evidenceArtifactId', 'ca-art', 'evidenceArtifactPath', 'artifacts/ca.json', 'evidenceSha256', v_ev_ca, 'benchmarkPassed', true, 'benchmarkCaseCount', 12, 'secondPassVerified', true, 'unsupportedComponents', jsonb_build_array('localIncomeTax'), 'limitations', jsonb_build_array('W-2')),
      jsonb_build_object('jurisdiction', 'GA', 'evidenceArtifactId', 'ga-art', 'evidenceArtifactPath', 'artifacts/ga.json', 'evidenceSha256', v_ev_ga, 'benchmarkPassed', true, 'benchmarkCaseCount', 12, 'secondPassVerified', true, 'unsupportedComponents', jsonb_build_array('localIncomeTax'), 'limitations', jsonb_build_array('W-2')),
      jsonb_build_object('jurisdiction', 'NC', 'evidenceArtifactId', 'nc-art', 'evidenceArtifactPath', 'artifacts/nc.json', 'evidenceSha256', v_ev_nc, 'benchmarkPassed', true, 'benchmarkCaseCount', 12, 'secondPassVerified', true, 'unsupportedComponents', jsonb_build_array('localIncomeTax'), 'limitations', jsonb_build_array('W-2'))
    )
  );

  -- 12a. Disabled technical mode rejects batch RPC
  begin
    perform * from public.record_technical_finance_jurisdiction_approvals_batch(
      v_batch_ruleset_id, v_canonical_sha, 'user_admin_1', 'Disabled mode batch', now() - interval '1 minute',
      'bundles/batch.json', v_bundle_sha, v_batch_bundle,
      jsonb_build_array(jsonb_build_object('jurisdiction', 'CA', 'supersedesId', v_ca_pending.id, 'evidenceArtifactId', 'ca-art', 'evidenceArtifactPath', 'artifacts/ca.json', 'evidenceSha256', v_ev_ca))
    );
    raise exception 'Expected batch RPC to fail when disabled';
  exception when others then
    if sqlerrm not like '%JURISDICTION_REVIEW_TECHNICAL_VERIFIER_UNAVAILABLE%' then raise; end if;
  end;

  -- Enable ONLY technical mode inside this rolled-back test transaction
  create or replace function public.finance_jurisdiction_review_technical_verifier_ready()
  returns boolean language sql stable set search_path = '' as $fn$ select true; $fn$;

  -- 12b. Duplicate jurisdiction rejected with 0 approvals
  begin
    perform * from public.record_technical_finance_jurisdiction_approvals_batch(
      v_batch_ruleset_id, v_canonical_sha, 'user_admin_1', 'Duplicate test', now() - interval '1 minute',
      'bundles/batch.json', v_bundle_sha, v_batch_bundle,
      jsonb_build_array(
        jsonb_build_object('jurisdiction', 'CA', 'supersedesId', v_ca_pending.id, 'evidenceArtifactId', 'ca-art', 'evidenceArtifactPath', 'artifacts/ca.json', 'evidenceSha256', v_ev_ca),
        jsonb_build_object('jurisdiction', 'CA', 'supersedesId', v_ca_pending.id, 'evidenceArtifactId', 'ca-art', 'evidenceArtifactPath', 'artifacts/ca.json', 'evidenceSha256', v_ev_ca)
      )
    );
    raise exception 'Expected duplicate jurisdiction batch to fail';
  exception when others then
    if sqlerrm not like '%JURISDICTION_REVIEW_DUPLICATE_JURISDICTION%' then raise; end if;
  end;

  -- 12c. Failure on FIRST jurisdiction (CA stale supersedesId) rolls back ALL (0 approved)
  begin
    perform * from public.record_technical_finance_jurisdiction_approvals_batch(
      v_batch_ruleset_id, v_canonical_sha, 'user_admin_1', 'First fail test', now() - interval '1 minute',
      'bundles/batch.json', v_bundle_sha, v_batch_bundle,
      jsonb_build_array(
        jsonb_build_object('jurisdiction', 'CA', 'supersedesId', '99999999-9999-4999-8999-999999999999', 'evidenceArtifactId', 'ca-art', 'evidenceArtifactPath', 'artifacts/ca.json', 'evidenceSha256', v_ev_ca),
        jsonb_build_object('jurisdiction', 'GA', 'supersedesId', v_ga_pending.id, 'evidenceArtifactId', 'ga-art', 'evidenceArtifactPath', 'artifacts/ga.json', 'evidenceSha256', v_ev_ga),
        jsonb_build_object('jurisdiction', 'NC', 'supersedesId', v_nc_pending.id, 'evidenceArtifactId', 'nc-art', 'evidenceArtifactPath', 'artifacts/nc.json', 'evidenceSha256', v_ev_nc)
      )
    );
    raise exception 'Expected first-item stale head batch to fail';
  exception when others then
    if sqlerrm not like '%JURISDICTION_REVIEW_STALE_HEAD%' then raise; end if;
  end;
  select count(*) into v_approved_count from public.finance_tax_ruleset_jurisdiction_reviews where tax_ruleset_id = v_batch_ruleset_id and decision = 'APPROVED';
  if v_approved_count <> 0 then raise exception 'Expected 0 approved after first-item failure, got %', v_approved_count; end if;

  -- 12d. Failure on MIDDLE jurisdiction (GA stale supersedesId after CA inserted) rolls back CA too (0 approved)
  begin
    perform * from public.record_technical_finance_jurisdiction_approvals_batch(
      v_batch_ruleset_id, v_canonical_sha, 'user_admin_1', 'Middle fail test', now() - interval '1 minute',
      'bundles/batch.json', v_bundle_sha, v_batch_bundle,
      jsonb_build_array(
        jsonb_build_object('jurisdiction', 'CA', 'supersedesId', v_ca_pending.id, 'evidenceArtifactId', 'ca-art', 'evidenceArtifactPath', 'artifacts/ca.json', 'evidenceSha256', v_ev_ca),
        jsonb_build_object('jurisdiction', 'GA', 'supersedesId', '99999999-9999-4999-8999-999999999999', 'evidenceArtifactId', 'ga-art', 'evidenceArtifactPath', 'artifacts/ga.json', 'evidenceSha256', v_ev_ga),
        jsonb_build_object('jurisdiction', 'NC', 'supersedesId', v_nc_pending.id, 'evidenceArtifactId', 'nc-art', 'evidenceArtifactPath', 'artifacts/nc.json', 'evidenceSha256', v_ev_nc)
      )
    );
    raise exception 'Expected middle-item stale head batch to fail';
  exception when others then
    if sqlerrm not like '%JURISDICTION_REVIEW_STALE_HEAD%' then raise; end if;
  end;
  select count(*) into v_approved_count from public.finance_tax_ruleset_jurisdiction_reviews where tax_ruleset_id = v_batch_ruleset_id and decision = 'APPROVED';
  if v_approved_count <> 0 then raise exception 'Expected 0 approved after middle-item failure, got %', v_approved_count; end if;

  -- 12e. Failure on FINAL jurisdiction (NC stale supersedesId after CA & GA inserted) rolls back CA & GA (0 approved)
  begin
    perform * from public.record_technical_finance_jurisdiction_approvals_batch(
      v_batch_ruleset_id, v_canonical_sha, 'user_admin_1', 'Final fail test', now() - interval '1 minute',
      'bundles/batch.json', v_bundle_sha, v_batch_bundle,
      jsonb_build_array(
        jsonb_build_object('jurisdiction', 'CA', 'supersedesId', v_ca_pending.id, 'evidenceArtifactId', 'ca-art', 'evidenceArtifactPath', 'artifacts/ca.json', 'evidenceSha256', v_ev_ca),
        jsonb_build_object('jurisdiction', 'GA', 'supersedesId', v_ga_pending.id, 'evidenceArtifactId', 'ga-art', 'evidenceArtifactPath', 'artifacts/ga.json', 'evidenceSha256', v_ev_ga),
        jsonb_build_object('jurisdiction', 'NC', 'supersedesId', '99999999-9999-4999-8999-999999999999', 'evidenceArtifactId', 'nc-art', 'evidenceArtifactPath', 'artifacts/nc.json', 'evidenceSha256', v_ev_nc)
      )
    );
    raise exception 'Expected final-item stale head batch to fail';
  exception when others then
    if sqlerrm not like '%JURISDICTION_REVIEW_STALE_HEAD%' then raise; end if;
  end;
  select count(*) into v_approved_count from public.finance_tax_ruleset_jurisdiction_reviews where tax_ruleset_id = v_batch_ruleset_id and decision = 'APPROVED';
  if v_approved_count <> 0 then raise exception 'Expected 0 approved after final-item failure, got %', v_approved_count; end if;

  -- 12f. Valid multi-jurisdiction batch commits ALL 3 atomically with TECHNICAL_FOUNDER_VERIFIED and NULL independent_reviewer_id
  select count(*) into v_approved_count
  from public.record_technical_finance_jurisdiction_approvals_batch(
    v_batch_ruleset_id, v_canonical_sha, 'user_admin_1', 'Atomic 3-state technical approval', now() - interval '1 minute',
    'bundles/batch.json', v_bundle_sha, v_batch_bundle,
    jsonb_build_array(
      jsonb_build_object('jurisdiction', 'NC', 'supersedesId', v_nc_pending.id, 'evidenceArtifactId', 'nc-art', 'evidenceArtifactPath', 'artifacts/nc.json', 'evidenceSha256', v_ev_nc),
      jsonb_build_object('jurisdiction', 'CA', 'supersedesId', v_ca_pending.id, 'evidenceArtifactId', 'ca-art', 'evidenceArtifactPath', 'artifacts/ca.json', 'evidenceSha256', v_ev_ca),
      jsonb_build_object('jurisdiction', 'GA', 'supersedesId', v_ga_pending.id, 'evidenceArtifactId', 'ga-art', 'evidenceArtifactPath', 'artifacts/ga.json', 'evidenceSha256', v_ev_ga)
    )
  );
  if v_approved_count <> 3 then
    raise exception 'Expected 3 returned approved rows, got %', v_approved_count;
  end if;

  if exists (
    select 1 from public.finance_tax_ruleset_jurisdiction_reviews
    where tax_ruleset_id = v_batch_ruleset_id
      and decision = 'APPROVED'
      and (approval_mode <> 'TECHNICAL_FOUNDER_VERIFIED' or independent_reviewer_id is not null or verification_bundle_sha256 <> v_bundle_sha)
  ) then
    raise exception 'Unexpected batch approval provenance metadata';
  end if;
end $$;

rollback;
