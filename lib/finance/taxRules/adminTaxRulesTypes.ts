export const ADMIN_TAX_RULES_DEFAULT_PAGE_SIZE = 25;
export const ADMIN_TAX_RULES_MAX_PAGE_SIZE = 100;

export type AdminTaxRulesetStatus = "imported" | "published" | "archived" | "failed" | string;

export type AdminTaxRulesetListItem = Readonly<{
  id: string;
  rulesetKey: string;
  canonicalRulesetId: string;
  taxYear: number;
  version: string;
  schemaVersion: number;
  status: AdminTaxRulesetStatus;
  canonicalSha256: string;
  sourceSha256: string;
  sourceFilename: string;
  importedAt: string;
  importedByClerkUserId: string | null;
  publishedAt: string | null;
  publishedByClerkUserId: string | null;
  archivedAt: string | null;
  archivedByClerkUserId: string | null;
  supersededByRulesetId: string | null;
  currentVerification: AdminTaxRulesetVerificationSummary | null;
}>;

export type AdminTaxRulesetVerificationSummary = Readonly<{
  id?: string;
  verificationStatus: string;
  verificationScope?: string;
  evidenceSha256: string;
  verifiedAt: string;
  verifiedByClerkUserId: string | null;
}>;

export type AdminTaxRulesetDetail = Readonly<{
  id: string;
  rulesetKey: string;
  canonicalRulesetId: string;
  taxYear: number;
  version: string;
  schemaVersion: number;
  status: AdminTaxRulesetStatus;
  canonicalPayload: unknown;
  canonicalSha256: string;
  sourceReferences: unknown;
  sourceFilename: string;
  sourceSha256: string;
  validationReport: unknown;
  importedAt: string;
  importedByClerkUserId: string | null;
  publishedAt: string | null;
  publishedByClerkUserId: string | null;
  archivedAt: string | null;
  archivedByClerkUserId: string | null;
  supersededByRulesetId: string | null;
}>;

export type AdminTaxRulesetVerification = Readonly<{
  id: string;
  taxRulesetId: string;
  canonicalSha256: string;
  sourceSha256: string;
  verificationStatus: string;
  verificationScope: string;
  evidenceReport: unknown;
  evidenceSha256: string;
  supersedesVerificationId: string | null;
  verifiedAt: string;
  verifiedByClerkUserId: string | null;
  isCurrent: boolean;
}>;

export type AdminTaxRulesPagination = Readonly<{
  limit: number;
  offset: number;
  hasMore: boolean;
}>;

export type AdminTaxRulesUploadPreviewError = Readonly<{
  path: string;
  message: string;
}>;

export type AdminTaxRulesUploadComparison = Readonly<{
  available: boolean;
  message: string | null;
  priorRuleset: Readonly<{
    id: string;
    taxYear: number;
    version: string;
    status: string;
  }> | null;
  standardDeductionChanges: readonly Readonly<{
    filingStatus: string;
    priorCents: number;
    candidateCents: number;
  }>[];
  bracketChanges: readonly string[];
  payrollParameterChanges: readonly Readonly<{
    parameter: string;
    priorValue: number;
    candidateValue: number;
  }>[];
  stateCoverage: Readonly<{
    added: readonly string[];
    removed: readonly string[];
    sourceReferencesChanged: boolean;
  }>;
}>;

export type AdminTaxRulesV2JurisdictionSummary = Readonly<{
  structurallyValidatedCount: number;
  reviewerAttestedCount: number;
  runtimeAuthorizedCount: number;
}>;

export function summarizeV2Jurisdictions(
  ruleset: import("./types").CanonicalTaxRuleset | null,
): AdminTaxRulesV2JurisdictionSummary | null {
  if (!ruleset || ruleset.schemaVersion !== 2) {
    return null;
  }
  const packets = ruleset.stateIncomeTaxRulesets;
  let reviewerAttestedCount = 0;
  let runtimeAuthorizedCount = 0;
  for (const packet of packets) {
    if (packet.reviewerAttested) {
      reviewerAttestedCount += 1;
    }
    if (packet.runtimeAuthorization === "AUTHORIZED" && packet.reviewerAttested) {
      runtimeAuthorizedCount += 1;
    }
  }
  return {
    structurallyValidatedCount: packets.length,
    reviewerAttestedCount,
    runtimeAuthorizedCount,
  };
}

export type AdminTaxRulesUploadPreview = Readonly<{
  valid: boolean;
  filename: string;
  sourceSha256: string;
  canonicalSha256: string | null;
  errors: readonly AdminTaxRulesUploadPreviewError[];
  ruleset: import("./types").CanonicalTaxRuleset | null;
  comparison: AdminTaxRulesUploadComparison | null;
  officialSourceVerification: Readonly<{
    status: "not_verified";
    message: string;
  }>;
}>;