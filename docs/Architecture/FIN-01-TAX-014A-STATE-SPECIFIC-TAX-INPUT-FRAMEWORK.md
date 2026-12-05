# FIN-01-TAX-014A — Conditional State-Specific Tax Input Framework

**Date:** 2026-12-03  
**Status:** **CLOSED — Founder Accepted (2026-12-03)** (`FIN-01-TAX-014A` `e749b67`, `FIN-01-TAX-014B` `d0b1978`, `FIN-01-TAX-014C` `dfe5757` / `c536bcf`, `FIN-01-TAX-014D` closure)  
**Scope:** Reusable conditional state-specific tax input framework for Calculator #1 (Take-Home Pay & Savings), multi-state/scenario comparisons, and future Finance calculators (Calculators #2–#9).  
**Governance Boundary:** Pure architecture & declarative input metadata. Does **not** attest evidence, authorize runtime state income tax, publish rulesets, modify database schemas, or alter Free/Pro/Power commercial entitlements.

---

## 1. Approved Three-Layer Architecture

```text
Layer 1 — Annual V2 Tax Ruleset Data (lib/finance/taxRules/types.ts, validate.ts, annual packets)
  ├── stateSpecificParameters   (CPI-indexed annual monetary/statutory numbers; ZERO UI copy)
  └── requiredInputs[]          (pure declarative rules: canonical key, scope, trigger, bounds, reconfirmation)
                │
                ▼
Layer 2 — Reusable Tax Input Framework (lib/finance/taxInputs/)
  ├── types.ts                  (canonical year-agnostic keys, bundle shapes, declaration types)
  ├── catalog.ts                (Product Option 1 display groups, accessible UI metadata, tier gating — ZERO tax numbers)
  ├── resolveApplicableInputs.ts(pure single-state & multi-state resolver gated by runtime authorization & entitlements)
  ├── validation.ts             (explicit missing-vs-zero / tri-state parsers, range/mutual-exclusion/reconfirmation checks)
  └── discrepancies.ts          (machine-readable integration discrepancy register, including AZ dependent credit)
                │
       ┌────────┴────────────────────────────┐
       ▼                                     ▼
Layer 3A — Evaluator & Persistence     Layer 3B — Reusable Conditional UI (Phase 3)
  evaluateAnnualStateIncomeTaxFromPacket components/finance/StateSpecificTaxInputs.tsx
  TakeHomePayInput / SavedScenarios      (renders ONLY resolved fields; Product Option 1 layout)
```

### Approved Product Placement Decision (Product Option 1)
- **Inline under Household dependents (`displayGroup: "inlineHouseholdDependents"`):** High-signal dependent counts triggered directly by entered dependents/children (`dependentUnderSixCount` for `SC`, `firstTimeAdditionalDependentChildCount` for `IN`).
- **Inside Advanced Tax Details (`displayGroup: "advancedTaxDetails"`):** Broader household/compensation flags and overrides (`taxpayerCanBeClaimedAsDependent` tri-state selector across dependent-filer-sensitive states; optional per-earner `PA` Box 16 / pre-tax health deductions).

---

## 2. Verified 51-Jurisdiction Statutory Input Matrix (2026)

- **9 No-State-Income-Tax (`AK, FL, NV, NH, SD, TN, TX, WA, WY`):** Zero state income tax inputs required. *(Independent per-earner employee payroll programs for `AK` UI and `WA` Paid Leave / WA Cares remain separate in `payrollPrograms.ts`.)*
- **26 Core-Input-Only Taxing States (`AL, AR, CA, CO, CT, DC, DE, GA, IA, ID, IL, KS, KY, LA, MA, MI, MO, MS, MT, NC, ND, NE, NJ, OR, UT, VA`):** Calculable within the bounded Standard W-2 V2.0 profile from core household inputs without additional conditional state inputs. *(`MS` MFJ spousal deduction split election remains disclosed as a bounded optimal-split boundary.)*
- **16 Input-Sensitive Taxing States (`15` packets with verified Phase 1 `requiredInputs` + `1` tracked credit discrepancy `AZ`):**

