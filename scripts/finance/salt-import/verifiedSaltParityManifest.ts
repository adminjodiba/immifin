/**
 * FIN-CALC-02-RELEASE — Verified DEV SALT Dataset Parity Manifest & Canonical Static Payloads.
 *
 * Captures the exact verified DEV (`vnhnagsuhisymougtoxs`) dataset versions,
 * row counts, source SHA-256 digests, and canonical SHA-256 digests for
 * Calculator #2 (State & Local Tax) so target-environment ingestion verifies
 * bit-for-bit parity before and after execution.
 */

import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import type { SalesTaxNormalizedRow } from "@/lib/finance/saltImport/salesTaxNormalizer";
import type { LocalIncomeTaxNormalizedRow } from "@/lib/finance/saltImport/localIncomeTaxNormalizer";

export const DEV_PROJECT_REF = "vnhnagsuhisymougtoxs";

export const EXPECTED_GAZETTEER_PARITY = {
  gazetteerVintage: "2025",
  countyCount: 3_144,
  stateCount: 51,
} as const;

export type ExpectedSaltDatasetVersion = Readonly<{
  datasetDomain:
    | "property_tax_acs"
    | "property_tax_acs_zcta"
    | "sales_tax"
    | "local_income_tax";
  versionLabel: string;
  periodLabel: string;
  expectedFinalStatus: "published" | "archived";
  rowCount: number;
  sourceSha256: string;
  canonicalSha256: string;
}>;

/**
 * Exact verified DEV dataset manifest for target parity (8 dataset versions:
 * 4 published + 4 archived ACS historical vintages).
 *
 * Superseded DEV-only drafts (`sales-2026-q4-state-baseline`, `local-income-2026.1`)
 * are intentionally omitted because runtime queries only read the active published
 * `sales_tax` and `local_income_tax` versions, while `property_tax_acs` and
 * `property_tax_acs_zcta` use all 3 chronological vintages (2022 -> 2023 -> 2024)
 * for Pro/Power 3-year historical trends.
 */
export const EXPECTED_SALT_VERSIONS: readonly ExpectedSaltDatasetVersion[] = [
  // 1. ACS 5-Year County Property Tax (chronological: 2022 -> 2023 -> 2024)
  {
    datasetDomain: "property_tax_acs",
    versionLabel: "acs-5yr-2022",
    periodLabel: "2018–2022 ACS 5-Year",
    expectedFinalStatus: "archived",
    rowCount: 3_142,
    sourceSha256: "88abd114a789f1246e1a048b8d26a8fafd6028b3e7c95ee733b3b00337da31b9",
    canonicalSha256: "c00a944dc8c95d537aad9ce64fc28890389e0b0af7f691c1a49cf2de9d9b0139",
  },
  {
    datasetDomain: "property_tax_acs",
    versionLabel: "acs-5yr-2023",
    periodLabel: "2019–2023 ACS 5-Year",
    expectedFinalStatus: "archived",
    rowCount: 3_142,
    sourceSha256: "95ab1a8e43f64b928709a68faf62ee2b6781d50354186cdbcb055264865e4f77",
    canonicalSha256: "b513c7efd7e125f62d764e96023975760fd029f6f4a693df947eb33a4888b8d8",
  },
  {
    datasetDomain: "property_tax_acs",
    versionLabel: "acs-5yr-2024",
    periodLabel: "2020–2024 ACS 5-Year",
    expectedFinalStatus: "published",
    rowCount: 3_142,
    sourceSha256: "2c8ff94bdad772e9ee01f951982f231fbb43ca83f45debbae1e65f0926ffbb1c",
    canonicalSha256: "d6faf952f6852b70b961b4c529b2748097c7db93ed8a63750313d6d4fbc34da6",
  },
  // 2. ACS 5-Year ZCTA Property Tax (chronological: 2022 -> 2023 -> 2024)
  {
    datasetDomain: "property_tax_acs_zcta",
    versionLabel: "acs-zcta-5yr-2022",
    periodLabel: "2018–2022 ACS 5-Year",
    expectedFinalStatus: "archived",
    rowCount: 31_134,
    sourceSha256: "88abd114a789f1246e1a048b8d26a8fafd6028b3e7c95ee733b3b00337da31b9",
    canonicalSha256: "8bf58e2adfe5091100230fa8890b2b2fdbbfcb3dc39ae2957132c2301768e3ec",
  },
  {
    datasetDomain: "property_tax_acs_zcta",
    versionLabel: "acs-zcta-5yr-2023",
    periodLabel: "2019–2023 ACS 5-Year",
    expectedFinalStatus: "archived",
    rowCount: 31_111,
    sourceSha256: "95ab1a8e43f64b928709a68faf62ee2b6781d50354186cdbcb055264865e4f77",
    canonicalSha256: "9b1512bb7ec6d9034788924e79513ddc8bc1b287cda7248ce9d029e7e4b76e3c",
  },
  {
    datasetDomain: "property_tax_acs_zcta",
    versionLabel: "acs-zcta-5yr-2024",
    periodLabel: "2020–2024 ACS 5-Year",
    expectedFinalStatus: "published",
    rowCount: 31_118,
    sourceSha256: "2c8ff94bdad772e9ee01f951982f231fbb43ca83f45debbae1e65f0926ffbb1c",
    canonicalSha256: "3af6045c4cd0987ab45de0426dd3f84e35c3112f01129268c4331b306ef0e971",
  },
  // 3. Expanded Sales Tax (51 state base + 15 metro counties)
  {
    datasetDomain: "sales_tax",
    versionLabel: "sales-2026-q4-expanded",
    periodLabel: "2026 Q4",
    expectedFinalStatus: "published",
    rowCount: 66,
    sourceSha256: "73b71a5d5a1759a76f7e3beb03d679841500a62eb005518b27671fc24a46bb03",
    canonicalSha256: "26536f739e3fd9b85a3166f505f26d8e8bf9cd59e8d161ea7c0d452a1308d5d9",
  },
  // 4. Expanded Local Income Tax (34 no-local states + 36 verified + 2 explicit UNAVAILABLE)
  {
    datasetDomain: "local_income_tax",
    versionLabel: "local-income-2026.2",
    periodLabel: "Tax Year 2026",
    expectedFinalStatus: "published",
    rowCount: 72,
    sourceSha256: "7caa05f48ed320a3f5755c43783ec99a6a29ccf486599d309018a94acad39d40",
    canonicalSha256: "a92dbae3d3a621d026128b8239ad52d6e075c108a2d8a503df0a9570f75b56d5",
  },
];

