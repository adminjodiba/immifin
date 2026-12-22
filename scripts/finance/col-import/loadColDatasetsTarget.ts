#!/usr/bin/env npx tsx
/**
 * FIN-CALC-03 — Founder-Executable Target Backup, Migrations 042/043,
 * Governed COL Dataset Ingestion & Parity Verification CLI
 * (PostgreSQL / psql + pg_dump Transport — Zero service_role Key Required).
 *
 * Mirrors Calculator #2's proven `loadSaltDatasetsTarget.ts` governance pattern:
 * - `--dry-run` (default): Reads normalized JSON payloads from `--data-dir`
 *   (default `C:\Temp\immifin-col-cache-2026\normalized`), verifies 100%
 *   SHA-256 and row-count parity against the verified DEV manifest with ZERO
 *   database network calls.
 * - `--execute --confirm-project-ref=<20-char-ref> --backup-dir <dir>`:
 *     1. Captures & verifies a pre-migration PostgreSQL backup via `pg_dump`.
 *     2. Records pre-migration baseline counts (profiles, subscriptions,
 *        saved scenarios, SALT versions, active published tax ruleset).
 *     3. Applies migrations `042_finance_col_datasets` and
 *        `043_calculator_saved_scenarios_salary_location` atomically if not
 *        already registered in `supabase_migrations.schema_migrations`.
 *     4. Ingests & publishes all 4 federal COL datasets (`bea_rpp`, `bls_ce`,
 *        `dol_ndcp`, `hud_fmr`) via governed `SECURITY DEFINER` RPCs
 *        (`import_finance_col_dataset` -> `import_finance_col_batch` ->
 *        `publish_finance_col_dataset`), skipping already-published matching
 *        versions and failing closed on any hash/count mismatch.
 *     5. Verifies 100% DEV/target row-count & canonical SHA-256 parity, RLS and
 *        SECURITY DEFINER security controls, and unchanged baseline integrity.
 * - `--verify-only --confirm-project-ref=<20-char-ref>`: Read-only verification
 *   of migrations, security controls, COL parity, and baseline integrity.
 *
 * Security & Governance:
 * - Never reads `.env.local` (which points to DEV).
 * - Requires dedicated shell-scoped `TARGET_DATABASE_URL` (`postgresql://...`).
 * - Passes libpq credentials strictly via child-process environment (`PGHOST`,
 *   `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`, `PGSSLMODE=require`).
 * - Refuses DEV project ref (`vnhnagsuhisymougtoxs`) unconditionally.
 * - Never prints passwords, connection strings, or secrets.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { ColNormalizedPayload } from "@/lib/finance/colImport/normalizers";
import {
  parsePostgresConnectionUri,
  type PgConnectionConfig,
} from "../salt-import/loadSaltDatasetsTarget";

const DEV_PROJECT_REF = "vnhnagsuhisymougtoxs";
const IMPORT_ACTOR = "founder:fin-calc-03-target-promotion";
const DEFAULT_DATA_DIR = "C:\\Temp\\immifin-col-cache-2026\\normalized";
const BATCH_SIZE = 2_000;
const MAX_BATCH_RETRIES = 3;
const PSQL_MAX_BUFFER_BYTES = 32 * 1024 * 1024;

type ColDomain = "bea_rpp" | "bls_ce" | "dol_ndcp" | "hud_fmr";

type ExpectedColDataset = Readonly<{
  domain: ColDomain;
  fileName: string;
  versionLabel: string;
  vintageYear: number;
  primaryTable: "rpp_indices" | "bls_ce_baselines" | "childcare_rates" | "hud_fmr_rates";
  expectedPrimaryRows: number;
  secondaryTable?: "county_cbsa_map";
  expectedSecondaryRows?: number;
  expectedCanonicalSha256: string;
}>;

/** Exact verified DEV (`vnhnagsuhisymougtoxs`) parity manifest (2026-12-22). */
const EXPECTED_COL_DATASETS: readonly ExpectedColDataset[] = [
  {
    domain: "bea_rpp",
    fileName: "bea_rpp.json",
    versionLabel: "bea-rpp-2025-omb2023",
    vintageYear: 2025,
    primaryTable: "rpp_indices",
    expectedPrimaryRows: 485,
    secondaryTable: "county_cbsa_map",
    expectedSecondaryRows: 1844,
    expectedCanonicalSha256:
      "b8b5076af61f41815eeeec509b372863dd5193948037ce19d64dac787959b029",
  },
  {
    domain: "bls_ce",
    fileName: "bls_ce.json",
    versionLabel: "bls-ce-2024",
    vintageYear: 2024,
    primaryTable: "bls_ce_baselines",
    expectedPrimaryRows: 5,
    expectedCanonicalSha256:
      "028794d312a7cd069d63e37d1d5d140ec5d275648458efce85c75f1c67dff5e1",
  },
  {
    domain: "dol_ndcp",
    fileName: "dol_ndcp.json",
    versionLabel: "dol-ndcp-2018",
    vintageYear: 2018,
    primaryTable: "childcare_rates",
    expectedPrimaryRows: 3193,
    expectedCanonicalSha256:
      "14ada66937e6dfc0cc3531b7af6f7a84c306cbd344ccfc486e5518e38d9384a8",
  },
  {
    domain: "hud_fmr",
    fileName: "hud_fmr.json",
    versionLabel: "hud-fmr-fy2026",
    vintageYear: 2026,
    primaryTable: "hud_fmr_rates",
    expectedPrimaryRows: 41609,
    expectedCanonicalSha256:
      "93877137d5fcf8c725fd87bd43dc30278a9ce5db68b94fb275f5d0dfbf6706f5",
  },
];

