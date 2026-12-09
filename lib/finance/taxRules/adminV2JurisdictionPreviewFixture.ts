import "server-only";

import evidenceRegistry from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/registry.json";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import type {
  AdminTaxRulesetDetail,
  AdminTaxRulesetVerificationSummary,
} from "./adminTaxRulesTypes";
import {
  evaluatePreviewScenarioReadiness,
  type DevPreviewScenarioBundle,
  type DevPreviewScenarioKey,
  type GovernedReviewEventRecord,
} from "./adminV2JurisdictionReadiness";
import { prepareInactive2026V3EitcCandidateRuleset } from "./candidate2026Eitc";
import { hashCanonicalTaxRuleset } from "./canonical";
import {
  buildDeterministicTechnicalVerificationBundle,
  PROFESSIONAL_APPROVAL_MODE,
  TECHNICAL_APPROVAL_MODE,
  TECHNICAL_VERIFICATION_BUNDLE_SCHEMA_VERSION,
  validateTechnicalVerificationBundleForJurisdiction,
  type JurisdictionBundlePreflightEntry,
  type TechnicalVerificationBundle,
  type TechnicalVerificationBundlePreflightSummary,
} from "./technicalVerificationBundle";

export { evaluatePreviewScenarioReadiness };
export type { DevPreviewScenarioBundle, DevPreviewScenarioKey };

function artifactFor(jurisdiction: string) {
  const rule = evidenceRegistry.stateIncomeTaxEvidence.find((entry) => entry.jurisdiction === jurisdiction);
  return (
    rule?.evidenceArtifact ?? {
      id: `synthetic-${jurisdiction.toLowerCase()}-artifact`,
      path: `fixtures/synthetic/${jurisdiction.toLowerCase()}.json`,
      sha256: "a".repeat(64),
    }
  );
}

function buildSyntheticCandidate(requestedStates: readonly string[], version: string) {
  const base = prepareInactive2026V3EitcCandidateRuleset().ruleset;
  const ruleset = {
    ...base,
    id: "synthetic-dev-preview-v2-2026",
    version,
    stateIncomeTaxRulesets: base.stateIncomeTaxRulesets.map((packet) =>
      requestedStates.includes(packet.stateCode)
        ? { ...packet, reviewerAttested: true, runtimeAuthorization: "AUTHORIZED" as const }
        : { ...packet, reviewerAttested: false, runtimeAuthorization: "NOT_AUTHORIZED" as const },
    ),
  };
  const canonicalSha256 = hashCanonicalTaxRuleset(ruleset);
  const detail: AdminTaxRulesetDetail = {
    id: `00000000-0000-4000-8000-0000000000${version.slice(-2)}`,
    rulesetKey: ruleset.rulesetKey,
    canonicalRulesetId: ruleset.id,
    taxYear: ruleset.taxYear,
    version: ruleset.version,
    schemaVersion: 2,
    status: "imported",
    canonicalPayload: ruleset,
    canonicalSha256,
    sourceReferences: [],
    sourceFilename: `synthetic-preview-${version}.json`,
    sourceSha256: "b".repeat(64),
    validationReport: { valid: true, syntheticPreview: true },
    importedAt: "2026-12-06T12:00:00.000Z",
    importedByClerkUserId: "user_synthetic_admin",
    publishedAt: null,
    publishedByClerkUserId: null,
    archivedAt: null,
    archivedByClerkUserId: null,
    supersededByRulesetId: null,
  };
  const currentVerification: AdminTaxRulesetVerificationSummary = {
    id: `00000000-0000-4000-8000-1111111111${version.slice(-2)}`,
    verificationStatus: "passed",
    verificationScope: "official_source",
    evidenceSha256: "c".repeat(64),
    verifiedAt: "2026-12-06T13:00:00.000Z",
    verifiedByClerkUserId: "user_synthetic_admin",
  };
  return { detail, currentVerification };
}

