import { US_STATE_AND_DC_CODES, type StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";

/**
 * Browser-safe constants, types, and structural parser for the
 * FIN-01-TAX-018B.3B / 018B.3C Technical Verification Bundle contract.
 *
 * Intentionally excludes Node cryptographic built-ins and server-only directives
 * so Admin V2 client components and the isolated DEV preview harness can share
 * exact types and locked terminology cleanly in browser bundles.
 */

export const TECHNICAL_VERIFICATION_BUNDLE_SCHEMA_VERSION =
  "immifin.finance.technical-verification-bundle.v1" as const;

export const TECHNICAL_APPROVAL_MODE = "TECHNICAL_FOUNDER_VERIFIED" as const;
export const PROFESSIONAL_APPROVAL_MODE = "INDEPENDENT_PROFESSIONAL_ATTESTED" as const;

export type TaxApprovalMode =
  | typeof TECHNICAL_APPROVAL_MODE
  | typeof PROFESSIONAL_APPROVAL_MODE;

export const LOCKED_TECHNICAL_CUSTOMER_DISCLOSURE =
  "Tax estimates are based on our research of official government sources and reflect our understanding of applicable tax rules to the best of our knowledge." as const;

export const LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL =
  "Technical Verification — Founder Authorized" as const;

export const PROFESSIONAL_ADMIN_PROVENANCE_LABEL =
  "Independent Professional Attested" as const;

export interface TechnicalVerificationJurisdictionEntry {
  readonly jurisdiction: StateOrDistrictCode;
  readonly evidenceArtifactId: string;
  readonly evidenceArtifactPath: string;
  readonly evidenceSha256: string;
  readonly benchmarkPassed: true;
  readonly benchmarkCaseCount: number;
  readonly secondPassVerified: true;
  readonly unsupportedComponents: readonly string[];
  readonly limitations: readonly string[];
}

export interface TechnicalVerificationBundle {
  readonly schemaVersion: typeof TECHNICAL_VERIFICATION_BUNDLE_SCHEMA_VERSION;
  readonly approvalMode: typeof TECHNICAL_APPROVAL_MODE;
  readonly taxYear: number;
  readonly verifiedAt: string;
  readonly ruleset: Readonly<{
    canonicalRulesetId: string;
    rulesetKey: string;
    version: string;
    canonicalSha256: string;
  }>;
  readonly implementationRevision: Readonly<{
    gitCommitSha: string;
    engineModules: readonly string[];
  }>;
  readonly regressionSuite: Readonly<{
    command: string;
    passed: true;
    totalCount: number;
    failedCount: 0;
  }>;
  readonly secondPassVerification: Readonly<{
    completed: true;
    actorType: "INTERNAL_TECHNICAL_CROSS_CHECK";
    methodology: string;
  }>;
  readonly jurisdictions: readonly TechnicalVerificationJurisdictionEntry[];
}

export type TechnicalVerificationBundleValidationErrorCode =
  | "UNTRUSTED_BUNDLE_ARTIFACT"
  | "MALFORMED_BUNDLE"
  | "BUNDLE_HASH_MISMATCH"
  | "RULESET_BINDING_MISMATCH"
  | "JURISDICTION_NOT_COVERED"
  | "EVIDENCE_LINEAGE_MISMATCH"
  | "VERIFICATION_INCOMPLETE"
  | "STALE_OR_FUTURE_TIMESTAMP";

export type TechnicalVerificationBundleValidationResult =
  | Readonly<{
      ok: true;
      bundle: TechnicalVerificationBundle;
      bundleSha256: string;
      jurisdictionEntry: TechnicalVerificationJurisdictionEntry;
    }>
  | Readonly<{
      ok: false;
      code: TechnicalVerificationBundleValidationErrorCode;
      message: string;
    }>;

export type JurisdictionBundlePreflightEntry = Readonly<{
  jurisdiction: StateOrDistrictCode;
  valid: boolean;
  errorCode: TechnicalVerificationBundleValidationErrorCode | "EVIDENCE_LINEAGE_MISSING" | null;
  errorMessage: string | null;
  bundleReference: string | null;
  bundleSha256: string | null;
  verifiedAt: string | null;
  gitCommitSha: string | null;
  benchmarkPassed: boolean;
  benchmarkCaseCount: number | null;
  regressionPassed: boolean;
  regressionTotalCount: number | null;
  regressionFailedCount: number | null;
  secondPassVerified: boolean;
  secondPassMethodology: string | null;
  unsupportedComponents: readonly string[];
  limitations: readonly string[];
}>;

export type TechnicalVerificationBundlePreflightSummary = Readonly<{
  bundleReference: string;
  expectedBundleSha256: string;
  computedBundleSha256: string | null;
  bundleFormatValid: boolean;
  bundleHashMatches: boolean;
  rulesetBindingMatches: boolean;
  verifiedAt: string | null;
  gitCommitSha: string | null;
  regressionSuite: Readonly<{
    command: string;
    passed: boolean;
    totalCount: number;
    failedCount: number;
  }> | null;
  secondPassVerification: Readonly<{
    completed: boolean;
    actorType: string;
    methodology: string;
  }> | null;
  errorCode: TechnicalVerificationBundleValidationErrorCode | null;
  errorMessage: string | null;
  byJurisdiction: Readonly<Record<string, JurisdictionBundlePreflightEntry>>;
}>;

function sortCanonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortCanonicalValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, sortCanonicalValue(item)]),
    );
  }
  return value;
}

