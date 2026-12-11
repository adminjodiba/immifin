-- FIN-01-TAX-018B.3E.2 — Disposable PostgreSQL 17.6 validation for migration 037
-- (Mode-aware governed publication trigger correction).
-- Runs inside a single rolled-back transaction so zero test state persists.

begin;

do $$
declare
  v_existing_pub_id uuid := '37373737-3737-4737-8737-373737370001';
  v_bad_attested_id uuid := '37373737-3737-4737-8737-373737370002';
  v_missing_mode_id uuid := '37373737-3737-4737-8737-373737370003';
  v_mismatch_mode_id uuid := '37373737-3737-4737-8737-373737370004';
  v_revoked_id uuid := '37373737-3737-4737-8737-373737370005';
  v_wave1_id uuid := '37373737-3737-4737-8737-373737370006';

  v_source_sha text := repeat('d', 64);
  v_bundle_sha text := '4bc78486001f6b99fa3de693635e0e222a3f1c64d3a7801273f9500a17a2c391';
  v_bundle_ref text := 'scripts/research/artifacts/technical-verification-bundles/2026/wave1-no-income-tax-2026.4-technical-verification-bundle.json';

  v_rep constant jsonb := jsonb_build_object(
    'summary', 'Migration 037 disposable validation',
    'methodology', 'Disposable PG 17.6',
    'reviewedSources', jsonb_build_array(
      jsonb_build_object('authority', 'IRS/State', 'title', 'Official', 'citation', 'C1', 'url', null, 'publishedDate', null)
    ),
    'findings', '[]'::jsonb
  );

  v_wave1_states jsonb := jsonb_build_array(
    jsonb_build_object('code', 'AK', 'id', 'FIN-01-TAX-005C-AK-2026-v2', 'path', 'scripts/research/artifacts/no-state-wage-income-tax-2026/packets/AK-2026-v2.json', 'sha', '25bda5d0b977c1b672e697cfefe18872816f4ba5a2e48d154c50216402abb13e'),
    jsonb_build_object('code', 'FL', 'id', 'FIN-01-TAX-005A-FL-2026-v1', 'path', 'scripts/research/artifacts/no-state-wage-income-tax-2026/packets/FL.json', 'sha', '2589a2207df6c443bea2b1ea142fa8aad91e5876fd101f74e6c586e335ade0de'),
    jsonb_build_object('code', 'NH', 'id', 'FIN-01-TAX-005B-NH-2026-v2', 'path', 'scripts/research/artifacts/no-state-wage-income-tax-2026/packets/NH.json', 'sha', '0d0e2e08ee3362771019cc46695b48670aff0345d8ee1ecf3fe8306ff5e0d4e7'),
    jsonb_build_object('code', 'NV', 'id', 'FIN-01-TAX-005A-NV-2026-v1', 'path', 'scripts/research/artifacts/no-state-wage-income-tax-2026/packets/NV.json', 'sha', '2a2acc1a485a5e367254b0a676391becdce5b01c92fb359068e4d68524c5ef3a'),
    jsonb_build_object('code', 'SD', 'id', 'FIN-01-TAX-005A-SD-2026-v1', 'path', 'scripts/research/artifacts/no-state-wage-income-tax-2026/packets/SD.json', 'sha', '18784bd153bba85d4f54ccfb4c4b8d2e66d0631ffda42947aa3214090401d566'),
    jsonb_build_object('code', 'TN', 'id', 'FIN-01-TAX-005A-TN-2026-v1', 'path', 'scripts/research/artifacts/no-state-wage-income-tax-2026/packets/TN.json', 'sha', '6be3089645a0c9e677ed55da2a6338a15f22830245637cd6028ede518286e98f'),
    jsonb_build_object('code', 'TX', 'id', 'FIN-01-TAX-004A-004D-texas-2026-evidence-packet-v2', 'path', 'scripts/research/artifacts/texas-2026/texas-2026-tax-evidence-packet.json', 'sha', '5089f2f7ac764cfba6cf14c4bd116b5bf382e6787c7bf444a81d58f16329892b'),
    jsonb_build_object('code', 'WA', 'id', 'FIN-01-TAX-005A-WA-2026-v1', 'path', 'scripts/research/artifacts/no-state-wage-income-tax-2026/packets/WA.json', 'sha', '064bb301d69e18981e47ce02c4a98db485c352e17e14afe3ee0a79ef07b33dc2'),
    jsonb_build_object('code', 'WY', 'id', 'FIN-01-TAX-005B-WY-2026-v2', 'path', 'scripts/research/artifacts/no-state-wage-income-tax-2026/packets/WY.json', 'sha', '2329074512f074b00dafbd0713d5580daa5343ab630290973c7ffc46fa155d27')
  );

  v_ev_tx text := '5089f2f7ac764cfba6cf14c4bd116b5bf382e6787c7bf444a81d58f16329892b';
  v_pending public.finance_tax_ruleset_jurisdiction_reviews;
  v_approved public.finance_tax_ruleset_jurisdiction_reviews;
  v_bundle jsonb;
  v_items jsonb := '[]'::jsonb;
  v_packets jsonb := '[]'::jsonb;
  v_bundle_jurisdictions jsonb := '[]'::jsonb;
  v_entry jsonb;
  v_existing_status text;
  v_wave1_sha text := '284f0abde303df8c8afce4762c0d8ab546fc1b38cd61fb42e4853376c8dc6d65';
