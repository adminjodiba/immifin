/**
 * Free-First Sales Tax Normalizer (FIN-CALC-02-004).
 *
 * Supports:
 * 1. Canonical 51-jurisdiction state base sales-tax baseline (including 5 states
 *    at 0% and confirmed single-rate / no-local states marked `NOT_APPLICABLE`).
 * 2. Standardized SSUTA Chapter 5 Streamlined Sales Tax (SST) Rate & Boundary
 *    CSV parsing with deterministic 5-digit ZIP min–max aggregation (Founder
 *    Decision H4 — never fabricates a single average for multi-jurisdiction ZIPs).
 * 3. Normalized Texas Comptroller & non-SST State DOR bulk record ingestion.
 */

import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import {
  canonicalJsonSha256,
  parseDecimalRateToPpm,
  sha256Hex,
} from "@/lib/finance/saltImport/canonicalHash";
import { STATE_FIPS_TO_ABBR } from "@/lib/finance/saltImport/censusAcsPropertyTax";

/** 24 Streamlined Sales Tax (SST) member states (23 Full + TN Associate). */
export const SST_MEMBER_STATES: readonly StateOrDistrictCode[] = [
  "AR", "GA", "IN", "IA", "KS", "KY", "MI", "MN",
  "NE", "NV", "NJ", "NC", "ND", "OH", "OK", "RI",
  "SD", "TN", "UT", "VT", "WA", "WV", "WI", "WY",
] as const;

/** States with 0% state sales tax (note: AK permits local sales taxes). */
export const NO_STATE_SALES_TAX_STATES: readonly StateOrDistrictCode[] = [
  "AK", "DE", "MT", "NH", "OR",
] as const;

/** States confirmed to have NO general local sales tax (`local = NOT_APPLICABLE`). */
export const NO_LOCAL_SALES_TAX_STATES: readonly StateOrDistrictCode[] = [
  "CT", "DE", "DC", "IN", "KY", "ME", "MD", "MA", "MI", "MT", "NH", "NJ", "OR", "RI",
] as const;

const NO_LOCAL_SALES_TAX_SET = new Set<string>(NO_LOCAL_SALES_TAX_STATES);
const NO_STATE_SALES_TAX_SET = new Set<string>(NO_STATE_SALES_TAX_STATES);

export type SalesTaxSourceCode =
  | "SST"
  | "TX_COMPTROLLER"
  | "STATE_DOR"
  | "STATUTE_NO_LOCAL"
  | "STATUTE_NO_SALES_TAX";

export type SalesTaxNormalizedRow = Readonly<{
  scope_type: "state" | "county" | "city" | "zip_summary";
  state_ab: StateOrDistrictCode;
  county_fips: string | null;
  place_key: string;
  place_name: string | null;
  zip_code: string | null;
  state_rate_ppm: number;
  local_rate_min_ppm: number | null;
  local_rate_max_ppm: number | null;
  combined_rate_min_ppm: number | null;
  combined_rate_max_ppm: number | null;
  jurisdiction_count: number;
  availability: "VERIFIED" | "NOT_APPLICABLE" | "UNAVAILABLE";
  source_code: SalesTaxSourceCode;
  effective_date: string;
  unavailability_reason: string | null;
}>;

export type SstRateRecord = Readonly<{
  stateAb: StateOrDistrictCode;
  jurisdictionType: string;
  jurisdictionCode: string;
  generalRatePpm: number;
  beginDate: string;
  endDate: string;
}>;

export type SstBoundaryRecord = Readonly<{
  stateAb: StateOrDistrictCode;
  zipCode: string;
  countyFips: string | null;
  compositeJurisdictionCode: string;
}>;

export type SalesTaxDatasetPayload = Readonly<{
  datasetDomain: "sales_tax";
  versionLabel: string;
  periodLabel: string;
  periodStartYear: number;
  periodEndYear: number;
  effectiveStart: string;
  effectiveEnd: string | null;
  sourceSummary: string;
  sourceSha256: string;
  canonicalSha256: string;
  rows: readonly SalesTaxNormalizedRow[];
  validationReport: Readonly<{
    totalRows: number;
    stateRows: number;
    countyRows: number;
    cityRows: number;
    zipSummaryRows: number;
    multiJurisdictionZipCount: number;
    unavailableRows: number;
  }>;
}>;

/**
 * Parses an SSUTA Ch. 5 SST Rate CSV file (headerless or with header).
 * Expected minimal column order per SSUTA Ch. 5 Rate Table Data Matrix:
 *   0: State FIPS (2-digit)
 *   1: Jurisdiction Type (X12 1721, e.g. '00' State, '01' County, '45' Composite)
 *   2: Jurisdiction FIPS / SER Code
 *   3: General Tax Rate Intrastate (decimal, e.g. 0.0650)
 *   4: General Tax Rate Interstate (ignored if same)
 *   5: Food/Drug Rate (optional)
 *   6: Begin Date (YYYYMMDD)
 *   7: End Date (YYYYMMDD)
 */
