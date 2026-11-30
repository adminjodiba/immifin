# FIN-01-ARCH-001 — Annual Tax Rules Maintainability Review

**Status:** Deferred and mandatory before production release.  
**Registered:** 2026-11-26.  
**Scope:** Registration only. This record does not authorize calculation publication, evidence binding, reviewer approval, runtime activation, database writes, or architectural refactoring.

## Required pre-production review

Before any production release of annual state-income-tax rules, the review must verify:

1. Annual monetary parameters are separated from reusable calculation logic.
2. Tax-year-specific rulesets are immutable.
3. Tax-year selection is correct and cannot silently select another year's parameters.
4. Existing Admin Console import, validation, and publication workflows remain compatible.
5. Saved scenarios preserve and resolve their referenced ruleset versions.
6. A 2027 ruleset can be manually prepared without unnecessary calculation-code changes.

## Related deferred production gate

`FIN-01-LEGAL-001` remains separately deferred and mandatory before production. Neither gate is satisfied by this research checkpoint.