const MIGRATIONS_TO_APPLY = [
  {
    version: "20261218120000",
    name: "042_finance_col_datasets",
    filePath: "supabase/migrations/20261218120000_042_finance_col_datasets.sql",
  },
  {
    version: "20261221120000",
    name: "043_calculator_saved_scenarios_salary_location",
    filePath: "supabase/migrations/20261221120000_043_calculator_saved_scenarios_salary_location.sql",
  },
] as const;

type CliOptions = Readonly<{
  mode: "dry-run" | "execute" | "verify-only";
  confirmProjectRef: string | null;
  dataDir: string;
  backupDir: string | null;
  psqlPath: string | null;
  skipBackup: boolean;
}>;

function parseCliArgs(argv: readonly string[]): CliOptions {
  let mode: CliOptions["mode"] = "dry-run";
  let confirmProjectRef: string | null = null;
  let dataDir = DEFAULT_DATA_DIR;
  let backupDir: string | null = null;
  let psqlPath: string | null = null;
  let skipBackup = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      mode = "dry-run";
    } else if (arg === "--execute") {
      mode = "execute";
    } else if (arg === "--verify-only") {
      mode = "verify-only";
    } else if (arg === "--skip-backup") {
      skipBackup = true;
    } else if (arg.startsWith("--confirm-project-ref=")) {
      confirmProjectRef = arg.slice("--confirm-project-ref=".length).trim();
    } else if (arg === "--data-dir") {
      dataDir = argv[i + 1]?.trim() ?? DEFAULT_DATA_DIR;
      i += 1;
    } else if (arg.startsWith("--data-dir=")) {
      dataDir = arg.slice("--data-dir=".length).trim();
    } else if (arg === "--backup-dir") {
      backupDir = argv[i + 1]?.trim() ?? null;
      i += 1;
    } else if (arg.startsWith("--backup-dir=")) {
      backupDir = arg.slice("--backup-dir=".length).trim();
    } else if (arg === "--psql-path") {
      psqlPath = argv[i + 1]?.trim() ?? null;
      i += 1;
    } else if (arg.startsWith("--psql-path=")) {
      psqlPath = arg.slice("--psql-path=".length).trim();
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { mode, confirmProjectRef, dataDir, backupDir, psqlPath, skipBackup };
}

function resolvePgBinary(explicitPsqlPath: string | null, binName: "psql" | "pg_dump"): string {
  if (explicitPsqlPath) {
    if (binName === "psql" && existsSync(explicitPsqlPath)) return explicitPsqlPath;
    const sibling = join(dirname(explicitPsqlPath), `${binName}.exe`);
    if (existsSync(sibling)) return sibling;
  }
  const envPsql = process.env.PSQL_PATH?.trim();
  if (envPsql) {
    if (binName === "psql" && existsSync(envPsql)) return envPsql;
    const sibling = join(dirname(envPsql), `${binName}.exe`);
    if (existsSync(sibling)) return sibling;
  }
  for (const ver of ["19", "18", "17", "16", "15"]) {
    const candidate = `C:\\Program Files\\PostgreSQL\\${ver}\\bin\\${binName}.exe`;
    if (existsSync(candidate)) return candidate;
  }
  return binName;
}