| State(s) | Statutory Basis | Canonical Key | Scope | Type | Trigger (`requiredWhen`) | Mode | Bounds / Mutual Exclusion | Reconfirm on Tax-Year Change | Display Group (Option 1) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **`SC`** | `S.C. Code §§ 12-6-1140(13), 12-6-1160` | `dependentUnderSixCount` | `household` | `nonNegativeInteger` | `whenDependentsPositive` | `REQUIRED_FOR_CALCULATION` | `0 <= n <= qualifyingDependentCount` | `true` (children age out annually) | `inlineHouseholdDependents` |
| **`IN`** | `IC § 6-3-1-3.5(a)(5)` | `firstTimeAdditionalDependentChildCount` | `household` | `nonNegativeInteger` | `whenQualifyingChildrenPositive` | `REQUIRED_FOR_CALCULATION` | `0 <= n <= qualifyingChildCount` | `true` (first-year claim only) | `inlineHouseholdDependents` |
| **`PA`** | `72 P.S. § 7303(a)(1)` | `paW2Box16CompensationCents` | `earner` | `moneyCents` | `always` | `OPTIONAL_OVERRIDE` | `>= 0`; mutually exclusive with `paSupportedPreTaxHealthDeductionsCents` per earner | `true` (annual W-2) | `advancedTaxDetails` |
| **`PA`** | `72 P.S. § 7303(a)(1)` | `paSupportedPreTaxHealthDeductionsCents` | `earner` | `moneyCents` | `always` | `OPTIONAL_OVERRIDE` | `0 <= n <= earnerW2WagesCents`; mutually exclusive with `paW2Box16CompensationCents` per earner | `true` (annual benefits) | `advancedTaxDetails` |
| **`NY`** | `N.Y. Tax Law § 614(b)` | `taxpayerCanBeClaimedAsDependent` | `household` | `boolean` | `whenFilingStatusIn: ["single"]` | `REQUIRED_FOR_CALCULATION` | Tri-state (`undefined` / `false` / `true`) | `true` (annual dependency test) | `advancedTaxDetails` |
| **`HI, MD, ME, MN, NM, OH, OK, RI, VT, WI, WV`** (`11` states) | State statutory dependent-filer exemption / std ded caps | `taxpayerCanBeClaimedAsDependent` | `household` | `boolean` | `whenFilingStatusIn: ["single", "marriedFilingSeparately", "marriedFilingJointly"]` *(excludes `headOfHousehold`, statutorily incompatible under IRC §§ 2(b), 152(b)(1))* | `REQUIRED_FOR_CALCULATION` | Tri-state (`undefined` / `false` / `true`) | `true` (annual dependency test) | `advancedTaxDetails` |

---

## 3. Mandatory Safeguards Enforced in Phase 1

1. **Never silently convert required missing facts to zero or false:**
   - Absent keys (`undefined`), empty strings (`""`), and `"UNKNOWN"` are explicitly distinct from `0` and `false`.
   - `evaluateAnnualStateIncomeTaxFromPacket` fails closed (`calculable: false`, `taxBeforeCreditsCents: null`, year-stamped `missingFactKeys`) whenever any applicable `REQUIRED_FOR_CALCULATION` declaration is missing.
2. **Reject missing mandatory declarations for dependent calculation methods (`validate.ts`):**
   - `validateCanonicalTaxRuleset` rejects any V2 packet that configures:
     - `dependentUnderSixAdditionalExemptionCents` or `failClosedWhenDependentsPresent` referencing `dependentUnderSixCount` without declaring `dependentUnderSixCount`;
     - `firstTimeAdditionalChildExemptionCents` or `validateFirstTimeChildCount` without declaring `firstTimeAdditionalDependentChildCount`;
     - Any `dependentFiler*` calculation parameter without declaring `taxpayerCanBeClaimedAsDependent`;
     - `taxBase: "STATE_MODIFIED_WAGES"` without declaring mutually exclusive per-earner `paW2Box16CompensationCents` and `paSupportedPreTaxHealthDeductionsCents`.
3. **Household and per-earner input support:**
   - `StateSpecificInputBundle` carries both `household` and positional `earners[]` maps. `PA` compensation evaluation enforces per-earner mutual exclusion and `<= earnerW2WagesCents` bounds across single-earner and dual-earner households.
4. **Tax-year change reconfirmation for time-sensitive household facts:**
   - Every time-sensitive declaration carries `reconfirmOnTaxYearChange: true`.
   - When `bundle.confirmedForTaxYear !== undefined && bundle.confirmedForTaxYear !== packet.taxYear`, the validator rejects stale unconfirmed values (failing closed with explicit `reconfirmationRequiredKeys`) rather than silently carrying prior-year facts forward. Pure rollover helpers (`getTimeSensitiveInputsRequiringReconfirmation`, `stripTimeSensitiveInputsOnTaxYearChange`) support Phase 2/3 saved-scenario version upgrades.
