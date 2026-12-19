# FIN-CALC-02 — Production SALT Dataset Ingestion & Parity Verification Runbook

| Field | Value |
| --- | --- |
| **Document** | Founder-Executable Production SALT Dataset Ingestion Runbook |
| **Workstream** | Finance Calculator #2 — State & Local Tax (`FIN-CALC-02-001`..`008-A`) |
| **Date** | 2026-12-18 |
| **Branch** | `feature/finance-calculator-2-state-local-tax` |
| **Target Database** | Supabase Production (`pmkxbxrejvybagqcysdv`) via Founder-operated PostgreSQL / `psql` |
| **Prerequisites Completed** | Pre-migration backup verified (`8,768,155` bytes, `6/6` core tables); migrations `039–041` committed atomically (`20261217140000`, `3/3` registered, `6/6` RLS-enabled tables verified); baseline unchanged (`profiles=5`, `subscriptions=5`, Calc #1 scenarios=`0`, published rulesets=`1`); current SALT state `versions=0`, `counties=0`. |
| **Execution Status** | **EXECUTED & VERIFIED PASS (`2026-12-18`)** — Founder executed governed PROD SALT dataset ingestion and full parity verification via PostgreSQL/`psql` (`3,144` counties / `51` states; `8/8` SALT versions: `4` published, `4` archived, `0` imported; `100%` DEV SHA-256 parity; baseline unchanged; shell credentials cleared). |

---

## 1. Exact Verified DEV Parity Manifest

Every payload ingested into Production MUST match the exact verified DEV (`vnhnagsuhisymougtoxs`) counts and SHA-256 digests defined in [verifiedSaltParityManifest.ts](../../scripts/finance/salt-import/verifiedSaltParityManifest.ts). The ingestion CLI validates every local payload against this manifest **before writing a single row** (fail-closed on any mismatch).

### 1.1 Census Gazetteer (`public.county_fips_names`)

| Vintage | Expected Rows | Distinct States/DC | Governed SQL Function |
| --- | --- | --- | --- |
| `2025` | `3,144` | `51` | `public.import_census_gazetteer_counties` |

### 1.2 SALT Dataset Versions (`public.finance_salt_dataset_versions` — `8` Versions: `4` Published, `4` Archived)

| Order | Domain | Version Label | Period | Final Status | Row Count | `source_sha256` (prefix) | `canonical_sha256` (prefix) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `property_tax_acs` | `acs-5yr-2022` | `2018–2022 ACS 5-Year` | `archived` | `3,142` | `88abd114a789f124…` | `c00a944dc8c95d53…` |
| 2 | `property_tax_acs` | `acs-5yr-2023` | `2019–2023 ACS 5-Year` | `archived` | `3,142` | `95ab1a8e43f64b92…` | `b513c7efd7e125f6…` |
| 3 | `property_tax_acs` | `acs-5yr-2024` | `2020–2024 ACS 5-Year` | `published` | `3,142` | `2c8ff94bdad772e9…` | `d6faf952f6852b70…` |
| 4 | `property_tax_acs_zcta` | `acs-zcta-5yr-2022` | `2018–2022 ACS 5-Year` | `archived` | `31,134` | `88abd114a789f124…` | `8bf58e2adfe50911…` |
| 5 | `property_tax_acs_zcta` | `acs-zcta-5yr-2023` | `2019–2023 ACS 5-Year` | `archived` | `31,111` | `95ab1a8e43f64b92…` | `9b1512bb7ec6d903…` |
| 6 | `property_tax_acs_zcta` | `acs-zcta-5yr-2024` | `2020–2024 ACS 5-Year` | `published` | `31,118` | `2c8ff94bdad772e9…` | `3af6045c4cd0987a…` |
| 7 | `sales_tax` | `sales-2026-q4-expanded` | `2026 Q4` | `published` | `66` | `73b71a5d5a1759a7…` | `26536f739e3fd9b8…` |
| 8 | `local_income_tax` | `local-income-2026.2` | `Tax Year 2026` | `published` | `72` | `7caa05f48ed320a3…` | `a92dbae3d3a621d0…` |

*(Superseded DEV-only drafts `sales-2026-q4-state-baseline` and `local-income-2026.1` are intentionally excluded from PROD; runtime queries read only the active published `sales_tax` and `local_income_tax` snapshots while using all three chronological ACS vintages for Pro/Power 3-year property-tax trends.)*

---

## 2. Governed Import Mechanisms & Safety Controls

Tool: [loadSaltDatasetsTarget.ts](../../scripts/finance/salt-import/loadSaltDatasetsTarget.ts)

- **PostgreSQL / `psql` transport (zero `service_role` key, zero new dependencies):** Invokes the exact governed PostgreSQL `SECURITY DEFINER` functions via `psql -X -v ON_ERROR_STOP=1` with SQL streamed over stdin (no Windows command-line length limit; credentials passed strictly via libpq child-process environment `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`, `PGSSLMODE=require`, never as CLI arguments).
- **Auto-discovers local `psql.exe`:** Checks `--psql-path`, `PSQL_PATH`, `C:\Program Files\PostgreSQL\{19,18,17,16}\bin\psql.exe`, and `PATH`.
- **Zero `.env.local` reads:** Reads connection details exclusively from shell-scoped `TARGET_DATABASE_URL` (`postgresql://...` direct or Session Pooler — including passwords containing unencoded `#`, `?`, `@`, `%`, `/`, `:` or pasted with quotes/`psql` prefix — or libpq `key=value` / discrete `TARGET_PG*` variables).
- **Fail-closed target guards:** Requires `--confirm-project-ref=<20-char-ref>` matching `TARGET_DATABASE_URL` host or username, and unconditionally aborts if the ref or URL matches DEV (`vnhnagsuhisymougtoxs`).
- **Existing governed SQL functions invoked:**
  - `public.import_census_gazetteer_counties` (`ON CONFLICT DO UPDATE`, idempotent)
  - `public.import_finance_salt_dataset` (atomic version + child rows insert)
  - `public.import_finance_salt_zcta_batch` (4,000-row idempotent `ON CONFLICT DO UPDATE` batches with 3× retry backoff)
  - `public.publish_finance_salt_dataset` (atomic publish + archive of prior vintage)
- **Retry safety & idempotency:**
  - Already `published`/`archived` versions with matching `source_sha256`, `canonical_sha256`, and `row_count` are cleanly skipped (`skipped_existing`).
  - Any `published`/`archived` version with a hash/count mismatch triggers an immediate fail-closed abort.
  - Interrupted `imported` staging rows with matching hashes are resumed and published (`published_from_staging` / `resumed_and_published`); mismatched staging rows are cleaned and re-imported.
  - Chronological ordering guard refuses to publish an older ACS vintage over a newer already-published vintage.
- **No secrets logged:** Passwords and connection URLs are never printed to stdout/stderr.

---

## 3. Founder Execution Procedure (Windows PowerShell)

Run from `C:\Projects\immifin` on branch `feature/finance-calculator-2-state-local-tax`.

### Step 1 — Local Dry-Run Parity Check (Zero PROD Access)
```powershell
npx tsx scripts/finance/salt-import/loadSaltDatasetsTarget.ts --dry-run --data-dir C:\Temp\immifin-salt-cache-2026
```
Confirm output shows `"localParityVerified": true` and `"targetDatabaseAccessed": false`.

### Step 2 — Set Shell-Only PROD PostgreSQL Connection URL (Never Write to `.env.local` or Git)
Provide your established Supabase PROD (`pmkxbxrejvybagqcysdv`) PostgreSQL connection string (direct or Session Pooler) via masked input into `$env:TARGET_DATABASE_URL`.

### Step 3 — Execute Governed PROD Ingestion & Automatic Parity Check
```powershell
npx tsx scripts/finance/salt-import/loadSaltDatasetsTarget.ts --execute --confirm-project-ref=pmkxbxrejvybagqcysdv --data-dir C:\Temp\immifin-salt-cache-2026
```
**Expected result (exit code `0`):**
- `"transport": "postgresql-psql"`
- `"baselineUnchanged": true` (`profiles: 5`, `subscriptions: 5`, `calc1Scenarios: 0`, `publishedRulesets: 1`)
- `"parity.passed": true`
- `"parity.countyCount": 3144`, `"parity.stateCount": 51`
- `"parity.totalDatasetVersions": 8` (`4` `published`, `4` `archived`, `0` `imported`)
- Every checked version has `"hashMatch": true` and `childCount === rowCount`.

**If interrupted by a transient network error:** Simply re-run Step 3. Completed datasets are skipped after hash verification; any partial ZCTA staging version resumes cleanly via idempotent `import_finance_salt_zcta_batch` upserts.

### Step 4 — Standalone Read-Only Parity Verification
```powershell
npx tsx scripts/finance/salt-import/loadSaltDatasetsTarget.ts --verify-only --confirm-project-ref=pmkxbxrejvybagqcysdv
```

### Step 5 — Clear Shell Credential Immediately
```powershell
Remove-Item Env:TARGET_DATABASE_URL -ErrorAction SilentlyContinue
```

---

## 4. Independent SQL Verification Queries (Optional, Read-Only in `psql` or Supabase PROD SQL Editor)

```sql
-- 1. Gazetteer count & state coverage (expect 3144 counties, 51 states)
SELECT gazetteer_vintage, count(*) AS county_count, count(DISTINCT state_ab) AS state_count
FROM public.county_fips_names
GROUP BY gazetteer_vintage;

-- 2. SALT dataset versions & statuses (expect 8 rows: 4 published, 4 archived, 0 imported)
SELECT dataset_domain, version_label, status, row_count,
       left(source_sha256, 16) AS src_sha, left(canonical_sha256, 16) AS canon_sha
FROM public.finance_salt_dataset_versions
ORDER BY dataset_domain, period_end_year ASC;

-- 3. Core baseline tables untouched (expect profiles=5, subscriptions=5, calc1=0, published_rulesets=1)
SELECT
  (SELECT count(*) FROM public.profiles) AS profiles,
  (SELECT count(*) FROM public.subscriptions) AS subscriptions,
  (SELECT count(*) FROM public.calculator_saved_scenarios WHERE calculator_key = 'take-home-pay-savings') AS calc1_scenarios,
  (SELECT count(*) FROM public.finance_tax_rulesets WHERE status = 'published') AS published_rulesets;
```

---

## 5. Production Release Closure (`2026-12-18`)

- **Status:** **FORMALLY CLOSED — PRODUCTION DEPLOYED & FOUNDER ACCEPTED (`2026-12-18`)** on `origin/main` `f3cf13b`, Cloudflare Git Build `fa7fe5de-a618-47f5-b354-c92a57ba1089` (`success`), Worker Version **`#214`** (`1138b75a-5f16-43ab-b4ae-6858f649dd36`, deployment `61aae080-30b8-4b39-8963-13b76b321378` at `100%`), automated unauthenticated PROD smoke `15/15 PASS`, and Founder Production UAT & Calculator #1 regression acceptance.
- **Pending Separate Enhancement (Requires Founder Approval):** Interactive Admin Data Refresh Center SALT upload/import/publish API routes (`app/api/admin/salt-datasets/**`) and UI refresh workflows for future periodic refreshes without CLI execution remain a separate pending enhancement.
