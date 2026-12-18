/**
 * Free-First Local Income Tax Normalizer (FIN-CALC-02-004).
 *
 * Explicitly distinguishes:
 * 1. Confirmed absence of local individual wage income taxes (`NOT_APPLICABLE`,
 *    `tax_model = 'none'`, `rate_ppm = 0`) across 34 confirmed no-local states.
 * 2. Verified consolidated state DOR local-income schedules (`VERIFIED`).
 * 3. Unmodeled or geographically ambiguous jurisdictions (`UNAVAILABLE`,
 *    `rate_ppm = null` — NEVER coerced to 0).
 */

import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import { canonicalJsonSha256, sha256Hex } from "@/lib/finance/saltImport/canonicalHash";

/**
 * 34 U.S. states + DC (35 jurisdictions) confirmed to have NO sub-state
 * local individual wage/earned-income tax (CA excluded from auto-none due to
 * San Francisco local payroll tax; remaining 16 states have local income/wage/
 * occupational/school-district taxes: AL, CO, DE, IN, IA, KS, KY, MD, MI, MO,
 * NJ, NY, OH, OR, PA, WV).
 */
export const CONFIRMED_NO_LOCAL_INCOME_TAX_JURISDICTIONS: readonly StateOrDistrictCode[] = [
  "AK", "AZ", "AR", "CT", "DC", "FL", "GA", "HI", "ID", "IL",
  "LA", "ME", "MA", "MN", "MS", "MT", "NE", "NV", "NH", "NM",
  "NC", "ND", "OK", "RI", "SC", "SD", "TN", "TX", "UT", "VT",
  "VA", "WA", "WI", "WY",
] as const;

export type LocalIncomeTaxModel =
  | "none"
  | "flat_gross"
  | "flat_state_taxable"
  | "pct_of_state_tax"
  | "progressive_brackets"
  | "flat_dollar_fee"
  | "threshold_surtax";

export type LocalIncomeTaxNormalizedRow = Readonly<{
  scope_type: "state_none" | "county" | "city" | "school_district" | "regional";
  state_ab: StateOrDistrictCode;
  county_fips: string | null;
  place_key: string;
  place_name: string | null;
  tax_model: LocalIncomeTaxModel;
  rate_ppm: number | null;
  model_params: Readonly<Record<string, unknown>>;
  availability: "VERIFIED" | "NOT_APPLICABLE" | "UNAVAILABLE";
  source_reference: string;
  unavailability_reason: string | null;
}>;

export type LocalIncomeTaxDatasetPayload = Readonly<{
  datasetDomain: "local_income_tax";
  versionLabel: string;
  periodLabel: string;
  periodStartYear: number;
  periodEndYear: number;
  effectiveStart: string;
  effectiveEnd: string | null;
  sourceSummary: string;
  sourceSha256: string;
  canonicalSha256: string;
  rows: readonly LocalIncomeTaxNormalizedRow[];
  validationReport: Readonly<{
    totalRows: number;
    confirmedNoLocalStateCount: number;
    verifiedScheduleCount: number;
    unavailableRowCount: number;
  }>;
}>;

/**
 * Generates canonical `NOT_APPLICABLE` rows for all 34 confirmed no-local-income-tax
 * jurisdictions so Calculator #2 distinguishes confirmed `$0` from `UNAVAILABLE`.
 */
export function buildConfirmedNoLocalIncomeTaxRows(
  taxYear: number,
): LocalIncomeTaxNormalizedRow[] {
  return CONFIRMED_NO_LOCAL_INCOME_TAX_JURISDICTIONS.map((stateAb) => ({
    scope_type: "state_none",
    state_ab: stateAb,
    county_fips: null,
    place_key: "",
    place_name: null,
    tax_model: "none",
    rate_ppm: 0,
    model_params: {},
    availability: "NOT_APPLICABLE",
    source_reference: `IMMIFIN ${taxYear} Statutory Verification — No Sub-State Individual Wage Income Tax`,
    unavailability_reason: null,
  }));
}

/**
 * Validates and builds an immutable Local Income Tax dataset payload, enforcing
 * fail-closed invariants (no `UNAVAILABLE` row may carry a numeric rate, and
 * no `NOT_APPLICABLE` row may carry a non-zero rate).
 */
export function buildLocalIncomeTaxDatasetPayload(input: Readonly<{
  versionLabel: string;
  taxYear: number;
  effectiveStart: string;
  effectiveEnd?: string | null;
  sourceSummary: string;
  rawSourceDigestInput: string;
  verifiedAndUnavailableRows: readonly LocalIncomeTaxNormalizedRow[];
}>): LocalIncomeTaxDatasetPayload {
  const noLocalRows = buildConfirmedNoLocalIncomeTaxRows(input.taxYear);
  const allRows: LocalIncomeTaxNormalizedRow[] = [
    ...noLocalRows,
    ...input.verifiedAndUnavailableRows,
  ];

  let confirmedNoLocalStateCount = 0;
  let verifiedScheduleCount = 0;
  let unavailableRowCount = 0;

  for (const row of allRows) {
    if (row.availability === "UNAVAILABLE") {
      if (row.rate_ppm !== null) {
        throw new Error(
          `UNAVAILABLE local income tax row for ${row.state_ab} must have rate_ppm = null`,
        );
      }
      unavailableRowCount += 1;
    } else if (row.availability === "NOT_APPLICABLE") {
      if (row.tax_model !== "none" || (row.rate_ppm ?? 0) !== 0) {
        throw new Error(
          `NOT_APPLICABLE local income tax row for ${row.state_ab} must use tax_model='none' and rate_ppm=0`,
        );
      }
      if (row.scope_type === "state_none") {
        confirmedNoLocalStateCount += 1;
      }
    } else {
      verifiedScheduleCount += 1;
    }
  }

  return {
    datasetDomain: "local_income_tax",
    versionLabel: input.versionLabel.trim(),
    periodLabel: `Tax Year ${input.taxYear}`,
    periodStartYear: input.taxYear,
    periodEndYear: input.taxYear,
    effectiveStart: input.effectiveStart,
    effectiveEnd: input.effectiveEnd ?? null,
    sourceSummary: input.sourceSummary.trim(),
    sourceSha256: sha256Hex(input.rawSourceDigestInput),
    canonicalSha256: canonicalJsonSha256(allRows),
    rows: allRows,
    validationReport: {
      totalRows: allRows.length,
      confirmedNoLocalStateCount,
      verifiedScheduleCount,
      unavailableRowCount,
    },
  };
}
