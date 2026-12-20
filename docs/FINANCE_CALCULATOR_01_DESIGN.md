# IMMIFIN Finance Calculator #1 — Take-Home Pay & Savings (As-Built Design)

| Field | Value |
| --- | --- |
| **Document** | Canonical Calculator #1 Production As-Built Design |
| **Task ID** | `FIN-ARCH-002` |
| **Status** | **Production LIVE & Closed (`FIN-01-RELEASE-020`, updated `IMM-FIN-PROD-DEFECT-001/002`, 2026-12-20)** |
| **Policy Standard** | `AGENTS.md` v2.4 (`FIN-01-RELEASE-002` — educational financial estimator) |
| **Shared Architecture** | [FINANCE_PLATFORM_ARCHITECTURE.md](./FINANCE_PLATFORM_ARCHITECTURE.md) |
| **Product Specification** | [FINANCE_PRODUCT_DESIGN.md](./FINANCE_PRODUCT_DESIGN.md) |
| **Production Ruleset** | `2026.6` (`us-federal-w2-2026-v6-dependent-credits`, PROD ID `7eeccebf-1e9d-497f-90fa-d9211138abb8`; historical `2026.5` archived at `a18894d6-bd3f-4823-be70-0aea2b59bb15`) |
| **Routes** | Public: `/calculators/take-home-pay-savings` · Authenticated Workspace: `/finance/take-home-pay-savings` |

---

## 1. Business Objective & Modeled Scope

Calculator #1 (**Take-Home Pay & Savings**) helps W-2 households estimate annual and monthly after-tax take-home pay, household living expenses, and potential net savings across U.S. states under governed annual tax rules.

- **Modeled in Production (`2026.6`, updated `IMM-FIN-PROD-DEFECT-001/002`):**
  - Federal ordinary individual income tax (2026 standard deduction + progressive brackets across `single`, `marriedFilingJointly`, `marriedFilingSeparately`, `headOfHousehold`, plus canonical 2026 nonrefundable Child Tax Credit `$2,200/child` and Credit for Other Dependents `$500/dependent` with `$200k`/`$400k` phaseouts and `$50/$1,000` reduction on `2026.6`; historical `2026.5` scenarios remain immutable without silent fallback).
  - Employee FICA payroll taxes (per-earner Social Security `6.2%` capped at `$184,500`; regular Medicare `1.45%`; Additional Medicare `0.9%` above filing-status thresholds `$200k`/`$250k`/`$125k`).
  - Governed state individual W-2 wage income tax for **`45/51` authorized jurisdictions** (`9` no-wage-income-tax + `36` taxing states with full-year residency confirmation and statutory fail-closed safeguards).
  - Centralized 51-jurisdiction verified tax applicability (`lib/finance/taxEngine2026/jurisdictionApplicability.ts`): `34` confirmed `NOT_APPLICABLE` (`$0`) jurisdictions for `stateEmployeePayrollTax`, `localIncomeTax`, and `localEmployeePayrollTax` (e.g., `TX`), `CA` SDI/PFL `VERIFIED` (`1.3%`), and fail-closed `UNAVAILABLE` for all non-confirmed jurisdictions (`16`/`17`).
  - Monthly household expense breakdown (housing, utilities, groceries, transportation, healthcare, other) and estimated net savings / savings rate.
- **Explicitly Excluded & Disclosed (Never Coerced to `$0`):**
  - `6/51` isolated states (`CO, IN, KY, MI, UT, WI`) — always `UNAVAILABLE`.
  - Local/municipal wage income taxes, unmodeled state employee payroll programs (e.g., AK SUI, WA PFML, WA Cares), non-wage/self-employment income, pre-tax 401(k)/HSA payroll deductions, itemized deductions, AMT, and unmodeled state credits (including `GA` Act 465 overtime/tip relief).

---

## 2. Current Free / Pro / Power Entitlement Matrix

Enforced server-side via capability-first helpers in `lib/subscription/capabilities.ts` and `lib/finance/savedScenarios.ts`:

