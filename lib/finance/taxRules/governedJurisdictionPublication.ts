import "server-only";

import evidenceRegistry from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/registry.json";
import { US_STATE_AND_DC_CODES } from "@/lib/finance/taxEngine2026/contracts";
import { createTrustedPublishedTaxAuthorizationProvider, publishedTrustedTaxAuthorizationProvider } from "@/lib/finance/takeHomePay/publishedTrustedTaxAuthorization";
import type { TrustedTaxAuthorizationProvider } from "@/lib/finance/takeHomePay/trustedRuntimeTaxEngine";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { hashCanonicalTaxRuleset } from "./canonical";
import {
  PROFESSIONAL_APPROVAL_MODE,
  TECHNICAL_APPROVAL_MODE,
  type TaxApprovalMode,
} from "./technicalVerificationBundle";
import type { CanonicalTaxRulesetV2 } from "./types";

type Snapshot = Readonly<{
  verifierReady: boolean;
  technicalVerifierReady?: boolean;
  professionalVerifierReady?: boolean;
  decisions: readonly Record<string, unknown>[];
}>;
export type GovernedJurisdictionSnapshotReadResult =
  | Readonly<{ status: "available"; snapshot: Snapshot }>
  | Readonly<{ status: "migrations_unavailable"; snapshot: null }>
  | Readonly<{ status: "error"; snapshot: null }>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isNonblank(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isMissingGovernedContractError(error: { code?: string | null; message?: string | null }): boolean {
  const text = `${error.code ?? ""} ${error.message ?? ""}`;
  return /PGRST202|42883|42P01|does not exist|Could not find the function/i.test(text);
}

export async function readGovernedJurisdictionSnapshotWithStatus(
  databaseId: string,
): Promise<GovernedJurisdictionSnapshotReadResult> {
  const { data, error } = await getSupabaseAdminClient().rpc("read_finance_governed_jurisdiction_reviews", {
    p_ruleset_id: databaseId,
  });
  if (error) {
    return isMissingGovernedContractError(error)
      ? { status: "migrations_unavailable", snapshot: null }
      : { status: "error", snapshot: null };
  }
  if (!isRecord(data) || typeof data.verifierReady !== "boolean" ||
      !Array.isArray(data.decisions) || !data.decisions.every((row: unknown) =>
        isRecord(row) && US_STATE_AND_DC_CODES.some((code) => code === row.jurisdiction))) {
    return { status: "error", snapshot: null };
  }
  return {
    status: "available",
    snapshot: {
      verifierReady: data.verifierReady,
      technicalVerifierReady:
        typeof data.technicalVerifierReady === "boolean" ? data.technicalVerifierReady : undefined,
      professionalVerifierReady:
        typeof data.professionalVerifierReady === "boolean"
          ? data.professionalVerifierReady
          : undefined,
      decisions: data.decisions,
    },
  };
}

export async function readGovernedJurisdictionSnapshot(databaseId: string): Promise<Snapshot | null> {
  const result = await readGovernedJurisdictionSnapshotWithStatus(databaseId);
  return result.snapshot;
}

type RulesetBinding = Readonly<{ databaseId: string; canonicalSha256: string; ruleset: CanonicalTaxRulesetV2 }>;

export function evaluateGovernedJurisdictionSnapshot(binding: RulesetBinding, snapshot: Snapshot | null) {
  const { ruleset, canonicalSha256, databaseId } = binding;
  const publication = {
    taxYear: ruleset.taxYear, rulesetId: ruleset.id, rulesetVersion: ruleset.version, rulesetSha256: canonicalSha256,
  };
  const selected = ruleset.stateIncomeTaxRulesets.filter((packet) => packet.runtimeAuthorization === "AUTHORIZED");
  const approved = snapshot?.decisions.filter((row) => row.decision === "APPROVED") ?? [];
  const validDigest = hashCanonicalTaxRuleset(ruleset) === canonicalSha256;
  const decisions = selected.flatMap((packet) => {
    if (!validDigest || !snapshot?.verifierReady || packet.taxYear !== ruleset.taxYear ||
        ruleset.stateIncomeTaxRulesets.filter((entry) => entry.stateCode === packet.stateCode).length !== 1) return [];
    const jurisdiction = US_STATE_AND_DC_CODES.find((code) => code === packet.stateCode);
    if (!jurisdiction) return [];
    const heads = snapshot.decisions.filter((row) => row.jurisdiction === jurisdiction);
    if (heads.length !== 1) return [];
    const row = heads[0];
    if (row.decision !== "APPROVED" || row.tax_ruleset_id !== databaseId ||
        row.tax_year !== ruleset.taxYear || row.canonical_ruleset_id !== ruleset.id ||
        row.ruleset_version !== ruleset.version || row.canonical_sha256 !== canonicalSha256 ||
        row.evidence_sha256 !== packet.evidencePacketSha256 || typeof row.evidence_sha256 !== "string" ||
        !isNonblank(row.evidence_artifact_id) || !isNonblank(row.evidence_artifact_path) ||
        !isNonblank(row.recorded_by_clerk_user_id) ||
        typeof row.reviewer_decided_at !== "string" || typeof row.recorded_at !== "string" ||
        !(Date.parse(row.reviewer_decided_at) <= Date.parse(row.recorded_at))) return [];

    const approvalMode = row.approval_mode;
    if (approvalMode === TECHNICAL_APPROVAL_MODE) {
      if (snapshot.technicalVerifierReady !== true) return [];
      const technicalPacketFlagValid =
        packet.authorizationMode === TECHNICAL_APPROVAL_MODE
          ? packet.reviewerAttested === false
          : packet.reviewerAttested === true;
      if (!technicalPacketFlagValid) return [];
      // Technical approvals must never populate independent professional reviewer credentials.
      if (row.independent_reviewer_id != null || row.reviewer_proof_reference != null || row.reviewer_proof_sha256 != null) {
        return [];
      }
      if (!isNonblank(row.verification_bundle_reference) ||
          typeof row.verification_bundle_sha256 !== "string" ||
          !/^[a-f0-9]{64}$/.test(row.verification_bundle_sha256)) {
        return [];
      }
      return [{
        jurisdiction,
        recommendation: "APPROVED_FOR_PRODUCTION",
        publication,
        productionUseAuthorized: true,
        approvalMode: TECHNICAL_APPROVAL_MODE as TaxApprovalMode,
        evidenceArtifact: { id: row.evidence_artifact_id, path: row.evidence_artifact_path, sha256: row.evidence_sha256 },
        technicalVerification: {
          verified: true as const,
          verifiedAt: row.reviewer_decided_at,
          bundleReference: row.verification_bundle_reference,
          bundleSha256: row.verification_bundle_sha256,
        } as
          | Readonly<{ verified: true; verifiedAt: string; bundleReference: string; bundleSha256: string }>
          | undefined,
        reviewerAttestation: { required: true as const, attested: false } as Readonly<{
          required: true;
          attested: boolean;
          reviewerId?: string;
          reviewedAt?: string;
        }>,
      }];
    }

    // INDEPENDENT_PROFESSIONAL_ATTESTED (or legacy 033 row without explicit approval_mode)
    if (approvalMode !== undefined && approvalMode !== null && approvalMode !== PROFESSIONAL_APPROVAL_MODE) {
      return [];
    }
    if (snapshot.professionalVerifierReady === false) return [];
    if (packet.reviewerAttested !== true || packet.authorizationMode === TECHNICAL_APPROVAL_MODE) {
      return [];
    }
    if (!isNonblank(row.independent_reviewer_id) ||
        row.independent_reviewer_id.trim() === row.recorded_by_clerk_user_id.trim() ||
        !isNonblank(row.reviewer_proof_reference) || typeof row.reviewer_proof_sha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(row.reviewer_proof_sha256)) return [];
    return [{
      jurisdiction, recommendation: "APPROVED_FOR_PRODUCTION", publication, productionUseAuthorized: true,
      approvalMode: PROFESSIONAL_APPROVAL_MODE as TaxApprovalMode,
      technicalVerification: undefined as
        | Readonly<{ verified: true; verifiedAt: string; bundleReference: string; bundleSha256: string }>
        | undefined,
      evidenceArtifact: { id: row.evidence_artifact_id, path: row.evidence_artifact_path, sha256: row.evidence_sha256 },
      reviewerAttestation: { required: true as const, attested: true, reviewerId: row.independent_reviewer_id, reviewedAt: row.reviewer_decided_at } as Readonly<{
        required: true;
        attested: boolean;
        reviewerId?: string;
        reviewedAt?: string;
      }>,
    }];
  });
  const scoped = createTrustedPublishedTaxAuthorizationProvider({
    taxYear: ruleset.taxYear, decisions: [], stateIncomeTaxDecisions: decisions,
  }, evidenceRegistry);
  const provider: TrustedTaxAuthorizationProvider = {
    authorizationFor: (jurisdiction, component, selectedPublication) => component === "stateIndividualIncomeTax"
      ? scoped.authorizationFor(jurisdiction, component, selectedPublication)
      : publishedTrustedTaxAuthorizationProvider.authorizationFor(jurisdiction, component, selectedPublication),
  };
  const approvalMismatch = approved.length !== selected.length ||
    selected.some((packet) => !decisions.some(({ jurisdiction }) => jurisdiction === packet.stateCode &&
      provider.authorizationFor(jurisdiction, "stateIndividualIncomeTax", publication)));
  const publicationError = !snapshot || !validDigest ? "CONTRACT_UNAVAILABLE"
    : selected.length > 0 && !snapshot.verifierReady ? "VERIFIER_UNAVAILABLE"
    : approvalMismatch ? "APPROVAL_MISMATCH" : null;
  return { provider, publicationError };
}
