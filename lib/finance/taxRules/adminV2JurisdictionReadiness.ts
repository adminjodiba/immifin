import evidenceRegistry from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/registry.json";
import { US_STATE_AND_DC_CODES, type StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import type { AdminTaxRulesetDetail, AdminTaxRulesetVerificationSummary } from "./adminTaxRulesTypes";
import {
  LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL,
  PROFESSIONAL_ADMIN_PROVENANCE_LABEL,
  PROFESSIONAL_APPROVAL_MODE,
  TECHNICAL_APPROVAL_MODE,
  type TaxApprovalMode,
} from "./technicalVerificationBundle";
import { validateCanonicalTaxRuleset } from "./validate";

export type JurisdictionReviewDecisionStatus = "APPROVED" | "PENDING" | "REJECTED" | "REVOKED" | "NONE";
export type JurisdictionEvidenceStatus = "MATCHED" | "MISMATCHED" | "MISSING";
export type GovernedContractStatus = "available" | "migrations_unavailable" | "error";

export type GovernedReviewEventRecord = Readonly<{
  id: string;
  tax_ruleset_id: string;
  jurisdiction: string;
  tax_year: number;
  canonical_ruleset_id: string;
  ruleset_version: string;
  canonical_sha256: string;
  evidence_artifact_id: string;
  evidence_artifact_path: string;
  evidence_sha256: string;
  event_number: number;
  decision: "PENDING" | "APPROVED" | "REJECTED" | "REVOKED";
  supersedes_id: string | null;
  recorded_by_clerk_user_id: string;
  recorded_at: string;
  reason: string;
  independent_reviewer_id: string | null;
  reviewer_decided_at: string | null;
  reviewer_proof_reference: string | null;
  reviewer_proof_sha256: string | null;
}>;

export type AdminV2JurisdictionReviewerProvenance = Readonly<{
  approvalMode?: TaxApprovalMode | null;
  approvalModeLabel?: string | null;
  independentReviewerId: string | null;
  reviewerDecidedAt: string | null;
  reviewerProofReference: string | null;
  reviewerProofSha256: string | null;
  verificationBundleReference?: string | null;
  verificationBundleSha256?: string | null;
  recordedByClerkUserId: string;
  recordedAt: string;
  reason: string;
}>;

export type AdminV2JurisdictionActions = Readonly<{
  canRequestPending: boolean;
  canReject: boolean;
  canRevoke: boolean;
  canApprove: false;
  approveDisabledReason: string;
}>;

export type AdminV2JurisdictionRow = Readonly<{
  jurisdiction: StateOrDistrictCode;
  stateName: string;
  evidenceStatus: JurisdictionEvidenceStatus;
  evidenceArtifactId: string | null;
  evidenceArtifactPath: string | null;
  evidencePacketSha256: string | null;
  registryEvidenceSha256: string | null;
  reviewerDecisionStatus: JurisdictionReviewDecisionStatus;
  currentEventId: string | null;
  currentEventNumber: number | null;
  reviewerProvenance: AdminV2JurisdictionReviewerProvenance | null;
  runtimeAuthorizationRequested: boolean;
  packetReviewerAttested: boolean;
  actualRuntimeAuthorized: boolean;
  blockers: readonly string[];
  allowedActions: AdminV2JurisdictionActions;
}>;

export type AdminV2JurisdictionReadinessReport = Readonly<{
  rulesetId: string;
  canonicalRulesetId: string;
  taxYear: number;
  version: string;
  rulesetStatus: string;
  canonicalSha256: string;
  contractStatus: GovernedContractStatus;
  verifierReady: boolean;
  technicalVerifierReady?: boolean;
  professionalVerifierReady?: boolean;
  applicableCount: number;
  summary: Readonly<{
    requestedAuthorizationCount: number;
    actualRuntimeAuthorizedCount: number;
    approvedCount: number;
    pendingCount: number;
    rejectedCount: number;
    revokedCount: number;
    noDecisionCount: number;
    evidenceMatchedCount: number;
    evidenceIssueCount: number;
  }>;
  officialSourceVerification: Readonly<{
    status: "passed" | "failed" | "missing";
    verifiedAt: string | null;
    evidenceSha256: string | null;
    label: string;
    explanation: string;
  }>;
  independentReviewerApproval: Readonly<{
    status: "ready" | "blocked" | "unavailable";
    label: string;
    explanation: string;
    blockers: readonly string[];
  }>;
  publicationReadiness: Readonly<{
    eligible: boolean;
    blockers: readonly string[];
  }>;
  jurisdictions: readonly AdminV2JurisdictionRow[];
}>;

export const APPROVE_DISABLED_REASON =
  "Approval submission is disabled until the independent reviewer roster and cryptographic proof verification mechanism are approved and enabled.";

const STATE_NAMES: Record<StateOrDistrictCode, string> = {
  AK: "Alaska", AL: "Alabama", AR: "Arkansas", AZ: "Arizona", CA: "California",
  CO: "Colorado", CT: "Connecticut", DC: "District of Columbia", DE: "Delaware", FL: "Florida",
  GA: "Georgia", HI: "Hawaii", IA: "Iowa", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", MA: "Massachusetts",
  MD: "Maryland", ME: "Maine", MI: "Michigan", MN: "Minnesota", MO: "Missouri",
  MS: "Mississippi", MT: "Montana", NC: "North Carolina", ND: "North Dakota", NE: "Nebraska",
  NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NV: "Nevada", NY: "New York",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island",
  SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VA: "Virginia", VT: "Vermont", WA: "Washington", WI: "Wisconsin", WV: "West Virginia",
  WY: "Wyoming",
};

function isNonblank(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function asDecision(value: unknown): JurisdictionReviewDecisionStatus {
  if (value === "APPROVED" || value === "PENDING" || value === "REJECTED" || value === "REVOKED") {
    return value;
  }
  return "NONE";
}

function resolveRegistryEvidence(jurisdiction: StateOrDistrictCode, taxYear: number) {
  const researchRecords = evidenceRegistry.records.filter((record) => record.jurisdiction === jurisdiction);
  const evidenceRules = evidenceRegistry.stateIncomeTaxEvidence.filter((rule) => rule.jurisdiction === jurisdiction);
  const record = researchRecords[0];
  const artifact = evidenceRules[0]?.evidenceArtifact;
  if (
    evidenceRegistry.taxYear !== taxYear ||
    researchRecords.length !== 1 ||
    evidenceRules.length !== 1 ||
    record?.effectiveTaxYear !== taxYear ||
    !artifact
  ) {
    return null;
  }
  return {
    artifactId: artifact.id,
    artifactPath: artifact.path,
    sha256: artifact.sha256,
    recordPacketId: record.evidencePacket?.id ?? null,
    recordPacketSha256: record.evidencePacket?.sha256 ?? null,
  };
}

function isHeadApprovalBindingValid(
  row: Record<string, unknown>,
  detail: AdminTaxRulesetDetail,
  packetEvidenceSha256: string | null,
  registryArtifact: ReturnType<typeof resolveRegistryEvidence>,
  modeReadiness: Readonly<{ technicalVerifierReady?: boolean; professionalVerifierReady?: boolean }>,
): boolean {
  if (row.decision !== "APPROVED") return false;
  if (row.tax_ruleset_id !== detail.id) return false;
  if (row.tax_year !== detail.taxYear) return false;
  if (row.canonical_ruleset_id !== detail.canonicalRulesetId) return false;
  if (row.ruleset_version !== detail.version) return false;
  if (row.canonical_sha256 !== detail.canonicalSha256) return false;
  if (!packetEvidenceSha256 || row.evidence_sha256 !== packetEvidenceSha256) return false;
  if (!registryArtifact || registryArtifact.sha256 !== packetEvidenceSha256) return false;
  if (row.evidence_artifact_id !== registryArtifact.artifactId) return false;
  if (row.evidence_artifact_path !== registryArtifact.artifactPath) return false;
  if (!isNonblank(row.recorded_by_clerk_user_id)) return false;
  if (typeof row.reviewer_decided_at !== "string" || typeof row.recorded_at !== "string") return false;
  if (!(Date.parse(row.reviewer_decided_at) <= Date.parse(row.recorded_at))) return false;

  if (row.approval_mode === TECHNICAL_APPROVAL_MODE) {
    if (modeReadiness.technicalVerifierReady !== true) return false;
    if (row.independent_reviewer_id != null || row.reviewer_proof_reference != null || row.reviewer_proof_sha256 != null) {
      return false;
    }
    if (!isNonblank(row.verification_bundle_reference)) return false;
    if (typeof row.verification_bundle_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.verification_bundle_sha256)) {
      return false;
    }
    return true;
  }

  if (row.approval_mode !== undefined && row.approval_mode !== null && row.approval_mode !== PROFESSIONAL_APPROVAL_MODE) {
    return false;
  }
  if (modeReadiness.professionalVerifierReady === false) return false;
  if (!isNonblank(row.independent_reviewer_id)) return false;
  if (row.independent_reviewer_id.trim() === row.recorded_by_clerk_user_id.trim()) return false;
  if (!isNonblank(row.reviewer_proof_reference)) return false;
  if (typeof row.reviewer_proof_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.reviewer_proof_sha256)) return false;
  return true;
}