function resolveTargetConfig(options: CliOptions): PgConnectionConfig {
  const projectRef = options.confirmProjectRef?.trim() ?? "";
  if (!/^[a-z0-9]{20}$/.test(projectRef)) {
    throw new Error(
      `Safety abort: --confirm-project-ref=<20-char-supabase-ref> is required for --${options.mode}.`,
    );
  }
  if (projectRef === DEV_PROJECT_REF) {
    throw new Error(
      `Safety abort: --confirm-project-ref cannot be DEV (${DEV_PROJECT_REF}).`,
    );
  }

  const rawUrl = process.env.TARGET_DATABASE_URL?.trim() ?? "";
  if (!rawUrl) {
    throw new Error(
      "Safety abort: shell-scoped TARGET_DATABASE_URL is required (never reads .env.local).",
    );
  }
  if (rawUrl.includes(DEV_PROJECT_REF)) {
    throw new Error(
      `Safety abort: TARGET_DATABASE_URL references DEV project (${DEV_PROJECT_REF}).`,
    );
  }

  const parsed = parsePostgresConnectionUri(rawUrl);
  const matchesHost = parsed.host.includes(projectRef);
  const matchesUser = parsed.user.includes(projectRef);
  if (!matchesHost && !matchesUser) {
    throw new Error(
      `Safety abort: TARGET_DATABASE_URL host/user does not match confirmed project ref '${projectRef}'.`,
    );
  }

  return { ...parsed, projectRef };
}

function pgEnv(cfg: PgConnectionConfig): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PGHOST: cfg.host,
    PGPORT: cfg.port,
    PGDATABASE: cfg.database,
    PGUSER: cfg.user,
    PGPASSWORD: cfg.password,
    PGSSLMODE: cfg.sslMode,
    PGCONNECT_TIMEOUT: "20",
  };
}

function runPsqlJson<T>(psqlBin: string, cfg: PgConnectionConfig, sql: string): T {
  const out = execFileSync(
    psqlBin,
    ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"],
    {
      input: sql,
      env: pgEnv(cfg),
      encoding: "utf8",
      maxBuffer: PSQL_MAX_BUFFER_BYTES,
    },
  );
  const trimmed = out.trim();
  if (!trimmed) {
    throw new Error("Expected JSON output from psql, received empty result.");
  }
  return JSON.parse(trimmed) as T;
}

function runPsqlExec(psqlBin: string, cfg: PgConnectionConfig, sql: string): void {
  execFileSync(psqlBin, ["-X", "-q", "-v", "ON_ERROR_STOP=1"], {
    input: sql,
    env: pgEnv(cfg),
    encoding: "utf8",
    maxBuffer: PSQL_MAX_BUFFER_BYTES,
  });
}