export function getExpectedVersion(
  datasetDomain: ExpectedSaltDatasetVersion["datasetDomain"],
  versionLabel: string,
): ExpectedSaltDatasetVersion {
  const match = EXPECTED_SALT_VERSIONS.find(
    (entry) => entry.datasetDomain === datasetDomain && entry.versionLabel === versionLabel,
  );
  if (!match) {
    throw new Error(`Unexpected dataset version not in parity manifest: ${datasetDomain}/${versionLabel}`);
  }
  return match;
}

/** Authoritative 2026 statutory state base sales-tax rates (ppm: 62500 = 6.250%). */
export const STATE_BASE_SALES_TAX_2026_PPM: Readonly<Record<StateOrDistrictCode, number>> = {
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
export const EXPANDED_COUNTY_SALES_TAX_2026: readonly SalesTaxNormalizedRow[] = [
  { scope_type: "county", state_ab: "TX", county_fips: "48201", place_key: "", place_name: "Harris County", zip_code: null, state_rate_ppm: 62_500, local_rate_min_ppm: 0, local_rate_max_ppm: 20_000, combined_rate_min_ppm: 62_500, combined_rate_max_ppm: 82_500, jurisdiction_count: 15, availability: "VERIFIED", source_code: "TX_COMPTROLLER", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "TX", county_fips: "48113", place_key: "", place_name: "Dallas County", zip_code: null, state_rate_ppm: 62_500, local_rate_min_ppm: 0, local_rate_max_ppm: 20_000, combined_rate_min_ppm: 62_500, combined_rate_max_ppm: 82_500, jurisdiction_count: 12, availability: "VERIFIED", source_code: "TX_COMPTROLLER", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "TX", county_fips: "48453", place_key: "", place_name: "Travis County", zip_code: null, state_rate_ppm: 62_500, local_rate_min_ppm: 0, local_rate_max_ppm: 20_000, combined_rate_min_ppm: 62_500, combined_rate_max_ppm: 82_500, jurisdiction_count: 10, availability: "VERIFIED", source_code: "TX_COMPTROLLER", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "CA", county_fips: "06085", place_key: "", place_name: "Santa Clara County", zip_code: null, state_rate_ppm: 72_500, local_rate_min_ppm: 18_750, local_rate_max_ppm: 21_250, combined_rate_min_ppm: 91_250, combined_rate_max_ppm: 93_750, jurisdiction_count: 15, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "CA", county_fips: "06037", place_key: "", place_name: "Los Angeles County", zip_code: null, state_rate_ppm: 72_500, local_rate_min_ppm: 22_500, local_rate_max_ppm: 35_000, combined_rate_min_ppm: 95_000, combined_rate_max_ppm: 107_500, jurisdiction_count: 88, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
  { scope_type: "county", state_ab: "CA", county_fips: "06075", place_key: "", place_name: "San Francisco County", zip_code: null, state_rate_ppm: 72_500, local_rate_min_ppm: 13_750, local_rate_max_ppm: 13_750, combined_rate_min_ppm: 86_250, combined_rate_max_ppm: 86_250, jurisdiction_count: 1, availability: "VERIFIED", source_code: "STATE_DOR", effective_date: "2026-10-01", unavailability_reason: null },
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

/** Exact verified 2026 expanded local income-tax schedules (`local-income-2026.2`). */
export const EXPANDED_LOCAL_INCOME_2026_ROWS: readonly LocalIncomeTaxNormalizedRow[] = [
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
  { scope_type: "county", state_ab: "PA", county_fips: "42101", place_key: "", place_name: "Philadelphia County (City of Philadelphia)", tax_model: "flat_gross", rate_ppm: 37_350, model_params: {}, availability: "VERIFIED", source_reference: "City of Philadelphia Department of Revenue 2026 Wage Tax (3.735% resident)", unavailability_reason: null },
  { scope_type: "regional", state_ab: "OR", county_fips: "41051", place_key: "multnomah-metro", place_name: "Multnomah County (Metro SHS + PFA)", tax_model: "threshold_surtax", rate_ppm: 25_000, model_params: { singleThresholdCents: 12_500_000, mfjThresholdCents: 20_000_000 }, availability: "VERIFIED", source_reference: "City of Portland Revenue Division 2026 Metro SHS & Multnomah PFA", unavailability_reason: null },
  { scope_type: "regional", state_ab: "OR", county_fips: "41005", place_key: "clackamas-metro", place_name: "Clackamas County (Metro SHS)", tax_model: "threshold_surtax", rate_ppm: 10_000, model_params: { singleThresholdCents: 12_500_000, mfjThresholdCents: 20_000_000 }, availability: "VERIFIED", source_reference: "City of Portland Revenue Division 2026 Metro SHS", unavailability_reason: null },
  { scope_type: "regional", state_ab: "OR", county_fips: "41067", place_key: "washington-metro", place_name: "Washington County (Metro SHS)", tax_model: "threshold_surtax", rate_ppm: 10_000, model_params: { singleThresholdCents: 12_500_000, mfjThresholdCents: 20_000_000 }, availability: "VERIFIED", source_reference: "City of Portland Revenue Division 2026 Metro SHS", unavailability_reason: null },
  { scope_type: "city", state_ab: "NY", county_fips: "36119", place_key: "yonkers", place_name: "Yonkers", tax_model: "pct_of_state_tax", rate_ppm: 167_500, model_params: {}, availability: "VERIFIED", source_reference: "NYS Department of Taxation and Finance Form IT-201 (Yonkers 16.75%)", unavailability_reason: null },
  { scope_type: "city", state_ab: "DE", county_fips: "10003", place_key: "wilmington", place_name: "Wilmington", tax_model: "flat_gross", rate_ppm: 12_500, model_params: {}, availability: "VERIFIED", source_reference: "City of Wilmington Earned Income Tax (1.25%)", unavailability_reason: null },
  { scope_type: "city", state_ab: "MO", county_fips: "29510", place_key: "st-louis", place_name: "St. Louis", tax_model: "flat_gross", rate_ppm: 10_000, model_params: {}, availability: "VERIFIED", source_reference: "City of St. Louis Earnings Tax (1.00%)", unavailability_reason: null },
  { scope_type: "city", state_ab: "MO", county_fips: "29095", place_key: "kansas-city", place_name: "Kansas City", tax_model: "flat_gross", rate_ppm: 10_000, model_params: {}, availability: "VERIFIED", source_reference: "City of Kansas City Earnings Tax (1.00%)", unavailability_reason: null },
  { scope_type: "city", state_ab: "MI", county_fips: "26163", place_key: "detroit", place_name: "Detroit", tax_model: "flat_gross", rate_ppm: 24_000, model_params: {}, availability: "VERIFIED", source_reference: "Michigan Department of Treasury — City of Detroit Resident Income Tax (2.40%)", unavailability_reason: null },
];