function buildSyntheticTechnicalBundle(
  detail: AdminTaxRulesetDetail,
  jurisdictions: readonly StateOrDistrictCode[],
) {
  const bundle: TechnicalVerificationBundle = {
    schemaVersion: TECHNICAL_VERIFICATION_BUNDLE_SCHEMA_VERSION,
    approvalMode: TECHNICAL_APPROVAL_MODE,
    taxYear: detail.taxYear,
    verifiedAt: "2026-12-08T18:00:00.000Z",
    ruleset: {
      canonicalRulesetId: detail.canonicalRulesetId,
      rulesetKey: detail.rulesetKey,
      version: detail.version,
      canonicalSha256: detail.canonicalSha256,
    },
    implementationRevision: {
      gitCommitSha: "d732188",
      engineModules: [
        "lib/finance/taxEngine2026/stateIncomeTax.ts",
        "lib/finance/taxRules/technicalVerificationBundle.ts",
      ],
    },
    regressionSuite: {
      command: "npm run test:finance-tax-rules",
      passed: true,
      totalCount: 391,
      failedCount: 0,
    },
    secondPassVerification: {
      completed: true,
      actorType: "INTERNAL_TECHNICAL_CROSS_CHECK",
      methodology: "Deterministic official-source bracket cross-check & benchmark parity audit",
    },
    jurisdictions: jurisdictions.map((code) => {
      const artifact = artifactFor(code);
      return {
        jurisdiction: code,
        evidenceArtifactId: artifact.id,
        evidenceArtifactPath: artifact.path,
        evidenceSha256: artifact.sha256,
        benchmarkPassed: true,
        benchmarkCaseCount: 12,
        secondPassVerified: true,
        unsupportedComponents: ["Local / municipal income taxes", "Non-W2 business income"],
        limitations: [
          "Standard W-2 bounded estimation profile; excludes optional itemized state credits.",
        ],
      };
    }),
  };
  return buildDeterministicTechnicalVerificationBundle(bundle);
}

function buildSyntheticPreflight(
  detail: AdminTaxRulesetDetail,
  bundleReference: string,
  expectedBundleSha256: string,
  rawBundle: TechnicalVerificationBundle,
  computedSha256: string,
): TechnicalVerificationBundlePreflightSummary {
  const byJurisdiction: Record<string, JurisdictionBundlePreflightEntry> = {};
  const ruleset = detail.canonicalPayload as {
    stateIncomeTaxRulesets: ReadonlyArray<{ stateCode: StateOrDistrictCode }>;
  };
  const hashMatches = computedSha256 === expectedBundleSha256;

  for (const packet of ruleset.stateIncomeTaxRulesets) {
    const artifact = artifactFor(packet.stateCode);
    const result = validateTechnicalVerificationBundleForJurisdiction({
      rawBundle,
      expectedBundleSha256,
      expectedRuleset: {
        taxYear: detail.taxYear,
        canonicalRulesetId: detail.canonicalRulesetId,
        rulesetKey: detail.rulesetKey,
        version: detail.version,
        canonicalSha256: detail.canonicalSha256,
      },
      expectedJurisdiction: packet.stateCode,
      expectedEvidence: {
        artifactId: artifact.id,
        artifactPath: artifact.path,
        sha256: artifact.sha256,
      },
      nowMs: Date.parse("2026-12-09T12:00:00.000Z"),
    });
    if (result.ok) {
      byJurisdiction[packet.stateCode] = {
        jurisdiction: packet.stateCode,
        valid: true,
        errorCode: null,
        errorMessage: null,
        bundleReference,
        bundleSha256: result.bundleSha256,
        verifiedAt: result.bundle.verifiedAt,
        gitCommitSha: result.bundle.implementationRevision.gitCommitSha,
        benchmarkPassed: result.jurisdictionEntry.benchmarkPassed,
        benchmarkCaseCount: result.jurisdictionEntry.benchmarkCaseCount,
        regressionPassed: result.bundle.regressionSuite.passed,
        regressionTotalCount: result.bundle.regressionSuite.totalCount,
        regressionFailedCount: result.bundle.regressionSuite.failedCount,
        secondPassVerified: result.jurisdictionEntry.secondPassVerified,
        secondPassMethodology: result.bundle.secondPassVerification.methodology,
        unsupportedComponents: result.jurisdictionEntry.unsupportedComponents,
        limitations: result.jurisdictionEntry.limitations,
      };
    } else {
      const entry = rawBundle.jurisdictions.find((item) => item.jurisdiction === packet.stateCode);
      byJurisdiction[packet.stateCode] = {
        jurisdiction: packet.stateCode,
        valid: false,
        errorCode: result.code,
        errorMessage: result.message,
        bundleReference,
        bundleSha256: computedSha256,
        verifiedAt: rawBundle.verifiedAt,
        gitCommitSha: rawBundle.implementationRevision.gitCommitSha,
        benchmarkPassed: entry?.benchmarkPassed ?? false,
        benchmarkCaseCount: entry?.benchmarkCaseCount ?? null,
        regressionPassed: rawBundle.regressionSuite.passed,
        regressionTotalCount: rawBundle.regressionSuite.totalCount,
        regressionFailedCount: rawBundle.regressionSuite.failedCount,
        secondPassVerified: entry?.secondPassVerified ?? false,
        secondPassMethodology: rawBundle.secondPassVerification.methodology,
        unsupportedComponents: entry?.unsupportedComponents ?? [],
        limitations: entry?.limitations ?? [],
      };
    }
  }

  return {
    bundleReference,
    expectedBundleSha256,
    computedBundleSha256: computedSha256,
    bundleFormatValid: true,
    bundleHashMatches: hashMatches,
    rulesetBindingMatches: true,
    verifiedAt: rawBundle.verifiedAt,
    gitCommitSha: rawBundle.implementationRevision.gitCommitSha,
    regressionSuite: { ...rawBundle.regressionSuite },
    secondPassVerification: { ...rawBundle.secondPassVerification },
    errorCode: hashMatches ? null : "BUNDLE_HASH_MISMATCH",
    errorMessage: hashMatches
      ? null
      : "Computed bundle content SHA-256 does not match the submitted expected SHA-256 digest.",
    byJurisdiction,
  };
}

