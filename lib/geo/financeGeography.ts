/**
 * Finance-independent geographic resolution (FIN-CALC-02-004).
 *
 * Reuses IMMIFIN's shared HUD-USPS ZIP-to-County crosswalk (`zip_crosswalk_versions`,
 * `zip_county_crosswalk`) and Census Gazetteer county names (`county_fips_names`)
 * WITHOUT coupling Finance calculators to H-1B OFLC wage datasets.
 */

import { normalizeCountyFips } from "@/lib/h1b/geo/normalizeCountyFips";
import { normalizeWorksiteZip } from "@/lib/h1b/geo/normalizeWorksiteZip";
import {
  US_STATE_AND_DC_CODES,
  type StateOrDistrictCode,
} from "@/lib/finance/taxEngine2026/contracts";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const US_STATE_AND_DC_SET = new Set<string>(US_STATE_AND_DC_CODES);

export const FINANCE_GEOGRAPHY_REASON = {
  AUTO_SINGLE_COUNTY: "AUTO_SINGLE_COUNTY",
  AUTO_SELECTED_COUNTY: "AUTO_SELECTED_COUNTY",
  CHOICE_MULTIPLE_COUNTIES: "CHOICE_MULTIPLE_COUNTIES",
  INVALID_ZIP: "INVALID_ZIP",
  INVALID_COUNTY_FIPS: "INVALID_COUNTY_FIPS",
  INVALID_COUNTY_FOR_ZIP: "INVALID_COUNTY_FOR_ZIP",
  UNAVAILABLE_HUD_INACTIVE: "UNAVAILABLE_HUD_INACTIVE",
  UNAVAILABLE_NO_HUD_ZIP: "UNAVAILABLE_NO_HUD_ZIP",
  UNAVAILABLE_NO_SUPPORTED_COUNTY: "UNAVAILABLE_NO_SUPPORTED_COUNTY",
} as const;

export type FinanceGeographyReasonCode =
  (typeof FINANCE_GEOGRAPHY_REASON)[keyof typeof FINANCE_GEOGRAPHY_REASON];

export type FinanceGeographyOutcome = "AUTO" | "CHOICE_REQUIRED" | "UNAVAILABLE";

export type FinanceCountyRecord = Readonly<{
  countyFips: string;
  stateAb: StateOrDistrictCode;
  countyName: string;
}>;

export type FinanceHudZipRow = Readonly<{
  countyFips: string;
  prefCity: string | null;
  prefState: string | null;
}>;

export type FinanceGeographyProvenance = Readonly<{
  hudCrosswalkVersionId: string | null;
  hudYear: number | null;
  hudQuarter: number | null;
  gazetteerVintage: string | null;
  zipNormalized: string;
}>;

export type FinanceZipResolution = Readonly<{
  outcome: FinanceGeographyOutcome;
  reasonCode: FinanceGeographyReasonCode;
  zipRaw: string;
  zipNormalized: string;
  resolvedCounty: FinanceCountyRecord | null;
  choiceOptions: readonly FinanceCountyRecord[];
  unmappedCountyFips: readonly string[];
  postalPrefCity: string | null;
  provenance: FinanceGeographyProvenance;
}>;

export type EvaluateFinanceZipInput = Readonly<{
  zip: unknown;
  selectedCountyFips?: unknown;
  hudVersion: Readonly<{
    id: string;
    hudYear: number;
    hudQuarter: number;
    gazetteerVintage: string | null;
  }> | null;
  hudRows: readonly FinanceHudZipRow[];
  countyLookup: ReadonlyMap<string, FinanceCountyRecord>;
}>;

export function isSupportedFinanceStateCode(value: string): value is StateOrDistrictCode {
  return US_STATE_AND_DC_SET.has(value.trim().toUpperCase());
}

function emptyProvenance(
  zipNormalized: string,
  hudVersion: EvaluateFinanceZipInput["hudVersion"],
): FinanceGeographyProvenance {
  return {
    hudCrosswalkVersionId: hudVersion?.id ?? null,
    hudYear: hudVersion?.hudYear ?? null,
    hudQuarter: hudVersion?.hudQuarter ?? null,
    gazetteerVintage: hudVersion?.gazetteerVintage ?? null,
    zipNormalized,
  };
}

function unavailableResult(
  zipRaw: string,
  zipNormalized: string,
  reasonCode: FinanceGeographyReasonCode,
  hudVersion: EvaluateFinanceZipInput["hudVersion"],
  unmappedCountyFips: readonly string[] = [],
): FinanceZipResolution {
  return {
    outcome: "UNAVAILABLE",
    reasonCode,
    zipRaw,
    zipNormalized,
    resolvedCounty: null,
    choiceOptions: [],
    unmappedCountyFips,
    postalPrefCity: null,
    provenance: emptyProvenance(zipNormalized, hudVersion),
  };
}

