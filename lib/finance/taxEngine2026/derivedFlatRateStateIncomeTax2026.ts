import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { StateOrDistrictCode, TaxEngine2026Input } from "./contracts";
import { PENDING_FLAT_RATE_STATE_INCOME_TAX_2026 } from "./flatRateStateIncomeTax2026";
import { evaluateStateWageIncomeTax, type StateIncomeTaxEvaluation } from "./stateIncomeTaxEvaluator";
import { deriveStateTaxableIncome2026, type StateTaxableIncomeDerivation } from "./stateTaxableIncomeDerivation";

export type PendingDerivedStateIncomeTax2026 = Readonly<{
  stateCode: StateOrDistrictCode;
  rateOrBracketModelImplemented: boolean;
  taxableIncomeDerivationImplemented: boolean;
  taxBeforeCreditsCalculable: boolean;
  supportedAnnualLiabilityCalculable: boolean;
  creditsAndPhaseoutsCovered: boolean;
  localTaxCoverage: "UNAVAILABLE";
  employeePayrollCoverage: "UNAVAILABLE";
  derivation: StateTaxableIncomeDerivation;
  taxBeforeCreditsCents: MoneyCents | null;
  evaluation: StateIncomeTaxEvaluation | null;
  missingReason: string | null;
}>;

/**
 * Pending-review composition only. It is intentionally not used by Calculator #1
 * or any runtime take-home flow. Tax before credits remains distinct from complete
 * annual state liability, because state credit eligibility/phaseouts are not yet
 * established for this batch.
 */
export function evaluateDerivedFlatRateStateIncomeTax2026(stateCode: StateOrDistrictCode, input: TaxEngine2026Input): PendingDerivedStateIncomeTax2026 {
  const rule = PENDING_FLAT_RATE_STATE_INCOME_TAX_2026.find((candidate) => candidate.stateCode === stateCode);
  const derivation = deriveStateTaxableIncome2026(stateCode, input);
  if (!rule || derivation.taxableIncomeCents === null) return {
    stateCode,
    rateOrBracketModelImplemented: Boolean(rule),
    taxableIncomeDerivationImplemented: derivation.availability !== "UNAVAILABLE",
    taxBeforeCreditsCalculable: false,
    supportedAnnualLiabilityCalculable: false,
    creditsAndPhaseoutsCovered: false,
    localTaxCoverage: "UNAVAILABLE",
    employeePayrollCoverage: "UNAVAILABLE",
    derivation,
    taxBeforeCreditsCents: null,
    evaluation: null,
    missingReason: derivation.unsupportedReason ?? "No state tax rate model is defined.",
  };
  const householdStateSpecificFacts = {
    ...input.householdStateSpecificFacts,
    [`${stateCode}-2026-taxableIncomeCents`]: derivation.taxableIncomeCents,
    [`${stateCode}-2026-residency`]: "FULL_YEAR_RESIDENT",
  };
  const evaluation = evaluateStateWageIncomeTax(rule, { ...input, householdStateSpecificFacts });
  const taxBeforeCreditsCents = evaluation.grossTaxCents;
  return {
    stateCode,
    rateOrBracketModelImplemented: true,
    taxableIncomeDerivationImplemented: true,
    taxBeforeCreditsCalculable: taxBeforeCreditsCents !== null,
    supportedAnnualLiabilityCalculable: false,
    creditsAndPhaseoutsCovered: false,
    localTaxCoverage: "UNAVAILABLE",
    employeePayrollCoverage: "UNAVAILABLE",
    derivation,
    taxBeforeCreditsCents,
    evaluation,
    missingReason: taxBeforeCreditsCents === null ? evaluation.missingReason : "State credits and credit phaseouts remain unmodeled; this is tax before credits, not complete annual liability.",
  };
}