5. **Entitlement boundary preservation without false completeness:**
   - `resolveApplicableStateInputs` accepts `userEntitlementTier` (`free` | `pro` | `power`). When an applicable `REQUIRED_FOR_CALCULATION` input requires a higher tier, the resolver surfaces `blockedByEntitlement: true` and `hasEntitlementGatedRequiredInputs: true` so downstream UI/calculators never present an incomplete calculation as complete or silently zero missing inputs.
   - By default (`includeUnauthorizedPackets: false`), live callers resolve inputs **only** for runtime-authorized, reviewer-attested, hash-bound packets.
6. **South Carolina statutory publication blocker & all authorization gates preserved:**
   - `SC` 2026 remains `failClosedWhenDependentsPresent: true` with `dependentExemptionCents: null`, emitting `SC-2026-publishedDependentExemption` (and `SC-2026-dependentUnderSixCount` when missing).
   - Data-driven `dependentUnderSixAdditionalExemptionCents` evaluation is ready in `annualStateTaxEvaluator.ts` with zero hardcoded dollar amounts once SCDOR publishes the Dec 15, 2026 C-CPI-U figure and independent review completes.
   - All 51 packets remain `reviewerAttested: false` and `runtimeAuthorization: "NOT_AUTHORIZED"`.

---

## 4. Explicitly Tracked Integration Discrepancies (`lib/finance/taxInputs/discrepancies.ts`)

