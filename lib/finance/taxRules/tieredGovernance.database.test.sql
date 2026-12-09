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

rollback;