function sqlLiteral(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

function loadAndVerifyLocalPayloads(dataDir: string): Array<{
  spec: ExpectedColDataset;
  payload: ColNormalizedPayload<Record<string, unknown>>;
}> {
  const loaded: Array<{
    spec: ExpectedColDataset;
    payload: ColNormalizedPayload<Record<string, unknown>>;
  }> = [];

  for (const spec of EXPECTED_COL_DATASETS) {
    const filePath = join(dataDir, spec.fileName);
    if (!existsSync(filePath)) {
      throw new Error(`Missing normalized COL payload: ${filePath}`);
    }
    const payload = JSON.parse(
      readFileSync(filePath, "utf8"),
    ) as ColNormalizedPayload<Record<string, unknown>>;

    if (payload.datasetDomain !== spec.domain) {
      throw new Error(
        `Domain mismatch in ${spec.fileName}: expected ${spec.domain}, got ${payload.datasetDomain}`,
      );
    }
    if (payload.versionLabel !== spec.versionLabel) {
      throw new Error(
        `Version mismatch in ${spec.fileName}: expected ${spec.versionLabel}, got ${payload.versionLabel}`,
      );
    }
    if (payload.vintageYear !== spec.vintageYear) {
      throw new Error(
        `Vintage mismatch in ${spec.fileName}: expected ${spec.vintageYear}, got ${payload.vintageYear}`,
      );
    }
    if (payload.canonicalSha256 !== spec.expectedCanonicalSha256) {
      throw new Error(
        `Canonical SHA-256 mismatch in ${spec.fileName}: expected ${spec.expectedCanonicalSha256}, got ${payload.canonicalSha256}`,
      );
    }
    if (payload.rows.length !== spec.expectedPrimaryRows) {
      throw new Error(
        `Primary row count mismatch in ${spec.fileName}: expected ${spec.expectedPrimaryRows}, got ${payload.rows.length}`,
      );
    }
    const secondaryCount = payload.secondaryRows?.length ?? 0;
    const expectedSecondary = spec.expectedSecondaryRows ?? 0;
    if (secondaryCount !== expectedSecondary) {
      throw new Error(
        `Secondary row count mismatch in ${spec.fileName}: expected ${expectedSecondary}, got ${secondaryCount}`,
      );
    }
    loaded.push({ spec, payload });
  }

  return loaded;
}

type BaselineSnapshot = Readonly<{
  profiles: number;
  subscriptions: number;
  calc1Scenarios: number;
  calc2Scenarios: number;
  calc3Scenarios: number;
  saltPublishedVersions: number;
  activeTaxRulesetVersion: string | null;
  activeTaxRulesetSha256: string | null;
}>;

function readBaselineSnapshot(psqlBin: string, cfg: PgConnectionConfig): BaselineSnapshot {
  return runPsqlJson<BaselineSnapshot>(
    psqlBin,
    cfg,
    `
    SELECT json_build_object(
      'profiles', (SELECT count(*) FROM public.profiles),
      'subscriptions', (SELECT count(*) FROM public.subscriptions),
      'calc1Scenarios', (SELECT count(*) FROM public.calculator_saved_scenarios WHERE calculator_key = 'take-home-pay-savings'),
      'calc2Scenarios', (SELECT count(*) FROM public.calculator_saved_scenarios WHERE calculator_key = 'state-local-tax'),
      'calc3Scenarios', (SELECT count(*) FROM public.calculator_saved_scenarios WHERE calculator_key = 'salary-location-comparison'),
      'saltPublishedVersions', (SELECT count(*) FROM public.finance_salt_dataset_versions WHERE status = 'published'),
      'activeTaxRulesetVersion', (SELECT version FROM public.finance_tax_rulesets WHERE status = 'published' ORDER BY published_at DESC NULLS LAST LIMIT 1),
      'activeTaxRulesetSha256', (SELECT canonical_sha256 FROM public.finance_tax_rulesets WHERE status = 'published' ORDER BY published_at DESC NULLS LAST LIMIT 1)
    )::text;
    `,
  );
}

function captureTargetBackup(
  pgDumpBin: string,
  cfg: PgConnectionConfig,
  backupDir: string,
): { backupPath: string; bytes: number } {
  mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const backupPath = join(backupDir, `target-backup-${stamp}-fin-calc-03.sql`);

  execFileSync(
    pgDumpBin,
    [
      "--format=plain",
      "--no-owner",
      "--no-privileges",
      "--schema=public",
      "--schema=supabase_migrations",
      "--file",
      backupPath,
    ],
    {
      env: pgEnv(cfg),
      encoding: "utf8",
      maxBuffer: PSQL_MAX_BUFFER_BYTES,
    },
  );

  const bytes = statSync(backupPath).size;
  if (bytes < 10_000) {
    throw new Error(`Backup verification failed: ${backupPath} is unexpectedly small (${bytes} bytes).`);
  }
  return { backupPath, bytes };
}

function applyMigrations(psqlBin: string, cfg: PgConnectionConfig): Array<{
  version: string;
  name: string;
  action: "applied" | "already_applied";
}> {
  const existing = runPsqlJson<Array<{ version: string; name: string }>>(
    psqlBin,
    cfg,
    `SELECT COALESCE(json_agg(json_build_object('version', version, 'name', name)), '[]'::json)::text FROM supabase_migrations.schema_migrations;`,
  );
  const appliedByName = new Set(existing.map((r) => r.name));
  const appliedByVersion = new Set(existing.map((r) => r.version));

  const results: Array<{ version: string; name: string; action: "applied" | "already_applied" }> = [];
  for (const mig of MIGRATIONS_TO_APPLY) {
    if (appliedByName.has(mig.name) || appliedByVersion.has(mig.version)) {
      results.push({ version: mig.version, name: mig.name, action: "already_applied" });
      continue;
    }
    const fullPath = resolve(process.cwd(), mig.filePath);
    if (!existsSync(fullPath)) {
      throw new Error(`Migration file not found: ${fullPath}`);
    }
    const migrationSql = readFileSync(fullPath, "utf8");
    const wrappedSql = [
      "BEGIN;",
      migrationSql,
      `INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES (${sqlLiteral(mig.version)}, ${sqlLiteral(mig.name)}) ON CONFLICT (version) DO NOTHING;`,
      "COMMIT;",
    ].join("\n");

    runPsqlExec(psqlBin, cfg, wrappedSql);
    results.push({ version: mig.version, name: mig.name, action: "applied" });
  }
  return results;
}

function uploadBatchWithRetry(
  psqlBin: string,
  cfg: PgConnectionConfig,
  versionId: string,
  targetTable: string,
  rows: readonly Record<string, unknown>[],
): number {
  let total = 0;
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const chunk = rows.slice(i, i + BATCH_SIZE);
    const jsonChunk = JSON.stringify(chunk);
    const tag = `$colbatch_${i}$`;
    const sql = `SELECT public.import_finance_col_batch(${sqlLiteral(versionId)}::uuid, ${sqlLiteral(targetTable)}, ${tag}${jsonChunk}${tag}::jsonb)::text;`;

    let lastErr: unknown;
    for (let attempt = 1; attempt <= MAX_BATCH_RETRIES; attempt += 1) {
      try {
        const inserted = runPsqlJson<number>(psqlBin, cfg, sql);
        total += Number(inserted);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (attempt === MAX_BATCH_RETRIES) throw err;
      }
    }
    if (lastErr) throw lastErr;
  }
  return total;
}