function makeEvent(input: {
  id: string;
  detail: AdminTaxRulesetDetail;
  jurisdiction: string;
  eventNumber: number;
  decision: "PENDING" | "APPROVED" | "REJECTED" | "REVOKED";
  supersedesId: string | null;
  recordedAt: string;
  reason: string;
  approvalMode?: "TECHNICAL_FOUNDER_VERIFIED" | "INDEPENDENT_PROFESSIONAL_ATTESTED";
  reviewerId?: string;
  reviewerDecidedAt?: string;
  verificationBundleReference?: string;
  verificationBundleSha256?: string;
}): GovernedReviewEventRecord {
  const artifact = artifactFor(input.jurisdiction);
  const isApproved = input.decision === "APPROVED";
  const isTechnical = isApproved && input.approvalMode === TECHNICAL_APPROVAL_MODE;

  return {
    id: input.id,
    tax_ruleset_id: input.detail.id,
    jurisdiction: input.jurisdiction,
    tax_year: input.detail.taxYear,
    canonical_ruleset_id: input.detail.canonicalRulesetId,
    ruleset_version: input.detail.version,
    canonical_sha256: input.detail.canonicalSha256,
    evidence_artifact_id: artifact.id,
    evidence_artifact_path: artifact.path,
    evidence_sha256: artifact.sha256,
    event_number: input.eventNumber,
    decision: input.decision,
    supersedes_id: input.supersedesId,
    recorded_by_clerk_user_id: "user_synthetic_admin",
    recorded_at: input.recordedAt,
    reason: input.reason,
    approval_mode: isApproved
      ? (input.approvalMode ?? PROFESSIONAL_APPROVAL_MODE)
      : null,
    independent_reviewer_id:
      isApproved && !isTechnical ? (input.reviewerId ?? "synthetic_cpa_reviewer_01") : null,
    reviewer_decided_at: isApproved ? (input.reviewerDecidedAt ?? input.recordedAt) : null,
    reviewer_proof_reference:
      isApproved && !isTechnical
        ? `fixtures/synthetic-proof-${input.jurisdiction.toLowerCase()}.sig`
        : null,
    reviewer_proof_sha256: isApproved && !isTechnical ? "d".repeat(64) : null,
    verification_bundle_reference: isTechnical
      ? (input.verificationBundleReference ?? "fixtures/synthetic-technical-bundle-2026.json")
      : null,
    verification_bundle_sha256: isTechnical
      ? (input.verificationBundleSha256 ?? "e".repeat(64))
      : null,
  };
}