export function serializeCanonicalTechnicalVerificationBundle(
  bundle: TechnicalVerificationBundle,
): string {
  return JSON.stringify(sortCanonicalValue(bundle));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonblank(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => isNonblank(item));
}

function parseJurisdictionEntry(raw: unknown): TechnicalVerificationJurisdictionEntry | null {
  if (!isRecord(raw)) return null;
  const jurisdiction = US_STATE_AND_DC_CODES.find((code) => code === raw.jurisdiction);
  if (!jurisdiction) return null;
  if (
    !isNonblank(raw.evidenceArtifactId) ||
    !isNonblank(raw.evidenceArtifactPath) ||
    !isSha256(raw.evidenceSha256) ||
    raw.benchmarkPassed !== true ||
    typeof raw.benchmarkCaseCount !== "number" ||
    !Number.isSafeInteger(raw.benchmarkCaseCount) ||
    raw.benchmarkCaseCount <= 0 ||
    raw.secondPassVerified !== true ||
    !Array.isArray(raw.unsupportedComponents) ||
    !raw.unsupportedComponents.every((item) => isNonblank(item)) ||
    !Array.isArray(raw.limitations) ||
    !raw.limitations.every((item) => isNonblank(item))
  ) {
    return null;
  }

  return {
    jurisdiction,
    evidenceArtifactId: raw.evidenceArtifactId.trim(),
    evidenceArtifactPath: raw.evidenceArtifactPath.trim(),
    evidenceSha256: raw.evidenceSha256,
    benchmarkPassed: true,
    benchmarkCaseCount: raw.benchmarkCaseCount,
    secondPassVerified: true,
    unsupportedComponents: raw.unsupportedComponents.map((item) => item.trim()),
    limitations: raw.limitations.map((item) => item.trim()),
  };
}

export function parseTechnicalVerificationBundle(raw: unknown): TechnicalVerificationBundle | null {
  if (!isRecord(raw)) return null;
  if (
    raw.schemaVersion !== TECHNICAL_VERIFICATION_BUNDLE_SCHEMA_VERSION ||
    raw.approvalMode !== TECHNICAL_APPROVAL_MODE ||
    typeof raw.taxYear !== "number" ||
    !Number.isSafeInteger(raw.taxYear) ||
    raw.taxYear < 1 ||
    !isNonblank(raw.verifiedAt) ||
    Number.isNaN(Date.parse(raw.verifiedAt))
  ) {
    return null;
  }

  if (
    !isRecord(raw.ruleset) ||
    !isNonblank(raw.ruleset.canonicalRulesetId) ||
    !isNonblank(raw.ruleset.rulesetKey) ||
    !isNonblank(raw.ruleset.version) ||
    !isSha256(raw.ruleset.canonicalSha256)
  ) {
    return null;
  }

  if (
    !isRecord(raw.implementationRevision) ||
    typeof raw.implementationRevision.gitCommitSha !== "string" ||
    !/^[a-f0-9]{7,40}$/.test(raw.implementationRevision.gitCommitSha) ||
    !isStringArray(raw.implementationRevision.engineModules) ||
    raw.implementationRevision.engineModules.length === 0
  ) {
    return null;
  }

  if (
    !isRecord(raw.regressionSuite) ||
    !isNonblank(raw.regressionSuite.command) ||
    raw.regressionSuite.passed !== true ||
    typeof raw.regressionSuite.totalCount !== "number" ||
    !Number.isSafeInteger(raw.regressionSuite.totalCount) ||
    raw.regressionSuite.totalCount <= 0 ||
    raw.regressionSuite.failedCount !== 0
  ) {
    return null;
  }

  if (
    !isRecord(raw.secondPassVerification) ||
    raw.secondPassVerification.completed !== true ||
    raw.secondPassVerification.actorType !== "INTERNAL_TECHNICAL_CROSS_CHECK" ||
    !isNonblank(raw.secondPassVerification.methodology)
  ) {
    return null;
  }

  if (!Array.isArray(raw.jurisdictions) || raw.jurisdictions.length === 0) {
    return null;
  }

  const parsedEntries: TechnicalVerificationJurisdictionEntry[] = [];
  const seen = new Set<StateOrDistrictCode>();
  for (const item of raw.jurisdictions) {
    const entry = parseJurisdictionEntry(item);
    if (!entry || seen.has(entry.jurisdiction)) {
      return null;
    }
    seen.add(entry.jurisdiction);
    parsedEntries.push(entry);
  }

  return {
    schemaVersion: TECHNICAL_VERIFICATION_BUNDLE_SCHEMA_VERSION,
    approvalMode: TECHNICAL_APPROVAL_MODE,
    taxYear: raw.taxYear,
    verifiedAt: raw.verifiedAt,
    ruleset: {
      canonicalRulesetId: raw.ruleset.canonicalRulesetId.trim(),
      rulesetKey: raw.ruleset.rulesetKey.trim(),
      version: raw.ruleset.version.trim(),
      canonicalSha256: raw.ruleset.canonicalSha256,
    },
    implementationRevision: {
      gitCommitSha: raw.implementationRevision.gitCommitSha,
      engineModules: raw.implementationRevision.engineModules.map((item) => item.trim()),
    },
    regressionSuite: {
      command: raw.regressionSuite.command.trim(),
      passed: true,
      totalCount: raw.regressionSuite.totalCount,
      failedCount: 0,
    },
    secondPassVerification: {
      completed: true,
      actorType: "INTERNAL_TECHNICAL_CROSS_CHECK",
      methodology: raw.secondPassVerification.methodology.trim(),
    },
    jurisdictions: parsedEntries,
  };
}