function ingestColDatasets(
  psqlBin: string,
  cfg: PgConnectionConfig,
  payloads: ReturnType<typeof loadAndVerifyLocalPayloads>,
): Array<{ domain: string; versionLabel: string; action: string; primaryInserted: number; secondaryInserted: number }> {
  const outcomes: Array<{
    domain: string;
    versionLabel: string;
    action: string;
    primaryInserted: number;
    secondaryInserted: number;
  }> = [];

  for (const { spec, payload } of payloads) {
    const existing = runPsqlJson<
      Array<{ id: string; status: string; canonical_sha256: string }>
    >(
      psqlBin,
      cfg,
      `SELECT COALESCE(json_agg(json_build_object('id', id, 'status', status, 'canonical_sha256', canonical_sha256)), '[]'::json)::text
       FROM public.finance_col_dataset_versions
       WHERE dataset_domain = ${sqlLiteral(spec.domain)}
         AND version_label = ${sqlLiteral(spec.versionLabel)};`,
    );

    const publishedMatch = existing.find((r) => r.status === "published");
    if (publishedMatch) {
      if (publishedMatch.canonical_sha256 !== spec.expectedCanonicalSha256) {
        throw new Error(
          `Safety abort: published ${spec.domain}/${spec.versionLabel} has mismatched canonical_sha256 (${publishedMatch.canonical_sha256}).`,
        );
      }
      outcomes.push({
        domain: spec.domain,
        versionLabel: spec.versionLabel,
        action: "skipped_existing_published",
        primaryInserted: 0,
        secondaryInserted: 0,
      });
      continue;
    }

    const reportJson = JSON.stringify(payload.validationReport ?? {});
    const reportTag = "$colreport$";
    const versionId = runPsqlJson<string>(
      psqlBin,
      cfg,
      `SELECT to_json(public.import_finance_col_dataset(
        ${sqlLiteral(payload.datasetDomain)},
        ${sqlLiteral(payload.versionLabel)},
        ${payload.vintageYear},
        ${sqlLiteral(payload.effectiveStart)}::date,
        ${sqlLiteral(payload.sourceSummary)},
        ${sqlLiteral(payload.sourceSha256)},
        ${sqlLiteral(payload.canonicalSha256)},
        ${reportTag}${reportJson}${reportTag}::jsonb
      )::text)::text;`,
    );

    const primaryInserted = uploadBatchWithRetry(
      psqlBin,
      cfg,
      versionId,
      spec.primaryTable,
      payload.rows,
    );

    let secondaryInserted = 0;
    if (spec.secondaryTable && payload.secondaryRows?.length) {
      secondaryInserted = uploadBatchWithRetry(
        psqlBin,
        cfg,
        versionId,
        spec.secondaryTable,
        payload.secondaryRows,
      );
    }

    runPsqlExec(
      psqlBin,
      cfg,
      `SELECT public.publish_finance_col_dataset(${sqlLiteral(versionId)}::uuid, ${sqlLiteral(IMPORT_ACTOR)});`,
    );

    outcomes.push({
      domain: spec.domain,
      versionLabel: spec.versionLabel,
      action: "imported_and_published",
      primaryInserted,
      secondaryInserted,
    });
  }

  return outcomes;
}