export function buildDevAdminV2PreviewScenarios(): Readonly<Record<DevPreviewScenarioKey, DevPreviewScenarioBundle>> {
  // 1. Migrations 032/033/035 unavailable graceful degradation
  const unapplied = buildSyntheticCandidate(["GA"], "fixture-2026.92");

  // 2. Technical authorization disabled (migration 035 default: both modes false)
  const techDisabled = buildSyntheticCandidate(["GA", "NC"], "fixture-2026.94");
  const techDisabledBundle = buildSyntheticTechnicalBundle(techDisabled.detail, ["GA", "NC"]);
  const techDisabledRef = "fixtures/synthetic-technical-bundle-2026-disabled.json";
  const techDisabledHistory: Record<string, readonly GovernedReviewEventRecord[]> = {
    GA: [
      makeEvent({
        id: "40000000-0000-4000-8000-000000000001",
        detail: techDisabled.detail,
        jurisdiction: "GA",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-08T15:00:00.000Z",
        reason: "GA evidence verified; awaiting technical authorization activation.",
      }),
    ],
    NC: [
      makeEvent({
        id: "40000000-0000-4000-8000-000000000002",
        detail: techDisabled.detail,
        jurisdiction: "NC",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-08T15:05:00.000Z",
        reason: "NC evidence verified; awaiting technical authorization activation.",
      }),
    ],
  };

  // 3. Missing or invalid verification bundle (fails closed even when technical auth is enabled)
  const invalidBundleCand = buildSyntheticCandidate(["GA", "NC"], "fixture-2026.95");
  const invalidBundleBuilt = buildSyntheticTechnicalBundle(invalidBundleCand.detail, ["GA"]);
  const invalidBundleRef = "fixtures/synthetic-tampered-bundle-2026.json";
  const wrongExpectedSha = "f".repeat(64);
  const invalidBundleHistory: Record<string, readonly GovernedReviewEventRecord[]> = {
    GA: [
      makeEvent({
        id: "50000000-0000-4000-8000-000000000001",
        detail: invalidBundleCand.detail,
        jurisdiction: "GA",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-08T16:00:00.000Z",
        reason: "GA pending; submitted bundle hash does not match payload content.",
      }),
    ],
    NC: [
      makeEvent({
        id: "50000000-0000-4000-8000-000000000002",
        detail: invalidBundleCand.detail,
        jurisdiction: "NC",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-08T16:05:00.000Z",
        reason: "NC pending; not covered by submitted verification bundle.",
      }),
    ],
  };

  // 4. Valid verification bundle with approval eligibility (individual + bulk evidence-ready subset)
  const validEligibleCand = buildSyntheticCandidate(["GA", "NC", "CA"], "fixture-2026.96");
  const validEligibleBundle = buildSyntheticTechnicalBundle(validEligibleCand.detail, ["GA", "NC", "CA"]);
  const validEligibleRef = "fixtures/synthetic-valid-technical-bundle-2026.json";
  const validEligibleHistory: Record<string, readonly GovernedReviewEventRecord[]> = {
    GA: [
      makeEvent({
        id: "60000000-0000-4000-8000-000000000001",
        detail: validEligibleCand.detail,
        jurisdiction: "GA",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-08T17:00:00.000Z",
        reason: "GA ready for Technical Verification — Founder Authorized approval.",
      }),
    ],
    NC: [
      makeEvent({
        id: "60000000-0000-4000-8000-000000000002",
        detail: validEligibleCand.detail,
        jurisdiction: "NC",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-08T17:05:00.000Z",
        reason: "NC ready for Technical Verification — Founder Authorized approval.",
      }),
    ],
    CA: [
      makeEvent({
        id: "60000000-0000-4000-8000-000000000003",
        detail: validEligibleCand.detail,
        jurisdiction: "CA",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-08T17:10:00.000Z",
        reason: "CA ready for Technical Verification — Founder Authorized approval.",
      }),
    ],
  };

  // 5. Successful simulated technical approval (publication eligible, professional mode still disabled)
  const approvedTechCand = buildSyntheticCandidate(["GA"], "fixture-2026.97");
  const approvedTechBundle = buildSyntheticTechnicalBundle(approvedTechCand.detail, ["GA"]);
  const approvedTechRef = "fixtures/synthetic-approved-technical-bundle-2026.json";
  const approvedTechHistory: Record<string, readonly GovernedReviewEventRecord[]> = {
    GA: [
      makeEvent({
        id: "70000000-0000-4000-8000-000000000002",
        detail: approvedTechCand.detail,
        jurisdiction: "GA",
        eventNumber: 2,
        decision: "APPROVED",
        approvalMode: TECHNICAL_APPROVAL_MODE,
        supersedesId: "70000000-0000-4000-8000-000000000001",
        recordedAt: "2026-12-08T18:30:00.000Z",
        reviewerDecidedAt: "2026-12-08T18:00:00.000Z",
        reason: "Approved under Technical Verification — Founder Authorized after bundle content validation.",
        verificationBundleReference: approvedTechRef,
        verificationBundleSha256: approvedTechBundle.sha256,
      }),
      makeEvent({
        id: "70000000-0000-4000-8000-000000000001",
        detail: approvedTechCand.detail,
        jurisdiction: "GA",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-08T17:30:00.000Z",
        reason: "Initial technical review request for GA.",
      }),
    ],
  };

  // 6. Revocation and resulting loss of publication eligibility
  const revokeCand = buildSyntheticCandidate(["GA"], "fixture-2026.98");
  const revokeBundle = buildSyntheticTechnicalBundle(revokeCand.detail, ["GA", "TX"]);
  const revokeRef = "fixtures/synthetic-revocation-technical-bundle-2026.json";
  const revokeHistory: Record<string, readonly GovernedReviewEventRecord[]> = {
    GA: [
      makeEvent({
        id: "80000000-0000-4000-8000-000000000002",
        detail: revokeCand.detail,
        jurisdiction: "GA",
        eventNumber: 2,
        decision: "APPROVED",
        approvalMode: TECHNICAL_APPROVAL_MODE,
        supersedesId: "80000000-0000-4000-8000-000000000001",
        recordedAt: "2026-12-08T19:00:00.000Z",
        reviewerDecidedAt: "2026-12-08T18:00:00.000Z",
        reason: "Approved under Technical Verification — Founder Authorized. Click Revoke Approval to observe immediate loss of publication eligibility.",
        verificationBundleReference: revokeRef,
        verificationBundleSha256: revokeBundle.sha256,
      }),
      makeEvent({
        id: "80000000-0000-4000-8000-000000000001",
        detail: revokeCand.detail,
        jurisdiction: "GA",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-08T18:10:00.000Z",
        reason: "Initial technical review request for GA.",
      }),
    ],
    TX: [
      makeEvent({
        id: "80000000-0000-4000-8000-000000000005",
        detail: revokeCand.detail,
        jurisdiction: "TX",
        eventNumber: 3,
        decision: "REVOKED",
        supersedesId: "80000000-0000-4000-8000-000000000004",
        recordedAt: "2026-12-08T19:30:00.000Z",
        reason: "Revoked prior technical approval; append-only audit trail preserved.",
      }),
      makeEvent({
        id: "80000000-0000-4000-8000-000000000004",
        detail: revokeCand.detail,
        jurisdiction: "TX",
        eventNumber: 2,
        decision: "APPROVED",
        approvalMode: TECHNICAL_APPROVAL_MODE,
        supersedesId: "80000000-0000-4000-8000-000000000003",
        recordedAt: "2026-12-08T19:05:00.000Z",
        reviewerDecidedAt: "2026-12-08T18:00:00.000Z",
        reason: "Prior Technical Verification — Founder Authorized approval before revocation.",
        verificationBundleReference: revokeRef,
        verificationBundleSha256: revokeBundle.sha256,
      }),
      makeEvent({
        id: "80000000-0000-4000-8000-000000000003",
        detail: revokeCand.detail,
        jurisdiction: "TX",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-08T18:15:00.000Z",
        reason: "Initial technical review request for TX.",
      }),
    ],
  };

  // 7. Governed candidate with independent professional verifier disabled & realistic mix of decisions (preserved 018B.2D baseline)
  const blocked = buildSyntheticCandidate(["GA", "NC"], "fixture-2026.91");
  const blockedHistory: Record<string, readonly GovernedReviewEventRecord[]> = {
    GA: [
      makeEvent({
        id: "10000000-0000-4000-8000-000000000002",
        detail: blocked.detail,
        jurisdiction: "GA",
        eventNumber: 2,
        decision: "APPROVED",
        approvalMode: PROFESSIONAL_APPROVAL_MODE,
        supersedesId: "10000000-0000-4000-8000-000000000001",
        recordedAt: "2026-12-06T15:00:00.000Z",
        reason: "Synthetic CPA approval fixture (verifier remains disabled).",
        reviewerDecidedAt: "2026-12-06T14:45:00.000Z",
      }),
      makeEvent({
        id: "10000000-0000-4000-8000-000000000001",
        detail: blocked.detail,
        jurisdiction: "GA",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-06T14:00:00.000Z",
        reason: "Initial review requested for GA 2026 packet.",
      }),
    ],
    NC: [
      makeEvent({
        id: "10000000-0000-4000-8000-000000000003",
        detail: blocked.detail,
        jurisdiction: "NC",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-06T14:15:00.000Z",
        reason: "Awaiting independent reviewer assignment.",
      }),
    ],
    CA: [
      makeEvent({
        id: "10000000-0000-4000-8000-000000000005",
        detail: blocked.detail,
        jurisdiction: "CA",
        eventNumber: 2,
        decision: "REJECTED",
        supersedesId: "10000000-0000-4000-8000-000000000004",
        recordedAt: "2026-12-06T15:30:00.000Z",
        reason: "Administrative rejection pending FTB final bracket verification.",
      }),
      makeEvent({
        id: "10000000-0000-4000-8000-000000000004",
        detail: blocked.detail,
        jurisdiction: "CA",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-06T14:20:00.000Z",
        reason: "Submitted CA packet for review.",
      }),
    ],
    TX: [
      makeEvent({
        id: "10000000-0000-4000-8000-000000000008",
        detail: blocked.detail,
        jurisdiction: "TX",
        eventNumber: 3,
        decision: "REVOKED",
        supersedesId: "10000000-0000-4000-8000-000000000007",
        recordedAt: "2026-12-06T16:00:00.000Z",
        reason: "Synthetic revocation exercise verifying append-only history retention.",
      }),
      makeEvent({
        id: "10000000-0000-4000-8000-000000000007",
        detail: blocked.detail,
        jurisdiction: "TX",
        eventNumber: 2,
        decision: "APPROVED",
        approvalMode: PROFESSIONAL_APPROVAL_MODE,
        supersedesId: "10000000-0000-4000-8000-000000000006",
        recordedAt: "2026-12-06T15:10:00.000Z",
        reason: "Synthetic prior approval before revocation.",
        reviewerDecidedAt: "2026-12-06T15:05:00.000Z",
      }),
      makeEvent({
        id: "10000000-0000-4000-8000-000000000006",
        detail: blocked.detail,
        jurisdiction: "TX",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-06T14:25:00.000Z",
        reason: "Initial TX review request.",
      }),
    ],
  };

  // Backward-compatible 018B.2D scenario retained for existing unit tests
  const ready = buildSyntheticCandidate(["GA"], "fixture-2026.93");
  const readyHistory: Record<string, readonly GovernedReviewEventRecord[]> = {
    GA: [
      makeEvent({
        id: "20000000-0000-4000-8000-000000000002",
        detail: ready.detail,
        jurisdiction: "GA",
        eventNumber: 2,
        decision: "APPROVED",
        approvalMode: PROFESSIONAL_APPROVAL_MODE,
        supersedesId: "20000000-0000-4000-8000-000000000001",
        recordedAt: "2026-12-06T16:10:00.000Z",
        reason: "Synthetic exact-subset approval (DEV preview only).",
        reviewerDecidedAt: "2026-12-06T16:00:00.000Z",
      }),
      makeEvent({
        id: "20000000-0000-4000-8000-000000000001",
        detail: ready.detail,
        jurisdiction: "GA",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-06T15:00:00.000Z",
        reason: "Requested GA independent review.",
      }),
    ],
    NC: [
      makeEvent({
        id: "20000000-0000-4000-8000-000000000003",
        detail: ready.detail,
        jurisdiction: "NC",
        eventNumber: 1,
        decision: "PENDING",
        supersedesId: null,
        recordedAt: "2026-12-06T15:05:00.000Z",
        reason: "NC remains unrequested and pending.",
      }),
    ],
  };

  return {
    migrations_unavailable: {
      key: "migrations_unavailable",
      title: "1. Migration Unavailable",
      description:
        "Migrations 032/033/035 unapplied. Both authorization modes unavailable; all approval, intake, and revocation controls fail closed.",
      detail: unapplied.detail,
      currentVerification: unapplied.currentVerification,
      contractStatus: "migrations_unavailable",
      verifierReady: false,
      technicalVerifierReady: undefined,
      professionalVerifierReady: undefined,
      initialHistoryByJurisdiction: {},
    },
    technical_auth_disabled: {
      key: "technical_auth_disabled",
      title: "2. Technical Authorization Disabled",
      description:
        "Migration 035 default: valid bundle loaded for GA/NC, but technicalVerifierReady = false and professionalVerifierReady = false. Approval stays disabled.",
      detail: techDisabled.detail,
      currentVerification: techDisabled.currentVerification,
      contractStatus: "available",
      verifierReady: false,
      technicalVerifierReady: false,
      professionalVerifierReady: false,
      initialHistoryByJurisdiction: techDisabledHistory,
      sampleBundleReference: techDisabledRef,
      sampleBundleSha256: techDisabledBundle.sha256,
      sampleBundlePayload: techDisabledBundle.bundle,
      initialPreflight: buildSyntheticPreflight(
        techDisabled.detail,
        techDisabledRef,
        techDisabledBundle.sha256,
        techDisabledBundle.bundle,
        techDisabledBundle.sha256,
      ),
    },
    invalid_or_missing_bundle: {
      key: "invalid_or_missing_bundle",
      title: "3. Missing or Invalid Verification Bundle",
      description:
        "Technical auth synthetically enabled, but submitted bundle fails SHA-256 verification (GA) and omits NC. Controls remain disabled and fail closed.",
      detail: invalidBundleCand.detail,
      currentVerification: invalidBundleCand.currentVerification,
      contractStatus: "available",
      verifierReady: true,
      technicalVerifierReady: true,
      professionalVerifierReady: false,
      initialHistoryByJurisdiction: invalidBundleHistory,
      sampleBundleReference: invalidBundleRef,
      sampleBundleSha256: wrongExpectedSha,
      sampleBundlePayload: invalidBundleBuilt.bundle,
      initialPreflight: buildSyntheticPreflight(
        invalidBundleCand.detail,
        invalidBundleRef,
        wrongExpectedSha,
        invalidBundleBuilt.bundle,
        invalidBundleBuilt.sha256,
      ),
    },
    valid_bundle_eligible: {
      key: "valid_bundle_eligible",
      title: "4. Valid Bundle & Approval Eligibility",
      description:
        "Valid Technical Verification Bundle covering GA, NC, CA (all PENDING + evidence matched). Test individual or bulk approval; unverified states remain unselectable.",
      detail: validEligibleCand.detail,
      currentVerification: validEligibleCand.currentVerification,
      contractStatus: "available",
      verifierReady: true,
      technicalVerifierReady: true,
      professionalVerifierReady: false,
      initialHistoryByJurisdiction: validEligibleHistory,
      sampleBundleReference: validEligibleRef,
      sampleBundleSha256: validEligibleBundle.sha256,
      sampleBundlePayload: validEligibleBundle.bundle,
      initialPreflight: buildSyntheticPreflight(
        validEligibleCand.detail,
        validEligibleRef,
        validEligibleBundle.sha256,
        validEligibleBundle.bundle,
        validEligibleBundle.sha256,
      ),
    },
    simulated_technical_approved: {
      key: "simulated_technical_approved",
      title: "5. Simulated Technical Approval",
      description:
        "GA approved under Technical Verification — Founder Authorized (independent_reviewer_id = NULL), Publication Readiness Eligible, Independent Professional Attestation disabled.",
      detail: approvedTechCand.detail,
      currentVerification: approvedTechCand.currentVerification,
      contractStatus: "available",
      verifierReady: true,
      technicalVerifierReady: true,
      professionalVerifierReady: false,
      initialHistoryByJurisdiction: approvedTechHistory,
      sampleBundleReference: approvedTechRef,
      sampleBundleSha256: approvedTechBundle.sha256,
      sampleBundlePayload: approvedTechBundle.bundle,
      initialPreflight: buildSyntheticPreflight(
        approvedTechCand.detail,
        approvedTechRef,
        approvedTechBundle.sha256,
        approvedTechBundle.bundle,
        approvedTechBundle.sha256,
      ),
    },
    revocation_loses_eligibility: {
      key: "revocation_loses_eligibility",
      title: "6. Revocation & Loss of Publication Eligibility",
      description:
        "GA starts approved & publication-eligible (TX already revoked). Revoke GA in-memory to verify immediate drop to 0 authorized and Blocked publication readiness.",
      detail: revokeCand.detail,
      currentVerification: revokeCand.currentVerification,
      contractStatus: "available",
      verifierReady: true,
      technicalVerifierReady: true,
      professionalVerifierReady: false,
      initialHistoryByJurisdiction: revokeHistory,
      sampleBundleReference: revokeRef,
      sampleBundleSha256: revokeBundle.sha256,
      sampleBundlePayload: revokeBundle.bundle,
      initialPreflight: buildSyntheticPreflight(
        revokeCand.detail,
        revokeRef,
        revokeBundle.sha256,
        revokeBundle.bundle,
        revokeBundle.sha256,
      ),
    },
    governed_blocked: {
      key: "governed_blocked",
      title: "7. Independent Professional Attestation Disabled & Mixed States",
      description:
        "Both authorization modes disabled; demonstrates independent professional attestation staying permanently disabled alongside mixed APPROVED/PENDING/REJECTED/REVOKED states.",
      detail: blocked.detail,
      currentVerification: blocked.currentVerification,
      contractStatus: "available",
      verifierReady: false,
      technicalVerifierReady: false,
      professionalVerifierReady: false,
      initialHistoryByJurisdiction: blockedHistory,
    },
    synthetic_partial_ready: {
      key: "synthetic_partial_ready",
      title: "Legacy Synthetic Partial Ready (Test Fixture)",
      description:
        "Retained backward-compatible synthetic fixture for 018B.2D unit tests.",
      detail: ready.detail,
      currentVerification: ready.currentVerification,
      contractStatus: "available",
      verifierReady: true,
      technicalVerifierReady: false,
      professionalVerifierReady: true,
      initialHistoryByJurisdiction: readyHistory,
      hiddenFromPrimarySelector: true,
    },
  };
}