| Capability / Feature | Public / Free | Pro | Power | Enforcement Reference |
| --- | --- | --- | --- | --- |
| Core W-2 single-earner calculation (Annual & Monthly toggle) | Included | Included | Included | Public + authenticated routes |
| Shared full-year residency confirmation (`Yes / No` in Step 2) | Included | Included | Included | `FIN-01-TAX-018C.2B` (`TakeHomePaySavingsCalculator.tsx`) |
| Detailed household inputs (`accessFinanceTakeHomePayDetails`: dual-earner MFJ, dependent credits, work state, state-specific inputs) | Locked (Upgrade CTA) | Included | Included | `CAPABILITY.financeTakeHomePayDetails` |
| State-to-state comparison (`accessFinanceTakeHomePayScenarioPlanning`) | Locked | Included | Included | `CAPABILITY.financeTakeHomePayScenarioPlanning`, `/api/finance/take-home-pay-savings/comparison` |
| Saved Scenarios quota (`SAVED_SCENARIO_LIMIT_BY_TIER`) | `0` | `5` | `20` | `savedScenarios.ts` / `savedScenarioService.ts` |
| Saved scenario historical ruleset view & update-to-latest | N/A | Included | Included | `savedScenarioService.ts` + `FinanceRulesetUpdateLoadDialog.tsx` |

---

## 3. Input / Output Contracts & Validation

- **Primary Input (`TakeHomePayInput`, `lib/finance/takeHomePay/types.ts`):**
  - `taxYear` (`2026`), `filingStatus`, `stateCode` (2-letter `US_STATE_AND_DC_CODES`), optional `workStateCode`, `annualGrossIncomeCents` (`MoneyCents`), optional `spouseAnnualGrossIncomeCents` (MFJ Pro/Power), `fullYearResidentConfirmed?: boolean`, optional dependent credit eligibility (`UNKNOWN | CONFIRMED_NONE | CONFIRMED_ELIGIBLE`) & counts, optional `stateSpecificInputs` (`StateSpecificInputBundle`), and monthly expense categories in `MoneyCents`.
- **Validation (`lib/finance/takeHomePay/inputNormalization.ts`, `lib/finance/taxInputs/validation.ts`):**
  - All monetary values validated as non-negative safe integers (`MoneyCents`); negative, non-finite, or unsafe values return structured `CalculationFailure`.
  - Free-tier payloads strip/reject Pro-only fields server-side; state-specific inputs are pruned to applicable keys for `(stateCode, filingStatus, taxYear, tier)`.
- **Primary Output (`TakeHomePayBreakdown`):**
  - `grossAnnualIncomeCents`, `federalIncomeTaxCents`, `socialSecurityTaxCents`, `medicareTaxCents`, `additionalMedicareTaxCents`, `stateIncomeTaxCents` (`MoneyCents | null`), `stateEmployeePayrollTaxCents` (`MoneyCents | null`), `localIncomeTaxCents` (`MoneyCents | null`), `totalKnownTaxesCents`, `knownTaxTakeHomePayAnnualCents`, `totalAnnualExpensesCents`, `estimatedAnnualSavingsCents`, per-component `TaxComponentResult` array, `coverage` (`knownCount`, `unavailableCount`, `isPartialEstimate`), and `metadata` (`engineVersion`, `ruleset` provenance).
- **API Routes (`app/api/finance/take-home-pay-savings/`):**
  - `POST /calculate`: server-authoritative calculation using live published V2 ruleset + governed authorization provider.
  - `POST /comparison`: Pro/Power side-by-side multi-state comparison.
  - `GET / POST /scenarios` & `GET / PATCH / DELETE /scenarios/[scenarioId]`: authenticated Pro/Power saved scenario CRUD and atomic revision updates.

---

## 4. Calculation Formulas & Execution Flow (`lib/finance/takeHomePay/calculate.ts`)

1. **Household Gross Income:** `annualGrossIncomeCents + (MFJ ? spouseAnnualGrossIncomeCents : 0)`.
2. **Federal Ordinary Income Tax:**
   - `taxableIncome = max(0, householdGross - standardDeductionByStatus[filingStatus])`.
   - Progressive bracket sum in integer cents (`scaleCents(taxableAtRate, rateBasisPoints / 10_000)`, rounded half away from zero per bracket).
   - Dependent credits (`federalDependentCredits`): applied only when ruleset supports dependent credits and `dependentCreditEligibility === "CONFIRMED_ELIGIBLE"` with `$50/$1,000` phaseout above filing-status threshold; otherwise `UNAVAILABLE` (tax shown before credits) or `$0` when `CONFIRMED_NONE`.
