import { TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET } from "./rulesets/taxYear2026";
import type { TakeHomeTaxRuleset } from "./types";

const TAKE_HOME_PAY_RULESETS: ReadonlyMap<number, TakeHomeTaxRuleset> = new Map([
  [TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET.year, TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET],
]);

export function getTakeHomePayRuleset(taxYear: number): TakeHomeTaxRuleset | null {
  return TAKE_HOME_PAY_RULESETS.get(taxYear) ?? null;
}

export const SUPPORTED_TAKE_HOME_PAY_TAX_YEARS = [...TAKE_HOME_PAY_RULESETS.keys()] as const;