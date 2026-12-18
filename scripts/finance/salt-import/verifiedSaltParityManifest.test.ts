import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSalesTaxDatasetPayload,
  buildStateBaseSalesTaxRows,
} from "@/lib/finance/saltImport/salesTaxNormalizer";
import { buildLocalIncomeTaxDatasetPayload } from "@/lib/finance/saltImport/localIncomeTaxNormalizer";
import {
  DEV_PROJECT_REF,
  EXPANDED_COUNTY_SALES_TAX_2026,
  EXPANDED_LOCAL_INCOME_2026_ROWS,
  EXPECTED_SALT_VERSIONS,
  getExpectedVersion,
  STATE_BASE_SALES_TAX_2026_PPM,
} from "./verifiedSaltParityManifest";
import {
  parseCliArgs,
  parsePostgresConnectionUri,
  pgDollarQuote,
  validateTargetDatabaseEnvironment,
} from "./loadSaltDatasetsTarget";

const SAMPLE_TARGET_REF = "abcdefghij0123456789";

test("verifiedSaltParityManifest matches exact verified DEV hashes for sales-2026-q4-expanded", () => {
  const stateRows = buildStateBaseSalesTaxRows(STATE_BASE_SALES_TAX_2026_PPM, "2026-10-01");
  const payload = buildSalesTaxDatasetPayload({
    versionLabel: "sales-2026-q4-expanded",
    periodLabel: "2026 Q4",
    periodYear: 2026,
    effectiveStart: "2026-10-01",
    sourceSummary:
      "2026 51-Jurisdiction State Base Rates + 15 Major Metro County DOR Schedules (TX, CA, NY, FL, WA, IL)",
    rawSourceDigestInput: JSON.stringify({ stateRows, expanded: EXPANDED_COUNTY_SALES_TAX_2026 }),
    rows: [...stateRows, ...EXPANDED_COUNTY_SALES_TAX_2026],
  });

  const expected = getExpectedVersion("sales_tax", "sales-2026-q4-expanded");
  assert.equal(payload.rows.length, expected.rowCount);
  assert.equal(payload.sourceSha256, expected.sourceSha256);
  assert.equal(payload.canonicalSha256, expected.canonicalSha256);
});

test("verifiedSaltParityManifest matches exact verified DEV hashes for local-income-2026.2", () => {
  const payload = buildLocalIncomeTaxDatasetPayload({
    versionLabel: "local-income-2026.2",
    taxYear: 2026,
    effectiveStart: "2026-01-01",
    sourceSummary:
      "34 Confirmed No-Local States + Consolidated 2026 DOR Schedules (NYC 5 Boroughs, 22 MD Counties, Philadelphia PA, OR Metro, Yonkers NY, Wilmington DE, St. Louis/KC MO, Detroit MI)",
    rawSourceDigestInput: JSON.stringify(EXPANDED_LOCAL_INCOME_2026_ROWS),
    verifiedAndUnavailableRows: EXPANDED_LOCAL_INCOME_2026_ROWS,
  });

  const expected = getExpectedVersion("local_income_tax", "local-income-2026.2");
  assert.equal(payload.rows.length, expected.rowCount);
  assert.equal(payload.sourceSha256, expected.sourceSha256);
  assert.equal(payload.canonicalSha256, expected.canonicalSha256);
});

test("manifest contains exactly 8 versions (4 published, 4 archived)", () => {
  assert.equal(EXPECTED_SALT_VERSIONS.length, 8);
  assert.equal(
    EXPECTED_SALT_VERSIONS.filter((v) => v.expectedFinalStatus === "published").length,
    4,
  );
  assert.equal(
    EXPECTED_SALT_VERSIONS.filter((v) => v.expectedFinalStatus === "archived").length,
    4,
  );
});

test("parsePostgresConnectionUri handles Session Pooler URIs with unencoded special password characters and wrappers", () => {
  // Unencoded #, ?, @, %, /, : in synthetic password (would break WHATWG new URL())
  const specialPw = "Syn#Pass?With@And%Raw/Col:99!";
  const poolerUri = `postgresql://postgres.${SAMPLE_TARGET_REF}:${specialPw}@aws-0-us-east-1.pooler.supabase.com:5432/postgres`;
  const parsed = parsePostgresConnectionUri(poolerUri);
  assert.equal(parsed.user, `postgres.${SAMPLE_TARGET_REF}`);
  assert.equal(parsed.password, specialPw);
  assert.equal(parsed.host, "aws-0-us-east-1.pooler.supabase.com");
  assert.equal(parsed.port, "5432");
  assert.equal(parsed.database, "postgres");
  assert.equal(parsed.sslMode, "require");

  // Wrapped in double quotes or copied with leading `psql`
  const quoted = parsePostgresConnectionUri(`psql "${poolerUri}?sslmode=verify-full"`);
  assert.equal(quoted.password, specialPw);
  assert.equal(quoted.sslMode, "verify-full");

  // Percent-encoded password decodes cleanly
  const encoded = parsePostgresConnectionUri(
    `postgresql://postgres.${SAMPLE_TARGET_REF}:p%40ss%23word@aws-0-us-east-1.pooler.supabase.com:5432/postgres`,
  );
  assert.equal(encoded.password, "p@ss#word");

  // libpq keyword=value format
  const kv = parsePostgresConnectionUri(
    `host=aws-0-us-east-1.pooler.supabase.com port=5432 user=postgres.${SAMPLE_TARGET_REF} password='${specialPw}' dbname=postgres sslmode=require`,
  );
  assert.equal(kv.host, "aws-0-us-east-1.pooler.supabase.com");
  assert.equal(kv.user, `postgres.${SAMPLE_TARGET_REF}`);
  assert.equal(kv.password, specialPw);
});

