import evidenceRegistry from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/registry.json";
import type {
  AdminTaxRulesetDetail,
  AdminTaxRulesetVerificationSummary,
} from "./adminTaxRulesTypes";
import {
  buildAdminV2JurisdictionReadiness,
  type AdminV2JurisdictionReadinessReport,
  type GovernedContractStatus,
  type GovernedReviewEventRecord,
} from "./adminV2JurisdictionReadiness";
import { prepareInactive2026V3EitcCandidateRuleset } from "./candidate2026Eitc";
import { hashCanonicalTaxRuleset } from "./canonical";

export type DevPreviewScenarioKey =
  | "governed_blocked"
  | "migrations_unavailable"
  | "synthetic_partial_ready";

export type DevPreviewScenarioBundle = Readonly<{
  key: DevPreviewScenarioKey;
  title: string;
  description: string;
  detail: AdminTaxRulesetDetail;
  currentVerification: AdminTaxRulesetVerificationSummary | null;
  contractStatus: GovernedContractStatus;
  verifierReady: boolean;
  initialHistoryByJurisdiction: Readonly<Record<string, readonly GovernedReviewEventRecord[]>>;
}>;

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

function makeEvent(input: {
  id: string;
  detail: AdminTaxRulesetDetail;
  jurisdiction: string;
  eventNumber: number;
  decision: "PENDING" | "APPROVED" | "REJECTED" | "REVOKED";
  supersedesId: string | null;
  recordedAt: string;
  reason: string;
  reviewerId?: string;
  reviewerDecidedAt?: string;
}): GovernedReviewEventRecord {
  const artifact = artifactFor(input.jurisdiction);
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
    independent_reviewer_id: input.decision === "APPROVED" ? (input.reviewerId ?? "synthetic_cpa_reviewer_01") : null,
    reviewer_decided_at: input.decision === "APPROVED" ? (input.reviewerDecidedAt ?? input.recordedAt) : null,
    reviewer_proof_reference: input.decision === "APPROVED" ? `fixtures/synthetic-proof-${input.jurisdiction.toLowerCase()}.sig` : null,
    reviewer_proof_sha256: input.decision === "APPROVED" ? "d".repeat(64) : null,
  };
}

export function buildDevAdminV2PreviewScenarios(): Readonly<Record<DevPreviewScenarioKey, DevPreviewScenarioBundle>> {
  // 1. Governed candidate with verifier disabled & realistic mix of decisions
  const blocked = buildSyntheticCandidate(["GA", "NC"], "fixture-2026.91");
  const blockedHistory: Record<string, readonly GovernedReviewEventRecord[]> = {
    GA: [
      makeEvent({
        id: "10000000-0000-4000-8000-000000000002",
        detail: blocked.detail,
        jurisdiction: "GA",
        eventNumber: 2,
        decision: "APPROVED",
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

  // 2. Migrations 032/033 unavailable graceful degradation
  const unapplied = buildSyntheticCandidate(["GA"], "fixture-2026.92");

  // 3. Synthetic partial-authorization ready state (isolated preview only)
  const ready = buildSyntheticCandidate(["GA"], "fixture-2026.93");
  const readyHistory: Record<string, readonly GovernedReviewEventRecord[]> = {
    GA: [
      makeEvent({
        id: "20000000-0000-4000-8000-000000000002",
        detail: ready.detail,
        jurisdiction: "GA",
        eventNumber: 2,
        decision: "APPROVED",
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
    governed_blocked: {
      key: "governed_blocked",
      title: "1. Verifier Disabled & Mixed Decision States (Default)",
      description:
        "Official-source verification passed, independent verifier disabled, GA/NC requested, CA rejected, TX revoked. Demonstrates dual-gate separation, 0 actual runtime authorizations, disabled approval button, and exact publication blockers.",
      detail: blocked.detail,
      currentVerification: blocked.currentVerification,
      contractStatus: "available",
      verifierReady: false,
      initialHistoryByJurisdiction: blockedHistory,
    },
    migrations_unavailable: {
      key: "migrations_unavailable",
      title: "2. Migrations 032/033 Unapplied (Graceful Degradation)",
      description:
        "Simulates the current DEV state where migrations 032 and 033 are unapplied. Intake controls disable gracefully while all 51 jurisdictions remain inspectable.",
      detail: unapplied.detail,
      currentVerification: unapplied.currentVerification,
      contractStatus: "migrations_unavailable",
      verifierReady: false,
      initialHistoryByJurisdiction: {},
    },
    synthetic_partial_ready: {
      key: "synthetic_partial_ready",
      title: "3. Synthetic Partial-Authorization Ready (Isolated Preview)",
      description:
        "Purely synthetic preview simulating exact-subset readiness (GA approved, NC pending/unrequested). Try revoking GA in-memory to observe immediate publication blocking.",
      detail: ready.detail,
      currentVerification: ready.currentVerification,
      contractStatus: "available",
      verifierReady: true,
      initialHistoryByJurisdiction: readyHistory,
    },
  };
}

export function evaluatePreviewScenarioReadiness(
  scenario: DevPreviewScenarioBundle,
  historyByJurisdiction: Readonly<Record<string, readonly GovernedReviewEventRecord[]>>,
): AdminV2JurisdictionReadinessReport {
  const heads = Object.values(historyByJurisdiction)
    .map((events) => events[0])
    .filter((event): event is GovernedReviewEventRecord => Boolean(event));

  const readiness = buildAdminV2JurisdictionReadiness({
    detail: scenario.detail,
    currentVerification: scenario.currentVerification,
    contractStatus: scenario.contractStatus,
    snapshot:
      scenario.contractStatus === "available"
        ? { verifierReady: scenario.verifierReady, decisions: heads }
        : null,
  });
  if (!readiness) {
    throw new Error("Synthetic preview fixture failed to build V2 readiness.");
  }
  return readiness;
}
