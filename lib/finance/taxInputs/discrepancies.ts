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
    status: "RESOLVED",
    summary:
      "Pennsylvania Schedule SP Tax Forgiveness credit (72 P.S. § 7304, REV-631: $6,500 unmarried / $13,000 married base + $9,500 per qualifying dependent child, 10% reduction per $250 step up to +$2,250, linear scaling beyond 9 children) is now evaluated consistently in both annualStateTaxEvaluator.ts and standardW2EstimationProfile2026.ts within the bounded no-other-eligibility-income W-2 scope.",
    packetAuthorityStatus: "BOUNDED_FULL_LIABILITY",
    evaluatorCurrentBehavior:
      "Computes 3.07% taxBeforeCreditsCents on PA taxable compensation and evaluates data-driven Schedule SP tax forgiveness using externalized annual parameters (scheduleSpBaseSingleDollars, scheduleSpBaseMfjDollars, scheduleSpPerChildDollars, scheduleSpStepDollars, scheduleSpStepPct, scheduleSpMaxPhaseoutDollars). Fails closed (preserving taxBeforeCreditsCents) on marriedFilingSeparately, dependent-filer status === true or unknown (non-HOH) within the threshold range, PA compensation reduced below gross W-2 wages within the threshold range (Schedule SP Line 10 divergence), ambiguous otherQualifyingDependents within the expanded ceiling, and malformed parameters.",
    legacyProfileBehavior:
      "Applies matching Schedule SP tax forgiveness logic with identical whole-dollar rounding, explicit child-adjusted 100% threshold, nonrefundable credit cap, strict MFS fail-closed, unknown/true dependent-filer fail-closed within threshold range, Line 10 wage-reduction fail-closed, and ambiguous other-dependent fail-closed guards.",
    requiredRemediation:
      "Resolved in FIN-01-TAX-015B.2 for the bounded Schedule SP implementation scope. Dated 2026 PA-40 Schedule SP / 72 P.S. § 7304 confirmation, PA Working Pennsylvanians Tax Credit completeness (PA-WPTC-EITC-COMPLETENESS-DISCREPANCY-2026), local EIT/LST, PA employee UC payroll, external tax reviewer attestation, and runtime authorization remain separate mandatory pre-activation gates.",
    blocksRuntimeAuthorization: false,
    resolvedInTaskId: "FIN-01-TAX-015B.2",
    resolutionSummary:
      "Verified against retained PA DOR REV-631 (PO+) 11-21, pa-tax-forgiveness.html (Parts A–D & Tables 1–2), pa-gross-compensation.html, and pa-rev-581-official.pdf. Reused existing taxpayerCanBeClaimedAsDependent catalog key as OPTIONAL_OVERRIDE on PA with conditional evaluator enforcement (zero silent coercion of unknown to false), preserved strict MFS fail-closed and Schedule SP Line 10 eligibility-income divergence guards, verified >9 dependent child linear scaling per 72 P.S. § 7304(d)(1), and confirmed exact-cent cross-engine parity.",
  },
  {
    id: "PA-WPTC-EITC-COMPLETENESS-DISCREPANCY-2026",
    stateCode: "PA",
    taxYear: 2026,
    severity: "HIGH",
    status: "OPEN",
    summary:
      "Pennsylvania enacted the new state-level Working Pennsylvanians Tax Credit (state EITC, documented in retained PA Department of Revenue releases inside pa-tax-forgiveness.html), which is not modeled or gated in PA's provisional 2026 parameter packet, annualStateTaxEvaluator.ts, or standardW2EstimationProfile2026.ts and directly affects PA's BOUNDED_FULL_LIABILITY completeness claim for EITC-eligible W-2 households.",
    packetAuthorityStatus: "BOUNDED_FULL_LIABILITY",
    evaluatorCurrentBehavior:
      "Evaluates 3.07% PA PIT less bounded Schedule SP tax forgiveness without modeling the Working Pennsylvanians Tax Credit or failing closed in the federal-EITC income range.",
    legacyProfileBehavior:
      "Evaluates 3.07% PA PIT less bounded Schedule SP tax forgiveness without modeling or gating the Working Pennsylvanians Tax Credit.",
    requiredRemediation:
      "Capture dated official 2026 Pennsylvania Working Pennsylvanians Tax Credit statutory and DOR guidance, determine whether PA should model WPTC, add a federal-EITC-range fail-closed guard (matching MI), or reclassify authorityStatus to BOUNDED_TAX_BEFORE_CREDITS, and obtain independent external tax reviewer attestation prior to PA runtime authorization.",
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
