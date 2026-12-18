/**
 * US Census ACS 5-Year County Effective Property-Tax Normalizer (FIN-CALC-02-004).
 *
 * Parses keyless bulk table-based summary files from `www2.census.gov`:
 * - `B25090`: Aggregate Real Estate Taxes Paid (Dollars)
 * - `B25082`: Aggregate Value (Dollars) for Owner-Occupied Housing Units
 *
 * Methodology (Founder Decision H1):
 *   effective_rate_ppm = round((B25090_E001 / B25082_E001) * 1_000_000)
 * Avoids `B25103` median top-coding bias. Suppressed/sentinel Census values
 * (`-666666666`, `-888888888`, `-999999999`, null, or <= 0) ALWAYS fail closed
 * to `availability = 'UNAVAILABLE'` with `effective_rate_ppm = null`.
 */

import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import {
  canonicalJsonSha256,
  computeRatePpm,
  sha256Hex,
} from "@/lib/finance/saltImport/canonicalHash";

/** Maps 2-digit Census State FIPS codes to 51 supported US state/DC postal codes. */
export const STATE_FIPS_TO_ABBR: Readonly<Record<string, StateOrDistrictCode>> = {
  "01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA",
  "08": "CO", "09": "CT", "10": "DE", "11": "DC", "12": "FL",
  "13": "GA", "15": "HI", "16": "ID", "17": "IL", "18": "IN",
  "19": "IA", "20": "KS", "21": "KY", "22": "LA", "23": "ME",
  "24": "MD", "25": "MA", "26": "MI", "27": "MN", "28": "MS",
  "29": "MO", "30": "MT", "31": "NE", "32": "NV", "33": "NH",
  "34": "NJ", "35": "NM", "36": "NY", "37": "NC", "38": "ND",
  "39": "OH", "40": "OK", "41": "OR", "42": "PA", "44": "RI",
  "45": "SC", "46": "SD", "47": "TN", "48": "TX", "49": "UT",
  "50": "VT", "51": "VA", "53": "WA", "54": "WV", "55": "WI",
  "56": "WY",
};

const CENSUS_SENTINEL_STRINGS = new Set([
  "",
  ".",
  "-",
  "-666666666",
  "-888888888",
  "-999999999",
  "-222222222",
  "-333333333",
  "-555555555",
]);

export type AcsPropertyTaxRow = Readonly<{
  county_fips: string;
  state_ab: StateOrDistrictCode;
  acs_start_year: number;
  acs_end_year: number;
  aggregate_taxes_paid_dollars: number | null;
  aggregate_home_value_dollars: number | null;
  effective_rate_ppm: number | null;
  availability: "VERIFIED" | "UNAVAILABLE";
  unavailability_reason: string | null;
  source_table: "ACS5_B25090_B25082";
}>;

export type AcsPropertyTaxDatasetPayload = Readonly<{
  datasetDomain: "property_tax_acs";
  versionLabel: string;
  periodLabel: string;
  periodStartYear: number;
  periodEndYear: number;
  sourceSummary: string;
  sourceSha256: string;
  canonicalSha256: string;
  rows: readonly AcsPropertyTaxRow[];
  validationReport: Readonly<{
    totalCounties: number;
    verifiedCount: number;
    unavailableCount: number;
    suppressedOrMissingCount: number;
    excludedTerritoryCount: number;
  }>;
}>;

