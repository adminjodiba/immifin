/**
 * FIN-CALC-02-004 — DEV-Only SALT Free Government Dataset Loader.
 *
 * Strictly targets Supabase DEV (`vnhnagsuhisymougtoxs`). Aborts immediately
 * if NEXT_PUBLIC_SUPABASE_URL does not point to DEV. Never prints secrets.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import { parseCensusGazetteerCounties } from "@/lib/finance/saltImport/censusGazetteer";
import { buildAcsPropertyTaxPayload } from "@/lib/finance/saltImport/censusAcsPropertyTax";
import {
  buildSalesTaxDatasetPayload,
  buildStateBaseSalesTaxRows,
} from "@/lib/finance/saltImport/salesTaxNormalizer";
import {
  buildLocalIncomeTaxDatasetPayload,
  type LocalIncomeTaxNormalizedRow,
} from "@/lib/finance/saltImport/localIncomeTaxNormalizer";

const DEV_PROJECT_REF = "vnhnagsuhisymougtoxs";
const IMPORT_ACTOR = "fin-calc-02-004-dev-loader";

function loadEnvLocal(): void {
  try {
    const raw = readFileSync(join(process.cwd(), ".env.local"), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // rely on existing env vars
  }
}

/** Authoritative 2026 statutory state base sales-tax rates (ppm: 62500 = 6.250%). */
const STATE_BASE_SALES_TAX_2026_PPM: Readonly<Record<StateOrDistrictCode, number>> = {
  AL: 40_000, AK: 0, AZ: 56_000, AR: 65_000, CA: 72_500,
  CO: 29_000, CT: 63_500, DE: 0, DC: 60_000, FL: 60_000,
  GA: 40_000, HI: 40_000, ID: 60_000, IL: 62_500, IN: 70_000,
  IA: 60_000, KS: 65_000, KY: 60_000, LA: 50_000, ME: 55_000,
  MD: 60_000, MA: 62_500, MI: 60_000, MN: 68_750, MS: 70_000,
  MO: 42_250, MT: 0, NE: 55_000, NV: 68_500, NH: 0,
  NJ: 66_250, NM: 48_750, NY: 40_000, NC: 47_500, ND: 50_000,
  OH: 57_500, OK: 45_000, OR: 0, PA: 60_000, RI: 70_000,
  SC: 60_000, SD: 42_000, TN: 70_000, TX: 62_500, UT: 48_500,
  VT: 60_000, VA: 43_000, WA: 65_000, WV: 60_000, WI: 50_000,
  WY: 40_000,
};

