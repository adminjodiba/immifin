import "server-only";

import registry from "@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/registry.json";
import { US_STATE_AND_DC_CODES, type StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { assertAdminTaxRulesetId, getAdminTaxRuleset } from "./adminTaxRules";
import { hashCanonicalTaxRuleset } from "./canonical";
import { getCommittedTechnicalVerificationBundle } from "./committedTechnicalVerificationBundles";
import {
  hashTechnicalVerificationBundle,
  parseTechnicalVerificationBundle,
  serializeCanonicalTechnicalVerificationBundle,
  validateTechnicalVerificationBundleForJurisdiction,
  type JurisdictionBundlePreflightEntry,
  type TechnicalVerificationBundlePreflightSummary,
} from "./technicalVerificationBundle";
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
type TechnicalApprovalBatchItemParameter = {
  jurisdiction: StateOrDistrictCode;
  supersedesId: string;
  evidenceArtifactId: string;
  evidenceArtifactPath: string;
  evidenceSha256: string;
};
type TechnicalApprovalBatchParameters = {
  p_tax_ruleset_id: string;
  p_canonical_sha256: string;
  p_recorded_by_clerk_user_id: string;
  p_reason: string;
  p_verified_at: string;
  p_verification_bundle_reference: string;
  p_verification_bundle_sha256: string;
  p_verification_bundle_payload: unknown;
  p_items: readonly TechnicalApprovalBatchItemParameter[];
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
  if (
    error.message.includes("JURISDICTION_REVIEW_DUPLICATE_JURISDICTION") ||
    error.message.includes("JURISDICTION_REVIEW_INVALID_REQUEST")
  ) {
    throw new AdminTaxRulesJurisdictionReviewError("The technical approval batch contains duplicate or invalid jurisdiction selections.", 400, "INVALID_REQUEST");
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
  recordTechnicalApprovalsBatch?: (parameters: TechnicalApprovalBatchParameters) => Promise<ReviewRpcResult>;
  resolveCommittedBundle?: (reference: string) => unknown | null;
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

      // Enforce server-trusted committed bundle artifact lineage (ADR-FIN-01-TAX-018A §2).
      // Caller-constructed self-consistent JSON with a matching SHA-256 is NEVER sufficient.
      const bundleReference = input.verificationBundleReference.trim();
      const resolveCommitted =
        dependencies.resolveCommittedBundle ?? getCommittedTechnicalVerificationBundle;
      const committedArtifact = resolveCommitted(bundleReference);
      if (!committedArtifact) {
        throw new AdminTaxRulesJurisdictionReviewError(
          "Technical verification bundle reference is not a committed server-trusted artifact. Caller-constructed JSON and self-calculated hashes are rejected.",
          409,
          "REVIEW_INVALID_BUNDLE",
        );
      }

      const parsedCommitted = parseTechnicalVerificationBundle(committedArtifact);
      if (!parsedCommitted) {
        throw new AdminTaxRulesJurisdictionReviewError(
          "Committed technical verification bundle artifact failed schema validation.",
          409,
          "REVIEW_INVALID_BUNDLE",
        );
      }
      if (input.verificationBundlePayload !== undefined) {
        const parsedCaller = parseTechnicalVerificationBundle(input.verificationBundlePayload);
        if (
          !parsedCaller ||
          serializeCanonicalTechnicalVerificationBundle(parsedCaller) !==
            serializeCanonicalTechnicalVerificationBundle(parsedCommitted)
        ) {
          throw new AdminTaxRulesJurisdictionReviewError(
            "Submitted bundle payload does not match the committed server-trusted Technical Verification Bundle artifact.",
            409,
            "REVIEW_INVALID_BUNDLE",
          );
        }
      }

      // Validate actual committed bundle contents (never trust a caller-supplied hash or JSON alone).
      const bundleValidation = validateTechnicalVerificationBundleForJurisdiction({
        rawBundle: parsedCommitted,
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

    async preflightTechnicalVerificationBundle(
      rulesetId: string,
      readBody: () => Promise<unknown>,
    ): Promise<TechnicalVerificationBundlePreflightSummary> {
      await dependencies.authorize();
      const id = assertAdminTaxRulesetId(rulesetId);
      const rawBody = await readBody();
      if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
        throw new AdminTaxRulesJurisdictionReviewError(
          "A technical verification bundle payload and expected SHA-256 are required.",
          400,
          "INVALID_REQUEST",
        );
      }
      const input = rawBody as Record<string, unknown>;
      const allowedKeys = [
        "verificationBundleReference",
        "verificationBundleSha256",
        "verificationBundlePayload",
      ];
      if (
        Object.keys(input).some((key) => !allowedKeys.includes(key)) ||
        typeof input.verificationBundleReference !== "string" ||
        !input.verificationBundleReference.trim() ||
        typeof input.verificationBundleSha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(input.verificationBundleSha256)
      ) {
        throw new AdminTaxRulesJurisdictionReviewError(
          "Bundle reference, valid 64-character SHA-256, and bundle JSON payload are required.",
          400,
          "INVALID_REQUEST",
        );
      }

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
        hashCanonicalTaxRuleset(canonical.value) !== ruleset.canonicalSha256
      ) {
        throw new AdminTaxRulesJurisdictionReviewError(
          "The immutable V2 ruleset does not match its canonical digest.",
          409,
          "REVIEW_LINEAGE_MISMATCH",
        );
      }

      const bundleReference = input.verificationBundleReference.trim();
      const expectedBundleSha256 = input.verificationBundleSha256;
      const resolveCommitted =
        dependencies.resolveCommittedBundle ?? getCommittedTechnicalVerificationBundle;
      const committedArtifact = resolveCommitted(bundleReference);
      const parsedCommitted = committedArtifact
        ? parseTechnicalVerificationBundle(committedArtifact)
        : null;
      const parsedCaller = parseTechnicalVerificationBundle(input.verificationBundlePayload);
      const callerMatchesCommitted =
        parsedCommitted !== null &&
        parsedCaller !== null &&
        serializeCanonicalTechnicalVerificationBundle(parsedCaller) ===
          serializeCanonicalTechnicalVerificationBundle(parsedCommitted);

      const effectiveRawBundle =
        committedArtifact && callerMatchesCommitted ? parsedCommitted : null;
      const parsed = effectiveRawBundle;
      const computedBundleSha256 = parsedCommitted
        ? hashTechnicalVerificationBundle(parsedCommitted)
        : null;
      const bundleHashMatches =
        computedBundleSha256 !== null && computedBundleSha256 === expectedBundleSha256;
      const rulesetBindingMatches =
        parsed !== null &&
        parsed.taxYear === ruleset.taxYear &&
        parsed.ruleset.canonicalRulesetId === ruleset.canonicalRulesetId &&
        parsed.ruleset.rulesetKey === ruleset.rulesetKey &&
        parsed.ruleset.version === ruleset.version &&
        parsed.ruleset.canonicalSha256 === ruleset.canonicalSha256;

      let topErrorCode: TechnicalVerificationBundlePreflightSummary["errorCode"] = null;
      let topErrorMessage: string | null = null;
      if (!committedArtifact || !parsedCommitted) {
        topErrorCode = "UNTRUSTED_BUNDLE_ARTIFACT";
        topErrorMessage =
          "Technical verification bundle reference is not a committed server-trusted artifact. Caller-constructed JSON and self-calculated hashes are rejected.";
      } else if (!callerMatchesCommitted) {
        topErrorCode = "UNTRUSTED_BUNDLE_ARTIFACT";
        topErrorMessage =
          "Submitted bundle payload does not match the committed server-trusted Technical Verification Bundle artifact.";
      } else if (!bundleHashMatches) {
        topErrorCode = "BUNDLE_HASH_MISMATCH";
        topErrorMessage =
          "Computed bundle content SHA-256 does not match the submitted expected SHA-256 digest.";
      } else if (Date.parse(parsed!.verifiedAt) > Date.now() + 60_000) {
        topErrorCode = "STALE_OR_FUTURE_TIMESTAMP";
        topErrorMessage = "Verification bundle timestamp cannot be in the future.";
      } else if (!rulesetBindingMatches) {
        topErrorCode = "RULESET_BINDING_MISMATCH";
        topErrorMessage =
          "Verification bundle does not match this immutable V2 ruleset identity and canonical SHA-256.";
      }

      const byJurisdiction: Record<string, JurisdictionBundlePreflightEntry> = {};
      for (const packet of canonical.value.stateIncomeTaxRulesets) {
        const jurisdiction = US_STATE_AND_DC_CODES.find((code) => code === packet.stateCode);
        if (!jurisdiction) continue;

        let artifact: { id: string; path: string; sha256: string } | null = null;
        try {
          artifact = resolveEvidence(jurisdiction, ruleset.taxYear, packet.evidencePacketSha256 ?? null);
        } catch {
          artifact = null;
        }

        if (!artifact) {
          byJurisdiction[jurisdiction] = {
            jurisdiction,
            valid: false,
            errorCode: "EVIDENCE_LINEAGE_MISSING",
            errorMessage: "Packet evidence hash does not match retained official jurisdiction evidence lineage.",
            bundleReference,
            bundleSha256: computedBundleSha256,
            verifiedAt: parsed?.verifiedAt ?? null,
            gitCommitSha: parsed?.implementationRevision.gitCommitSha ?? null,
            benchmarkPassed: false,
            benchmarkCaseCount: null,
            regressionPassed: parsed?.regressionSuite.passed ?? false,
            regressionTotalCount: parsed?.regressionSuite.totalCount ?? null,
            regressionFailedCount: parsed?.regressionSuite.failedCount ?? null,
            secondPassVerified: false,
            secondPassMethodology: parsed?.secondPassVerification.methodology ?? null,
            unsupportedComponents: [],
            limitations: [],
          };
          continue;
        }

        const validation = effectiveRawBundle
          ? validateTechnicalVerificationBundleForJurisdiction({
              rawBundle: effectiveRawBundle,
              expectedBundleSha256,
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
            })
          : ({
              ok: false as const,
              code: topErrorCode ?? ("UNTRUSTED_BUNDLE_ARTIFACT" as const),
              message:
                topErrorMessage ??
                "Technical verification bundle is not a committed server-trusted artifact.",
            });

        if (validation.ok) {
          byJurisdiction[jurisdiction] = {
            jurisdiction,
            valid: true,
            errorCode: null,
            errorMessage: null,
            bundleReference,
            bundleSha256: validation.bundleSha256,
            verifiedAt: validation.bundle.verifiedAt,
            gitCommitSha: validation.bundle.implementationRevision.gitCommitSha,
            benchmarkPassed: validation.jurisdictionEntry.benchmarkPassed,
            benchmarkCaseCount: validation.jurisdictionEntry.benchmarkCaseCount,
            regressionPassed: validation.bundle.regressionSuite.passed,
            regressionTotalCount: validation.bundle.regressionSuite.totalCount,
            regressionFailedCount: validation.bundle.regressionSuite.failedCount,
            secondPassVerified: validation.jurisdictionEntry.secondPassVerified,
            secondPassMethodology: validation.bundle.secondPassVerification.methodology,
            unsupportedComponents: validation.jurisdictionEntry.unsupportedComponents,
            limitations: validation.jurisdictionEntry.limitations,
          };
        } else {
          const parsedEntry = parsed?.jurisdictions.find((item) => item.jurisdiction === jurisdiction);
          byJurisdiction[jurisdiction] = {
            jurisdiction,
            valid: false,
            errorCode: validation.code,
            errorMessage: validation.message,
            bundleReference,
            bundleSha256: computedBundleSha256,
            verifiedAt: parsed?.verifiedAt ?? null,
            gitCommitSha: parsed?.implementationRevision.gitCommitSha ?? null,
            benchmarkPassed: parsedEntry?.benchmarkPassed ?? false,
            benchmarkCaseCount: parsedEntry?.benchmarkCaseCount ?? null,
            regressionPassed: parsed?.regressionSuite.passed ?? false,
            regressionTotalCount: parsed?.regressionSuite.totalCount ?? null,
            regressionFailedCount: parsed?.regressionSuite.failedCount ?? null,
            secondPassVerified: parsedEntry?.secondPassVerified ?? false,
            secondPassMethodology: parsed?.secondPassVerification.methodology ?? null,
            unsupportedComponents: parsedEntry?.unsupportedComponents ?? [],
            limitations: parsedEntry?.limitations ?? [],
          };
        }
      }

      return {
        bundleReference,
        expectedBundleSha256,
        computedBundleSha256,
        bundleFormatValid: parsed !== null,
        bundleHashMatches,
        rulesetBindingMatches,
        verifiedAt: parsed?.verifiedAt ?? null,
        gitCommitSha: parsed?.implementationRevision.gitCommitSha ?? null,
        regressionSuite: parsed
          ? {
              command: parsed.regressionSuite.command,
              passed: parsed.regressionSuite.passed,
              totalCount: parsed.regressionSuite.totalCount,
              failedCount: parsed.regressionSuite.failedCount,
            }
          : null,
        secondPassVerification: parsed
          ? {
              completed: parsed.secondPassVerification.completed,
              actorType: parsed.secondPassVerification.actorType,
              methodology: parsed.secondPassVerification.methodology,
            }
          : null,
        errorCode: topErrorCode,
        errorMessage: topErrorMessage,
        byJurisdiction,
      };
    },

    async recordTechnicalApprovalFromRequest(
      rulesetId: string,
      readBody: () => Promise<unknown>,
    ): Promise<Readonly<{ events: readonly unknown[]; approvedCount: number }>> {
      const rawBody = await readBody();
      if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
        throw new AdminTaxRulesJurisdictionReviewError(
          "A technical approval request body is required.",
          400,
          "INVALID_REQUEST",
        );
      }
      const input = rawBody as Record<string, unknown>;

      // Support either single jurisdiction or explicit bulk subset of { jurisdiction, supersedesId } items.
      const isBulk = Array.isArray(input.items);
      if (isBulk) {
        const allowedBulkKeys = [
          "items",
          "canonicalSha256",
          "reason",
          "verificationBundleReference",
          "verificationBundleSha256",
          "verificationBundlePayload",
        ];
        const rawItems = input.items as unknown[];
        if (
          Object.keys(input).some((key) => !allowedBulkKeys.includes(key)) ||
          rawItems.length === 0 ||
          rawItems.length > 51
        ) {
          throw new AdminTaxRulesJurisdictionReviewError(
            "Bulk technical approval requires 1 to 51 jurisdiction items with valid bundle fields.",
            400,
            "INVALID_REQUEST",
          );
        }

        const seen = new Set<string>();
        const parsedItems: Array<{ jurisdiction: StateOrDistrictCode; supersedesId: string }> = [];
        for (const item of rawItems) {
          if (!item || typeof item !== "object" || Array.isArray(item)) {
            throw new AdminTaxRulesJurisdictionReviewError(
              "Each bulk approval item must specify jurisdiction and supersedesId.",
              400,
              "INVALID_REQUEST",
            );
          }
          const rec = item as Record<string, unknown>;
          if (
            Object.keys(rec).some((key) => !["jurisdiction", "supersedesId"].includes(key)) ||
            typeof rec.supersedesId !== "string"
          ) {
            throw new AdminTaxRulesJurisdictionReviewError(
              "Each bulk approval item must specify valid jurisdiction and supersedesId.",
              400,
              "INVALID_REQUEST",
            );
          }
          const jurisdiction = assertJurisdiction(rec.jurisdiction);
          if (seen.has(jurisdiction)) {
            throw new AdminTaxRulesJurisdictionReviewError(
              `Duplicate jurisdiction ${jurisdiction} in bulk technical approval request.`,
              400,
              "INVALID_REQUEST",
            );
          }
          seen.add(jurisdiction);
          parsedItems.push({
            jurisdiction,
            supersedesId: assertAdminTaxRulesetId(rec.supersedesId),
          });
        }

        // Validate every jurisdiction against committed server-trusted bundle & evidence lineage
        // before invoking the single-transaction atomic batch RPC.
        const recorder = await dependencies.authorize();
        const id = assertAdminTaxRulesetId(rulesetId);
        if (
          typeof input.canonicalSha256 !== "string" ||
          !/^[a-f0-9]{64}$/.test(input.canonicalSha256) ||
          typeof input.reason !== "string" ||
          !input.reason.trim() ||
          input.reason.trim().length > 2000 ||
          typeof input.verificationBundleReference !== "string" ||
          !input.verificationBundleReference.trim() ||
          typeof input.verificationBundleSha256 !== "string" ||
          !/^[a-f0-9]{64}$/.test(input.verificationBundleSha256)
        ) {
          throw new AdminTaxRulesJurisdictionReviewError(
            "The bulk technical approval request has invalid or missing fields.",
            400,
            "INVALID_REQUEST",
          );
        }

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

        const bundleReference = input.verificationBundleReference.trim();
        const resolveCommitted =
          dependencies.resolveCommittedBundle ?? getCommittedTechnicalVerificationBundle;
        const committedArtifact = resolveCommitted(bundleReference);
        if (!committedArtifact) {
          throw new AdminTaxRulesJurisdictionReviewError(
            "Technical verification bundle reference is not a committed server-trusted artifact. Caller-constructed JSON and self-calculated hashes are rejected.",
            409,
            "REVIEW_INVALID_BUNDLE",
          );
        }

        const parsedCommitted = parseTechnicalVerificationBundle(committedArtifact);
        if (!parsedCommitted) {
          throw new AdminTaxRulesJurisdictionReviewError(
            "Committed technical verification bundle artifact failed schema validation.",
            409,
            "REVIEW_INVALID_BUNDLE",
          );
        }
        if (input.verificationBundlePayload !== undefined) {
          const parsedCaller = parseTechnicalVerificationBundle(input.verificationBundlePayload);
          if (
            !parsedCaller ||
            serializeCanonicalTechnicalVerificationBundle(parsedCaller) !==
              serializeCanonicalTechnicalVerificationBundle(parsedCommitted)
          ) {
            throw new AdminTaxRulesJurisdictionReviewError(
              "Submitted bundle payload does not match the committed server-trusted Technical Verification Bundle artifact.",
              409,
              "REVIEW_INVALID_BUNDLE",
            );
          }
        }

        const batchItems: TechnicalApprovalBatchItemParameter[] = [];
        let validatedBundleSha256: string | null = null;
        for (const item of parsedItems) {
          const packet = canonical.value.stateIncomeTaxRulesets.find(
            (entry) => entry.stateCode === item.jurisdiction,
          );
          const artifact = resolveEvidence(
            item.jurisdiction,
            ruleset.taxYear,
            packet?.evidencePacketSha256 ?? null,
          );
          const bundleValidation = validateTechnicalVerificationBundleForJurisdiction({
            rawBundle: parsedCommitted,
            expectedBundleSha256: input.verificationBundleSha256,
            expectedRuleset: {
              taxYear: ruleset.taxYear,
              canonicalRulesetId: ruleset.canonicalRulesetId,
              rulesetKey: ruleset.rulesetKey,
              version: ruleset.version,
              canonicalSha256: ruleset.canonicalSha256,
            },
            expectedJurisdiction: item.jurisdiction,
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
          validatedBundleSha256 = bundleValidation.bundleSha256;
          batchItems.push({
            jurisdiction: item.jurisdiction,
            supersedesId: item.supersedesId,
            evidenceArtifactId: artifact.id,
            evidenceArtifactPath: artifact.path,
            evidenceSha256: artifact.sha256,
          });
        }

        if (!dependencies.recordTechnicalApprovalsBatch) {
          throw new AdminTaxRulesJurisdictionReviewError(
            "Atomic batch technical verification approval contract is unavailable.",
            503,
            "REVIEW_VERIFIER_UNAVAILABLE",
          );
        }

        const rawEvents = unwrapReviewResult(
          await dependencies.recordTechnicalApprovalsBatch({
            p_tax_ruleset_id: id,
            p_canonical_sha256: ruleset.canonicalSha256,
            p_recorded_by_clerk_user_id: recorder,
            p_reason: input.reason.trim(),
            p_verified_at: parsedCommitted.verifiedAt,
            p_verification_bundle_reference: bundleReference,
            p_verification_bundle_sha256: validatedBundleSha256!,
            p_verification_bundle_payload: parsedCommitted,
            p_items: batchItems,
          }),
        );
        const events = Array.isArray(rawEvents) ? rawEvents : rawEvents ? [rawEvents] : [];
        return { events, approvedCount: events.length };
      }

      const allowedSingleKeys = [
        "jurisdiction",
        "canonicalSha256",
        "supersedesId",
        "reason",
        "verificationBundleReference",
        "verificationBundleSha256",
        "verificationBundlePayload",
      ];
      if (Object.keys(input).some((key) => !allowedSingleKeys.includes(key))) {
        throw new AdminTaxRulesJurisdictionReviewError(
          "The technical approval request contains unsupported fields.",
          400,
          "INVALID_REQUEST",
        );
      }

      const event = await this.recordTechnicalApproval(rulesetId, {
        jurisdiction: input.jurisdiction,
        canonicalSha256: input.canonicalSha256,
        supersedesId: input.supersedesId,
        reason: input.reason,
        verificationBundleReference: input.verificationBundleReference,
        verificationBundleSha256: input.verificationBundleSha256,
        verificationBundlePayload: input.verificationBundlePayload,
      });
      return { events: [event], approvedCount: 1 };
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
  recordTechnicalApprovalsBatch: async (parameters) =>
    getSupabaseAdminClient().rpc("record_technical_finance_jurisdiction_approvals_batch", parameters),
  resolveCommittedBundle: getCommittedTechnicalVerificationBundle,
});
