# IMMIFIN Finance Calculator #2 — State & Local Tax (Functional & Technical Architecture Design)

| Field | Value |
| --- | --- |
| **Document** | Canonical Calculator #2 Functional & Technical Architecture Design |
| **Task ID** | `FIN-CALC-02-003` |
| **Status** | **FORMALLY CLOSED — DEVELOPMENT COMPLETE · PRODUCTION ACCEPTED (`2026-12-18`, `origin/main` `f3cf13b` / Worker `#214`)** |
| **Date** | 2026-12-18 (initial design 2026-12-15) |
| **Policy Standard** | `AGENTS.md` v2.3 (`FIN-01-RELEASE-002` — educational financial estimator standard) + Founder-Approved Free-First Data Strategy |
| **Shared Architecture** | [FINANCE_PLATFORM_ARCHITECTURE.md](./FINANCE_PLATFORM_ARCHITECTURE.md) (`FIN-ARCH-002`) |
| **Product Specification** | [FINANCE_PRODUCT_DESIGN.md](./FINANCE_PRODUCT_DESIGN.md) (§17, v0.4) |
| **Calculator Key** | `state-local-tax` |
| **Canonical Routes** | Public SEO: `/calculators/state-local-tax` · Authenticated Workspace: `/finance/state-local-tax` |
| **Owner** | Technical Architecture / Founder |

> **Governance Notice:** This document is a design specification only. No application code, database migrations, or dataset imports are authorized until the Founder approves this design and authorizes implementation.

---

## 1. Business Objective & Founder-Approved Scope

Calculator #2 (**State & Local Tax**) answers:

> *What taxes apply in this location, and what do those tax rates mean in real dollars?*

### 1.1 Locked Benchmarks & Core Rules
Calculator #2 **never** asks the user to enter gross income, living expenses, or savings. All single-location lookups and two-location comparisons use standardized IMMIFIN benchmarks:

| Benchmark / Rule | Approved V1 Specification | Governing Decision |
| --- | --- | --- |
| **Income-Tax Benchmark** | `$100,000` gross annual W-2 wage income (**Standardized IMMIFIN Reference Income**) | `FIN-DESIGN-001` §17 |
| **Filing Status** | **`Single` by default** (all tiers); **`Married Filing Jointly (MFJ)` toggle** available to **Free, Pro, and Power** (Public remains `Single` only) | `FIN-CALC-02-003` Decision #1 |
| **Residency Assumption** | **Automatic full-year resident assumption** with explicit disclosure (`"Assumes full-year resident, W-2 wage income, standard deduction"`) — no additional residency-confirmation gate | `FIN-CALC-02-003` Decision #2 |
| **Property-Tax Benchmark** | **`$500,000` Market Value** (**IMMIFIN $500K Reference Home**) using US Census ACS 5-year aggregate effective rates (`B25090 / B25082`), explicitly disclosed as estimated effective property tax on market value (not a statutory tax bill on assessed value; never called "median home value") | `FIN-CALC-02-002-B` Decision H1 |
| **Sales-Tax Display** | Percentage / rate (no spending benchmark). Multi-jurisdiction 5-digit ZIPs display exact **min–max combined rate range** with multi-jurisdiction disclosure | `FIN-DESIGN-001` §17 + Decision H4 |
| **Two-Location Comparison** | **Strictly TAX-ONLY**, **maximum of TWO (2) locations** (Pro & Power), using identical benchmarks (`$100K` Reference Income, `$500K` Reference Home, same filing status) | `FIN-DESIGN-002A` §17 |
| **Power AI** | Governed by existing platform Intelligence enablement flag (`accessAI` + Intelligence service gate); **not a V1 release dependency**. Reasons strictly over deterministic IMMIFIN outputs | `FIN-CALC-02-003` Decision #3 |
| **Canonical Routes** | Public SEO: `/calculators/state-local-tax` · Authenticated Finance Workspace: `/finance/state-local-tax` | `FIN-CALC-02-003` Decision #4 |

