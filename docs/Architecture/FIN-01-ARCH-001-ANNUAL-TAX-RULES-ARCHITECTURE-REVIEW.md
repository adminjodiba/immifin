# FIN-01-ARCH-001 — Annual Tax Rules Maintainability Review & Architecture Specification

**Task ID:** `FIN-01-ARCH-001`  
**Date:** 2026-11-30  
**Status:** Review Completed — **2 Pre-Activation Architectural Gaps Identified (Founder Approval Required Before State-Rule Externalization)**  
**Repository / Branch:** `C:\Projects\immifin` on `feature/finance-calculator-1-tax-engine-2026`  
**Scope:** As-built architecture audit of IMMIFIN's 2026 Finance Tax Engine, `CanonicalTaxRuleset` storage/Admin Console, and Saved Scenarios against the six mandatory `FIN-01-ARCH-001` pre-production maintainability criteria. Non-authorizing: performs zero database mutations, zero runtime state-income-tax activation, and zero speculative refactoring of the 51 provisional state rules.

---

## 1. Executive Verdict

| Scope | Overall Status | Summary |
| --- | --- | --- |
| **Federal Income Tax & Employee Payroll (`CanonicalTaxRuleset` v1)** | **PASS** | Parameters are cleanly separated into immutable, SHA-256-verified JSON packets managed via `/admin/tax-rules` and PostgreSQL immutability triggers (`025`–`028`). |
| **Provisional State Income Tax (`standardW2StateRules2026.ts` / `standardW2EstimationProfile2026.ts`)** | **PARTIAL — ACTION REQUIRED BEFORE PRODUCTION ACTIVATION** | All 42 taxing states' 2026 CPI-indexed parameters are hardcoded inline in TypeScript rather than stored in immutable annual ruleset packets. |
| **Saved Scenarios Ruleset Pinning (`savedScenarioService.ts`)** | **PARTIAL — ACTION REQUIRED BEFORE MULTI-YEAR / STATE ACTIVATION** | Database migration `025` added `calculator_saved_scenarios.tax_ruleset_id` FK (`ON DELETE RESTRICT`), but `lib/finance/savedScenarioService.ts` does not yet persist or read `tax_ruleset_id`. |

**Mandatory Production Gate Decision:**  
`FIN-01-ARCH-001` is **documented and audited**, with Criterion #3 remediated in code (`2c2c8da`), **but remains a pre-release remediation gate** until:
1. Founder approves the additive `CanonicalTaxRuleset` v2 state-parameter externalization design (Section 4) and it is implemented for activated states, and
2. `lib/finance/savedScenarioService.ts` (and its RPC payload) is wired to persist and return `tax_ruleset_id` and ruleset version metadata.

---

## 2. Six-Point Mandatory Maintainability Audit (As-Built Evidence)

### Criterion 1 — Annual monetary parameters are separated from reusable calculation logic
- **Federal & Employee Payroll:** **PASS**
  - `lib/finance/taxRules/types.ts` defines `CanonicalTaxRuleset` (`schemaVersion: 1`) holding brackets, standard deductions, Social Security wage base, Medicare/Additional Medicare thresholds, dependent credit rules, and state payroll rules (`CA` SDI/PFL) purely as serializable data.
  - `lib/finance/taxRules/toTakeHomePayRuleset.ts` adapts the canonical packet into the runtime evaluator without embedding annual numbers in evaluation logic.
- **State Income Tax (51 Jurisdictions):** **GAP (Action Required)**
  - `lib/finance/taxEngine2026/standardW2EstimationProfile2026.ts` (lines 158–332) and `lib/finance/taxEngine2026/standardW2StateRules2026.ts` embed 2026 dollar thresholds, standard deductions, exemption amounts, phaseout ceilings, and bracket tables inline inside TypeScript functions.
  - `CanonicalTaxRuleset.supportedStateWageTaxTreatments` (`lib/finance/taxRules/types.ts`) currently only represents `"none"` zero-tax states, not taxing-state annual schedules.

### Criterion 2 — Tax-year-specific rulesets are immutable
- **Status:** **PASS**
  - **PostgreSQL enforcement:** `supabase/migrations/20261102090000_025_finance_tax_rulesets.sql` installs `prevent_finance_tax_ruleset_mutation()` (`BEFORE UPDATE OR DELETE` trigger on `finance_tax_rulesets`) rejecting any payload mutation or deletion once a ruleset is `published` or `archived`.
  - **Cryptographic integrity:** `lib/finance/taxRules/taxRulesetService.ts` verifies deterministic `canonical_sha256` hashes on import, validation, and publication, and records append-only audit rows in `finance_tax_ruleset_audit_events`.
  - **Runtime integrity:** Embedded fallback rulesets (`lib/finance/takeHomePay/rulesets/taxYear2026.ts`) are `as const` immutable structures, and `publishedTrustedTaxAuthorization.ts` refuses runtime authorization unless the published payload hash and reviewer attestation boundary match.

