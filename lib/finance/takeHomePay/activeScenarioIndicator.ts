import {
  compareTaxRulesetProvenance,
  type RulesetProvenanceSummary,
} from "@/lib/finance/rulesetVersioning";
import type { SavedScenario, TakeHomePaySavingsScenarioInput } from "@/lib/finance/savedScenarios";
import type { TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";
import {
  EARNER_STATE_SPECIFIC_INPUT_KEYS,
  HOUSEHOLD_STATE_SPECIFIC_INPUT_KEYS,
  type EarnerStateSpecificInputKey,
  type HouseholdStateSpecificInputKey,
  type StateSpecificInputBundle,
  type StateSpecificInputPrimitiveValue,
} from "@/lib/finance/taxInputs";

export type ActiveScenarioIndicatorStatus = "saved" | "unsaved";

export type ActiveScenarioSnapshot = Readonly<{
  scenarioId: string;
  scenarioName: string;
  savedInput: TakeHomePaySavingsScenarioInput;
  savedRuleset: RulesetProvenanceSummary;
}>;

export type ActiveScenarioIndicatorState = Readonly<{
  scenarioId: string;
  scenarioName: string;
  status: ActiveScenarioIndicatorStatus;
  statusLabel: "All changes saved" | "Unsaved changes";
}>;

type CanonicalStateSpecificBundle = Readonly<{
  household: Readonly<Record<string, StateSpecificInputPrimitiveValue>>;
  earners: readonly Readonly<Record<string, StateSpecificInputPrimitiveValue>>[];
  confirmedForTaxYear: number;
}>;

type CanonicalScenarioInput = Readonly<{
  taxYear: number;
  filingStatus: TakeHomePaySavingsScenarioInput["filingStatus"];
  stateCode: string;
  earner1AnnualW2IncomeCents: number;
  earner2AnnualW2IncomeCents: number | null;
  monthlyHousingCents: number;
  monthlyLivingExpensesCents: number;
  expenseBreakdownCents: Readonly<{
    food: number;
    transportation: number;
    utilities: number;
    childcare: number;
    healthcare: number;
    other: number;
  }>;
  qualifyingChildrenUnder17: number | null;
  otherQualifyingDependents: number | null;
  dependentCreditEligibility: NonNullable<TakeHomePaySavingsScenarioInput["dependentCreditEligibility"]>;
  residenceZipCode: string;
  residenceCounty: string;
  residenceCity: string;
  workStateCode: string;
  fullYearResidentConfirmed: boolean | null;
  earner1EmploymentClassification: NonNullable<
    TakeHomePaySavingsScenarioInput["earner1EmploymentClassification"]
  >;
  earner2EmploymentClassification:
    | NonNullable<TakeHomePaySavingsScenarioInput["earner2EmploymentClassification"]>
    | null;
  stateSpecificInputs: CanonicalStateSpecificBundle | null;
}>;

function canonicalizeStateSpecificInputs(
  bundle: StateSpecificInputBundle | undefined,
  fallbackTaxYear: number,
): CanonicalStateSpecificBundle | null {
  if (!bundle) return null;

  const household: Record<string, StateSpecificInputPrimitiveValue> = {};
  for (const key of HOUSEHOLD_STATE_SPECIFIC_INPUT_KEYS) {
    const value = bundle.household?.[key as HouseholdStateSpecificInputKey];
    if (value !== undefined) {
      household[key] = value;
    }
  }

  const normalizedEarners: Record<string, StateSpecificInputPrimitiveValue>[] = [];
  if (Array.isArray(bundle.earners)) {
    for (const earner of bundle.earners) {
      const normalized: Record<string, StateSpecificInputPrimitiveValue> = {};
      for (const key of EARNER_STATE_SPECIFIC_INPUT_KEYS) {
        const value = earner?.[key as EarnerStateSpecificInputKey];
        if (value !== undefined) {
          normalized[key] = value;
        }
      }
      normalizedEarners.push(normalized);
    }
  }

  while (
    normalizedEarners.length > 0 &&
    Object.keys(normalizedEarners[normalizedEarners.length - 1]).length === 0
  ) {
    normalizedEarners.pop();
  }

  const hasHouseholdValues = Object.keys(household).length > 0;
  const hasEarnerValues = normalizedEarners.some((entry) => Object.keys(entry).length > 0);
  if (!hasHouseholdValues && !hasEarnerValues) {
    return null;
  }

  return {
    household,
    earners: normalizedEarners,
    confirmedForTaxYear: bundle.confirmedForTaxYear ?? fallbackTaxYear,
  };
}

/**
 * Produces a deterministic canonical view of persisted scenario inputs so
 * clean/dirty comparisons are unaffected by omitted legacy defaults, JSONB key
 * ordering, whitespace formatting, or non-persisted UI view state (yearly/monthly
 * toggle, expanded sections).
 */
export function canonicalizeScenarioInputForComparison(
  input: TakeHomePaySavingsScenarioInput,
): CanonicalScenarioInput {
  const hasSecondEarner = input.earner2AnnualW2IncomeCents !== null;
  return {
    taxYear: input.taxYear,
    filingStatus: input.filingStatus,
    stateCode: input.stateCode.trim().toUpperCase(),
    earner1AnnualW2IncomeCents: input.earner1AnnualW2IncomeCents,
    earner2AnnualW2IncomeCents: input.earner2AnnualW2IncomeCents,
    monthlyHousingCents: input.monthlyHousingCents,
    monthlyLivingExpensesCents: input.monthlyLivingExpensesCents,
    expenseBreakdownCents: {
      food: input.expenseBreakdownCents.food,
      transportation: input.expenseBreakdownCents.transportation,
      utilities: input.expenseBreakdownCents.utilities,
      childcare: input.expenseBreakdownCents.childcare,
      healthcare: input.expenseBreakdownCents.healthcare,
      other: input.expenseBreakdownCents.other,
    },
    qualifyingChildrenUnder17:
      input.qualifyingChildrenUnder17 === undefined ? null : input.qualifyingChildrenUnder17,
    otherQualifyingDependents:
      input.otherQualifyingDependents === undefined ? null : input.otherQualifyingDependents,
    dependentCreditEligibility: input.dependentCreditEligibility ?? "UNKNOWN",
    residenceZipCode: (input.residenceZipCode ?? "").trim(),
    residenceCounty: (input.residenceCounty ?? "").trim(),
    residenceCity: (input.residenceCity ?? "").trim(),
    workStateCode: (input.workStateCode ?? "").trim().toUpperCase(),
    fullYearResidentConfirmed:
      typeof input.fullYearResidentConfirmed === "boolean"
        ? input.fullYearResidentConfirmed
        : null,
    earner1EmploymentClassification: input.earner1EmploymentClassification ?? "OTHER_OR_UNKNOWN",
    earner2EmploymentClassification: hasSecondEarner
      ? (input.earner2EmploymentClassification ?? "OTHER_OR_UNKNOWN")
      : null,
    stateSpecificInputs: canonicalizeStateSpecificInputs(input.stateSpecificInputs, input.taxYear),
  };
}

export function extractSavedScenarioRulesetIdentity(
  scenario: Pick<SavedScenario, "input" | "calculation">,
): RulesetProvenanceSummary {
  return {
    taxYear: scenario.calculation.taxYear ?? scenario.input.taxYear,
    rulesetId: scenario.calculation.rulesetId,
    rulesetVersion: scenario.calculation.rulesetVersion,
  };
}

export function extractActiveRulesetIdentity(
  ruleset: TakeHomeTaxRuleset | null | undefined,
): RulesetProvenanceSummary | null {
  if (!ruleset) return null;
  return {
    taxYear: ruleset.year,
    rulesetId: ruleset.provenance.rulesetId,
    rulesetVersion: ruleset.provenance.version,
  };
}

export function areRulesetIdentitiesEqual(
  savedRuleset: RulesetProvenanceSummary,
  currentRuleset: RulesetProvenanceSummary | null,
): boolean {
  if (!currentRuleset) return false;
  return compareTaxRulesetProvenance(savedRuleset, currentRuleset).matches;
}

export function areSavedScenarioInputsEqual(
  savedInput: TakeHomePaySavingsScenarioInput,
  currentInput: TakeHomePaySavingsScenarioInput | null,
): boolean {
  if (!currentInput) return false;
  return (
    JSON.stringify(canonicalizeScenarioInputForComparison(savedInput)) ===
    JSON.stringify(canonicalizeScenarioInputForComparison(currentInput))
  );
}

/**
 * Derives the Active Saved Scenario Indicator display state directly from the
 * existing active scenario binding, current persisted calculator input, and
 * currently evaluated tax ruleset identity.
 * Returns `null` when no active scenario is loaded.
 */
export function deriveActiveScenarioIndicator(
  activeScenario: ActiveScenarioSnapshot | null,
  currentInput: TakeHomePaySavingsScenarioInput | null,
  currentRuleset: RulesetProvenanceSummary | null,
): ActiveScenarioIndicatorState | null {
  if (!activeScenario) return null;
  const isClean =
    areSavedScenarioInputsEqual(activeScenario.savedInput, currentInput) &&
    areRulesetIdentitiesEqual(activeScenario.savedRuleset, currentRuleset);
  return {
    scenarioId: activeScenario.scenarioId,
    scenarioName: activeScenario.scenarioName,
    status: isClean ? "saved" : "unsaved",
    statusLabel: isClean ? "All changes saved" : "Unsaved changes",
  };
}