export function buildAdminV2JurisdictionReadiness(input: Readonly<{
  detail: AdminTaxRulesetDetail;
  currentVerification: AdminTaxRulesetVerificationSummary | null;
  contractStatus: GovernedContractStatus;
  snapshot: Readonly<{
    verifierReady: boolean;
    technicalVerifierReady?: boolean;
    professionalVerifierReady?: boolean;
    decisions: readonly Record<string, unknown>[];
  }> | null;
}>): AdminV2JurisdictionReadinessReport | null {
  const { detail, currentVerification, contractStatus, snapshot } = input;
  if (detail.schemaVersion !== 2) return null;

  const validated = validateCanonicalTaxRuleset(detail.canonicalPayload);
  if (!validated.ok || validated.value.schemaVersion !== 2) return null;

  const verifierReady = contractStatus === "available" && Boolean(snapshot?.verifierReady);
  const technicalVerifierReady =
    contractStatus === "available" && Boolean(snapshot?.technicalVerifierReady);
  const professionalVerifierReady =
    contractStatus === "available" &&
    (snapshot?.professionalVerifierReady === undefined
      ? verifierReady
      : Boolean(snapshot.professionalVerifierReady));
  const decisions = snapshot?.decisions ?? [];

  const packets = [...validated.value.stateIncomeTaxRulesets].sort((a, b) =>
    a.stateCode.localeCompare(b.stateCode),
  );

  let requestedAuthorizationCount = 0;
  let actualRuntimeAuthorizedCount = 0;
  let approvedCount = 0;
  let pendingCount = 0;
  let rejectedCount = 0;
  let revokedCount = 0;
  let noDecisionCount = 0;
  let evidenceMatchedCount = 0;
  let evidenceIssueCount = 0;

  const reviewerBlockers: string[] = [];
  if (contractStatus === "migrations_unavailable") {
    reviewerBlockers.push(
      "Jurisdiction review database migrations (032/033) are not yet applied. Decision history, intake actions, and governed V2 publication are unavailable.",
    );
  } else if (contractStatus === "error") {
    reviewerBlockers.push(
      "Unable to read current jurisdiction review state from the database contract. Publication fails closed.",
    );
  }

  const jurisdictions: AdminV2JurisdictionRow[] = packets.map((packet) => {
    const jurisdiction = US_STATE_AND_DC_CODES.find((code) => code === packet.stateCode) ?? (packet.stateCode as StateOrDistrictCode);
    const stateName = STATE_NAMES[jurisdiction] ?? jurisdiction;
    const packetEvidenceSha256 = asNullableString(packet.evidencePacketSha256);
    const registryEvidence = resolveRegistryEvidence(jurisdiction, detail.taxYear);

    let evidenceStatus: JurisdictionEvidenceStatus = "MISSING";
    if (registryEvidence && packetEvidenceSha256) {
      const matchesRegistry =
        registryEvidence.sha256 === packetEvidenceSha256 &&
        registryEvidence.recordPacketId === registryEvidence.artifactId &&
        registryEvidence.recordPacketSha256 === packetEvidenceSha256;
      evidenceStatus = matchesRegistry ? "MATCHED" : "MISMATCHED";
    } else if (packetEvidenceSha256 || registryEvidence) {
      evidenceStatus = "MISMATCHED";
    }

    if (evidenceStatus === "MATCHED") evidenceMatchedCount += 1;
    else evidenceIssueCount += 1;

    const matchingHeads = decisions.filter((row) => row.jurisdiction === jurisdiction);
    const head = matchingHeads.length === 1 ? matchingHeads[0] : null;
    const reviewerDecisionStatus = head ? asDecision(head.decision) : "NONE";

    if (reviewerDecisionStatus === "APPROVED") approvedCount += 1;
    else if (reviewerDecisionStatus === "PENDING") pendingCount += 1;
    else if (reviewerDecisionStatus === "REJECTED") rejectedCount += 1;
    else if (reviewerDecisionStatus === "REVOKED") revokedCount += 1;
    else noDecisionCount += 1;

    const runtimeAuthorizationRequested = packet.runtimeAuthorization === "AUTHORIZED";
    const packetReviewerAttested = packet.reviewerAttested === true;
    if (runtimeAuthorizationRequested) requestedAuthorizationCount += 1;

    const approvalBindingValid =
      head !== null &&
      isHeadApprovalBindingValid(head, detail, packetEvidenceSha256, registryEvidence, {
        technicalVerifierReady,
        professionalVerifierReady,
      });

    const actualRuntimeAuthorized =
      contractStatus === "available" &&
      verifierReady &&
      runtimeAuthorizationRequested &&
      packetReviewerAttested &&
      evidenceStatus === "MATCHED" &&
      approvalBindingValid;

    if (actualRuntimeAuthorized) actualRuntimeAuthorizedCount += 1;

    const rowBlockers: string[] = [];
    if (matchingHeads.length > 1) {
      rowBlockers.push("Conflicting current review heads detected.");
    }
    if (runtimeAuthorizationRequested) {
      if (contractStatus !== "available") {
        rowBlockers.push("Jurisdiction review database contract (032/033) is unavailable.");
      } else if (!verifierReady) {
        rowBlockers.push("Independent reviewer verification mechanism is disabled.");
      }
      if (!packetReviewerAttested) {
        rowBlockers.push("Packet reviewerAttested flag is false.");
      }
      if (evidenceStatus !== "MATCHED") {
        rowBlockers.push("Packet evidence hash does not match retained jurisdiction evidence lineage.");
      }
      if (reviewerDecisionStatus !== "APPROVED") {
        rowBlockers.push(
          reviewerDecisionStatus === "NONE"
            ? "Missing independent reviewer approval."
            : `Current reviewer decision is ${reviewerDecisionStatus} (APPROVED required).`,
        );
      } else if (!approvalBindingValid) {
        rowBlockers.push("Approved review head does not match this immutable ruleset or evidence lineage.");
      }
    } else if (reviewerDecisionStatus === "APPROVED") {
      rowBlockers.push("Approved review head exists, but packet does not request runtime authorization.");
    }

    const canMutate = contractStatus === "available";
    const isImported = detail.status === "imported";
    const canRevokeStatus =
      detail.status === "imported" || detail.status === "published" || detail.status === "archived";

    const canRequestPending =
      canMutate &&
      isImported &&
      evidenceStatus === "MATCHED" &&
      (reviewerDecisionStatus === "NONE" ||
        reviewerDecisionStatus === "REJECTED" ||
        reviewerDecisionStatus === "APPROVED");
    const canReject =
      canMutate && isImported && evidenceStatus === "MATCHED" && reviewerDecisionStatus === "PENDING";
    const canRevoke =
      canMutate && canRevokeStatus && reviewerDecisionStatus === "APPROVED" && head !== null;

    const rawApprovalMode =
      head?.approval_mode === TECHNICAL_APPROVAL_MODE
        ? TECHNICAL_APPROVAL_MODE
        : head?.approval_mode === PROFESSIONAL_APPROVAL_MODE
          ? PROFESSIONAL_APPROVAL_MODE
          : null;
    const approvalModeLabel =
      rawApprovalMode === TECHNICAL_APPROVAL_MODE
        ? LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL
        : rawApprovalMode === PROFESSIONAL_APPROVAL_MODE
          ? PROFESSIONAL_ADMIN_PROVENANCE_LABEL
          : null;

    const reviewerProvenance: AdminV2JurisdictionReviewerProvenance | null = head
      ? {
          approvalMode: rawApprovalMode,
          approvalModeLabel,
          independentReviewerId: asNullableString(head.independent_reviewer_id),
          reviewerDecidedAt: asNullableString(head.reviewer_decided_at),
          reviewerProofReference: asNullableString(head.reviewer_proof_reference),
          reviewerProofSha256: asNullableString(head.reviewer_proof_sha256),
          verificationBundleReference: asNullableString(head.verification_bundle_reference),
          verificationBundleSha256: asNullableString(head.verification_bundle_sha256),
          recordedByClerkUserId: asNullableString(head.recorded_by_clerk_user_id) ?? "—",
          recordedAt: asNullableString(head.recorded_at) ?? "—",
          reason: asNullableString(head.reason) ?? "—",
        }
      : null;

    return {
      jurisdiction,
      stateName,
      evidenceStatus,
      evidenceArtifactId: registryEvidence?.artifactId ?? asNullableString(head?.evidence_artifact_id),
      evidenceArtifactPath: registryEvidence?.artifactPath ?? asNullableString(head?.evidence_artifact_path),
      evidencePacketSha256: packetEvidenceSha256,
      registryEvidenceSha256: registryEvidence?.sha256 ?? null,
      reviewerDecisionStatus,
      currentEventId: asNullableString(head?.id),
      currentEventNumber: typeof head?.event_number === "number" ? head.event_number : null,
      reviewerProvenance,
      runtimeAuthorizationRequested,
      packetReviewerAttested,
      actualRuntimeAuthorized,
      blockers: rowBlockers,
      allowedActions: {
        canRequestPending,
        canReject,
        canRevoke,
        canApprove: false,
        approveDisabledReason: APPROVE_DISABLED_REASON,
      },
    };
  });

  if (contractStatus === "available") {
    if (requestedAuthorizationCount > 0 && !verifierReady) {
      reviewerBlockers.push(
        `Independent reviewer verification is disabled while ${requestedAuthorizationCount} jurisdiction(s) request runtime authorization.`,
      );
    }
    const mismatchedRows = jurisdictions.filter((row) => row.blockers.length > 0);
    if (mismatchedRows.length > 0) {
      const sample = mismatchedRows.slice(0, 6).map((row) => row.jurisdiction).join(", ");
      const suffix = mismatchedRows.length > 6 ? ` (+${mismatchedRows.length - 6} more)` : "";
      reviewerBlockers.push(
        `${mismatchedRows.length} jurisdiction(s) have unresolved reviewer or lineage blockers: ${sample}${suffix}.`,
      );
    }
  }

  const officialSourceStatus: "passed" | "failed" | "missing" =
    currentVerification?.verificationStatus === "passed"
      ? "passed"
      : currentVerification?.verificationStatus === "failed"
        ? "failed"
        : "missing";

  const officialSourceVerification = {
    status: officialSourceStatus,
    verifiedAt: currentVerification?.verifiedAt ?? null,
    evidenceSha256: currentVerification?.evidenceSha256 ?? null,
    label:
      officialSourceStatus === "passed"
        ? "Passed (candidate-level)"
        : officialSourceStatus === "failed"
          ? "Failed (adverse findings)"
          : "Missing (not recorded)",
    explanation:
      "Official-source verification (migration 027) validates the candidate packet against cited government sources. It is separate from independent per-jurisdiction reviewer approval and never authorizes state income tax runtime calculation on its own.",
  } as const;

  const independentReviewerApprovalStatus: "ready" | "blocked" | "unavailable" =
    contractStatus !== "available"
      ? "unavailable"
      : reviewerBlockers.length === 0
        ? "ready"
        : "blocked";

  const independentReviewerApproval = {
    status: independentReviewerApprovalStatus,
    label:
      independentReviewerApprovalStatus === "ready"
        ? requestedAuthorizationCount === 0
          ? "Satisfied (0 jurisdictions requested)"
          : `Ready (${actualRuntimeAuthorizedCount} of ${requestedAuthorizationCount} authorized)`
        : independentReviewerApprovalStatus === "unavailable"
          ? "Unavailable (migrations 032/033 not applied)"
          : "Blocked (independent approval required)",
    explanation:
      "Independent reviewer approval (migrations 032/033) governs which V2 state income tax packets may execute at runtime. Every requested jurisdiction requires a verified independent reviewer APPROVED head matching exact ruleset and evidence hashes.",
    blockers: reviewerBlockers,
  } as const;

  const publicationBlockers: string[] = [];
  if (detail.status !== "imported") {
    publicationBlockers.push(
      `Ruleset status is "${detail.status}". Only an imported, unpublished candidate can be published.`,
    );
  }
  if (officialSourceStatus !== "passed") {
    publicationBlockers.push(
      officialSourceStatus === "failed"
        ? "Current official-source verification failed due to adverse or blocking findings."
        : "Current passed official-source verification is required before publication.",
    );
  }
  for (const blocker of reviewerBlockers) {
    publicationBlockers.push(blocker);
  }

  return {
    rulesetId: detail.id,
    canonicalRulesetId: detail.canonicalRulesetId,
    taxYear: detail.taxYear,
    version: detail.version,
    rulesetStatus: detail.status,
    canonicalSha256: detail.canonicalSha256,
    contractStatus,
    verifierReady,
    technicalVerifierReady,
    professionalVerifierReady,
    applicableCount: jurisdictions.length,
    summary: {
      requestedAuthorizationCount,
      actualRuntimeAuthorizedCount,
      approvedCount,
      pendingCount,
      rejectedCount,
      revokedCount,
      noDecisionCount,
      evidenceMatchedCount,
      evidenceIssueCount,
    },
    officialSourceVerification,
    independentReviewerApproval,
    publicationReadiness: {
      eligible: publicationBlockers.length === 0,
      blockers: publicationBlockers,
    },
    jurisdictions,
  };
}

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
