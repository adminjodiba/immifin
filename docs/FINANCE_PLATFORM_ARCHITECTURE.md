# IMMIFIN Finance Platform Architecture

| Field | Value |
| --- | --- |
| **Document** | Canonical Shared Finance Platform Architecture |
| **Task ID** | `FIN-ARCH-002` |
| **Status** | **Production As-Built — Canonical Reusable Foundation** |
| **Date** | 2026-12-13 |
| **Policy Standard** | `AGENTS.md` v2.3 (`FIN-01-RELEASE-002` — educational financial estimator standard) |
| **Production Baseline** | `origin/main` `8181cdb` · Worker `34bec3c8` · Next.js `16.5.1` / OpenNext `1.21.0` · PROD Migrations `024–037` · Published Ruleset `2026.5` (`45/51` jurisdictions) |
| **Owner** | Technical Architecture / Founder |

> **Authority:** This document is the single canonical engineering reference for shared IMMIFIN Finance infrastructure. Every future Finance calculator (Calculator #2+) MUST reuse these shared engines, governance contracts, security boundaries, and UI/legal patterns, and maintain its own calculator-specific design document (following [FINANCE_CALCULATOR_01_DESIGN.md](./FINANCE_CALCULATOR_01_DESIGN.md)).

---

## 1. Architecture & Module Map (Reusable vs. Calculator #1-Specific)

IMMIFIN Finance is an **educational financial estimator** (not CPA-grade tax preparation software). It separates deterministic integer-cent calculation engines, immutable versioned tax rulesets, fail-closed authorization, and server-owned persistence from thin client UI components.

| Layer | Directory / Files | Scope | Responsibility |
| --- | --- | --- | --- |
| **Core Calculation Primitives** | `lib/finance/calculationFoundation.ts`, `lib/finance/rulesetVersioning.ts` | **Reusable Platform** | Safe integer-cent `MoneyCents` arithmetic, deterministic rounding, `CalculationResult<T>`, ruleset provenance comparison. |
| **2026 Tax Engine** | `lib/finance/taxEngine2026/*` (`21` files) | **Reusable Platform** | Stateless federal/state income & payroll evaluation (`annualStateTaxEvaluator.ts`, `stateIncomeTaxEvaluator.ts`, `statePayrollTaxEvaluator.ts`, `coverage.ts`, `federalEitcDependency.ts`, `wave2aSafeguardedPackets2026.ts`). |
| **Annual Tax Rules Governance** | `lib/finance/taxRules/*` (`23` files) | **Reusable Platform** | Immutable `CanonicalTaxRuleset` V1/V2 schema, canonical SHA-256 hashing, Admin import/preview/source-verification/V2 jurisdiction reviews/technical bundle preflight/publication, and published ruleset resolution. |
| **State-Specific Input Framework** | `lib/finance/taxInputs/*` (`7` files), `components/finance/StateSpecificTaxInputs.tsx` | **Reusable Platform** | Declarative 51-jurisdiction statutory input catalog, conditional applicability resolution, tier-aware validation, and tax-year rollover stripping. |
| **Saved Scenarios Persistence** | `lib/finance/savedScenarios.ts`, `lib/finance/savedScenarioService.ts`, `calculator_saved_scenarios` (`024`/`029`/`031`) | **Shared Schema + Calculator-Keyed Service** | DB schema is calculator-keyed (`calculator_key`); current service/types are wired for `take-home-pay-savings` and serve as the template for future calculators. |
| **Platform Legal & Disclosures** | `lib/legal/*`, `components/legal/*`, `components/finance/FinanceDisclosuresSection.tsx` | **Reusable Platform** | Mandatory Universal Disclaimer `V1.2` (`034`), shared `TermsOfUseModal`, non-blocking Finance disclosures section. (`lib/finance/legal/*` and `POST /api/finance/legal/disclaimer` are retired HTTP `410`.) |
| **Finance Shell & Navigation** | `components/finance/FinanceSidebar.tsx`, `components/finance/FinanceOverviewBody.tsx`, `app/finance/page.tsx` | **Reusable Platform** | DS 2.0 Finance navigation rail, overview hub, and calculator close (`X`) standard (`AGENTS.md` §15). |
| **Admin Tax Rules UI** | `components/admin/AdminTaxRulesManagement.tsx`, `AdminTaxRulesV2JurisdictionReviewPanel.tsx`, `app/api/admin/tax-rules/**` | **Reusable Platform** | Governed Admin intake, official-source verification, V2 jurisdiction readiness, atomic bulk technical approval, and publication UI. |
| **Calculator #1 Domain & UI** | `lib/finance/takeHomePay/*` (`15` files), `components/finance/TakeHomePay*.tsx`, `FinanceRulesetUpdateLoadDialog.tsx`, `FinanceSaveUpdatedScenarioDialog.tsx`, `app/api/finance/take-home-pay-savings/**`, `app/(calculators\|finance)/take-home-pay-savings/page.tsx` | **Calculator #1-Specific** | Take-Home Pay & Savings orchestration, state comparison, insights, active-scenario dirty tracking, and Calculator #1 UI. |

---

## 2. Reusable Calculation Engines & Actual Interfaces

### 2.1 Core Foundation (`lib/finance/calculationFoundation.ts`)
- `FINANCE_CALCULATION_ENGINE_VERSION = "finance-foundation-v1"`
- `MoneyCents` (branded safe integer US cents)
- `CalculationResult<T>` = `CalculationSuccess<T>` (`status: "ok"`) | `CalculationFailure` (`status: "invalid" | "unavailable" | "unsupported"`)
- Pure helpers: `parseDollarsToCents`, `addCents`, `subtractCents`, `scaleCents`, `createCalculationMetadata`, `calculationSuccess`, `unsupportedCalculation`.

### 2.2 Tax Engine Contracts (`lib/finance/taxEngine2026/contracts.ts`, `annualStateTaxEvaluator.ts`, `coverage.ts`)
- `US_STATE_AND_DC_CODES` (`51` jurisdictions), `StateOrDistrictCode`
- `TaxComponentAvailability`: `"VERIFIED" | "PREVIOUSLY_VERIFIED" | "UNAVAILABLE" | "NOT_APPLICABLE"`
- `TaxComponentResult`: structured per-component liability (`amountCents: MoneyCents | null`), availability, provenance/source notes, and explicit exclusion reasons.
- `evaluateAnnualStateIncomeTaxFromPacket(...)`: pure evaluator over `AnnualStateIncomeTaxPacketV2` enforcing:
  - `NO_STATE_INCOME_TAX` packet triple-invariant (`authorityStatus === "NO_STATE_INCOME_TAX" && rateModel.kind === "none" && taxBase === "NONE"`) + cross-state `workStateCode` fail-closed guard (`018B.3E.6D`).
  - Taxing-state `fullYearResidentConfirmed === true` gate.
  - Parameterized AGI-threshold low-income credit fail-closed guard (`lowIncomeCreditFailClosedBelowAgiCents`, e.g., `GA < $20,000`) and `FEDERAL_EITC` dependency guard (e.g., `IL` EITC ceilings `$62,974` / `$70,244`, `018C.2C`).
- `aggregateTaxCoverage(...)`: aggregates known vs. excluded tax components without ever coercing `UNAVAILABLE` components to `$0`.

### 2.3 Mode-Aware Double-Authorization Runtime Gate (`lib/finance/takeHomePay/trustedRuntimeTaxEngine.ts`)
- `TrustedTaxAuthorizationProvider` (`authorizationFor(jurisdiction, component, publication)`)
- `TrustedTaxApprovalMode`: `"TECHNICAL_FOUNDER_VERIFIED" | "INDEPENDENT_PROFESSIONAL_ATTESTED"`
- **Double fail-closed invariant:** A V2 state income tax packet executes **only** when BOTH:
  1. Server-owned `TrustedTaxAuthorizationProvider` authorizes `(jurisdiction, component, publication)` from live DB review heads (`readGovernedJurisdictionSnapshot`), AND
  2. The immutable V2 ruleset packet declares `runtimeAuthorization === "AUTHORIZED"`, matches exact `taxYear` / `evidencePacketSha256` / `publication`, and matches mode-specific attestation invariants:
     - `TECHNICAL_FOUNDER_VERIFIED`: `packet.reviewerAttested === false` + valid 64-hex committed `acceptanceRecordSha256` bundle hash.
     - `INDEPENDENT_PROFESSIONAL_ATTESTED`: `packet.reviewerAttested === true` + `acceptanceRecordSha256 === null`.
- Any missing, revoked, mismatched, or unverified jurisdiction fails closed to `UNAVAILABLE` (`amountCents: null`).

---

## 3. Calculation Sequence, Precision & Rounding

1. **Integer-cent representation:** All monetary values are parsed from text/decimal inputs into safe integer `MoneyCents` (`Number.MAX_SAFE_INTEGER` guarded). Floating-point dollar arithmetic is prohibited.
2. **Rounding rule:** Half away from zero at the integer-cent boundary; scaling supports up to `8` decimal places (`MAX_SUPPORTED_SCALING_DECIMALS = 8`, e.g., statutory employee contribution shares).
3. **Standard deterministic sequence:**
   - Validate and normalize inputs (reject negative/unsafe/NaN values; never fabricate missing assumptions).
   - Resolve immutable published ruleset (or exact bound historical ruleset for saved scenarios).
   - Compute federal ordinary income tax (progressive brackets in integer cents + confirmed dependent credits if supported by ruleset).
   - Compute per-earner FICA payroll taxes (Social Security capped per earner at `socialSecurityWageBaseCents`; Medicare + filing-status Additional Medicare).
   - Evaluate governed state income tax (through mode-aware double-authorization gate), verified state employee payroll programs, and local tax availability.
   - Aggregate known taxes, known-tax take-home pay, expenses, and estimated savings; emit explicit partial-estimate disclosure whenever any component is `UNAVAILABLE`.
4. **Liability vs. withholding:** Estimates represent **annualized estimated tax liability**, never payroll withholding schedules.

---

## 4. Tax Ruleset Resolution & Governance

Detailed governance history lives in [FIN-01-ARCH-001](./Architecture/FIN-01-ARCH-001-ANNUAL-TAX-RULES-ARCHITECTURE-REVIEW.md) and [ADR-FIN-01-TAX-018A](./Architecture/ADR-FIN-01-TAX-018A-STATE-INCOME-TAX-RUNTIME-AUTHORIZATION.md).

- **Immutable ruleset model (`CanonicalTaxRuleset` V1 & V2):** Identified by `(ruleset_key, tax_year, version)` with deterministic `canonical_sha256` and raw file `source_sha256`. Published rulesets are immutable (`finance_tax_rulesets_immutable` trigger).
- **Governed lifecycle:**
  1. **Import candidate** (`import_finance_tax_ruleset` RPC) → `status = 'imported'` (never active).
  2. **Official-source verification** (`record_finance_tax_ruleset_source_verification` RPC) → append-only evidence JSONB verified against Postgres `encode(digest(evidence_report::text, 'sha256'), 'hex')`, `findings: []` → `passed`.
  3. **V2 jurisdiction intake** (`append_finance_jurisdiction_review` RPC) → `PENDING` bound to exact `canonical_sha256` and retained on-disk evidence lineage (`jurisdictionEvidenceLineage.ts`).
  4. **Technical verification bundle preflight & atomic bulk approval** (`record_technical_finance_jurisdiction_approvals_batch` RPC) → server resolves immutable bundle from `committedTechnicalVerificationBundles.ts` (prevents runtime fabrication), verifies benchmark/lineage hashes, and commits all selected `PENDING` jurisdictions atomically under `TECHNICAL_FOUNDER_VERIFIED`.
  5. **Governed publication** (`publish_finance_tax_ruleset` RPC + `enforce_finance_governed_jurisdiction_publication` trigger, migration `037`) → verifies mode-aware readiness (`technical_verifier_ready() = true`) and atomically archives any prior published ruleset for `(ruleset_key, tax_year)`.
- **Runtime resolution (`lib/finance/taxRules/taxRulesetService.ts` + `savedScenarioService.ts`):**
  - Fresh calculations: `resolvePublishedTaxRuleset(TAX_RULESET_KEY_US_W2_INCOME_PAYROLL, taxYear)` + live `readGovernedJurisdictionSnapshot(databaseId)`.
  - Saved scenarios: `resolveHistoricalTaxRuleset(taxRulesetId)` with fail-closed provenance verification (never silently upgrades a saved scenario).

---

## 5. State-Specific Input Framework (`lib/finance/taxInputs/*`)

Authoritative specification: [FIN-01-TAX-014A-STATE-SPECIFIC-TAX-INPUT-FRAMEWORK.md](./Architecture/FIN-01-TAX-014A-STATE-SPECIFIC-TAX-INPUT-FRAMEWORK.md).

- **Three-layer design:**
  1. `catalog.ts`: declarative 51-jurisdiction statutory input definitions (e.g., exemptions, age/blindness indicators, state-specific flags).
  2. `resolveApplicableInputs.ts`: determines which inputs apply for `(stateCode, filingStatus, taxYear, tier)`.
  3. `validation.ts` & `draft.ts`: tier-aware validation, pruning of non-applicable keys (`pruneNonApplicableStateSpecificInputs`), and automatic stripping of time-sensitive inputs on cross-year tax-year rollover (`stripTimeSensitiveInputsOnTaxYearChange`).
- **Shared UI component:** `components/finance/StateSpecificTaxInputs.tsx` renders applicable conditional controls cleanly without hardcoding state branches in calculator forms.
- **Residency confirmation (`FIN-01-TAX-018C.2B`):** `fullYearResidentConfirmed?: boolean` (`true` = Yes, `false` = No, `undefined` = Unanswered) is a shared Free/Pro/Power control required for authorized taxing states and cleared on residence-state change, cross-year tax-year change, or `Reset all`.

---

## 6. Database Schemas, RPCs & Security Boundaries

### 6.1 Finance & Legal Tables (Migrations `024–037`, Strictly Additive)
| Migration(s) | Table | Purpose |
| --- | --- | --- |
| `024`, `029`, `031` | `calculator_saved_scenarios` | Per-profile saved scenarios (`calculator_key`, `tax_ruleset_id`, `logical_scenario_id`, `revision_number`, JSONB input & calculation). |
| `031` | `calculator_saved_scenario_revisions` | Internal immutable revision history created on atomic scenario replacement. |
| `025`, `026`, `028` | `finance_tax_rulesets` | Immutable imported/published/archived annual tax rulesets (`canonical_sha256`, `source_sha256`). |
| `027` | `finance_tax_ruleset_source_verifications` | Append-only official-source verification evidence records. |
| `032`, `033`, `035`, `036`, `037` | `finance_tax_ruleset_jurisdiction_reviews` | Append-only per-jurisdiction review ledger (`PENDING`, `APPROVED`, `REJECTED`, `REVOKED`) with two-tier provenance (`approval_mode`, bundle reference/SHA-256/payload). |
| `030` | `finance_legal_acceptances` | Historical Finance disclaimer records (retained read-only; gate retired). |
| `034` | `legal_session_acceptances` | Immutable Universal Disclaimer session acceptance records (`V1.2`). |

### 6.2 Security Boundaries & Registered Mutating RPCs
- **Identity & Authorization:** Clerk owns authentication (`middleware.ts` stays lightweight Clerk-only; never add Supabase calls to middleware). Admin endpoints enforce `requireAdmin()`; user endpoints resolve Clerk identity → Supabase `profiles.id` server-side.
- **Database Privileges:** All Finance/Legal governance tables enforce RLS with zero direct `anon`/`authenticated` mutation grants; mutations execute exclusively via `SECURITY DEFINER` RPCs with `SET search_path = ''` granted to `service_role` only.
- **Write-Freeze Compliance (`lib/platform/writeFreeze.ts`):** Every mutating Finance/Legal RPC MUST be registered in `MUTATING_SUPABASE_RPCS` (currently `11` Finance/Legal RPCs: `import_finance_tax_ruleset`, `record_finance_tax_ruleset_source_verification`, `append_finance_jurisdiction_review`, `record_technical_finance_jurisdiction_approval`, `record_technical_finance_jurisdiction_approvals_batch`, `publish_finance_tax_ruleset`, `create_calculator_saved_scenario`, `replace_calculator_saved_scenario`, `purge_calculator_saved_scenario_revisions_for_profile`, `record_finance_legal_acceptance`, `record_universal_legal_session_acceptance`).

---

## 7. Subscription & Saved Scenario Integration

- **Capability-First Entitlements (`lib/subscription/capabilities.ts`, `assertCapability.ts`):**
  - Never scatter raw plan or Stripe-status checks.
  - Current Finance capabilities: `CAPABILITY.financeTakeHomePayDetails` (`accessFinanceTakeHomePayDetails`) and `CAPABILITY.financeTakeHomePayScenarioPlanning` (`accessFinanceTakeHomePayScenarioPlanning`) — Free: `false`, Pro: `true`, Power: `true`.
  - Future Finance calculators must add named capabilities in `lib/subscription/capabilities.ts` and enforce them server-side and in UI lock states.
- **Saved Scenario Quotas & Non-Destructive Downgrade (`lib/finance/savedScenarios.ts`):**
  - `SAVED_SCENARIO_LIMIT_BY_TIER`: Free `0`, Pro `5`, Power `20`.
  - Downgrades never delete or archive retained scenarios; `applySavedScenarioQuota()` returns the top `limit` scenarios ordered by `COALESCE(updated_at, created_at) DESC, id DESC`, reports `hiddenRetainedCount`, and allows saving new scenarios only when `totalRetainedCount < limit`.

---

## 8. Shared UI, Legal & Validation Frameworks

- **DS 2.0 Finance Shell:** Use `FinanceSidebar` + `FinanceDisclosuresSection` (Server Component) and the mandatory calculator close (`X`) link standard (`aria-label="Close and return to calculators"`, `h-9 w-9`, `/calculators` default; `AGENTS.md` §15).
- **Legal Disclosures (`docs/UNIVERSAL_DISCLAIMER_DESIGN.md`):**
  - Authenticated sessions are gated once per session by **Universal Disclaimer `V1.2`** (`UniversalDisclaimerScreen`, migration `034`).
  - Permanent non-blocking Finance disclosures render via `FinanceDisclosuresSection` with `TermsOfUseModalTrigger` opening the shared read-only `TermsOfUseModal` (`lib/legal/termsOfService.ts`).
  - Do **not** re-introduce a separate Finance pop-up gate (`POST /api/finance/legal/disclaimer` is permanently retired HTTP `410`).
- **Server/Client Separation:** Keep route pages as Server Components that resolve the active governed ruleset and pass serialized read-only props into small interactive Client Components (`AGENTS.md` §6).

---

## 9. Testing Conventions

- **Unit & Contract Tests:** Executed with Node's native test runner via `npx tsx --conditions=react-server --test <files>` (use `--conditions=react-server` for server-only Finance/legal/write-freeze modules; omit `--conditions=react-server` for client-render tests importing `react-dom/server`).
- **Database Contract & Concurrency Tests:** SQL assertions (`*.database.test.sql`) and multi-session concurrency scripts (`scripts/finance/test-*-concurrency.mjs`) run against disposable local PostgreSQL 17 with `ON_ERROR_STOP=1` (`001–002` + `024–037`) before any DEV/PROD migration apply.
- **Release Checks:** `npx tsc --noEmit`, `npm run lint` (ESLint 9 flat config `eslint.config.mjs`), targeted/full Finance + legal + write-freeze regression, and `npx @opennextjs/cloudflare build` (Next.js `16.5.1` / OpenNext `1.21.0`, no unsupported-version flag).

---

## 10. Mandatory Calculator #2+ Integration Playbook

Every future Finance calculator (e.g., Calculator #2 State & Local Tax, Calculator #3 Salary & Location Comparison) MUST follow these steps:

1. **Author Calculator-Specific Design Doc:** Create `docs/FINANCE_CALCULATOR_0X_DESIGN.md` referencing this architecture document and `docs/FINANCE_PRODUCT_DESIGN.md`.
2. **Reuse Calculation Foundation & Tax Engine:**
   - Import `MoneyCents` and arithmetic/result primitives from `lib/finance/calculationFoundation.ts` (never use floating-point dollars).
   - Resolve active tax rules via `resolvePublishedTaxRuleset` + `readGovernedJurisdictionSnapshot` + `evaluateTrustedRuntimeTaxComponents` / `evaluateAnnualStateIncomeTaxFromPacket`. Never duplicate federal/state tax tables or bypass the mode-aware double-authorization gate.
   - Preserve fail-closed `UNAVAILABLE` handling and partial-estimate disclosures; never represent unavailable tax values as `$0`.
3. **Reuse State-Specific Inputs & Residency Controls:** Wire `lib/finance/taxInputs/*` and `StateSpecificTaxInputs.tsx` plus shared `fullYearResidentConfirmed` semantics.
4. **Wire Capability-First Entitlements:** Define named capabilities in `lib/subscription/capabilities.ts` and enforce them on every API route and locked UI surface.
5. **Wire Saved Scenarios (If Applicable):** Reuse `calculator_saved_scenarios` with a unique `calculator_key`, bind `tax_ruleset_id`, reuse `applySavedScenarioQuota()` non-destructive downgrade behavior, and enforce fail-closed historical ruleset verification on load.
6. **Register Any New Mutating RPCs:** Grant execute to `service_role` only (`SECURITY DEFINER`, `SET search_path = ''`) and register the RPC name in `lib/platform/writeFreeze.ts` (`MUTATING_SUPABASE_RPCS`).
7. **Reuse UI & Legal Shell:** Mount inside the DS 2.0 Finance shell (`FinanceSidebar`, `FinanceDisclosuresSection`, close `X` button); rely on Universal Disclaimer `V1.2` (no per-calculator legal modal).
8. **Validate:** Add deterministic unit/contract tests (`tsx --conditions=react-server --test`), verify `tsc`, `lint`, and Cloudflare OpenNext compatibility.

---

## 11. Current Limitations & Supported Extension Points

- **Current Production Coverage (`2026.5`):** `45/51` jurisdictions authorized under `TECHNICAL_FOUNDER_VERIFIED` (`9` Wave 1 no-wage-income-tax + `36` taxing states); `6/51` (`CO, IN, KY, MI, UT, WI`) isolated as `UNAVAILABLE` pending refreshed evidence packets.
- **Unmodeled Tax Components (Disclosed):** Local/municipal wage income taxes, unmodeled state employee payroll programs (e.g., AK SUI, WA PFML/WA Cares), non-wage/self-employment income, itemized deductions, AMT, and specialized credits.
- **Governance & Tooling Extension Points:**
  - `INDEPENDENT_PROFESSIONAL_ATTESTED` tier is implemented in schema/runtime (`035`/`037`) and remains safely disabled (`professional_verifier_ready = false`) until a qualified external reviewer workflow is activated.
  - Admin UI currently supports single-jurisdiction `PENDING` intake and atomic bulk technical approval; bulk `PENDING` intake UI is a clean future Admin enhancement.
  - `savedScenarioService.ts` is currently typed to `TakeHomePaySavingsScenarioInput`; generalizing it by `calculator_key` is the clean extension point for Calculator #2+ saved scenarios.
