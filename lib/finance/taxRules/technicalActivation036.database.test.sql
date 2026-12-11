-- FIN-01-TAX-018B.3D.2 — Disposable PostgreSQL 17.6 validation for migration 036
-- (TECHNICAL_FOUNDER_VERIFIED activation only; INDEPENDENT_PROFESSIONAL_ATTESTED remains disabled).
-- Runs inside a single rolled-back transaction so zero test state persists.

begin;

do $$
declare
  v_ruleset_id uuid := '36363636-3636-4636-8636-363636363036';
  v_canonical_sha text := repeat('e', 64);
  v_source_sha text := repeat('f', 64);
  v_ev_tx text := repeat('4', 64);
  v_ev_ca text := repeat('5', 64);
  v_bundle_sha text := repeat('6', 64);
  v_rep constant jsonb := jsonb_build_object(
    'summary', 'Migration 036 disposable validation',
    'methodology', 'Disposable PG 17.6',
    'reviewedSources', jsonb_build_array(
      jsonb_build_object('authority', 'IRS/State', 'title', 'Official', 'citation', 'C1', 'url', null, 'publishedDate', null)
    ),
    'findings', '[]'::jsonb
  );
  v_tx_pending public.finance_tax_ruleset_jurisdiction_reviews;
  v_ca_pending public.finance_tax_ruleset_jurisdiction_reviews;
  v_tx_approved public.finance_tax_ruleset_jurisdiction_reviews;
  v_snapshot jsonb;
  v_bundle jsonb;
  v_count integer;
