/**
 * US Census Gazetteer Counties Bulk Parser (FIN-CALC-02-004).
 *
 * Parses official tab-delimited Census Gazetteer Counties files
 * (e.g. `2025_Gaz_counties_national.txt`) into normalized `county_fips_names`
 * records for `import_census_gazetteer_counties` RPC.
 */

import {
  US_STATE_AND_DC_CODES,
  type StateOrDistrictCode,
} from "@/lib/finance/taxEngine2026/contracts";
import { canonicalJsonSha256, sha256Hex } from "@/lib/finance/saltImport/canonicalHash";

const SUPPORTED_STATES = new Set<string>(US_STATE_AND_DC_CODES);

export type GazetteerCountyRow = Readonly<{
  county_fips: string;
  state_ab: StateOrDistrictCode;
  name: string;
}>;

export type GazetteerParseResult = Readonly<{
  gazetteerVintage: string;
  sourceSha256: string;
  canonicalSha256: string;
  counties: readonly GazetteerCountyRow[];
  excludedTerritories: readonly Readonly<{ stateAb: string; count: number }>[];
  skippedInvalidRows: number;
}>;

export function parseCensusGazetteerCounties(
  rawText: string,
  gazetteerVintage: string,
): GazetteerParseResult {
  const vintage = gazetteerVintage.trim();
  if (!vintage) {
    throw new Error("gazetteerVintage is required");
  }

  const normalizedText = rawText.replace(/^\uFEFF/, "");
  const lines = normalizedText.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) {
    throw new Error("Census Gazetteer file must contain header and data rows");
  }

  const delimiter = lines[0].includes("|") ? "|" : "\t";
  const headers = lines[0].split(delimiter).map((h) => h.trim().toUpperCase());
  const uspsIdx = headers.indexOf("USPS");
  const geoidIdx = headers.indexOf("GEOID");
  const nameIdx = headers.indexOf("NAME");

  if (uspsIdx === -1 || geoidIdx === -1 || nameIdx === -1) {
    throw new Error("Census Gazetteer header missing required USPS, GEOID, or NAME columns");
  }

  const byFips = new Map<string, GazetteerCountyRow>();
  const territoryCounts = new Map<string, number>();
  let skippedInvalidRows = 0;

  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(delimiter);
    const stateAb = (cols[uspsIdx] ?? "").trim().toUpperCase();
    const countyFips = (cols[geoidIdx] ?? "").trim();
    const name = (cols[nameIdx] ?? "").trim();

    if (!/^[0-9]{5}$/.test(countyFips) || !/^[A-Z]{2}$/.test(stateAb) || name.length === 0) {
      skippedInvalidRows += 1;
      continue;
    }

    if (!SUPPORTED_STATES.has(stateAb)) {
      territoryCounts.set(stateAb, (territoryCounts.get(stateAb) ?? 0) + 1);
      continue;
    }

    byFips.set(countyFips, {
      county_fips: countyFips,
      state_ab: stateAb as StateOrDistrictCode,
      name,
    });
  }

  const counties = Array.from(byFips.values()).sort((a, b) =>
    a.county_fips.localeCompare(b.county_fips),
  );
  const excludedTerritories = Array.from(territoryCounts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([stateAb, count]) => ({ stateAb, count }));

  return {
    gazetteerVintage: vintage,
    sourceSha256: sha256Hex(normalizedText),
    canonicalSha256: canonicalJsonSha256(counties),
    counties,
    excludedTerritories,
    skippedInvalidRows,
  };
}
