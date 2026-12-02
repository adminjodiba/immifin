/**
 * Reusable version-aware tax ruleset formatting and comparison helpers
 * shared across IMMIFIN Finance calculators.
 */

export type SavedScenarioLoadChoice = "original" | "latest" | "latest_and_save";

export type RulesetVersionComparison =
  | { readonly matches: true; readonly reason: "match" }
  | { readonly matches: false; readonly reason: "tax_year_changed" | "ruleset_updated" };

export type RulesetProvenanceSummary = Readonly<{
  taxYear: number;
  rulesetId: string;
  rulesetVersion: string;
}>;

/**
 * Formats a customer-friendly tax year and ruleset version label without
 * exposing internal ruleset identifiers (e.g. `us-federal-w2-2026-v1`) or
 * database UUIDs.
 */
export function formatTaxRulesetVersionLabel(taxYear: number, rulesetVersion: string): string {
  const cleanedVersion = rulesetVersion.trim().replace(/^v(?=\d)/i, "");
  if (!cleanedVersion) {
    return `Tax Year ${taxYear}`;
  }
  return `Tax Year ${taxYear} · Version ${cleanedVersion}`;
}

export function formatShortTaxRulesetVersion(rulesetVersion: string): string {
  const cleanedVersion = rulesetVersion.trim().replace(/^v(?=\d)/i, "");
  return cleanedVersion ? `Version ${cleanedVersion}` : "Unknown version";
}

export function compareTaxRulesetProvenance(
  saved: RulesetProvenanceSummary,
  active: RulesetProvenanceSummary,
): RulesetVersionComparison {
  if (saved.taxYear !== active.taxYear) {
    return { matches: false, reason: "tax_year_changed" };
  }
  if (
    saved.rulesetId !== active.rulesetId ||
    saved.rulesetVersion !== active.rulesetVersion
  ) {
    return { matches: false, reason: "ruleset_updated" };
  }
  return { matches: true, reason: "match" };
}
