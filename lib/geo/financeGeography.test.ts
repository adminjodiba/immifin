import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateFinanceZipResolution,
  FINANCE_GEOGRAPHY_REASON,
  type FinanceCountyRecord,
} from "@/lib/geo/financeGeography";

const HUD_VERSION = {
  id: "hud-2026-q2",
  hudYear: 2026,
  hudQuarter: 2,
  gazetteerVintage: "2025",
} as const;

const COUNTY_LOOKUP = new Map<string, FinanceCountyRecord>([
  ["48201", { countyFips: "48201", stateAb: "TX", countyName: "Harris County" }],
  ["48157", { countyFips: "48157", stateAb: "TX", countyName: "Fort Bend County" }],
  ["06085", { countyFips: "06085", stateAb: "CA", countyName: "Santa Clara County" }],
]);

describe("evaluateFinanceZipResolution", () => {
  it("resolves a single-county ZIP+4 cleanly to AUTO while preserving leading zeros", () => {
    const result = evaluateFinanceZipResolution({
      zip: "09408-1234",
      hudVersion: HUD_VERSION,
      hudRows: [{ countyFips: "06085", prefCity: "SUNNYVALE", prefState: "CA" }],
      countyLookup: COUNTY_LOOKUP,
    });

    assert.equal(result.outcome, "AUTO");
    assert.equal(result.reasonCode, FINANCE_GEOGRAPHY_REASON.AUTO_SINGLE_COUNTY);
    assert.equal(result.zipNormalized, "09408");
    assert.equal(result.resolvedCounty?.countyFips, "06085");
    assert.equal(result.postalPrefCity, "SUNNYVALE");
  });

  it("returns CHOICE_REQUIRED for multi-county ZIPs without fabricating a primary county", () => {
    const result = evaluateFinanceZipResolution({
      zip: "77494",
      hudVersion: HUD_VERSION,
      hudRows: [
        { countyFips: "48201", prefCity: "KATY", prefState: "TX" },
        { countyFips: "48157", prefCity: "KATY", prefState: "TX" },
      ],
      countyLookup: COUNTY_LOOKUP,
    });

    assert.equal(result.outcome, "CHOICE_REQUIRED");
    assert.equal(result.reasonCode, FINANCE_GEOGRAPHY_REASON.CHOICE_MULTIPLE_COUNTIES);
    assert.equal(result.resolvedCounty, null);
    assert.deepEqual(
      result.choiceOptions.map((c) => c.countyFips),
      ["48157", "48201"],
    );
  });

  it("resolves multi-county ZIP to AUTO_SELECTED_COUNTY when a valid county is chosen", () => {
    const result = evaluateFinanceZipResolution({
      zip: "77494",
      selectedCountyFips: "48157",
      hudVersion: HUD_VERSION,
      hudRows: [
        { countyFips: "48201", prefCity: "KATY", prefState: "TX" },
        { countyFips: "48157", prefCity: "KATY", prefState: "TX" },
      ],
      countyLookup: COUNTY_LOOKUP,
    });

    assert.equal(result.outcome, "AUTO");
    assert.equal(result.reasonCode, FINANCE_GEOGRAPHY_REASON.AUTO_SELECTED_COUNTY);
    assert.equal(result.resolvedCounty?.countyFips, "48157");
  });

  it("fails closed when selected county does not belong to the ZIP", () => {
    const result = evaluateFinanceZipResolution({
      zip: "77494",
      selectedCountyFips: "06085",
      hudVersion: HUD_VERSION,
      hudRows: [{ countyFips: "48201", prefCity: "KATY", prefState: "TX" }],
      countyLookup: COUNTY_LOOKUP,
    });

    assert.equal(result.outcome, "UNAVAILABLE");
    assert.equal(result.reasonCode, FINANCE_GEOGRAPHY_REASON.INVALID_COUNTY_FOR_ZIP);
  });

  it("fails closed on invalid ZIP or inactive HUD crosswalk", () => {
    const invalidZip = evaluateFinanceZipResolution({
      zip: "501",
      hudVersion: HUD_VERSION,
      hudRows: [],
      countyLookup: COUNTY_LOOKUP,
    });
    assert.equal(invalidZip.outcome, "UNAVAILABLE");
    assert.equal(invalidZip.reasonCode, FINANCE_GEOGRAPHY_REASON.INVALID_ZIP);

    const inactive = evaluateFinanceZipResolution({
      zip: "77002",
      hudVersion: null,
      hudRows: [{ countyFips: "48201", prefCity: "HOUSTON", prefState: "TX" }],
      countyLookup: COUNTY_LOOKUP,
    });
    assert.equal(inactive.outcome, "UNAVAILABLE");
    assert.equal(inactive.reasonCode, FINANCE_GEOGRAPHY_REASON.UNAVAILABLE_HUD_INACTIVE);
  });

  it("fails closed when HUD returns only unsupported territory or unmapped counties", () => {
    const result = evaluateFinanceZipResolution({
      zip: "00901",
      hudVersion: HUD_VERSION,
      hudRows: [{ countyFips: "72127", prefCity: "SAN JUAN", prefState: "PR" }],
      countyLookup: COUNTY_LOOKUP,
    });

    assert.equal(result.outcome, "UNAVAILABLE");
    assert.equal(result.reasonCode, FINANCE_GEOGRAPHY_REASON.UNAVAILABLE_NO_SUPPORTED_COUNTY);
    assert.deepEqual(result.unmappedCountyFips, ["72127"]);
  });
});
