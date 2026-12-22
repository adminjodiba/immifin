# IMMIFIN Finance Calculator #3 — Salary & Location Comparison (Functional & Technical Architecture Design)

| Field | Value |
| --- | --- |
| **Document** | Canonical Calculator #3 Functional & Technical Architecture Design |
| **Task ID** | `FIN-CALC-03-DESIGN` |
| **Status** | **FOUNDER UAT ACCEPTED · RELEASE PREPARATION COMPLETE (`2026-12-22`, branch `feature/finance-calculator-03-salary-location`; PROD MIGRATION, COL PROMOTION, MERGE & DEPLOY PENDING FOUNDER RELEASE AUTHORIZATION)** |
| **Date** | 2026-12-18 |
| **Policy Standard** | `AGENTS.md` v2.4 (`FIN-01-RELEASE-002` — educational financial estimator standard) + Founder-Approved Free-First Data Strategy + Finance Phase 1 Delivery |
| **Shared Architecture** | [FINANCE_PLATFORM_ARCHITECTURE.md](./FINANCE_PLATFORM_ARCHITECTURE.md) (`FIN-ARCH-002`) · [FINANCE_CALCULATOR_02_DESIGN.md](./FINANCE_CALCULATOR_02_DESIGN.md) |
| **Product Specification** | [FINANCE_PRODUCT_DESIGN.md](./FINANCE_PRODUCT_DESIGN.md) (§18, v0.7) |
| **Calculator Key** | `salary-location-comparison` |
| **Canonical Routes** | Public SEO: `/calculators/salary-location-comparison` · Authenticated Workspace: `/finance/salary-location-comparison` |
| **Owner** | Technical Architecture / Founder |

> **Governance Notice:** Founder approved this functional and technical design on **2026-12-18** and authorized implementation on feature branch `feature/finance-calculator-03-salary-location`. Executing Migration `042` and COL dataset ingestion in DEV/PROD still requires separate Founder authorization.

---

## 1. Business Objective & Founder-Approved Scope

Calculator #3 (**Salary & Location Comparison**) answers:

> *If I earn Salary A in Location A versus Salary B in Location B, which scenario leaves my household with more money?*

It is a **personalized household W-2 relocation and job-decision tool**, distinct from:
- **Calculator #1 (`take-home-pay-savings`):** Single-location take-home pay & savings.
- **Calculator #2 (`state-local-tax`):** Standardized `$100K` / `$500K` tax-only lookup & two-location tax comparison.
- **Calculator #7 (`cost-of-living-comparison`):** Salary-excluded household cost-of-living comparison (will reuse the shared Location Cost Engine designed in §5 without being implemented here).

### 1.1 Locked Functional Decisions (Founder Approved — 2026-12-18)

