# FIN-01-ARCH-001 — Annual Tax Rules Maintainability Review

**Status:** Architecture review completed (`2026-11-30`); **2 pre-activation remediation gaps documented** (mandatory before production release of state-income-tax rules).  
**Registered:** 2026-11-26.  
**Authoritative Review Specification:** [`docs/architecture/FIN-01-ARCH-001-ANNUAL-TAX-RULES-ARCHITECTURE-REVIEW.md`](../../../../docs/architecture/FIN-01-ARCH-001-ANNUAL-TAX-RULES-ARCHITECTURE-REVIEW.md)  
**Scope:** As-built audit and target architecture specification. Does not authorize calculation publication, reviewer approval, runtime state-income-tax activation, database writes, or unapproved architectural refactoring.

## Six-Point Review Summary (2026-11-30)

1. **Parameter vs logic separation:** **PASS** for Federal/Payroll (`CanonicalTaxRuleset` v1); **GAP** for provisional State Income Tax (`standardW2StateRules2026.ts` / `standardW2EstimationProfile2026.ts` inline 2026 constants).
2. **Immutability of tax-year rulesets:** **PASS** (`prevent_finance_tax_ruleset_mutation()` DB trigger in migration `025` + `canonical_sha256` verification in `taxRulesetService.ts`).
3. **Strict tax-year selection (no silent fallback):** **PASS (remediated in commit `2c2c8da`)** — removed silent 2026 federal ruleset fallback in `standardW2StateRules2026.ts` and added explicit fail-closed `input.taxYear !== 2026` guard in `standardW2EstimationProfile2026.ts` with regression test coverage.
4. **Admin Console import, validation, and publication compatibility:** **PASS** for `schemaVersion: 1`; proposed `schemaVersion: 2` state-parameter extension must remain strictly additive.
5. **Saved scenarios preserve and resolve referenced ruleset versions:** **PARTIAL (GAP)** — migration `025` added `calculator_saved_scenarios.tax_ruleset_id` FK (`ON DELETE RESTRICT`), but `lib/finance/savedScenarioService.ts` does not yet persist or read `tax_ruleset_id`.
6. **2027 ruleset preparation without unnecessary calculation-code changes:** **PASS** for Federal/Payroll; **GAP** for State Income Tax pending Founder-approved `CanonicalTaxRuleset` v2 state-parameter externalization.

## Related Mandatory Production Gate

`FIN-01-LEGAL-001` is specified separately in [`docs/FIN-01-LEGAL-001-FINANCE-DISCLAIMER-AND-TERMS-ACCEPTANCE.md`](../../../../docs/FIN-01-LEGAL-001-FINANCE-DISCLAIMER-AND-TERMS-ACCEPTANCE.md) with its domain contract in `lib/finance/legal/financeDisclaimer.ts`. Both gates remain mandatory before production release.