### Criterion 3 — Tax-year selection is correct and cannot silently select another year's parameters
- **Status:** **PASS (Remediated in `FIN-01-TAX-014` / `FIN-01-ARCH-001`)**
  - **Runtime & DB layer:** `getTakeHomePayRuleset(taxYear)` (`lib/finance/takeHomePay/rulesets/index.ts`) returns `null` for unsupported years; DB RPC `resolve_published_finance_tax_ruleset(p_calculator_key, p_tax_year)` filters strictly by `tax_year`.
  - **Defect identified & fixed (commit `2c2c8da`):**
    1. `estimateOrdinaryFederalIncomeTax2026Cents` in `lib/finance/taxEngine2026/standardW2StateRules2026.ts` previously fell back via `?? TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET` when `getTakeHomePayRuleset(input.taxYear)` returned `null`. Replaced with an explicit fail-closed `throw` for unsupported tax years.
    2. `estimateStandardW2StateIncomeTax2026` in `lib/finance/taxEngine2026/standardW2EstimationProfile2026.ts` now explicitly rejects `input.taxYear !== 2026` before running any state rule, returning `unavailable(..., ["taxYear"])`.
  - **Verification:** Covered by unit test `enforces strict tax-year isolation and never silently falls back to 2026 rules (FIN-01-ARCH-001)` in `lib/finance/taxEngine2026/standardW2StateRules2026.test.ts`.

### Criterion 4 — Existing Admin Console import, validation, and publication workflows remain compatible
- **Status:** **PASS (with additive v2 compatibility contract)**
  - `/admin/tax-rules` and `lib/finance/taxRules/taxRulesetService.ts` validate `schemaVersion: 1` payloads via `validateCanonicalTaxRuleset`, enforce `IMMIFIN_WRITE_FREEZE`, and publish immutably via Supabase RPCs.
  - All `FIN-01-TAX-014` research/audit updates kept `schemaVersion: 1` untouched, preserving 100% Admin Console compatibility.
  - Any future `schemaVersion: 2` state-parameter extension MUST use additive optional properties so `schemaVersion: 1` rulesets remain readable, auditable, and resolvable indefinitely.

### Criterion 5 — Saved scenarios preserve and resolve their referenced ruleset versions
- **Status:** **PARTIAL — GAP IDENTIFIED**
  - **Database layer (`PASS`):** Migration `025` (`20261102090000_025_finance_tax_rulesets.sql`) added `calculator_saved_scenarios.tax_ruleset_id uuid REFERENCES finance_tax_rulesets(id) ON DELETE RESTRICT` plus a backfill migration/RPC.
  - **Application service layer (`GAP`):** `lib/finance/savedScenarioService.ts`:
    - `listSavedScenarios` (line 34) selects only `id,name,input,calculation,created_at` (omits `tax_ruleset_id`).
    - `createSavedScenario` (lines 52–60) calls `create_calculator_saved_scenario` without passing `p_tax_ruleset_id`.
    - `SavedScenario` (`lib/finance/savedScenarios.ts`) does not expose `taxRulesetId`, `taxYear`, or `rulesetVersion` for audit/reproducibility display when a user opens a 2026 scenario during 2027.
  - **Required remediation (pre-activation):** Extend `create_calculator_saved_scenario` (backward-compatible optional/defaulted `p_tax_ruleset_id`), pass the active resolved ruleset ID from Calculator #1's save route, and project `tax_ruleset_id` + ruleset version metadata on `SavedScenario` reads.

### Criterion 6 — A 2027 ruleset can be manually prepared without unnecessary calculation-code changes
- **Federal & Employee Payroll:** **PASS**
  - A 2027 federal + payroll packet can be authored directly as a JSON payload matching `CanonicalTaxRuleset` and imported/validated/published via `/admin/tax-rules` with zero changes to federal bracket, FICA, or credit calculation math.
- **State Income Tax:** **GAP (Action Required)**
  - Preparing 2027 state income tax parameters currently requires modifying hardcoded TypeScript constants across `standardW2StateRules2026.ts` and `standardW2EstimationProfile2026.ts` (42 taxing jurisdictions).

---

## 3. Summary Audit Matrix

| # | Criterion | Federal / Payroll | State Income Tax | Saved Scenarios | Overall |
| --- | --- | --- | --- | --- | --- |
| 1 | Parameter vs logic separation | PASS | **GAP** | N/A | **PARTIAL** |
| 2 | Immutability of tax-year rulesets | PASS | PASS (provisional code-frozen) | PASS (FK `ON DELETE RESTRICT`) | **PASS** |
| 3 | Strict tax-year selection (no silent fallback) | PASS | **PASS (fixed `2c2c8da`)** | N/A | **PASS** |
| 4 | Admin Console workflow compatibility | PASS | PASS (additive v2 required) | N/A | **PASS** |
| 5 | Saved scenarios preserve/resolve ruleset versions | PASS (DB FK) | N/A | **GAP (`savedScenarioService.ts`)** | **PARTIAL** |
| 6 | 2027 preparation without calculation-code changes | PASS | **GAP** | N/A | **PARTIAL** |

