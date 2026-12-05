# FIN-01-ARCH-001 — Annual Tax Rules Maintainability Review & Architecture Specification

**Task ID:** `FIN-01-ARCH-001`  
**Date:** 2026-12-01  
**Status:** Implemented & DEV-Validated — **`CanonicalTaxRuleset` v2 Complete Lifecycle (Admin Preview/Import/Verification/Publication/Runtime Resolution), All 51/51 Externalized Annual State Parameter Packets, Reusable Annual Evaluator Connected Behind Double Fail-Closed Authorization Gate, Version-Aware Saved Scenario Load & Save (`b7c13eb`–`2f73521`), and Migrations `029` & `031` Applied, Registered & Validated in DEV (`vnhnagsuhisymougtoxs`); PROD Migration & State Runtime Activation (`0/51`) Remain Separately Gated**  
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
- **Status:** **PASS (Extended to Embedded Rulesets in `FIN-01-TAX-015C.4`)**
  - **PostgreSQL enforcement:** `supabase/migrations/20261102090000_025_finance_tax_rulesets.sql` installs `prevent_finance_tax_ruleset_mutation()` (`BEFORE UPDATE OR DELETE` trigger on `finance_tax_rulesets`) rejecting any payload mutation or deletion once a ruleset is `published` or `archived`.
  - **Cryptographic integrity:** `lib/finance/taxRules/taxRulesetService.ts` verifies deterministic `canonical_sha256` hashes on import, validation, and publication, and records append-only audit rows in `finance_tax_ruleset_audit_events`.
  - **Embedded ruleset immutability (Mandatory Rule — `FIN-01-TAX-015C.4`):** Immutability applies **equally to embedded application rulesets** (`lib/finance/takeHomePay/rulesets/taxYear2026.ts`) once exposed to users or referenced by any saved scenario (such as `2026.1` `us-federal-w2-2026-v1` and `2026.2` `us-federal-w2-2026-v2-dependent-credits`). An exposed or scenario-referenced embedded ruleset's payload and provenance MUST NEVER be edited in place; any new or revised parameter (such as federal EITC completed-phaseout thresholds) MUST be introduced only on a newly identified candidate version (e.g., `2026.3` / `us-federal-w2-2026-v3-eitc-candidate`) prepared under the annual ruleset lifecycle. Evaluators MUST consume an explicitly bound, tax-year-compatible ruleset context and MUST NEVER fall back statically to the latest embedded ruleset or accept detached threshold overrides that bypass immutable ruleset provenance.
  - **Runtime integrity:** `publishedTrustedTaxAuthorization.ts` refuses runtime authorization unless the published payload hash and reviewer attestation boundary match.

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

## 5. Implementation Update (2026-11-30) & Reconciled Migration Inventory

### 5.1 Completed Local Implementation (`feature/finance-calculator-1-tax-engine-2026`)
1. **51 / 51 Annual State Parameter Externalization:**
   - Reusable, year-agnostic stateless evaluator in `lib/finance/taxEngine2026/annualStateTaxEvaluator.ts` (zero hardcoded 2026 annual monetary parameters).
   - Independently maintainable serializable data packets for all **51 jurisdictions** (9 no-tax + 42 taxing states) in `lib/finance/taxEngine2026/provisionalStateParameterPackets2026.ts`, every packet carrying `runtimeAuthorization: "NOT_AUTHORIZED"`, `reviewerAttested: false`, and exact `registry.json` SHA-256 hashes (`WI: null`).
   - Verified exact-cent parity against `estimateStandardW2StateIncomeTax2026` across all 51 jurisdictions (297+ parity scenarios including phaseouts, sliding scales, recaptures, surtaxes, federal-tax deductions, multi-earner splits, dependent filers, and `SC` fail-closed dependent guard) and full 51-jurisdiction synthetic 2027 `CanonicalTaxRulesetV2` rollover with zero calculation-code changes (`lib/finance/taxEngine2026/annualStateTaxEvaluator.test.ts`).
2. **Fail-Closed Saved Scenario Ruleset Binding:**
   - `lib/finance/savedScenarioService.ts` (`resolveSavedScenarioBoundRuleset`), `lib/finance/takeHomePay/comparison.ts` (`calculateSavedScenarioComparison`), `lib/finance/takeHomePay/rulesets.ts` (`getEmbeddedTakeHomePayRulesetByProvenance`), `lib/finance/savedScenarios.ts` (`verifySavedScenarioRulesetMatch`, `validateSavedScenarioForActiveLoad`), and `components/finance/TakeHomePaySavedScenarios.tsx` fail closed rather than silently recalculating historical or legacy scenarios under a different ruleset.
   - Existing legacy scenarios (`tax_ruleset_id IS NULL`) are preserved untouched and evaluated strictly under their exact recorded embedded ruleset provenance (`2026.1` or `2026.2`).
   - Migration `029` (`supabase/migrations/20261130090000_029_saved_scenario_tax_ruleset_binding.sql`) enforces immutability once bound, verifies `status = 'published'`, `tax_year`, `canonical_ruleset_id`, `version`, and `canonical_sha256`, and preserves existing rows without `NOT NULL` alteration. **Not executed in DEV or Production.**

### 5.2 Reconciled Migration Inventory (`supabase/migrations/` vs. Verified DEV History `vnhnagsuhisymougtoxs`, Updated 2026-12-01)

