import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeBeaRppPayload,
  normalizeBlsCePayload,
  normalizeDolNdcpPayload,
  normalizeHudFmrPayload,
} from "@/lib/finance/colImport/normalizers";

describe("COL Dataset Normalizers (FIN-CALC-03)", () => {
  it("normalizes BEA RPP indices + County-to-CBSA map with deterministic SHA-256", () => {
    const a = normalizeBeaRppPayload({
      versionLabel: "bea-rpp-2024",
      vintageYear: 2024,
      effectiveStart: "2024-01-01",
      sourceSummary: "BEA 2024",
      rawSourceText: "sample-bea",
      rppInputs: [
        {
          geoType: "state",
          geoCode: "tx",
          geoName: "Texas",
          allItems: 97.4,
          goods: 98.1,
          rents: 95.2,
          utilities: 99.4,
          otherServices: 97.8,
        },
      ],
      countyCbsaInputs: [
        {
          countyFips: "48201",
          stateAb: "TX",
          cbsaCode: "26420",
          cbsaTitle: "Houston-Pasadena-The Woodlands, TX",
          isMetro: true,
        },
      ],
    });
    assert.equal(a.rows[0].all_items_bps, 9740);
    assert.equal(a.secondaryRows?.[0].cbsa_code, "26420");
    assert.equal(a.canonicalSha256.length, 64);
  });

  it("derives state-level HUD FMR median fallback from county FMRs", () => {
    const payload = normalizeHudFmrPayload({
      versionLabel: "hud-fmr-fy2026",
      vintageYear: 2026,
      effectiveStart: "2025-10-01",
      sourceSummary: "HUD FY2026",
      rawSourceText: "sample-hud",
      entries: [
        {
          scopeType: "county",
          geoCode: "48201",
          stateAb: "TX",
          br0Dollars: 1100,
          br1Dollars: 1300,
          br2Dollars: 1600,
          br3Dollars: 2100,
          br4Dollars: 2500,
        },
        {
          scopeType: "county",
          geoCode: "48453",
          stateAb: "TX",
          br0Dollars: 1300,
          br1Dollars: 1500,
          br2Dollars: 1800,
          br3Dollars: 2300,
          br4Dollars: 2700,
        },
      ],
    });
    const stateRow = payload.rows.find((r) => r.scope_type === "state" && r.geo_code === "TX");
    assert.ok(stateRow);
    assert.equal(stateRow.br1_cents, 140000);
    assert.equal(stateRow.br2_cents, 170000);
  });

  it("requires all 5 household sizes for BLS CE baselines", () => {
    const payload = normalizeBlsCePayload({
      versionLabel: "bls-ce-2024",
      vintageYear: 2024,
      effectiveStart: "2024-01-01",
      sourceSummary: "BLS CE 2024",
      rawSourceText: "sample-bls",
      baselines: [1, 2, 3, 4, 5].map((size) => ({
        householdSize: size as 1 | 2 | 3 | 4 | 5,
        foodHomeAnnualDollars: 3500 + size * 1000,
        foodAwayAnnualDollars: 2000 + size * 500,
        transportationAnnualDollars: 6000 + size * 1500,
        utilitiesAnnualDollars: 2400 + size * 400,
        healthcareAnnualDollars: 3000 + size * 700,
        otherNonTaxAnnualDollars: 4000 + size * 800,
      })),
    });
    assert.equal(payload.rows.length, 5);
    assert.equal(payload.rows[0].food_home_cents, 450000);
  });

  it("computes DOL NDCP state medians and fails closed UNAVAILABLE for suppressed counties/states", () => {
    const payload = normalizeDolNdcpPayload({
      versionLabel: "dol-ndcp-2022",
      vintageYear: 2022,
      effectiveStart: "2022-01-01",
      sourceSummary: "DOL NDCP 2022",
      rawSourceText: "sample-ndcp",
      counties: [
        { countyFips: "48201", stateAb: "TX", preschoolWeeklyDollars: 240 },
        { countyFips: "48113", stateAb: "TX", preschoolWeeklyDollars: null },
        { countyFips: "35001", stateAb: "NM", preschoolWeeklyDollars: null },
      ],
    });
    const txMedian = payload.rows.find((r) => r.scope_type === "state_median" && r.geo_code === "TX");
    const txMissing = payload.rows.find((r) => r.scope_type === "county" && r.geo_code === "48113");
    const nmMedian = payload.rows.find((r) => r.scope_type === "state_median" && r.geo_code === "NM");

    assert.equal(txMedian?.availability, "VERIFIED");
    assert.equal(txMedian?.preschool_monthly_cents, Math.round((240 * 52 * 100) / 12));
    assert.equal(txMissing?.availability, "UNAVAILABLE");
    assert.equal(txMissing?.preschool_monthly_cents, null);
    assert.equal(nmMedian?.availability, "UNAVAILABLE");
    assert.equal(nmMedian?.preschool_monthly_cents, null);
  });
});