function parseCensusAggregateColumn(
  rawText: string,
  estimateColumnName: string,
): { values: Map<string, number | null>; excludedTerritoryCount: number } {
  const normalized = rawText.replace(/^\uFEFF/, "");
  const lines = normalized.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error(`ACS table ${estimateColumnName} file has no data rows`);
  }

  const headers = lines[0].split("|").map((h) => h.trim().toUpperCase());
  const geoIdx = headers.indexOf("GEO_ID");
  const estIdx = headers.indexOf(estimateColumnName.toUpperCase());
  if (geoIdx === -1 || estIdx === -1) {
    throw new Error(`ACS table header missing GEO_ID or ${estimateColumnName}`);
  }

  const values = new Map<string, number | null>();
  let excludedTerritoryCount = 0;

  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split("|");
    const geoId = (cols[geoIdx] ?? "").trim();
    // County-level ACS summary level is strictly 050: "0500000US{5-digit-county-FIPS}"
    if (!geoId.startsWith("0500000US") || geoId.length !== 14) {
      continue;
    }

    const countyFips = geoId.slice(9);
    if (!/^[0-9]{5}$/.test(countyFips)) {
      continue;
    }

    const stateFips = countyFips.slice(0, 2);
    if (!STATE_FIPS_TO_ABBR[stateFips]) {
      excludedTerritoryCount += 1;
      continue;
    }

    const rawVal = (cols[estIdx] ?? "").trim();
    if (CENSUS_SENTINEL_STRINGS.has(rawVal)) {
      values.set(countyFips, null);
      continue;
    }

    const parsed = Number(rawVal);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      values.set(countyFips, null);
      continue;
    }

    values.set(countyFips, parsed);
  }

  return { values, excludedTerritoryCount };
}

/**
 * Builds an immutable ACS 5-year county effective property-tax payload from
 * raw `acsdt5yYYYY-b25090.dat` and `acsdt5yYYYY-b25082.dat` text contents.
 */
export function buildAcsPropertyTaxPayload(input: Readonly<{
  acsEndYear: number;
  b25090RawText: string;
  b25082RawText: string;
}>): AcsPropertyTaxDatasetPayload {
  const acsEndYear = input.acsEndYear;
  if (!Number.isInteger(acsEndYear) || acsEndYear < 2009 || acsEndYear > 2100) {
    throw new RangeError(`Invalid ACS 5-year end year: ${acsEndYear}`);
  }
  const acsStartYear = acsEndYear - 4;

  const taxesParsed = parseCensusAggregateColumn(input.b25090RawText, "B25090_E001");
  const valuesParsed = parseCensusAggregateColumn(input.b25082RawText, "B25082_E001");

  const allCountyFips = Array.from(
    new Set([...taxesParsed.values.keys(), ...valuesParsed.values.keys()]),
  ).sort((a, b) => a.localeCompare(b));

  const rows: AcsPropertyTaxRow[] = [];
  let verifiedCount = 0;
  let unavailableCount = 0;

  for (const countyFips of allCountyFips) {
    const stateAb = STATE_FIPS_TO_ABBR[countyFips.slice(0, 2)];
    if (!stateAb) continue;

    const taxesPaid = taxesParsed.values.get(countyFips) ?? null;
    const homeValue = valuesParsed.values.get(countyFips) ?? null;

    if (taxesPaid === null || homeValue === null || homeValue <= 0) {
      unavailableCount += 1;
      rows.push({
        county_fips: countyFips,
        state_ab: stateAb,
        acs_start_year: acsStartYear,
        acs_end_year: acsEndYear,
        aggregate_taxes_paid_dollars: taxesPaid,
        aggregate_home_value_dollars: homeValue,
        effective_rate_ppm: null,
        availability: "UNAVAILABLE",
        unavailability_reason: "CENSUS_ACS_SUPPRESSED_OR_MISSING",
        source_table: "ACS5_B25090_B25082",
      });
      continue;
    }

    let ratePpm: number;
    try {
      ratePpm = computeRatePpm(BigInt(taxesPaid), BigInt(homeValue));
    } catch {
      unavailableCount += 1;
      rows.push({
        county_fips: countyFips,
        state_ab: stateAb,
        acs_start_year: acsStartYear,
        acs_end_year: acsEndYear,
        aggregate_taxes_paid_dollars: taxesPaid,
        aggregate_home_value_dollars: homeValue,
        effective_rate_ppm: null,
        availability: "UNAVAILABLE",
        unavailability_reason: "CENSUS_ACS_RATE_OUT_OF_BOUNDS",
        source_table: "ACS5_B25090_B25082",
      });
      continue;
    }

    verifiedCount += 1;
    rows.push({
      county_fips: countyFips,
      state_ab: stateAb,
      acs_start_year: acsStartYear,
      acs_end_year: acsEndYear,
      aggregate_taxes_paid_dollars: taxesPaid,
      aggregate_home_value_dollars: homeValue,
      effective_rate_ppm: ratePpm,
      availability: "VERIFIED",
      unavailability_reason: null,
      source_table: "ACS5_B25090_B25082",
    });
  }

  const combinedSourceHash = sha256Hex(
    `${sha256Hex(input.b25090RawText)}:${sha256Hex(input.b25082RawText)}`,
  );

  return {
    datasetDomain: "property_tax_acs",
    versionLabel: `acs-5yr-${acsEndYear}`,
    periodLabel: `${acsStartYear}–${acsEndYear} ACS 5-Year`,
    periodStartYear: acsStartYear,
    periodEndYear: acsEndYear,
    sourceSummary: `US Census Bureau ACS 5-Year Summary Files B25090 & B25082 (${acsStartYear}–${acsEndYear})`,
    sourceSha256: combinedSourceHash,
    canonicalSha256: canonicalJsonSha256(rows),
    rows,
    validationReport: {
      totalCounties: rows.length,
      verifiedCount,
      unavailableCount,
      suppressedOrMissingCount: unavailableCount,
      excludedTerritoryCount: Math.max(
        taxesParsed.excludedTerritoryCount,
        valuesParsed.excludedTerritoryCount,
      ),
    },
  };
}

