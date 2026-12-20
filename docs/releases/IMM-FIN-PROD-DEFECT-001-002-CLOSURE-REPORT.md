# Production Release & Formal Closure Report — `IMM-FIN-PROD-DEFECT-001` & `IMM-FIN-PROD-DEFECT-002`

| Field | Value |
| --- | --- |
| **Defect IDs** | `IMM-FIN-PROD-DEFECT-001` (Shared 51-Jurisdiction Tax Applicability) & `IMM-FIN-PROD-DEFECT-002` (Canonical Ruleset `2026.6` Federal Dependent Credits) |
| **Closure Status** | **FORMALLY CLOSED — DEVELOPMENT COMPLETE · PRODUCTION ACCEPTED** |
| **Closure Date** | 2026-12-20 |
| **Deployed Commit** | `origin/main` `b29b61a` (hotfix branch `hotfix/imm-fin-prod-defect-001-002`) |
| **Production Worker** | Cloudflare Worker Version **`#215`** (`fe8356c4-d223-4f13-a915-fe5f7d2ae62f`, deployment `c33b1af1-1eb4-495d-b999-e00331b5454b`, `100%`, `2026-12-20T15:11:25Z`) |
| **Rollback Checkpoint** | Cloudflare Worker Version **`#214`** (`1138b75a-5f16-43ab-b4ae-6858f649dd36`, deployment `61aae080-30b8-4b39-8963-13b76b321378`, `origin/main` `f3cf13b`) + archived PROD ruleset `2026.5` (`a18894d6-bd3f-4823-be70-0aea2b59bb15`) |
| **Active PROD Ruleset** | `2026.6` (`us-federal-w2-2026-v6-dependent-credits`, PROD `rulesetId = 7eeccebf-1e9d-497f-90fa-d9211138abb8`) |

---

## 1. Architecture & Fix Summary

1. **Shared 51-Jurisdiction Tax Applicability (`IMM-FIN-PROD-DEFECT-001`):**
   - Created `lib/finance/taxEngine2026/jurisdictionApplicability.ts` as the single source of truth shared across Calculators #1, #2, and #3 (`34` confirmed `NOT_APPLICABLE` jurisdictions for `stateEmployeePayrollTax`, `localIncomeTax`, and `localEmployeePayrollTax`; `CA` SDI/PFL `VERIFIED` at `1.3%`; remaining `16`/`17` jurisdictions fail-closed `UNAVAILABLE`).
   - Updated `lib/finance/takeHomePay/jurisdictions.ts` and `lib/finance/takeHomePay/calculate.ts` (including synchronizing `localIncomeTaxCents` to `0` when `localIncomeTax` resolves `NOT_APPLICABLE`) without bypassing state income tax authorization controls.
   - Removed duplicated state-payroll override sets from Calculator #2 (`lib/finance/stateLocalTax/calculate.ts`) and Calculator #3 (`lib/finance/salaryLocation/calculate.ts`) and deduplicated `lib/finance/saltImport/localIncomeTaxNormalizer.ts`.
2. **Canonical Ruleset `2026.6` Federal Dependent Credits (`IMM-FIN-PROD-DEFECT-002`):**
   - Extended `FederalIncomeTaxParameters` (`lib/finance/taxRules/types.ts`), structural validation (`lib/finance/taxRules/validate.ts`, all-or-none invariant), and `toTakeHomePayTaxRuleset` (`lib/finance/taxRules/toTakeHomePayRuleset.ts`) with **no silent adapter fallback**.
   - Prepared immutable V2 ruleset `2026.6` (`lib/finance/taxRules/candidate2026Release.ts`) carrying authoritative 2026 federal nonrefundable Child Tax Credit (`$2,200/child`), Credit for Other Dependents (`$500/dependent`), phaseout thresholds (`$200,000` Single/HOH/MFS; `$400,000` MFJ), and `$50/$1,000` reduction (IRS Rev. Proc. 2025-32 / IRC § 24 / 2026 Schedule 8812).
   - Preserved historical `2026.5` (`canonicalSha256 = ad401796312d4d5f8e2bedfb0be54679e37c67ed9c1e329fef9ca1ebac8c32f3`) strictly immutable and reproducible.

---

## 2. Production Ruleset `2026.6` Provenance