### 1.2 Free-First Data Coverage Boundaries (V1)
- **Zero additional recurring tax-data licensing costs** for V1; authoritative free government datasets only (restrictive commercial free ZIP CSVs such as Avalara free downloads are excluded).
- **Federal & State Income + FICA:** Reuses Calculator #1 published ruleset (`2026.6`: `45/51` authorized jurisdictions; `6/51` isolated `CO, IN, KY, MI, UT, WI` fail closed `UNAVAILABLE`) and the centralized 51-jurisdiction applicability catalog (`lib/finance/taxEngine2026/jurisdictionApplicability.ts`, removing duplicated state-payroll overrides under `IMM-FIN-PROD-DEFECT-001`).
- **Property Tax:** Nationwide county-level effective rate (`~3,143+` counties via public-domain Census ACS 5-year `B25090 / B25082`, plus 3–5 historical ACS vintages for Pro/Power). Suppressed Census sentinel rows (`-666666666`, `-888888888`, `-999999999`) fail closed `UNAVAILABLE`. Detailed property-tax districts (school/special districts) and exemptions/special rules are **formally deferred in V1** (`UNAVAILABLE` with educational disclosure; Decision H2).
- **Sales Tax (Expanded Free Nationwide — Decision H3):** `51/51` state base rates (including 5 states at `0%`: `AK, DE, MT, NH, OR`), all `24` Streamlined Sales Tax (SST) member states, all confirmed single-rate / no-local states (`NOT_APPLICABLE` / `0%` local), Texas (Comptroller bulk/Open Data), plus major non-SST states with reliable free bulk DOR datasets (e.g., `CA, FL, NY, IL, CO` and other verified bulk DOR files without exhaustive manual per-municipality maintenance). Uncovered fragmented jurisdictions fail closed `UNAVAILABLE`.
- **Local Income Tax (Expanded Free Nationwide — Decision H5):** Confirmed absence (`NOT_APPLICABLE` / `$0`) across ~34–35 no-local-income-tax states; consolidated state DOR bulk/schedule coverage for county-level and state-maintained jurisdictions (`MD`, `NY` [NYC/Yonkers], `OR` [Metro/Multnomah], `DE` [Wilmington], `MO` [St. Louis/Kansas City], `IA` [school district surtax where bulk-mappable], `IN`/`MI` where state-maintained while keeping Calculator #1's isolated state income-tax boundary untouched, plus `PA` DCED PSD / `OH` ODT Finder where reliably bulk-ingestible). Ambiguous ZIPs or local-only jurisdictions fail closed `UNAVAILABLE`.

---

## 2. Entitlement Matrix & Capability-First Enforcement

All tier gates MUST use centralized capability helpers in `lib/subscription/capabilities.ts` and `assertCapability.ts` — never scattered raw plan or Stripe-status checks (`AGENTS.md` §5).

### 2.1 New Named Capabilities to Add (`lib/subscription/capabilities.ts`)
| Capability Key | Free | Pro | Power | Enforces |
| --- | --- | --- | --- | --- |
| `accessFinanceStateLocalTaxPrecision` | `false` | `true` | `true` | ZIP / City-level lookup, combined state + local sales-tax rate, historical tax-rate trends, saved location lookups |
| `accessFinanceStateLocalTaxComparison` | `false` | `true` | `true` | Two-location tax-only comparison (`POST /api/finance/state-local-tax/comparison`) |
| `accessAI` *(existing)* | `false` | `false` | `true` | Power AI tax explanations (additionally gated by platform Intelligence enablement flag; non-blocking in V1) |

*(Note: Free tier authentication is enforced via Clerk session rather than a paid capability; Public SEO routes remain anonymously usable with `Single`-only state-level results and non-blocking locked previews for Free/Pro capabilities.)*

### 2.2 Tier Behavior Summary
| Capability | SEO Public | Free | Pro | Power |
| --- | --- | --- | --- | --- |
| State selection (`51/51`) + Federal/FICA/State income tax on `$100K` + State sales-tax rate | Included (`Single` only) | Included | Included | Included |
| Filing status toggle (`Single` / `MFJ`) | Locked (`Single` fixed) | Included | Included | Included |
| County selection + County ACS property tax (`$500K` annual & monthly) + County/local sales & income components | Locked Preview | Included | Included | Included |
| City / 5-digit ZIP lookup + Combined sales-tax rate (or min–max range) + Historical ACS property-tax trend + Saved locations (`0 / 5 / 20`) | Locked Preview | Locked Preview | Included | Included |
| Two-location tax-only comparison (strictly max 2) | Locked Preview | Locked Preview | Included | Included |
| Detailed property-tax districts & exemptions/special rules | Locked Preview | Locked Preview | `UNAVAILABLE` *(V1 deferred — H2)* | `UNAVAILABLE` *(V1 deferred — H2)* |
| IMMIFIN AI tax structure & comparison explanation | Locked Preview | Locked Preview | Locked Preview | Included when platform Intelligence flag is enabled *(non-blocking V1)* |

---

## 3. Architecture & Module Map (Maximizing Reuse, Minimizing Complexity)

| Layer | Reuse vs. New | Files / Components | Responsibility |
| --- | --- | --- | --- |
| **Core Money & Result Primitives** | **Reuse As-Is** | `lib/finance/calculationFoundation.ts`, `lib/finance/rulesetVersioning.ts` | `MoneyCents`, half-away-from-zero rounding, `scaleCents`, `CalculationResult<T>`, provenance comparison. |
| **Federal/State Income & FICA Engine** | **Reuse As-Is** | `lib/finance/taxEngine2026/*`, `lib/finance/taxRules/*`, `lib/finance/takeHomePay/trustedRuntimeTaxEngine.ts` | Evaluates `$100K` benchmark (`Single`/`MFJ`, `fullYearResidentConfirmed: true`) through existing double-authorization gate (`45/51` authorized, `6/51` fail-closed `UNAVAILABLE`). |
| **HUD-USPS ZIP-County Data** | **Reuse Table + Normalizers** | `zip_crosswalk_versions`, `zip_county_crosswalk`, `county_fips_names`, `lib/h1b/geo/normalizeWorksiteZip.ts`, `normalizeCountyFips.ts` | Shared nationwide 5-digit ZIP → County FIPS crosswalk (`2026 Q2` live). |
| **Finance Geographic Resolver** | **New (Lean)** | `lib/geo/financeGeography.ts` | Reads active `zip_crosswalk_versions` + `zip_county_crosswalk` + populated `county_fips_names` **decoupled from H-1B OFLC pairing**. Returns deterministic `AUTO`, `CHOICE_REQUIRED`, or `UNAVAILABLE`. |
| **Calculator #2 Domain Engine** | **New (Pure)** | `lib/finance/stateLocalTax/{types,calculate,comparison,salesTax,propertyTax,localIncomeTax,disclosures}.ts` | Stateless integer-cent orchestration combining Calculator #1 income/payroll output with versioned SALT datasets; enforces max-2 comparison and fail-closed `UNAVAILABLE` handling. |
| **Saved Scenarios** | **Extend Shared** | `lib/finance/savedScenarios.ts`, `lib/finance/savedScenarioService.ts`, `calculator_saved_scenarios` | Generalize service by `calculator_key` (`take-home-pay-savings` + `state-local-tax`), reusing `0/5/20` quotas, non-destructive downgrade, and immutable version provenance. |
| **Admin Refresh & Governance** | **Extend Existing** | `components/admin/AdminDataRefreshCenter.tsx`, `lib/data/dataFreshness.ts`, `app/api/admin/salt-datasets/**` | Freshness visibility + bulk upload/normalize/validate/preview/atomic-publish workflow for ACS Property Tax, SST/DOR Sales Tax, Local Income Tax, and Census Gazetteer. |
| **UI Shell & Legal** | **Reuse As-Is** | `FinanceSidebar`, `FinanceDisclosuresSection`, `UniversalDisclaimerScreen` (`V1.2`), close `X` link (`AGENTS.md` §15) | DS 2.0 layout, non-blocking disclosures, shared Terms modal. |
| **Calculator #2 UI & Routes** | **New (Thin)** | `app/calculators/state-local-tax/page.tsx`, `app/finance/state-local-tax/page.tsx`, `components/finance/StateLocalTax*.tsx`, `app/api/finance/state-local-tax/**` | Server Component routes resolve active dataset versions and pass read-only metadata into small interactive Client Components. |

---

## 4. Geographic Resolution Architecture

1. **Decoupling from H-1B OFLC:** Existing `lib/h1b/geo/resolveWorksiteGeography.ts` enforces pairing between HUD-USPS and OFLC wage datasets (`APPROVED_GEOGRAPHY_DATASET_PAIR`). Finance Calculator #2 MUST NOT depend on H-1B OFLC wage datasets. Instead, `lib/geo/financeGeography.ts` reads solely from the active `zip_crosswalk_versions` row (`status = 'active'`), `zip_county_crosswalk`, and `county_fips_names`.
2. **Populating `county_fips_names`:** Table `county_fips_names` already exists in migration `021` but is currently empty. An annual bulk loader from public-domain **US Census Gazetteer County files** will populate official legal county names (`~3,144` rows) keyed by `(gazetteer_vintage, county_fips)`.
3. **Resolution Flow by Tier:**
   - **State-only (Public / Free / Pro / Power):** Validated against `US_STATE_AND_DC_CODES` (`51`).
   - **State + County (Free / Pro / Power):** Validated against `county_fips_names` for selected `state_ab`.
   - **5-Digit ZIP (Pro / Power):** Normalized via `normalizeWorksiteZip()` (accepts `#####`, `#####-####`, `#########`; strips `+4`; preserves leading zeros as `TEXT`). Queries `zip_county_crosswalk`:
     - `1` county → `AUTO` (resolves `county_fips`, `state_ab`, `county_name`).
     - `>1` counties → `CHOICE_REQUIRED` (returns sorted county options; user selects county before county-level taxes finalize).
     - `0` rows → `UNAVAILABLE`.
   - **City / Place Refinement (Pro / Power, Optional):** Where a covered sales-tax or local-income-tax state provides place-level rows inside the resolved county/ZIP, the API returns available city/municipality options so the user can narrow a multi-jurisdiction rate range to a specific city. Postal ZIP is never treated as a guaranteed single city or taxing district.

---

## 5. Data Architecture & Additive Supabase Schema (Migration `039+`)

Designed for **future readiness without speculative provider abstractions**: calculators read normalized IMMIFIN tables keyed by immutable dataset versions. A future commercial provider (Avalara, ATTOM, Symmetry) can populate the exact same normalized contract via a new ingestion adapter without changing calculation engines, API responses, saved scenarios, or UI.

### 5.1 Proposed Additive Tables (`supabase/migrations/*_039_finance_salt_datasets.sql`)
1. **`finance_salt_dataset_versions`** — Governed version registry per `dataset_domain` (`'property_tax_acs' | 'sales_tax' | 'local_income_tax'`), holding `id`, `dataset_domain`, `version_label` (e.g., `acs-5yr-2023`, `sales-2027-q1`, `local-income-2026.1`), `effective_start`, `effective_end`, `source_summary`, `source_sha256`, `canonical_sha256`, `status` (`'imported' | 'published' | 'archived'`), `validation_report jsonb`, `imported_at`, `published_at`, `published_by_clerk_user_id`.
   - Partial unique index: at most **one `'published'` version per `dataset_domain`** at a time (immutability trigger prevents mutating published rows, mirroring `finance_tax_rulesets`).
   - Historical ACS vintages remain queryable (`status IN ('published', 'archived')`) to power Pro/Power multi-year property-tax trends.
2. **`finance_salt_property_tax_rates`** — Keyed by `(dataset_version_id, county_fips)`:
   - `state_ab text`, `county_fips text` (`^[0-9]{5}$`), `acs_year integer`, `aggregate_taxes_paid_dollars bigint`, `aggregate_home_value_dollars bigint`, `effective_rate_ppm integer` (parts per million, e.g., `11250` = `1.1250%`, avoiding float drift), `availability text` (`'VERIFIED' | 'UNAVAILABLE'`), `unavailability_reason text`, `source_table text`.
3. **`finance_salt_sales_tax_rates`** — Keyed by `(dataset_version_id, scope_type, state_ab, county_fips, place_key, zip_code)`:
   - `scope_type text` (`'state' | 'county' | 'city' | 'zip_summary'`), `state_ab text`, `county_fips text`, `place_name text`, `zip_code text`, `state_rate_ppm integer`, `local_rate_min_ppm integer`, `local_rate_max_ppm integer`, `combined_rate_min_ppm integer`, `combined_rate_max_ppm integer`, `jurisdiction_count integer`, `availability text` (`'VERIFIED' | 'NOT_APPLICABLE' | 'UNAVAILABLE'`), `source_code text` (`'SST' | 'TX_COMPTROLLER' | 'STATE_DOR' | 'STATUTE_NO_LOCAL'`), `effective_date date`.
   - *Design simplification:* Pre-computing `min/max` combined rates per `(zip_code, county_fips)` during bulk Admin ingestion keeps Cloudflare Worker runtime queries to a single indexed `SELECT` (sub-10ms, zero large CSV parsing in Workers).
4. **`finance_salt_local_income_tax_rates`** — Keyed by `(dataset_version_id, scope_type, state_ab, county_fips, place_key)`:
   - `scope_type text` (`'state_none' | 'county' | 'city' | 'school_district' | 'regional'`), `state_ab text`, `county_fips text`, `place_name text`, `tax_model text` (`'none' | 'flat_gross' | 'flat_state_taxable' | 'pct_of_state_tax' | 'progressive_brackets' | 'flat_dollar_fee' | 'threshold_surtax'`), `rate_ppm integer`, `model_params jsonb` (e.g., NYC progressive brackets, OR SHS threshold), `availability text` (`'VERIFIED' | 'NOT_APPLICABLE' | 'UNAVAILABLE'`), `source_reference text`.

### 5.2 Security & Write-Freeze Controls (`AGENTS.md` §9, `FINANCE_PLATFORM_ARCHITECTURE.md` §6.2)
- Enable RLS on all new tables with **zero** `anon`/`authenticated` mutation grants.
- All Admin imports/publications execute strictly via `SECURITY DEFINER` RPCs (`SET search_path = ''`) granted to `service_role` only.
- Register every new mutating RPC in `lib/platform/writeFreeze.ts` (`MUTATING_SUPABASE_RPCS`):
  - `import_finance_salt_dataset`
  - `publish_finance_salt_dataset`
  - `import_census_gazetteer_counties`

---

## 6. Deterministic Calculation Engine & Formulas (`lib/finance/stateLocalTax/*`)

All monetary arithmetic uses integer `MoneyCents` (`lib/finance/calculationFoundation.ts`), rounded half away from zero. No floating-point dollar arithmetic.

1. **Standardized Reference Income Evaluation (`$100,000` = `10_000_000` cents):**
   - Calls existing Calculator #1 trusted runtime engine with `annualGrossIncomeCents = 10_000_000`, `filingStatus = 'single' | 'marriedFilingJointly'` (Public locked to `'single'`), `fullYearResidentConfirmed = true`, `dependentCreditEligibility = 'CONFIRMED_NONE'`, `stateSpecificInputs = {}`.
   - Returns: `federalIncomeTaxCents`, `socialSecurityTaxCents` (`6.2%` = `$6,200`), `medicareTaxCents` (`1.45%` = `$1,450`), `additionalMedicareTaxCents` (`$0` at `$100K`), `stateIncomeTaxCents` (`MoneyCents | null`), `stateEmployeePayrollTaxCents` (`MoneyCents | null`), plus `stateIncomeRateSummary` (statutory structure: No Income Tax / Flat / Progressive + min–max statutory rate range, kept conceptually separate from effective tax on `$100K`).
   - Preserves `6/51` isolated states (`CO, IN, KY, MI, UT, WI`) as `UNAVAILABLE` (`amountCents: null`).
2. **Local Income Tax Evaluation (`$100,000` Reference Income):**
   - `state_none` → `NOT_APPLICABLE` (`$0`).
   - `flat_gross` → `scaleCents(10_000_000, rate_ppm / 1_000_000)`.
   - `flat_state_taxable` (e.g., `MD`) → `scaleCents(stateTaxableIncomeCents, rate_ppm / 1_000_000)` (falls back to `UNAVAILABLE` if state taxable base is unavailable).
   - `pct_of_state_tax` (e.g., Yonkers, IA surtax) → `scaleCents(stateIncomeTaxCents, rate_ppm / 1_000_000)` (fails closed `UNAVAILABLE` if state income tax is `UNAVAILABLE`).
   - `progressive_brackets` (e.g., NYC) → integer-cent bracket sum using the same bracket primitive as federal/state tax.
   - `threshold_surtax` (e.g., OR Metro SHS / Multnomah PFA) → evaluates against filing-status statutory threshold (`$0` at `$100K` for Single `$125K` / MFJ `$200K` thresholds, explicitly disclosed as `VERIFIED / $0 below statutory threshold`).
   - Missing or ambiguous municipal/ZIP mapping → `UNAVAILABLE` (`amountCents: null`, never `$0`).
3. **Income + Payroll Rollup:**
   - `totalKnownIncomeAndPayrollTaxesCents = federal + socialSecurity + medicare + additionalMedicare + (stateIncome ?? 0) + (statePayroll ?? 0) + (localIncome ?? 0)`.
   - `estimatedAfterTaxReferenceIncomeCents = 10_000_000 - totalKnownIncomeAndPayrollTaxesCents`.
   - Emits explicit partial-estimate disclosure whenever any income/payroll component is `UNAVAILABLE`.
4. **Sales Tax Evaluation (Rate / Range Only):**
   - State rate (`51/51`) always shown.
   - County / City / ZIP combined rate shown per tier entitlement and dataset availability:
     - If `combined_rate_min_ppm === combined_rate_max_ppm` → exact combined rate.
     - If `combined_rate_min_ppm < combined_rate_max_ppm` → **min–max range** + explicit multi-jurisdiction disclosure (Decision H4).
     - If state/local data not onboarded → `UNAVAILABLE` (state base rate still shown).
5. **Property Tax Evaluation (`$500,000` Market-Value Reference Home = `50_000_000` cents):**
   - When county ACS row is `VERIFIED`:
     - `estimatedAnnualPropertyTaxCents = scaleCents(50_000_000, effective_rate_ppm / 1_000_000)`.
     - `estimatedMonthlyPropertyTaxCents = Math.round(estimatedAnnualPropertyTaxCents / 12)` (via deterministic integer division half away from zero).
   - When county ACS row is suppressed/missing → `UNAVAILABLE` (`null`).
   - Detailed property-tax districts & exemptions → `UNAVAILABLE` (V1 deferred disclosure, Decision H2).
6. **Two-Location Comparison (`comparison.ts`):**
   - Accepts strictly `[locationA, locationB]` (rejects `length !== 2` server-side with HTTP `400`).
   - Evaluates both locations under identical `filingStatus` and active ruleset/dataset versions, returning per-component deltas (`locationB - locationA`) strictly where both sides are known (`null` delta if either side is `UNAVAILABLE`).

---

## 7. API Contracts & Saved Scenarios

All routes enforce server-side validation, Clerk auth where required, and capability checks (`assertCapability`):

| Route | Auth / Capability | Purpose |
| --- | --- | --- |
| `GET /api/finance/state-local-tax/geography` | Public (state/county list) · Pro/Power (`accessFinanceStateLocalTaxPrecision` for ZIP/city lookup) | Resolves counties by state, or 5-digit ZIP → county (`AUTO` / `CHOICE_REQUIRED` / `UNAVAILABLE`) + optional covered cities. |
| `POST /api/finance/state-local-tax/calculate` | Public (state + `Single` only) · Free (adds county + `MFJ`) · Pro/Power (adds ZIP/city, combined sales rate, ACS history) | Server-authoritative deterministic single-location calculation with full dataset provenance. |
| `POST /api/finance/state-local-tax/comparison` | Auth + `accessFinanceStateLocalTaxComparison` (Pro/Power) | Deterministic tax-only comparison of **exactly two** locations. |
| `GET / POST /api/finance/state-local-tax/scenarios` & `GET / PATCH / DELETE /.../scenarios/[scenarioId]` | Auth + `accessFinanceStateLocalTaxPrecision` (Pro/Power) | Reuses `calculator_saved_scenarios` (`calculator_key = 'state-local-tax'`), `0/5/20` quotas (`applySavedScenarioQuota()`), and immutable ruleset + SALT dataset version provenance. |

**Saved Scenario Generalization:** Extend `lib/finance/savedScenarioService.ts` cleanly to accept `calculatorKey` and store `saltDatasetVersionIds` inside the existing JSONB payload alongside `tax_ruleset_id`, preserving Calculator #1's existing `take-home-pay-savings` behavior with zero breaking changes. Per **Founder confirmation (`FIN-CALC-02-004`)**, saved-scenario quotas (`0 / 5 / 20` for Free / Pro / Power) apply **per calculator (`calculator_key`)**. Incomplete tax totals MUST be clearly identified (`isPartialEstimate: true` / explicit disclosure banner) whenever any component is `UNAVAILABLE`, and historical data periods MUST be labeled with their exact authoritative period (e.g., `2019–2023 ACS 5-Year`, `2027 Q1`, `2026`).

---

## 8. Admin Refresh, UI/UX & Validation Standards

- **Admin Data Refresh Center (`/admin/data-refresh`):** Add 3 dataset freshness cards (`US Census ACS Property Tax`, `State & Local Sales Tax (SST + DOR)`, `Local Income Tax Schedules`) plus `Census Gazetteer County Names` to `lib/data/dataFreshness.ts` and `AdminDataRefreshCenter.tsx`, backed by bulk upload/normalize/validate/preview/atomic-publish Admin APIs (`requireAdmin()`). Zero manual record-by-record editing.
- **DS 2.0 UI & Legal Shell:** Mount `/calculators/state-local-tax` (Public SEO) and `/finance/state-local-tax` (Authenticated Workspace) using `FinanceSidebar`, `FinanceDisclosuresSection`, Universal Disclaimer `V1.2` (no per-calculator legal modal), and the mandatory top-right close `X` link (`aria-label="Close and return to calculators"`, `h-9 w-9`, `/calculators` default; `AGENTS.md` §15).
- **Power AI Slot:** Render the Power AI tax-explanation panel **only** when `accessAI` is true AND the existing platform Intelligence enablement flag is active; otherwise show a clean non-blocking status/locked preview without blocking V1 release.
- **Validation & Workers Compatibility:**
  - Unit & contract tests via `npx tsx --conditions=react-server --test` covering every tax model, `UNAVAILABLE` fail-closed path, multi-county ZIP disambiguation, multi-jurisdiction ZIP min–max range, max-2 comparison enforcement, and tier capability stripping.
  - Disposable PostgreSQL 17 migration/RLS/write-freeze contract tests before any DEV/PROD apply.
  - Worker CPU/bundle safety: zero bulk CSVs bundled in Next.js/OpenNext build; all lookups run as indexed Supabase queries.
  - Full release checks: `npx tsc --noEmit`, `npm run lint`, Finance + Legal + Write-Freeze regression, and `npx @opennextjs/cloudflare build`.

---

## 9. Material Design Gaps & Implementation Risks (For Founder Visibility)

1. **`county_fips_names` Is Currently Empty in DEV/PROD:** Migration `021` created `county_fips_names`, but it has `0` rows. Populating it from Census Gazetteer is a lightweight Phase 1 prerequisite before Free-tier county dropdowns work.
2. **Interaction Between Calculator #1 Isolated States (`6/51`) and Local Income Tax:** `IN`, `KY`, and `MI` are currently isolated (`UNAVAILABLE`) in Calculator #1 ruleset `2026.5`. Even where `IN` (92 counties) or `MI` (cities) have clean free local income-tax schedules, a local tax calculated on state taxable income or displayed alongside an `UNAVAILABLE` state income tax must clearly disclose that state income tax is `UNAVAILABLE` (and fail closed if the local formula depends on an unavailable state tax base). Calculator #1 ruleset verification is intentionally **not** reopened under Calculator #2.
3. **Non-SST State DOR Schema Heterogeneity (Expanded H3 & H5):** SST (24 states) shares one standard schema, whereas major non-SST states (`TX, CA, FL, NY, IL, CO`) and bulk local-income registers (`PA` DCED PSD, `OH` ODT Finder) each have distinct file layouts. Implementing modular per-source normalizer scripts under `scripts/finance/salt-import/` avoids runtime complexity and lets states be onboarded cleanly in phased waves while keeping the database contract uniform.
4. **Historical Tax-Rate Depth at V1 Launch:** County property-tax history is immediately rich (3–5 historical Census ACS 5-year vintages available on day one). Quarterly sales-tax and annual local-income-tax history will accumulate forward from V1 publication unless prior quarterly SST archives are optionally backfilled.
5. **5-Digit ZIP vs. Municipal/PSD Boundaries:** In states with dense municipal/school-district income taxes (`PA`, `OH`, `IA`), a 5-digit postal ZIP often overlaps multiple municipalities or school districts. Without street-address geocoding, Calculator #2 must require explicit city/municipality selection (when available) or fail closed to `UNAVAILABLE` rather than guessing.
6. **Saved Scenario Quota Scope Across Calculators:** Existing `SAVED_SCENARIO_LIMIT_BY_TIER` (`0 / 5 / 20`) is enforced per `calculator_key` in Calculator #1 (`take-home-pay-savings`). Confirmed per-calculator `0 / 5 / 20` quota isolation by Founder approval.

---

## Addendum — FIN-CALC-02-008: Nationwide ACS 5-Year ZCTA (ZIP-Area) Property Tax Enhancement (2026-12-17)

- **Data Source (Zero Cost):** Reuses the exact same keyless U.S. Census Bureau ACS 5-Year bulk summary files (`acsdt5yYYYY-b25090.dat` and `acsdt5yYYYY-b25082.dat` from `www2.census.gov`) for summary level `860` ZCTA rows (`860Z200US{5-digit}` / `8600000US{5-digit}`) across all three supported ACS vintages (`2018–2022`, `2019–2023`, `2020–2024`).
- **Database Foundation (Migration `041` — Applied in DEV, Prepared for PROD):**
  - Extends `finance_salt_dataset_versions.dataset_domain` to include `'property_tax_acs_zcta'`.
  - Adds `public.finance_salt_zcta_property_tax_rates` (RLS `service_role`-only, integer `effective_rate_ppm`, stored 90% MOE columns, and fail-closed `VERIFIED`/`UNAVAILABLE` invariants).
  - Adds write-freeze-registered batch RPC `public.import_finance_salt_zcta_batch(uuid, jsonb)`.
- **Fail-Closed Data-Quality Gates (`buildAcsZctaPropertyTaxPayload`):**
  - Suppressed/missing/sentinel (`-666666666`, etc.) or `<= 0` → `UNAVAILABLE` (`CENSUS_SUPPRESSED_OR_MISSING`).
  - Aggregate home value `< $1,000,000` or aggregate taxes `< $5,000` → `UNAVAILABLE` (`LOW_SAMPLE_AGGREGATE`).
  - Relative 90% Margin of Error `M001 / E001 > 35%` on either table → `UNAVAILABLE` (`HIGH_MARGIN_OF_ERROR`).
  - Implausible effective rate `> 6.00%` (`60,000 ppm`) → `UNAVAILABLE` (`OUT_OF_RANGE_RATE`).
- **Actual DEV Nationwide Coverage (Published 2026-12-17):**
  - `acs-zcta-5yr-2024` (`2020–2024`, published): `31,118` ZCTAs → `20,512` verified (`65.9%`), `10,606` unavailable (`1,857` suppressed, `30` low sample, `8,719` high MOE).
  - `acs-zcta-5yr-2023` (`2019–2023`, archived): `31,111` ZCTAs → `20,577` verified, `10,534` unavailable.
  - `acs-zcta-5yr-2022` (`2018–2022`, archived): `31,134` ZCTAs → `20,717` verified, `10,417` unavailable.
- **Tier Entitlements, Explicit Fallback & Disclosures:**
  - **Public / Free:** Unchanged (Public: sign-in required; Free: countywide average only, no ZCTA or historical trend).
  - **Pro / Power:** Verified ZIP lookups display the ZCTA ZIP-area effective rate and 3-year ZCTA historical trend, labeled with explicit geographic scope (`ZIP Area {ZIP}`) alongside the verified **Countywide benchmark reference** (`e.g. Harris County: 1.50% / $7,524.50/yr`). When a ZIP's ZCTA is unavailable/noisy, the engine explicitly falls back to the countywide average (`usedCountyFallback: true`) with clear disclosure.
  - **New-Homebuyer & Special-District Caveat:** Property-tax cards explicitly disclose that school-district rates, special taxing districts (such as Texas MUDs), homestead exemptions, and newly purchased homes in assessment-cap states (such as CA, FL, and TX) are not separately modeled and can result in materially different actual tax bills.
- **Admin Data Refresh Center:** Registered `finance-salt-property-tax-acs-zcta` in `lib/data/dataFreshness.ts` for annual December ACS refreshes.

---

## Closure — Formal Production Release & Founder Acceptance (`FIN-CALC-02` — CLOSED 2026-12-18)

- **Status:** **FORMALLY CLOSED — DEVELOPMENT COMPLETE · PRODUCTION ACCEPTED (`2026-12-18`)** on `origin/main` `f3cf13b` (`f3cf13bc70b5b17c06616e7b8255ff866e4ce86c`), Cloudflare Git Build `fa7fe5de-a618-47f5-b354-c92a57ba1089` (`success`), Worker Version **`#214`** (`1138b75a-5f16-43ab-b4ae-6858f649dd36`, deployment `61aae080-30b8-4b39-8963-13b76b321378` at `100%`, `33` bindings preserved, `NEXT_PUBLIC_DEV_SUBSCRIPTION_MODE = "false"`).
- **Completed UAT Corrections & Enhancements Incorporated:**
  - **`FIN-CALC-02-007-A`:** Fixed ZIP-to-state/county synchronization (`pendingCountyFipsRef`), auto-resolved 5-digit ZIPs, fixed OK/NY/MD/OH standardized independent-adult household input handoff to Calculator #1's engine, separated income-tax warnings from sales/property availability, displayed full state names with abbreviations, removed technical copy, added `"Coming soon — IMMIFIN Intelligence."`, and compacted input layout.
  - **`FIN-CALC-02-007-B`:** Added inline mandatory indicators (`State *`, `County **`, `ZIP Code **`) with identical 4-column input alignment; resolved 34 confirmed no-employee-payroll states (including TX/OK) to `$0 / NOT_APPLICABLE` while keeping WA/NY/NJ/OR/PA fail-closed; added honest countywide fallback labeling for sales tax (ZIP `77433`).
  - **`FIN-CALC-02-007-C`:** Upgraded Two-Location Tax Comparison to a full side-by-side table (all income, payroll, sales, and property components with green/red delta indicators, null-safe non-comparable handling, and wide `95vw` landscape modal with single-line column headings).
  - **`FIN-CALC-02-007-D`:** Restored profile-state default (`Select State` fallback), centered Save Location modal, fixed `create_calculator_saved_scenario` RPC via migration `040` with sanitized error handling, and implemented automatic Saved Location Load (restoring inputs + complete entitled results immediately without re-clicking Calculate) reusing Calculator #1's `FinanceRulesetUpdateLoadDialog` (`GET`/`PUT`/`PATCH`/`DELETE` `/api/finance/state-local-tax/scenarios/[scenarioId]`).
  - **Workspace & DS 2.0 Alignment:** Aligned Calculator #2 to Calculator #1's full-width landscape workspace (`ds2-finance-calculator-page` + DS 2.0 breadcrumb), replaced Saved Locations modal with inline 100%-width proportional table (`30% / 35% / 10% / 10% / 15%`) reusing Calculator #1's sorting, `40`-char name validation (`validateScenarioName`), inline rename, delete confirmation modal, and `.finance-scenario-action-*` / `.btn-primary` / `.btn-secondary` DS 2.0 tokens; moved **IMMIFIN Intelligence** to a separate full-width card below **Your Saved Locations**; replaced standalone `FinanceDisclosuresSection` with a compact legal bar verified against Universal Disclaimer V1.2.
  - **`FIN-CALC-02-008` & `008-A`:** Added nationwide Census ACS 5-Year ZCTA (`2022–2024`) property-tax benchmarks (`20,512` verified ZCTAs in `2024`, migration `041`), explicit county fallback, countywide benchmark reference, new-homebuyer & special-district caveats, and bold dark-teal contextual ZIP-area guidance.
- **Production Rollout Sequence Status:**
  1. **DONE (`2026-12-17`):** Pre-migration Supabase PROD backup verified (`8,768,155` bytes, `6/6` core tables).
  2. **DONE (`2026-12-17`):** Additive migrations `039` → `040` → `041` committed atomically (`20261217140000`, `3/3` registered, `6/6` RLS-enabled tables verified; baseline unchanged: `profiles = 5`, `subscriptions = 5`, Calc #1 scenarios = `0`, published rulesets = `1`; SALT dataset versions = `0`, counties = `0`).
  3. **DONE (`2026-12-18` — Founder-Executed via PostgreSQL/`psql`):** Governed PROD dataset ingestion (`Census Gazetteer 2025`, `ACS County 2022–2024`, `ACS ZCTA 2022–2024`, `Sales Tax`, `Local Income Tax`) and full DEV SHA-256 & row-count parity verification **PASSED** (`3,144` counties / `51` states; `8/8` SALT versions: `4` published, `4` archived, `0` imported; baseline unchanged; shell credentials cleared). See [FIN-CALC-02-PROD-DATASET-INGESTION-RUNBOOK.md](./releases/FIN-CALC-02-PROD-DATASET-INGESTION-RUNBOOK.md).
  4. **DONE (`2026-12-18` — Deployed & Accepted):** Fast-forward merged to `main`, pushed `f3cf13b` to `origin/main`, verified Cloudflare Git Build `fa7fe5de-a618-47f5-b354-c92a57ba1089` (`success`) and Worker `#214` (`100%` traffic), passed automated unauthenticated PROD health smoke (`15/15 PASS`), and received formal Founder Production UAT & Calculator #1 regression acceptance (`2026-12-18`).
- **Deferred to Phase 2 (Founder Approved — 2026-12-18):** Interactive Admin Data Refresh Center SALT upload/import/publish API routes (`app/api/admin/salt-datasets/**`) and Admin UI refresh workflows are NOT included in Phase 1 (freshness/status cards only; governed PostgreSQL/`psql` runbook covers updates during Phase 1) and are formally deferred to **Phase 2** while **Phase 1** delivers all nine Finance V1 calculators (#3–#9 next).
- **Preserved Limitations & Untested Production Boundaries:**
  - **Not independently tested in PROD:** Public UI entitlement verification (interactive Public-tier locked-preview walkthrough beyond automated HTTP `200` + `TX` API smoke), maximum saved-location/scenario quota enforcement (`0/5/20` cap boundary), and Calculator #1 saved-scenario write lifecycle (`take-home-pay-savings` PROD baseline `0`).
  - **Preserved V1 data & platform boundaries:** `6/51` isolated state income-tax jurisdictions (`CO, IN, KY, MI, UT, WI`), deferred school/special property-tax districts & exemptions (H2), fail-closed uncovered local sales/income jurisdictions, ZCTA county fallback (`10,606` high-MOE/suppressed `2024` ZCTAs), Power AI tax explanations (gated by platform Intelligence flag; non-blocking V1), and retained platform checks (authenticated Immigration/live Stripe billing, Dec 24 cancellation, Jan 2027 Internal Test notification) remain explicitly documented and not claimed resolved.