// -----------------------------------------------------------------------------
// FIN-CALC-02-008 — Nationwide ACS 5-Year ZCTA (ZIP-Area) Property Tax Normalizer
// Reuses the exact same keyless bulk B25090 & B25082 .dat files from www2.census.gov.
// -----------------------------------------------------------------------------

export const ZCTA_MIN_HOME_VALUE_AGGREGATE_USD = 1_000_000;
export const ZCTA_MIN_TAXES_PAID_AGGREGATE_USD = 5_000;
export const ZCTA_MAX_RELATIVE_MOE = 0.35;
export const ZCTA_MAX_EFFECTIVE_RATE_PPM = 60_000; // 6.00%

export type AcsZctaPropertyTaxRow = Readonly<{
  zcta5: string;
  acs_start_year: number;
  acs_end_year: number;
  aggregate_taxes_paid_dollars: number | null;
  aggregate_taxes_moe_dollars: number | null;
  aggregate_home_value_dollars: number | null;
  aggregate_home_value_moe_dollars: number | null;
  effective_rate_ppm: number | null;
  availability: "VERIFIED" | "UNAVAILABLE";
  unavailability_reason: string | null;
  source_table: "ACS5_ZCTA_B25090_B25082";
}>;

export type AcsZctaPropertyTaxDatasetPayload = Readonly<{
  datasetDomain: "property_tax_acs_zcta";
  versionLabel: string;
  periodLabel: string;
  periodStartYear: number;
  periodEndYear: number;
  sourceSummary: string;
  sourceSha256: string;
  canonicalSha256: string;
  rows: readonly AcsZctaPropertyTaxRow[];
  validationReport: Readonly<{
    totalZctas: number;
    verifiedCount: number;
    unavailableCount: number;
    suppressedOrMissingCount: number;
    lowSampleAggregateCount: number;
    highMoeCount: number;
    outOfRangeRateCount: number;
  }>;
}>;

function parseCensusOptionalInt(raw: string | undefined): number | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || CENSUS_SENTINEL_STRINGS.has(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return null;
  return parsed;
}

function parseCensusZctaAggregateAndMoe(
  rawText: string,
  estimateColumnName: string,
  moeColumnName: string,
): Map<string, { estimate: number | null; moe: number | null }> {
  const normalized = rawText.replace(/^\uFEFF/, "");
  const lines = normalized.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error(`ACS table ${estimateColumnName} file has no data rows`);
  }

  const headers = lines[0].split("|").map((h) => h.trim().toUpperCase());
  const geoIdx = headers.indexOf("GEO_ID");
  const estIdx = headers.indexOf(estimateColumnName.toUpperCase());
  const moeIdx = headers.indexOf(moeColumnName.toUpperCase());
  if (geoIdx === -1 || estIdx === -1 || moeIdx === -1) {
    throw new Error(
      `ACS table header missing GEO_ID, ${estimateColumnName}, or ${moeColumnName}`,
    );
  }

  const values = new Map<string, { estimate: number | null; moe: number | null }>();

  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split("|");
    const geoId = (cols[geoIdx] ?? "").trim();
    // ZCTA summary level 860: "860Z200US{5-digit}" (2020+ vintage) or "8600000US{5-digit}"
    let zcta5: string | null = null;
    if (geoId.startsWith("860Z200US") && geoId.length === 14) {
      zcta5 = geoId.slice(9);
    } else if (geoId.startsWith("8600000US") && geoId.length === 14) {
      zcta5 = geoId.slice(9);
    }
    if (!zcta5 || !/^[0-9]{5}$/.test(zcta5)) {
      continue;
    }

    const estimateRaw = parseCensusOptionalInt(cols[estIdx]);
    const estimate = estimateRaw !== null && estimateRaw > 0 ? estimateRaw : null;
    const moe = parseCensusOptionalInt(cols[moeIdx]);
    values.set(zcta5, { estimate, moe });
  }

  return values;
}

