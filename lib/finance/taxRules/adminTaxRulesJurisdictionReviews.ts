import "server-only";

import registry from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/registry.json";
import { US_STATE_AND_DC_CODES, type StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { assertAdminTaxRulesetId, getAdminTaxRuleset } from "./adminTaxRules";
import { hashCanonicalTaxRuleset } from "./canonical";
import { validateTechnicalVerificationBundleForJurisdiction } from "./technicalVerificationBundle";
import { validateCanonicalTaxRuleset } from "./validate";

type JurisdictionReviewErrorCode =
  | "INVALID_REQUEST"
  | "RULESET_NOT_FOUND"
  | "REVIEW_VERIFIER_UNAVAILABLE"
  | "REVIEW_INVALID_BUNDLE"
  | "REVIEW_LINEAGE_MISMATCH"
  | "REVIEW_RPC_NOT_DEPLOYED"
  | "REVIEW_STALE_HEAD"
  | "REVIEW_INVALID_TRANSITION"
  | "REVIEW_OPERATION_FAILED";

export class AdminTaxRulesJurisdictionReviewError extends Error {
  constructor(message: string, readonly status: number, readonly code: JurisdictionReviewErrorCode) {
    super(message);
    this.name = "AdminTaxRulesJurisdictionReviewError";
  }
}

type RecordedDecision = "PENDING" | "REJECTED" | "REVOKED";
type ReviewAppendParameters = {
  p_tax_ruleset_id: string;
  p_jurisdiction: StateOrDistrictCode;
  p_canonical_sha256: string;
  p_evidence_artifact_id: string | null;
  p_evidence_artifact_path: string | null;
  p_evidence_sha256: string | null;
  p_decision: RecordedDecision;
  p_supersedes_id: string | null;
  p_recorded_by_clerk_user_id: string;
  p_reason: string;
};
type ReviewListParameters = {
  p_tax_ruleset_id: string;
  p_jurisdiction: StateOrDistrictCode;
  p_before: number | null;
};
type TechnicalApprovalParameters = {
  p_tax_ruleset_id: string;
  p_jurisdiction: StateOrDistrictCode;
  p_canonical_sha256: string;
  p_evidence_artifact_id: string;
  p_evidence_artifact_path: string;
  p_evidence_sha256: string;
  p_supersedes_id: string;
  p_recorded_by_clerk_user_id: string;
  p_reason: string;
  p_verified_at: string;
  p_verification_bundle_reference: string;
  p_verification_bundle_sha256: string;
  p_verification_bundle_payload: unknown;
};
type ReviewRpcResult = {
  data: unknown;
  error: { code?: string; message: string } | null;
};

function assertJurisdiction(value: unknown): StateOrDistrictCode {
  const jurisdiction = US_STATE_AND_DC_CODES.find((code) => code === value);
  if (!jurisdiction) throw new AdminTaxRulesJurisdictionReviewError("A valid jurisdiction is required.", 400, "INVALID_REQUEST");
  return jurisdiction;
}

function parseReview(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AdminTaxRulesJurisdictionReviewError("A review event is required.", 400, "INVALID_REQUEST");
  }
  const input = body as Record<string, unknown>;
  if (input.decision === "APPROVED") {
    throw new AdminTaxRulesJurisdictionReviewError("Independent reviewer verification is unavailable.", 503, "REVIEW_VERIFIER_UNAVAILABLE");
  }
  const { decision, canonicalSha256, supersedesId, reason } = input;
  if (Object.keys(input).some((key) => !["jurisdiction", "decision", "canonicalSha256", "supersedesId", "reason"].includes(key)) ||
      (decision !== "PENDING" && decision !== "REJECTED" && decision !== "REVOKED") ||
      typeof canonicalSha256 !== "string" || !/^[a-f0-9]{64}$/.test(canonicalSha256) ||
      (supersedesId !== null && typeof supersedesId !== "string") ||
      typeof reason !== "string" || !reason.trim() || reason.trim().length > 2000) {
    throw new AdminTaxRulesJurisdictionReviewError("The review event has invalid or unsupported fields.", 400, "INVALID_REQUEST");
  }
  return {
    jurisdiction: assertJurisdiction(input.jurisdiction),
    decision,
    canonicalSha256,
    supersedesId: supersedesId === null ? null : assertAdminTaxRulesetId(supersedesId),
    reason: reason.trim(),
  } as const;
}