3. **Employee FICA Payroll Taxes:**
   - Social Security: computed **per earner** (`min(earnerIncome, $184,500) * 6.2%`) and summed for dual-earner MFJ.
   - Regular Medicare: `householdGross * 1.45%`.
   - Additional Medicare: `max(0, householdGross - thresholdByStatus[filingStatus]) * 0.9%`.
4. **Governed State Income Tax (`evaluateTrustedRuntimeTaxComponents`):**
   - Requires V2 mode-aware double authorization (`TECHNICAL_FOUNDER_VERIFIED` or `INDEPENDENT_PROFESSIONAL_ATTESTED`).
   - **Wave 1 No-Income-Tax (`AK, FL, NH, NV, SD, TN, TX, WA, WY`):** Resolves `NOT_APPLICABLE` / `$0` across Free/Pro/Power regardless of `fullYearResidentConfirmed`, **except** fails closed to `UNAVAILABLE` if `workStateCode` differs from `stateCode` (`TX` resident working in `CA`).
   - **Authorized Taxing States (`36` states in `2026.5`):** Requires `fullYearResidentConfirmed === true`; evaluates `annualStateTaxEvaluator.ts` with statutory safeguards:
     - `GA`: fails closed `UNAVAILABLE` below `$20,000` federal AGI (`GA-2026-lowIncomeCreditEligibilityAndAmount`).
     - `IL`: fails closed `UNAVAILABLE` below federal EITC phaseout ceilings (`$62,974` non-MFJ / `$70,244` MFJ) and enforces the `$250k/$500k` exemption cliff.
     - `PA`: fails closed `UNAVAILABLE` for MFS Schedule SP edge cases.
   - **Isolated States (`CO, IN, KY, MI, UT, WI`):** Always fail closed to `UNAVAILABLE` (`amountCents: null`) even when `fullYearResidentConfirmed === true`.
5. **Known-Tax Take-Home & Savings:**
   - `totalKnownTaxes = federalIncomeTax + socialSecurity + medicare + additionalMedicare + (stateIncomeTax ?? 0) + (stateEmployeePayrollTax ?? 0) + (localIncomeTax ?? 0)`.
   - `knownTaxTakeHomeAnnual = householdGross - totalKnownTaxes`.
   - `estimatedAnnualSavings = knownTaxTakeHomeAnnual - (monthlyExpensesTotal * 12)`.
   - Monthly display (`displayPeriod.ts`): derived by dividing annual cents cleanly for monthly view toggle.

---

## 5. UI Structure & Interaction Behavior

- **Primary Component:** `components/finance/TakeHomePaySavingsCalculator.tsx` (mounted inside DS 2.0 shell with `FinanceSidebar` on `/finance/take-home-pay-savings` and public calculator chrome + close `X` link to `/calculators` on `/calculators/take-home-pay-savings`).
- **Step Structure:**
  - Step 1: Income & Filing Status (plus Pro/Power dual-earner MFJ & dependent credit inputs).
  - Step 2: **Household & Location** — Residence state selector, shared Free/Pro/Power **Full-year resident (`Yes / No`)** control with contextual prompt + `Confirm in Household & location` jump/expand button when an authorized taxing state needs residency confirmation, Pro/Power work state & conditional `StateSpecificTaxInputs`.
  - Step 3: Monthly Living Expenses.
- **Results Panel:** Annual / Monthly segmented toggle, Known-Tax Take-Home Pay summary, Estimated Savings, itemized tax & expense breakdown, partial-estimate disclosure banner listing excluded/unavailable components, and calculation provenance tooltip (`Last Update Date`, ruleset version).
- **Residency Reconfirmation Rules (`FIN-01-TAX-018C.2B`):** `fullYearResidentConfirmed` resets to `undefined` (Unanswered) on residence-state change, cross-year tax-year rollover, and `Reset all`, while preserving confirmed status across same-year ruleset upgrades (`2026.1 → 2026.4 → 2026.5`).

---

## 6. State Comparison (`components/finance/TakeHomePayScenarioComparison.tsx`, `lib/finance/takeHomePay/comparison.ts`)

