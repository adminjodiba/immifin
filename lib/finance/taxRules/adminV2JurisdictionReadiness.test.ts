import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  buildDevAdminV2PreviewScenarios,
  evaluatePreviewScenarioReadiness,
} from "./adminV2JurisdictionPreviewFixture";
import {
  APPROVE_DISABLED_REASON,
  buildAdminV2JurisdictionReadiness,
} from "./adminV2JurisdictionReadiness";

describe("FIN-01-TAX-018B.2D — Admin V2 Jurisdiction Review & Publication Readiness", () => {
  it("computes accurate 51-jurisdiction summary counts, statuses, provenance, and blockers when verifier is disabled", () => {
    const scenarios = buildDevAdminV2PreviewScenarios();
    const blocked = scenarios.governed_blocked;
    const readiness = evaluatePreviewScenarioReadiness(
      blocked,
      blocked.initialHistoryByJurisdiction,
    );

    assert.equal(readiness.applicableCount, 51);
    assert.equal(readiness.verifierReady, false);
    assert.equal(readiness.summary.requestedAuthorizationCount, 2);
    assert.equal(readiness.summary.actualRuntimeAuthorizedCount, 0);
    assert.equal(readiness.summary.approvedCount, 1);
    assert.equal(readiness.summary.pendingCount, 1);
    assert.equal(readiness.summary.rejectedCount, 1);
    assert.equal(readiness.summary.revokedCount, 1);
    assert.equal(readiness.summary.noDecisionCount, 47);

    // Dual-gate separation: official-source passed while independent reviewer approval is blocked
    assert.equal(readiness.officialSourceVerification.status, "passed");
    assert.equal(readiness.independentReviewerApproval.status, "blocked");
    assert.equal(readiness.publicationReadiness.eligible, false);
    assert.ok(
      readiness.publicationReadiness.blockers.some((b) =>
        b.includes("Independent reviewer verification is disabled"),
      ),
    );

    const ga = readiness.jurisdictions.find((j) => j.jurisdiction === "GA")!;
    assert.equal(ga.reviewerDecisionStatus, "APPROVED");
    assert.equal(ga.runtimeAuthorizationRequested, true);
    assert.equal(ga.actualRuntimeAuthorized, false);
    assert.equal(ga.reviewerProvenance?.independentReviewerId, "synthetic_cpa_reviewer_01");
    assert.equal(ga.allowedActions.canApprove, false);
    assert.equal(ga.allowedActions.approveDisabledReason, APPROVE_DISABLED_REASON);
    assert.equal(ga.allowedActions.canRevoke, true);

    const nc = readiness.jurisdictions.find((j) => j.jurisdiction === "NC")!;
    assert.equal(nc.reviewerDecisionStatus, "PENDING");
    assert.equal(nc.allowedActions.canReject, true);
    assert.equal(nc.allowedActions.canApprove, false);
    assert.ok(nc.blockers.some((b) => b.includes("PENDING")));

    const ca = readiness.jurisdictions.find((j) => j.jurisdiction === "CA")!;
    assert.equal(ca.reviewerDecisionStatus, "REJECTED");
    assert.equal(ca.allowedActions.canRequestPending, true);
    assert.equal(ca.allowedActions.canRevoke, false);

    const tx = readiness.jurisdictions.find((j) => j.jurisdiction === "TX")!;
    assert.equal(tx.reviewerDecisionStatus, "REVOKED");
    assert.equal(tx.allowedActions.canApprove, false);
  });

  it("handles missing migrations 032/033 gracefully without breaking inspection or allowing mutations", () => {
    const scenarios = buildDevAdminV2PreviewScenarios();
    const unapplied = scenarios.migrations_unavailable;
    const readiness = evaluatePreviewScenarioReadiness(
      unapplied,
      unapplied.initialHistoryByJurisdiction,
    );

    assert.equal(readiness.contractStatus, "migrations_unavailable");
    assert.equal(readiness.applicableCount, 51);
    assert.equal(readiness.summary.actualRuntimeAuthorizedCount, 0);
    assert.equal(readiness.independentReviewerApproval.status, "unavailable");
    assert.equal(readiness.publicationReadiness.eligible, false);
    assert.ok(
      readiness.publicationReadiness.blockers.some((b) => b.includes("032/033")),
    );

    for (const row of readiness.jurisdictions) {
      assert.equal(row.actualRuntimeAuthorized, false);
      assert.equal(row.allowedActions.canApprove, false);
      assert.equal(row.allowedActions.canRequestPending, false);
      assert.equal(row.allowedActions.canReject, false);
      assert.equal(row.allowedActions.canRevoke, false);
    }
  });

  it("evaluates synthetic partial-authorization readiness and blocks immediately on revocation or extra approval", () => {
    const scenarios = buildDevAdminV2PreviewScenarios();
    const ready = scenarios.synthetic_partial_ready;
    const readiness = evaluatePreviewScenarioReadiness(
      ready,
      ready.initialHistoryByJurisdiction,
    );

    assert.equal(readiness.summary.requestedAuthorizationCount, 1);
    assert.equal(readiness.summary.actualRuntimeAuthorizedCount, 1);
    assert.equal(readiness.independentReviewerApproval.status, "ready");
    assert.equal(readiness.publicationReadiness.eligible, true);
    assert.equal(readiness.publicationReadiness.blockers.length, 0);

    // Official-source verification missing still blocks publication even if reviewer gate is satisfied
    const missingOfficialSource = buildAdminV2JurisdictionReadiness({
      detail: ready.detail,
      currentVerification: null,
      contractStatus: "available",
      snapshot: {
        verifierReady: true,
        decisions: [
          ready.initialHistoryByJurisdiction.GA[0],
          ready.initialHistoryByJurisdiction.NC[0],
        ],
      },
    })!;
    assert.equal(missingOfficialSource.officialSourceVerification.status, "missing");
    assert.equal(missingOfficialSource.publicationReadiness.eligible, false);
    assert.ok(
      missingOfficialSource.publicationReadiness.blockers.some((b) =>
        b.includes("official-source verification"),
      ),
    );

    // Revoking GA immediately removes runtime authorization and blocks publication
    const revokedGa = {
      ...ready.initialHistoryByJurisdiction.GA[0],
      decision: "REVOKED" as const,
      independent_reviewer_id: null,
      reviewer_decided_at: null,
      reviewer_proof_reference: null,
      reviewer_proof_sha256: null,
    };
    const afterRevocation = buildAdminV2JurisdictionReadiness({
      detail: ready.detail,
      currentVerification: ready.currentVerification,
      contractStatus: "available",
      snapshot: { verifierReady: true, decisions: [revokedGa] },
    })!;
    assert.equal(afterRevocation.summary.actualRuntimeAuthorizedCount, 0);
    assert.equal(afterRevocation.publicationReadiness.eligible, false);
  });

  it("enforces admin access restrictions, disabled approval UI, DEV-only preview isolation, and existing Admin V2 preservation", () => {
    const readinessRoute = readFileSync(
      new URL("../../../app/api/admin/tax-rules/[rulesetId]/jurisdiction-reviews/readiness/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(readinessRoute, /await requireAdmin\(\)/);
    assert.match(readinessRoute, /"Cache-Control": "no-store"/);
    assert.match(readinessRoute, /readGovernedJurisdictionSnapshotWithStatus/);

    const panelSource = readFileSync(
      new URL("../../../components/admin/AdminTaxRulesV2JurisdictionReviewPanel.tsx", import.meta.url),
      "utf8",
    );
    assert.match(panelSource, /v2-migrations-unavailable-banner/);
    assert.match(panelSource, /v2-dual-gate-comparison/);
    assert.match(panelSource, /v2-publication-readiness-summary/);
    assert.match(panelSource, /aria-disabled="true"/);
    assert.match(panelSource, /Submit Independent Approval \(Disabled\)/);
    assert.match(panelSource, /\/jurisdiction-reviews\?jurisdiction=/);

    const adminMgmtSource = readFileSync(
      new URL("../../../components/admin/AdminTaxRulesManagement.tsx", import.meta.url),
      "utf8",
    );
    assert.match(adminMgmtSource, /AdminTaxRulesV2JurisdictionReviewPanel/);
    assert.match(adminMgmtSource, /Independent reviewer approval/);
    assert.match(adminMgmtSource, /Validate annual tax-rules JSON/);
    assert.match(adminMgmtSource, /Record official-source verification/);

    const devPreviewPage = readFileSync(
      new URL("../../../app/dev/admin-v2-jurisdiction-review-preview/page.tsx", import.meta.url),
      "utf8",
    );
    assert.match(devPreviewPage, /process\.env\.NODE_ENV !== "development"/);
    assert.match(devPreviewPage, /notFound\(\)/);

    const scenarios = buildDevAdminV2PreviewScenarios();
    assert.equal(scenarios.governed_blocked.detail.canonicalRulesetId, "synthetic-dev-preview-v2-2026");

    // FIN-01-TAX-018B.2D.1: enforce strict client/server module boundary (no node:crypto or server-only in client bundle)
    const serverFixtureSource = readFileSync(
      new URL("./adminV2JurisdictionPreviewFixture.ts", import.meta.url),
      "utf8",
    );
    assert.match(serverFixtureSource, /^import "server-only";/m);

    const browserSafeModules = [
      readFileSync(new URL("./adminV2JurisdictionReadiness.ts", import.meta.url), "utf8"),
      readFileSync(new URL("../../../components/admin/DevAdminV2JurisdictionPreviewClient.tsx", import.meta.url), "utf8"),
      panelSource,
      adminMgmtSource,
    ];
    for (const source of browserSafeModules) {
      assert.doesNotMatch(source, /node:crypto/);
      assert.doesNotMatch(source, /adminV2JurisdictionPreviewFixture/);
      assert.doesNotMatch(source, /candidate2026Eitc/);
      assert.doesNotMatch(source, /from ["']\.\/canonical["']/);
      assert.doesNotMatch(source, /import ["']server-only["']/);
    }
  });

  it("clears synthetic action notifications on scenario switch/reset and uses migrations-unavailable copy for history and provenance", () => {
    const panelSource = readFileSync(
      new URL("../../../components/admin/AdminTaxRulesV2JurisdictionReviewPanel.tsx", import.meta.url),
      "utf8",
    );
    const previewClientSource = readFileSync(
      new URL("../../../components/admin/DevAdminV2JurisdictionPreviewClient.tsx", import.meta.url),
      "utf8",
    );

    // Correction 1: scenario switch and reset increment resetToken, clearing actionNotice and activeIntake
    assert.match(previewClientSource, /setResetToken\(\(token\) => token \+ 1\)/);
    assert.match(previewClientSource, /onClick=\{\(\) => selectScenario\(key\)\}/);
    assert.match(previewClientSource, /resetToken,/);
    assert.match(panelSource, /const previewResetToken = previewMode\?\.resetToken;/);
    assert.match(panelSource, /if \(isPreviewMode\) \{\s*setLoadState\("ready"\);\s*setActionNotice\(null\);\s*setActiveIntake\(null\);/);

    // Correction 2: explicit migrations-unavailable copy for both decision history and reviewer provenance
    assert.match(
      panelSource,
      /Decision history unavailable — jurisdiction review database migrations are not applied\./,
    );
    assert.match(
      panelSource,
      /Reviewer provenance unavailable — jurisdiction review database migrations are not applied\./,
    );
    assert.match(panelSource, /v2-history-migrations-unavailable/);
    assert.match(panelSource, /v2-provenance-migrations-unavailable/);
    assert.match(panelSource, /Unavailable \(migrations not applied\)/);
  });
});
