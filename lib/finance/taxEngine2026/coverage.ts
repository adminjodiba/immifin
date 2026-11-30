import { addCents, subtractCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
import type { TaxComponentResult } from "./contracts";
import { determineCoverageEligibility } from "./evidence";
import { isApplicabilityCalculable, isLegallyInapplicable } from "./employmentApplicability";

export type TaxCoverageAggregateInput = Readonly<{
  annualHouseholdIncomeCents: MoneyCents;
  annualHousingCents?: MoneyCents;
  annualLivingExpensesCents?: MoneyCents;
  components: readonly TaxComponentResult[];
}>;

export type TaxCoverageAggregate = Readonly<{
  knownTaxSubtotalCents: MoneyCents;
  annualKnownTaxTakeHomeCents: MoneyCents;
  annualKnownTaxSavingsCents: MoneyCents;
  completeTotalsEligible: boolean;
  annualCompleteTaxSubtotalCents: MoneyCents | null;
  annualCompleteTakeHomeCents: MoneyCents | null;
  annualCompleteSavingsCents: MoneyCents | null;
  missingComponents: readonly Readonly<{ id: TaxComponentResult["id"]; reason: string }> [];
}>;

const ZERO = 0 as MoneyCents;
function centsOrThrow(result: ReturnType<typeof addCents> | ReturnType<typeof subtractCents>): MoneyCents {
  if (result.status !== "ok") throw new Error("Coverage aggregation exceeded the supported money range.");
  return result.value;
}

/**
 * Aggregates only verified component amounts. UNAVAILABLE is never treated as zero:
 * it leaves complete totals null but does not suppress known-tax results.
 */
export function aggregateTaxCoverage(input: TaxCoverageAggregateInput): TaxCoverageAggregate {
  let knownTaxSubtotalCents = ZERO;
  const missingComponents: Array<{ id: TaxComponentResult["id"]; reason: string }> = [];
  for (const component of input.components) {
    const eligibility = determineCoverageEligibility(component.availability, component.coverageEvidence);
    const applicabilityCalculable = isApplicabilityCalculable(component.applicability);
    const known = applicabilityCalculable && eligibility.eligible && (component.availability === "VERIFIED" || component.availability === "PREVIOUSLY_VERIFIED");
    if (known && component.annualCents !== null) knownTaxSubtotalCents = centsOrThrow(addCents(knownTaxSubtotalCents, component.annualCents));
    const completeNeutral = component.availability === "NOT_APPLICABLE" || isLegallyInapplicable(component.applicability);
    if (component.requiredForCompleteTotals && !completeNeutral && (!known || component.annualCents === null)) {
      missingComponents.push({ id: component.id, reason: component.applicability?.reason ?? component.missingReason ?? eligibility.reason ?? "Required tax component is unavailable." });
    }
  }
  const annualKnownTaxTakeHomeCents = centsOrThrow(subtractCents(input.annualHouseholdIncomeCents, knownTaxSubtotalCents));
  const annualKnownTaxSavingsCents = centsOrThrow(subtractCents(centsOrThrow(subtractCents(annualKnownTaxTakeHomeCents, input.annualHousingCents ?? ZERO)), input.annualLivingExpensesCents ?? ZERO));
  const completeTotalsEligible = missingComponents.length === 0;
  return {
    knownTaxSubtotalCents,
    annualKnownTaxTakeHomeCents,
    annualKnownTaxSavingsCents,
    completeTotalsEligible,
    annualCompleteTaxSubtotalCents: completeTotalsEligible ? knownTaxSubtotalCents : null,
    annualCompleteTakeHomeCents: completeTotalsEligible ? annualKnownTaxTakeHomeCents : null,
    annualCompleteSavingsCents: completeTotalsEligible ? annualKnownTaxSavingsCents : null,
    missingComponents,
  };
}