/**
 * Normalizes nationwide U.S. Census ACS 5-Year ZCTA rows from bulk `B25090`
 * and `B25082` summary files with fail-closed data-quality validation
 * (suppression, minimum housing/tax sample thresholds, 90% MOE ratio <= 35%,
 * and plausible effective-rate bounds).
 */
export function buildAcsZctaPropertyTaxPayload(input: Readonly<{
  acsEndYear: number;
  b25090RawText: string;
  b25082RawText: string;
}>): AcsZctaPropertyTaxDatasetPayload {
  const acsEndYear = input.acsEndYear;
  const acsStartYear = acsEndYear - 4;

  const taxesMap = parseCensusZctaAggregateAndMoe(
    input.b25090RawText,
    "B25090_E001",
    "B25090_M001",
  );
  const valuesMap = parseCensusZctaAggregateAndMoe(
    input.b25082RawText,
    "B25082_E001",
    "B25082_M001",
  );

  const allZctas = Array.from(new Set([...taxesMap.keys(), ...valuesMap.keys()])).sort();
  const rows: AcsZctaPropertyTaxRow[] = [];

  let verifiedCount = 0;
  let suppressedOrMissingCount = 0;
  let lowSampleAggregateCount = 0;
  let highMoeCount = 0;
  let outOfRangeRateCount = 0;

  for (const zcta5 of allZctas) {
    const taxRec = taxesMap.get(zcta5) ?? { estimate: null, moe: null };
    const valRec = valuesMap.get(zcta5) ?? { estimate: null, moe: null };
    const taxesPaid = taxRec.estimate;
    const homeValue = valRec.estimate;

    if (taxesPaid === null || homeValue === null || homeValue <= 0 || taxesPaid <= 0) {
      suppressedOrMissingCount += 1;
      rows.push({
        zcta5,
        acs_start_year: acsStartYear,
        acs_end_year: acsEndYear,
        aggregate_taxes_paid_dollars: taxesPaid,
        aggregate_taxes_moe_dollars: taxRec.moe,
        aggregate_home_value_dollars: homeValue,
        aggregate_home_value_moe_dollars: valRec.moe,
        effective_rate_ppm: null,
        availability: "UNAVAILABLE",
        unavailability_reason: "CENSUS_SUPPRESSED_OR_MISSING",
        source_table: "ACS5_ZCTA_B25090_B25082",
      });
      continue;
    }

    if (
      homeValue < ZCTA_MIN_HOME_VALUE_AGGREGATE_USD ||
      taxesPaid < ZCTA_MIN_TAXES_PAID_AGGREGATE_USD
    ) {
      lowSampleAggregateCount += 1;
      rows.push({
        zcta5,
        acs_start_year: acsStartYear,
        acs_end_year: acsEndYear,
        aggregate_taxes_paid_dollars: taxesPaid,
        aggregate_taxes_moe_dollars: taxRec.moe,
        aggregate_home_value_dollars: homeValue,
        aggregate_home_value_moe_dollars: valRec.moe,
        effective_rate_ppm: null,
        availability: "UNAVAILABLE",
        unavailability_reason: "LOW_SAMPLE_AGGREGATE",
        source_table: "ACS5_ZCTA_B25090_B25082",
      });
      continue;
    }

    const taxRelMoe = taxRec.moe !== null ? taxRec.moe / taxesPaid : null;
    const valRelMoe = valRec.moe !== null ? valRec.moe / homeValue : null;
    if (
      (taxRelMoe !== null && taxRelMoe > ZCTA_MAX_RELATIVE_MOE) ||
      (valRelMoe !== null && valRelMoe > ZCTA_MAX_RELATIVE_MOE)
    ) {
      highMoeCount += 1;
      rows.push({
        zcta5,
        acs_start_year: acsStartYear,
        acs_end_year: acsEndYear,
        aggregate_taxes_paid_dollars: taxesPaid,
        aggregate_taxes_moe_dollars: taxRec.moe,
        aggregate_home_value_dollars: homeValue,
        aggregate_home_value_moe_dollars: valRec.moe,
        effective_rate_ppm: null,
        availability: "UNAVAILABLE",
        unavailability_reason: "HIGH_MARGIN_OF_ERROR",
        source_table: "ACS5_ZCTA_B25090_B25082",
      });
      continue;
    }

    let ratePpm: number;
    try {
      ratePpm = computeRatePpm(BigInt(taxesPaid), BigInt(homeValue));
    } catch {
      outOfRangeRateCount += 1;
      rows.push({
        zcta5,
        acs_start_year: acsStartYear,
        acs_end_year: acsEndYear,
        aggregate_taxes_paid_dollars: taxesPaid,
        aggregate_taxes_moe_dollars: taxRec.moe,
        aggregate_home_value_dollars: homeValue,
        aggregate_home_value_moe_dollars: valRec.moe,
        effective_rate_ppm: null,
        availability: "UNAVAILABLE",
        unavailability_reason: "OUT_OF_RANGE_RATE",
        source_table: "ACS5_ZCTA_B25090_B25082",
      });
      continue;
    }

    if (ratePpm > ZCTA_MAX_EFFECTIVE_RATE_PPM) {
      outOfRangeRateCount += 1;
      rows.push({
        zcta5,
        acs_start_year: acsStartYear,
        acs_end_year: acsEndYear,
        aggregate_taxes_paid_dollars: taxesPaid,
        aggregate_taxes_moe_dollars: taxRec.moe,
        aggregate_home_value_dollars: homeValue,
        aggregate_home_value_moe_dollars: valRec.moe,
        effective_rate_ppm: null,
        availability: "UNAVAILABLE",
        unavailability_reason: "OUT_OF_RANGE_RATE",
        source_table: "ACS5_ZCTA_B25090_B25082",
      });
      continue;
    }

    verifiedCount += 1;
    rows.push({
      zcta5,
      acs_start_year: acsStartYear,
      acs_end_year: acsEndYear,
      aggregate_taxes_paid_dollars: taxesPaid,
      aggregate_taxes_moe_dollars: taxRec.moe,
      aggregate_home_value_dollars: homeValue,
      aggregate_home_value_moe_dollars: valRec.moe,
      effective_rate_ppm: ratePpm,
      availability: "VERIFIED",
      unavailability_reason: null,
      source_table: "ACS5_ZCTA_B25090_B25082",
    });
  }

  const unavailableCount =
    suppressedOrMissingCount + lowSampleAggregateCount + highMoeCount + outOfRangeRateCount;
  const combinedSourceHash = sha256Hex(
    `${sha256Hex(input.b25090RawText)}:${sha256Hex(input.b25082RawText)}`,
  );

  return {
    datasetDomain: "property_tax_acs_zcta",
    versionLabel: `acs-zcta-5yr-${acsEndYear}`,
    periodLabel: `${acsStartYear}–${acsEndYear} ACS 5-Year`,
    periodStartYear: acsStartYear,
    periodEndYear: acsEndYear,
    sourceSummary: `US Census Bureau ACS 5-Year ZCTA Summary Files B25090 & B25082 (${acsStartYear}–${acsEndYear})`,
    sourceSha256: combinedSourceHash,
    canonicalSha256: canonicalJsonSha256(rows),
    rows,
    validationReport: {
      totalZctas: rows.length,
      verifiedCount,
      unavailableCount,
      suppressedOrMissingCount,
      lowSampleAggregateCount,
      highMoeCount,
      outOfRangeRateCount,
    },
  };
}