function verifyTargetParityAndSecurity(psqlBin: string, cfg: PgConnectionConfig) {
  const colVersions = runPsqlJson<
    Array<{
      dataset_domain: string;
      version_label: string;
      vintage_year: number;
      status: string;
      canonical_sha256: string;
    }>
  >(
    psqlBin,
    cfg,
    `SELECT COALESCE(json_agg(json_build_object(
      'dataset_domain', dataset_domain,
      'version_label', version_label,
      'vintage_year', vintage_year,
      'status', status,
      'canonical_sha256', canonical_sha256
    ) ORDER BY dataset_domain), '[]'::json)::text
    FROM public.finance_col_dataset_versions;`,
  );

  const rowCounts = runPsqlJson<{
    rpp_rows: number;
    cbsa_map_rows: number;
    hud_fmr_rows: number;
    bls_ce_rows: number;
    childcare_rows: number;
  }>(
    psqlBin,
    cfg,
    `SELECT json_build_object(
      'rpp_rows', (SELECT count(*) FROM public.finance_col_rpp_indices),
      'cbsa_map_rows', (SELECT count(*) FROM public.finance_col_county_cbsa_map),
      'hud_fmr_rows', (SELECT count(*) FROM public.finance_col_hud_fmr_rates),
      'bls_ce_rows', (SELECT count(*) FROM public.finance_col_bls_ce_baselines),
      'childcare_rows', (SELECT count(*) FROM public.finance_col_childcare_rates)
    )::text;`,
  );

  const EXPECTED_RPC_SIGNATURES = [
    {
      proname: "create_calculator_saved_scenario",
      identityArgs:
        "p_profile_id uuid, p_calculator_key text, p_name text, p_input jsonb, p_calculation jsonb, p_allowed_limit integer",
      expectedSearchPath: "search_path=public, pg_temp",
    },
    {
      proname: "create_calculator_saved_scenario",
      identityArgs:
        "p_profile_id uuid, p_calculator_key text, p_name text, p_input jsonb, p_calculation jsonb, p_allowed_limit integer, p_tax_ruleset_id uuid",
      expectedSearchPath: "search_path=public, pg_temp",
    },
    {
      proname: "import_finance_col_dataset",
      identityArgs:
        "p_dataset_domain text, p_version_label text, p_vintage_year integer, p_effective_start date, p_source_summary text, p_source_sha256 text, p_canonical_sha256 text, p_validation_report jsonb",
      expectedSearchPath: 'search_path=""',
    },
    {
      proname: "import_finance_col_batch",
      identityArgs: "p_dataset_version_id uuid, p_target_table text, p_rows jsonb",
      expectedSearchPath: 'search_path=""',
    },
    {
      proname: "publish_finance_col_dataset",
      identityArgs: "p_dataset_version_id uuid, p_published_by_clerk_user_id text",
      expectedSearchPath: 'search_path=""',
    },
  ] as const;

  const security = runPsqlJson<{
    rlsEnabledColTables: number;
    anonColGrants: number;
    authenticatedColGrants: number;
    rpcs: Array<{
      proname: string;
      identityArgs: string;
      isSecurityDefiner: boolean;
      configSettings: string[];
      publicOrClientExecuteGrants: number;
      serviceRoleExecuteGrant: boolean;
    }>;
  }>(
    psqlBin,
    cfg,
    `SELECT json_build_object(
      'rlsEnabledColTables', (
        SELECT count(*) FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname IN (
            'finance_col_dataset_versions',
            'finance_col_rpp_indices',
            'finance_col_county_cbsa_map',
            'finance_col_hud_fmr_rates',
            'finance_col_bls_ce_baselines',
            'finance_col_childcare_rates'
          )
          AND c.relrowsecurity = true
      ),
      'anonColGrants', (
        SELECT count(*) FROM information_schema.role_table_grants
        WHERE table_schema = 'public'
          AND table_name LIKE 'finance_col_%'
          AND grantee = 'anon'
      ),
      'authenticatedColGrants', (
        SELECT count(*) FROM information_schema.role_table_grants
        WHERE table_schema = 'public'
          AND table_name LIKE 'finance_col_%'
          AND grantee = 'authenticated'
      ),
      'rpcs', COALESCE((
        SELECT json_agg(json_build_object(
          'proname', p.proname,
          'identityArgs', pg_get_function_identity_arguments(p.oid),
          'isSecurityDefiner', p.prosecdef,
          'configSettings', COALESCE(p.proconfig, ARRAY[]::text[]),
          'publicOrClientExecuteGrants', (
            SELECT count(*) FROM information_schema.routine_privileges g
            WHERE g.routine_schema = n.nspname
              AND g.routine_name = p.proname
              AND g.specific_name = p.proname || '_' || p.oid::text
              AND g.privilege_type = 'EXECUTE'
              AND g.grantee IN ('PUBLIC', 'anon', 'authenticated')
          ),
          'serviceRoleExecuteGrant', EXISTS (
            SELECT 1 FROM information_schema.routine_privileges g
            WHERE g.routine_schema = n.nspname
              AND g.routine_name = p.proname
              AND g.specific_name = p.proname || '_' || p.oid::text
              AND g.privilege_type = 'EXECUTE'
              AND g.grantee = 'service_role'
          )
        ) ORDER BY p.proname, pg_get_function_identity_arguments(p.oid))
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN (
            'import_finance_col_dataset',
            'import_finance_col_batch',
            'publish_finance_col_dataset',
            'create_calculator_saved_scenario'
          )
      ), '[]'::json)
    )::text;`,
  );

  const rpcChecks = EXPECTED_RPC_SIGNATURES.map((expected) => {
    const found = security.rpcs.find(
      (r) => r.proname === expected.proname && r.identityArgs === expected.identityArgs,
    );
    const searchPathOk = Boolean(
      found && found.configSettings.includes(expected.expectedSearchPath),
    );
    const grantsOk = Boolean(
      found && found.serviceRoleExecuteGrant && found.publicOrClientExecuteGrants === 0,
    );
    return {
      proname: expected.proname,
      identityArgs: expected.identityArgs,
      found: Boolean(found),
      isSecurityDefiner: Boolean(found?.isSecurityDefiner),
      searchPathOk,
      grantsOk,
    };
  });

  const checks = EXPECTED_COL_DATASETS.map((spec) => {
    const found = colVersions.find(
      (v) => v.dataset_domain === spec.domain && v.status === "published",
    );
    const hashMatch = Boolean(found && found.canonical_sha256 === spec.expectedCanonicalSha256);
    const versionMatch = Boolean(found && found.version_label === spec.versionLabel);
    return {
      domain: spec.domain,
      versionLabel: spec.versionLabel,
      versionMatch,
      hashMatch,
    };
  });

  const rowCountsMatch =
    rowCounts.rpp_rows === 485 &&
    rowCounts.cbsa_map_rows === 1844 &&
    rowCounts.hud_fmr_rows === 41609 &&
    rowCounts.bls_ce_rows === 5 &&
    rowCounts.childcare_rows === 3193;

  const rpcsPassed =
    security.rpcs.length === EXPECTED_RPC_SIGNATURES.length &&
    rpcChecks.every((c) => c.found && c.isSecurityDefiner && c.searchPathOk && c.grantsOk);

  const securityPassed =
    security.rlsEnabledColTables === 6 &&
    rpcsPassed &&
    security.anonColGrants === 0 &&
    security.authenticatedColGrants === 0;

  const passed =
    checks.every((c) => c.versionMatch && c.hashMatch) &&
    colVersions.length === 4 &&
    rowCountsMatch &&
    securityPassed;

  return {
    passed,
    colVersionsCount: colVersions.length,
    checks,
    rowCounts,
    rowCountsMatch,
    security: {
      rlsEnabledColTables: security.rlsEnabledColTables,
      anonColGrants: security.anonColGrants,
      authenticatedColGrants: security.authenticatedColGrants,
      verifiedRpcCount: security.rpcs.length,
      rpcChecks,
    },
    securityPassed,
  };
}