/**
 * Pure deterministic ZIP -> County resolution for Finance Calculator #2.
 * Never infers county from non-authoritative HUD ratios; multi-county ZIPs
 * deterministically require explicit county selection (`CHOICE_REQUIRED`).
 */
export function evaluateFinanceZipResolution(
  input: EvaluateFinanceZipInput,
): FinanceZipResolution {
  const zipRaw = typeof input.zip === "string" ? input.zip : "";
  const zip = normalizeWorksiteZip(input.zip);
  if (!zip.ok) {
    return unavailableResult(zipRaw, "", FINANCE_GEOGRAPHY_REASON.INVALID_ZIP, input.hudVersion);
  }

  const countyInput = normalizeCountyFips(input.selectedCountyFips);
  if (!countyInput.ok) {
    return unavailableResult(
      zipRaw,
      zip.zipNormalized,
      FINANCE_GEOGRAPHY_REASON.INVALID_COUNTY_FIPS,
      input.hudVersion,
    );
  }

  if (!input.hudVersion) {
    return unavailableResult(
      zipRaw,
      zip.zipNormalized,
      FINANCE_GEOGRAPHY_REASON.UNAVAILABLE_HUD_INACTIVE,
      null,
    );
  }

  if (input.hudRows.length === 0) {
    return unavailableResult(
      zipRaw,
      zip.zipNormalized,
      FINANCE_GEOGRAPHY_REASON.UNAVAILABLE_NO_HUD_ZIP,
      input.hudVersion,
    );
  }

  const seenFips = new Set<string>();
  const matchedCounties: FinanceCountyRecord[] = [];
  const unmappedCountyFips: string[] = [];
  let postalPrefCity: string | null = null;

  for (const row of input.hudRows) {
    if (!postalPrefCity && row.prefCity && row.prefCity.trim().length > 0) {
      postalPrefCity = row.prefCity.trim();
    }
    if (seenFips.has(row.countyFips)) {
      continue;
    }
    seenFips.add(row.countyFips);

    const countyRecord = input.countyLookup.get(row.countyFips);
    if (countyRecord && isSupportedFinanceStateCode(countyRecord.stateAb)) {
      matchedCounties.push(countyRecord);
    } else {
      unmappedCountyFips.push(row.countyFips);
    }
  }

  matchedCounties.sort(
    (a, b) =>
      a.stateAb.localeCompare(b.stateAb) ||
      a.countyName.localeCompare(b.countyName) ||
      a.countyFips.localeCompare(b.countyFips),
  );
  unmappedCountyFips.sort((a, b) => a.localeCompare(b));

  if (matchedCounties.length === 0) {
    return unavailableResult(
      zipRaw,
      zip.zipNormalized,
      FINANCE_GEOGRAPHY_REASON.UNAVAILABLE_NO_SUPPORTED_COUNTY,
      input.hudVersion,
      unmappedCountyFips,
    );
  }

  if (!countyInput.omitted) {
    const selected = matchedCounties.find((c) => c.countyFips === countyInput.countyFips);
    if (!selected) {
      return unavailableResult(
        zipRaw,
        zip.zipNormalized,
        FINANCE_GEOGRAPHY_REASON.INVALID_COUNTY_FOR_ZIP,
        input.hudVersion,
        unmappedCountyFips,
      );
    }

    return {
      outcome: "AUTO",
      reasonCode: FINANCE_GEOGRAPHY_REASON.AUTO_SELECTED_COUNTY,
      zipRaw,
      zipNormalized: zip.zipNormalized,
      resolvedCounty: selected,
      choiceOptions: matchedCounties.length > 1 ? matchedCounties : [],
      unmappedCountyFips,
      postalPrefCity,
      provenance: emptyProvenance(zip.zipNormalized, input.hudVersion),
    };
  }

  if (matchedCounties.length === 1) {
    return {
      outcome: "AUTO",
      reasonCode: FINANCE_GEOGRAPHY_REASON.AUTO_SINGLE_COUNTY,
      zipRaw,
      zipNormalized: zip.zipNormalized,
      resolvedCounty: matchedCounties[0],
      choiceOptions: [],
      unmappedCountyFips,
      postalPrefCity,
      provenance: emptyProvenance(zip.zipNormalized, input.hudVersion),
    };
  }

  return {
    outcome: "CHOICE_REQUIRED",
    reasonCode: FINANCE_GEOGRAPHY_REASON.CHOICE_MULTIPLE_COUNTIES,
    zipRaw,
    zipNormalized: zip.zipNormalized,
    resolvedCounty: null,
    choiceOptions: matchedCounties,
    unmappedCountyFips,
    postalPrefCity,
    provenance: emptyProvenance(zip.zipNormalized, input.hudVersion),
  };
}

/**
 * Resolves the latest available Census Gazetteer vintage in `county_fips_names`.
 */