export function parseSstRateCsv(rawCsv: string, asOfYyyymmdd: string): SstRateRecord[] {
  const lines = rawCsv
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const records: SstRateRecord[] = [];
  for (const line of lines) {
    const cols = line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    if (cols.length < 8) continue;
    const stateFips = cols[0].padStart(2, "0");
    const stateAb = STATE_FIPS_TO_ABBR[stateFips];
    if (!stateAb) continue; // skips header row or unsupported territories

    const beginDate = cols[6];
    const endDate = cols[7];
    if (!/^\d{8}$/.test(beginDate) || !/^\d{8}$/.test(endDate)) continue;
    if (asOfYyyymmdd < beginDate || asOfYyyymmdd > endDate) continue;

    records.push({
      stateAb,
      jurisdictionType: cols[1],
      jurisdictionCode: cols[2],
      generalRatePpm: parseDecimalRateToPpm(cols[3], "decimal"),
      beginDate,
      endDate,
    });
  }

  return records;
}

/**
 * Aggregates SST boundary + rate records into deterministic 5-digit ZIP min–max
 * combined sales-tax summary rows (Founder Decision H4).
 *
 * When a 5-digit ZIP maps to multiple taxing jurisdictions with different rates,
 * `combined_rate_min_ppm` and `combined_rate_max_ppm` capture the exact range
 * and `jurisdiction_count` records the distinct jurisdiction count.
 */
export function aggregateZipSalesTaxRanges(input: Readonly<{
  stateAb: StateOrDistrictCode;
  stateRatePpm: number;
  effectiveDate: string;
  sourceCode: "SST" | "TX_COMPTROLLER" | "STATE_DOR";
  zipJurisdictionRates: readonly Readonly<{
    zipCode: string;
    countyFips: string | null;
    jurisdictionCode: string;
    combinedRatePpm: number;
  }>[];
}>): SalesTaxNormalizedRow[] {
  type Bucket = {
    zipCode: string;
    countyFips: string | null;
    jurisdictions: Set<string>;
    minCombined: number;
    maxCombined: number;
  };

  const buckets = new Map<string, Bucket>();

  for (const entry of input.zipJurisdictionRates) {
    if (!/^[0-9]{5}$/.test(entry.zipCode)) continue;
    const countyKey = entry.countyFips && /^[0-9]{5}$/.test(entry.countyFips) ? entry.countyFips : "";
    const key = `${entry.zipCode}|${countyKey}`;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        zipCode: entry.zipCode,
        countyFips: countyKey || null,
        jurisdictions: new Set([entry.jurisdictionCode]),
        minCombined: entry.combinedRatePpm,
        maxCombined: entry.combinedRatePpm,
      });
    } else {
      existing.jurisdictions.add(entry.jurisdictionCode);
      if (entry.combinedRatePpm < existing.minCombined) {
        existing.minCombined = entry.combinedRatePpm;
      }
      if (entry.combinedRatePpm > existing.maxCombined) {
        existing.maxCombined = entry.combinedRatePpm;
      }
    }
  }

  return Array.from(buckets.values())
    .sort(
      (a, b) =>
        a.zipCode.localeCompare(b.zipCode) ||
        (a.countyFips ?? "").localeCompare(b.countyFips ?? ""),
    )
    .map((bucket) => {
      const localMin = Math.max(0, bucket.minCombined - input.stateRatePpm);
      const localMax = Math.max(0, bucket.maxCombined - input.stateRatePpm);
      return {
        scope_type: "zip_summary",
        state_ab: input.stateAb,
        county_fips: bucket.countyFips,
        place_key: "",
        place_name: null,
        zip_code: bucket.zipCode,
        state_rate_ppm: input.stateRatePpm,
        local_rate_min_ppm: localMin,
        local_rate_max_ppm: localMax,
        combined_rate_min_ppm: bucket.minCombined,
        combined_rate_max_ppm: bucket.maxCombined,
        jurisdiction_count: bucket.jurisdictions.size,
        availability: "VERIFIED",
        source_code: input.sourceCode,
        effective_date: input.effectiveDate,
        unavailability_reason: null,
      };
    });
}

/**
 * Builds canonical state-level baseline rows for all provided state base rates,
 * cleanly marking no-sales-tax states (`STATUTE_NO_SALES_TAX`) and confirmed
 * no-local-sales-tax states (`NOT_APPLICABLE` / `STATUTE_NO_LOCAL`).
 */