begin
  -- 1. Mode-specific readiness flags after migration 036
  if public.finance_jurisdiction_review_technical_verifier_ready() is distinct from true then
    raise exception 'Expected technical_verifier_ready() = true after migration 036';
  end if;
  if public.finance_jurisdiction_review_professional_verifier_ready() is distinct from false then
    raise exception 'Expected professional_verifier_ready() = false after migration 036';
  end if;
  if public.finance_jurisdiction_review_verifier_ready() is distinct from true then
    raise exception 'Expected verifier_ready() = true after migration 036';
  end if;

  -- 2. Strict privilege boundaries remain intact
  if has_function_privilege('anon', 'public.finance_jurisdiction_review_technical_verifier_ready()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.finance_jurisdiction_review_technical_verifier_ready()', 'EXECUTE')
     or has_function_privilege('service_role', 'public.finance_jurisdiction_review_technical_verifier_ready()', 'EXECUTE') then
    raise exception 'technical_verifier_ready() must have no direct role execute grants';
  end if;
  if has_function_privilege('anon', 'public.finance_jurisdiction_review_professional_verifier_ready()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.finance_jurisdiction_review_professional_verifier_ready()', 'EXECUTE')
     or has_function_privilege('service_role', 'public.finance_jurisdiction_review_professional_verifier_ready()', 'EXECUTE') then
    raise exception 'professional_verifier_ready() must have no direct role execute grants';
  end if;
  if has_function_privilege('anon', 'public.record_technical_finance_jurisdiction_approvals_batch(uuid, text, text, text, timestamptz, text, text, jsonb, jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.record_technical_finance_jurisdiction_approvals_batch(uuid, text, text, text, timestamptz, text, text, jsonb, jsonb)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.record_technical_finance_jurisdiction_approvals_batch(uuid, text, text, text, timestamptz, text, text, jsonb, jsonb)', 'EXECUTE') then
    raise exception 'Batch approval RPC privilege boundary violated';
  end if;

  -- Seed synthetic candidate requesting TX & CA runtime authorization
  insert into public.finance_tax_rulesets (
    id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
    canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
    validation_report, imported_by_clerk_user_id
  ) values (
    v_ruleset_id, 'us_w2_income_payroll', 'us-federal-w2-2026-m036-test', 2026, '2026.3-m036', 2, 'imported',
    jsonb_build_object(
      'stateIncomeTaxRulesets', jsonb_build_array(
        jsonb_build_object('stateCode', 'TX', 'taxYear', 2026, 'evidencePacketSha256', v_ev_tx, 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', true),
        jsonb_build_object('stateCode', 'CA', 'taxYear', 2026, 'evidencePacketSha256', v_ev_ca, 'runtimeAuthorization', 'AUTHORIZED', 'reviewerAttested', true)
      )
    ),
    v_canonical_sha, '[]'::jsonb, 'm036.json', v_source_sha, '{}'::jsonb, 'user_admin_1'
  );

  perform public.record_finance_tax_ruleset_source_verification(
    v_ruleset_id, v_canonical_sha, v_source_sha, 'passed', 'official_source',
    v_rep, encode(extensions.digest(v_rep::text, 'sha256'), 'hex'), 'user_admin_1'
  );

  -- 3. Snapshot reader reflects technical=true, professional=false, 0 decisions
  v_snapshot := public.read_finance_governed_jurisdiction_reviews(v_ruleset_id);
  if v_snapshot ->> 'technicalVerifierReady' <> 'true'
     or v_snapshot ->> 'professionalVerifierReady' <> 'false'
     or v_snapshot ->> 'verifierReady' <> 'true'
     or jsonb_array_length(v_snapshot -> 'decisions') <> 0 then
    raise exception 'Unexpected post-036 snapshot: %', v_snapshot;
  end if;

  -- 4. Activation alone authorizes ZERO jurisdictions: publication MUST fail closed without approvals
  begin
    update public.finance_tax_rulesets
    set status = 'published', published_at = now(), published_by_clerk_user_id = 'user_admin_1'
    where id = v_ruleset_id;
    raise exception 'Expected publication without approvals to fail closed';
  exception when others then
    if sqlerrm not like '%FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH%' then raise; end if;
  end;

  v_tx_pending := public.append_finance_jurisdiction_review(
    v_ruleset_id, 'TX', v_canonical_sha, 'tx-art', 'artifacts/tx.json', v_ev_tx, 'PENDING', null, 'user_admin_1', 'TX pending'
  );
  v_ca_pending := public.append_finance_jurisdiction_review(
    v_ruleset_id, 'CA', v_canonical_sha, 'ca-art', 'artifacts/ca.json', v_ev_ca, 'PENDING', null, 'user_admin_1', 'CA pending'
  );

  -- 5. Professional approval path via append_finance_jurisdiction_review remains permanently disabled
  begin
    perform public.append_finance_jurisdiction_review(
      v_ruleset_id, 'TX', v_canonical_sha, 'tx-art', 'artifacts/tx.json', v_ev_tx, 'APPROVED', v_tx_pending.id, 'user_admin_1', 'Should fail'
    );
    raise exception 'Expected professional approval path to remain disabled';
  exception when others then
    if sqlerrm not like '%JURISDICTION_REVIEW_VERIFIER_UNAVAILABLE%' then raise; end if;
  end;

  -- 6. Invalid bundle payload rejected by batch RPC even with technical mode active
  begin
    perform * from public.record_technical_finance_jurisdiction_approvals_batch(
      v_ruleset_id, v_canonical_sha, 'user_admin_1', 'Invalid bundle', now() - interval '1 minute',
      'bundles/invalid.json', v_bundle_sha, jsonb_build_object('schemaVersion', 'wrong'),
      jsonb_build_array(jsonb_build_object('jurisdiction', 'TX', 'supersedesId', v_tx_pending.id, 'evidenceArtifactId', 'tx-art', 'evidenceArtifactPath', 'artifacts/tx.json', 'evidenceSha256', v_ev_tx))
    );
    raise exception 'Expected invalid bundle to be rejected';
  exception when others then
    if sqlerrm not like '%JURISDICTION_REVIEW_INVALID_BUNDLE%' then raise; end if;
  end;

  -- 7. Valid batch approval commits both TX & CA atomically, then revocation blocks publication
  v_bundle := jsonb_build_object(
    'schemaVersion', 'immifin.finance.technical-verification-bundle.v1',
    'approvalMode', 'TECHNICAL_FOUNDER_VERIFIED',
    'taxYear', 2026,
    'verifiedAt', '2026-12-10T10:00:00Z',
    'ruleset', jsonb_build_object('canonicalRulesetId', 'us-federal-w2-2026-m036-test', 'rulesetKey', 'us_w2_income_payroll', 'version', '2026.3-m036', 'canonicalSha256', v_canonical_sha),
    'implementationRevision', jsonb_build_object('gitCommitSha', 'bebf1b8', 'engineModules', jsonb_build_array('annualStateTaxEvaluator.ts')),
    'regressionSuite', jsonb_build_object('command', 'test', 'passed', true, 'totalCount', 395, 'failedCount', 0),
    'secondPassVerification', jsonb_build_object('completed', true, 'actorType', 'INTERNAL_TECHNICAL_CROSS_CHECK', 'methodology', 'official source check'),
    'jurisdictions', jsonb_build_array(
      jsonb_build_object('jurisdiction', 'TX', 'evidenceArtifactId', 'tx-art', 'evidenceArtifactPath', 'artifacts/tx.json', 'evidenceSha256', v_ev_tx, 'benchmarkPassed', true, 'benchmarkCaseCount', 10, 'secondPassVerified', true, 'unsupportedComponents', jsonb_build_array(), 'limitations', jsonb_build_array('W-2')),
      jsonb_build_object('jurisdiction', 'CA', 'evidenceArtifactId', 'ca-art', 'evidenceArtifactPath', 'artifacts/ca.json', 'evidenceSha256', v_ev_ca, 'benchmarkPassed', true, 'benchmarkCaseCount', 12, 'secondPassVerified', true, 'unsupportedComponents', jsonb_build_array('localIncomeTax'), 'limitations', jsonb_build_array('W-2'))
    )
  );

  select count(*) into v_count
  from public.record_technical_finance_jurisdiction_approvals_batch(
    v_ruleset_id, v_canonical_sha, 'user_admin_1', 'Atomic TX+CA approval', now() - interval '1 minute',
    'bundles/m036.json', v_bundle_sha, v_bundle,
    jsonb_build_array(
      jsonb_build_object('jurisdiction', 'TX', 'supersedesId', v_tx_pending.id, 'evidenceArtifactId', 'tx-art', 'evidenceArtifactPath', 'artifacts/tx.json', 'evidenceSha256', v_ev_tx),
      jsonb_build_object('jurisdiction', 'CA', 'supersedesId', v_ca_pending.id, 'evidenceArtifactId', 'ca-art', 'evidenceArtifactPath', 'artifacts/ca.json', 'evidenceSha256', v_ev_ca)
    )
  );
  if v_count <> 2 then
    raise exception 'Expected 2 approved rows, got %', v_count;
  end if;

  select * into v_tx_approved
  from public.finance_tax_ruleset_jurisdiction_reviews
  where tax_ruleset_id = v_ruleset_id and jurisdiction = 'TX'
  order by event_number desc limit 1;

  -- Append-only immutability on reviews preserved
  begin
    update public.finance_tax_ruleset_jurisdiction_reviews set reason = 'tamper' where id = v_tx_approved.id;
    raise exception 'Expected review update to fail';
  exception when others then
    if sqlerrm not like '%JURISDICTION_REVIEW_APPEND_ONLY%' then raise; end if;
  end;

  -- Revoking TX immediately blocks publication
  perform public.append_finance_jurisdiction_review(
    v_ruleset_id, 'TX', v_canonical_sha, null, null, null, 'REVOKED', v_tx_approved.id, 'user_admin_1', 'Revoke TX'
  );
  begin
    update public.finance_tax_rulesets
    set status = 'published', published_at = now(), published_by_clerk_user_id = 'user_admin_1'
    where id = v_ruleset_id;
    raise exception 'Expected publication after TX revocation to fail';
  exception when others then
    if sqlerrm not like '%FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH%' then raise; end if;
  end;

  -- Historical ruleset immutability preserved
  begin
    update public.finance_tax_rulesets set canonical_sha256 = repeat('0', 64) where id = v_ruleset_id;
    raise exception 'Expected canonical_sha256 mutation to fail';
  exception when others then
    if sqlerrm not like '%FINANCE_TAX_RULESET_IMMUTABLE%' then raise; end if;
  end;
end $$;

rollback;