function resolveEvidence(jurisdiction: StateOrDistrictCode, taxYear: number, packetHash: string | null) {
  const researchRecords = registry.records.filter((record) => record.jurisdiction === jurisdiction);
  const evidenceRules = registry.stateIncomeTaxEvidence.filter((rule) => rule.jurisdiction === jurisdiction);
  const record = researchRecords[0];
  const artifact = evidenceRules[0]?.evidenceArtifact;
  if (registry.taxYear !== taxYear || researchRecords.length !== 1 || evidenceRules.length !== 1 ||
      record.effectiveTaxYear !== taxYear || !packetHash || !artifact ||
      record.evidencePacket?.id !== artifact.id ||
      record.evidencePacket.sha256 !== packetHash || artifact.sha256 !== packetHash) {
    throw new AdminTaxRulesJurisdictionReviewError("The packet does not match retained jurisdiction evidence lineage.", 409, "REVIEW_LINEAGE_MISMATCH");
  }
  return artifact;
}

function unwrapReviewResult(result: ReviewRpcResult): unknown {
  const { data, error } = result;
  if (!error) return data;
  if (error.code === "PGRST202") {
    throw new AdminTaxRulesJurisdictionReviewError("The jurisdiction review database contract is unavailable.", 503, "REVIEW_RPC_NOT_DEPLOYED");
  }
  if (error.message.includes("JURISDICTION_REVIEW_RULESET_NOT_FOUND")) {
    throw new AdminTaxRulesJurisdictionReviewError("Tax ruleset not found.", 404, "RULESET_NOT_FOUND");
  }
  if (
    error.message.includes("JURISDICTION_REVIEW_VERIFIER_UNAVAILABLE") ||
    error.message.includes("JURISDICTION_REVIEW_TECHNICAL_VERIFIER_UNAVAILABLE")
  ) {
    throw new AdminTaxRulesJurisdictionReviewError("Tax jurisdiction approval verification is unavailable.", 503, "REVIEW_VERIFIER_UNAVAILABLE");
  }
  if (error.message.includes("JURISDICTION_REVIEW_INVALID_BUNDLE")) {
    throw new AdminTaxRulesJurisdictionReviewError("The technical verification bundle is invalid or does not match exact lineage.", 409, "REVIEW_INVALID_BUNDLE");
  }
  if (error.message.includes("JURISDICTION_REVIEW_LINEAGE_MISMATCH")) {
    throw new AdminTaxRulesJurisdictionReviewError("The packet does not match retained jurisdiction evidence lineage.", 409, "REVIEW_LINEAGE_MISMATCH");
  }
  if (error.code === "23505" || error.message.includes("JURISDICTION_REVIEW_STALE_HEAD")) {
    throw new AdminTaxRulesJurisdictionReviewError("The review history changed. Reload before recording an event.", 409, "REVIEW_STALE_HEAD");
  }
  if (error.message.includes("JURISDICTION_REVIEW_INVALID_TRANSITION")) {
    throw new AdminTaxRulesJurisdictionReviewError("The event cannot follow the current decision in this ruleset status.", 409, "REVIEW_INVALID_TRANSITION");
  }
  throw new AdminTaxRulesJurisdictionReviewError("The jurisdiction review operation failed.", 500, "REVIEW_OPERATION_FAILED");
}

type ReviewDependencies = {
  authorize: () => Promise<string>;
  getRuleset: typeof getAdminTaxRuleset;
  append: (parameters: ReviewAppendParameters) => Promise<ReviewRpcResult>;
  list: (parameters: ReviewListParameters) => Promise<ReviewRpcResult>;
  recordTechnicalApproval?: (parameters: TechnicalApprovalParameters) => Promise<ReviewRpcResult>;
};

