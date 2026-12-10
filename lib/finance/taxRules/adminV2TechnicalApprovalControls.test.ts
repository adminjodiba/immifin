import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { isMutatingSupabaseRpc, WriteFrozenError } from "@/lib/platform/writeFreeze";
import {
  AdminTaxRulesJurisdictionReviewError,
  createAdminTaxRulesJurisdictionReviewService,
} from "./adminTaxRulesJurisdictionReviews";
import {
  buildDevAdminV2PreviewScenarios,
  evaluatePreviewScenarioReadiness,
} from "./adminV2JurisdictionPreviewFixture";
import { APPROVE_DISABLED_REASON } from "./adminV2JurisdictionReadiness";
import { hashTechnicalVerificationBundle } from "./technicalVerificationBundle";
import {
  LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL,
  TECHNICAL_APPROVAL_MODE,
} from "./technicalVerificationBundleTypes";

describe("FIN-01-TAX-018B.3C / 018B.3C.1 — Admin V2 Technical Verification Approval Controls", () => {
  it("verifies all 7 synthetic DEV preview scenarios, two-tier terminology, revocation history, and disabled controls", () => {
    const scenarios = buildDevAdminV2PreviewScenarios();

    // 1. Disabled individual controls when migrations are unavailable
    const migUnavail = evaluatePreviewScenarioReadiness(
      scenarios.migrations_unavailable,
      scenarios.migrations_unavailable.initialHistoryByJurisdiction,
    );
    assert.equal(migUnavail.contractStatus, "migrations_unavailable");
    assert.equal(migUnavail.tieredGovernanceMigrationAvailable, false);
    assert.equal(migUnavail.technicalVerificationReadiness.status, "unavailable");
    assert.equal(migUnavail.professionalAttestationReadiness.status, "unavailable");
    assert.equal(migUnavail.jurisdictions.every((row) => !row.allowedActions.canApproveTechnicalBase), true);
    assert.equal(migUnavail.jurisdictions.every((row) => row.allowedActions.canApprove === false), true);

    // 2. Disabled individual controls when technical authorization is disabled
    const techDisabled = evaluatePreviewScenarioReadiness(
      scenarios.technical_auth_disabled,
      scenarios.technical_auth_disabled.initialHistoryByJurisdiction,
    );
    assert.equal(techDisabled.tieredGovernanceMigrationAvailable, true);
    assert.equal(techDisabled.technicalVerifierReady, false);
    assert.equal(techDisabled.professionalVerifierReady, false);
    assert.equal(techDisabled.technicalVerificationReadiness.status, "disabled");
    assert.equal(techDisabled.professionalAttestationReadiness.status, "disabled");
    assert.equal(techDisabled.independentReviewerApproval.label, "Blocked (jurisdiction authorization required)");
    assert.equal(techDisabled.jurisdictions.every((row) => !row.allowedActions.canApproveTechnicalBase), true);
    assert.equal(techDisabled.jurisdictions.every((row) => row.allowedActions.canApprove === false), true);

    // 3. Disabled individual and bulk controls for invalid/missing bundles
    const invalidBundle = evaluatePreviewScenarioReadiness(
      scenarios.invalid_or_missing_bundle,
      scenarios.invalid_or_missing_bundle.initialHistoryByJurisdiction,
    );
    assert.equal(invalidBundle.technicalVerifierReady, true);
    assert.equal(invalidBundle.professionalVerifierReady, false);
    assert.equal(scenarios.invalid_or_missing_bundle.initialPreflight?.bundleHashMatches, false);
    assert.equal(scenarios.invalid_or_missing_bundle.initialPreflight?.errorCode, "BUNDLE_HASH_MISMATCH");
    assert.equal(scenarios.invalid_or_missing_bundle.initialPreflight?.byJurisdiction.GA?.valid, false);
    assert.equal(scenarios.invalid_or_missing_bundle.initialPreflight?.byJurisdiction.NC?.valid, false);

    // 4. Valid bundle with approval eligibility; unverified jurisdictions cannot be selected or approved
    const validEligible = evaluatePreviewScenarioReadiness(
      scenarios.valid_bundle_eligible,
      scenarios.valid_bundle_eligible.initialHistoryByJurisdiction,
    );
    assert.equal(validEligible.technicalVerifierReady, true);
    assert.equal(validEligible.professionalVerifierReady, false);
    assert.equal(scenarios.valid_bundle_eligible.initialPreflight?.bundleHashMatches, true);
    assert.equal(scenarios.valid_bundle_eligible.initialPreflight?.errorCode, null);
    for (const code of ["GA", "NC", "CA"] as const) {
      const row = validEligible.jurisdictions.find((j) => j.jurisdiction === code)!;
      assert.equal(row.allowedActions.canApproveTechnicalBase, true);
      assert.equal(row.allowedActions.canApprove, false);
      assert.equal(scenarios.valid_bundle_eligible.initialPreflight?.byJurisdiction[code]?.valid, true);
    }
    const wy = validEligible.jurisdictions.find((j) => j.jurisdiction === "WY")!;
    assert.equal(wy.allowedActions.canApproveTechnicalBase, false);
    assert.equal(scenarios.valid_bundle_eligible.initialPreflight?.byJurisdiction.WY?.valid, false);

    // 5. Simulated technical approval uses locked provenance & NULL independent_reviewer_id
    const approved = evaluatePreviewScenarioReadiness(
      scenarios.simulated_technical_approved,
      scenarios.simulated_technical_approved.initialHistoryByJurisdiction,
    );
    assert.equal(approved.publicationReadiness.eligible, true);
    assert.equal(approved.summary.actualRuntimeAuthorizedCount, 1);
    assert.equal(approved.professionalVerifierReady, false);
    const gaApproved = approved.jurisdictions.find((j) => j.jurisdiction === "GA")!;
    assert.equal(gaApproved.reviewerProvenance?.approvalMode, TECHNICAL_APPROVAL_MODE);
    assert.equal(gaApproved.reviewerProvenance?.approvalModeLabel, LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL);
    assert.equal(gaApproved.reviewerProvenance?.independentReviewerId, null);
    assert.ok(gaApproved.reviewerProvenance?.verificationBundleSha256);

    // 6. Revocation preserves PENDING, APPROVED, and REVOKED history and drops publication eligibility
    const preRevoke = evaluatePreviewScenarioReadiness(
      scenarios.revocation_loses_eligibility,
      scenarios.revocation_loses_eligibility.initialHistoryByJurisdiction,
    );
    assert.equal(preRevoke.publicationReadiness.eligible, true);
    const txHistory = scenarios.revocation_loses_eligibility.initialHistoryByJurisdiction.TX;
    assert.deepEqual(
      txHistory.map((e) => e.decision),
      ["REVOKED", "APPROVED", "PENDING"],
    );
    assert.equal(txHistory[1].approval_mode, TECHNICAL_APPROVAL_MODE);

    const postRevokeHistory = {
      ...scenarios.revocation_loses_eligibility.initialHistoryByJurisdiction,
      GA: [
        {
          ...scenarios.revocation_loses_eligibility.initialHistoryByJurisdiction.GA[0],
          id: "80000000-0000-4000-8000-000000000099",
          event_number: 3,
          decision: "REVOKED" as const,
          approval_mode: null,
          verification_bundle_reference: null,
          verification_bundle_sha256: null,
          reviewer_decided_at: null,
        },
        ...scenarios.revocation_loses_eligibility.initialHistoryByJurisdiction.GA,
      ],
    };
    assert.deepEqual(
      postRevokeHistory.GA.map((e) => e.decision),
      ["REVOKED", "APPROVED", "PENDING"],
    );
    const postRevoke = evaluatePreviewScenarioReadiness(
      scenarios.revocation_loses_eligibility,
      postRevokeHistory,
    );
    assert.equal(postRevoke.summary.actualRuntimeAuthorizedCount, 0);
    assert.equal(postRevoke.publicationReadiness.eligible, false);

    // 7. Independent professional attestation remains disabled across all scenarios
    const blocked = evaluatePreviewScenarioReadiness(
      scenarios.governed_blocked,
      scenarios.governed_blocked.initialHistoryByJurisdiction,
    );
    assert.equal(blocked.professionalVerifierReady, false);
    assert.equal(blocked.professionalAttestationReadiness.status, "disabled");
    assert.equal(blocked.independentReviewerApproval.label, "Blocked (jurisdiction authorization required)");
    assert.match(APPROVE_DISABLED_REASON, /Independent professional attestation \(Tier 2\) is disabled/);
  });

  it("rejects fabricated self-consistent JSON with matching SHA-256 and hash-only submissions unless backed by a committed server-trusted artifact", async () => {
    const scenarios = buildDevAdminV2PreviewScenarios();
    const eligible = scenarios.valid_bundle_eligible;
    const recordedCalls: unknown[] = [];

    // Default service uses the real server-trusted committed bundle registry (currently empty).
    const strictService = createAdminTaxRulesJurisdictionReviewService({
      authorize: async () => "user_admin_founder",
      getRuleset: async () => eligible.detail,
      append: async () => ({ data: null, error: null }),
      list: async () => ({ data: [], error: null }),
      recordTechnicalApproval: async (params) => {
        recordedCalls.push(params);
        return { data: { id: "99999999-0000-4000-8000-000000000001", decision: "APPROVED" }, error: null };
      },
    });

    // Fabricated self-consistent JSON with matching self-calculated SHA-256 MUST fail closed
    const fabricatedPayload = {
      ...eligible.sampleBundlePayload!,
      regressionSuite: {
        command: "fabricated-command",
        passed: true as const,
        totalCount: 999,
        failedCount: 0 as const,
      },
    };
    const fabricatedSha = hashTechnicalVerificationBundle(fabricatedPayload);

    const untrustedPreflight = await strictService.preflightTechnicalVerificationBundle(
      eligible.detail.id,
      async () => ({
        verificationBundleReference: "fabricated/admin-uploaded-bundle.json",
        verificationBundleSha256: fabricatedSha,
        verificationBundlePayload: fabricatedPayload,
      }),
    );
    assert.equal(untrustedPreflight.errorCode, "UNTRUSTED_BUNDLE_ARTIFACT");
    assert.equal(untrustedPreflight.byJurisdiction.GA.valid, false);

    await assert.rejects(
      () =>
        strictService.recordTechnicalApprovalFromRequest(eligible.detail.id, async () => ({
          jurisdiction: "GA",
          supersedesId: eligible.initialHistoryByJurisdiction.GA[0].id,
          canonicalSha256: eligible.detail.canonicalSha256,
          reason: "Attempt to approve with fabricated JSON and self-calculated SHA-256",
          verificationBundleReference: "fabricated/admin-uploaded-bundle.json",
          verificationBundleSha256: fabricatedSha,
          verificationBundlePayload: fabricatedPayload,
        })),
      (error: unknown) =>
        error instanceof AdminTaxRulesJurisdictionReviewError &&
        error.status === 409 &&
        (error.code === "REVIEW_INVALID_BUNDLE" || error.code === "REVIEW_LINEAGE_MISMATCH"),
    );
    assert.equal(recordedCalls.length, 0);

    // Hash-only submission (missing payload) fails closed with 0 RPC calls
    await assert.rejects(
      () =>
        strictService.recordTechnicalApprovalFromRequest(eligible.detail.id, async () => ({
          jurisdiction: "GA",
          supersedesId: eligible.initialHistoryByJurisdiction.GA[0].id,
          canonicalSha256: eligible.detail.canonicalSha256,
          reason: "Hash-only approval attempt",
          verificationBundleReference: eligible.sampleBundleReference,
          verificationBundleSha256: eligible.sampleBundleSha256,
          verificationBundlePayload: null,
        })),
      (error: unknown) =>
        error instanceof AdminTaxRulesJurisdictionReviewError &&
        error.status === 409 &&
        (error.code === "REVIEW_INVALID_BUNDLE" || error.code === "REVIEW_LINEAGE_MISMATCH"),
    );
    assert.equal(recordedCalls.length, 0);
  });

  it("validates committed artifacts server-side and routes bulk approvals through one atomic batch RPC with write-freeze protection", async () => {
    const scenarios = buildDevAdminV2PreviewScenarios();
    const eligible = scenarios.valid_bundle_eligible;
    const committedRef = eligible.sampleBundleReference!;
    const committedBundle = eligible.sampleBundlePayload!;

    assert.equal(isMutatingSupabaseRpc("record_technical_finance_jurisdiction_approvals_batch"), true);

    const singleCalls: unknown[] = [];
    const batchCalls: unknown[] = [];
    const committedService = createAdminTaxRulesJurisdictionReviewService({
      authorize: async () => "user_admin_founder",
      getRuleset: async () => eligible.detail,
      append: async () => ({ data: null, error: null }),
      list: async () => ({ data: [], error: null }),
      resolveCommittedBundle: (ref) => (ref === committedRef ? committedBundle : null),
      recordTechnicalApproval: async (params) => {
        singleCalls.push(params);
        return { data: { id: "99999999-0000-4000-8000-000000000001", decision: "APPROVED" }, error: null };
      },
      recordTechnicalApprovalsBatch: async (params) => {
        batchCalls.push(params);
        return {
          data: params.p_items.map((item, idx) => ({
            id: `99999999-0000-4000-8000-00000000001${idx}`,
            jurisdiction: item.jurisdiction,
            decision: "APPROVED",
          })),
          error: null,
        };
      },
    });

    // Valid committed preflight passes with 0 DB writes
    const preflight = await committedService.preflightTechnicalVerificationBundle(
      eligible.detail.id,
      async () => ({
        verificationBundleReference: committedRef,
        verificationBundleSha256: eligible.sampleBundleSha256,
        verificationBundlePayload: committedBundle,
      }),
    );
    assert.equal(preflight.bundleHashMatches, true);
    assert.equal(preflight.rulesetBindingMatches, true);
    assert.equal(preflight.errorCode, null);
    assert.equal(preflight.byJurisdiction.GA.valid, true);
    assert.equal(preflight.byJurisdiction.WY.valid, false);
    assert.equal(singleCalls.length, 0);
    assert.equal(batchCalls.length, 0);

    // Tampered caller payload against a real committed reference fails closed
    const tamperedPreflight = await committedService.preflightTechnicalVerificationBundle(
      eligible.detail.id,
      async () => ({
        verificationBundleReference: committedRef,
        verificationBundleSha256: eligible.sampleBundleSha256,
        verificationBundlePayload: { ...committedBundle, verifiedAt: "2026-12-08T18:00:01.000Z" },
      }),
    );
    assert.equal(tamperedPreflight.errorCode, "UNTRUSTED_BUNDLE_ARTIFACT");
    assert.equal(tamperedPreflight.byJurisdiction.GA.valid, false);

    // Bulk request including an unverified/uncovered jurisdiction (WY) fails closed BEFORE any RPC write
    await assert.rejects(
      () =>
        committedService.recordTechnicalApprovalFromRequest(eligible.detail.id, async () => ({
          items: [
            { jurisdiction: "GA", supersedesId: eligible.initialHistoryByJurisdiction.GA[0].id },
            { jurisdiction: "WY", supersedesId: "60000000-0000-4000-8000-000000000099" },
          ],
          canonicalSha256: eligible.detail.canonicalSha256,
          reason: "Bulk attempt with unverified WY",
          verificationBundleReference: committedRef,
          verificationBundleSha256: eligible.sampleBundleSha256,
          verificationBundlePayload: committedBundle,
        })),
      (error: unknown) =>
        error instanceof AdminTaxRulesJurisdictionReviewError &&
        error.status === 409 &&
        (error.code === "REVIEW_INVALID_BUNDLE" || error.code === "REVIEW_LINEAGE_MISMATCH"),
    );
    assert.equal(singleCalls.length, 0);
    assert.equal(batchCalls.length, 0);

    // Valid bulk subset invokes ONE atomic batch RPC call (never sequential individual RPCs)
    const batchResult = await committedService.recordTechnicalApprovalFromRequest(
      eligible.detail.id,
      async () => ({
        items: [
          { jurisdiction: "GA", supersedesId: eligible.initialHistoryByJurisdiction.GA[0].id },
          { jurisdiction: "NC", supersedesId: eligible.initialHistoryByJurisdiction.NC[0].id },
        ],
        canonicalSha256: eligible.detail.canonicalSha256,
        reason: "Atomic batch approval for GA and NC",
        verificationBundleReference: committedRef,
        verificationBundleSha256: eligible.sampleBundleSha256,
        verificationBundlePayload: committedBundle,
      }),
    );
    assert.equal(batchResult.approvedCount, 2);
    assert.equal(singleCalls.length, 0);
    assert.equal(batchCalls.length, 1);

    // Individual approval still uses the single-jurisdiction RPC cleanly
    const singleResult = await committedService.recordTechnicalApprovalFromRequest(
      eligible.detail.id,
      async () => ({
        jurisdiction: "CA",
        supersedesId: eligible.initialHistoryByJurisdiction.CA[0].id,
        canonicalSha256: eligible.detail.canonicalSha256,
        reason: "Individual approval for CA",
        verificationBundleReference: committedRef,
        verificationBundleSha256: eligible.sampleBundleSha256,
        verificationBundlePayload: committedBundle,
      }),
    );
    assert.equal(singleResult.approvedCount, 1);
    assert.equal(singleCalls.length, 1);

    // Atomicity check 1: batch RPC returning REVIEW_STALE_HEAD propagates 409 with zero partial commits
    let atomicBatchCalls = 0;
    const staleBatchService = createAdminTaxRulesJurisdictionReviewService({
      authorize: async () => "user_admin_founder",
      getRuleset: async () => eligible.detail,
      append: async () => ({ data: null, error: null }),
      list: async () => ({ data: [], error: null }),
      resolveCommittedBundle: (ref) => (ref === committedRef ? committedBundle : null),
      recordTechnicalApprovalsBatch: async () => {
        atomicBatchCalls += 1;
        return { data: null, error: { message: "JURISDICTION_REVIEW_STALE_HEAD" } };
      },
    });
    await assert.rejects(
      () =>
        staleBatchService.recordTechnicalApprovalFromRequest(eligible.detail.id, async () => ({
          items: [
            { jurisdiction: "GA", supersedesId: eligible.initialHistoryByJurisdiction.GA[0].id },
            { jurisdiction: "NC", supersedesId: eligible.initialHistoryByJurisdiction.NC[0].id },
          ],
          canonicalSha256: eligible.detail.canonicalSha256,
          reason: "Atomic batch stale head test",
          verificationBundleReference: committedRef,
          verificationBundleSha256: eligible.sampleBundleSha256,
          verificationBundlePayload: committedBundle,
        })),
      (error: unknown) =>
        error instanceof AdminTaxRulesJurisdictionReviewError &&
        error.status === 409 &&
        error.code === "REVIEW_STALE_HEAD",
    );
    assert.equal(atomicBatchCalls, 1);

    // Atomicity check 2: write-freeze blocks the single batch RPC with 0 writes
    const writeFrozenService = createAdminTaxRulesJurisdictionReviewService({
      authorize: async () => "user_admin_founder",
      getRuleset: async () => eligible.detail,
      append: async () => ({ data: null, error: null }),
      list: async () => ({ data: [], error: null }),
      resolveCommittedBundle: (ref) => (ref === committedRef ? committedBundle : null),
      recordTechnicalApprovalsBatch: async () => {
        throw new WriteFrozenError();
      },
    });
    await assert.rejects(
      () =>
        writeFrozenService.recordTechnicalApprovalFromRequest(eligible.detail.id, async () => ({
          items: [
            { jurisdiction: "GA", supersedesId: eligible.initialHistoryByJurisdiction.GA[0].id },
            { jurisdiction: "NC", supersedesId: eligible.initialHistoryByJurisdiction.NC[0].id },
          ],
          canonicalSha256: eligible.detail.canonicalSha256,
          reason: "Bulk write-freeze enforcement test",
          verificationBundleReference: committedRef,
          verificationBundleSha256: eligible.sampleBundleSha256,
          verificationBundlePayload: committedBundle,
        })),
      (error: unknown) => error instanceof WriteFrozenError,
    );
  });

  it("enforces two-tier UI terminology, state reset on preview switch, route contracts, and browser-safe boundaries", () => {
    const preflightRoute = readFileSync(
      new URL("../../../app/api/admin/tax-rules/[rulesetId]/jurisdiction-reviews/technical-approval/preflight/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(preflightRoute, /preflightTechnicalVerificationBundle/);
    assert.match(preflightRoute, /"Cache-Control": "no-store"/);
    assert.match(preflightRoute, /isAuthError/);

    const approvalRoute = readFileSync(
      new URL("../../../app/api/admin/tax-rules/[rulesetId]/jurisdiction-reviews/technical-approval/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(approvalRoute, /recordTechnicalApprovalFromRequest/);
    assert.match(approvalRoute, /isWriteFrozenError/);
    assert.match(approvalRoute, /createWriteFreezeResponse/);
    assert.match(approvalRoute, /"Cache-Control": "no-store"/);

    const panelSource = readFileSync(
      new URL("../../../components/admin/AdminTaxRulesV2JurisdictionReviewPanel.tsx", import.meta.url),
      "utf8",
    );
    assert.match(panelSource, /v2-two-tier-readiness/);
    assert.match(panelSource, /v2-technical-bundle-preflight/);
    assert.match(panelSource, /v2-bulk-technical-approval-bar/);
    assert.match(panelSource, /LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL/);
    assert.match(panelSource, /Submit Independent Approval \(Disabled\)/);
    assert.match(panelSource, /Two-tier per-jurisdiction authorization governance/);
    assert.doesNotMatch(panelSource, /Per-jurisdiction independent reviewer governance/);
    // Preview state changes clear stale validation/approval state on resetToken change
    assert.match(panelSource, /setActiveTechnicalApproval\(null\);\s*setSelectedBulkJurisdictions\(\[\]\);\s*setPreflightError\(null\);/);
    assert.doesNotMatch(panelSource, /node:crypto/);
    assert.doesNotMatch(panelSource, /import ["']server-only["']/);

    const readinessSource = readFileSync(
      new URL("./adminV2JurisdictionReadiness.ts", import.meta.url),
      "utf8",
    );
    assert.match(readinessSource, /Blocked \(jurisdiction authorization required\)/);
    assert.doesNotMatch(readinessSource, /Blocked \(independent approval required\)/);
    assert.doesNotMatch(readinessSource, /Missing independent reviewer approval\./);

    const typesSource = readFileSync(
      new URL("./technicalVerificationBundleTypes.ts", import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(typesSource, /node:crypto/);
    assert.doesNotMatch(typesSource, /import ["']server-only["']/);
  });
});