async function resolveLatestGazetteerVintage(): Promise<string | null> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("county_fips_names")
    .select("gazetteer_vintage")
    .order("gazetteer_vintage", { ascending: false })
    .limit(1);

  if (error || !data || data.length === 0) {
    return null;
  }
  const row = data[0] as { gazetteer_vintage?: string };
  return row.gazetteer_vintage ?? null;
}

/**
 * Lists all official counties/county-equivalents for a supported US state or DC
 * from `county_fips_names` (populated via Census Gazetteer).
 */
export async function listFinanceCountiesByState(
  stateAbInput: string,
): Promise<Readonly<{ gazetteerVintage: string | null; counties: readonly FinanceCountyRecord[] }>> {
  const stateAb = stateAbInput.trim().toUpperCase();
  if (!isSupportedFinanceStateCode(stateAb)) {
    return { gazetteerVintage: null, counties: [] };
  }

  const gazetteerVintage = await resolveLatestGazetteerVintage();
  if (!gazetteerVintage) {
    return { gazetteerVintage: null, counties: [] };
  }

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("county_fips_names")
    .select("county_fips, state_ab, name")
    .eq("gazetteer_vintage", gazetteerVintage)
    .eq("state_ab", stateAb)
    .order("name", { ascending: true });

  if (error || !data) {
    return { gazetteerVintage, counties: [] };
  }

  const counties: FinanceCountyRecord[] = (
    data as Array<{ county_fips: string; state_ab: string; name: string }>
  )
    .filter((row) => isSupportedFinanceStateCode(row.state_ab))
    .map((row) => ({
      countyFips: row.county_fips,
      stateAb: row.state_ab as StateOrDistrictCode,
      countyName: row.name,
    }));

  return { gazetteerVintage, counties };
}

/**
 * Server-side ZIP -> County lookup using active `zip_crosswalk_versions`,
 * `zip_county_crosswalk`, and `county_fips_names` (service_role only).
 */
export async function resolveFinanceGeographyByZip(
  zip: unknown,
  selectedCountyFips?: unknown,
): Promise<FinanceZipResolution> {
  const normalizedZip = normalizeWorksiteZip(zip);
  if (!normalizedZip.ok) {
    return evaluateFinanceZipResolution({
      zip,
      selectedCountyFips,
      hudVersion: null,
      hudRows: [],
      countyLookup: new Map(),
    });
  }

  const supabase = createSupabaseAdminClient();
  const { data: activeVersions, error: versionError } = await supabase
    .from("zip_crosswalk_versions")
    .select("id, hud_year, hud_quarter, census_gazetteer_vintage")
    .eq("status", "active");

  if (versionError || !activeVersions || activeVersions.length !== 1) {
    return evaluateFinanceZipResolution({
      zip,
      selectedCountyFips,
      hudVersion: null,
      hudRows: [],
      countyLookup: new Map(),
    });
  }

  const active = activeVersions[0] as {
    id: string;
    hud_year: number;
    hud_quarter: number;
    census_gazetteer_vintage: string | null;
  };

  const gazetteerVintage =
    active.census_gazetteer_vintage ?? (await resolveLatestGazetteerVintage());

  const { data: hudData, error: hudError } = await supabase
    .from("zip_county_crosswalk")
    .select("county_fips, pref_city, pref_state")
    .eq("crosswalk_version", active.id)
    .eq("zip", normalizedZip.zipNormalized);

  const hudRows: FinanceHudZipRow[] =
    !hudError && hudData
      ? (hudData as Array<{ county_fips: string; pref_city: string | null; pref_state: string | null }>).map(
          (row) => ({
            countyFips: row.county_fips,
            prefCity: row.pref_city,
            prefState: row.pref_state,
          }),
        )
      : [];

  const countyLookup = new Map<string, FinanceCountyRecord>();
  if (gazetteerVintage && hudRows.length > 0) {
    const fipsList = Array.from(new Set(hudRows.map((r) => r.countyFips)));
    const { data: countyRows } = await supabase
      .from("county_fips_names")
      .select("county_fips, state_ab, name")
      .eq("gazetteer_vintage", gazetteerVintage)
      .in("county_fips", fipsList);

    if (countyRows) {
      for (const row of countyRows as Array<{ county_fips: string; state_ab: string; name: string }>) {
        if (isSupportedFinanceStateCode(row.state_ab)) {
          countyLookup.set(row.county_fips, {
            countyFips: row.county_fips,
            stateAb: row.state_ab,
            countyName: row.name,
          });
        }
      }
    }
  }

  return evaluateFinanceZipResolution({
    zip,
    selectedCountyFips,
    hudVersion: {
      id: active.id,
      hudYear: active.hud_year,
      hudQuarter: active.hud_quarter,
      gazetteerVintage,
    },
    hudRows,
    countyLookup,
  });
}