export function buildStateBaseSalesTaxRows(
  stateBaseRatesPpm: Readonly<Partial<Record<StateOrDistrictCode, number>>>,
  effectiveDate: string,
): SalesTaxNormalizedRow[] {
  const rows: SalesTaxNormalizedRow[] = [];
  const entries = Object.entries(stateBaseRatesPpm) as Array<[StateOrDistrictCode, number]>;
  entries.sort(([a], [b]) => a.localeCompare(b));

  for (const [stateAb, stateRatePpm] of entries) {
    const noStateTax = NO_STATE_SALES_TAX_SET.has(stateAb);
    const noLocalTax = NO_LOCAL_SALES_TAX_SET.has(stateAb);

    if (noStateTax && noLocalTax) {
      rows.push({
        scope_type: "state",
        state_ab: stateAb,
        county_fips: null,
        place_key: "",
        place_name: null,
        zip_code: null,
        state_rate_ppm: 0,
        local_rate_min_ppm: 0,
        local_rate_max_ppm: 0,
        combined_rate_min_ppm: 0,
        combined_rate_max_ppm: 0,
        jurisdiction_count: 1,
        availability: "NOT_APPLICABLE",
        source_code: "STATUTE_NO_SALES_TAX",
        effective_date: effectiveDate,
        unavailability_reason: null,
      });
    } else if (noLocalTax) {
      rows.push({
        scope_type: "state",
        state_ab: stateAb,
        county_fips: null,
        place_key: "",
        place_name: null,
        zip_code: null,
        state_rate_ppm: stateRatePpm,
        local_rate_min_ppm: 0,
        local_rate_max_ppm: 0,
        combined_rate_min_ppm: stateRatePpm,
        combined_rate_max_ppm: stateRatePpm,
        jurisdiction_count: 1,
        availability: "VERIFIED",
        source_code: "STATUTE_NO_LOCAL",
        effective_date: effectiveDate,
        unavailability_reason: null,
      });
    } else {
      rows.push({
        scope_type: "state",
        state_ab: stateAb,
        county_fips: null,
        place_key: "",
        place_name: null,
        zip_code: null,
        state_rate_ppm: stateRatePpm,
        local_rate_min_ppm: null,
        local_rate_max_ppm: null,
        combined_rate_min_ppm: null,
        combined_rate_max_ppm: null,
        jurisdiction_count: 1,
        availability: "VERIFIED",
        source_code: "STATE_DOR",
        effective_date: effectiveDate,
        unavailability_reason: null,
      });
    }
  }

  return rows;
}

export function buildSalesTaxDatasetPayload(input: Readonly<{
  versionLabel: string;
  periodLabel: string;
  periodYear: number;
  effectiveStart: string;
  effectiveEnd?: string | null;
  sourceSummary: string;
  rawSourceDigestInput: string;
  rows: readonly SalesTaxNormalizedRow[];
}>): SalesTaxDatasetPayload {
  let stateRows = 0;
  let countyRows = 0;
  let cityRows = 0;
  let zipSummaryRows = 0;
  let multiJurisdictionZipCount = 0;
  let unavailableRows = 0;

  for (const row of input.rows) {
    if (row.scope_type === "state") stateRows += 1;
    else if (row.scope_type === "county") countyRows += 1;
    else if (row.scope_type === "city") cityRows += 1;
    else if (row.scope_type === "zip_summary") {
      zipSummaryRows += 1;
      if (
        row.jurisdiction_count > 1 ||
        (row.combined_rate_min_ppm !== null &&
          row.combined_rate_max_ppm !== null &&
          row.combined_rate_min_ppm !== row.combined_rate_max_ppm)
      ) {
        multiJurisdictionZipCount += 1;
      }
    }
    if (row.availability === "UNAVAILABLE") {
      unavailableRows += 1;
    }
  }

  return {
    datasetDomain: "sales_tax",
    versionLabel: input.versionLabel.trim(),
    periodLabel: input.periodLabel.trim(),
    periodStartYear: input.periodYear,
    periodEndYear: input.periodYear,
    effectiveStart: input.effectiveStart,
    effectiveEnd: input.effectiveEnd ?? null,
    sourceSummary: input.sourceSummary.trim(),
    sourceSha256: sha256Hex(input.rawSourceDigestInput),
    canonicalSha256: canonicalJsonSha256(input.rows),
    rows: input.rows,
    validationReport: {
      totalRows: input.rows.length,
      stateRows,
      countyRows,
      cityRows,
      zipSummaryRows,
      multiJurisdictionZipCount,
      unavailableRows,
    },
  };
}
