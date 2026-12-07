import { AuthError } from "@/lib/auth/errors";
import {
  calculateScenarioTakeHomePay,
  verifySavedScenarioRulesetMatch,
  type BoundTaxRulesetForScenario,
  type SavedScenario,
  type TakeHomePaySavingsScenarioCalculation,
  type TakeHomePaySavingsScenarioInput,
} from "@/lib/finance/savedScenarios";
import { getEmbeddedTakeHomePayRulesetByProvenance } from "./rulesets";
import type { TakeHomePayBreakdown, TakeHomeTaxRuleset } from "./types";

import type { TrustedTaxAuthorizationProvider } from "./trustedRuntimeTaxEngine";

export type TakeHomePayComparisonSide = {
  readonly input: TakeHomePaySavingsScenarioInput;
  readonly result: TakeHomePayBreakdown;
  readonly unavailableComponents: readonly string[];
  readonly rulesetId: string;
  readonly rulesetVersion: string;
};

export type TakeHomePayComparison = {
  readonly left: TakeHomePayComparisonSide;
  readonly right: TakeHomePayComparisonSide;
};

export type SavedScenarioComparisonSide = TakeHomePayComparisonSide & {
  readonly id: string;
  readonly name: string;
  readonly taxRulesetId: string | null;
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

function compareSide(
  input: TakeHomePaySavingsScenarioInput,
  rulesetOverride?: TakeHomeTaxRuleset,
  provider?: TrustedTaxAuthorizationProvider,
): TakeHomePayComparisonSide {
  const calculation = calculateScenarioTakeHomePay(input, rulesetOverride, provider);
  if (calculation.status !== "ok") {
    throw new Error(calculation.errors[0]?.message ?? "Comparison inputs cannot be calculated.");
  }
  const unavailableComponents = (Object.keys(componentLabels) as Array<keyof typeof componentLabels>)
    .filter((key) => calculation.value.taxComponentAvailability[key].availability === "UNAVAILABLE")
    .map((key) => componentLabels[key]);
  return {
    input,
    result: calculation.value,
    unavailableComponents,
    rulesetId: calculation.metadata.ruleset.rulesetId,
    rulesetVersion: calculation.metadata.ruleset.version,
  };
}

/**
 * Uses the same deterministic engine for both sides. Deliberately exposes only
 * known-tax take-home/savings as comparison totals so incomplete coverage is
 * never presented as an after-all-tax result.
 */
export function calculateTakeHomePayComparison(
  left: TakeHomePaySavingsScenarioInput,
  right: TakeHomePaySavingsScenarioInput,
  bindings?: readonly [BoundTaxRulesetForScenario | null, BoundTaxRulesetForScenario | null],
): TakeHomePayComparison {
  return {
    left: compareSide(left, bindings?.[0]?.ruleset, bindings?.[0]?.authorizationProvider),
    right: compareSide(right, bindings?.[1]?.ruleset, bindings?.[1]?.authorizationProvider),
  };
}

/**
 * Recalculates persisted scenario inputs at comparison time; stored result
 * snapshots are never used. Fails closed whenever:
 * 1. A scenario carries a non-null `taxRulesetId` whose historical ruleset was
 *    not supplied in `rulesetsByScenarioId`, or
 * 2. The evaluated ruleset's `rulesetId` / `rulesetVersion` does not match the
 *    scenario's recorded `calculation` provenance (preventing silent
 *    recalculation of historical or legacy scenarios under a different ruleset).
 */
export function calculateSavedScenarioComparison(
  scenarios: readonly (Pick<SavedScenario, "id" | "name" | "input"> & {
    readonly taxRulesetId?: string | null;
    readonly calculation?: Pick<TakeHomePaySavingsScenarioCalculation, "rulesetId" | "rulesetVersion" | "taxYear">;
  })[],
  rulesetsByScenarioId?: ReadonlyMap<string, TakeHomeTaxRuleset>,
  providersByScenarioId?: ReadonlyMap<string, TrustedTaxAuthorizationProvider>,
): SavedScenarioComparison {
  if (scenarios.length < 2 || scenarios.length > 4) {
    throw new Error("Select between 2 and 4 saved scenarios to compare.");
  }
  if (new Set(scenarios.map((scenario) => scenario.id)).size !== scenarios.length) {
    throw new Error("Each selected scenario must be unique.");
  }
  return {
    scenarios: scenarios.map((scenario) => {
      let resolvedRuleset = rulesetsByScenarioId?.get(scenario.id);
      if (scenario.taxRulesetId && !resolvedRuleset) {
        throw new AuthError(
          `Saved scenario "${scenario.name}" is bound to historical tax ruleset ${scenario.taxRulesetId}, which is unavailable. Refusing to recalculate under a different ruleset.`,
          409,
        );
      }
      if (!scenario.taxRulesetId && !resolvedRuleset && scenario.calculation) {
        const embeddedMatch = getEmbeddedTakeHomePayRulesetByProvenance(
          scenario.input.taxYear,
          scenario.calculation.rulesetId,
          scenario.calculation.rulesetVersion,
        );
        if (!embeddedMatch) {
          throw new AuthError(
            `Saved scenario "${scenario.name}" is bound to tax ruleset ${scenario.calculation.rulesetId} (${scenario.calculation.rulesetVersion}), which is unavailable. Refusing to silently recalculate under a different ruleset.`,
            409,
          );
        }
        resolvedRuleset = embeddedMatch;
      }
      const side = compareSide(scenario.input, resolvedRuleset, providersByScenarioId?.get(scenario.id));
      if (scenario.calculation) {
        const match = verifySavedScenarioRulesetMatch(
          { name: scenario.name, input: scenario.input, calculation: scenario.calculation },
          { rulesetId: side.rulesetId, rulesetVersion: side.rulesetVersion },
        );
        if (!match.ok) {
          throw new AuthError(match.error, 409);
        }
      }
      return {
        id: scenario.id,
        name: scenario.name,
        taxRulesetId: scenario.taxRulesetId ?? null,
        ...side,
      };
    }),
  };
}
