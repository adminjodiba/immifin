export type StateInputIntegrationDiscrepancy = Readonly<{
  id: string;
  stateCode: string;
  taxYear: number;
  severity: "HIGH" | "MEDIUM";
  summary: string;
  packetAuthorityStatus: string;
  evaluatorCurrentBehavior: string;
  legacyProfileBehavior: string;
  requiredRemediation: string;
  blocksRuntimeAuthorization: boolean;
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
    summary:
      "Arizona dependent credit ($125 under-17 / $25 other, phased out above $200k/$400k AGI) is stored in AZ's V2 packet and evaluated in standardW2EstimationProfile2026.ts, but annualStateTaxEvaluator.ts currently computes only taxBeforeCreditsCents.",
    packetAuthorityStatus: "BOUNDED_FULL_LIABILITY",
    evaluatorCurrentBehavior:
      "Evaluates 2.50% of taxable income as taxBeforeCreditsCents without applying dependentCreditUnder17MaxCents / dependentCreditOtherMaxCents or enforcing explicit AZ under-17 dependent confirmation below the AGI phaseout ceiling.",
    legacyProfileBehavior:
      "Requires explicit AZ-2026-dependentUnderSeventeenCount below $220k/$420k AGI (failing closed to tax-before-credits if missing) and subtracts the phased-out dependent credit to produce annualEstimatedStateIncomeTaxCents.",
    requiredRemediation:
      "Before authorizing AZ in V2 runtime, either extend annualStateTaxEvaluator.ts to evaluate post-tax dependent credits with strict missing-vs-zero under-17 confirmation or reclassify AZ's V2 packet output as tax-before-credits.",
    blocksRuntimeAuthorization: true,
  },
  {
    id: "PA-SCHEDULE-SP-CREDIT-DISCREPANCY-2026",
    stateCode: "PA",
    taxYear: 2026,
    severity: "HIGH",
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