1. **`AZ-DEP-CREDIT-DISCREPANCY-2026` (Arizona Dependent Credit Integration Discrepancy — `RESOLVED` in `FIN-01-TAX-015A`, `blocksRuntimeAuthorization: false`):**
   - **Verified Statutory Authority (retained & byte-hashed in repo):** `A.R.S. § 43-1073.01` (`az-43-1073-01.html`, SHA-256 `90fb4bc77ec3ccd4600c65dc7d5d51bc9625f41003ad59693f21bfbe77932856`), Arizona Laws 2026, Ch. 140 / H.B. 4168 §§ 18 & 35(B) (`az-hb4168.pdf`, SHA-256 `cd6d67d86e2ea9daf401a38568c2868c0311b9e55166c75c842a9450018da935`; enacted June 13, 2026, retroactive to tax years beginning after Dec 31, 2025), and 2026 Form 140ES (`az-2026-140es.pdf`, SHA-256 `aabbb77a51587288015d6a8a0e3d0171a94758b738deed0b5c28d5d24b0753b6`).
   - **Mechanics & Input Sufficiency:** Nonrefundable credit (`$125` per dependent under age 17 / `$25` per dependent age 17+, reduced 5% per `$1,000` or fraction thereof over `$200,000` Single/MFS/HOH or `$400,000` MFJ FAGI; fully phased out above `$219,000` / `$419,000`; floored at `$0` tax liability with no carryforward). Existing Calculator #1 inputs (`qualifyingChildrenUnder17` + `otherQualifyingDependents`) map 1:1 to Arizona Form 140 Boxes 10a/10b; **no new state-specific UI field is required**.
   - **Resolution (`FIN-01-TAX-015A`):** Extended `annualStateTaxEvaluator.ts` with data-driven `nonrefundableCreditsCents` & `estimatedTaxAfterCreditsCents` (externalizing `dependentCreditPhaseoutStepPct: 5` and per-status thresholds in `AZ`'s 2026 packet) with strict missing-vs-zero fail-closed validation on `qualifyingChildCount` when `qualifyingDependentCount > 0` and `retainPct > 0`; updated `trustedRuntimeTaxEngine.ts` V2 path to return `estimatedTaxAfterCreditsCents`; fixed `standardW2EstimationProfile2026.ts` zero-dependent false fail-closed, exact `>$219k/>$419k` full-phaseout boundary, and nonrefundable applied credit cap. Exact-cent parity verified across all boundaries. External reviewer attestation and runtime authorization remain separate mandatory pre-activation gates (`NOT_AUTHORIZED`).
2. **`PA-SCHEDULE-SP-CREDIT-DISCREPANCY-2026` (Pennsylvania Schedule SP Tax Forgiveness Credit Boundary — `RESOLVED` in `FIN-01-TAX-015B.2`, `blocksRuntimeAuthorization: false`):**
   - **Verified Statutory Authority (retained & byte-hashed in repo):** PA DOR REV-631 (PO+) 11-21 (`pa-rev-631-tax-forgiveness.pdf`, SHA-256 `9e1a30a0e46a1486d3610792712a8ce0be8694cd935015925110717458b72c39`), PA DOR Tax Forgiveness guidance (`pa-tax-forgiveness.html`, SHA-256 `89d35504414a91347570c782096849ff4c2114000c1ceeb1422b21296a3c8e5e`, Parts A–D & Tables 1–2), PA Gross Compensation guide (`pa-gross-compensation.html`), and REV-581 (`pa-rev-581-official.pdf`), citing `72 P.S. §§ 7302, 7304`.
   - **Mechanics & Input Sufficiency:** Nonrefundable percentage tax forgiveness (`$6,500` unmarried / `$13,000` married base + `$9,500` per qualifying dependent child — scaling linearly beyond 9 children per `72 P.S. § 7304(d)(1)` — reduced 10% per `$250` whole-dollar step up to `+$2,250`). Reuses existing `taxpayerCanBeClaimedAsDependent` catalog key on PA as `OPTIONAL_OVERRIDE` (covering `single` & `marriedFilingJointly`, `reconfirmOnTaxYearChange: true`) with conditional evaluator enforcement — zero new catalog keys or DB migrations required.
   - **Resolution (`FIN-01-TAX-015B.2`):** Implemented data-driven Step 11 Schedule SP tax forgiveness in `annualStateTaxEvaluator.ts`, externalized all 6 annual parameters (`scheduleSpBaseSingleDollars`, `scheduleSpBaseMfjDollars`, `scheduleSpPerChildDollars`, `scheduleSpStepDollars`, `scheduleSpStepPct`, `scheduleSpMaxPhaseoutDollars`) with malformed-parameter fail-closed validation in both evaluator and V2 ruleset validator (`validate.ts`), preserved strict MFS fail-closed (`PA-2026-spouseEligibilityIncome`), eliminated silent coercion of `undefined` dependent-filer status to `false` across `annualStateTaxEvaluator.ts`, `standardW2EstimationProfile2026.ts`, and `trustedRuntimeTaxEngine.ts`, added Schedule SP Line 10 fail-closed when PA compensation is reduced below gross W-2 wages inside the threshold range (`PA-2026-scheduleSpEligibilityIncome`), added ambiguous `otherQualifyingDependents > 0` fail-closed inside the expanded ceiling (`PA-2026-scheduleSpEligibleDependentChildrenCount`), and verified exact-cent cross-engine parity.
3. **`PA-WPTC-EITC-COMPLETENESS-DISCREPANCY-2026` (Pennsylvania Working Pennsylvanians Tax Credit / State EITC Completeness — `RESOLVED` in `FIN-01-TAX-015C.2`, hardened for immutability in `FIN-01-TAX-015C.4`, `blocksRuntimeAuthorization: false`):**
   - **Resolution (`FIN-01-TAX-015C.2` / `FIN-01-TAX-015C.4`):** Established authoritative 2026 federal EITC completed-phaseout thresholds (`$62,974` non-MFJ / `$70,244` MFJ per retained `irs-rp-25-32.pdf` Rev. Proc. 2025-32 § 4.06(1)) on the uniquely identified inactive `2026.3` candidate (`us-federal-w2-2026-v3-eitc-candidate`) while keeping historical `2026.1` and active `2026.2` strictly immutable, created the reusable year-agnostic `federalEitcDependency.ts` evaluator requiring explicitly bound tax-year-compatible ruleset provenance (zero static fallback or detached threshold overrides), declared validated `FEDERAL_EITC` metadata on PA (alongside IN, IA, and MI) with zero duplicated federal thresholds, and verified exact cross-engine fail-closed parity (preserving `taxBeforeCreditsCents` and Schedule SP safeguards while evaluating confirmed federal AGI rather than PA Box 16 or gross wages). Separate pre-activation blockers remain OPEN: enrolled 2025 PA budget act / codified WPTC statute and dated 2026 PA-40 / Schedule SP / Schedule WPTC captures, local EIT/LST, PA employee UC payroll, independent external tax reviewer attestation, and explicit runtime authorization.
4. **`IN-EITC-V2-PARITY-DISCREPANCY-2026` (Indiana V2 Evaluator EITC Dependency Parity — `RESOLVED` in `FIN-01-TAX-015C.2`, hardened in `FIN-01-TAX-015C.4`, `blocksRuntimeAuthorization: false`):**
   - **Resolution (`FIN-01-TAX-015C.2` / `FIN-01-TAX-015C.4`):** Added validated `FEDERAL_EITC` dependency metadata on IN's provisional 2026 packet (alongside PA, IA, and MI) and aligned both `annualStateTaxEvaluator.ts` and `standardW2EstimationProfile2026.ts` on `federalEitcDependency.ts` requiring an explicitly bound, tax-year-compatible annual federal ruleset (failing closed on `2026.1` / `2026.2` and evaluating cleanly under the inactive `2026.3` candidate). County local income taxes, dated 2026 statutory/form evidence, external tax reviewer attestation, and runtime authorization remain separate mandatory gates.

---

## 5. Implementation Status & Formal Closure (`FIN-01-TAX-014A / B / C / D`)

- **Phase 1 (`FIN-01-TAX-014A`, `e749b67`) — CLOSED:** Shared `lib/finance/taxInputs/` framework, V2 `requiredInputs` schema & mandatory-declaration validation, 15 verified 2026 packet declarations, evaluator missing-vs-zero / tax-year reconfirmation / per-earner PA / data-driven SC under-6 integration, and explicit `AZ-DEP-CREDIT-DISCREPANCY-2026` & `PA-SCHEDULE-SP-CREDIT-DISCREPANCY-2026` tracking.
- **Phase 2 (`FIN-01-TAX-014B`, `d0b1978`) — CLOSED:**
  - Added optional `stateSpecificInputs` (`StateSpecificInputBundle`) to `TakeHomePayInput` and `TakeHomePaySavingsScenarioInput` (existing JSONB storage, zero DB migrations, `schemaVersion = 1` backward-compatible).
  - Implemented strict server-side bundle validation (`parseStateSpecificInputBundleStructure`, `validateStateSpecificInputsForTier`, `pruneNonApplicableStateSpecificInputs`), wired into `calculate.ts`, `trustedRuntimeTaxEngine.ts`, `savedScenarios.ts`, `savedScenarioService.ts`, `comparison.ts`, and `/api/finance/take-home-pay-savings/{scenarios,scenarios/[scenarioId],comparison}` routes.
  - Wired cross-year rollover reconfirmation (`stripTimeSensitiveInputsOnTaxYearChange`) into `inspectSavedScenarioForLoad` (returning `reconfirmationRequiredKeys` while keeping `originalInput` and historical ruleset bindings immutable; preserving within-year inputs).
  - Preserved all existing scenario quotas (`0 / 5 / 20`), active-scenario bindings, downgrade retention, and production-authorized calculation behavior (`CA` SDI/PFL only; `0 / 51` state income taxes authorized).
- **Phase 3 (`FIN-01-TAX-014C`, `dfe5757` + `c536bcf`) — CLOSED (Founder Localhost Accepted 2026-12-03):**
  - Implemented `lib/finance/taxInputs/draft.ts` (`stateSpecificInputBundleToDraft`, `draftToStateSpecificInputBundle`, `hasPopulatedStateSpecificDraft`) preserving explicit blank/UNKNOWN (`undefined`) vs `"0"` / `"NO"` / `"YES"` semantics, field-keyed bound/mutual-exclusion errors, and automatic Advanced Tax Details expansion detection (`hasMissingAdvancedRequired`).
  - Built reusable DS 2.0 component `components/finance/StateSpecificTaxInputs.tsx` (+ `StateSpecificTaxInputs.module.css`) driven strictly by `resolveApplicableStateInputs(...)` (zero hardcoded state conditions or tax numbers) supporting household & per-earner fields, tri-state booleans, state badges, inline validation errors, reconfirmation badges, and entitlement disclosures.
  - Integrated into Calculator #1 (`TakeHomePaySavingsCalculator.tsx` & `TakeHomePaySavedScenarios.tsx`) without redesigning existing sections: SC/IN dependent counts inline, broader dependent-filer & PA per-earner overrides in Advanced Tax Details with auto-expand when required facts are missing, full Save/Load/Update/Reset/Comparison/Tax-Year-Rollover wiring, and strict `includeUnauthorizedPackets: false` during normal usage so unauthorized jurisdiction fields stay hidden.
  - Added isolated DEV-only Founder acceptance harness at `/dev/state-tax-inputs-preview` (`app/dev/state-tax-inputs-preview/page.tsx` + `components/finance/DevStateTaxInputsPreviewClient.tsx`), guarded by `process.env.NODE_ENV !== "development"` → `notFound()` (404 in production), covering `TX`, `SC`, `IN`, `PA`, `NY`, multi-state applicability, tier gating, and 2026→2027 rollover reconfirmation without computing or exposing unauthorized tax results.

---

## 6. Founder Localhost Acceptance Record (`FIN-01-TAX-014D`, 2026-12-03)

### 6.1 Visually Verified Results (Founder Localhost Acceptance — 8 Milestones PASS)

| # | Milestone / Surface | Observed Founder Result |
| --- | --- | --- |
| 1 | **`TX` (No State Income Tax)** — `/dev/state-tax-inputs-preview` | **PASS** — Zero inline and zero Advanced Tax Details state-specific fields rendered; clean empty states displayed. |
| 2 | **`SC` (2 Dependents — Inline Under-6)** — `/dev/state-tax-inputs-preview` | **PASS** — **Qualifying dependents under age 6** rendered inline under Household dependents; blank remained omitted (`null` bundle, missing required key), explicit `0` recorded `{ dependentUnderSixCount: 0 }`, out-of-range (`3 > 2`) showed inline bound error, and the **South Carolina Statutory Publication Blocker Preserved** notice remained visible. |
| 3 | **`IN` (2 Children — Inline First-Time)** — `/dev/state-tax-inputs-preview` | **PASS** — Visually tested **first-time qualifying dependent children** (`firstTimeAdditionalDependentChildCount`, rendered inline under Household dependents; not renter/homeowner details); blank vs explicit `0` vs valid positive vs out-of-range (`3 > 2`) bound validation verified. |
| 4 | **`PA` (Dual Earner — Per-Earner Overrides)** — `/dev/state-tax-inputs-preview` | **PASS** — Visually tested per-earner **W-2 Box 16 compensation overrides**, **supported pre-tax health deductions**, and **mutual-exclusion validation** across separate Earner 1 and Earner 2 cards under Advanced Tax Details (plus earner wage-bound validation; not Schedule SP). |
| 5 | **`NY` (Single vs MFJ / HOH — Auto-Expand Advanced)** — `/dev/state-tax-inputs-preview` | **PASS** — Visually tested **dependent-filer eligibility**, **automatic Advanced Tax Details expansion**, and **explicit `No` preservation**: Advanced Tax Details automatically expanded on `Single` while tri-state dependent-filer input was `Unknown` (`null` bundle, never coerced to `false`); selecting `No` preserved explicit `false` (and `Yes` populated `true`) and cleared auto-expand; switching to `Married filing jointly` or `Head of household` removed the field. |
| 6 | **Multi-State Deduplication (`SC + IN + PA + NY + WI + TX`)** — `/dev/state-tax-inputs-preview` | **PASS** — `SC` and `IN` rendered inline with state badges; `NY · WI` deduplicated onto a single tri-state field in Advanced Tax Details; `PA` rendered dual-earner cards; `TX` added zero fields; runtime tax calculation remained visibly blocked (`NOT_AUTHORIZED`). |
| 7 | **Free-Tier Entitlement Gating & 2026 → 2027 Tax-Year Rollover** — `/dev/state-tax-inputs-preview` | **PASS** — Free tier concealed Pro state-specific inputs behind the incomplete-calculation disclosure (`Entitlement-gated required inputs: Yes (Incomplete)`); simulating `2026 → 2027` rollover stripped time-sensitive inputs, displayed the reconfirmation banner and per-field **Reconfirm for new tax year** badges, and cleared badges once re-entered. |
| 8 | **Live Calculator #1 Baseline Regression (`TX`, Pro)** — `/finance/take-home-pay-savings` | **PASS** — Unauthorized jurisdiction fields remained completely hidden (`includeUnauthorizedPackets: false`). Verified Texas baseline under active ruleset **`2026.2`**: Gross W-2 income **`$100,000`**, Federal income tax **`$13,170`**, Federal payroll taxes **`$7,650`**, Known-tax take-home pay **`$79,180`**, with zero additional state-specific fields visible. |

### 6.2 Visually Verified vs Automated Test Coverage Distinction
- **Visually Verified by Founder on `localhost:3000`:** All 8 acceptance milestones above (UI placement, DS 2.0 styling, inline vs Advanced auto-expansion, explicit blank/zero/Yes/No inspector payloads, multi-state deduplication, Free-tier gating disclosure, 2026→2027 rollover reconfirmation UX, and live Calculator #1 Texas `2026.2` baseline numbers & unauthorized-field hiding).
- **Verified by Automated Tests Only (Not Visually Exercised in Browser):**
  - End-to-end evaluator math with double-authorized synthetic V2 fixtures (`IN`, `NY`, `PA`, synthetic published `SC` under-6 exemption, `IL`, `TX`), server-side API route tier/bounds/mutual-exclusion/stale-year rejection (`POST`/`PUT` scenarios & comparison), cross-year `inspectSavedScenarioForLoad` immutability, V2 ruleset validator mandatory-declaration rejection, and `NODE_ENV !== "development"` → `notFound()` production 404 guard (`110 / 110` tests PASS across `16` suites in `phase3UiContracts.test.ts`, `phase2RuntimeAndScenarios.test.ts`, `taxInputs.test.ts`, and Finance regressions; ESLint `0` errors; `tsc --noEmit` `0` errors).

### 6.3 Outstanding Verification Item & Preserved Blockers
- **State & Local Tax Presentation Verification Item (`FIN-01-TAX-016A` / `FIN-01-TAX-016B`):** Assessed and implemented reusable 5-state presentation (`COMPLETE_CALCULATED`, `COMPLETE_NOT_APPLICABLE`, `PARTIAL_CALCULATED`, `PARTIAL_NOT_APPLICABLE`, `ALL_UNAVAILABLE`) across Calculator #1's summary card, coverage popover, `<details>` breakdown, and saved scenario comparison (suppressing financial winner indicators/rankings whenever coverage is incomplete and fixing US state names via `getJurisdictionLabel`); pending Founder localhost browser visual verification.
- **Preserved Statutory Evidence, Reconciliation & Authorization Blockers (Unchanged):**
  1. **Wisconsin (`WI`) official byte-hashed evidence capture (`50 / 51` `RESEARCHED`, `1 / 51` `NOT_RESEARCHED`):** Blocked on host DNS (`net::ERR_NAME_NOT_RESOLVED` on `revenue.wi.gov` / `docs.legis.wisconsin.gov`); automated retries halted; `evidencePacketSha256` remains `null`.
  2. **South Carolina (`SC`) statutory publication blocker (`S.C. Code § 12-6-1140(13)`):** Dependent-household calculation remains fail-closed pending SCDOR's Dec 15 published 2026 C-CPI-U dependent exemption (`SC-2026-publishedDependentExemption`).
  3. **Missouri (`MO`) & Tier B direct-portal pre-attestation gaps:** `dor.mo.gov` (HTTP 403 Imperva WAF Error 16) / `revisor.mo.gov` (`net::ERR_CONNECTION_CLOSED`) and final 2026 annual resident instruction PDFs for Tier B states remain required prior to external reviewer attestation.
  4. **Calculation & Completeness Discrepancies (`blocksRuntimeAuthorization: true`):** `0` currently `OPEN` (`AZ-DEP-CREDIT-DISCREPANCY-2026` resolved in `FIN-01-TAX-015A`, `PA-SCHEDULE-SP-CREDIT-DISCREPANCY-2026` resolved in `FIN-01-TAX-015B.2`, and `PA-WPTC-EITC-COMPLETENESS-DISCREPANCY-2026` + `IN-EITC-V2-PARITY-DISCREPANCY-2026` resolved in `FIN-01-TAX-015C.2` via the reusable federal EITC dependency framework across `PA`, `IN`, `IA`, and `MI`; all affected states remain `NOT_AUTHORIZED` pending dated 2026 statutory/form captures, local/payroll exclusions, and independent external tax reviewer attestation).
  5. **External Tax Reviewer Attestation & Runtime Authorization (`0 / 51`):** All 51 state packets remain `reviewerAttested: false` and `runtimeAuthorization: "NOT_AUTHORIZED"`; no publication, runtime activation, production migrations, remote push, or production deployment performed.
