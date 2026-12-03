export type StateInputIntegrationDiscrepancy = Readonly<{
  id: string;
  stateCode: string;
  taxYear: number;
  severity: "HIGH" | "MEDIUM";
  status: "OPEN" | "RESOLVED";
  summary: string;
  packetAuthorityStatus: string;
  evaluatorCurrentBehavior: string;
  legacyProfileBehavior: string;
  requiredRemediation: string;
  blocksRuntimeAuthorization: boolean;
  resolvedInTaskId?: string;
  resolutionSummary?: string;
}>;

/**
 * Explicit machine-readable tracker for known integration discrepancies between
 * annual V2 parameter packets, `annualStateTaxEvaluator.ts`, and
 * `standardW2EstimationProfile2026.ts`. Never silently ignored.
 */
export const STATE_INPUT_INTEGRATION_DISCREPANCIES: readonly StateInputIntegrationDiscrepancy[] = [
  {
    id: "AZ-DEP-CREDIT-DISCREPANCY-2026",
    stateCode: "AZ",
    taxYear: 2026,
    severity: "HIGH",
    status: "RESOLVED",
    summary:
      "Arizona nonrefundable dependent tax credit (A.R.S. § 43-1073.01, as amended by Laws 2026, Ch. 140 / H.B. 4168 §§ 18, 35(B): $125 under age 17 / $25 age 17+, reduced 5% per $1,000 or fraction thereof over $200k non-MFJ / $400k MFJ FAGI, fully phased out above $219k/$419k) is now evaluated consistently in both annualStateTaxEvaluator.ts and standardW2EstimationProfile2026.ts.",
    packetAuthorityStatus: "BOUNDED_FULL_LIABILITY",
    evaluatorCurrentBehavior:
      "Computes 2.50% flat taxBeforeCreditsCents, evaluates the data-driven nonrefundable age-tiered dependent credit with strict missing-vs-zero fail-closed validation on qualifyingChildCount below the full-phaseout ceiling, caps applied nonrefundableCreditsCents at taxBeforeCreditsCents, and outputs estimatedTaxAfterCreditsCents.",
    legacyProfileBehavior:
      "Computes matching 2.50% taxBeforeCreditsCents, resolves zero-dependent households cleanly without extra facts, enforces exact >$219k/>$419k full-phaseout ceiling, fails closed when dependents > 0 and AZ-2026-dependentUnderSeventeenCount is omitted at or below $219k/$419k, and caps applied creditsCents at taxBeforeCreditsCents.",
    requiredRemediation:
      "Resolved in FIN-01-TAX-015A. External tax reviewer attestation and explicit runtime authorization remain separate mandatory pre-activation gates for AZ.",
    blocksRuntimeAuthorization: false,
    resolvedInTaskId: "FIN-01-TAX-015A",
    resolutionSummary:
      "Verified against retained official A.R.S. § 43-1073.01, Laws 2026 Ch. 140 (H.B. 4168 §§ 18, 35(B)), and 2026 Form 140ES. Existing Calculator #1 inputs (qualifyingChildrenUnder17 + otherQualifyingDependents) map 1:1 to AZ Form 140 Boxes 10a/10b; no new state-specific UI field required. Exact-cent parity verified across all income, filing-status, age-category, phaseout, and nonrefundability boundaries.",
  },
  {
    id: "PA-SCHEDULE-SP-CREDIT-DISCREPANCY-2026",
    stateCode: "PA",
    taxYear: 2026,
    severity: "HIGH",
    status: "OPEN",
    summary:
      "Pennsylvania Schedule SP Tax Forgiveness credit thresholds are stored in PA's V2 packet and evaluated in standardW2EstimationProfile2026.ts (with MFS and dependent-filer exclusions), while annualStateTaxEvaluator.ts evaluates only taxBeforeCreditsCents.",
    packetAuthorityStatus: "BOUNDED_FULL_LIABILITY",
    evaluatorCurrentBehavior:
      "Computes 3.07% of PA taxable compensation (supporting per-earner Box 16 / pre-tax health deductions) as taxBeforeCreditsCents without applying Schedule SP forgiveness credits.",
    legacyProfileBehavior:
      "Applies Schedule SP tax forgiveness credit and fails closed for marriedFilingSeparately or taxpayerCanBeClaimedAsDependent === true.",
    requiredRemediation:
      "Before authorizing PA full liability in V2 runtime, reconcile Schedule SP credit evaluation and dependent-filer/MFS guards between annualStateTaxEvaluator.ts and standardW2EstimationProfile2026.ts.",
    blocksRuntimeAuthorization: true,
  },
] as const;

export function getStateInputDiscrepanciesForState(
  stateCode: string,
  taxYear?: number,
): readonly StateInputIntegrationDiscrepancy[] {
  const normalized = stateCode.trim().toUpperCase();
  return STATE_SPECIFIC_DISCREPANCY_FILTER(normalized, taxYear);
}

function STATE_SPECIFIC_DISCREPANCY_FILTER(
  normalizedState: string,
  taxYear?: number,
): readonly StateInputIntegrationDiscrepancy[] {
  return STATE_INPUT_INTEGRATION_DISCREPANCIES.filter(
    (item) => item.stateCode === normalizedState && (taxYear === undefined || item.taxYear === taxYear),
  );
}