export function createAdminTaxRulesJurisdictionReviewService(dependencies: ReviewDependencies) {
  return {
    async append(rulesetId: string, readBody: () => Promise<unknown>) {
      const recorder = await dependencies.authorize();
      const id = assertAdminTaxRulesetId(rulesetId);
      const request = parseReview(await readBody());
      const ruleset = await dependencies.getRuleset(id);
      if (!ruleset) throw new AdminTaxRulesJurisdictionReviewError("Tax ruleset not found.", 404, "RULESET_NOT_FOUND");

      const canonical = validateCanonicalTaxRuleset(ruleset.canonicalPayload);
      if (!canonical.ok || canonical.value.schemaVersion !== 2 || ruleset.schemaVersion !== 2 ||
          canonical.value.taxYear !== ruleset.taxYear || canonical.value.id !== ruleset.canonicalRulesetId ||
          canonical.value.version !== ruleset.version || canonical.value.rulesetKey !== ruleset.rulesetKey ||
          ruleset.canonicalSha256 !== request.canonicalSha256 ||
          hashCanonicalTaxRuleset(canonical.value) !== ruleset.canonicalSha256) {
        throw new AdminTaxRulesJurisdictionReviewError("The immutable V2 ruleset does not match this request.", 409, "REVIEW_LINEAGE_MISMATCH");
      }

      const packet = canonical.value.stateIncomeTaxRulesets.find((entry) => entry.stateCode === request.jurisdiction);
      const artifact = request.decision === "REVOKED"
        ? null
        : resolveEvidence(request.jurisdiction, ruleset.taxYear, packet?.evidencePacketSha256 ?? null);
      return unwrapReviewResult(await dependencies.append({
        p_tax_ruleset_id: id,
        p_jurisdiction: request.jurisdiction,
        p_canonical_sha256: request.canonicalSha256,
        p_evidence_artifact_id: artifact?.id ?? null,
        p_evidence_artifact_path: artifact?.path ?? null,
        p_evidence_sha256: artifact?.sha256 ?? null,
        p_decision: request.decision,
        p_supersedes_id: request.supersedesId,
        p_recorded_by_clerk_user_id: recorder,
        p_reason: request.reason,
      }));
    },

    async list(rulesetId: string, params: URLSearchParams) {
      await dependencies.authorize();
      const id = assertAdminTaxRulesetId(rulesetId);
      const jurisdiction = assertJurisdiction(params.get("jurisdiction"));
      const rawBefore = params.get("before");
      const before = rawBefore === null ? null : Number(rawBefore);
      if (rawBefore !== null && (!/^[1-9][0-9]*$/.test(rawBefore) || Number(rawBefore) > 2_147_483_647)) {
        throw new AdminTaxRulesJurisdictionReviewError("The history cursor must be a positive integer.", 400, "INVALID_REQUEST");
      }
      return unwrapReviewResult(await dependencies.list({
        p_tax_ruleset_id: id,
        p_jurisdiction: jurisdiction,
        p_before: before,
      }));
    },

    async recordTechnicalApproval(
      rulesetId: string,
      input: Readonly<{
        jurisdiction: unknown;
        canonicalSha256: unknown;
        supersedesId: unknown;
        reason: unknown;
        verificationBundleReference: unknown;
        verificationBundleSha256: unknown;
        verificationBundlePayload: unknown;
      }>,
    ) {
      const recorder = await dependencies.authorize();
      const id = assertAdminTaxRulesetId(rulesetId);
      const jurisdiction = assertJurisdiction(input.jurisdiction);
      if (
        typeof input.canonicalSha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(input.canonicalSha256) ||
        typeof input.supersedesId !== "string" ||
        typeof input.reason !== "string" ||
        !input.reason.trim() ||
        input.reason.trim().length > 2000 ||
        typeof input.verificationBundleReference !== "string" ||
        !input.verificationBundleReference.trim() ||
        typeof input.verificationBundleSha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(input.verificationBundleSha256)
      ) {
        throw new AdminTaxRulesJurisdictionReviewError(
          "The technical approval request has invalid or missing fields.",
          400,
          "INVALID_REQUEST",
        );
      }
      const supersedesId = assertAdminTaxRulesetId(input.supersedesId);
      const ruleset = await dependencies.getRuleset(id);
      if (!ruleset) {
        throw new AdminTaxRulesJurisdictionReviewError("Tax ruleset not found.", 404, "RULESET_NOT_FOUND");
      }

      const canonical = validateCanonicalTaxRuleset(ruleset.canonicalPayload);
      if (
        !canonical.ok ||
        canonical.value.schemaVersion !== 2 ||
        ruleset.schemaVersion !== 2 ||
        canonical.value.taxYear !== ruleset.taxYear ||
        canonical.value.id !== ruleset.canonicalRulesetId ||
        canonical.value.version !== ruleset.version ||
        canonical.value.rulesetKey !== ruleset.rulesetKey ||
        ruleset.canonicalSha256 !== input.canonicalSha256 ||
        hashCanonicalTaxRuleset(canonical.value) !== ruleset.canonicalSha256
      ) {
        throw new AdminTaxRulesJurisdictionReviewError(
          "The immutable V2 ruleset does not match this request.",
          409,
          "REVIEW_LINEAGE_MISMATCH",
        );
      }

      const packet = canonical.value.stateIncomeTaxRulesets.find(
        (entry) => entry.stateCode === jurisdiction,
      );
      const artifact = resolveEvidence(
        jurisdiction,
        ruleset.taxYear,
        packet?.evidencePacketSha256 ?? null,
      );

      // Validate actual bundle contents (never trust a caller-supplied hash alone).
      const bundleValidation = validateTechnicalVerificationBundleForJurisdiction({
        rawBundle: input.verificationBundlePayload,
        expectedBundleSha256: input.verificationBundleSha256,
        expectedRuleset: {
          taxYear: ruleset.taxYear,
          canonicalRulesetId: ruleset.canonicalRulesetId,
          rulesetKey: ruleset.rulesetKey,
          version: ruleset.version,
          canonicalSha256: ruleset.canonicalSha256,
        },
        expectedJurisdiction: jurisdiction,
        expectedEvidence: {
          artifactId: artifact.id,
          artifactPath: artifact.path,
          sha256: artifact.sha256,
        },
      });
      if (!bundleValidation.ok) {
        throw new AdminTaxRulesJurisdictionReviewError(
          bundleValidation.message,
          409,
          "REVIEW_INVALID_BUNDLE",
        );
      }

      if (!dependencies.recordTechnicalApproval) {
        throw new AdminTaxRulesJurisdictionReviewError(
          "Technical verification approval contract is unavailable.",
          503,
          "REVIEW_VERIFIER_UNAVAILABLE",
        );
      }

      return unwrapReviewResult(
        await dependencies.recordTechnicalApproval({
          p_tax_ruleset_id: id,
          p_jurisdiction: jurisdiction,
          p_canonical_sha256: ruleset.canonicalSha256,
          p_evidence_artifact_id: artifact.id,
          p_evidence_artifact_path: artifact.path,
          p_evidence_sha256: artifact.sha256,
          p_supersedes_id: supersedesId,
          p_recorded_by_clerk_user_id: recorder,
          p_reason: input.reason.trim(),
          p_verified_at: bundleValidation.bundle.verifiedAt,
          p_verification_bundle_reference: input.verificationBundleReference.trim(),
          p_verification_bundle_sha256: bundleValidation.bundleSha256,
          p_verification_bundle_payload: bundleValidation.bundle,
        }),
      );
    },
  };
}

export const adminTaxRulesJurisdictionReviews = createAdminTaxRulesJurisdictionReviewService({
  authorize: async () => {
    const { requireAdmin } = await import("@/lib/auth/requireAdmin");
    return (await requireAdmin()).profile.clerk_user_id;
  },
  getRuleset: getAdminTaxRuleset,
  append: async (parameters) => getSupabaseAdminClient().rpc("append_finance_jurisdiction_review", parameters).single(),
  list: async (parameters) => getSupabaseAdminClient().rpc("list_finance_jurisdiction_reviews", parameters),
  recordTechnicalApproval: async (parameters) =>
    getSupabaseAdminClient().rpc("record_technical_finance_jurisdiction_approval", parameters).single(),
});
