import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { SavedScenario, TakeHomePaySavingsScenarioInput } from "@/lib/finance/savedScenarios";
import { calculateTakeHomePay } from "./calculate";
import type { TakeHomePayBreakdown, TakeHomePayInput } from "./types";

export type TakeHomePayComparisonSide = {
  readonly input: TakeHomePaySavingsScenarioInput;
  readonly result: TakeHomePayBreakdown;
  readonly unavailableComponents: readonly string[];
};

export type TakeHomePayComparison = {
  readonly left: TakeHomePayComparisonSide;
  readonly right: TakeHomePayComparisonSide;
};

export type SavedScenarioComparisonSide = TakeHomePayComparisonSide & {
  readonly id: string;
  readonly name: string;
};

export type SavedScenarioComparison = {
  readonly scenarios: readonly SavedScenarioComparisonSide[];
};

/** Presentation order for comparison matrices: highest known-tax take-home first; ties retain selection order. */
export function rankSavedScenarioComparisonScenarios<T extends { readonly result: { readonly annualKnownTaxTakeHomeCents: number | null } }>(scenarios: readonly T[]): readonly T[] {
  return scenarios.map((scenario, index) => ({ scenario, index })).sort((left, right) => {
    const leftValue = left.scenario.result.annualKnownTaxTakeHomeCents ?? Number.NEGATIVE_INFINITY;
    const rightValue = right.scenario.result.annualKnownTaxTakeHomeCents ?? Number.NEGATIVE_INFINITY;
    return rightValue - leftValue || left.index - right.index;
  }).map(({ scenario }) => scenario);
}

const componentLabels = {
  stateIncomeTax: "State income tax",
  stateEmployeePayrollTax: "State employee payroll tax",
  localIncomeTax: "Local income tax",
  localEmployeePayrollTax: "Local employee payroll tax",
} as const;

function toCalculatorInput(input: TakeHomePaySavingsScenarioInput): TakeHomePayInput {
  return {
    taxYear: input.taxYear,
    filingStatus: input.filingStatus,
    stateCode: input.stateCode,
    earner1AnnualW2IncomeCents: input.earner1AnnualW2IncomeCents as MoneyCents,
    earner2AnnualW2IncomeCents: input.earner2AnnualW2IncomeCents === null ? undefined : input.earner2AnnualW2IncomeCents as MoneyCents,
    monthlyHousingCents: input.monthlyHousingCents as MoneyCents,
    monthlyLivingExpensesCents: input.monthlyLivingExpensesCents as MoneyCents,
    qualifyingChildrenUnder17: input.qualifyingChildrenUnder17,
    otherQualifyingDependents: input.otherQualifyingDependents,
    dependentCreditEligibility: input.dependentCreditEligibility,
    residenceZipCode: input.residenceZipCode,
    residenceCounty: input.residenceCounty,
    residenceCity: input.residenceCity,
    workStateCode: input.workStateCode,
    fullYearResidentConfirmed: input.fullYearResidentConfirmed,
    earner1EmploymentClassification: input.earner1EmploymentClassification,
    earner2EmploymentClassification: input.earner2EmploymentClassification,
  };
}

function compareSide(input: TakeHomePaySavingsScenarioInput): TakeHomePayComparisonSide {
  const calculation = calculateTakeHomePay(toCalculatorInput(input));
  if (calculation.status !== "ok") {
    throw new Error(calculation.errors[0]?.message ?? "Comparison inputs cannot be calculated.");
  }
  const unavailableComponents = (Object.keys(componentLabels) as Array<keyof typeof componentLabels>)
    .filter((key) => calculation.value.taxComponentAvailability[key].availability === "UNAVAILABLE")
    .map((key) => componentLabels[key]);
  return { input, result: calculation.value, unavailableComponents };
}

/**
 * Uses the same deterministic engine for both sides. Deliberately exposes only
 * known-tax take-home/savings as comparison totals so incomplete coverage is
 * never presented as an after-all-tax result.
 */
export function calculateTakeHomePayComparison(
  left: TakeHomePaySavingsScenarioInput,
  right: TakeHomePaySavingsScenarioInput,
): TakeHomePayComparison {
  return { left: compareSide(left), right: compareSide(right) };
}

/** Recalculates persisted scenario inputs at comparison time; stored result snapshots are never used. */
export function calculateSavedScenarioComparison(
  scenarios: readonly Pick<SavedScenario, "id" | "name" | "input">[],
): SavedScenarioComparison {
  if (scenarios.length < 2 || scenarios.length > 4) {
    throw new Error("Select between 2 and 4 saved scenarios to compare.");
  }
  if (new Set(scenarios.map((scenario) => scenario.id)).size !== scenarios.length) {
    throw new Error("Each selected scenario must be unique.");
  }
  return {
    scenarios: scenarios.map((scenario) => ({
      id: scenario.id,
      name: scenario.name,
      ...compareSide(scenario.input),
    })),
  };
}