---

## 4. Proposed Target Architecture (`CanonicalTaxRuleset` v2 Additive Extension)

> **Approval Boundary:** Per `AGENTS.md` §§1, 3, and 16, this section is an **architecture specification for Founder approval**. No refactoring of the 51 state rules or database schema changes are implemented until explicitly authorized.

### 4.1 Additive Schema Design (`schemaVersion: 2`)
Keep `CanonicalTaxRulesetV1` (`schemaVersion: 1`) unchanged and introduce an additive union (`CanonicalTaxRuleset = CanonicalTaxRulesetV1 | CanonicalTaxRulesetV2`) where `v2` adds:

```ts
export interface AnnualStateIncomeTaxParameterPacket {
  readonly stateCode: StateOrDistrictCode;
  readonly taxYear: number;
  readonly authorityStatus: "NO_STATE_INCOME_TAX" | "BOUNDED_FULL_LIABILITY" | "BOUNDED_TAX_BEFORE_CREDITS";
  readonly reviewerAttested: boolean;
  readonly evidencePacketSha256: string;
  readonly rateModel:
    | { readonly kind: "none" }
    | { readonly kind: "flat"; readonly rateBasisPoints: number }
    | { readonly kind: "marginal"; readonly schedules: Record<FilingStatus, readonly PublishedBracketRow[]> };
  readonly standardDeduction?: Record<FilingStatus, number>;
  readonly personalExemption?: {
    readonly selfCents: number;
    readonly spouseCents: number;
    readonly dependentCents: number;
    readonly phaseout?: PhaseoutBandConfig;
  };
  readonly surtaxes?: readonly {
    readonly id: string;
    readonly thresholdByStatusCents: Record<FilingStatus, number>;
    readonly rateBasisPoints: number;
  }[];
  readonly federalTaxDeduction?: {
    readonly capByStatusCents: Record<FilingStatus, number | null>;
    readonly agiTiers?: readonly { readonly maxAgiCents: number | null; readonly percentBasisPoints: number }[];
  };
  readonly stateSpecificParameters?: Readonly<Record<string, number | string | boolean>>;
}
```

### 4.2 Separation Principle
- **Data (Annual JSON Ruleset Packet, per tax year):** All CPI-indexed brackets, published base taxes, standard deductions, exemption amounts, phaseout bounds, surtax thresholds (e.g. `MA` `$1,107,750`, `ME` `$1M/$750k/$1.5M`), and `evidencePacketSha256`.
- **Reusable Logic (Stateless TypeScript Evaluators):** Structural statutory formulas (marginal bracket lookup, linear/step phaseout evaluators, surtax add-on, `NY` §601(d) recapture math, `CT` Tables A–E pipeline, `WI` sliding-scale math, fail-closed missing-fact guards such as `SC` dependent exemption).
- **2027 Annual Rollover Workflow:** Copy the 2026 JSON ruleset → update only changed 2027 statutory/CPI numbers & `evidencePacketSha256` → import into `/admin/tax-rules` → run automated validation & independent benchmark fixtures → obtain reviewer attestation → publish immutably with zero calculation-code edits for routine inflation indexing.

### 4.3 Saved Scenario Pinning Remediation (`savedScenarioService.ts`)
1. Add optional `p_tax_ruleset_id uuid DEFAULT NULL` to `create_calculator_saved_scenario` (backward-compatible DB migration, separate DEV/PROD apply authorization required).
2. Pass the active resolved `taxRulesetId` from `/api/finance/saved-scenarios` when creating a scenario.
3. Return `taxRulesetId`, `taxYear`, and `rulesetVersion` on `listSavedScenarios` and `createSavedScenario` so saved scenarios always surface the exact ruleset snapshot under which they were computed.

---

## 5. Required Approvals & Next Steps

1. **Founder Architecture Approval:** Approve the additive `CanonicalTaxRuleset` v2 state-parameter externalization contract and `savedScenarioService.ts` `tax_ruleset_id` wiring before implementation.
2. **External Tax Reviewer Attestation:** State rules remain `reviewerAttested: false` and `runtimeAuthorization: "NOT_AUTHORIZED"` until independently attested and explicitly activated.
3. **Parallel Gate (`FIN-01-LEGAL-001`):** Tracked separately in `docs/FIN-01-LEGAL-001-FINANCE-DISCLAIMER-AND-TERMS-ACCEPTANCE.md`.
