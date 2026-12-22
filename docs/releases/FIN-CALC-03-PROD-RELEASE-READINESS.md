# FIN-CALC-03 — Production Release Readiness & Promotion Runbook

| Field | Value |
| --- | --- |
| **Document** | Consolidated Production Release Readiness Assessment & Promotion Sequence |
| **Workstream** | Finance Calculator #3 — Salary & Location Comparison (`FIN-CALC-03`) |
| **Date** | 2026-12-22 |
| **Branch** | `feature/finance-calculator-03-salary-location` |
| **Calculator Key** | `salary-location-comparison` |
| **Routes** | Public: `/calculators/salary-location-comparison` · Workspace: `/finance/salary-location-comparison` |
| **Production Baseline** | `origin/main` `6e50f66` · Worker `#216` (`6871dda2-1b7d-40eb-977e-81617233f6ee`) · PROD Ruleset `2026.6` (`a76327db...`) |
| **Readiness Verdict** | **PROD DATABASE PROMOTED (`2026-12-22`) · APPLICATION RELEASE AUTHORIZED** — PROD backup captured, Migrations `042` & `043` applied, all `4/4` COL datasets promoted with `100%` DEV SHA-256 & row-count parity, baseline intact, and all `5` authorized `SECURITY DEFINER` RPC signatures verified. Proceeding with Steps 4–6 (commit/merge/push, Cloudflare deployment verification, PROD smoke tests). Formal closure awaits Founder Production UAT acceptance. |

---

## 1. Consolidated Verification Matrix