function main() {
  const options = parseCliArgs(process.argv.slice(2));
  const payloads = loadAndVerifyLocalPayloads(options.dataDir);

  if (options.mode === "dry-run") {
    console.log(
      JSON.stringify(
        {
          mode: "dry-run",
          localParityVerified: true,
          targetDatabaseAccessed: false,
          dataDir: options.dataDir,
          psqlResolved: resolvePgBinary(options.psqlPath, "psql"),
          pgDumpResolved: resolvePgBinary(options.psqlPath, "pg_dump"),
          datasets: payloads.map(({ spec }) => ({
            domain: spec.domain,
            versionLabel: spec.versionLabel,
            primaryRows: spec.expectedPrimaryRows,
            secondaryRows: spec.expectedSecondaryRows ?? 0,
            canonicalSha256: spec.expectedCanonicalSha256,
          })),
        },
        null,
        2,
      ),
    );
    return;
  }

  const cfg = resolveTargetConfig(options);
  const psqlBin = resolvePgBinary(options.psqlPath, "psql");
  const pgDumpBin = resolvePgBinary(options.psqlPath, "pg_dump");

  if (options.mode === "verify-only") {
    const baseline = readBaselineSnapshot(psqlBin, cfg);
    const parity = verifyTargetParityAndSecurity(psqlBin, cfg);
    console.log(
      JSON.stringify(
        {
          mode: "verify-only",
          transport: "postgresql-psql",
          targetProjectRef: cfg.projectRef,
          baseline,
          parity,
        },
        null,
        2,
      ),
    );
    if (!parity.passed) process.exit(1);
    return;
  }

  if (!options.skipBackup && !options.backupDir) {
    throw new Error("Safety abort: --backup-dir <path> is required for --execute unless --skip-backup is set.");
  }

  // --execute: Steps 1 -> 2 -> 3
  const preBaseline = readBaselineSnapshot(psqlBin, cfg);
  const backup = options.skipBackup
    ? null
    : captureTargetBackup(pgDumpBin, cfg, options.backupDir!);
  const migrations = applyMigrations(psqlBin, cfg);
  const ingestion = ingestColDatasets(psqlBin, cfg, payloads);
  const postBaseline = readBaselineSnapshot(psqlBin, cfg);
  const parity = verifyTargetParityAndSecurity(psqlBin, cfg);

  const baselineUnchanged =
    preBaseline.profiles === postBaseline.profiles &&
    preBaseline.subscriptions === postBaseline.subscriptions &&
    preBaseline.calc1Scenarios === postBaseline.calc1Scenarios &&
    preBaseline.calc2Scenarios === postBaseline.calc2Scenarios &&
    preBaseline.saltPublishedVersions === postBaseline.saltPublishedVersions &&
    preBaseline.activeTaxRulesetVersion === postBaseline.activeTaxRulesetVersion &&
    preBaseline.activeTaxRulesetSha256 === postBaseline.activeTaxRulesetSha256;

  console.log(
    JSON.stringify(
      {
        mode: "execute",
        transport: "postgresql-psql",
        targetProjectRef: cfg.projectRef,
        backup,
        migrations,
        ingestion,
        preBaseline,
        postBaseline,
        baselineUnchanged,
        parity,
      },
      null,
      2,
    ),
  );

  if (!baselineUnchanged || !parity.passed) {
    process.exit(1);
  }
}

main();
