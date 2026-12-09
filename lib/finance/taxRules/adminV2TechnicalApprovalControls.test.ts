import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  AdminTaxRulesJurisdictionReviewError,
  createAdminTaxRulesJurisdictionReviewService,
} from "./adminTaxRulesJurisdictionReviews";
import {
  buildDevAdminV2PreviewScenarios,
  evaluatePreviewScenarioReadiness,
} from "./adminV2JurisdictionPreviewFixture";
import {
  LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL,
  TECHNICAL_APPROVAL_MODE,
} from "./technicalVerificationBundleTypes";

describe("FIN-01-TAX-018B.3C — Admin V2 Technical Verification Approval Controls", () => {
  it("provides all 7 synthetic DEV preview scenarios with strict two-tier separation and fail-closed controls", () => {
    const scenarios = buildDevAdminV2PreviewScenarios();

    // 1. Migration unavailable
    const migUnavail = evaluatePreviewScenarioReadiness(
      scenarios.migrations_unavailable,
      scenarios.migrations_unavailable.initialHistoryByJurisdiction,
    );
    assert.equal(migUnavail.contractStatus, "migrations_unavailable");
    assert.equal(migUnavail.tieredGovernanceMigrationAvailable, false);
    assert.equal(migUnavail.technicalVerificationReadiness.status, "unavailable");
    assert.equal(migUnavail.professionalAttestationReadiness.status, "unavailable");
    assert.equal(migUnavail.jurisdictions.every((row) => !row.allowedActions.canApproveTechnicalBase), true);

    // 2. Technical authorization disabled (migration 035 default)
    const techDisabled = evaluatePreviewScenarioReadiness(
      scenarios.technical_auth_disabled,
      scenarios.technical_auth_disabled.initialHistoryByJurisdiction,
    );
    assert.equal(techDisabled.tieredGovernanceMigrationAvailable, true);
    assert.equal(techDisabled.technicalVerifierReady, false);
    assert.equal(techDisabled.professionalVerifierReady, false);
    assert.equal(techDisabled.technicalVerificationReadiness.status, "disabled");
    assert.equal(techDisabled.professionalAttestationReadiness.status, "disabled");
    assert.equal(techDisabled.jurisdictions.every((row) => !row.allowedActions.canApproveTechnicalBase), true);

    // 3. Missing or invalid verification bundle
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

    // 4. Valid verification bundle with approval eligibility (individual + bulk subset)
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
      assert.equal(scenarios.valid_bundle_eligible.initialPreflight?.byJurisdiction[code]?.valid, true);
    }
    // Uncovered / non-PENDING state cannot be approved
    const wy = validEligible.jurisdictions.find((j) => j.jurisdiction === "WY")!;
    assert.equal(wy.allowedActions.canApproveTechnicalBase, false);
    assert.equal(scenarios.valid_bundle_eligible.initialPreflight?.byJurisdiction.WY?.valid, false);

    // 5. Simulated technical approval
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

    // 6. Revocation and resulting loss of publication eligibility
    const preRevoke = evaluatePreviewScenarioReadiness(
      scenarios.revocation_loses_eligibility,
      scenarios.revocation_loses_eligibility.initialHistoryByJurisdiction,
    );
    assert.equal(preRevoke.publicationReadiness.eligible, true);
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
    const postRevoke = evaluatePreviewScenarioReadiness(
      scenarios.revocation_loses_eligibility,
      postRevokeHistory,
    );
    assert.equal(postRevoke.summary.actualRuntimeAuthorizedCount, 0);
    assert.equal(postRevoke.publicationReadiness.eligible, false);

    // 7. Independent professional attestation remains disabled
    const blocked = evaluatePreviewScenarioReadiness(
      scenarios.governed_blocked,
      scenarios.governed_blocked.initialHistoryByJurisdiction,
    );
    assert.equal(blocked.professionalVerifierReady, false);
    assert.equal(blocked.professionalAttestationReadiness.status, "disabled");
  });

  it("preflights actual bundle contents server-side and blocks hash-only, tampered, or bulk unverified approvals", async () => {
    const scenarios = buildDevAdminV2PreviewScenarios();
    const eligible = scenarios.valid_bundle_eligible;
    const recordedCalls: unknown[] = [];

    const service = createAdminTaxRulesJurisdictionReviewService({
      authorize: async () => "user_admin_founder",
      getRuleset: async () => eligible.detail,
      append: async () => ({ data: null, error: null }),
      list: async () => ({ data: [], error: null }),
      recordTechnicalApproval: async (params) => {
        recordedCalls.push(params);
        return { data: { id: "99999999-0000-4000-8000-000000000001", decision: "APPROVED" }, error: null };
      },
    });

    // Valid preflight returns exact per-jurisdiction metadata without any DB write
    const preflight = await service.preflightTechnicalVerificationBundle(eligible.detail.id, async () => ({
      verificationBundleReference: eligible.sampleBundleReference,
      verificationBundleSha256: eligible.sampleBundleSha256,
      verificationBundlePayload: eligible.sampleBundlePayload,
    }));
    assert.equal(preflight.bundleHashMatches, true);
    assert.equal(preflight.rulesetBindingMatches, true);
    assert.equal(preflight.errorCode, null);
    assert.equal(preflight.byJurisdiction.GA.valid, true);
    assert.equal(preflight.byJurisdiction.GA.benchmarkPassed, true);
    assert.equal(preflight.byJurisdiction.GA.secondPassVerified, true);
    assert.equal(preflight.byJurisdiction.WY.valid, false);
    assert.equal(recordedCalls.length, 0);

    // Tampered payload with original hash fails preflight
    const tamperedPayload = {
      ...eligible.sampleBundlePayload!,
      verifiedAt: "2026-12-08T18:00:01.000Z",
    };
    const tamperedPreflight = await service.preflightTechnicalVerificationBundle(
      eligible.detail.id,
      async () => ({
        verificationBundleReference: eligible.sampleBundleReference,
        verificationBundleSha256: eligible.sampleBundleSha256,
        verificationBundlePayload: tamperedPayload,
      }),
    );
    assert.equal(tamperedPreflight.bundleHashMatches, false);
    assert.equal(tamperedPreflight.errorCode, "BUNDLE_HASH_MISMATCH");
    assert.equal(tamperedPreflight.byJurisdiction.GA.valid, false);

    // Bulk request including an uncovered/unverified jurisdiction (WY) fails closed BEFORE any RPC write
    await assert.rejects(
      () =>
        service.recordTechnicalApprovalFromRequest(eligible.detail.id, async () => ({
          items: [
            { jurisdiction: "GA", supersedesId: eligible.initialHistoryByJurisdiction.GA[0].id },
            { jurisdiction: "WY", supersedesId: "60000000-0000-4000-8000-000000000099" },
          ],
          canonicalSha256: eligible.detail.canonicalSha256,
          reason: "Bulk approval attempt with unverified WY",
          verificationBundleReference: eligible.sampleBundleReference,
          verificationBundleSha256: eligible.sampleBundleSha256,
          verificationBundlePayload: eligible.sampleBundlePayload,
        })),
      (error: unknown) =>
        error instanceof AdminTaxRulesJurisdictionReviewError &&
        error.status === 409 &&
        error.code === "REVIEW_INVALID_BUNDLE",
    );
    assert.equal(recordedCalls.length, 0);

    // Valid bulk subset (GA + NC) validates every jurisdiction and records both
    const bulkResult = await service.recordTechnicalApprovalFromRequest(eligible.detail.id, async () => ({
      items: [
        { jurisdiction: "GA", supersedesId: eligible.initialHistoryByJurisdiction.GA[0].id },
        { jurisdiction: "NC", supersedesId: eligible.initialHistoryByJurisdiction.NC[0].id },
      ],
      canonicalSha256: eligible.detail.canonicalSha256,
      reason: "Bulk technical approval of verified subset",
      verificationBundleReference: eligible.sampleBundleReference,
      verificationBundleSha256: eligible.sampleBundleSha256,
      verificationBundlePayload: eligible.sampleBundlePayload,
    }));
    assert.equal(bulkResult.approvedCount, 2);
    assert.equal(recordedCalls.length, 2);
  });

  it("enforces route auth/write-freeze contracts, locked UI provenance copy, and browser-safe module boundaries", () => {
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
    assert.doesNotMatch(panelSource, /node:crypto/);
    assert.doesNotMatch(panelSource, /import ["']server-only["']/);

    const typesSource = readFileSync(
      new URL("./technicalVerificationBundleTypes.ts", import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(typesSource, /node:crypto/);
    assert.doesNotMatch(typesSource, /import ["']server-only["']/);
  });
});