| Gate / Area | Status | Verified Evidence |
| --- | --- | --- |
| **Public / Free / Pro / Power Entitlements** | **PASS** | `lib/finance/salaryLocation/entitlementAndUi.test.ts` (`5/5`), `salaryLocation.test.ts` (`8/8`). Server-side `parseSalaryLocationComparisonInput` strips/rejects spouse wages, county/ZIP, housing modes, and expense overrides when `allowProFields=false` (`403`). Free tier enforces filing-status benchmarks, state-level scope, and `savingsRateOnTakeHomeBps = null`. MFJ/adult/childcare invariants enforced. |
| **Save / Load / Rename / Delete & Quotas (`0/5/20`)** | **PASS** | DEV authenticated API + UI verification (`2026-12-21` & `2026-12-22`) confirmed Save, Load (including partial snapshots), inline Rename (`40`-char validation), Delete confirmation, Pro `5/6` and Power `20/21` quota boundaries, non-destructive Power→Pro downgrade retention, and immutable ruleset binding (`Migration 043`). DEV baseline clean (`0` Calc #3 synthetic rows; Calc #1 `5` and Calc #2 `2` rows unchanged). |
| **Reset All & Empty Saved-Scenario Behavior** | **PASS** | Permanently visible `Reset All` beside `Compare` verified via Playwright live E2E (`http://localhost:3000/calculators/salary-location-comparison`): clears all inputs, display period, results, charts, errors, and loaded scenario association without modifying saved scenarios. Top-right close `X` button removed (`0` matches). `SalaryLocationSavedScenarios` returns `null` when `ordered.length === 0`, appears on first save, and hides again when last scenario is deleted. Semantic 5-column table verified via Playwright at `1440px` (`893px === 893px`, zero overflow/overlap) and `1280px`. |
| **Power Break-Even & Intelligence Gating** | **PASS** | Deterministic bisection solver gated strictly to `tier === "power" && powerIntelligenceEnabled` (`accessAI` + `IMMIFIN_INTELLIGENCE_ENABLED`). Pro/Free/Public receive `LOCKED_POWER_ONLY`; Power with flag off receives `INTELLIGENCE_DISABLED` (`"Coming soon — IMMIFIN Intelligence."`); partial data fails closed to `UNAVAILABLE_PARTIAL_DATA`. |
| **Calculator #1 & #2 Regression** | **PASS** | Full `lib/finance/**/*.test.ts` regression suite: **`456/456 PASS`** (`72` suites, `0` failures) covering Calculator #1 (`takeHomePay/*`, `taxEngine2026/*`, `taxInputs/*`, `taxRules/*`), Calculator #2 (`stateLocalTax/*`, `saltImport/*`), Calculator #3 (`salaryLocation/*`, `locationCost/*`, `colImport/*`), `savedScenarios*`, and `legal/financeDisclaimer*`. |
| **DEV Migrations `042` & `043`** | **PASS** | Verified in DEV (`vnhnagsuhisymougtoxs`) `supabase_migrations.schema_migrations`: `20261219223823` (`042_finance_col_datasets`) and `20261221120000` (`043_calculator_saved_scenarios_salary_location`). All `3` new COL mutating RPCs (`import_finance_col_dataset`, `import_finance_col_batch`, `publish_finance_col_dataset`) registered in `lib/platform/writeFreeze.ts`. |
| **DEV Published COL Datasets (`4/4`)** | **PASS** | Verified in DEV `public.finance_col_dataset_versions` (`4` published, `0` imported/archived) with exact row counts and canonical SHA-256 digests (§2 below). |
| **TypeScript (`npx tsc --noEmit`)** | **PASS** | `0` errors. |
| **ESLint (`npm run lint`)** | **PASS** | `0` errors (`2` pre-existing known warnings outside Finance: `cloudflare/custom-worker.ts`, `lib/hooks/useFavorites.ts`). |
| **Production Build (`npm run build`)** | **PASS** | Next.js `16.5.1` (Turbopack) compiled cleanly; `109/109` static pages generated; all Calculator #1, #2, and #3 public/workspace/API routes verified. |
| **OpenNext Cloudflare Build** | **NOT RUN LOCALLY** | Standard `npm run build` passed; `opennextjs-cloudflare build` executes automatically in Cloudflare Git Build upon push to `origin/main` (optional local run available if desired prior to push). |

---

## 2. Exact Verified DEV COL Dataset Parity Manifest (For PROD Promotion)

All four COL datasets promoted to Supabase Production (`pmkxbxrejvybagqcysdv`) MUST match these exact DEV (`vnhnagsuhisymougtoxs`) versions, row counts, and SHA-256 digests:

| Domain | Version Label | Vintage | Status | Row Count(s) | `canonical_sha256` |
| --- | --- | --- | --- | --- | --- |
| `bea_rpp` | `bea-rpp-2025-omb2023` | `2025` | `published` | `485` RPP + `1,844` county-CBSA maps | `b8b5076af61f41815eeeec509b372863dd5193948037ce19d64dac787959b029` |
| `bls_ce` | `bls-ce-2024` | `2024` | `published` | `5` household-size baselines | `028794d312a7cd069d63e37d1d5d140ec5d275648458efce85c75f1c67dff5e1` |
| `dol_ndcp` | `dol-ndcp-2018` | `2018` | `published` | `3,193` childcare rows | `14ada66937e6dfc0cc3531b7af6f7a84c306cbd344ccfc486e5518e38d9384a8` |
| `hud_fmr` | `hud-fmr-fy2026` | `2026` | `published` | `41,609` FMR/SAFMR rows | `93877137d5fcf8c725fd87bd43dc30278a9ce5db68b94fb275f5d0dfbf6706f5` |

---

## 3. PROD Database Promotion & RPC Security Verification Evidence (`2026-12-22`)

Executed against Supabase Production (`pmkxbxrejvybagqcysdv`) via governed PostgreSQL/`psql` + `pg_dump` CLI (`scripts/finance/col-import/loadColDatasetsTarget.ts`):

- **Step 1 — Pre-Migration Backup:** Captured & verified in `C:\IMMIFIN-Recovery\`.
- **Step 2 — Atomic PROD Migrations:** `042_finance_col_datasets` (`20261218120000`) and `043_calculator_saved_scenarios_salary_location` (`20261221120000`) applied cleanly and registered in `supabase_migrations.schema_migrations`.
- **Step 3 — COL Dataset Promotion (`4/4`):** All four federal datasets (`bea-rpp-2025-omb2023`, `bls-ce-2024`, `dol-ndcp-2018`, `hud-fmr-fy2026`) published with `100%` DEV row-count (`485`+`1,844`, `5`, `3,193`, `41,609`) and `canonical_sha256` parity. Pre/post baseline (`profiles`, `subscriptions`, Calc #1/#2 saved scenarios, SALT datasets, published tax ruleset `2026.6`) verified unchanged.
- **RPC Security Investigation (`colSecurityDefinerRpcs = 5`):** Confirmed 100% expected and identical to DEV (`vnhnagsuhisymougtoxs`): `public.create_calculator_saved_scenario` has two authorized overloads (6-arg legacy wrapper from Migration `024`/`029` + 7-arg ruleset-bound RPC updated by Migration `043`, both `SECURITY DEFINER`, `search_path=public, pg_temp`, `service_role` execute only) alongside the three Migration `042` COL RPCs (`import_finance_col_dataset`, `import_finance_col_batch`, `publish_finance_col_dataset`, all `SECURITY DEFINER`, `search_path=""`, `service_role` execute only). Verifier in `loadColDatasetsTarget.ts` updated to validate all 5 exact identity signatures, `SECURITY DEFINER`, `search_path`, and `EXECUTE` grants directly.
- **RLS & Client Isolation:** `6/6` `finance_col_*` tables have RLS enabled with `0` `anon` and `0` `authenticated` grants.

---

## 4. Exact Production Release Sequence

Execute strictly in order **only after Founder authorization**:

1. **Pre-Migration Production Backup (Mandatory):**
   - Capture a verified PostgreSQL dump of Supabase PROD (`pmkxbxrejvybagqcysdv`) into `C:\IMMIFIN-Recovery\prod-backup-20261222-*` and verify non-zero size + baseline row counts (`profiles`, `subscriptions`, `calculator_saved_scenarios`, `finance_tax_rulesets`, `finance_salt_dataset_versions`).
2. **Apply Atomic Production Migrations (`042` & `043`):**
   - Apply `supabase/migrations/20261218120000_042_finance_col_datasets.sql` and `supabase/migrations/20261221120000_043_calculator_saved_scenarios_salary_location.sql` to Supabase PROD (`pmkxbxrejvybagqcysdv`) in order.
   - Verify both versions are recorded in `supabase_migrations.schema_migrations`, RLS is enabled on all 6 COL tables, all mutating RPCs are `SECURITY DEFINER` with `SET search_path = ''` and `service_role`-only grants, and existing PROD baseline tables are unchanged.
3. **Promote & Verify PROD COL Datasets (`4/4`):**
   - Ingest and publish the 4 normalized federal COL payloads (`bea_rpp`, `bls_ce`, `dol_ndcp`, `hud_fmr`) into PROD via governed RPCs (`import_finance_col_dataset` → `import_finance_col_batch` → `publish_finance_col_dataset`).
   - Verify `100%` row-count and `canonical_sha256` parity against §2 above (`4` published, `0` imported/archived), then clear shell credentials.
4. **Commit, Merge & Push (`origin/main`):**
   - Stage only authorized `FIN-CALC-03` application, migration, test, and documentation files on `feature/finance-calculator-03-salary-location` (excluding untracked local diagnostic files).
   - Commit cleanly, merge into `main`, and push to `origin/main` (which triggers the canonical GitHub → Cloudflare Workers Git Build).
5. **Cloudflare Worker Deployment Verification:**
   - Confirm Cloudflare Git Build succeeds, Worker version advances from `#216` (`6871dda2-1b7d-40eb-977e-81617233f6ee`, preserved as rollback checkpoint), `100%` traffic routes to the new version, all bindings remain intact, and `NEXT_PUBLIC_DEV_SUBSCRIPTION_MODE = "false"`.
6. **Production Smoke & Acceptance Tests:**
   - Unauthenticated public smoke: `/calculators/salary-location-comparison` HTTP `200`, `POST /api/finance/salary-location-comparison/calculate` public COL comparison HTTP `200`, `/finance/salary-location-comparison` & `/api/finance/salary-location-comparison/scenarios` fail-closed.
   - Calculator #1 & #2 PROD regression check (`/calculators/take-home-pay-savings`, `/calculators/state-local-tax`, ruleset `2026.6` intact).
   - Authenticated Founder PROD smoke (Public/Free/Pro/Power via sanctioned Subscription Testing if needed, followed by full test-account restoration and cleanup of any temporary saved scenarios).
   - Record final PROD Worker version, commit SHA, and Founder Production acceptance in `docs/CURRENT_PROJECT_STATE.md`.