begin
  -- 0. Verify readiness and strict privilege boundary on replaced trigger function
  if public.finance_jurisdiction_review_technical_verifier_ready() is distinct from true then
    raise exception 'Expected technical_verifier_ready() = true';
  end if;
  if public.finance_jurisdiction_review_professional_verifier_ready() is distinct from false then
    raise exception 'Expected professional_verifier_ready() = false';
  end if;
  if has_function_privilege('anon', 'public.enforce_finance_governed_jurisdiction_publication()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.enforce_finance_governed_jurisdiction_publication()', 'EXECUTE')
     or has_function_privilege('service_role', 'public.enforce_finance_governed_jurisdiction_publication()', 'EXECUTE') then
    raise exception 'enforce_finance_governed_jurisdiction_publication() must have no direct role execute grants';
  end if;

  -- Seed an existing published V1 ruleset to verify failed publication never archives/mutates it
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, imported_by_clerk_user_id, published_at, published_by_clerk_user_id
  ) values (
    v_existing_pub_id, 'us-w2-income-payroll', 'us-federal-w2-2026-v1', 2026, '2026.1', 1, 'published',
    '{}'::jsonb, repeat('1', 64), '[]'::jsonb, '2026.1.json', v_source_sha, '{}'::jsonb, 'user_admin_1', now() - interval '1 day', 'user_admin_1'
  );

  -- === CASE 1: Technical approval with reviewerAttested = true MUST BE REJECTED ===
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, imported_by_clerk_user_id
  ) values (
    v_bad_attested_id, 'us-w2-income-payroll', 'us-federal-w2-2026-bad-att', 2026, '2026.4-bad1', 2, 'imported',
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'TX', 'taxYear', 2026, 'evidencePacketSha256', v_ev_tx, 'runtimeAuthorization', 'AUTHORIZED', 'authorizationMode', 'TECHNICAL_FOUNDER_VERIFIED', 'reviewerAttested', true)
    )),
    repeat('2', 64), '[]'::jsonb, 'bad1.json', v_source_sha, '{}'::jsonb, 'user_admin_1'
  );
  perform public.record_finance_tax_ruleset_source_verification(
    v_bad_attested_id, repeat('2', 64), v_source_sha, 'passed', 'official_source',
    v_rep, encode(extensions.digest(v_rep::text, 'sha256'), 'hex'), 'user_admin_1'
  );
  v_pending := public.append_finance_jurisdiction_review(
    v_bad_attested_id, 'TX', repeat('2', 64), 'tx-art', 'artifacts/tx.json', v_ev_tx, 'PENDING', null, 'user_admin_1', 'TX pending'
  );
  v_bundle := jsonb_build_object(
    'schemaVersion', 'immifin.finance.technical-verification-bundle.v1',
    'approvalMode', 'TECHNICAL_FOUNDER_VERIFIED',
    'taxYear', 2026,
    'verifiedAt', '2026-12-10T19:10:00Z',
    'ruleset', jsonb_build_object('canonicalRulesetId', 'us-federal-w2-2026-bad-att', 'rulesetKey', 'us-w2-income-payroll', 'version', '2026.4-bad1', 'canonicalSha256', repeat('2', 64)),
    'implementationRevision', jsonb_build_object('gitCommitSha', 'a4253dd', 'engineModules', jsonb_build_array('annualStateTaxEvaluator.ts')),
    'regressionSuite', jsonb_build_object('command', 'test', 'passed', true, 'totalCount', 400, 'failedCount', 0),
    'secondPassVerification', jsonb_build_object('completed', true, 'actorType', 'INTERNAL_TECHNICAL_CROSS_CHECK', 'methodology', 'check'),
    'jurisdictions', jsonb_build_array(jsonb_build_object('jurisdiction', 'TX', 'evidenceArtifactId', 'tx-art', 'evidenceArtifactPath', 'artifacts/tx.json', 'evidenceSha256', v_ev_tx, 'benchmarkPassed', true, 'benchmarkCaseCount', 18, 'secondPassVerified', true, 'unsupportedComponents', jsonb_build_array(), 'limitations', jsonb_build_array('W-2')))
  );
  perform public.record_technical_finance_jurisdiction_approval(
    v_bad_attested_id, 'TX', repeat('2', 64), 'tx-art', 'artifacts/tx.json', v_ev_tx, v_pending.id, 'user_admin_1', 'TX tech approval', now() - interval '1 minute', v_bundle_ref, v_bundle_sha, v_bundle
  );
  begin
    perform public.publish_finance_tax_ruleset(v_bad_attested_id, 'user_admin_1');
    raise exception 'Expected technical approval with reviewerAttested=true to fail publication';
  exception when others then
    if sqlerrm not like '%FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH%' then raise; end if;
  end;

  -- Confirm existing published 2026.1 ruleset was NOT archived or mutated by failed publication
  select status into v_existing_status from public.finance_tax_rulesets where id = v_existing_pub_id;
  if v_existing_status <> 'published' then
    raise exception 'Failed publication must not archive existing published ruleset, got %', v_existing_status;
  end if;

  -- === CASE 2: Missing authorizationMode on packet with technical approval MUST BE REJECTED ===
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, imported_by_clerk_user_id
  ) values (
    v_missing_mode_id, 'us-w2-income-payroll', 'us-federal-w2-2026-miss-mode', 2026, '2026.4-bad2', 2, 'imported',
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'TX', 'taxYear', 2026, 'evidencePacketSha256', v_ev_tx, 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', false)
    )),
    repeat('3', 64), '[]'::jsonb, 'bad2.json', v_source_sha, '{}'::jsonb, 'user_admin_1'
  );
  perform public.record_finance_tax_ruleset_source_verification(
    v_missing_mode_id, repeat('3', 64), v_source_sha, 'passed', 'official_source',
    v_rep, encode(extensions.digest(v_rep::text, 'sha256'), 'hex'), 'user_admin_1'
  );
  v_pending := public.append_finance_jurisdiction_review(
    v_missing_mode_id, 'TX', repeat('3', 64), 'tx-art', 'artifacts/tx.json', v_ev_tx, 'PENDING', null, 'user_admin_1', 'TX pending'
  );
  v_bundle := jsonb_set(jsonb_set(jsonb_set(v_bundle, '{ruleset,canonicalRulesetId}', '"us-federal-w2-2026-miss-mode"'::jsonb), '{ruleset,version}', '"2026.4-bad2"'::jsonb), '{ruleset,canonicalSha256}', to_jsonb(repeat('3', 64)));
  perform public.record_technical_finance_jurisdiction_approval(
    v_missing_mode_id, 'TX', repeat('3', 64), 'tx-art', 'artifacts/tx.json', v_ev_tx, v_pending.id, 'user_admin_1', 'TX tech approval', now() - interval '1 minute', v_bundle_ref, v_bundle_sha, v_bundle
  );
  begin
    perform public.publish_finance_tax_ruleset(v_missing_mode_id, 'user_admin_1');
    raise exception 'Expected missing authorizationMode to fail publication';
  exception when others then
    if sqlerrm not like '%FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH%' then raise; end if;
  end;

  -- === CASE 3: Mismatched authorizationMode (INDEPENDENT_PROFESSIONAL_ATTESTED packet vs TECHNICAL approval) MUST BE REJECTED ===
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, imported_by_clerk_user_id
  ) values (
    v_mismatch_mode_id, 'us-w2-income-payroll', 'us-federal-w2-2026-mismatch', 2026, '2026.4-bad3', 2, 'imported',
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'TX', 'taxYear', 2026, 'evidencePacketSha256', v_ev_tx, 'runtimeAuthorization', 'AUTHORIZED', 'authorizationMode', 'INDEPENDENT_PROFESSIONAL_ATTESTED', 'reviewerAttested', false)
    )),
    repeat('4', 64), '[]'::jsonb, 'bad3.json', v_source_sha, '{}'::jsonb, 'user_admin_1'
  );
  perform public.record_finance_tax_ruleset_source_verification(
    v_mismatch_mode_id, repeat('4', 64), v_source_sha, 'passed', 'official_source',
    v_rep, encode(extensions.digest(v_rep::text, 'sha256'), 'hex'), 'user_admin_1'
  );
  v_pending := public.append_finance_jurisdiction_review(
    v_mismatch_mode_id, 'TX', repeat('4', 64), 'tx-art', 'artifacts/tx.json', v_ev_tx, 'PENDING', null, 'user_admin_1', 'TX pending'
  );
  v_bundle := jsonb_set(jsonb_set(jsonb_set(v_bundle, '{ruleset,canonicalRulesetId}', '"us-federal-w2-2026-mismatch"'::jsonb), '{ruleset,version}', '"2026.4-bad3"'::jsonb), '{ruleset,canonicalSha256}', to_jsonb(repeat('4', 64)));
  perform public.record_technical_finance_jurisdiction_approval(
    v_mismatch_mode_id, 'TX', repeat('4', 64), 'tx-art', 'artifacts/tx.json', v_ev_tx, v_pending.id, 'user_admin_1', 'TX tech approval', now() - interval '1 minute', v_bundle_ref, v_bundle_sha, v_bundle
  );
  begin
    perform public.publish_finance_tax_ruleset(v_mismatch_mode_id, 'user_admin_1');
    raise exception 'Expected mismatched authorizationMode to fail publication';
  exception when others then
    if sqlerrm not like '%FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH%' then raise; end if;
  end;

  -- === CASE 4: Revoked technical approval blocks publication ===
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, imported_by_clerk_user_id
  ) values (
    v_revoked_id, 'us-w2-income-payroll', 'us-federal-w2-2026-revoked', 2026, '2026.4-bad4', 2, 'imported',
    jsonb_build_object('stateIncomeTaxRulesets', jsonb_build_array(
      jsonb_build_object('stateCode', 'TX', 'taxYear', 2026, 'evidencePacketSha256', v_ev_tx, 'runtimeAuthorization', 'AUTHORIZED', 'authorizationMode', 'TECHNICAL_FOUNDER_VERIFIED', 'reviewerAttested', false)
    )),
    repeat('5', 64), '[]'::jsonb, 'bad4.json', v_source_sha, '{}'::jsonb, 'user_admin_1'
  );
  perform public.record_finance_tax_ruleset_source_verification(
    v_revoked_id, repeat('5', 64), v_source_sha, 'passed', 'official_source',
    v_rep, encode(extensions.digest(v_rep::text, 'sha256'), 'hex'), 'user_admin_1'
  );
  v_pending := public.append_finance_jurisdiction_review(
    v_revoked_id, 'TX', repeat('5', 64), 'tx-art', 'artifacts/tx.json', v_ev_tx, 'PENDING', null, 'user_admin_1', 'TX pending'
  );
  v_bundle := jsonb_set(jsonb_set(jsonb_set(v_bundle, '{ruleset,canonicalRulesetId}', '"us-federal-w2-2026-revoked"'::jsonb), '{ruleset,version}', '"2026.4-bad4"'::jsonb), '{ruleset,canonicalSha256}', to_jsonb(repeat('5', 64)));
  v_approved := public.record_technical_finance_jurisdiction_approval(
    v_revoked_id, 'TX', repeat('5', 64), 'tx-art', 'artifacts/tx.json', v_ev_tx, v_pending.id, 'user_admin_1', 'TX tech approval', now() - interval '1 minute', v_bundle_ref, v_bundle_sha, v_bundle
  );
  perform public.append_finance_jurisdiction_review(
    v_revoked_id, 'TX', repeat('5', 64), null, null, null, 'REVOKED', v_approved.id, 'user_admin_1', 'Revoke TX'
  );
  begin
    perform public.publish_finance_tax_ruleset(v_revoked_id, 'user_admin_1');
    raise exception 'Expected revoked approval to block publication';
  exception when others then
    if sqlerrm not like '%FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH%' then raise; end if;
  end;

  -- === CASE 5: All 9 Wave 1 jurisdictions (candidate 2026.4 contract + committed bundle lineage) publish cleanly with reviewerAttested=false ===
  for v_entry in select * from jsonb_array_elements(v_wave1_states)
  loop
    v_packets := v_packets || jsonb_build_array(jsonb_build_object(
      'stateCode', v_entry ->> 'code',
      'taxYear', 2026,
      'evidencePacketSha256', v_entry ->> 'sha',
      'runtimeAuthorization', 'AUTHORIZED',
      'authorizationMode', 'TECHNICAL_FOUNDER_VERIFIED',
      'reviewerAttested', false
    ));
    v_bundle_jurisdictions := v_bundle_jurisdictions || jsonb_build_array(jsonb_build_object(
      'jurisdiction', v_entry ->> 'code',
      'evidenceArtifactId', v_entry ->> 'id',
      'evidenceArtifactPath', v_entry ->> 'path',
      'evidenceSha256', v_entry ->> 'sha',
      'benchmarkPassed', true,
      'benchmarkCaseCount', 18,
      'secondPassVerified', true,
      'unsupportedComponents', jsonb_build_array(),
      'limitations', jsonb_build_array('W-2')
    ));
  end loop;

  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, imported_by_clerk_user_id
  ) values (
    v_wave1_id, 'us-w2-income-payroll', 'us-federal-w2-2026-v4-wave1-candidate', 2026, '2026.4', 2, 'imported',
    jsonb_build_object('stateIncomeTaxRulesets', v_packets),
    v_wave1_sha, '[]'::jsonb, '2026.4-wave1.json', v_source_sha, '{}'::jsonb, 'user_admin_1'
  );

  perform public.record_finance_tax_ruleset_source_verification(
    v_wave1_id, v_wave1_sha, v_source_sha, 'passed', 'official_source',
    v_rep, encode(extensions.digest(v_rep::text, 'sha256'), 'hex'), 'user_admin_1'
  );

  -- Missing approvals must block Wave 1 publication before batch approval
  begin
    perform public.publish_finance_tax_ruleset(v_wave1_id, 'user_admin_1');
    raise exception 'Expected Wave 1 publication without approvals to fail';
  exception when others then
    if sqlerrm not like '%FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH%' then raise; end if;
  end;

  for v_entry in select * from jsonb_array_elements(v_wave1_states)
  loop
    v_pending := public.append_finance_jurisdiction_review(
      v_wave1_id, v_entry ->> 'code', v_wave1_sha,
      v_entry ->> 'id', v_entry ->> 'path', v_entry ->> 'sha',
      'PENDING', null, 'user_admin_1', 'Wave 1 pending'
    );
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'jurisdiction', v_entry ->> 'code',
      'supersedesId', v_pending.id,
      'evidenceArtifactId', v_entry ->> 'id',
      'evidenceArtifactPath', v_entry ->> 'path',
      'evidenceSha256', v_entry ->> 'sha'
    ));
  end loop;

  v_bundle := jsonb_build_object(
    'schemaVersion', 'immifin.finance.technical-verification-bundle.v1',
    'approvalMode', 'TECHNICAL_FOUNDER_VERIFIED',
    'taxYear', 2026,
    'verifiedAt', '2026-12-10T19:10:00Z',
    'ruleset', jsonb_build_object('canonicalRulesetId', 'us-federal-w2-2026-v4-wave1-candidate', 'rulesetKey', 'us-w2-income-payroll', 'version', '2026.4', 'canonicalSha256', v_wave1_sha),
    'implementationRevision', jsonb_build_object('gitCommitSha', '7cc5762', 'engineModules', jsonb_build_array('annualStateTaxEvaluator.ts')),
    'regressionSuite', jsonb_build_object('command', 'test', 'passed', true, 'totalCount', 400, 'failedCount', 0),
    'secondPassVerification', jsonb_build_object('completed', true, 'actorType', 'INTERNAL_TECHNICAL_CROSS_CHECK', 'methodology', 'Wave 1 cross-check'),
    'jurisdictions', v_bundle_jurisdictions
  );

  perform * from public.record_technical_finance_jurisdiction_approvals_batch(
    v_wave1_id, v_wave1_sha, 'user_admin_1', 'Atomic 9-state Wave 1 technical approval',
    now() - interval '1 minute', v_bundle_ref, v_bundle_sha, v_bundle, v_items
  );

  -- Now publish_finance_tax_ruleset MUST SUCCEED atomically for all 9 Wave 1 states!
  perform public.publish_finance_tax_ruleset(v_wave1_id, 'user_admin_1');

  select status into v_existing_status from public.finance_tax_rulesets where id = v_wave1_id;
  if v_existing_status <> 'published' then
    raise exception 'Expected Wave 1 candidate 2026.4 to be published, got %', v_existing_status;
  end if;
  select status into v_existing_status from public.finance_tax_rulesets where id = v_existing_pub_id;
  if v_existing_status <> 'archived' then
    raise exception 'Expected prior published 2026.1 to be archived atomically on successful publication, got %', v_existing_status;
  end if;
end $$;

rollback;