/** Verified 2026 consolidated state DOR local income-tax schedules + explicit UNAVAILABLE markers. */
const VERIFIED_LOCAL_INCOME_2026_ROWS: readonly LocalIncomeTaxNormalizedRow[] = [
  // Maryland — 21 flat-rate counties + Baltimore City (Comptroller of Maryland 2026)
  { scope_type: "county", state_ab: "MD", county_fips: "24001", place_key: "", place_name: "Allegany County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24003", place_key: "", place_name: "Anne Arundel County", tax_model: "progressive_brackets", rate_ppm: null, model_params: {}, availability: "UNAVAILABLE", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates (graduated county brackets)", unavailability_reason: "GRADUATED_COUNTY_SCHEDULE_PENDING_VERIFICATION" },
  { scope_type: "county", state_ab: "MD", county_fips: "24005", place_key: "", place_name: "Baltimore County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24510", place_key: "", place_name: "Baltimore City", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24009", place_key: "", place_name: "Calvert County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24011", place_key: "", place_name: "Caroline County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24013", place_key: "", place_name: "Carroll County", tax_model: "flat_state_taxable", rate_ppm: 30_300, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24015", place_key: "", place_name: "Cecil County", tax_model: "flat_state_taxable", rate_ppm: 27_400, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24017", place_key: "", place_name: "Charles County", tax_model: "flat_state_taxable", rate_ppm: 30_300, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24019", place_key: "", place_name: "Dorchester County", tax_model: "flat_state_taxable", rate_ppm: 33_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24021", place_key: "", place_name: "Frederick County", tax_model: "progressive_brackets", rate_ppm: null, model_params: {}, availability: "UNAVAILABLE", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates (graduated county brackets)", unavailability_reason: "GRADUATED_COUNTY_SCHEDULE_PENDING_VERIFICATION" },
  { scope_type: "county", state_ab: "MD", county_fips: "24023", place_key: "", place_name: "Garrett County", tax_model: "flat_state_taxable", rate_ppm: null, model_params: {}, availability: "UNAVAILABLE", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates (rate schedule pending confirmation)", unavailability_reason: "COUNTY_RATE_PENDING_DIRECT_CONFIRMATION" },
  { scope_type: "county", state_ab: "MD", county_fips: "24025", place_key: "", place_name: "Harford County", tax_model: "flat_state_taxable", rate_ppm: 30_600, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24027", place_key: "", place_name: "Howard County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24029", place_key: "", place_name: "Kent County", tax_model: "flat_state_taxable", rate_ppm: 33_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24031", place_key: "", place_name: "Montgomery County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24033", place_key: "", place_name: "Prince George's County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24035", place_key: "", place_name: "Queen Anne's County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24037", place_key: "", place_name: "St. Mary's County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24039", place_key: "", place_name: "Somerset County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24041", place_key: "", place_name: "Talbot County", tax_model: "flat_state_taxable", rate_ppm: 24_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24043", place_key: "", place_name: "Washington County", tax_model: "flat_state_taxable", rate_ppm: 29_500, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24045", place_key: "", place_name: "Wicomico County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24047", place_key: "", place_name: "Worcester County", tax_model: "flat_state_taxable", rate_ppm: 22_500, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },

  // Oregon Metro SHS & Multnomah PFA (threshold surtaxes — $0 at $100K benchmark)
  { scope_type: "regional", state_ab: "OR", county_fips: "41051", place_key: "multnomah-metro", place_name: "Multnomah County (Metro SHS + PFA)", tax_model: "threshold_surtax", rate_ppm: 25_000, model_params: { singleThresholdCents: 12_500_000, mfjThresholdCents: 20_000_000 }, availability: "VERIFIED", source_reference: "City of Portland Revenue Division 2026 Metro SHS & Multnomah PFA", unavailability_reason: null },
  { scope_type: "regional", state_ab: "OR", county_fips: "41005", place_key: "clackamas-metro", place_name: "Clackamas County (Metro SHS)", tax_model: "threshold_surtax", rate_ppm: 10_000, model_params: { singleThresholdCents: 12_500_000, mfjThresholdCents: 20_000_000 }, availability: "VERIFIED", source_reference: "City of Portland Revenue Division 2026 Metro SHS", unavailability_reason: null },
  { scope_type: "regional", state_ab: "OR", county_fips: "41067", place_key: "washington-metro", place_name: "Washington County (Metro SHS)", tax_model: "threshold_surtax", rate_ppm: 10_000, model_params: { singleThresholdCents: 12_500_000, mfjThresholdCents: 20_000_000 }, availability: "VERIFIED", source_reference: "City of Portland Revenue Division 2026 Metro SHS", unavailability_reason: null },

  // Major verified municipal income-tax schedules (NY Yonkers, DE Wilmington, MO St. Louis & Kansas City)
  { scope_type: "city", state_ab: "NY", county_fips: "36119", place_key: "yonkers", place_name: "Yonkers", tax_model: "pct_of_state_tax", rate_ppm: 167_500, model_params: {}, availability: "VERIFIED", source_reference: "NYS Department of Taxation and Finance Form IT-201 (Yonkers Resident Surcharge 16.75%)", unavailability_reason: null },
  { scope_type: "city", state_ab: "DE", county_fips: "10003", place_key: "wilmington", place_name: "Wilmington", tax_model: "flat_gross", rate_ppm: 12_500, model_params: {}, availability: "VERIFIED", source_reference: "City of Wilmington Earned Income Tax Ordinance (1.25%)", unavailability_reason: null },
  { scope_type: "city", state_ab: "MO", county_fips: "29510", place_key: "st-louis", place_name: "St. Louis", tax_model: "flat_gross", rate_ppm: 10_000, model_params: {}, availability: "VERIFIED", source_reference: "City of St. Louis Collector of Revenue Earnings Tax (1.00%)", unavailability_reason: null },
  { scope_type: "city", state_ab: "MO", county_fips: "29095", place_key: "kansas-city", place_name: "Kansas City", tax_model: "flat_gross", rate_ppm: 10_000, model_params: {}, availability: "VERIFIED", source_reference: "City of Kansas City Revenue Division Earnings Tax (1.00%)", unavailability_reason: null },
];

async function main() {
  loadEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";

  if (!url.includes(DEV_PROJECT_REF) || !serviceKey) {
    throw new Error(
      `Safety abort: expected Supabase DEV (${DEV_PROJECT_REF}) and service role key.`,
    );
  }

  const dataDir = process.argv[2];
  if (!dataDir) {
    throw new Error("Usage: tsx loadDevSaltDatasets.ts <downloaded-salt-data-dir>");
  }

  const supabase = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Load US Census Gazetteer 2025 Counties
  const gazRaw = readFileSync(join(dataDir, "2025_Gaz_counties_national.txt"), "utf8");
  const gaz = parseCensusGazetteerCounties(gazRaw, "2025");
  const { data: gazCount, error: gazErr } = await supabase.rpc("import_census_gazetteer_counties", {
    p_gazetteer_vintage: gaz.gazetteerVintage,
    p_counties: gaz.counties,
  });
  if (gazErr) throw new Error(`Gazetteer import failed: ${gazErr.message}`);
  console.log(
    JSON.stringify({
      dataset: "census_gazetteer_counties",
      vintage: gaz.gazetteerVintage,
      importedRows: gazCount,
      excludedTerritories: gaz.excludedTerritories,
      sourceSha256: gaz.sourceSha256,
      canonicalSha256: gaz.canonicalSha256,
    }),
  );

  // 2. Load US Census ACS 5-Year Property Tax (2022, 2023, 2024 — latest 2024 published, prior archived)
  for (const acsEndYear of [2022, 2023, 2024]) {
    const b25090 = readFileSync(join(dataDir, `acsdt5y${acsEndYear}-b25090.dat`), "utf8");
    const b25082 = readFileSync(join(dataDir, `acsdt5y${acsEndYear}-b25082.dat`), "utf8");
    const payload = buildAcsPropertyTaxPayload({
      acsEndYear,
      b25090RawText: b25090,
      b25082RawText: b25082,
    });

    const { data: versionId, error: impErr } = await supabase.rpc("import_finance_salt_dataset", {
      p_dataset_domain: payload.datasetDomain,
      p_version_label: payload.versionLabel,
      p_period_label: payload.periodLabel,
      p_period_start_year: payload.periodStartYear,
      p_period_end_year: payload.periodEndYear,
      p_effective_start: null,
      p_effective_end: null,
      p_source_summary: payload.sourceSummary,
      p_source_sha256: payload.sourceSha256,
      p_canonical_sha256: payload.canonicalSha256,
      p_validation_report: payload.validationReport,
      p_imported_by_clerk_user_id: IMPORT_ACTOR,
      p_rows: payload.rows,
    });
    if (impErr) throw new Error(`ACS ${acsEndYear} import failed: ${impErr.message}`);

    const { error: pubErr } = await supabase.rpc("publish_finance_salt_dataset", {
      p_dataset_version_id: versionId,
      p_published_by_clerk_user_id: IMPORT_ACTOR,
    });
    if (pubErr) throw new Error(`ACS ${acsEndYear} publish failed: ${pubErr.message}`);

    console.log(
      JSON.stringify({
        dataset: payload.versionLabel,
        periodLabel: payload.periodLabel,
        versionId,
        validationReport: payload.validationReport,
        sourceSha256: payload.sourceSha256,
        canonicalSha256: payload.canonicalSha256,
      }),
    );
  }

  // 3. Load 51-Jurisdiction State Base Sales Tax Baseline (2026 Q4)
  const stateSalesRows = buildStateBaseSalesTaxRows(STATE_BASE_SALES_TAX_2026_PPM, "2026-10-01");
  const salesPayload = buildSalesTaxDatasetPayload({
    versionLabel: "sales-2026-q4-state-baseline",
    periodLabel: "2026 Q4",
    periodYear: 2026,
    effectiveStart: "2026-10-01",
    sourceSummary: "Authoritative 2026 51-Jurisdiction State Base Sales Tax Rates & Confirmed No-Local States",
    rawSourceDigestInput: JSON.stringify(STATE_BASE_SALES_TAX_2026_PPM),
    rows: stateSalesRows,
  });

  const { data: salesVersionId, error: salesImpErr } = await supabase.rpc("import_finance_salt_dataset", {
    p_dataset_domain: salesPayload.datasetDomain,
    p_version_label: salesPayload.versionLabel,
    p_period_label: salesPayload.periodLabel,
    p_period_start_year: salesPayload.periodStartYear,
    p_period_end_year: salesPayload.periodEndYear,
    p_effective_start: salesPayload.effectiveStart,
    p_effective_end: salesPayload.effectiveEnd,
    p_source_summary: salesPayload.sourceSummary,
    p_source_sha256: salesPayload.sourceSha256,
    p_canonical_sha256: salesPayload.canonicalSha256,
    p_validation_report: salesPayload.validationReport,
    p_imported_by_clerk_user_id: IMPORT_ACTOR,
    p_rows: salesPayload.rows,
  });
  if (salesImpErr) throw new Error(`Sales tax import failed: ${salesImpErr.message}`);

  const { error: salesPubErr } = await supabase.rpc("publish_finance_salt_dataset", {
    p_dataset_version_id: salesVersionId,
    p_published_by_clerk_user_id: IMPORT_ACTOR,
  });
  if (salesPubErr) throw new Error(`Sales tax publish failed: ${salesPubErr.message}`);

  console.log(
    JSON.stringify({
      dataset: salesPayload.versionLabel,
      periodLabel: salesPayload.periodLabel,
      versionId: salesVersionId,
      validationReport: salesPayload.validationReport,
      sourceSha256: salesPayload.sourceSha256,
      canonicalSha256: salesPayload.canonicalSha256,
    }),
  );

  // 4. Load Local Income Tax (34 Confirmed No-Local Jurisdictions + Verified Consolidated DOR Schedules)
  const localIncomePayload = buildLocalIncomeTaxDatasetPayload({
    versionLabel: "local-income-2026.1",
    taxYear: 2026,
    effectiveStart: "2026-01-01",
    sourceSummary: "34 Confirmed No-Local-Income-Tax Jurisdictions + 2026 Consolidated State DOR Schedules (MD, OR Metro, NY Yonkers, DE Wilmington, MO St. Louis/KC)",
    rawSourceDigestInput: JSON.stringify(VERIFIED_LOCAL_INCOME_2026_ROWS),
    verifiedAndUnavailableRows: VERIFIED_LOCAL_INCOME_2026_ROWS,
  });

  const { data: localIncVersionId, error: localIncImpErr } = await supabase.rpc("import_finance_salt_dataset", {
    p_dataset_domain: localIncomePayload.datasetDomain,
    p_version_label: localIncomePayload.versionLabel,
    p_period_label: localIncomePayload.periodLabel,
    p_period_start_year: localIncomePayload.periodStartYear,
    p_period_end_year: localIncomePayload.periodEndYear,
    p_effective_start: localIncomePayload.effectiveStart,
    p_effective_end: localIncomePayload.effectiveEnd,
    p_source_summary: localIncomePayload.sourceSummary,
    p_source_sha256: localIncomePayload.sourceSha256,
    p_canonical_sha256: localIncomePayload.canonicalSha256,
    p_validation_report: localIncomePayload.validationReport,
    p_imported_by_clerk_user_id: IMPORT_ACTOR,
    p_rows: localIncomePayload.rows,
  });
  if (localIncImpErr) throw new Error(`Local income tax import failed: ${localIncImpErr.message}`);

  const { error: localIncPubErr } = await supabase.rpc("publish_finance_salt_dataset", {
    p_dataset_version_id: localIncVersionId,
    p_published_by_clerk_user_id: IMPORT_ACTOR,
  });
  if (localIncPubErr) throw new Error(`Local income tax publish failed: ${localIncPubErr.message}`);

  console.log(
    JSON.stringify({
      dataset: localIncomePayload.versionLabel,
      periodLabel: localIncomePayload.periodLabel,
      versionId: localIncVersionId,
      validationReport: localIncomePayload.validationReport,
      sourceSha256: localIncomePayload.sourceSha256,
      canonicalSha256: localIncomePayload.canonicalSha256,
    }),
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