test("loadSaltDatasetsTarget CLI validates PostgreSQL credentials and enforces DEV/ref safety guards", () => {
  const defaultOpts = parseCliArgs([]);
  assert.equal(defaultOpts.mode, "dry-run");
  assert.equal(defaultOpts.confirmProjectRef, null);

  // Missing confirm ref
  assert.throws(
    () =>
      validateTargetDatabaseEnvironment(
        { mode: "execute", confirmProjectRef: null, dataDir: null, psqlPath: null },
        {
          TARGET_DATABASE_URL: `postgresql://postgres:secret@db.${SAMPLE_TARGET_REF}.supabase.co:5432/postgres`,
        },
      ),
    /--confirm-project-ref/,
  );

  // Refusing DEV ref
  assert.throws(
    () =>
      validateTargetDatabaseEnvironment(
        { mode: "execute", confirmProjectRef: DEV_PROJECT_REF, dataDir: null, psqlPath: null },
        {
          TARGET_DATABASE_URL: `postgresql://postgres:secret@db.${DEV_PROJECT_REF}.supabase.co:5432/postgres`,
        },
      ),
    /cannot be DEV/,
  );

  // URL pointing to DEV even with non-DEV confirm ref
  assert.throws(
    () =>
      validateTargetDatabaseEnvironment(
        { mode: "execute", confirmProjectRef: SAMPLE_TARGET_REF, dataDir: null, psqlPath: null },
        {
          TARGET_DATABASE_URL: `postgresql://postgres.${DEV_PROJECT_REF}:secret@aws-0-us-east-1.pooler.supabase.com:5432/postgres`,
        },
      ),
    /points to DEV/,
  );

  // Mismatched project ref
  assert.throws(
    () =>
      validateTargetDatabaseEnvironment(
        { mode: "execute", confirmProjectRef: SAMPLE_TARGET_REF, dataDir: null, psqlPath: null },
        {
          TARGET_DATABASE_URL:
            "postgresql://postgres.zzzzzzzzzz0000000000:secret@aws-0-us-east-1.pooler.supabase.com:5432/postgres",
        },
      ),
    /does not match --confirm-project-ref/,
  );

  // Accepts Session Pooler URI with unencoded # and @ in password
  const pooler = validateTargetDatabaseEnvironment(
    { mode: "execute", confirmProjectRef: SAMPLE_TARGET_REF, dataDir: null, psqlPath: null },
    {
      TARGET_DATABASE_URL: `postgresql://postgres.${SAMPLE_TARGET_REF}:Abc#123@Def?45@aws-0-us-east-1.pooler.supabase.com:5432/postgres`,
    },
  );
  assert.equal(pooler.user, `postgres.${SAMPLE_TARGET_REF}`);
  assert.equal(pooler.password, "Abc#123@Def?45");
  assert.equal(pooler.projectRef, SAMPLE_TARGET_REF);

  // Accepts discrete TARGET_PG* env vars
  const discrete = validateTargetDatabaseEnvironment(
    { mode: "verify-only", confirmProjectRef: SAMPLE_TARGET_REF, dataDir: null, psqlPath: null },
    {
      TARGET_PGHOST: "aws-0-us-east-1.pooler.supabase.com",
      TARGET_PGPORT: "5432",
      TARGET_PGDATABASE: "postgres",
      TARGET_PGUSER: `postgres.${SAMPLE_TARGET_REF}`,
      TARGET_PGPASSWORD: "Syn#Raw%Password!",
    },
  );
  assert.equal(discrete.password, "Syn#Raw%Password!");
  assert.equal(discrete.host, "aws-0-us-east-1.pooler.supabase.com");
});

test("pgDollarQuote safely escapes colliding tags", () => {
  assert.equal(pgDollarQuote('{"a":1}'), '$immifin_salt${"a":1}$immifin_salt$');
  assert.equal(
    pgDollarQuote("contains $immifin_salt$ inside"),
    "$immifin_salt_1$contains $immifin_salt$ inside$immifin_salt_1$",
  );
});
