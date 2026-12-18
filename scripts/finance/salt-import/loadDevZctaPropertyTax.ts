/**
 * FIN-CALC-02-008 — DEV Nationwide ACS 5-Year ZCTA Property Tax Loader.
 *
 * Downloads the 3 official keyless Census ACS 5-Year bulk table files
 * (2022, 2023, 2024) from www2.census.gov, normalizes nationwide ZCTA rows
 * with fail-closed data-quality gates (suppression, sample aggregate, 90% MOE <= 35%,
 * and plausible effective-rate bounds), imports via governed RPC
 * `import_finance_salt_zcta_batch`, and publishes chronologically
 * (2022 -> 2023 -> 2024) via `publish_finance_salt_dataset` so 2022 and 2023
 * are automatically archived for Pro/Power 3-year ZIP-area historical trends.
 *
 * DEV ONLY (`vnhnagsuhisymougtoxs`). Never run against PROD.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { buildAcsZctaPropertyTaxPayload } from "@/lib/finance/saltImport/censusAcsPropertyTax";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
}
if (!SUPABASE_URL.includes("vnhnagsuhisymougtoxs")) {
  throw new Error("Safety guard: loadDevZctaPropertyTax.ts is restricted to DEV (vnhnagsuhisymougtoxs).");
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const ACTOR = "system:fin-calc-02-008-dev-zcta-loader";
const VINTAGES = [2022, 2023, 2024] as const;
const BATCH_SIZE = 4_000;

function downloadCensusFile(year: number, table: "b25090" | "b25082", dir: string): string {
  const url = `https://www2.census.gov/programs-surveys/acs/summary_file/${year}/table-based-SF/data/5YRData/acsdt5y${year}-${table}.dat`;
  const dest = join(dir, `acsdt5y${year}-${table}.dat`);
  execFileSync("curl.exe", ["-sSL", "--fail", "--max-time", "45", "-o", dest, url], {
    stdio: "pipe",
  });
  const text = readFileSync(dest, "utf8");
  unlinkSync(dest);
  return text;
}

async function main() {
  const workDir = mkdtempSync(join(tmpdir(), "immifin-zcta-"));
  const summary: Array<Record<string, unknown>> = [];

  for (const year of VINTAGES) {
    const b25090RawText = downloadCensusFile(year, "b25090", workDir);
    const b25082RawText = downloadCensusFile(year, "b25082", workDir);

    const payload = buildAcsZctaPropertyTaxPayload({
      acsEndYear: year,
      b25090RawText,
      b25082RawText,
    });

    // Check if this immutable version already exists in DEV
    const { data: existing } = await supabase
      .from("finance_salt_dataset_versions")
      .select("id, status, row_count")
      .eq("dataset_domain", payload.datasetDomain)
      .eq("version_label", payload.versionLabel)
      .maybeSingle();

    let versionId: string;
    if (existing && (existing.status === "published" || existing.status === "archived")) {
      summary.push({
        versionLabel: payload.versionLabel,
        status: existing.status,
        skippedAlreadyPublished: true,
        validationReport: payload.validationReport,
      });
      continue;
    }

    if (existing && existing.status === "imported") {
      versionId = existing.id;
    } else {
      const { data: created, error: createErr } = await supabase
        .from("finance_salt_dataset_versions")
        .insert({
          dataset_domain: payload.datasetDomain,
          version_label: payload.versionLabel,
          period_label: payload.periodLabel,
          period_start_year: payload.periodStartYear,
          period_end_year: payload.periodEndYear,
          source_summary: payload.sourceSummary,
          source_sha256: payload.sourceSha256,
          canonical_sha256: payload.canonicalSha256,
          status: "imported",
          row_count: 0,
          validation_report: payload.validationReport,
          imported_by_clerk_user_id: ACTOR,
        })
        .select("id")
        .single();

      if (createErr || !created) {
        throw new Error(`Failed creating staging version ${payload.versionLabel}: ${createErr?.message}`);
      }
      versionId = created.id;
    }

    // Stream ZCTA rows in bounded 4,000-row batches via governed RPC
    for (let i = 0; i < payload.rows.length; i += BATCH_SIZE) {
      const batch = payload.rows.slice(i, i + BATCH_SIZE);
      const { error: batchErr } = await supabase.rpc("import_finance_salt_zcta_batch", {
        p_dataset_version_id: versionId,
        p_rows: batch,
      });
      if (batchErr) {
        throw new Error(
          `Batch ${i}..${i + batch.length} failed for ${payload.versionLabel}: ${batchErr.message}`,
        );
      }
    }

    // Atomically publish (automatically archives prior published vintage)
    const { error: pubErr } = await supabase.rpc("publish_finance_salt_dataset", {
      p_dataset_version_id: versionId,
      p_published_by_clerk_user_id: ACTOR,
    });
    if (pubErr) {
      throw new Error(`Failed publishing ${payload.versionLabel}: ${pubErr.message}`);
    }

    summary.push({
      versionLabel: payload.versionLabel,
      periodLabel: payload.periodLabel,
      versionId,
      validationReport: payload.validationReport,
    });
  }

  console.log(JSON.stringify({ status: "OK", vintages: summary }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
