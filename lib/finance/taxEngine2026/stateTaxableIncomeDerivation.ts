import { addCents, subtractCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
import { getTakeHomePayRuleset } from "@/lib/finance/takeHomePay/rulesets";
import type { FilingStatus } from "@/lib/finance/takeHomePay/types";
import type { StateOrDistrictCode, TaxEngine2026Input } from "./contracts";

export type StateTaxableIncomeDerivationAvailability = "DERIVED" | "PARTIAL" | "UNAVAILABLE";
export type StateTaxableIncomeDerivation = Readonly<{
  stateCode: StateOrDistrictCode;
  availability: StateTaxableIncomeDerivationAvailability;
  startingPoint: "FEDERAL_AGI" | "FEDERAL_TAXABLE_INCOME" | "STATE_GROSS_W2";
  taxableIncomeCents: MoneyCents | null;
  federalAdjustedGrossIncomeCents: MoneyCents;
  federalTaxableIncomeCents: MoneyCents;
  standardDeductionCents: MoneyCents | null;
  personalExemptionCents: MoneyCents | null;
  dependentExemptionCents: MoneyCents | null;
  additionsCents: MoneyCents | null;
  subtractionsCents: MoneyCents | null;
  missingFactKeys: readonly string[];
  unsupportedReason: string | null;
}>;

const ZERO = 0 as MoneyCents;
const cents = (value: number): MoneyCents => value as MoneyCents;
const valueOrThrow = (result: ReturnType<typeof addCents> | ReturnType<typeof subtractCents>): MoneyCents => {
  if (result.status !== "ok") throw new Error("State taxable-income derivation exceeded the supported money range.");
  return result.value;
};
const sum = (values: readonly MoneyCents[]) => values.reduce((total, value) => valueOrThrow(addCents(total, value)), ZERO);
const nonNegativeFact = (input: TaxEngine2026Input, key: string): MoneyCents | null => {
  const value = input.householdStateSpecificFacts?.[key];
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value as MoneyCents : null;
};
const wholeNonNegativeFact = (input: TaxEngine2026Input, key: string): number | null => {
  const value = input.householdStateSpecificFacts?.[key];
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
};
const confirmed = (input: TaxEngine2026Input, key: string) => input.householdStateSpecificFacts?.[key] === true;
const householdWages = (input: TaxEngine2026Input) => sum(input.earners.map((earner) => earner.annualW2WagesCents));
const deduction = (status: FilingStatus, amounts: Record<FilingStatus, MoneyCents>) => amounts[status];
const unavailable = (stateCode: StateOrDistrictCode, startingPoint: StateTaxableIncomeDerivation["startingPoint"], federalAgi: MoneyCents, federalTaxable: MoneyCents, reason: string, missingFactKeys: readonly string[] = []): StateTaxableIncomeDerivation => ({ stateCode, availability: "UNAVAILABLE", startingPoint, taxableIncomeCents: null, federalAdjustedGrossIncomeCents: federalAgi, federalTaxableIncomeCents: federalTaxable, standardDeductionCents: null, personalExemptionCents: null, dependentExemptionCents: null, additionsCents: null, subtractionsCents: null, missingFactKeys, unsupportedReason: reason });

/**
 * Obtains canonical federal outputs when supplied. The existing W-2 calculator has
 * no AGI result, so its standard-deduction-only taxable result is derived once here
 * solely as a declared fallback for pending-review state research.
 */
export function resolveFederalIncomeStartingPoint(input: TaxEngine2026Input): Readonly<{ adjustedGrossIncomeCents: MoneyCents; taxableIncomeCents: MoneyCents }> {
  if (input.federalIncome) return input.federalIncome;
  const ruleset = getTakeHomePayRuleset(input.taxYear);
  if (!ruleset) throw new Error(`No federal W-2 ruleset is available for tax year ${input.taxYear}.`);
  const adjustedGrossIncomeCents = householdWages(input);
  return { adjustedGrossIncomeCents, taxableIncomeCents: cents(Math.max(0, adjustedGrossIncomeCents - ruleset.standardDeductionByStatus[input.filingStatus])) };
}

function deriveGeorgia(input: TaxEngine2026Input, federalAgi: MoneyCents, federalTaxable: MoneyCents): StateTaxableIncomeDerivation {
  const standardDeductionCents = deduction(input.filingStatus, { single: cents(1_500_000), marriedFilingJointly: cents(3_000_000), marriedFilingSeparately: cents(1_500_000), headOfHousehold: cents(1_500_000) });
  const additions = nonNegativeFact(input, "GA-2026-additionsCents");
  const subtractions = nonNegativeFact(input, "GA-2026-subtractionsCents");
  if (additions === null || subtractions === null) return unavailable("GA", "FEDERAL_AGI", federalAgi, federalTaxable, "Georgia taxable income requires explicit additions and subtractions (including any supported special wage exclusions); they are never assumed to be zero.", [ ...(additions === null ? ["GA-2026-additionsCents"] : []), ...(subtractions === null ? ["GA-2026-subtractionsCents"] : []) ]);
  const taxableIncomeCents = cents(Math.max(0, valueOrThrow(subtractCents(valueOrThrow(addCents(federalAgi, additions)), sum([subtractions, standardDeductionCents])))));
  return { stateCode: "GA", availability: "DERIVED", startingPoint: "FEDERAL_AGI", taxableIncomeCents, federalAdjustedGrossIncomeCents: federalAgi, federalTaxableIncomeCents: federalTaxable, standardDeductionCents, personalExemptionCents: ZERO, dependentExemptionCents: ZERO, additionsCents: additions, subtractionsCents: subtractions, missingFactKeys: [], unsupportedReason: null };
}

function deriveMississippi(input: TaxEngine2026Input, federalAgi: MoneyCents, federalTaxable: MoneyCents): StateTaxableIncomeDerivation {
  const status = input.filingStatus;
  if (status === "headOfHousehold") return unavailable("MS", "STATE_GROSS_W2", federalAgi, federalTaxable, "Mississippi head-of-family personal-exemption treatment is not retained in the 007A evidence artifact.");
  if (status === "marriedFilingJointly") return unavailable("MS", "STATE_GROSS_W2", federalAgi, federalTaxable, "Mississippi joint tax applies the $10,000 zero-rate band to each spouse's taxable income and permits allocation of the joint deduction. Ordinary household W-2 inputs do not establish that taxpayer-selected per-spouse allocation.", ["MS-2026-perSpouseDeductionAndExemptionAllocation"]);
  const dependentCount = wholeNonNegativeFact(input, "MS-2026-qualifyingDependentCount");
  const itemized = nonNegativeFact(input, "MS-2026-itemizedDeductionsCents");
  const noOtherAdjustments = confirmed(input, "MS-2026-noOtherAdjustmentsConfirmed");
  if (dependentCount === null || itemized === null || !noOtherAdjustments) return unavailable("MS", "STATE_GROSS_W2", federalAgi, federalTaxable, "Mississippi taxable income requires qualifying-dependent count, itemized-deduction amount, and explicit confirmation that no other adjustments apply.", [ ...(dependentCount === null ? ["MS-2026-qualifyingDependentCount"] : []), ...(itemized === null ? ["MS-2026-itemizedDeductionsCents"] : []), ...(!noOtherAdjustments ? ["MS-2026-noOtherAdjustmentsConfirmed"] : []) ]);
  const standardDeductionCents = deduction(status, { single: cents(230_000), marriedFilingJointly: cents(460_000), marriedFilingSeparately: cents(230_000), headOfHousehold: cents(340_000) });
  const personalExemptionCents = deduction(status, { single: cents(600_000), marriedFilingJointly: cents(1_200_000), marriedFilingSeparately: cents(600_000), headOfHousehold: ZERO });
  const dependentExemptionCents = cents(dependentCount * 150_000);
  const selectedDeduction = Math.max(standardDeductionCents, itemized) as MoneyCents;
  const taxableIncomeCents = cents(Math.max(0, householdWages(input) - sum([selectedDeduction, personalExemptionCents, dependentExemptionCents])));
  return { stateCode: "MS", availability: "DERIVED", startingPoint: "STATE_GROSS_W2", taxableIncomeCents, federalAdjustedGrossIncomeCents: federalAgi, federalTaxableIncomeCents: federalTaxable, standardDeductionCents: selectedDeduction, personalExemptionCents, dependentExemptionCents, additionsCents: ZERO, subtractionsCents: ZERO, missingFactKeys: [], unsupportedReason: null };
}

function deriveNorthCarolina(input: TaxEngine2026Input, federalAgi: MoneyCents, federalTaxable: MoneyCents): StateTaxableIncomeDerivation {
  const standardDeductionCents = deduction(input.filingStatus, { single: cents(1_275_000), marriedFilingJointly: cents(2_550_000), marriedFilingSeparately: cents(1_275_000), headOfHousehold: cents(1_912_500) });
  const additions = nonNegativeFact(input, "NC-2026-additionsCents");
  const subtractions = nonNegativeFact(input, "NC-2026-subtractionsCents");
  const childDeduction = nonNegativeFact(input, "NC-2026-childDeductionCents");
  const eligibleForFederalStandardDeduction = input.filingStatus !== "marriedFilingSeparately" || confirmed(input, "NC-2026-spouseDoesNotItemizeConfirmed");
  if (additions === null || subtractions === null || childDeduction === null || !eligibleForFederalStandardDeduction) return unavailable("NC", "FEDERAL_AGI", federalAgi, federalTaxable, "North Carolina taxable income requires additions, deductions, child-deduction amount, and standard-deduction eligibility; they are never assumed to be zero.", [ ...(additions === null ? ["NC-2026-additionsCents"] : []), ...(subtractions === null ? ["NC-2026-subtractionsCents"] : []), ...(childDeduction === null ? ["NC-2026-childDeductionCents"] : []), ...(!eligibleForFederalStandardDeduction ? ["NC-2026-spouseDoesNotItemizeConfirmed"] : []) ]);
  const taxableIncomeCents = cents(Math.max(0, valueOrThrow(addCents(valueOrThrow(subtractCents(federalAgi, sum([standardDeductionCents, childDeduction, subtractions]))), additions))));
  return { stateCode: "NC", availability: "DERIVED", startingPoint: "FEDERAL_AGI", taxableIncomeCents, federalAdjustedGrossIncomeCents: federalAgi, federalTaxableIncomeCents: federalTaxable, standardDeductionCents, personalExemptionCents: ZERO, dependentExemptionCents: childDeduction, additionsCents: additions, subtractionsCents: subtractions, missingFactKeys: [], unsupportedReason: null };
}

function deriveIowa(input: TaxEngine2026Input, federalAgi: MoneyCents, federalTaxable: MoneyCents): StateTaxableIncomeDerivation {
  const modifications = input.householdStateSpecificFacts?.["IA-2026-netModificationsCents"];
  if (typeof modifications !== "number" || !Number.isSafeInteger(modifications)) return unavailable("IA", "FEDERAL_TAXABLE_INCOME", federalAgi, federalTaxable, "Iowa begins with federal taxable income, but net Iowa modifications are material and must be supplied; they are never assumed to be zero.", ["IA-2026-netModificationsCents"]);
  return { stateCode: "IA", availability: "PARTIAL", startingPoint: "FEDERAL_TAXABLE_INCOME", taxableIncomeCents: cents(Math.max(0, federalTaxable + modifications)), federalAdjustedGrossIncomeCents: federalAgi, federalTaxableIncomeCents: federalTaxable, standardDeductionCents: null, personalExemptionCents: null, dependentExemptionCents: null, additionsCents: modifications > 0 ? cents(modifications) : ZERO, subtractionsCents: modifications < 0 ? cents(-modifications) : ZERO, missingFactKeys: [], unsupportedReason: "Iowa credits, lump-sum tax, and other return scenarios remain outside this pending-review W-2 derivation." };
}

/** Pending-review derivation only. It does not authorize runtime calculator use or production tax estimates. */
export function deriveStateTaxableIncome2026(stateCode: StateOrDistrictCode, input: TaxEngine2026Input): StateTaxableIncomeDerivation {
  const { adjustedGrossIncomeCents, taxableIncomeCents } = resolveFederalIncomeStartingPoint(input);
  if (input.geography.residenceStateCode !== stateCode || input.householdStateSpecificFacts?.[`${stateCode}-2026-residency`] !== "FULL_YEAR_RESIDENT") return unavailable(stateCode, "FEDERAL_AGI", adjustedGrossIncomeCents, taxableIncomeCents, "Only explicit full-year resident scenarios are supported by this pending-review derivation.", [`${stateCode}-2026-residency`]);
  switch (stateCode) {
    case "GA": return deriveGeorgia(input, adjustedGrossIncomeCents, taxableIncomeCents);
    case "IA": return deriveIowa(input, adjustedGrossIncomeCents, taxableIncomeCents);
    case "MS": return deriveMississippi(input, adjustedGrossIncomeCents, taxableIncomeCents);
    case "NC": return deriveNorthCarolina(input, adjustedGrossIncomeCents, taxableIncomeCents);
    case "LA": return unavailable("LA", "FEDERAL_AGI", adjustedGrossIncomeCents, taxableIncomeCents, "Louisiana’s retained 007A evidence confirms the rate but does not establish a complete 2026 resident taxable-income derivation.");
    default: return unavailable(stateCode, "FEDERAL_AGI", adjustedGrossIncomeCents, taxableIncomeCents, "No pending-review automatic taxable-income derivation is defined for this jurisdiction.");
  }
}