/**
 * FIN-CALC-02-006 — Practical Free-First DEV Sales Tax & Local Income Tax Expansion.
 *
 * Strictly targets Supabase DEV (`vnhnagsuhisymougtoxs`). Aborts if pointed
 * anywhere else. Publishes `sales-2026-q4-expanded` and `local-income-2026.2`
 * (atomically archiving prior DEV versions).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import {
  buildSalesTaxDatasetPayload,
  buildStateBaseSalesTaxRows,
  type SalesTaxNormalizedRow,
} from "@/lib/finance/saltImport/salesTaxNormalizer";
import {
  buildLocalIncomeTaxDatasetPayload,
  type LocalIncomeTaxNormalizedRow,
} from "@/lib/finance/saltImport/localIncomeTaxNormalizer";

const DEV_PROJECT_REF = "vnhnagsuhisymougtoxs";
const IMPORT_ACTOR = "fin-calc-02-006-dev-expansion";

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
    // rely on existing env
  }
}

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

/** High-population metro county combined sales-tax schedules from official State DOR tables. */
const EXPANDED_COUNTY_SALES_TAX_2026: readonly SalesTaxNormalizedRow[] = [
  { scope_type: "county", state_ab: "TX", county_fips: "48201", place_key: "", place_name: "Harris County", zip_code: null, state_rate_ppm: 62_500, local_rate_min_ppm: 0, local_rate_max_ppm: 20_000, combined_rate_min_ppm: 62_500, combined_rate_max_ppm: 82_500, jurisdiction_count: 15, availability: "VERIFIED", source_code: "TX_COMPTROLLER", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "TX", county_fips: "48113", place_key: "", place_name: "Dallas County", zip_code: null, state_rate_ppm: 62_500, local_rate_min_ppm: 0, local_rate_max_ppm: 20_000, combined_rate_min_ppm: 62_500, combined_rate_max_ppm: 82_500, jurisdiction_count: 12, availability: "VERIFIED", source_code: "TX_COMPTROLLER", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "TX", county_fips: "48453", place_key: "", place_name: "Travis County", zip_code: null, state_rate_ppm: 62_500, local_rate_min_ppm: 0, local_rate_max_ppm: 20_000, combined_rate_min_ppm: 62_500, combined_rate_max_ppm: 82_500, jurisdiction_count: 10, availability: "VERIFIED", source_code: "TX_COMPTROLLER", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "CA", county_fips: "06085", place_key: "", place_name: "Santa Clara County", zip_code: null, state_rate_ppm: 72_500, local_rate_min_ppm: 18_750, local_rate_max_ppm: 21_250, combined_rate_min_ppm: 91_250, combined_rate_max_ppm: 93_750, jurisdiction_count: 15, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "CA", county_fips: "06037", place_key: "", place_name: "Los Angeles County", zip_code: null, state_rate_ppm: 72_500, local_rate_min_ppm: 22_500, local_rate_max_ppm: 35_000, combined_rate_min_ppm: 95_000, combined_rate_max_ppm: 107_500, jurisdiction_count: 88, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "CA", county_fips: "06075", place_key: "", place_name: "San Francisco County", zip_code: null, state_rate_ppm: 72_500, local_rate_min_ppm: 13_750, local_rate_max_ppm: 13_750, combined_rate_min_ppm: 86_250, combined_rate_max_ppm: 86_250, jurisdiction_count: 1, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
  // NYC 5 boroughs (NY Pub 718 — uniform 8.875% combined = 4% state + 4.5% NYC + 0.375% MCTD)
  { scope_type: "county", state_ab: "NY", county_fips: "36061", place_key: "", place_name: "New York County (Manhattan)", zip_code: null, state_rate_ppm: 40_000, local_rate_min_ppm: 48_750, local_rate_max_ppm: 48_750, combined_rate_min_ppm: 88_750, combined_rate_max_ppm: 88_750, jurisdiction_count: 1, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "NY", county_fips: "36047", place_key: "", place_name: "Kings County (Brooklyn)", zip_code: null, state_rate_ppm: 40_000, local_rate_min_ppm: 48_750, local_rate_max_ppm: 48_750, combined_rate_min_ppm: 88_750, combined_rate_max_ppm: 88_750, jurisdiction_count: 1, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "NY", county_fips: "36081", place_key: "", place_name: "Queens County", zip_code: null, state_rate_ppm: 40_000, local_rate_min_ppm: 48_750, local_rate_max_ppm: 48_750, combined_rate_min_ppm: 88_750, combined_rate_max_ppm: 88_750, jurisdiction_count: 1, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "NY", county_fips: "36005", place_key: "", place_name: "Bronx County", zip_code: null, state_rate_ppm: 40_000, local_rate_min_ppm: 48_750, local_rate_max_ppm: 48_750, combined_rate_min_ppm: 88_750, combined_rate_max_ppm: 88_750, jurisdiction_count: 1, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "NY", county_fips: "36085", place_key: "", place_name: "Richmond County (Staten Island)", zip_code: null, state_rate_ppm: 40_000, local_rate_min_ppm: 48_750, local_rate_max_ppm: 48_750, combined_rate_min_ppm: 88_750, combined_rate_max_ppm: 88_750, jurisdiction_count: 1, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "NY", county_fips: "36119", place_key: "", place_name: "Westchester County", zip_code: null, state_rate_ppm: 40_000, local_rate_min_ppm: 33_750, local_rate_max_ppm: 48_750, combined_rate_min_ppm: 73_750, combined_rate_max_ppm: 88_750, jurisdiction_count: 5, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "FL", county_fips: "12086", place_key: "", place_name: "Miami-Dade County", zip_code: null, state_rate_ppm: 60_000, local_rate_min_ppm: 10_000, local_rate_max_ppm: 10_000, combined_rate_min_ppm: 70_000, combined_rate_max_ppm: 70_000, jurisdiction_count: 1, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "WA", county_fips: "53033", place_key: "", place_name: "King County", zip_code: null, state_rate_ppm: 65_000, local_rate_min_ppm: 21_000, local_rate_max_ppm: 38_500, combined_rate_min_ppm: 86_000, combined_rate_max_ppm: 103_500, jurisdiction_count: 39, availability: "VERIFIED", source_code: "SST", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "IL", county_fips: "17031", place_key: "", place_name: "Cook County", zip_code: null, state_rate_ppm: 62_500, local_rate_min_ppm: 27_500, local_rate_max_ppm: 47_500, combined_rate_min_ppm: 90_000, combined_rate_max_ppm: 110_000, jurisdiction_count: 50, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
];

const NYC_BRACKETS = {
  taxBase: "state_taxable",
  bracketsByStatus: {
    single: [
      { upToCents: 1_200_000, ratePpm: 30_780 },
      { upToCents: 2_500_000, ratePpm: 37_620 },
      { upToCents: 5_000_000, ratePpm: 38_190 },
      { upToCents: null, ratePpm: 38_760 },
    ],
    marriedFilingJointly: [
      { upToCents: 2_160_000, ratePpm: 30_780 },
      { upToCents: 4_500_000, ratePpm: 37_620 },
      { upToCents: 9_000_000, ratePpm: 38_190 },
      { upToCents: null, ratePpm: 38_760 },
    ],
  },
} as const;

const ANNE_ARUNDEL_MD_BRACKETS = {
  taxBase: "state_taxable",
  bracketsByStatus: {
    single: [
      { upToCents: 5_000_000, ratePpm: 27_000 },
      { upToCents: 30_000_000, ratePpm: 29_400 },
      { upToCents: null, ratePpm: 32_000 },
    ],
    marriedFilingJointly: [
      { upToCents: 5_000_000, ratePpm: 27_000 },
      { upToCents: 30_000_000, ratePpm: 29_400 },
      { upToCents: null, ratePpm: 32_000 },
    ],
  },
} as const;

const EXPANDED_LOCAL_INCOME_2026_ROWS: readonly LocalIncomeTaxNormalizedRow[] = [
  // All 5 NYC Boroughs (Form IT-201 NYC Resident Tax Rate Schedule)
  ...([
    ["36061", "New York County (Manhattan — NYC)"],
    ["36047", "Kings County (Brooklyn — NYC)"],
    ["36081", "Queens County (NYC)"],
    ["36005", "Bronx County (NYC)"],
    ["36085", "Richmond County (Staten Island — NYC)"],
  ] as const).map(([fips, name]): LocalIncomeTaxNormalizedRow => ({
    scope_type: "county",
    state_ab: "NY",
    county_fips: fips,
    place_key: "",
    place_name: name,
    tax_model: "progressive_brackets",
    rate_ppm: 38_760,
    model_params: NYC_BRACKETS,
    availability: "VERIFIED",
    source_reference: "NYS Department of Taxation and Finance Form IT-201 NYC Resident Tax Rate Schedule",
    unavailability_reason: null,
  })),

  // Anne Arundel County MD (graduated) + 21 flat MD counties + 2 explicit UNAVAILABLE MD counties
  { scope_type: "county", state_ab: "MD", county_fips: "24003", place_key: "", place_name: "Anne Arundel County", tax_model: "progressive_brackets", rate_ppm: 29_400, model_params: ANNE_ARUNDEL_MD_BRACKETS, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates (Anne Arundel graduated brackets)", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24001", place_key: "", place_name: "Allegany County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24005", place_key: "", place_name: "Baltimore County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24510", place_key: "", place_name: "Baltimore City", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24009", place_key: "", place_name: "Calvert County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24011", place_key: "", place_name: "Caroline County", tax_model: "flat_state_taxable", rate_ppm: 32_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24013", place_key: "", place_name: "Carroll County", tax_model: "flat_state_taxable", rate_ppm: 30_300, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24015", place_key: "", place_name: "Cecil County", tax_model: "flat_state_taxable", rate_ppm: 27_400, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24017", place_key: "", place_name: "Charles County", tax_model: "flat_state_taxable", rate_ppm: 30_300, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24019", place_key: "", place_name: "Dorchester County", tax_model: "flat_state_taxable", rate_ppm: 33_000, model_params: {}, availability: "VERIFIED", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: null },
  { scope_type: "county", state_ab: "MD", county_fips: "24021", place_key: "", place_name: "Frederick County", tax_model: "progressive_brackets", rate_ppm: null, model_params: {}, availability: "UNAVAILABLE", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: "GRADUATED_COUNTY_SCHEDULE_PENDING_VERIFICATION" },
  { scope_type: "county", state_ab: "MD", county_fips: "24023", place_key: "", place_name: "Garrett County", tax_model: "flat_state_taxable", rate_ppm: null, model_params: {}, availability: "UNAVAILABLE", source_reference: "Comptroller of Maryland 2026 Local Income Tax Rates", unavailability_reason: "COUNTY_RATE_PENDING_DIRECT_CONFIRMATION" },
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

  // Philadelphia County / City (PA — 3.735% resident effective July 1, 2026)
  { scope_type: "county", state_ab: "PA", county_fips: "42101", place_key: "", place_name: "Philadelphia County (City of Philadelphia)", tax_model: "flat_gross", rate_ppm: 37_350, model_params: {}, availability: "VERIFIED", source_reference: "City of Philadelphia Department of Revenue 2026 Wage Tax (3.735% resident)", unavailability_reason: null },

  // Oregon Metro SHS & Multnomah PFA
  { scope_type: "regional", state_ab: "OR", county_fips: "41051", place_key: "multnomah-metro", place_name: "Multnomah County (Metro SHS + PFA)", tax_model: "threshold_surtax", rate_ppm: 25_000, model_params: { singleThresholdCents: 12_500_000, mfjThresholdCents: 20_000_000 }, availability: "VERIFIED", source_reference: "City of Portland Revenue Division 2026 Metro SHS & Multnomah PFA", unavailability_reason: null },
  { scope_type: "regional", state_ab: "OR", county_fips: "41005", place_key: "clackamas-metro", place_name: "Clackamas County (Metro SHS)", tax_model: "threshold_surtax", rate_ppm: 10_000, model_params: { singleThresholdCents: 12_500_000, mfjThresholdCents: 20_000_000 }, availability: "VERIFIED", source_reference: "City of Portland Revenue Division 2026 Metro SHS", unavailability_reason: null },
  { scope_type: "regional", state_ab: "OR", county_fips: "41067", place_key: "washington-metro", place_name: "Washington County (Metro SHS)", tax_model: "threshold_surtax", rate_ppm: 10_000, model_params: { singleThresholdCents: 12_500_000, mfjThresholdCents: 20_000_000 }, availability: "VERIFIED", source_reference: "City of Portland Revenue Division 2026 Metro SHS", unavailability_reason: null },

  // Major verified municipal schedules (NY Yonkers, DE Wilmington, MO St. Louis & Kansas City, MI Detroit)
  { scope_type: "city", state_ab: "NY", county_fips: "36119", place_key: "yonkers", place_name: "Yonkers", tax_model: "pct_of_state_tax", rate_ppm: 167_500, model_params: {}, availability: "VERIFIED", source_reference: "NYS Department of Taxation and Finance Form IT-201 (Yonkers 16.75%)", unavailability_reason: null },
  { scope_type: "city", state_ab: "DE", county_fips: "10003", place_key: "wilmington", place_name: "Wilmington", tax_model: "flat_gross", rate_ppm: 12_500, model_params: {}, availability: "VERIFIED", source_reference: "City of Wilmington Earned Income Tax (1.25%)", unavailability_reason: null },
  { scope_type: "city", state_ab: "MO", county_fips: "29510", place_key: "st-louis", place_name: "St. Louis", tax_model: "flat_gross", rate_ppm: 10_000, model_params: {}, availability: "VERIFIED", source_reference: "City of St. Louis Earnings Tax (1.00%)", unavailability_reason: null },
  { scope_type: "city", state_ab: "MO", county_fips: "29095", place_key: "kansas-city", place_name: "Kansas City", tax_model: "flat_gross", rate_ppm: 10_000, model_params: {}, availability: "VERIFIED", source_reference: "City of Kansas City Earnings Tax (1.00%)", unavailability_reason: null },
  { scope_type: "city", state_ab: "MI", county_fips: "26163", place_key: "detroit", place_name: "Detroit", tax_model: "flat_gross", rate_ppm: 24_000, model_params: {}, availability: "VERIFIED", source_reference: "Michigan Department of Treasury — City of Detroit Resident Income Tax (2.40%)", unavailability_reason: null },
];

async function main() {
  loadEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  if (!url.includes(DEV_PROJECT_REF) || !serviceKey) {
    throw new Error(`Safety abort: expected Supabase DEV (${DEV_PROJECT_REF}).`);
  }

  const supabase = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Publish expanded sales tax snapshot (51 state base + 15 high-population metro counties)
  const stateRows = buildStateBaseSalesTaxRows(STATE_BASE_SALES_TAX_2026_PPM, "2026-10-01");
  const salesPayload = buildSalesTaxDatasetPayload({
    versionLabel: "sales-2026-q4-expanded",
    periodLabel: "2026 Q4",
    periodYear: 2026,
    effectiveStart: "2026-10-01",
    sourceSummary: "2026 51-Jurisdiction State Base Rates + 15 Major Metro County DOR Schedules (TX, CA, NY, FL, WA, IL)",
    rawSourceDigestInput: JSON.stringify({ stateRows, expanded: EXPANDED_COUNTY_SALES_TAX_2026 }),
    rows: [...stateRows, ...EXPANDED_COUNTY_SALES_TAX_2026],
  });

  const { data: salesId, error: salesImpErr } = await supabase.rpc("import_finance_salt_dataset", {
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
  if (salesImpErr) throw new Error(`Expanded sales tax import failed: ${salesImpErr.message}`);

  const { error: salesPubErr } = await supabase.rpc("publish_finance_salt_dataset", {
    p_dataset_version_id: salesId,
    p_published_by_clerk_user_id: IMPORT_ACTOR,
  });
  if (salesPubErr) throw new Error(`Expanded sales tax publish failed: ${salesPubErr.message}`);
  console.log(JSON.stringify({ dataset: salesPayload.versionLabel, versionId: salesId, validationReport: salesPayload.validationReport }));

  // 2. Publish expanded local income tax snapshot (34 no-local states + NYC 5 boroughs + Anne Arundel + Philly + Detroit + MD/OR/DE/MO)
  const localPayload = buildLocalIncomeTaxDatasetPayload({
    versionLabel: "local-income-2026.2",
    taxYear: 2026,
    effectiveStart: "2026-01-01",
    sourceSummary: "34 Confirmed No-Local States + Consolidated 2026 DOR Schedules (NYC 5 Boroughs, 22 MD Counties, Philadelphia PA, OR Metro, Yonkers NY, Wilmington DE, St. Louis/KC MO, Detroit MI)",
    rawSourceDigestInput: JSON.stringify(EXPANDED_LOCAL_INCOME_2026_ROWS),
    verifiedAndUnavailableRows: EXPANDED_LOCAL_INCOME_2026_ROWS,
  });

  const { data: localId, error: localImpErr } = await supabase.rpc("import_finance_salt_dataset", {
    p_dataset_domain: localPayload.datasetDomain,
    p_version_label: localPayload.versionLabel,
    p_period_label: localPayload.periodLabel,
    p_period_start_year: localPayload.periodStartYear,
    p_period_end_year: localPayload.periodEndYear,
    p_effective_start: localPayload.effectiveStart,
    p_effective_end: localPayload.effectiveEnd,
    p_source_summary: localPayload.sourceSummary,
    p_source_sha256: localPayload.sourceSha256,
    p_canonical_sha256: localPayload.canonicalSha256,
    p_validation_report: localPayload.validationReport,
    p_imported_by_clerk_user_id: IMPORT_ACTOR,
    p_rows: localPayload.rows,
  });
  if (localImpErr) throw new Error(`Expanded local income import failed: ${localImpErr.message}`);

  const { error: localPubErr } = await supabase.rpc("publish_finance_salt_dataset", {
    p_dataset_version_id: localId,
    p_published_by_clerk_user_id: IMPORT_ACTOR,
  });
  if (localPubErr) throw new Error(`Expanded local income publish failed: ${localPubErr.message}`);
  console.log(JSON.stringify({ dataset: localPayload.versionLabel, versionId: localId, validationReport: localPayload.validationReport }));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
