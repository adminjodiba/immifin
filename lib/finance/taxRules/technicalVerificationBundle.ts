import { createHash } from "node:crypto";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import {
  parseTechnicalVerificationBundle,
  serializeCanonicalTechnicalVerificationBundle,
  type TechnicalVerificationBundle,
  type TechnicalVerificationBundleValidationResult,
} from "./technicalVerificationBundleTypes";

/**
 * FIN-01-TAX-018B.3B — Deterministic Technical Verification Bundle Contract.
 *
 * Avoids circular hashing dependencies:
 * - `ruleset.canonicalSha256` hashes only the immutable CanonicalTaxRulesetV2 payload.
 * - `implementationRevision.gitCommitSha` binds the already-committed calculation engine revision.
 * - `bundleSha256` is computed over the canonical sorted JSON of the bundle payload itself
 *   (never embedded inside the payload).
 */

export {
  LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL,
  LOCKED_TECHNICAL_CUSTOMER_DISCLOSURE,
  parseTechnicalVerificationBundle,
  PROFESSIONAL_ADMIN_PROVENANCE_LABEL,
  PROFESSIONAL_APPROVAL_MODE,
  serializeCanonicalTechnicalVerificationBundle,
  TECHNICAL_APPROVAL_MODE,
  TECHNICAL_VERIFICATION_BUNDLE_SCHEMA_VERSION,
  type JurisdictionBundlePreflightEntry,
  type TaxApprovalMode,
  type TechnicalVerificationBundle,
  type TechnicalVerificationBundlePreflightSummary,
  type TechnicalVerificationBundleValidationErrorCode,
  type TechnicalVerificationBundleValidationResult,
  type TechnicalVerificationJurisdictionEntry,
} from "./technicalVerificationBundleTypes";

export function hashTechnicalVerificationBundle(bundle: TechnicalVerificationBundle): string {
  return createHash("sha256")
    .update(serializeCanonicalTechnicalVerificationBundle(bundle), "utf8")
    .digest("hex");
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

/**
 * Validates actual Technical Verification Bundle contents against its expected
 * SHA-256 and exact ruleset, jurisdiction, and evidence lineage bindings.
 * Rejects missing, malformed, fabricated, stale, incomplete, or mismatched bundles.
 */
export function validateTechnicalVerificationBundleForJurisdiction(input: Readonly<{
  rawBundle: unknown;
  expectedBundleSha256: string;
  expectedRuleset: Readonly<{
    taxYear: number;
    canonicalRulesetId: string;
    rulesetKey: string;
    version: string;
    canonicalSha256: string;
  }>;
  expectedJurisdiction: StateOrDistrictCode;
  expectedEvidence: Readonly<{
    artifactId: string;
    artifactPath: string;
    sha256: string;
  }>;
  nowMs?: number;
}>): TechnicalVerificationBundleValidationResult {
  if (!isSha256(input.expectedBundleSha256)) {
    return {
      ok: false,
      code: "BUNDLE_HASH_MISMATCH",
      message: "Expected verification bundle SHA-256 must be a valid 64-character lowercase hex digest.",
    };
  }

  const parsed = parseTechnicalVerificationBundle(input.rawBundle);
  if (!parsed) {
    return {
      ok: false,
      code: "MALFORMED_BUNDLE",
      message: "Technical verification bundle is malformed, incomplete, or fails required verification checks.",
    };
  }

  const computedSha256 = hashTechnicalVerificationBundle(parsed);
  if (computedSha256 !== input.expectedBundleSha256) {
    return {
      ok: false,
      code: "BUNDLE_HASH_MISMATCH",
      message: "Verification bundle content SHA-256 does not match the expected digest.",
    };
  }

  const nowMs = input.nowMs ?? Date.now();
  const verifiedAtMs = Date.parse(parsed.verifiedAt);
  if (verifiedAtMs > nowMs + 60_000) {
    return {
      ok: false,
      code: "STALE_OR_FUTURE_TIMESTAMP",
      message: "Verification bundle timestamp cannot be in the future.",
    };
  }

  if (
    parsed.taxYear !== input.expectedRuleset.taxYear ||
    parsed.ruleset.canonicalRulesetId !== input.expectedRuleset.canonicalRulesetId ||
    parsed.ruleset.rulesetKey !== input.expectedRuleset.rulesetKey ||
    parsed.ruleset.version !== input.expectedRuleset.version ||
    parsed.ruleset.canonicalSha256 !== input.expectedRuleset.canonicalSha256
  ) {
    return {
      ok: false,
      code: "RULESET_BINDING_MISMATCH",
      message: "Verification bundle does not match the exact immutable V2 ruleset identity and canonical hash.",
    };
  }

  const entry = parsed.jurisdictions.find((item) => item.jurisdiction === input.expectedJurisdiction);
  if (!entry) {
    return {
      ok: false,
      code: "JURISDICTION_NOT_COVERED",
      message: `Verification bundle does not cover jurisdiction ${input.expectedJurisdiction}.`,
    };
  }

  if (
    entry.evidenceArtifactId !== input.expectedEvidence.artifactId ||
    entry.evidenceArtifactPath !== input.expectedEvidence.artifactPath ||
    entry.evidenceSha256 !== input.expectedEvidence.sha256
  ) {
    return {
      ok: false,
      code: "EVIDENCE_LINEAGE_MISMATCH",
      message: `Verification bundle evidence lineage for ${input.expectedJurisdiction} does not match retained official evidence.`,
    };
  }

  return {
    ok: true,
    bundle: parsed,
    bundleSha256: computedSha256,
    jurisdictionEntry: entry,
  };
}

export function buildDeterministicTechnicalVerificationBundle(
  bundle: TechnicalVerificationBundle,
): Readonly<{
  bundle: TechnicalVerificationBundle;
  canonicalJson: string;
  sha256: string;
}> {
  const sortedJurisdictions = [...bundle.jurisdictions].sort((a, b) =>
    a.jurisdiction.localeCompare(b.jurisdiction),
  );
  const normalized: TechnicalVerificationBundle = {
    ...bundle,
    jurisdictions: sortedJurisdictions,
  };
  const canonicalJson = serializeCanonicalTechnicalVerificationBundle(normalized);
  const sha256 = createHash("sha256").update(canonicalJson, "utf8").digest("hex");
  return { bundle: normalized, canonicalJson, sha256 };
}