- Available to **Pro and Power** (`CAPABILITY.financeTakeHomePayScenarioPlanning`).
- Evaluates the current household input (or loaded scenario) across selected target states via `POST /api/finance/take-home-pay-savings/comparison` using the same server-authoritative `calculateTakeHomePay` engine and live published V2 authorization provider.
- Explicitly displays `UNAVAILABLE` / partial-estimate indicators when comparing an authorized state against an isolated state (`CO, IN, KY, MI, UT, WI`) so users never misread an unavailable state tax as `$0`.

---

## 7. Saved Scenario Lifecycle & Downgrade Behavior

Authoritative persistence spec: [FIN-01-007_SAVED_SCENARIOS.md](./FIN-01-007_SAVED_SCENARIOS.md).

- **Components:** `TakeHomePaySavedScenarios.tsx`, `FinanceRulesetUpdateLoadDialog.tsx`, `FinanceSaveUpdatedScenarioDialog.tsx`, `activeScenarioIndicator.ts`.
- **Lifecycle:**
  - Save New (`POST /scenarios` → `create_calculator_saved_scenario` RPC) binds the active published `tax_ruleset_id` and records `logical_scenario_id`, `revision_number = 1`, `input`, and server-computed `calculation`.
  - Active Scenario Indicator (`activeScenarioIndicator.ts`): compares live normalized inputs (distinguishing `fullYearResidentConfirmed: undefined` vs. `false`) to show `All changes saved` vs. `Unsaved changes`.
  - Save Update (`PATCH /scenarios/[scenarioId]` → `replace_calculator_saved_scenario` RPC): atomically archives the prior revision into `calculator_saved_scenario_revisions` and increments `revision_number`.
  - Delete (`DELETE /scenarios/[scenarioId]`): permanently deletes the user-owned scenario and its revisions.
- **Downgrade Behavior:** Non-destructive server quota enforcement (`Pro: 5`, `Power: 20`, `Free: 0`). Existing scenarios are never deleted on downgrade; only the top `limit` by `COALESCE(updated_at, created_at) DESC, id DESC` are displayed, and Save New is blocked until `totalRetainedCount < limit`.

---

## 8. Historical Ruleset Binding & Reconfirmation

- Every newly saved scenario stores `tax_ruleset_id` referencing the exact immutable row in `finance_tax_rulesets`.
- On load (`inspectSavedScenarioForLoad()` in `savedScenarioService.ts`):
  - If the bound ruleset matches the current published ruleset, loads directly (`All changes saved`).
  - If the bound ruleset is older (e.g., `2026.1` or `2026.4` vs. published `2026.5`), `FinanceRulesetUpdateLoadDialog` lets the user choose:
    1. **View with Original Historical Tax Rules** (renders `Historical Tax Rules View` banner using `resolveHistoricalTaxRuleset` with fail-closed SHA-256 verification), OR
    2. **Switch to Latest Tax Rules** (`switchToLatestRules()` — recalculates against current `2026.5`, marks `Unsaved changes`, preserves `fullYearResidentConfirmed` for same-year upgrades, and clears `fullYearResidentConfirmed` + time-sensitive state inputs on cross-year rollovers).

---

## 9. Partial / Unavailable Calculation Handling

- Every tax component carries explicit `TaxComponentAvailability` (`VERIFIED`, `NOT_APPLICABLE`, `UNAVAILABLE`, `PREVIOUSLY_VERIFIED`).
- `UNAVAILABLE` components always have `amountCents: null` and are **never** coerced to `$0`.
- Whenever `coverage.unavailableCount > 0`, the UI renders an explicit partial-estimate disclosure naming excluded components (e.g., local income tax, unmodeled state payroll taxes, or isolated state income tax) and labels take-home pay as **Known-Tax Take-Home Pay**.

---

## 10. Legal Disclosures

- **Session Gate:** Authenticated access is governed by **Universal Disclaimer `V1.2`** ([UNIVERSAL_DISCLAIMER_DESIGN.md](./UNIVERSAL_DISCLAIMER_DESIGN.md), migration `034`).
- **Permanent Page Disclosures:** `/finance` displays the non-blocking `FinanceDisclosuresSection` (Server Component) above the footer with an in-page read-only **Terms of Use** modal (`TermsOfUseModal`).
- **Retired Legacy Gate:** `FinanceDisclaimerGate` has been removed; `POST /api/finance/legal/disclaimer` returns HTTP `410` (`FINANCE_DISCLAIMER_GATE_RETIRED`).

---

