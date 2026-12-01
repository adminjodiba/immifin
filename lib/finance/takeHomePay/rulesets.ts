import {
  TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
  TAX_YEAR_2026_RULESET,
} from "./rulesets/taxYear2026";
import type { TakeHomeTaxRuleset } from "./types";

const TAKE_HOME_PAY_RULESETS: ReadonlyMap<number, TakeHomeTaxRuleset> = new Map([
  [TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET.year, TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET],
]);

const EMBEDDED_HISTORICAL_TAKE_HOME_PAY_RULESETS: readonly TakeHomeTaxRuleset[] = [
  TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
  TAX_YEAR_2026_RULESET,
];

export function getTakeHomePayRuleset(taxYear: number): TakeHomeTaxRuleset | null {
  return TAKE_HOME_PAY_RULESETS.get(taxYear) ?? null;
}

/**
 * Resolves an immutable embedded historical ruleset strictly by exact
 * `(taxYear, rulesetId, rulesetVersion)` provenance match. Returns `null` on
 * any mismatch so callers fail closed instead of silently substituting another
 * ruleset version.
 */
export function getEmbeddedTakeHomePayRulesetByProvenance(
  taxYear: number,
  rulesetId: string,
  rulesetVersion: string,
): TakeHomeTaxRuleset | null {
  return (
    EMBEDDED_HISTORICAL_TAKE_HOME_PAY_RULESETS.find(
      (ruleset) =>
        ruleset.year === taxYear &&
        ruleset.provenance.rulesetId === rulesetId &&
        ruleset.provenance.version === rulesetVersion,
    ) ?? null
  );
}

export const SUPPORTED_TAKE_HOME_PAY_TAX_YEARS = [...TAKE_HOME_PAY_RULESETS.keys()] as const;