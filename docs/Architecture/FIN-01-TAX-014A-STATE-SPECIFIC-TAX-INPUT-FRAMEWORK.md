# FIN-01-TAX-014A — Conditional State-Specific Tax Input Framework

**Date:** 2026-12-03  
**Status:** Founder Approved — Phases 1 (`e749b67`), 2 (`d0b1978`), & 3 (`FIN-01-TAX-014C`) Implemented; Ready for Founder Localhost UI Acceptance  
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

1. **`AZ-DEP-CREDIT-DISCREPANCY-2026` (Arizona Dependent Credit Integration Discrepancy — `blocksRuntimeAuthorization: true` for AZ full liability):**
   - `provisionalStateParameterPackets2026.ts` classifies `AZ` as `BOUNDED_FULL_LIABILITY` and stores `dependentCreditUnder17MaxCents` (`$125`), `dependentCreditOtherMaxCents` (`$25`), and AGI phaseout thresholds (`$200k/$400k`).
   - `standardW2EstimationProfile2026.ts` computes the Arizona dependent credit and requires explicit `AZ-2026-dependentUnderSeventeenCount` when AGI `< $220k/$420k`.
   - `annualStateTaxEvaluator.ts` currently computes only `taxBeforeCreditsCents` (`2.50%` of taxable income) and does **not** yet apply post-tax dependent credits.
   - **Required remediation before AZ runtime activation:** Either extend `annualStateTaxEvaluator.ts` to evaluate post-tax credits (consuming explicit `qualifyingChildrenUnder17` without silent `?? 0` coercion) or reclassify AZ's V2 packet output explicitly as tax-before-credits until credit evaluation is wired.
2. **`PA-SCHEDULE-SP-CREDIT-DISCREPANCY-2026` (Pennsylvania Schedule SP Tax Forgiveness Credit Boundary — `blocksRuntimeAuthorization: true` for PA full liability):**
   - `provisionalStateParameterPackets2026.ts` classifies `PA` as `BOUNDED_FULL_LIABILITY` and stores `scheduleSp*` thresholds, whereas `annualStateTaxEvaluator.ts` evaluates `taxBeforeCreditsCents` (3.07% of PA taxable compensation) without yet applying Schedule SP tax forgiveness credits (which also require `taxpayerCanBeClaimedAsDependent` and MFS spouse-income exclusions).

---

## 5. Implementation Status & Phase 3 Handoff Scope

- **Phase 1 (`FIN-01-TAX-014A`, `e749b67`) — COMPLETE:** Shared `lib/finance/taxInputs/` framework, V2 `requiredInputs` schema & mandatory-declaration validation, 15 verified 2026 packet declarations, evaluator missing-vs-zero / tax-year reconfirmation / per-earner PA / data-driven SC under-6 integration, and explicit `AZ-DEP-CREDIT-DISCREPANCY-2026` tracking.
- **Phase 2 (`FIN-01-TAX-014B`, 2026-12-02) — COMPLETE:**
  - Added optional `stateSpecificInputs` (`StateSpecificInputBundle`) to `TakeHomePayInput` and `TakeHomePaySavingsScenarioInput` (existing JSONB storage, zero DB migrations, `schemaVersion = 1` backward-compatible).
  - Implemented strict server-side bundle validation (`parseStateSpecificInputBundleStructure`, `validateStateSpecificInputsForTier`, `pruneNonApplicableStateSpecificInputs`), wired into `calculate.ts`, `trustedRuntimeTaxEngine.ts`, `savedScenarios.ts`, `savedScenarioService.ts`, `comparison.ts`, and `/api/finance/take-home-pay-savings/{scenarios,scenarios/[scenarioId],comparison}` routes.
  - Wired cross-year rollover reconfirmation (`stripTimeSensitiveInputsOnTaxYearChange`) into `inspectSavedScenarioForLoad` (returning `reconfirmationRequiredKeys` while keeping `originalInput` and historical ruleset bindings immutable; preserving within-year inputs).
  - Preserved all existing scenario quotas (`0 / 5 / 20`), active-scenario bindings, downgrade retention, and production-authorized calculation behavior (`CA` SDI/PFL only; `0 / 51` state income taxes authorized).
- **Phase 3 (`FIN-01-TAX-014C`, 2026-12-03) — COMPLETE (Pending Founder UI Acceptance):**
  - Implemented `lib/finance/taxInputs/draft.ts` (`stateSpecificInputBundleToDraft`, `draftToStateSpecificInputBundle`, `hasPopulatedStateSpecificDraft`) preserving explicit blank/UNKNOWN (`undefined`) vs `"0"` / `"NO"` / `"YES"` semantics, field-keyed bound/mutual-exclusion errors, and automatic Advanced Tax Details expansion detection (`hasMissingAdvancedRequired`).
  - Built reusable DS 2.0 component `components/finance/StateSpecificTaxInputs.tsx` (+ `StateSpecificTaxInputs.module.css`) driven strictly by `resolveApplicableStateInputs(...)` (zero hardcoded state conditions or tax numbers) supporting household & per-earner fields, tri-state booleans, state badges, inline validation errors, reconfirmation badges, and entitlement disclosures.
  - Integrated into Calculator #1 (`TakeHomePaySavingsCalculator.tsx` & `TakeHomePaySavedScenarios.tsx`) without redesigning existing sections: SC/IN dependent counts inline, broader dependent-filer & PA per-earner overrides in Advanced Tax Details with auto-expand when required facts are missing, full Save/Load/Update/Reset/Comparison/Tax-Year-Rollover wiring, and strict `includeUnauthorizedPackets: false` during normal usage so unauthorized jurisdiction fields stay hidden.
  - Added isolated DEV-only Founder acceptance harness at `/dev/state-tax-inputs-preview` (`app/dev/state-tax-inputs-preview/page.tsx` + `components/finance/DevStateTaxInputsPreviewClient.tsx`), guarded by `process.env.NODE_ENV !== "development"` → `notFound()` (404 in production), covering `TX`, `SC`, `IN`, `PA`, `NY`, multi-state applicability, tier gating, and 2026→2027 rollover reconfirmation without computing or exposing unauthorized tax results.
