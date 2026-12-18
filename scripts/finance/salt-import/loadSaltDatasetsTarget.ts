/**
 * FIN-CALC-02-RELEASE — Founder-Executable SALT Dataset Ingestion & Parity Verification CLI
 * (PostgreSQL / psql Transport — Zero service_role Key Required).
 *
 * Modes:
 * - `--dry-run` (default): Downloads/loads Census files locally, builds all
 *   payloads, and verifies 100% SHA-256 & row-count parity against the verified
 *   DEV manifest with ZERO database network calls.
 * - `--execute --confirm-project-ref=<ref>`: Executes governed PostgreSQL
 *   SECURITY DEFINER functions (`import_census_gazetteer_counties`,
 *   `import_finance_salt_dataset`, `import_finance_salt_zcta_batch`,
 *   `publish_finance_salt_dataset`) via `psql` using shell-scoped
 *   `TARGET_DATABASE_URL`, verifies pre/post baseline integrity, and runs full
 *   parity verification.
 * - `--verify-only --confirm-project-ref=<ref>`: Read-only parity & baseline
 *   verification via `psql` against the explicitly confirmed target project.
 *
 * Security & Governance:
 * - Never reads `.env.local` (which points to DEV).
 * - Requires dedicated shell-scoped `TARGET_DATABASE_URL` (`postgresql://...`).
 * - Passes libpq credentials via child-process environment (`PGHOST`, `PGPORT`,
 *   `PGDATABASE`, `PGUSER`, `PGPASSWORD`, `PGSSLMODE=require`), never CLI args.
 * - Refuses DEV project ref (`vnhnagsuhisymougtoxs`) unconditionally.
 * - Never prints passwords, connection strings, or secrets.
 * - Idempotent and retry-safe across all 5 datasets (Gazetteer 2025 + 8 SALT versions).
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCensusGazetteerCounties } from "@/lib/finance/saltImport/censusGazetteer";
import {
  buildAcsPropertyTaxPayload,
  buildAcsZctaPropertyTaxPayload,
} from "@/lib/finance/saltImport/censusAcsPropertyTax";
import {
  buildSalesTaxDatasetPayload,
  buildStateBaseSalesTaxRows,
} from "@/lib/finance/saltImport/salesTaxNormalizer";
import { buildLocalIncomeTaxDatasetPayload } from "@/lib/finance/saltImport/localIncomeTaxNormalizer";
import {
  DEV_PROJECT_REF,
  EXPANDED_COUNTY_SALES_TAX_2026,
  EXPANDED_LOCAL_INCOME_2026_ROWS,
  EXPECTED_GAZETTEER_PARITY,
  EXPECTED_SALT_VERSIONS,
  getExpectedVersion,
  STATE_BASE_SALES_TAX_2026_PPM,
  type ExpectedSaltDatasetVersion,
} from "./verifiedSaltParityManifest";

const IMPORT_ACTOR = "founder:fin-calc-02-release-ingestion";
const ACS_VINTAGES = [2022, 2023, 2024] as const;
const ZCTA_BATCH_SIZE = 4_000;
const MAX_BATCH_RETRIES = 3;
const PSQL_MAX_BUFFER_BYTES = 32 * 1024 * 1024;

export type CliOptions = Readonly<{
  mode: "dry-run" | "execute" | "verify-only";
  confirmProjectRef: string | null;
  dataDir: string | null;
  psqlPath: string | null;
}>;

export type PgConnectionConfig = Readonly<{
  host: string;
  port: string;
  database: string;
  user: string;
  password: string;
  sslMode: string;
  projectRef: string;
}>;

export function parseCliArgs(argv: readonly string[]): CliOptions {
  let mode: CliOptions["mode"] = "dry-run";
  let confirmProjectRef: string | null = null;
  let dataDir: string | null = null;
  let psqlPath: string | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      mode = "dry-run";
    } else if (arg === "--execute") {
      mode = "execute";
    } else if (arg === "--verify-only") {
      mode = "verify-only";
    } else if (arg.startsWith("--confirm-project-ref=")) {
      confirmProjectRef = arg.slice("--confirm-project-ref=".length).trim();
    } else if (arg === "--data-dir") {
      dataDir = argv[i + 1]?.trim() ?? null;
      i += 1;
    } else if (arg.startsWith("--data-dir=")) {
      dataDir = arg.slice("--data-dir=".length).trim();
    } else if (arg === "--psql-path") {
      psqlPath = argv[i + 1]?.trim() ?? null;
      i += 1;
    } else if (arg.startsWith("--psql-path=")) {
      psqlPath = arg.slice("--psql-path=".length).trim();
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { mode, confirmProjectRef, dataDir, psqlPath };
}

function safeDecodeUriComponent(value: string): string {
  if (!value.includes("%")) return value;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function stripOuterQuotes(value: string): string {
  let trimmed = value.trim();
  if (/^psql\s+/i.test(trimmed)) {
    trimmed = trimmed.replace(/^psql\s+/i, "").trim();
  }
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function parsePostgresConnectionUri(rawInput: string): Omit<PgConnectionConfig, "projectRef"> {
  const cleaned = stripOuterQuotes(rawInput);

  // Support postgresql:// or postgres:// URIs, including passwords with unencoded #, ?, @, /, %, :
  const protoMatch = /^postgres(?:ql)?:\/\/(.+)$/i.exec(cleaned);
  if (protoMatch) {
    const rest = protoMatch[1];
    const lastAt = rest.lastIndexOf("@");
    if (lastAt === -1) {
      throw new Error(
        "Safety abort: TARGET_DATABASE_URL is missing credentials ('user:password@host').",
      );
    }

    const userInfo = rest.slice(0, lastAt);
    const hostAndPath = rest.slice(lastAt + 1);

    const firstColon = userInfo.indexOf(":");
    if (firstColon === -1) {
      throw new Error(
        "Safety abort: TARGET_DATABASE_URL is missing password in 'user:password@host'.",
      );
    }

    const user = safeDecodeUriComponent(userInfo.slice(0, firstColon)).trim();
    const password = safeDecodeUriComponent(userInfo.slice(firstColon + 1));

    const queryIdx = hostAndPath.indexOf("?");
    const authorityAndPath = queryIdx === -1 ? hostAndPath : hostAndPath.slice(0, queryIdx);
    const queryStr = queryIdx === -1 ? "" : hostAndPath.slice(queryIdx + 1);

    const slashIdx = authorityAndPath.indexOf("/");
    const authority = slashIdx === -1 ? authorityAndPath : authorityAndPath.slice(0, slashIdx);
    const database =
      slashIdx === -1
        ? "postgres"
        : safeDecodeUriComponent(authorityAndPath.slice(slashIdx + 1)).trim() || "postgres";

    let host = "";
    let port = "5432";
    if (authority.startsWith("[")) {
      const closeBracket = authority.indexOf("]");
      if (closeBracket === -1) {
        throw new Error("Safety abort: malformed IPv6 host in TARGET_DATABASE_URL.");
      }
      host = authority.slice(1, closeBracket).trim();
      const portPart = authority.slice(closeBracket + 1);
      if (portPart.startsWith(":") && portPart.length > 1) {
        port = portPart.slice(1).trim();
      }
    } else {
      const portColon = authority.lastIndexOf(":");
      if (portColon !== -1) {
        host = authority.slice(0, portColon).trim();
        port = authority.slice(portColon + 1).trim() || "5432";
      } else {
        host = authority.trim();
      }
    }

    if (!/^[0-9]{1,5}$/.test(port)) {
      throw new Error("Safety abort: invalid port in TARGET_DATABASE_URL.");
    }

    const params = new URLSearchParams(queryStr);
    const sslMode = params.get("sslmode")?.trim() || "require";

    if (!host || !user || !password) {
      throw new Error(
        "Safety abort: TARGET_DATABASE_URL must include host, username, and password.",
      );
    }

    return { host, port, database, user, password, sslMode };
  }

  // Support libpq keyword=value connection strings (e.g. "host=... port=5432 user=... password=... dbname=postgres")
  if (/\bhost\s*=/i.test(cleaned) && /\buser\s*=/i.test(cleaned)) {
    const kv = new Map<string, string>();
    const tokenRegex = /([a-zA-Z_]+)\s*=\s*(?:'((?:\\'|[^'])*)'|"((?:\\"|[^"])*)"|(\S+))/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRegex.exec(cleaned)) !== null) {
      const key = m[1].toLowerCase();
      const val = (m[2] ?? m[3] ?? m[4] ?? "").replace(/\\(['"])/g, "$1");
      kv.set(key, val);
    }
    const host = kv.get("host")?.trim() ?? "";
    const port = kv.get("port")?.trim() || "5432";
    const database = kv.get("dbname")?.trim() || "postgres";
    const user = kv.get("user")?.trim() ?? "";
    const password = kv.get("password") ?? "";
    const sslMode = kv.get("sslmode")?.trim() || "require";
    if (!host || !user || !password) {
      throw new Error(
        "Safety abort: libpq TARGET_DATABASE_URL must include host, user, and password.",
      );
    }
    return { host, port, database, user, password, sslMode };
  }

  throw new Error(
    "Safety abort: TARGET_DATABASE_URL must be a postgresql:// URI (direct or Session Pooler) or libpq key=value string.",
  );
}

export function validateTargetDatabaseEnvironment(
  options: CliOptions,
  env: Readonly<Record<string, string | undefined>>,
): PgConnectionConfig {
  const projectRef = options.confirmProjectRef?.trim() ?? "";
  if (!/^[a-z0-9]{20}$/.test(projectRef)) {
    throw new Error(
      `Safety abort: --confirm-project-ref=<20-char-supabase-ref> is required for --${options.mode}.`,
    );
  }
  if (projectRef === DEV_PROJECT_REF) {
    throw new Error(
      `Safety abort: --confirm-project-ref cannot be DEV (${DEV_PROJECT_REF}). Use DEV loaders for DEV.`,
    );
  }

  const rawUrl = env.TARGET_DATABASE_URL?.trim() ?? "";
  let parsed: Omit<PgConnectionConfig, "projectRef">;

  if (rawUrl) {
    parsed = parsePostgresConnectionUri(rawUrl);
  } else if (env.TARGET_PGHOST?.trim() && env.TARGET_PGUSER?.trim() && env.TARGET_PGPASSWORD) {
    parsed = {
      host: env.TARGET_PGHOST.trim(),
      port: env.TARGET_PGPORT?.trim() || "5432",
      database: env.TARGET_PGDATABASE?.trim() || "postgres",
      user: env.TARGET_PGUSER.trim(),
      password: env.TARGET_PGPASSWORD,
      sslMode: env.TARGET_PGSSLMODE?.trim() || "require",
    };
  } else {
    throw new Error(
      "Safety abort: set TARGET_DATABASE_URL (or TARGET_PGHOST/TARGET_PGUSER/TARGET_PGPASSWORD) in your shell environment (never .env.local).",
    );
  }

  const identitySurface = `${parsed.host} ${parsed.user}`;
  if (identitySurface.includes(DEV_PROJECT_REF)) {
    throw new Error(
      `Safety abort: target PostgreSQL connection points to DEV (${DEV_PROJECT_REF}). Refusing to proceed.`,
    );
  }
  if (!identitySurface.includes(projectRef)) {
    throw new Error(
      "Safety abort: target PostgreSQL host/username does not match --confirm-project-ref.",
    );
  }

  return {
    ...parsed,
    projectRef,
  };
}

export function resolvePsqlExecutable(
  explicitPath: string | null,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const candidates = [
    explicitPath,
    env.PSQL_PATH?.trim() || null,
    "C:\\Program Files\\PostgreSQL\\19\\bin\\psql.exe",
    "C:\\Program Files\\PostgreSQL\\18\\bin\\psql.exe",
    "C:\\Program Files\\PostgreSQL\\17\\bin\\psql.exe",
    "C:\\Program Files\\PostgreSQL\\16\\bin\\psql.exe",
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return "psql";
}

export function pgDollarQuote(value: string): string {
  let tag = "immifin_salt";
  let counter = 0;
  while (value.includes(`$${tag}$`)) {
    counter += 1;
    tag = `immifin_salt_${counter}`;
  }
  return `$${tag}$${value}$${tag}$`;
}

function pgNullableDate(value: string | null): string {
  return value === null ? "NULL::date" : `${pgDollarQuote(value)}::date`;
}

function pgInteger(value: number): string {
  if (!Number.isInteger(value)) {
    throw new Error(`Expected integer SQL parameter, got ${value}`);
  }
  return String(value);
}

class PsqlRunner {
  private readonly psqlExe: string;
  private readonly pgEnv: NodeJS.ProcessEnv;

  constructor(psqlExe: string, conn: PgConnectionConfig) {
    this.psqlExe = psqlExe;
    this.pgEnv = {
      ...process.env,
      PGHOST: conn.host,
      PGPORT: conn.port,
      PGDATABASE: conn.database,
      PGUSER: conn.user,
      PGPASSWORD: conn.password,
      PGSSLMODE: conn.sslMode,
      PGCONNECT_TIMEOUT: "20",
    };
  }

  queryText(sql: string): string {
    try {
      return execFileSync(
        this.psqlExe,
        ["-X", "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A"],
        {
          input: sql,
          encoding: "utf8",
          env: this.pgEnv,
          maxBuffer: PSQL_MAX_BUFFER_BYTES,
          stdio: ["pipe", "pipe", "pipe"],
        },
      ).trim();
    } catch (err) {
      const stderr =
        err && typeof err === "object" && "stderr" in err && typeof err.stderr === "string"
          ? err.stderr.trim()
          : err instanceof Error
            ? err.message
            : String(err);
      throw new Error(`psql execution failed: ${stderr}`);
    }
  }

  queryJson<T>(sql: string): T {
    const out = this.queryText(sql);
    if (!out) {
      throw new Error("psql returned empty output where JSON was expected.");
    }
    return JSON.parse(out) as T;
  }
}

function assertLocalParity(
  expected: ExpectedSaltDatasetVersion,
  actual: { sourceSha256: string; canonicalSha256: string; rowCount: number },
): void {
  const mismatches: string[] = [];
  if (actual.rowCount !== expected.rowCount) {
    mismatches.push(`rowCount expected=${expected.rowCount} actual=${actual.rowCount}`);
  }
  if (actual.sourceSha256 !== expected.sourceSha256) {
    mismatches.push(`sourceSha256 expected=${expected.sourceSha256} actual=${actual.sourceSha256}`);
  }
  if (actual.canonicalSha256 !== expected.canonicalSha256) {
    mismatches.push(
      `canonicalSha256 expected=${expected.canonicalSha256} actual=${actual.canonicalSha256}`,
    );
  }
  if (mismatches.length > 0) {
    throw new Error(
      `FAIL-CLOSED PARITY MISMATCH for ${expected.datasetDomain}/${expected.versionLabel}: ${mismatches.join("; ")}`,
    );
  }
}

function downloadFileIfMissing(url: string, destPath: string): void {
  if (existsSync(destPath)) return;
  execFileSync("curl.exe", ["-sSL", "--fail", "--max-time", "90", "-o", destPath, url], {
    stdio: "pipe",
  });
}

function ensureGazetteer2025File(workDir: string): string {
  const txtPath = join(workDir, "2025_Gaz_counties_national.txt");
  if (existsSync(txtPath)) {
    return readFileSync(txtPath, "utf8");
  }

  const zipPath = join(workDir, "2025_Gaz_counties_national.zip");
  const zipUrl =
    "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_counties_national.zip";
  downloadFileIfMissing(zipUrl, zipPath);

  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${workDir.replace(/'/g, "''")}' -Force`,
    ],
    { stdio: "pipe" },
  );

  if (!existsSync(txtPath)) {
    throw new Error(`Expected extracted Gazetteer file not found at ${txtPath}`);
  }
  return readFileSync(txtPath, "utf8");
}

function ensureAcsTableFile(workDir: string, year: number, table: "b25090" | "b25082"): string {
  const filename = `acsdt5y${year}-${table}.dat`;
  const destPath = join(workDir, filename);
  const url = `https://www2.census.gov/programs-surveys/acs/summary_file/${year}/table-based-SF/data/5YRData/${filename}`;
  downloadFileIfMissing(url, destPath);
  return readFileSync(destPath, "utf8");
}

function buildAllVerifiedPayloads(workDir: string) {
  const gazRaw = ensureGazetteer2025File(workDir);
  const gazetteer = parseCensusGazetteerCounties(gazRaw, EXPECTED_GAZETTEER_PARITY.gazetteerVintage);
  const gazStates = new Set(gazetteer.counties.map((c) => c.state_ab)).size;
  if (
    gazetteer.counties.length !== EXPECTED_GAZETTEER_PARITY.countyCount ||
    gazStates !== EXPECTED_GAZETTEER_PARITY.stateCount
  ) {
    throw new Error(
      `FAIL-CLOSED GAZETTEER MISMATCH: expected ${EXPECTED_GAZETTEER_PARITY.countyCount} counties across ${EXPECTED_GAZETTEER_PARITY.stateCount} states, got ${gazetteer.counties.length} across ${gazStates}.`,
    );
  }

  const acsCountyPayloads = [];
  const acsZctaPayloads = [];
  for (const year of ACS_VINTAGES) {
    const b25090RawText = ensureAcsTableFile(workDir, year, "b25090");
    const b25082RawText = ensureAcsTableFile(workDir, year, "b25082");

    const countyPayload = buildAcsPropertyTaxPayload({
      acsEndYear: year,
      b25090RawText,
      b25082RawText,
    });
    assertLocalParity(getExpectedVersion("property_tax_acs", countyPayload.versionLabel), {
      sourceSha256: countyPayload.sourceSha256,
      canonicalSha256: countyPayload.canonicalSha256,
      rowCount: countyPayload.rows.length,
    });
    acsCountyPayloads.push(countyPayload);

    const zctaPayload = buildAcsZctaPropertyTaxPayload({
      acsEndYear: year,
      b25090RawText,
      b25082RawText,
    });
    assertLocalParity(getExpectedVersion("property_tax_acs_zcta", zctaPayload.versionLabel), {
      sourceSha256: zctaPayload.sourceSha256,
      canonicalSha256: zctaPayload.canonicalSha256,
      rowCount: zctaPayload.rows.length,
    });
    acsZctaPayloads.push(zctaPayload);
  }

  const stateRows = buildStateBaseSalesTaxRows(STATE_BASE_SALES_TAX_2026_PPM, "2026-10-01");
  const salesPayload = buildSalesTaxDatasetPayload({
    versionLabel: "sales-2026-q4-expanded",
    periodLabel: "2026 Q4",
    periodYear: 2026,
    effectiveStart: "2026-10-01",
    sourceSummary:
      "2026 51-Jurisdiction State Base Rates + 15 Major Metro County DOR Schedules (TX, CA, NY, FL, WA, IL)",
    rawSourceDigestInput: JSON.stringify({ stateRows, expanded: EXPANDED_COUNTY_SALES_TAX_2026 }),
    rows: [...stateRows, ...EXPANDED_COUNTY_SALES_TAX_2026],
  });
  assertLocalParity(getExpectedVersion("sales_tax", salesPayload.versionLabel), {
    sourceSha256: salesPayload.sourceSha256,
    canonicalSha256: salesPayload.canonicalSha256,
    rowCount: salesPayload.rows.length,
  });

  const localIncomePayload = buildLocalIncomeTaxDatasetPayload({
    versionLabel: "local-income-2026.2",
    taxYear: 2026,
    effectiveStart: "2026-01-01",
    sourceSummary:
      "34 Confirmed No-Local States + Consolidated 2026 DOR Schedules (NYC 5 Boroughs, 22 MD Counties, Philadelphia PA, OR Metro, Yonkers NY, Wilmington DE, St. Louis/KC MO, Detroit MI)",
    rawSourceDigestInput: JSON.stringify(EXPANDED_LOCAL_INCOME_2026_ROWS),
    verifiedAndUnavailableRows: EXPANDED_LOCAL_INCOME_2026_ROWS,
  });
  assertLocalParity(getExpectedVersion("local_income_tax", localIncomePayload.versionLabel), {
    sourceSha256: localIncomePayload.sourceSha256,
    canonicalSha256: localIncomePayload.canonicalSha256,
    rowCount: localIncomePayload.rows.length,
  });

  return {
    gazetteer,
    acsCountyPayloads,
    acsZctaPayloads,
    salesPayload,
    localIncomePayload,
  };
}

type BaselineCounts = {
  profiles: number;
  subscriptions: number;
  calc1Scenarios: number;
  publishedRulesets: number;
};

function readTargetBaselineCounts(psql: PsqlRunner): BaselineCounts {
  return psql.queryJson<BaselineCounts>(`
    SELECT json_build_object(
      'profiles', (SELECT count(*)::int FROM public.profiles),
      'subscriptions', (SELECT count(*)::int FROM public.subscriptions),
      'calc1Scenarios', (SELECT count(*)::int FROM public.calculator_saved_scenarios WHERE calculator_key = 'take-home-pay-savings'),
      'publishedRulesets', (SELECT count(*)::int FROM public.finance_tax_rulesets WHERE status = 'published')
    )::text;
  `);
}

type ExistingVersionRow = {
  id: string;
  status: string;
  row_count: number;
  source_sha256: string;
  canonical_sha256: string;
};

function findExistingVersion(
  psql: PsqlRunner,
  datasetDomain: string,
  versionLabel: string,
): ExistingVersionRow | null {
  const rows = psql.queryJson<ExistingVersionRow[]>(`
    SELECT coalesce(json_agg(row_to_json(t)), '[]'::json)::text
    FROM (
      SELECT id, status, row_count, source_sha256, canonical_sha256
      FROM public.finance_salt_dataset_versions
      WHERE dataset_domain = ${pgDollarQuote(datasetDomain)}
        AND version_label = ${pgDollarQuote(versionLabel)}
    ) t;
  `);
  return rows[0] ?? null;
}

function assertChronologicalPublishSafe(
  psql: PsqlRunner,
  datasetDomain: string,
  versionLabel: string,
  periodEndYear: number,
): void {
  const rows = psql.queryJson<Array<{ version_label: string; period_end_year: number }>>(`
    SELECT coalesce(json_agg(row_to_json(t)), '[]'::json)::text
    FROM (
      SELECT version_label, period_end_year
      FROM public.finance_salt_dataset_versions
      WHERE dataset_domain = ${pgDollarQuote(datasetDomain)}
        AND status = 'published'
    ) t;
  `);
  const currentPublished = rows[0];
  if (currentPublished && currentPublished.period_end_year > periodEndYear) {
    throw new Error(
      `Safety abort: refusing to publish older ${versionLabel} (${periodEndYear}) over already-published ${currentPublished.version_label} (${currentPublished.period_end_year}).`,
    );
  }
}

function ensureSingleRpcDatasetPublished(
  psql: PsqlRunner,
  params: {
    datasetDomain: ExpectedSaltDatasetVersion["datasetDomain"];
    versionLabel: string;
    periodLabel: string;
    periodStartYear: number;
    periodEndYear: number;
    effectiveStart: string | null;
    effectiveEnd: string | null;
    sourceSummary: string;
    sourceSha256: string;
    canonicalSha256: string;
    validationReport: Record<string, unknown>;
    rows: readonly unknown[];
  },
): { action: "skipped_existing" | "published_from_staging" | "imported_and_published"; versionId: string } {
  const existing = findExistingVersion(psql, params.datasetDomain, params.versionLabel);

  if (existing) {
    const hashMatches =
      existing.source_sha256 === params.sourceSha256 &&
      existing.canonical_sha256 === params.canonicalSha256 &&
      existing.row_count === params.rows.length;

    if (existing.status === "published" || existing.status === "archived") {
      if (!hashMatches) {
        throw new Error(
          `FAIL-CLOSED: existing immutable version ${params.datasetDomain}/${params.versionLabel} (${existing.status}) does not match expected DEV parity hashes/row_count.`,
        );
      }
      return { action: "skipped_existing", versionId: existing.id };
    }

    if (hashMatches) {
      assertChronologicalPublishSafe(
        psql,
        params.datasetDomain,
        params.versionLabel,
        params.periodEndYear,
      );
      psql.queryText(`
        SELECT id FROM public.publish_finance_salt_dataset(
          ${pgDollarQuote(existing.id)}::uuid,
          ${pgDollarQuote(IMPORT_ACTOR)}
        );
      `);
      return { action: "published_from_staging", versionId: existing.id };
    }

    psql.queryText(`
      DELETE FROM public.finance_salt_dataset_versions
      WHERE id = ${pgDollarQuote(existing.id)}::uuid
        AND status = 'imported';
    `);
  }

  assertChronologicalPublishSafe(
    psql,
    params.datasetDomain,
    params.versionLabel,
    params.periodEndYear,
  );

  const versionId = psql.queryText(`
    SELECT public.import_finance_salt_dataset(
      ${pgDollarQuote(params.datasetDomain)},
      ${pgDollarQuote(params.versionLabel)},
      ${pgDollarQuote(params.periodLabel)},
      ${pgInteger(params.periodStartYear)},
      ${pgInteger(params.periodEndYear)},
      ${pgNullableDate(params.effectiveStart)},
      ${pgNullableDate(params.effectiveEnd)},
      ${pgDollarQuote(params.sourceSummary)},
      ${pgDollarQuote(params.sourceSha256)},
      ${pgDollarQuote(params.canonicalSha256)},
      ${pgDollarQuote(JSON.stringify(params.validationReport))}::jsonb,
      ${pgDollarQuote(IMPORT_ACTOR)},
      ${pgDollarQuote(JSON.stringify(params.rows))}::jsonb
    )::text;
  `);

  if (!versionId) {
    throw new Error(`Import returned empty versionId for ${params.versionLabel}`);
  }

  psql.queryText(`
    SELECT id FROM public.publish_finance_salt_dataset(
      ${pgDollarQuote(versionId)}::uuid,
      ${pgDollarQuote(IMPORT_ACTOR)}
    );
  `);

  return { action: "imported_and_published", versionId };
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureZctaVintagePublished(
  psql: PsqlRunner,
  payload: ReturnType<typeof buildAcsZctaPropertyTaxPayload>,
): Promise<{ action: "skipped_existing" | "resumed_and_published" | "imported_and_published"; versionId: string }> {
  const existing = findExistingVersion(psql, payload.datasetDomain, payload.versionLabel);

  let versionId = "";
  let resumed = false;

  if (existing) {
    const hashMatches =
      existing.source_sha256 === payload.sourceSha256 &&
      existing.canonical_sha256 === payload.canonicalSha256;

    if (existing.status === "published" || existing.status === "archived") {
      if (!hashMatches || existing.row_count !== payload.rows.length) {
        throw new Error(
          `FAIL-CLOSED: existing immutable ZCTA version ${payload.versionLabel} (${existing.status}) does not match DEV parity.`,
        );
      }
      return { action: "skipped_existing", versionId: existing.id };
    }

    if (hashMatches) {
      versionId = existing.id;
      resumed = true;
    } else {
      psql.queryText(`
        DELETE FROM public.finance_salt_dataset_versions
        WHERE id = ${pgDollarQuote(existing.id)}::uuid
          AND status = 'imported';
      `);
    }
  }

  assertChronologicalPublishSafe(
    psql,
    payload.datasetDomain,
    payload.versionLabel,
    payload.periodEndYear,
  );

  if (!versionId) {
    versionId = psql.queryText(`
      INSERT INTO public.finance_salt_dataset_versions (
        dataset_domain,
        version_label,
        period_label,
        period_start_year,
        period_end_year,
        source_summary,
        source_sha256,
        canonical_sha256,
        status,
        row_count,
        validation_report,
        imported_by_clerk_user_id
      ) VALUES (
        ${pgDollarQuote(payload.datasetDomain)},
        ${pgDollarQuote(payload.versionLabel)},
        ${pgDollarQuote(payload.periodLabel)},
        ${pgInteger(payload.periodStartYear)},
        ${pgInteger(payload.periodEndYear)},
        ${pgDollarQuote(payload.sourceSummary)},
        ${pgDollarQuote(payload.sourceSha256)},
        ${pgDollarQuote(payload.canonicalSha256)},
        'imported',
        0,
        ${pgDollarQuote(JSON.stringify(payload.validationReport))}::jsonb,
        ${pgDollarQuote(IMPORT_ACTOR)}
      )
      RETURNING id::text;
    `);
  }

  for (let i = 0; i < payload.rows.length; i += ZCTA_BATCH_SIZE) {
    const batch = payload.rows.slice(i, i + ZCTA_BATCH_SIZE);
    let lastError: string | null = null;
    for (let attempt = 1; attempt <= MAX_BATCH_RETRIES; attempt += 1) {
      try {
        psql.queryText(`
          SELECT public.import_finance_salt_zcta_batch(
            ${pgDollarQuote(versionId)}::uuid,
            ${pgDollarQuote(JSON.stringify(batch))}::jsonb
          );
        `);
        lastError = null;
        break;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (attempt < MAX_BATCH_RETRIES) {
          await sleepMs(1_000 * attempt);
        }
      }
    }
    if (lastError) {
      throw new Error(
        `ZCTA batch ${i}..${i + batch.length} failed after ${MAX_BATCH_RETRIES} attempts for ${payload.versionLabel}: ${lastError}`,
      );
    }
  }

  const stagedCount = Number(
    psql.queryText(`
      SELECT count(*)::int
      FROM public.finance_salt_zcta_property_tax_rates
      WHERE dataset_version_id = ${pgDollarQuote(versionId)}::uuid;
    `),
  );

  if (stagedCount !== payload.rows.length) {
    throw new Error(
      `ZCTA staged row count mismatch for ${payload.versionLabel}: expected=${payload.rows.length} actual=${stagedCount}`,
    );
  }

  psql.queryText(`
    SELECT id FROM public.publish_finance_salt_dataset(
      ${pgDollarQuote(versionId)}::uuid,
      ${pgDollarQuote(IMPORT_ACTOR)}
    );
  `);

  return { action: resumed ? "resumed_and_published" : "imported_and_published", versionId };
}

function verifyTargetParity(psql: PsqlRunner) {
  const failures: string[] = [];

  const gazStats = psql.queryJson<{ county_count: number; state_count: number }>(`
    SELECT json_build_object(
      'county_count', count(*)::int,
      'state_count', count(DISTINCT state_ab)::int
    )::text
    FROM public.county_fips_names
    WHERE gazetteer_vintage = ${pgDollarQuote(EXPECTED_GAZETTEER_PARITY.gazetteerVintage)};
  `);

  if (
    gazStats.county_count !== EXPECTED_GAZETTEER_PARITY.countyCount ||
    gazStats.state_count !== EXPECTED_GAZETTEER_PARITY.stateCount
  ) {
    failures.push(
      `county_fips_names (${EXPECTED_GAZETTEER_PARITY.gazetteerVintage}): expected=${EXPECTED_GAZETTEER_PARITY.countyCount}/${EXPECTED_GAZETTEER_PARITY.stateCount} actual=${gazStats.county_count}/${gazStats.state_count}`,
    );
  }

  type VersionParityRow = {
    id: string;
    dataset_domain: ExpectedSaltDatasetVersion["datasetDomain"];
    version_label: string;
    status: string;
    row_count: number;
    source_sha256: string;
    canonical_sha256: string;
    child_count: number;
  };

  const versions = psql.queryJson<VersionParityRow[]>(`
    SELECT coalesce(json_agg(row_to_json(t)), '[]'::json)::text
    FROM (
      SELECT
        v.id,
        v.dataset_domain,
        v.version_label,
        v.status,
        v.row_count,
        v.source_sha256,
        v.canonical_sha256,
        CASE v.dataset_domain
          WHEN 'property_tax_acs' THEN (SELECT count(*)::int FROM public.finance_salt_property_tax_rates r WHERE r.dataset_version_id = v.id)
          WHEN 'property_tax_acs_zcta' THEN (SELECT count(*)::int FROM public.finance_salt_zcta_property_tax_rates r WHERE r.dataset_version_id = v.id)
          WHEN 'sales_tax' THEN (SELECT count(*)::int FROM public.finance_salt_sales_tax_rates r WHERE r.dataset_version_id = v.id)
          WHEN 'local_income_tax' THEN (SELECT count(*)::int FROM public.finance_salt_local_income_tax_rates r WHERE r.dataset_version_id = v.id)
          ELSE 0
        END AS child_count
      FROM public.finance_salt_dataset_versions v
      ORDER BY v.dataset_domain, v.period_end_year ASC
    ) t;
  `);

  const importedLeftovers = versions.filter((v) => v.status === "imported");
  if (importedLeftovers.length > 0) {
    failures.push(
      `Found ${importedLeftovers.length} unfinished 'imported' staging version(s): ${importedLeftovers.map((v) => v.version_label).join(", ")}`,
    );
  }

  const checkedVersions: Array<Record<string, unknown>> = [];

  for (const expected of EXPECTED_SALT_VERSIONS) {
    const found = versions.find(
      (v) => v.dataset_domain === expected.datasetDomain && v.version_label === expected.versionLabel,
    );
    if (!found) {
      failures.push(`Missing version ${expected.datasetDomain}/${expected.versionLabel}`);
      continue;
    }
    if (found.status !== expected.expectedFinalStatus) {
      failures.push(
        `${expected.versionLabel}: status expected=${expected.expectedFinalStatus} actual=${found.status}`,
      );
    }
    if (found.row_count !== expected.rowCount) {
      failures.push(
        `${expected.versionLabel}: row_count expected=${expected.rowCount} actual=${found.row_count}`,
      );
    }
    if (found.child_count !== expected.rowCount) {
      failures.push(
        `${expected.versionLabel}: child_count expected=${expected.rowCount} actual=${found.child_count}`,
      );
    }
    if (found.source_sha256 !== expected.sourceSha256) {
      failures.push(`${expected.versionLabel}: source_sha256 mismatch`);
    }
    if (found.canonical_sha256 !== expected.canonicalSha256) {
      failures.push(`${expected.versionLabel}: canonical_sha256 mismatch`);
    }

    checkedVersions.push({
      datasetDomain: expected.datasetDomain,
      versionLabel: expected.versionLabel,
      status: found.status,
      rowCount: found.row_count,
      childCount: found.child_count,
      hashMatch:
        found.source_sha256 === expected.sourceSha256 &&
        found.canonical_sha256 === expected.canonicalSha256,
    });
  }

  return {
    passed: failures.length === 0,
    countyCount: gazStats.county_count,
    stateCount: gazStats.state_count,
    totalDatasetVersions: versions.length,
    checkedVersions,
    failures,
  };
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2));

  if (options.mode === "verify-only") {
    const conn = validateTargetDatabaseEnvironment(options, process.env);
    const psqlExe = resolvePsqlExecutable(options.psqlPath, process.env);
    const psql = new PsqlRunner(psqlExe, conn);
    const baseline = readTargetBaselineCounts(psql);
    const parity = verifyTargetParity(psql);
    console.log(
      JSON.stringify(
        {
          mode: "verify-only",
          transport: "postgresql-psql",
          targetProjectRef: conn.projectRef,
          baseline,
          parity,
        },
        null,
        2,
      ),
    );
    if (!parity.passed) {
      process.exit(1);
    }
    return;
  }

  const workDir = options.dataDir ?? mkdtempSync(join(tmpdir(), "immifin-salt-cache-"));
  if (!existsSync(workDir)) {
    mkdirSync(workDir, { recursive: true });
  }

  const payloads = buildAllVerifiedPayloads(workDir);

  if (options.mode === "dry-run") {
    console.log(
      JSON.stringify(
        {
          mode: "dry-run",
          transport: "postgresql-psql",
          targetDatabaseAccessed: false,
          localParityVerified: true,
          cacheDir: workDir,
          gazetteer: {
            vintage: payloads.gazetteer.gazetteerVintage,
            countyCount: payloads.gazetteer.counties.length,
            sourceSha256: payloads.gazetteer.sourceSha256,
            canonicalSha256: payloads.gazetteer.canonicalSha256,
          },
          datasets: [
            ...payloads.acsCountyPayloads.map((p) => ({
              datasetDomain: p.datasetDomain,
              versionLabel: p.versionLabel,
              rowCount: p.rows.length,
              sourceSha256: p.sourceSha256,
              canonicalSha256: p.canonicalSha256,
            })),
            ...payloads.acsZctaPayloads.map((p) => ({
              datasetDomain: p.datasetDomain,
              versionLabel: p.versionLabel,
              rowCount: p.rows.length,
              sourceSha256: p.sourceSha256,
              canonicalSha256: p.canonicalSha256,
            })),
            {
              datasetDomain: payloads.salesPayload.datasetDomain,
              versionLabel: payloads.salesPayload.versionLabel,
              rowCount: payloads.salesPayload.rows.length,
              sourceSha256: payloads.salesPayload.sourceSha256,
              canonicalSha256: payloads.salesPayload.canonicalSha256,
            },
            {
              datasetDomain: payloads.localIncomePayload.datasetDomain,
              versionLabel: payloads.localIncomePayload.versionLabel,
              rowCount: payloads.localIncomePayload.rows.length,
              sourceSha256: payloads.localIncomePayload.sourceSha256,
              canonicalSha256: payloads.localIncomePayload.canonicalSha256,
            },
          ],
        },
        null,
        2,
      ),
    );
    return;
  }

  const conn = validateTargetDatabaseEnvironment(options, process.env);
  const psqlExe = resolvePsqlExecutable(options.psqlPath, process.env);
  const psql = new PsqlRunner(psqlExe, conn);

  const baselineBefore = readTargetBaselineCounts(psql);
  const actions: Array<Record<string, unknown>> = [];

  // Step 1: Census Gazetteer 2025 Counties (idempotent upsert RPC)
  const gazCount = Number(
    psql.queryText(`
      SELECT public.import_census_gazetteer_counties(
        ${pgDollarQuote(payloads.gazetteer.gazetteerVintage)},
        ${pgDollarQuote(JSON.stringify(payloads.gazetteer.counties))}::jsonb
      );
    `),
  );
  actions.push({
    dataset: "census_gazetteer_counties",
    vintage: payloads.gazetteer.gazetteerVintage,
    upsertedRows: gazCount,
  });

  // Step 2: ACS 5-Year County Property Tax (2022 -> 2023 -> 2024)
  for (const p of payloads.acsCountyPayloads) {
    const res = ensureSingleRpcDatasetPublished(psql, {
      datasetDomain: p.datasetDomain,
      versionLabel: p.versionLabel,
      periodLabel: p.periodLabel,
      periodStartYear: p.periodStartYear,
      periodEndYear: p.periodEndYear,
      effectiveStart: null,
      effectiveEnd: null,
      sourceSummary: p.sourceSummary,
      sourceSha256: p.sourceSha256,
      canonicalSha256: p.canonicalSha256,
      validationReport: p.validationReport,
      rows: p.rows,
    });
    actions.push({ dataset: p.versionLabel, ...res });
  }

  // Step 3: ACS 5-Year ZCTA Property Tax (2022 -> 2023 -> 2024)
  for (const p of payloads.acsZctaPayloads) {
    const res = await ensureZctaVintagePublished(psql, p);
    actions.push({ dataset: p.versionLabel, ...res });
  }

  // Step 4: Expanded Sales Tax (`sales-2026-q4-expanded`)
  const salesRes = ensureSingleRpcDatasetPublished(psql, {
    datasetDomain: payloads.salesPayload.datasetDomain,
    versionLabel: payloads.salesPayload.versionLabel,
    periodLabel: payloads.salesPayload.periodLabel,
    periodStartYear: payloads.salesPayload.periodStartYear,
    periodEndYear: payloads.salesPayload.periodEndYear,
    effectiveStart: payloads.salesPayload.effectiveStart,
    effectiveEnd: payloads.salesPayload.effectiveEnd,
    sourceSummary: payloads.salesPayload.sourceSummary,
    sourceSha256: payloads.salesPayload.sourceSha256,
    canonicalSha256: payloads.salesPayload.canonicalSha256,
    validationReport: payloads.salesPayload.validationReport,
    rows: payloads.salesPayload.rows,
  });
  actions.push({ dataset: payloads.salesPayload.versionLabel, ...salesRes });

  // Step 5: Expanded Local Income Tax (`local-income-2026.2`)
  const localRes = ensureSingleRpcDatasetPublished(psql, {
    datasetDomain: payloads.localIncomePayload.datasetDomain,
    versionLabel: payloads.localIncomePayload.versionLabel,
    periodLabel: payloads.localIncomePayload.periodLabel,
    periodStartYear: payloads.localIncomePayload.periodStartYear,
    periodEndYear: payloads.localIncomePayload.periodEndYear,
    effectiveStart: payloads.localIncomePayload.effectiveStart,
    effectiveEnd: payloads.localIncomePayload.effectiveEnd,
    sourceSummary: payloads.localIncomePayload.sourceSummary,
    sourceSha256: payloads.localIncomePayload.sourceSha256,
    canonicalSha256: payloads.localIncomePayload.canonicalSha256,
    validationReport: payloads.localIncomePayload.validationReport,
    rows: payloads.localIncomePayload.rows,
  });
  actions.push({ dataset: payloads.localIncomePayload.versionLabel, ...localRes });

  // Step 6: Post-ingestion parity & baseline integrity check
  const baselineAfter = readTargetBaselineCounts(psql);
  const parity = verifyTargetParity(psql);
  const baselineUnchanged =
    baselineBefore.profiles === baselineAfter.profiles &&
    baselineBefore.subscriptions === baselineAfter.subscriptions &&
    baselineBefore.calc1Scenarios === baselineAfter.calc1Scenarios &&
    baselineBefore.publishedRulesets === baselineAfter.publishedRulesets;

  console.log(
    JSON.stringify(
      {
        mode: "execute",
        transport: "postgresql-psql",
        targetProjectRef: conn.projectRef,
        baselineBefore,
        baselineAfter,
        baselineUnchanged,
        actions,
        parity,
      },
      null,
      2,
    ),
  );

  if (!parity.passed || !baselineUnchanged) {
    process.exit(1);
  }
}

const isDirectExecution =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/finance/salt-import/loadSaltDatasetsTarget.ts");

if (isDirectExecution) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