Verified against DEV Supabase (`immifin Dev`, ref `vnhnagsuhisymougtoxs`). Production (`pmkxbxrejvybagqcysdv`) was NOT modified.

| Migration Range | Local Repository (`31` files) | DEV Applied (`29` applied) | Status & Governance Action |
| --- | --- | --- | --- |
| `001` – `021` (`20250625120000` – `20260919160000`) | 21 files | **APPLIED (21/21)** | Matched in DEV; not reapplied. |
| `022` – `023` (`20261005120000` – `20261005130000`) | 2 files (`notification_recipient_delivery_tracking`, `notification_original_delivery_attempt_claim`) | **NOT APPLIED IN DEV (0/2)** | Non-Finance Notification Delivery Tracking migrations; untouched per Founder Decision 2. |
| `024` – `028` (`20261101090000` – `20261105090000`) | 5 files (`calculator_saved_scenarios`, `finance_tax_rulesets`, `published_resolver`, `source_verification_gate`, `admin_read_contract`) | **APPLIED (5/5)** | Finance foundation already present in DEV; not reapplied. |
| `029` (`20261130090000_029_saved_scenario_tax_ruleset_binding.sql`) | 1 file (non-destructive 6/7-arg overload + `CREATE OR REPLACE TRIGGER`) | **APPLIED & VALIDATED IN DEV (2026-12-01)** | Preserved all 5 existing saved scenarios (2 bound, 3 legacy unbound); validated immutable bound `tax_ruleset_id`, non-published/mismatch rejections, and `schema_version = 2` V2 ruleset import/publish/resolve/bind in rolled-back DEV checks. **PROD apply separately gated.** |
| `030` (`20261130100000_030_finance_legal_acceptances.sql`) | 1 file | **APPLIED & VALIDATED IN DEV (2026-12-01)** | Validated persistence, idempotency, immutable `UPDATE` rejection, version-based reacceptance, user isolation, RLS enabled, `service_role`-only grants, and Supabase security advisors. **PROD apply separately gated.** |
| `031` (`20261201090000_031_saved_scenario_version_updates.sql`) | 1 file (stable `logical_scenario_id`, `revision_number`, internal `calculator_saved_scenario_revisions`, atomic `replace_calculator_saved_scenario` & privacy-purge RPCs) | **APPLIED, REGISTERED & VALIDATED IN DEV (2026-12-01)** | Executed verbatim in DEV SQL Editor and registered via `npx supabase migration repair --status applied 20261201090000`. Preserved all 5 existing rows (`logical_scenario_id = id`, `revision_number = 1`, original `created_at` and `tax_ruleset_id` intact; note `updated_at` bumped once to `2026-12-02T04:20:41.264525Z` by `024`'s `set_updated_at` trigger during `logical_scenario_id` backfill). `10/10` self-rolling-back transactional Postgres tests PASS (`5/5` Pro & `20/20` Power max-limit replacements, repeated revision chain including legacy unbound, optimistic concurrency `409`, ownership isolation, `029` immutability untouched, `ON DELETE CASCADE` + privacy purge compatibility, `0` new security warnings). **PROD apply separately gated.** |

### 5.3 2026-12-01 Runtime & Lifecycle Wiring Update
- `toTakeHomePayTaxRuleset` (`lib/finance/taxRules/toTakeHomePayRuleset.ts`) and `TakeHomeTaxRuleset` (`lib/finance/takeHomePay/types.ts`) now preserve `stateIncomeTaxRulesets` on `CanonicalTaxRuleset` v2 while keeping v1 100% backward-compatible.
- `evaluateTrustedRuntimeTaxComponents` (`lib/finance/takeHomePay/trustedRuntimeTaxEngine.ts`) and `calculateTakeHomePay` (`lib/finance/takeHomePay/calculate.ts`) now connect to `evaluateAnnualStateIncomeTaxFromPacket` (`lib/finance/taxEngine2026/annualStateTaxEvaluator.ts`) behind a **double fail-closed authorization gate** (requiring BOTH server-owned `TrustedTaxAuthorizationProvider` attestation AND V2 packet `runtimeAuthorization === "AUTHORIZED"` + `reviewerAttested === true` + matching `evidencePacketSha256` + matching `taxYear`), while preventing 2026 CA SDI/PFL leakage into non-2026 years. Runtime state income tax activation remains **`0 / 51`**.
- Verified end-to-end in `lib/finance/taxRules/canonicalV2Lifecycle.test.ts` (full 51-jurisdiction V2 JSON upload preview within 1 MiB limit, candidate import preparation, evidence contract, runtime resolution, fail-closed default & partial gates, and double-authorized 2026 / synthetic 2027 rollover).

### 5.4 Version-Aware Saved Scenario Load & Save — **CLOSED (DEV Accepted 2026-12-02)** (`b7c13eb`, `b3416df`, `415e43b`, `2f73521`, `dd6894e`, `4172cd6`, `7d80a58`)
- **Load Saved Scenario (`FinanceRulesetUpdateLoadDialog.tsx`, `lib/finance/rulesetVersioning.ts`, `GET /api/finance/take-home-pay-savings/scenarios/[scenarioId]`):** Matching ruleset versions load immediately without a popup; mismatched versions open the centered DS 2.0 **"Tax Rules Have Been Updated"** modal with customer-friendly tax year/version labels and three unselected-by-default radio options: (1) **Use Original Tax Rules** (verified historical ruleset via `resolveSavedScenarioBoundRuleset` / `getEmbeddedTakeHomePayRulesetByProvenance`, with Historical Tax Rules View banner and Switch to Latest Tax Rules), (2) **Recalculate Using Latest Tax Rules** (retains the **Save Updated Scenario** popup if saved later), and (3) **Recalculate & Save Using Latest Tax Rules** (primary button dynamically labeled **`Recalculate & Save`**, executing atomic server-authoritative `PUT` replacement, verifying the persisted server response, and loading updated results directly without a second Save popup). Strict parameter isolation in `calculate.ts` ensures `2026.1` historical calculations never fall back to `2026.2` dependent-credit constants.
- **Save Updated Scenario (`FinanceSaveUpdatedScenarioDialog.tsx`, `PUT /api/finance/take-home-pay-savings/scenarios/[scenarioId]`, Migration `031`):** Centered DS 2.0 modal offering **Update Existing Scenario** (enabled even at `5/5` Pro and `20/20` Power without consuming a slot) and **Save as New Scenario** (disabled at limit with explanation). Server strictly validates `{ input, expectedUpdatedAt }` (rejecting client-supplied calculations/ruleset IDs), recomputes calculation & provenance server-side, registers `replace_calculator_saved_scenario` and `purge_calculator_saved_scenario_revisions_for_profile` in `MUTATING_SUPABASE_RPCS` (`lib/platform/writeFreeze.ts`), and remaps comparison tray IDs across physical row replacements.
- **UI Refinements Accepted (`dd6894e`, `4172cd6`, `7d80a58`):** Replaced standalone top ruleset pill with compact muted `Tax Year · Version` subtitle under **Estimated Take Home**; fixed Power subscription badge contrast (purple gradient with white text and white lightning icon); removed redundant top-of-results recalculation banner; enforced server-response verification and exact confirmed-save messaging (`Scenario successfully updated and saved using Tax Year 2026 · Version 2026.2.`).
- **End-to-End Founder Browser & DEV Database Acceptance Results (2026-12-02, `vnhnagsuhisymougtoxs`):**
  - **Test 1 — Option 3 (`Recalculate & Save`):** **PASS** (HTTP `PUT 200`; persisted `2026.2`, `revision_number = 2`, stable `logical_scenario_id`, original `created_at` preserved, `2026.1` archived in `calculator_saved_scenario_revisions`, zero extra slot consumed, direct matching load verified).
  - **Test 2 — Option 2 → Save → `Update Existing Scenario`:** **PASS** (HTTP `PUT 200`; persisted `2026.2`, `revision_number = 2`, stable `logical_scenario_id`, original `created_at` preserved, `2026.1` archived, zero extra slot consumed).
  - **Test 3 — Direct Matching Load, Save as New, Rename, Delete:** **PASS** (HTTP `POST 201`, `PATCH 200`, `DELETE 204`; temporary renamed scenario removed cleanly).
  - **Test 4A — Historical Tax Rules Loading:** **PASS** (verified on both legacy unbound `Alaska` and DB-bound `Baseline 2026`; `2026.1` historical banner, Save restriction, **Switch to Latest Tax Rules**, and **Reset all** confirmed).
  - **Test 4B — Pro Maximum-Limit (`5/5`) & Restoration:** **PASS** (at `5 of 5` under Pro, standard Save & **Save as New Scenario** disabled while **Update Existing Scenario** remained enabled; no original scenario modified).
  - **Post-Test Cleanup & Integrity Verification:** **PASS** — both disposable `[DEV-TEST]` scenarios and their 2 archived revisions (`5e624eb4-...`, `a9c2892b-...`) removed strictly by identity (no profile-wide purge); DEV verification confirmed `plan = 'pro'` (`subscriptions.status = 'active'`), `5` active saved scenarios, `0` disposable scenarios/revisions, and all 5 pre-existing scenarios (`Baseline 2026`, `samar...`, `California`, `Naveda`, `Alaska`) 100% intact.

### 5.5 Saved-Scenario Quota Management & Active Save Workflow — **CLOSED (Founder UI & DEV Accepted 2026-12-02)** (`5a51578`, `2cfc396`, `d54a0de`)
- **Quota & Retention Simplification (`5a51578`):** Centralized plan quotas (**Free: `0`**, **Pro: `5`**, **Power: `20`**) enforced strictly at the server level (`lib/finance/savedScenarios.ts`, `lib/finance/savedScenarioService.ts`, `/api/finance/take-home-pay-savings/scenarios` & `[scenarioId]`). Scenarios sort by `COALESCE(updated_at, created_at) DESC, id DESC`; downgrades retain all rows without deletion or archiving; upgrades automatically restore retained rows within quota; updating (`PUT`/`PATCH`) moves a scenario to the top while read-only `GET` Load preserves timestamps; deleting an accessible scenario refreshes and surfaces the next eligible retained scenario; Save New is allowed only when `totalRetainedCount < limit` (concurrency-serialized via `pg_advisory_xact_lock` in `create_calculator_saved_scenario`); direct API access to hidden retained scenarios returns `403`. Added centralized downgrade disclaimers (`lib/subscription/dataRetention.ts`, Billing Center `PlanChangeConfirmationDialog.tsx`, and `DevelopmentSubscriptionPanel.tsx`) and updated `docs/FINANCE_PRODUCT_DESIGN.md` & `docs/BILLING_ARCHITECTURE.md`.
- **`LAST UPDATE DATE` & Active-Scenario Save Workflow (`2cfc396`, `d54a0de`):** Renamed column heading to `LAST UPDATE DATE` displaying `COALESCE(updated_at, created_at)` (`getSavedScenarioActivityTimestamp`); established newly created, direct-loaded (including Option 3 `Recalculate & Save`), updated (`PUT`), and saved-as-new scenarios as active (`ActiveScenarioBinding`) so subsequent **Save** clicks open **Save Updated Scenario** (**Update Existing Scenario** or **Save as New Scenario**).
- **Validation & Final DEV State (`vnhnagsuhisymougtoxs`):** Live DEV self-rolling-back E2E (`DEV_QUOTA_E2E_ALL_PASS` across `Power → Pro → Free → Pro → Power`), targeted regression suites (`55/55`, `27/27`, `36/36` PASS), ESLint `0` errors, TypeScript `0` errors, and Founder localhost UI acceptance **PASS**. Final DEV state verified: **Pro** subscription active (`profiles.plan = 'pro'`), **`5` retained scenarios** (`0` disposable rows), with **`Baseline 2026`** intentionally updated during Founder testing to `2026.2` (`revision_number = 2`, active row `88c0ef6c-...`, preserved `logical_scenario_id = ec4a59c3-...`, `2026.1` rev `1` archived as `4d024ef4-...`) and the other 4 scenarios (`Alaska`, `California`, `Naveda`, `samar...`) unchanged at `2026.1` rev `1`.

### 5.6 Admin Tax Rules Management V2 Upload, Validation & Preview — **CLOSED (Founder UI Accepted 2026-12-02)** (`706e3df`)
- **Preview Pipeline & UI Summary (`adminTaxRulesTypes.ts`, `AdminTaxRulesManagement.tsx`, `adminTaxRulesUploadPreview.test.ts`):** Added `summarizeV2Jurisdictions(ruleset)` and a compact **`V2 nationwide jurisdiction summary`** card (`data-testid="v2-jurisdiction-summary"`) in `/admin/tax-rules` showing dynamic counts for **Structurally validated jurisdictions**, **Reviewer-attested jurisdictions**, and **Runtime-authorized jurisdictions**, clearly separated from legacy V1 `Supported state coverage (V1 legacy wage-tax treatments)` (`9` states) and explicitly distinguishing structural JSON validation from official-source verification, external reviewer attestation, and runtime calculator activation. Existing V1 preview (`schemaVersion === 1`) and all lifecycle controls remain preserved unchanged.
- **Validation & Acceptance:** `12/12` targeted Admin Tax Rules V2 tests PASS, ESLint `0` errors, TypeScript `0` errors, read-only `previewTaxRulesetJson` verified on both invalid (`2` exact field errors, `canonicalSha256: null`) and valid 51-jurisdiction V2 (`163,784` bytes, `51 / 0 / 0`, `not_verified`) fixtures, DEV `finance_tax_rulesets` confirmed unchanged (`1` imported `2026.1` row, `0` published), and Founder localhost UI acceptance **PASS**.

### 5.7 `FIN-01-TAX-014A` / `FIN-01-TAX-014B` / `FIN-01-TAX-014C` / `FIN-01-TAX-014D` State-Specific Tax Input Framework — **CLOSED (Founder Localhost Acceptance Complete 2026-12-03)** (`e749b67`, `d0b1978`, `dfe5757`, `c536bcf`)
- **Approved Architecture & Spec:** Documented and closed in [FIN-01-TAX-014A-STATE-SPECIFIC-TAX-INPUT-FRAMEWORK.md](./FIN-01-TAX-014A-STATE-SPECIFIC-TAX-INPUT-FRAMEWORK.md) (three-layer declarative architecture + Product Option 1: high-signal dependent counts inline under Household dependents; broader dependent-filer & PA per-earner compensation overrides in Advanced Tax Details).
- **Phase 1 (`e749b67`):** Created `lib/finance/taxInputs/` (`types.ts`, `catalog.ts`, `resolveApplicableInputs.ts`, `validation.ts`, `discrepancies.ts`, `index.ts`), extended `AnnualStateIncomeTaxParameterPacket` (`types.ts`) and strict validator (`validate.ts`) to reject missing mandatory declarations for dependent and modified-wage calculation methods, added verified `requiredInputs` declarations across `15` 2026 packets (`SC`, `IN`, `PA`, `NY`, `HI, MD, ME, MN, NM, OH, OK, RI, VT, WI, WV`), integrated strict missing-vs-zero validation, tax-year reconfirmation of time-sensitive facts, data-driven `dependentUnderSixAdditionalExemptionCents`, and per-earner `PA` modified-wage support into `annualStateTaxEvaluator.ts`, and explicitly tracked `AZ-DEP-CREDIT-DISCREPANCY-2026` & `PA-SCHEDULE-SP-CREDIT-DISCREPANCY-2026`.
- **Phase 2 (`d0b1978`):** Wired optional `stateSpecificInputs` across `TakeHomePayInput`, `inputNormalization.ts`, `calculate.ts`, `trustedRuntimeTaxEngine.ts`, `savedScenarios.ts` (existing JSONB storage, zero DB migrations, strict structural/bounds/mutual-exclusion/tier validation, cross-state key pruning on save, immutable historical load, and `stripTimeSensitiveInputsOnTaxYearChange` + `reconfirmationRequiredKeys` on cross-year load), `savedScenarioService.ts`, `comparison.ts`, and `/api/finance/take-home-pay-savings/{scenarios,scenarios/[scenarioId],comparison}` routes.
- **Phase 3 (`dfe5757`, `c536bcf`) & Founder Acceptance Closure (`FIN-01-TAX-014D`, corrected in `FIN-01-TAX-015A`):** Built `lib/finance/taxInputs/draft.ts`, reusable DS 2.0 `components/finance/StateSpecificTaxInputs.tsx`, Calculator #1 & Saved Scenarios integration (auto-expand Advanced Tax Details when required facts are missing; strict `includeUnauthorizedPackets: false` during normal usage), and isolated DEV-only acceptance harness `/dev/state-tax-inputs-preview` (`NODE_ENV !== "development"` → `notFound()`, strictly non-calculating). Founder visually verified all 8 planned milestones: `TX` (zero extra fields), `SC` (inline dependents under age 6 + statutory publication blocker), `IN` (inline first-time qualifying dependent children — not renter/homeowner details), `PA` (per-earner W-2 Box 16 compensation overrides, supported pre-tax health deductions, and mutual-exclusion validation — not Schedule SP), `NY` (dependent-filer eligibility, automatic Advanced Tax Details expansion, and explicit `No` preservation), multi-state deduplication, Free-tier gating, 2026→2027 rollover, and live Calculator #1 TX `2026.2` baseline (`$100,000` gross W-2, `$13,170` federal income tax, `$7,650` federal payroll taxes, `$79,180` known-tax take-home pay, zero additional state-specific fields visible). Automated tests verified `110/110` PASS across `16` suites, ESLint `0` errors, `tsc` `0` errors.
- **Outstanding Verification Item & Preserved Blockers:** Combined **State & Local Taxes `Unavailable`** summary presentation was assessed and remediated in `FIN-01-TAX-016A` / `FIN-01-TAX-016B` (Section 5.12; pending Founder localhost UI visual acceptance). All statutory evidence (`WI` DNS capture blocker, `SC` Dec 15 C-CPI-U dependent exemption, `MO` & Tier B direct-portal pre-attestation gaps, enrolled 2025 PA budget act / codified WPTC statute & dated 2026 PA-40 / Schedule SP / Schedule WPTC captures), local/payroll exclusions, and external reviewer attestation / runtime authorization (`0 / 51`) blockers remain strictly preserved. (`AZ-DEP-CREDIT-DISCREPANCY-2026` resolved in Section 5.8; `PA-SCHEDULE-SP-CREDIT-DISCREPANCY-2026` resolved in Section 5.9; `PA-WPTC-EITC-COMPLETENESS-DISCREPANCY-2026` and `IN-EITC-V2-PARITY-DISCREPANCY-2026` resolved in Section 5.10.)

### 5.8 `FIN-01-TAX-015A` Arizona Dependent Credit Reconciliation — **CLOSED (2026-12-03)**
- **Official Primary Statutory Evidence (Retained & Byte-Hashed):**
  - `A.R.S. § 43-1073.01` (`scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/source-captures/FIN-01-TAX-009C/az-43-1073-01.html`, SHA-256 `90fb4bc77ec3ccd4600c65dc7d5d51bc9625f41003ad59693f21bfbe77932856`).
  - Arizona Laws 2026, Chapter 140 / House Bill 4168 §§ 18 & 35(B), approved June 13, 2026 (`az-hb4168.pdf`, SHA-256 `cd6d67d86e2ea9daf401a38568c2868c0311b9e55166c75c842a9450018da935`) + Enacted Senate Fact Sheet (`az-hb4168-summary.html`, SHA-256 `53b40749e8a7a2a9be82bdfd9347fa7cd5f1f4f42965bc3bc72318b08863b373`): increases the under-17 dependent credit from `$100` to **`$125`** retroactively for taxable years beginning after December 31, 2025, retaining **`$25`** for dependents age 17 and older.
  - 2026 Arizona Form 140ES Booklet (`az-2026-140es.pdf`, SHA-256 `aabbb77a51587288015d6a8a0e3d0171a94758b738deed0b5c28d5d24b0753b6`): confirms 2.5% flat rate, full-year resident FAGI starting point, and nonrefundable credit floor at `$0` (Worksheet Step 5 Line 21).
- **Root Cause & Evaluator Parity Fix:**
  - `annualStateTaxEvaluator.ts` previously returned only `taxBeforeCreditsCents` without applying post-tax nonrefundable dependent credits and coerced omitted `qualifyingChildCount` to `qualifyingDependentCount`.
  - `standardW2EstimationProfile2026.ts` had three statutory defects in the `AZ` branch: (1) false fail-closed requiring `AZ-2026-dependentUnderSeventeenCount` even when `qualifyingDependentCount === 0`, (2) off-by-`$1,000` full-phaseout guard (`<$220k/<$420k` instead of `>$219k/>$419k`, where `ceil(excess / $1,000) >= 20` reaches 100% reduction), and (3) reporting uncapped raw `creditsCents` instead of applied `Math.min(taxBeforeCreditsCents, rawCredits)` on low-tax households.
  - Implemented data-driven, year-agnostic Step 10 nonrefundable age-tiered dependent credit in `annualStateTaxEvaluator.ts` (`nonrefundableCreditsCents`, `estimatedTaxAfterCreditsCents`), externalized `dependentCreditPhaseoutStepPct: 5` and per-status thresholds in `provisionalStateParameterPackets2026.ts`, wired `estimatedTaxAfterCreditsCents` in `trustedRuntimeTaxEngine.ts`, fixed all three `AZ` defects in `standardW2EstimationProfile2026.ts`, and marked `AZ-DEP-CREDIT-DISCREPANCY-2026` as `RESOLVED` (`blocksRuntimeAuthorization: false`) in `lib/finance/taxInputs/discrepancies.ts`.
- **Input Sufficiency & Remaining Gates:** Existing Calculator #1 inputs (`qualifyingChildrenUnder17` + `otherQualifyingDependents`) map 1:1 to Arizona Form 140 Boxes 10a/10b; no new state-specific UI field is required. `AZ` remains `reviewerAttested: false` and `runtimeAuthorization: "NOT_AUTHORIZED"` (`0 / 51` runtime activation) pending independent reviewer attestation.

### 5.9 `FIN-01-TAX-015B.1` / `FIN-01-TAX-015B.2` Pennsylvania Schedule SP Reconciliation — **CLOSED (2026-12-03)**
- **Retained Official Evidence Audited:** PA DOR REV-631 (PO+) 11-21 (`pa-rev-631-tax-forgiveness.pdf`, SHA-256 `9e1a30a0…`), PA DOR Tax Forgiveness guidance (`pa-tax-forgiveness.html`, SHA-256 `89d35504…`, Parts A–D & Tables 1–2), PA Gross Compensation guide (`pa-gross-compensation.html`), and REV-581 (`pa-rev-581-official.pdf`), citing `72 P.S. §§ 7302, 7304`.
- **Reconciliation & Statutory Safeguards Implemented:**
  - Externalized all 6 Schedule SP annual parameters on PA's provisional 2026 packet (`scheduleSpBaseSingleDollars: 6_500`, `scheduleSpBaseMfjDollars: 13_000`, `scheduleSpPerChildDollars: 9_500`, `scheduleSpStepDollars: 250`, `scheduleSpStepPct: 10`, `scheduleSpMaxPhaseoutDollars: 2_250`) and added existing `taxpayerCanBeClaimedAsDependent` as `OPTIONAL_OVERRIDE` (covering `single` & `marriedFilingJointly`, `reconfirmOnTaxYearChange: true`) enforced by `lib/finance/taxRules/validate.ts`.
  - Implemented data-driven Step 11 Schedule SP evaluation in `annualStateTaxEvaluator.ts` with explicit child-adjusted 100% threshold calculation, whole-dollar rounding (`Math.round(cents / 100)`), linear `+$9,500/child` scaling beyond 9 children per `72 P.S. § 7304(d)(1)` (with optional `scheduleSpMaxDependentChildren` cap support), nonrefundable exact-cent credit scaling, malformed-parameter fail-closed validation, and `beforeCreditFailClosed` preservation of `taxBeforeCreditsCents`.
  - Enforced strict MFS fail-closed (`PA-2026-spouseEligibilityIncome`), removed silent `undefined → false` dependent-filer coercion across `annualStateTaxEvaluator.ts`, `standardW2EstimationProfile2026.ts`, and `trustedRuntimeTaxEngine.ts` (failing closed inside the threshold range on `PA-2026-taxpayerCanBeClaimedAsDependent` / `PA-2026-claimingHouseholdTaxForgivenessEligibility`), added Schedule SP Line 10 eligibility-income divergence fail-closed when PA compensation is reduced below gross W-2 wages inside the threshold range (`PA-2026-scheduleSpEligibilityIncome`), and added ambiguous `otherQualifyingDependents > 0` fail-closed inside the expanded ceiling (`PA-2026-scheduleSpEligibleDependentChildrenCount`).
  - Marked `PA-SCHEDULE-SP-CREDIT-DISCREPANCY-2026` as `RESOLVED` (`blocksRuntimeAuthorization: false`) and opened separate `PA-WPTC-EITC-COMPLETENESS-DISCREPANCY-2026` (`OPEN`, `HIGH`, `blocksRuntimeAuthorization: true`) for Pennsylvania's newly enacted **Working Pennsylvanians Tax Credit** (state EITC) documented in retained PA DOR releases.
- **Validation & Preserved Blockers:** `87/87` automated tests PASS across 9 suites (exact-cent cross-engine parity, Table 1/Table 2 & >9-child boundaries, Line 10 divergence, MFS/dependent-filer/ambiguous-dependent fail-closed, malformed parameters, V2 validator, and runtime bridge), `tsc --noEmit` 0 errors, scoped `next lint` 0 errors/warnings. PA remains `reviewerAttested: false` and `runtimeAuthorization: "NOT_AUTHORIZED"` pending dated 2026 PA-40 Schedule SP & WPTC evidence, WPTC completeness resolution, local EIT/LST, PA employee UC payroll, and independent external tax reviewer attestation.

### 5.10 `FIN-01-TAX-015C.2` Reusable Federal EITC Dependency Framework — **CLOSED (2026-12-05)**
- **Single Authoritative Annual Federal Ruleset Source:**
  - Defined `FEDERAL_EITC_COMPLETED_PHASEOUT_2026_BY_STATUS_CENTS` (`single` / `marriedFilingSeparately` / `headOfHousehold`: `$62,974` = `6,297,400` cents; `marriedFilingJointly`: `$70,244` = `7,024,400` cents; IRS Rev. Proc. 2025-32 / IRB 2025-45 § 4.06(1), 3+ qualifying children statutory upper bound) once in `lib/finance/takeHomePay/rulesets/taxYear2026.ts` and attached it to `TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET` (`2026.2`), leaving historical `TAX_YEAR_2026_RULESET` (`2026.1`) immutable.
  - Extended `FederalIncomeTaxParameters` (`lib/finance/taxRules/types.ts`), `TakeHomeTaxRuleset` (`lib/finance/takeHomePay/types.ts`), `toTakeHomePayTaxRuleset` (`lib/finance/taxRules/toTakeHomePayRuleset.ts`), and `createCanonicalTaxRulesetV2` (`lib/finance/taxEngine2026/annualStateTaxEvaluator.ts`) with optional `federalEitcCompletedPhaseoutByStatusCents` and added validated `federalCreditDependencies` (`StateFederalCreditDependencyDeclaration` supporting `FEDERAL_EITC`) on `AnnualStateIncomeTaxParameterPacket`.
  - Extended `validateCanonicalTaxRuleset` (`lib/finance/taxRules/validate.ts`) to validate strictly positive 4-status cent tables, reject duplicated federal EITC threshold keys inside `stateSpecificParameters`, enforce paired `unresolvedCreditsMissingFactKey`/`unresolvedCreditsReason`, and require `federalIncomeTax.federalEitcCompletedPhaseoutByStatusCents` whenever any runtime-authorized V2 state packet declares a `FEDERAL_EITC` dependency.
- **Reusable Year-Agnostic Evaluator & Cross-Engine Alignment (`PA`, `IN`, `IA`, `MI`):**
  - Created `lib/finance/taxEngine2026/federalEitcDependency.ts` (zero hardcoded tax-year dollar constants) evaluating exact-cent `max(federalAGI, federalEarnedIncome) >= completedPhaseoutThresholdCents` (IRC § 32(a)(2)(B) & § 6102) and failing closed on missing/malformed federal ruleset thresholds, `federalIncomeBasisComplete === false`, missing/invalid AGI or earned income, malformed state dependency declarations, or below-threshold income — never substituting gross W-2 wages or PA Box 16 compensation.
  - Declared validated `FEDERAL_EITC` dependency metadata (zero duplicated federal thresholds) on `PA` (Working Pennsylvanians Tax Credit), `IN` (Indiana EITC), `IA` (Iowa EITC), and `MI` (Michigan EITC, plus `unresolvedCreditsMissingFactKey` / `unresolvedCreditsReason` for non-EITC credits) in `provisionalStateParameterPackets2026.ts`, wired Step 12/13 in `annualStateTaxEvaluator.ts`, replaced hardcoded `completedFederalEitcPhaseoutCents` in `standardW2EstimationProfile2026.ts` with the shared evaluator, and wired confirmed federal AGI completeness & ruleset thresholds in `trustedRuntimeTaxEngine.ts`.
  - Marked `PA-WPTC-EITC-COMPLETENESS-DISCREPANCY-2026` and `IN-EITC-V2-PARITY-DISCREPANCY-2026` as `RESOLVED` (`resolvedInTaskId: "FIN-01-TAX-015C.2"`, `blocksRuntimeAuthorization: false`) in `lib/finance/taxInputs/discrepancies.ts`.
- **Validation & Preserved Blockers:** Dedicated `lib/finance/taxEngine2026/federalEitcDependency.test.ts` plus full Finance regression suite (exact-cent `threshold - 1 cent` / exact-threshold parity across all 4 states & filing statuses, PA Box 16 vs federal AGI separation, PA Schedule SP + WPTC interaction, MI two-stage fail-closed, historical `2026.1` & wrong-year fail-closed, synthetic 2027 federal-ruleset rollover with zero state-packet threshold/code edits, static single-source guard, `tsc --noEmit` 0 errors, scoped `next lint` 0 errors/warnings). All `51 / 51` states remain `reviewerAttested: false` and `runtimeAuthorization: "NOT_AUTHORIZED"` pending statutory/form evidence captures, local/payroll exclusions, and independent external tax reviewer attestation.

### 5.11 `FIN-01-TAX-015C.3` / `FIN-01-TAX-015C.4` Federal EITC Ruleset Immutability Verification & Correction — **CLOSED (2026-12-05)**
- **Immutability Audit (`FIN-01-TAX-015C.3`) Findings Remediated:**
  - Confirmed zero DB-published rulesets mutated (DEV `finance_tax_rulesets` holds only untouched `2026.1` `imported`, `canonical_sha256 = f145355a…`) and verbatim IRS Rev. Proc. 2025-32 § 4.06(1) support in retained `irs-rp-25-32.pdf` (`SHA-256 e9ada115…`; `$70,244` MFJ / `$62,974` all other statuses; `"at or above which no credit is allowed"`).
  - Identified that `be830c7` had mutated active embedded `2026.2` (`TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET`, already referenced by DEV saved scenario `Baseline 2026` rev `2`) in place, allowed a detached `federalEitcCompletedPhaseoutByStatusCents` override on `annualStateTaxEvaluator.ts`, and retained an implicit `?? getTakeHomePayRuleset(input.taxYear)` fallback in `standardW2EstimationProfile2026.ts`.
- **Corrections Implemented (`FIN-01-TAX-015C.4`):**
  - Restored `TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET` (`2026.2`) to its exact pre-`be830c7` (`6f72930`) payload and provenance (`SHA-256 b513e875…`), kept `TAX_YEAR_2026_RULESET` (`2026.1`, `SHA-256 271bfb6f…`) and `us-w2-income-payroll-2026.json` (`canonical_sha256 f145355a…`) untouched, and kept `2026.2` as the active embedded ruleset (`getTakeHomePayRuleset(2026)`) so existing saved scenarios and update notifications remain unchanged.
  - Prepared a uniquely identified **inactive `2026.3` candidate** (`id: "us-federal-w2-2026-v3-eitc-candidate"`, `version: "2026.3"`) in both `lib/finance/takeHomePay/rulesets/taxYear2026.ts` (`TAX_YEAR_2026_EITC_CANDIDATE_RULESET`, excluded from `TAKE_HOME_PAY_RULESETS` and `EMBEDDED_HISTORICAL_TAKE_HOME_PAY_RULESETS`) and `lib/finance/taxRules/candidate2026Eitc.ts` (`prepareInactive2026V3EitcCandidateRuleset()`, validated `CanonicalTaxRulesetV2` compatible with Admin preview/import, keeping all `51/51` state packets `NOT_AUTHORIZED` / `reviewerAttested: false`, zero DB writes/publication/activation).
  - Removed detached threshold override inputs from `federalEitcDependency.ts` and `annualStateTaxEvaluator.ts`, removed the implicit `?? getTakeHomePayRuleset(input.taxYear)` EITC fallback from `standardW2EstimationProfile2026.ts`, and required an explicitly bound, tax-year-compatible `TakeHomeTaxRuleset` with validated provenance (failing closed on missing context, year mismatch, or historical `2026.1` / `2026.2` rulesets).
  - Extended Criterion 2 above and `docs/FINANCE_ANNUAL_TAX_RULES_ADMIN_DESIGN.md` §3.2 so immutability protection explicitly governs embedded rulesets already exposed to users or referenced by saved scenarios.

### 5.12 `FIN-01-TAX-016A` / `FIN-01-TAX-016B` State & Local Tax Availability Presentation — **IMPLEMENTED LOCALLY (2026-12-05; Pending Founder Browser Visual Verification)**
- **Assessment (`FIN-01-TAX-016A`) & Pure Presentation Architecture (`FIN-01-TAX-016B`):**
  - Added reusable `buildStateLocalTaxPresentation(breakdown, displayPeriod, stateCode)` and `prepareScenarioComparisonPresentation(scenarios)` in `lib/finance/takeHomePay/taxSummary.ts` plus `getJurisdictionLabel(code)` in `lib/finance/takeHomePay/jurisdictions.ts` — strictly presentation-layer with zero tax calculation formula, API contract, ruleset, DB, or entitlement changes.
  - Supports all five mutually exclusive state/local availability states: `COMPLETE_CALCULATED` (positive or verified zero), `COMPLETE_NOT_APPLICABLE`, `PARTIAL_CALCULATED`, `PARTIAL_NOT_APPLICABLE`, and `ALL_UNAVAILABLE`, respecting annual/monthly display selection and never representing unavailable amounts as `$0.00`.
  - Updated `components/finance/TakeHomePaySavingsCalculator.tsx` (and minimal scoped styles in `app/globals.css`) to fix `NOT_APPLICABLE` misrendering as `Unavailable`, replace misleading `"Partial · Known taxes only"` labels on `ALL_UNAVAILABLE` states with accurate status badges, group Included/Known vs Unavailable components in the accessible coverage popover, and present all 4 state/local components in `<details>` with consistent deduction formatting and concise availability explanations.
  - Updated `components/finance/TakeHomePayScenarioComparison.tsx` to display a **`State & Local Taxes (est.)`** row via `buildStateLocalTaxPresentation`, suppress superiority sorting and financial winner/dollar-difference indicators whenever ANY compared scenario has incomplete coverage (preserving selection order and explicit incomplete-coverage disclaimer), and resolve US state names from `getJurisdictionLabel` instead of `Intl.DisplayNames({ type: "region" })`.
  - Preserved all Free/Pro/Power entitlements, `2026.2` active embedded ruleset, inactive `2026.3` candidate, and `0 / 51` runtime state authorization.

---

## 6. Required Approvals & Next Steps

1. **Production Migration Authorization (`029`, `030`, & `031`):** DEV execution, history registration, and validation completed (2026-12-01). Separate explicit Founder authorization and PROD verification remain required before any Production migration apply (note pre-PROD review of `031` backfill interaction with `024`'s `set_updated_at` trigger if original `updated_at` preservation is required in PROD).
2. **Public Production Release Gate (`FIN-01-LEGAL-001`):** Approved for DEV implementation (`APPROVED_FOR_DEV_IMPLEMENTATION`). Public production promotion (`APPROVED_FOR_PUBLIC_PRODUCTION`) remains separately gated.
3. **External Tax Reviewer Attestation:** All 51 state rules remain `reviewerAttested: false` and `runtimeAuthorization: "NOT_AUTHORIZED"` (`0 / 51` runtime activation) until independently attested and explicitly authorized.