| # | Area | Approved Specification |
|---|---|---|
| **1** | **Household W-2 Income & Spouse Earner** | W-2 wage income comparison for **Location A** vs **Location B**. Primary earner salary (`Salary A`, `Salary B`) across all tiers; **optional spouse W-2 income** (`Spouse Salary A`, `Spouse Salary B`) restricted strictly to **Pro & Power**. Payroll taxes (Social Security wage-base cap, Medicare, Additional Medicare) MUST be calculated **separately per earning spouse** via existing Calculator #1 per-earner FICA logic (`earner1AnnualW2IncomeCents`, `earner2AnnualW2IncomeCents`). |
| **2** | **Three Independent Housing Modes** | Each location independently selects one of: **`renting`**, **`owning_with_mortgage`**, or **`owning_without_mortgage`**. Includes applicable renters/homeowners insurance, HOA, maintenance, utilities, and property taxes (reusing Calculator #2 ACS County/ZCTA effective rates). |
| **3** | **Entitlements, Quotas & AI** | Retain [FINANCE_PRODUCT_DESIGN.md §18](./FINANCE_PRODUCT_DESIGN.md#18-calculator-3--salary--location-comparison) entitlement matrix with spouse income restricted to **Pro/Power**, per-calculator saved-scenario quotas **`0 / 5 / 20`** (`Free / Pro / Power`), and existing Power AI enablement gates (`accessAI` + platform Intelligence flag; non-blocking for Phase 1). |
| **4** | **Pro/Power Expense Modes & Paid Childcare** | Each Pro/Power expense category supports three explicit modes: **`ESTIMATED`**, **`ACTUAL`**, or **`NOT_APPLICABLE`**. **Paid childcare** must be explicitly marked applicable (never silently assumed or coerced to `$0`). Any applicable category with missing authoritative data MUST fail closed to **`UNAVAILABLE`** (never `$0`). |
| **5** | **Free-Tier Household Benchmarks** | Derived deterministically from filing status: **`single` / `marriedFilingSeparately` → 1 adult, 0 children**; **`marriedFilingJointly` → 2 adults, 0 children**; **`headOfHousehold` → 1 adult, 1 dependent**. Must explicitly disclose household benchmark assumptions, standard rental housing (HUD FMR), and excluded paid childcare. |
| **6** | **Comparison Output & Winner Guard** | Full side-by-side salary, tax, take-home, expense, and savings comparison with **Annual / Monthly toggle**, **`B − A` differences**, executive summary cards, and **savings rate based on take-home income** (`savings / take-home`). **No definitive winner** may be declared when material tax or expense data is `UNAVAILABLE` on either side. Explicitly distinguish **COL-based equivalent salary** from **household savings-based break-even salary**. |
| **7** | **Primary Comparison Workspace** | Side-by-side Location A vs Location B workspace with shared household inputs, independent location & housing inputs, expandable expense sections, grouped entitlement previews, and **Save Scenario / Saved Scenarios** positioned beside **Compare**. |
| **8** | **Shared Infrastructure & Location Cost Engine** | Reuse Calculator #1 Tax Engine, Calculator #2 SALT datasets, `lib/geo/financeGeography.ts`, capability framework, and `calculator_saved_scenarios`. Build one **shared Location Cost Engine (`lib/finance/locationCost/*`)** reusable by future Calculator #7 without prematurely implementing Calculator #7. |
| **9** | **Double-Counting Prevention** | Strictly resolve HUD gross-rent vs. utilities, mortgage P&I vs. PITI escrow, healthcare/payroll deductions, childcare, sales tax, and BLS "Other" overlaps (§6). |
| **10** | **Free-First Data & Phase 2 Admin Deferral** | 100% U.S. Federal Public Domain datasets (`$0` licensing cost in Phase 1), versioned immutable tables, governed offline/`psql` bulk ingestion. Interactive Admin SALT/COL upload/publish automation is deferred to **Finance Phase 2**. |
| **11** | **Mandatory Complete DS 2.0 Compliance** | Full adherence to accepted Calculator #1 and Calculator #2 DS 2.0 visual/component patterns as a **mandatory UAT and release acceptance gate** (§10). |

---

## 2. Entitlement Matrix & Capability-First Enforcement

All tier gates MUST use centralized helpers in `lib/subscription/capabilities.ts` and `assertCapability.ts` — never scattered raw plan or Stripe-status checks (`AGENTS.md` §5).

### 2.1 New Named Capabilities (`lib/subscription/capabilities.ts`)

| Capability Key | Free | Pro | Power | Enforces |
| --- | --- | --- | --- | --- |
| `accessFinanceSalaryLocationDetails` | `false` | `true` | `true` | Spouse W-2 income, Adults/Children customization, County/City/ZIP geography, local income tax, 3 housing modes (`renting` / `owning_with_mortgage` / `owning_without_mortgage`), property tax, detailed category expenses (`ESTIMATED`/`ACTUAL`/`NOT_APPLICABLE`), user overrides, household savings & savings-rate comparison |
| `accessFinanceSalaryLocationScenarios` | `false` | `true` | `true` | Save, load, rename, update, delete saved comparison scenarios (`0 / 5 / 20` quota per `calculator_key = 'salary-location-comparison'`) |
| `accessAI` *(existing)* | `false` | `false` | `true` | Power-only **Household Savings-Based Break-Even Salary** (deterministic calculation) plus IMMIFIN AI explanation & what-if analysis — all gated by `accessAI` + existing platform Intelligence enablement flag (non-blocking in Phase 1) |

*(SEO Public routes remain anonymously usable with state-level gross & COL-adjusted comparison and grouped non-blocking locked previews. Free tier authentication is enforced via Clerk session.)*

### 2.2 Approved Tier Progression Matrix

| Capability | SEO Public | Free | Pro | Power |
|---|---|---|---|---|
| Salary A & Salary B (primary earner) | Yes | Yes | Yes | Yes |
| Location A & Location B — State (`51/51`) | Yes | Yes | Yes | Yes |
| Gross salary difference (`B − A`) & `%` change | Yes | Yes | Yes | Yes |
| Basic state COL adjustment (`BEA SARPP`) | Yes | Yes | Yes | Yes |
| COL-adjusted salary comparison & COL-based equivalent salary | Yes | Yes | Yes | Yes |
| Filing status (`Single`, `MFJ`, `MFS`, `HOH`) | Locked Preview | Yes | Yes | Yes |
| Federal income tax, State income tax (`45/51`, `6/51` fail-closed), FICA payroll taxes | Locked Preview | Yes | Yes | Yes |
| Estimated take-home pay in A & B + After-tax difference (`B − A`) | Locked Preview | Yes | Yes | Yes |
| Free-tier benchmark household living costs (standard HUD FMR rental + BLS×RPP non-housing; paid childcare excluded & disclosed) | Locked Preview | Yes | Yes | Yes |
| Estimated disposable income (`Take-Home − Basic Living Costs`) | Locked Preview | Yes | Yes | Yes |
| Optional Spouse W-2 income (A & B; per-earner FICA) | Locked Preview | Locked Preview | Yes | Yes |
| Adults / children count & explicit paid childcare applicability | Locked Preview | Locked Preview | Yes | Yes |
| County / City / 5-digit ZIP geography (`AUTO` / `CHOICE_REQUIRED` / `UNAVAILABLE`) | Locked Preview | Locked Preview | Yes | Yes |
| County / local income taxes (Calc #2 SALT tables) | Locked Preview | Locked Preview | Yes | Yes |
| Three independent housing modes (`renting`, `owning_with_mortgage`, `owning_without_mortgage`) + property tax, insurance, HOA, maintenance | Locked Preview | Locked Preview | Yes | Yes |
| Detailed expense categories (Food, Transportation, Utilities, Childcare, Healthcare, Other) with `ESTIMATED` / `ACTUAL` / `NOT_APPLICABLE` modes | Locked Preview | Locked Preview | Yes | Yes |
| Estimated annual/monthly savings, take-home savings rate, & side-by-side detailed comparison | Locked Preview | Locked Preview | Yes | Yes |
| Save Scenario & Saved Scenarios table (non-destructive downgrade) | No (`0`) | No (`0`) | Yes (`5`) | Yes (`20`) |
| **Household Savings-Based Break-Even Salary** *(deterministic engine)* + IMMIFIN AI explanation & what-if analysis | Locked Preview | Locked Preview | Locked Preview | Yes *(Power-only; gated by `accessAI` + platform Intelligence enablement flag; non-blocking Phase 1)* |

---

## 3. Architecture & Module Map (Reuse vs. New)

| Layer | Reuse vs. New | Files / Components | Responsibility |
| --- | --- | --- | --- |
| **Core Money & Versioning** | **Reuse As-Is** | `lib/finance/calculationFoundation.ts`, `lib/finance/rulesetVersioning.ts` | `MoneyCents`, half-away-from-zero rounding, `scaleCents`, `CalculationResult<T>`. |
| **Federal/State Income & Per-Earner FICA Engine** | **Reuse As-Is** | `lib/finance/taxEngine2026/*`, `lib/finance/taxRules/*`, `lib/finance/takeHomePay/trustedRuntimeTaxEngine.ts` | Evaluates `earner1AnnualW2IncomeCents` + optional `earner2AnnualW2IncomeCents` with per-earner SS cap, Medicare, filing-status Additional Medicare, and `45/51` double-authorized state income tax (`6/51` fail-closed `UNAVAILABLE`). |
| **SALT Local Income & Property Tax Datasets** | **Reuse As-Is** | `lib/finance/stateLocalTax/datasetService.ts`, `finance_salt_local_income_tax_rates`, `finance_salt_property_tax_rates`, `finance_salt_zcta_property_tax_rates` | Supplies verified local income taxes (Pro/Power) and county/ZCTA ACS effective property-tax rates applied to user home value. |
| **Finance Geographic Resolver** | **Reuse As-Is** | `lib/geo/financeGeography.ts`, `zip_county_crosswalk`, `county_fips_names` (`3,144` counties) | Decoupled from H-1B OFLC. Resolves State, County, and 5-digit ZIP (`AUTO`, `CHOICE_REQUIRED`, `UNAVAILABLE`) + covered city options. |
| **Shared Location Cost Engine** | **New (Shared Platform)** | `lib/finance/locationCost/{types,datasetService,calculate,housing,fallbacks,disclosures}.ts` | Stateless integer-cent COL & household expense engine reusable by **Calculator #3** and future **Calculator #7** (without implementing Calculator #7). |
| **COL Dataset Offline Normalizers** | **New (Offline Scripts)** | `lib/finance/colImport/{canonicalHash,beaRpp,hudFmr,blsCe,dolNdcp}.ts`, `scripts/finance/col-import/*` | Deterministic offline parsers, SHA-256 canonical hashing, and `psql` bulk ingestion scripts (Phase 1; interactive Admin upload deferred to Phase 2). |
| **Calculator #3 Domain Engine** | **New (Pure)** | `lib/finance/salaryLocation/{types,validation,calculate,breakEven,comparison,disclosures,savedScenarios}.ts` | Orchestrates Tax Engine + SALT + Shared Location Cost Engine for Location A & B, computes `B − A` deltas, winner guard, COL equivalent salary, and deterministic savings break-even salary. |
| **Saved Scenarios Service** | **Extend Shared** | `lib/finance/savedScenarios.ts`, `lib/finance/savedScenarioService.ts`, `calculator_saved_scenarios` | Registers `calculator_key = 'salary-location-comparison'`, storing `tax_ruleset_id` + SALT & COL dataset version provenance inside JSONB; reuses `0/5/20` quotas & non-destructive downgrade. |
| **DS 2.0 UI Shell, Legal & Dialogs** | **Reuse As-Is** | `FinanceSidebar.tsx`, `FinanceRulesetUpdateLoadDialog.tsx`, `FinanceSaveUpdatedScenarioDialog.tsx`, `UniversalDisclaimerScreen` (`V1.2`), close `X` link (`AGENTS.md` §15) | Full DS 2.0 layout (`ds2-finance-calculator-page`), canonical modals, compact legal bar, and sidebar link activation. |
| **Calculator #3 Routes & Thin UI** | **New (Thin)** | `app/calculators/salary-location-comparison/page.tsx`, `app/finance/salary-location-comparison/page.tsx`, `components/finance/SalaryLocation*.tsx`, `app/api/finance/salary-location-comparison/**` | Server Component routes resolve active ruleset/SALT/COL version metadata; small Client Components handle side-by-side comparison UI and saved scenarios. |

---

## 4. Free-First Authoritative Datasets & Governance (Phase 1)

All four COL datasets are **U.S. Federal Government Public Domain** (`$0` commercial licensing cost, unrestricted commercial SaaS use, zero runtime third-party API calls, zero CSVs bundled in Cloudflare Workers). Restricted datasets (MIT Living Wage, EPI Family Budget, C2ER/ACCRA, Numbeo, Zillow/RentCast) are excluded.

### 4.1 Dataset Decision & Provenance Matrix

| Dataset Domain | Authoritative Source | Granularity & Coverage | Aggregation & Scaling Methodology | Refresh Cadence | Governance & Phase 1 Ingestion |
|---|---|---|---|---|---|
| **`bea_rpp`** | **U.S. BEA Regional Price Parities** (`SARPP`, `MARPP`, `PARPP`) + **OMB/Census County→CBSA Crosswalk** | `51/51` states+DC, `~384` MSAs, + state non-metro portions = **100% county coverage** | Stored in integer basis points (`10000 = 100.00`) for `all_items`, `goods`, `rents`, `utilities`, `other_services`. County maps via `county_fips → cbsa_code` (`MARPP`), else state non-metro (`PARPP`), else state (`SARPP`). | Annual (Dec) | Offline normalizer + canonical SHA-256 + governed `psql` bulk load (`import_finance_col_dataset` / `publish_finance_col_dataset`). |
| **`hud_fmr`** | **U.S. HUD Fair Market Rents (`FMR` county + `SAFMR` metro ZIP)** | **100%** of U.S. counties (`~3,144`) + metro ZCTAs; `0–4` bedrooms | 40th-percentile FY gross rent in integer cents (`br0..br4`). Bedroom count mapped deterministically from household size (`1` adult → `1 BR`; `2` adults → `1 BR` [or `2 BR` if `children > 0`]; `+1 BR` per 2 children, capped at `4 BR`). State-level fallback uses population-weighted/median county FMR. | Annual (Oct) | Offline normalizer + canonical SHA-256 + governed `psql` bulk load. |
| **`bls_ce`** | **U.S. BLS Consumer Expenditure Survey (`CE`)** Annual Size-of-Consumer-Unit Tables | National household-size baselines (`1`, `2`, `3`, `4`, `5+` people) | Extracted in integer annual cents for `food_home`, `food_away`, `transportation`, `utilities`, `healthcare`, `other_non_tax`. Regionalized by multiplying by BEA RPP sub-indices (`food_home` × `goods`, `food_away` × `other_services`, `transportation` × `goods`/`other_services` 50/50 blend, `utilities` × `utilities`, `healthcare` × `other_services`, `other_non_tax` × `all_items`). | Annual (Sep) | Offline normalizer + canonical SHA-256 + governed `psql` bulk load. |
| **`dol_ndcp`** | **U.S. DOL Women's Bureau — National Database of Childcare Prices (`NDCP`)** | `~2,360+` counties (`~75%` of U.S. counties) by provider type & child age | County median monthly price (`center` & `home` blended/labeled; `infant`, `toddler`, `preschool`, `school_age`; default benchmark uses preschool center-based median when child ages are unspecified, explicitly disclosed). Pre-computed state median fallback where county is suppressed; uncovered states fail closed to `UNAVAILABLE`. | Periodic (1–2 yrs) | Offline normalizer + canonical SHA-256 + governed `psql` bulk load; vintage year always displayed. |

*Property Tax & Local Income Tax* reuse Calculator #2's already-live PROD tables (`finance_salt_property_tax_rates`, `finance_salt_zcta_property_tax_rates`, `finance_salt_local_income_tax_rates`).

### 4.2 Admin Freshness Visibility & Phase 2 Deferral
- **Phase 1:** Register `finance-col-bea-rpp`, `finance-col-hud-fmr`, `finance-col-bls-ce`, and `finance-col-dol-ndcp` as read-only freshness cards in `lib/data/dataFreshness.ts` (matching Calculator #2's freshness-card-only pattern). Dataset imports and publications execute via the governed PostgreSQL/`psql` runbook.
- **Phase 2 (Deferred):** Interactive Admin Data Refresh Center upload/preview/publish routes and UI workflows for both SALT and COL datasets remain formally deferred to Finance Phase 2.

---

## 5. Shared Location Cost Engine (`lib/finance/locationCost/*`)

Designed as a **reusable platform engine** consumed by Calculator #3 today and Calculator #7 in the future, with zero Calculator #7 routes or UI built prematurely.

### 5.1 Deterministic Geographic Fallback Hierarchy

| Cost Component | Priority 1 | Priority 2 | Priority 3 | Missing / Suppressed |
|---|---|---|---|---|
| **BEA RPP** | County → OMB `CBSA/MSA` (`MARPP`) | State Non-Metro (`PARPP`) | State (`SARPP`, state-only tier) | `UNAVAILABLE` (fail closed) |
| **HUD Rental Benchmark** | Metro `SAFMR` (5-digit ZIP, Pro/Power) | County `FMR` (`county_fips`, Free/Pro/Power) | State weighted/median `FMR` (state-only) | `UNAVAILABLE` (fail closed) |
| **Property Tax** | ZCTA ACS 5-yr rate (Pro/Power, Calc #2) | County ACS 5-yr rate (Calc #2) | — *(requires county/ZIP)* | `UNAVAILABLE` (fail closed) |
| **Paid Childcare** *(only when explicitly applicable)* | County `NDCP` (`county_fips`) | State Median `NDCP` *(explicit fallback disclosure)* | — | `UNAVAILABLE` (never `$0`) |

Every resolved component emits `geoScope` (`"ZIP_AREA" | "COUNTY" | "METRO_AREA" | "STATE_NONMETRO" | "STATE" | "STATE_FALLBACK"`) and `datasetVersionId` for full audit provenance.

### 5.2 Three Independent Housing Modes (Per Location — Pro/Power)

| Housing Mode | Monthly Housing & Property Line Items | Default Benchmarks (`ESTIMATED`) | User Overrides (`ACTUAL`) |
|---|---|---|---|
| **`renting`** | Net Shelter Rent + Renters Insurance + Utilities | Shelter = `max(0, HUD_FMR − Utilities)`; Renters Insurance = benchmark monthly cents (regionalized via `other_services` RPP) | User `actualRentCents` (+ `utilitiesIncludedInRent` toggle), optional `rentersInsuranceCents` |
| **`owning_with_mortgage`** | Mortgage P&I + Property Tax + Homeowners Insurance + HOA + Maintenance + Utilities | Property Tax = Calc #2 ACS `effective_rate_ppm × homeValueCents / 12`; Homeowners Insurance = **`0.35% / yr`** of home value *(Founder-approved disclosed, overridable educational assumption, not a location-specific quote)*; Maintenance = **`1.0% / yr`** of home value *(Founder-approved disclosed, overridable educational assumption, not a location-specific quote)*; HOA = `NOT_APPLICABLE` unless entered | User `monthlyMortgagePaymentCents` (+ `mortgageIncludesEscrowPiti` toggle), `homeValueCents`, plus `ESTIMATED`/`ACTUAL`/`NOT_APPLICABLE` for insurance, HOA, maintenance, utilities, property tax |
| **`owning_without_mortgage`** | Property Tax + Homeowners Insurance + HOA + Maintenance + Utilities (`Mortgage P&I = $0 / NOT_APPLICABLE`) | Same ACS Property Tax, Homeowners Insurance, Maintenance, and Utilities benchmarks as `owning_with_mortgage` | User `homeValueCents`, plus `ESTIMATED`/`ACTUAL`/`NOT_APPLICABLE` for insurance, HOA, maintenance, utilities, property tax |

### 5.3 Pro/Power Expense Modes (`ESTIMATED` | `ACTUAL` | `NOT_APPLICABLE`)
- **`ESTIMATED`:** Uses the shared Location Cost Engine's deterministic benchmark. If authoritative data is missing, returns `availability: "UNAVAILABLE"`, `amountCents: null`, and sets `isPartialEstimate = true`.
- **`ACTUAL`:** Uses user-entered non-negative integer cents (`MoneyCents`). Requires an explicit numeric entry (`>= $0`); blank input fails validation rather than silently defaulting to `$0`.
- **`NOT_APPLICABLE`:** Explicitly excludes the category (`amountCents: 0`, `availability: "NOT_APPLICABLE"`).
- **Paid Childcare Rule:** Defaults to `NOT_APPLICABLE` when `children === 0` or until the user explicitly marks paid childcare applicable (`ESTIMATED` or `ACTUAL`). Once marked applicable in `ESTIMATED` mode, missing NDCP data MUST return `UNAVAILABLE` (`amountCents: null`), never `$0`.

---

## 6. Double-Counting Prevention Invariants (Mandatory)

| Risk Area | Double-Counting Mechanism | Mandatory Prevention Invariant |
|---|---|---|
| **1. HUD Gross Rent vs. Utilities** | HUD `FMR`/`SAFMR` is **Gross Rent** (includes electric, gas, water, trash). Adding BLS×RPP utilities on top double-counts utilities. | In `renting` + `ESTIMATED` housing mode: `estimatedShelterRentCents = max(0, hudFmrCents − estimatedUtilitiesCents)` so `Shelter + Utilities === HUD FMR`. In `ACTUAL` rent mode: utilities are added once unless `utilitiesIncludedInRent === true` (which sets utilities to `INCLUDED_IN_RENT` / `$0`). |
| **2. Mortgage Escrow (PITI) vs. Property Tax & Insurance** | Users often enter a total monthly mortgage payment (PITI) that already includes property tax and homeowners insurance. | `owning_with_mortgage` explicitly asks whether the entered mortgage payment is **Principal & Interest only (`P&I`)** (default) or **Includes Property Tax & Insurance (`PITI`)**. When `PITI` is selected, separate property-tax and homeowners-insurance lines are automatically suppressed (`INCLUDED_IN_PITI` / `$0`) and disclosed. |
| **3. Healthcare & Payroll / Pre-Tax Deductions** | W-2 gross salary inputs do not model pre-tax Section 125/401(k) deductions; BLS CE `Healthcare` includes out-of-pocket premiums + medical spending. | Tax Engine evaluates W-2 gross wages consistently on both sides (`full-year resident, W-2 wage income, standard deduction` disclosure). Healthcare is modeled as post-tax household out-of-pocket spending (`BLS CE Healthcare × RPP`) with explicit disclosure that employer pre-tax payroll deductions are not modeled in Phase 1, and Pro users can switch Healthcare to `ACTUAL` or `NOT_APPLICABLE` to avoid overlap with payroll-deducted premiums. |
| **4. Paid Childcare** | Childcare could be double-counted if embedded in BLS "Other" or silently defaulted when unpaid family care is used. | BLS CE `Other` ingestion explicitly excludes `Day care / babysitting` (`personal services — childcare`). Childcare is modeled exclusively via `DOL NDCP` (or user `ACTUAL`) **only** when explicitly marked applicable. |
| **5. Sales Tax** | Adding Calculator #2's sales tax rate on top of BLS CE spending double-counts sales taxes. | Calculator #2 sales tax is **not** added to household expenses because BLS CE expenditure totals already include point-of-sale taxes. |
| **6. BLS "Other" & Overall RPP** | Summing BLS total expenditure alongside Taxes/Housing/Savings double-counts taxes, shelter, and pensions; multiplying localized dollars by `All Items` RPP double-adjusts costs. | At ingestion, BLS `other_non_tax` strictly excludes Shelter, Utilities, Food, Transportation, Childcare, Healthcare, Personal Taxes, Property Taxes, and Pensions/Savings. Total living cost is strictly the sum of mutually exclusive category lines; `All Items` RPP is used **only** for COL-based equivalent salary. |

---

## 7. Deterministic Calculation Formulas, Residency & Partial-Estimate Rules

All calculations use integer `MoneyCents` (`lib/finance/calculationFoundation.ts`), half-away-from-zero rounding, and zero floating-point dollar arithmetic.

### 7.1 Residency & Tax Assumptions
- **Automatic Full-Year Resident Assumption (Mirrors Calculator #2 Decision #2):** Both Location A and Location B are evaluated as **full-year residents** (`fullYearResidentConfirmed: true`, W-2 wage income, standard deduction, `dependentCreditEligibility: 'CONFIRMED_NONE'`) with prominent disclosure (`"Assumes full-year resident, W-2 wage income, standard deduction; does not model part-year relocation splits"`).
- **Per-Earner Payroll Taxes:** For each location:
  - `earner1` Social Security = `min(earner1W2Cents, ssWageBaseCents) × 6.2%`
  - `earner2` Social Security *(Pro/Power only, if > 0)* = `min(earner2W2Cents, ssWageBaseCents) × 6.2%`
  - Medicare = `(earner1 + earner2) × 1.45%`
  - Additional Medicare = `max(0, (earner1 + earner2) − filingStatusThresholdCents) × 0.9%`
- **State & Local Income Taxes:**
  - State income tax evaluated via `trustedRuntimeTaxEngine` (`2026.5`: `45/51` authorized; `6/51` isolated `CO, IN, KY, MI, UT, WI` fail closed to `UNAVAILABLE`).
  - Local income tax (Pro/Power) evaluated via Calculator #2's `finance_salt_local_income_tax_rates` (using total household W-2 gross / state taxable / state tax per jurisdiction model; fails closed to `UNAVAILABLE` if state base is unavailable or ZIP is ambiguous).

### 7.2 Core Comparison Formulas (`B − A` Convention)
- **Gross Household Income:** `gross_X = primaryW2_X + (proOrPower ? spouseW2_X : 0)`
- **Gross Difference & % Change:** `grossDelta = gross_B − gross_A`; `grossPctBps = round((grossDelta / gross_A) × 10000)` (when `gross_A > 0`).
- **COL-Based Equivalent Salary (Public/Free/Pro/Power):**
  $$\text{colEquivalentSalaryB} = \text{round}\!\left(\text{gross}_A \times \frac{\text{rppAllItemsBps}_B}{\text{rppAllItemsBps}_A}\right)$$
  *(Measures gross purchasing-power parity using BEA `All Items` RPP; explicitly labeled **"COL-Adjusted Equivalent Salary (Gross)"**.)*
- **Estimated Take-Home Pay (Free/Pro/Power):**
  - Complete when all applicable tax components are known: `takeHome_X = gross_X − totalVerifiedTaxes_X`.
  - When an in-scope tax component is `UNAVAILABLE`, take-home uses gross income minus verified taxes, is marked as a partial estimate, and explicitly lists the excluded components. The complete tax total remains null.
- **Estimated Annual/Monthly Savings & Savings Rate (Pro/Power; Disposable Income in Free):**
  - `annualSavings_X = annualKnownTaxTakeHome_X - knownAnnualExpenses_X`. Missing applicable taxes or expenses are excluded from the estimate, explicitly listed, and shown with red exclamation indicators beside affected financial amounts. Complete expense totals remain null when incomplete.
  - **Savings Rate (Based on Take-Home Income):**
    $$\text{savingsRateBps}_X = \text{round}\!\left(\frac{\text{annualSavings}_X}{\text{annualTakeHome}_X} \times 10000\right)$$
    *(Null if `annualTakeHome_X <= 0` or `annualSavings_X === null`.)*
- **Household Savings-Based Break-Even Salary (Power Only — Gated by `accessAI` + Intelligence Enablement Flag):**
  - Answers: *"What primary W-2 Salary B in Location B produces the exact same annual net savings as Location A (holding Location B spouse salary, filing status, and Location B expenses fixed)?"*
  - Solved **deterministically** on the server via **bounded integer-cent bisection** (`0` to `max(gross_A × 4, $2,000,000)`, converging within `<= 35` iterations to `±$1` / `100` cents) invoking the exact same Tax Engine + Local Tax + Location Cost Engine.
  - **Founder-approved entitlement correction:** Restricted strictly to **Power** and surfaced only when existing platform Intelligence enablement (`accessAI` + Intelligence flag) is active (Pro sees a locked Power preview; Power sees `"Coming soon — IMMIFIN Intelligence."` when Intelligence is disabled). The underlying math remains 100% deterministic.
  - Fails closed to `UNAVAILABLE` (`null`) whenever either Location A or Location B has `isPartialEstimate === true`.
  - Explicitly distinguished in UI from **COL-Based Equivalent Salary** (`"Accounts for taxes & your household expenses"` vs. `"Gross cost-of-living index only"`).
- **Winner Determination Guard:**
  - If `locationA.isPartialEstimate || locationB.isPartialEstimate` → `winnerStatus = "INCONCLUSIVE_PARTIAL_DATA"` (**no definitive winner declared**; estimated B minus A financial advantage remains visible with a red exclamation indicator and an interactive tooltip listing missing components).
  - Otherwise, compares primary net metric (Free: `disposableIncomeB − disposableIncomeA`; Pro/Power: `annualSavingsB − annualSavingsA`): `"LOCATION_B" | "LOCATION_A" | "TIE"` (tie threshold `|delta| <= $120/yr` or `$10/mo`).

### 7.3 Free-Tier Household Benchmark Disclosure

**Founder UAT Round 1 scope clarification (2026-12-20):** Free-tier take-home and disposable-income estimates use federal and state taxes (including verified state employee payroll), excluding local income and local employee payroll taxes from the calculation and completeness gate. Verified no-tax components retain their known zero; unknown local components retain null amounts and their shared availability classification, with explicit excluded-from-scope presentation. State-level financial advantages must disclose this scope. Pro/Power includes applicable local components in coverage checks and preserves their unavailable status. All tiers disclose partial estimates and suppress definitive winners when in-scope data is missing.
When tier is `Free`:
- `single` / `marriedFilingSeparately` → `adults = 1, children = 0` (`1 BR` HUD FMR rental, BLS size `1`).
- `marriedFilingJointly` → `adults = 2, children = 0` (`1 BR` HUD FMR rental, BLS size `2`).
- `headOfHousehold` → `adults = 1, children = 1` (`2 BR` HUD FMR rental, BLS size `2`).
- Always renders a concise benchmark disclosure banner: *"Free-tier living costs use a standardized household benchmark ({adults} adult(s){children > 0 ? ', 1 dependent' : ''}), standard HUD rental housing, and exclude paid childcare. Upgrade to Pro to customize household size, spouse income, housing mode, and actual expenses."*

---

## 8. Database Schema, API Contracts & Saved Scenarios

### 8.1 Additive Supabase Migration (`042_finance_col_datasets.sql`)
Strictly additive, zero changes to existing migrations or Calculator #1/#2 tables:
1. `public.finance_col_dataset_versions` (`id`, `dataset_domain CHECK IN ('bea_rpp','hud_fmr','bls_ce','dol_ndcp')`, `version_label`, `vintage_year`, `effective_start`, `source_summary`, `source_sha256`, `canonical_sha256`, `status CHECK IN ('imported','published','archived')`, `validation_report jsonb`, `imported_at`, `published_at`, `published_by_clerk_user_id`). Partial unique index enforcing at most **one `'published'` version per `dataset_domain`** + immutability trigger on published rows.
2. `public.finance_col_rpp_indices` (`dataset_version_id`, `geo_type`, `geo_code`, `geo_name`, `all_items_bps`, `goods_bps`, `rents_bps`, `utilities_bps`, `other_services_bps`).
3. `public.finance_col_county_cbsa_map` (`dataset_version_id`, `county_fips`, `state_ab`, `cbsa_code`, `cbsa_title`, `is_metro`).
4. `public.finance_col_hud_fmr_rates` (`dataset_version_id`, `scope_type`, `geo_code`, `state_ab`, `br0_cents`, `br1_cents`, `br2_cents`, `br3_cents`, `br4_cents`).
5. `public.finance_col_bls_ce_baselines` (`dataset_version_id`, `household_size`, `food_home_cents`, `food_away_cents`, `transportation_cents`, `utilities_cents`, `healthcare_cents`, `other_non_tax_cents`).
6. `public.finance_col_childcare_rates` (`dataset_version_id`, `scope_type`, `geo_code`, `state_ab`, `infant_monthly_cents`, `toddler_monthly_cents`, `preschool_monthly_cents`, `school_age_monthly_cents`, `availability`, `unavailability_reason`).

**Security & Write-Freeze Controls (`AGENTS.md` §9, `FINANCE_PLATFORM_ARCHITECTURE.md` §6.2):**
- RLS enabled on all 6 tables with **zero** `anon`/`authenticated` mutation grants.
- All dataset writes execute via `SECURITY DEFINER` RPCs (`SET search_path = ''`) granted to `service_role` only.
- Register new mutating RPCs in `lib/platform/writeFreeze.ts` (`MUTATING_SUPABASE_RPCS`):
  - `import_finance_col_dataset`
  - `import_finance_col_batch`
  - `publish_finance_col_dataset`

### 8.2 API Contracts

| Route | Auth & Capability | Purpose |
|---|---|---|
| `GET /api/finance/salary-location-comparison/geography` | Public (state list) · Pro/Power (`accessFinanceSalaryLocationDetails` for county/ZIP/city resolution) | Reuses `lib/geo/financeGeography.ts` (`AUTO`, `CHOICE_REQUIRED`, `UNAVAILABLE` + city options). |
| `POST /api/finance/salary-location-comparison/calculate` | Public (state + gross + COL index only) · Free (adds filing status, taxes, take-home, benchmark living costs) · Pro (`accessFinanceSalaryLocationDetails`: full household, spouse income, county/ZIP, 3 housing modes, expense modes, savings) · Power (`accessAI` + Intelligence enablement flag adds deterministic savings break-even salary) | Server-authoritative deterministic comparison returning Location A, Location B, `B − A` deltas, executive summary, winner status, COL equivalent salary, Power-gated savings break-even salary, and full dataset provenance. |
| `GET / POST /api/finance/salary-location-comparison/scenarios` & `GET / PUT / PATCH / DELETE /.../scenarios/[scenarioId]` | Auth + `accessFinanceSalaryLocationScenarios` (Pro/Power) | Reuses `calculator_saved_scenarios` (`calculator_key = 'salary-location-comparison'`), `0/5/20` per-calculator quota (`applySavedScenarioQuota()`), `validateScenarioName` (40 chars), non-destructive downgrade, and immutable version provenance (`tax_ruleset_id` + SALT & COL dataset version IDs). |

### 8.3 Saved Scenario Load & Provenance Contract
- Loading a saved scenario restores all Location A & B inputs and immediately renders the saved calculation snapshot without requiring a manual re-click of Compare.
- If the active published `tax_ruleset_id`, SALT dataset versions, or COL dataset versions differ from the saved scenario's bound versions, reuse `FinanceRulesetUpdateLoadDialog` (View Saved Snapshot vs. Recalculate with Latest Published Data) and `FinanceSaveUpdatedScenarioDialog` on save-over.

---

## 9. Workspace UX & Information Architecture

1. **Top Action & Mode Header:** Breadcrumb (`Finance / Salary & Location Comparison`), title + concise explanation, **Annual / Monthly toggle**, primary action **`Compare`**, and beside it **`Save Scenario`** / **`Saved Scenarios`** jump/drawer control (Pro/Power), plus top-right close `X` link (`aria-label="Close and return to calculators"`).
2. **Shared Household Inputs Bar:** Filing status (Free+), Household adults & children (Pro/Power), Paid childcare applicability toggle (Pro/Power).
3. **Side-by-Side Location A & Location B Input Cards (2-Column Desktop Grid):**
   - Primary W-2 Salary (`Salary A` / `Salary B`) + optional Spouse W-2 Salary (Pro/Power).
   - Independent Geography: State (all), County / 5-digit ZIP / optional City refinement (Pro/Power, with `CHOICE_REQUIRED` disambiguation).
   - Independent Housing Mode selector (`Renting`, `Owning with Mortgage`, `Owning without Mortgage`) + mode-specific fields (Pro/Power).
   - Expandable **Household Expenses** accordion per location (Food, Transportation, Utilities, Childcare, Healthcare, Other) with `ESTIMATED` / `ACTUAL` / `NOT_APPLICABLE` controls and live benchmark tooltips (Pro/Power).
4. **Executive Summary Cards:**
   - **Net Position / Winner Card** (displays Location A/B advantage in `B − A` terms, or neutral **"Incomplete Comparison — Missing Data"** state when `isPartialEstimate` is true).
   - **COL-Based Equivalent Salary Card** vs. **Household Savings-Based Break-Even Salary Card** (Power-only, gated by `accessAI` + Intelligence enablement; clearly distinguished).
   - **Take-Home Pay & Savings Rate Card** (`Savings / Take-Home %` for A vs. B).
5. **Side-by-Side Comparison Table (`Location A | Location B | Difference (B − A)`):**
   - Grouped sections: Gross Income → Taxes (Federal, State, Local, Per-Earner FICA) → Estimated Take-Home → Housing & Property → Living Expenses → Estimated Savings & Savings Rate.
   - Null-safe `B − A` deltas (`—` / `N/A` when either side is `UNAVAILABLE`).
6. **Grouped Locked Previews:** Public sees unblurred COL comparison + grouped Free/Pro preview; Free sees unblurred take-home/disposable comparison + grouped Pro preview; Pro sees locked Power AI preview; Power sees **IMMIFIN Intelligence** card below **Your Saved Scenarios** (matching Calculator #2 placement; `"Coming soon — IMMIFIN Intelligence."` when flag disabled).
7. **Inline Saved Scenarios Table (Pro/Power):** Full 100%-width proportional table (`Name | Summary | Saved | Updated | Actions`) matching Calculator #1 & #2 (`load`, inline `rename`, `delete` confirmation modal).
8. **Compact Legal Bar:** Non-blocking Universal Disclaimer `V1.2` + `TermsOfUseModalTrigger` (no per-calculator legal pop-up gate).

---

## 10. MANDATORY — COMPLETE DS 2.0 COMPLIANCE (UAT & Release Acceptance Gate)

> **Release Gate Requirement:** Complete Design System 2.0 compliance is a **mandatory UAT and production release acceptance criterion** for `FIN-CALC-03`. Accepted **Calculator #1** (`TakeHomePaySavingsCalculator.tsx`) and **Calculator #2** (`StateLocalTaxCalculator.tsx`, `StateLocalTaxSavedLocations.tsx`) implementations are the **canonical visual and component references**.

1. **Full Workspace Width:** Mount inside `ds2-finance-calculator-page` consuming `100%` of the available Finance workspace width (no artificial narrow `max-w-*` containers or dead side gutters).
2. **Canonical Buttons:** Reuse existing turquoise primary buttons (`.btn-primary`) and standardized secondary button variants (`.btn-secondary`, `.finance-scenario-action-*`). Do not invent one-off button colors or styles.
3. **Design Tokens & Visual Language:** Preserve exact DS 2.0 typography, color palette, spacing scale, alignment, input heights, border radii, borders, focus rings, and card elevation from Calculator #1 & #2.
4. **Standardized Controls & States:** Reuse canonical dropdowns, cards, comparison tables, tooltips/disclosures, inline validation errors, loading spinners/skeletons, error banners, and empty states.
5. **Viewport-Centered Modals:** All modals (Save Scenario, Delete Confirmation, Ruleset Update Load, Save Updated Scenario, Terms of Use) MUST be centered within the visible viewport.
6. **Saved Scenarios Parity:** Follow Calculator #1 & #2's exact Save Scenario, inline Rename, Delete confirmation, 40-character name validation (`validateScenarioName`), deterministic `COALESCE(updated_at, created_at) DESC, id DESC` sorting, and `0/5/20` quota banner behavior.
7. **Shell, Navigation & Legal Preservation:** Preserve `FinanceSidebar` (activate `Salary & Location Comparison` link to `/finance/salary-location-comparison`), DS 2.0 breadcrumbs, Universal Disclaimer `V1.2`, and mandatory top-right close `X` link (`aria-label="Close and return to calculators"`, `h-9 w-9`, `/calculators` default; `AGENTS.md` §15).
8. **Responsive Layouts (Zero Overflow):** Verified across desktop (`1440px` / `1280px`), tablet (`768px–1024px`), and mobile (`375px–430px`) with zero unnecessary whitespace, zero misaligned fields, and zero page-level horizontal overflow.
9. **Zero Redundant Custom CSS:** Do **not** introduce calculator-specific visual styles where canonical DS 2.0 classes or shared Finance components already exist.

---

**Founder Pro UAT clarification (2026-12-21):** Spouse income is enabled only for MFJ; MFJ requires at least two household adults, all household counts must be within the existing integer bounds, and paid childcare requires one or more children. Save Scenario and Saved Scenarios open in centered dialogs. COL equivalent salary B uses gross household salary A multiplied by the BEA all-items index ratio B/A. County and regional local-income schedules remain subject to published SALT evidence; missing local payroll or income coverage remains unavailable.

**Founder partial-data UAT revision (2026-12-21):** Available-data take-home, disposable income or savings, entitled savings rate, expense and financial-advantage deltas remain visible for incomplete comparisons, with shared red exclamation tooltips that list specific unavailable components and their impact on hover, keyboard focus or tap. Public stays gross/COL only; Free remains state-level and has no savings-rate entitlement; Power break-even remains unavailable with partial data. Historical scenario snapshots use their original verified amounts without changing stored records. Essential inputs and the no-definitive-winner safeguard remain mandatory.

**Saved scenario UAT correction (2026-12-21):** Migration 043 was applied to DEV only (2026-12-21, history version 20261221120000) to extend the existing atomic saved-scenario RPC allowlist to salary-location-comparison, using Calculator #2's immutable ruleset binding and explicit single-row RPC response. The application adds top-level ruleset ID/version/hash from the verified matching calculation, rejects changed bindings, maps quota and duplicate-name conflicts, and preserves partial snapshots. DEV application and authenticated API plus rendered Save/Load/Delete passed, including partial-result restoration, Pro 5/6 and Power 20/21 quota boundaries, and non-destructive Power-to-Pro downgrade retention. All synthetic scenarios were removed; existing Calculator #1 (5) and #2 (2) saved rows retained identical fingerprints. RPC remains SECURITY DEFINER, service_role-only, with immutable binding. The configured DEV test account was returned to enabled Pro internal testing with canceled Stripe billing and underlying Free plan. PROD migration and release remain unauthorized.

**Final Pro UAT polish & Founder acceptance (2026-12-22):**
- Inline `Your Saved Scenarios` refactored to reuse Calculator #2's semantic 5-column `<table>` + `<colgroup>` layout (`23% / 24% / 19% / 12% / 22%`, `min-w-[52rem]`, zero horizontal overflow at `1440px` desktop, zero column wrapping/overlap).
- Entire `Your Saved Scenarios` section hides automatically when `0` accessible saved scenarios exist (`ordered.length === 0`), appears automatically after the first successful save, and hides again when the last scenario is deleted (`Save Scenario` button, entitlements, and persistence preserved).
- Added a permanently visible **`Reset All`** button (`finance-calc-reset btn-secondary`) directly beside **`Compare`** (available before and after loading any saved scenario) that resets all inputs, display period, results, charts, errors, notifications, and active loaded scenario association to initial state without deleting or modifying saved scenarios.
- Removed the top-right close `X` button on Calculator #3 per explicit Founder UAT direction.
- **Founder UAT Accepted (`2026-12-22`).** Consolidated Production release readiness verified PASS (`456/456` Finance regression tests, `tsc --noEmit`, `npm run lint`, `npm run build`). See [FIN-CALC-03-PROD-RELEASE-READINESS.md](./releases/FIN-CALC-03-PROD-RELEASE-READINESS.md).

## 11. Validation & Automated Test Coverage Plan

1. **Unit & Contract Tests (`npx tsx --conditions=react-server --test`):**
   - **Shared Location Cost Engine (`lib/finance/locationCost/*.test.ts`):** BEA RPP fallback (`MARPP → PARPP → SARPP`), HUD `SAFMR → County FMR → State FMR`, bedroom scaling, all 6 double-counting invariants (HUD gross-rent decomposition, P&I vs. PITI, childcare exclusion from BLS Other, sales-tax non-duplication, `NOT_APPLICABLE` vs. `UNAVAILABLE` fail-closed), and NDCP county → state median → `UNAVAILABLE`.
   - **Calculator #3 Domain Engine (`lib/finance/salaryLocation/*.test.ts`):** Per-earner FICA cap verification (e.g., two earners each below/above SS wage base), all 3 housing modes independently across A & B, Free-tier filing-status benchmark rules (`Single`/`MFS`, `MFJ`, `HOH`), `B − A` null-safe deltas, take-home savings rate, winner guard (`INCONCLUSIVE_PARTIAL_DATA` for `6/51` isolated states or missing childcare), COL equivalent salary vs. deterministic savings break-even salary bisection convergence.
   - **Entitlement & Security Tests:** Server-side stripping of spouse income / Pro housing / Pro geography / Pro expenses for Public & Free requests; `403` capability checks on scenarios; `503` write-freeze enforcement for all new mutating RPCs.
   - **UI Render / DS 2.0 Contract Tests (without `--conditions=react-server`):** Verify canonical DS 2.0 classes, close `X` link `aria-label`, Annual/Monthly toggle, centered modal contracts, and grouped locked previews.
2. **Database Contract Tests:** Disposable PostgreSQL 17 migration + RLS + immutability + `service_role`-only RPC tests (`042_finance_col_datasets.database.test.sql`) before any DEV/PROD apply.
3. **Release Checks:** `npx tsc --noEmit`, `npm run lint`, full Finance + Legal + Write-Freeze regression, `npx @opennextjs/cloudflare build`, localhost visual/responsive DS 2.0 UAT across Public/Free/Pro/Power, and Founder acceptance.

---

## 12. Founder-Approved Final Decisions & Governance Gates (`2026-12-18`)

All design open items are **RESOLVED AND FOUNDER APPROVED (`2026-12-18`)**:

1. **Homeownership Default Educational Assumptions (APPROVED):** Homeowners insurance at **`0.35% / yr`** and maintenance at **`1.0% / yr`** of home value are approved as disclosed, overridable educational assumptions (explicitly not location-specific insurance/contractor quotes).
2. **Dual-Earner Break-Even Methodology (APPROVED):** Hold Location B spouse salary fixed and deterministically solve for required Location B primary W-2 salary.
3. **Childcare Fallback Policy (APPROVED):** `County NDCP → State Median NDCP` fallback with explicit vintage and fallback disclosure; fail closed to `UNAVAILABLE` where unsupported, allowing `ACTUAL` expense override.
4. **Break-Even Salary Entitlement Correction (APPROVED):** Household Savings-Based Break-Even Salary is **Power-only**, gated by `accessAI` + existing platform Intelligence enablement, while preserving 100% deterministic server-side calculation. All other approved entitlements remain unchanged.
5. **Implementation & Separate Migration Gate (APPROVED):** Implementation is authorized on feature branch `feature/finance-calculator-03-salary-location`. Migration `042` (`20261218120000_042_finance_col_datasets.sql`) and COL dataset ingestion scripts are prepared in code only; executing migrations or ingestion in DEV or PROD requires separate Founder authorization.