## 11. Worked Examples & Production Acceptance Criteria (`2026.5`)

Verified in **Production (`https://immifin.com`, `2026.5`, Single, `$100,000` annual W-2 gross, `FIN-01-RELEASE-020`, `3/3 PASS`)**:

| Scenario | State & Residency | Federal Income Tax | Employee FICA | State Income Tax (`2026.5`) | Known-Tax Take-Home | Expected Disclosure |
| --- | --- | --- | --- | --- | --- | --- |
| **Authorized Taxing State** | `AZ`, full-year resident = `Yes` | `$13,170.00` | `$7,650.00` | `$2,097.50` (`VERIFIED`, `2.5%` flat over AZ std. ded.) | **`$77,082.50`** | Local/payroll exclusions disclosed |
| **Wave 1 No-Income-Tax State** | `TX`, default / any residency | `$13,170.00` | `$7,650.00` | `$0.00` (`NOT_APPLICABLE`) | **`$79,180.00`** | State wage income tax `NOT_APPLICABLE`; local/payroll excluded |
| **Isolated State (Fail-Closed)** | `WI`, full-year resident = `Yes` | `$13,170.00` | `$7,650.00` | `UNAVAILABLE` (`null`, never `$0`) | **`$79,180.00`** | State & local income tax explicitly `UNAVAILABLE` (partial estimate) |

*Additional automated safeguard acceptance (`443/443 PASS` at `8181cdb`):* `GA` `$18,000` AGI → `UNAVAILABLE` (low-income credit guard); `IL` `$50,000` Single → `UNAVAILABLE` (EITC ceiling guard); `TX` resident + `CA` work state → `UNAVAILABLE` (cross-state guard).

---

## 12. Production `2026.5` Baseline

- **Deployed Commit / Worker:** `origin/main` `8181cdb` · Cloudflare Build `42102c9a-2b9d-47b8-8fdf-c2f7b4c0bdd1` · Worker `immifin` `34bec3c8-6fa1-4ca9-8ef1-ed99f973a21e` (`100%`).
- **PROD Ruleset Row:** `a18894d6-bd3f-4823-be70-0aea2b59bb15` (`canonicalSha256 = ad401796312d4d5f…`, `sourceSha256 = 12e05a64f0f64623…`, `published` `2026-12-13`).
- **PROD Official-Source Verification:** `a2418eb8-59bc-49f8-abe2-5b99b49c51a9` (`passed`, canonical Postgres `evidence_sha256 = 4aa51e0cbfe85fb8…`, `16` sources, `0` findings).
- **PROD Technical Verification Bundle:** `release-2026.5-45-jurisdictions-technical-verification-bundle.json` (`bundleSha256 = 21981eae6d1682bd…`, `540/540` benchmarks passed).
- **Jurisdiction Breakdown:** `45/51` authorized under `TECHNICAL_FOUNDER_VERIFIED` (`9` Wave 1 + `36` taxing); `6/51` (`CO, IN, KY, MI, UT, WI`) untouched / `UNAVAILABLE`.

---

## 13. Dependencies on Shared Finance Architecture

Calculator #1 depends directly on the shared foundation in [FINANCE_PLATFORM_ARCHITECTURE.md](./FINANCE_PLATFORM_ARCHITECTURE.md):
- `lib/finance/calculationFoundation.ts` (`MoneyCents`, rounding, `CalculationResult`)
- `lib/finance/taxEngine2026/*` (`annualStateTaxEvaluator`, `coverage`, `contracts`, `wave2aSafeguardedPackets2026`)
- `lib/finance/taxRules/*` (`taxRulesetService`, `governedJurisdictionPublication`, `committedTechnicalVerificationBundles`, `jurisdictionEvidenceLineage`, `toTakeHomePayRuleset`)
- `lib/finance/taxInputs/*` & `components/finance/StateSpecificTaxInputs.tsx`
- `lib/subscription/capabilities.ts` & `lib/platform/writeFreeze.ts`
- `components/finance/FinanceSidebar.tsx`, `FinanceDisclosuresSection.tsx`, and `components/legal/*` (Universal Disclaimer `V1.2` + `TermsOfUseModal`)
- Supabase migrations `024–037` (`calculator_saved_scenarios`, `finance_tax_rulesets`, `finance_tax_ruleset_jurisdiction_reviews`, `legal_session_acceptances`).