- **Production `rulesetId`:** `7eeccebf-1e9d-497f-90fa-d9211138abb8`
- **DEV `rulesetId`:** `ba68a6d6-4def-42c1-a1da-7cf1986e165b`
- **`canonicalSha256`:** `a76327db60492704bc0ee65b30576541fce070d5a2c9326722ef48e0910b280e`
- **`sourceSha256`:** `7c57098dabc40f1827d6395bcf7a8f1d6c2fcb9aae14f3c9914e018469945473`
- **PROD Official-Source Verification:** `12090820-1870-4dee-ad4c-e96e6be97b0d` (`passed`, `evidenceSha256 = e3ca79d9d8b650108b01f5fcf8e3dc394a3eaf501167902f12de9e753d809763`)
- **Committed Technical Verification Bundle:** `scripts/research/artifacts/technical-verification-bundles/2026/release-2026.6-45-jurisdictions-technical-verification-bundle.json` (SHA-256 `8d307149c58a1e5d48175ccefa012b31fd5c640f554533f3484fe0f545b2b1ef`, `45/45` jurisdictions approved, `6` isolated `CO, IN, KY, MI, UT, WI` unchanged)
- **PROD Published Timestamp:** `2026-12-20T15:32:50.94385+00:00`
- **Historical PROD `2026.5`:** `a18894d6-bd3f-4823-be70-0aea2b59bb15` cleanly transitioned to `archived`.

---

## 3. Verification & Final Production UAT Evidence

- **Automated Regression Suite:** `439/439 PASS` (Finance + write-freeze + `hotfix2026V6Defects.test.ts`), `23/23 PASS` (Calc #3 integration on feature branch), `tsc --noEmit` PASS, ESLint PASS, `npm run build` PASS.
- **Pre-Activation & Post-Activation PROD Smoke:** `5/5` public routes HTTP `200`; Calc #2 API switched live from `2026.5` to `2026.6` (`a76327db...`); Calculator #3 strictly excluded (`/calculators/salary-location-comparison` HTTP `404` & authenticated `/finance/salary-location-comparison` HTTP `404`).
- **Rendered Production UI — Pro UAT (via sanctioned Subscription Testing Management on `admin.jodiba@gmail.com`):**
  - **Founder Reproduction** (`2026`, `Version 2026.6`, TX, ZIP `77433`, MFJ, `$100,000 + $10,000` W-2, full-year resident, `2` confirmed eligible children):
    - Gross: `$110,000.00` · Federal pre-credits: `- $8,840.00` · Child Tax Credit: `$4,400.00` · Federal after credits: `- $4,440.00` · FICA: `- $8,415.00` (`- $6,820.00` SS + `- $1,595.00` Med) · State/Local wage taxes: `$0.00` (`No state or local wage tax`, all 4 components `Not applicable`) · Annual Take-Home: **`$97,145.00`** · Monthly Take-Home: **`$8,095.42`** · Complete tax coverage: **YES**.
  - **Dependent-Credit Eligibility Modes:** `Unknown` (`$92,745.00`, `- $8,840.00` federal) and `Confirmed none` (`$92,745.00`, `- $8,840.00` federal) verified PASS.
  - **Unsupported Jurisdictions:** `WI` (`Unavailable` / `Partial · 3 of 4 not applicable`) and `PA` (`- $3,070.00` / `Partial · 1 of 4 known`) fail-closed verified PASS.
  - **Calculator #2 PROD UI:** TX Harris County MFJ complete (`$0.00 (None)` payroll/local, `6.25%–8.25%` sales, `1.50%` / `$7,524.50` property).
  - **Saved Scenario Lifecycle (`2026.6`):** Saved `UAT-TEMP-2026-6-TX`, reset, reloaded (`$97,145.00`), deleted, and confirmed `0 of 5 saved` restored.

### Explicitly Recorded Non-Blocking Limitation
- **Historical `2026.5` Saved-Scenario Loading in PROD UI:** Passed DEV live-Supabase verification and automated regression tests (`$0` CTC / `UNAVAILABLE`, `$8,840.00` federal tax, zero silent fallback), but was **not exercised in the Production UI** because no historical `2026.5` saved scenario existed in the authorized test account (`0` PROD baseline). **Founder-accepted as a non-blocking limitation.**

---

## 4. Security, IMMIFIN-GUARD & Restoration Compliance

- **IMMIFIN-GUARD:** Direct Supabase MCP access to PROD (`pmkxbxrejvybagqcysdv`) remained blocked and was respected without bypass; all Production ruleset publication ran exclusively through the authenticated `/admin/tax-rules` workflow.
- **Subscription Testing Restoration:** Temporary effective `PRO` testing tier on `admin.jodiba@gmail.com` was switched back to `FREE` and revoked on `/admin/subscription-test-accounts` (`Status: Revoked`, `Effective Testing Tier: FREE (Actual)`); `/account/billing` confirmed unchanged (`Current Plan: Free`, `$0`, `Inactive`), and `immifin.free.test+prod@gmail.com` remained untouched.
- **Calculator #3 & DEV Preservation:** Branch `feature/finance-calculator-03-salary-location`, DEV Migration 042, and all `4/4` published DEV COL datasets (`bea_rpp`, `bls_ce`, `dol_ndcp`, `hud_fmr`) remain preserved.
