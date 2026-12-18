import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseCensusGazetteerCounties } from "@/lib/finance/saltImport/censusGazetteer";
import { buildAcsPropertyTaxPayload } from "@/lib/finance/saltImport/censusAcsPropertyTax";
import {
  aggregateZipSalesTaxRanges,
  buildSalesTaxDatasetPayload,
  buildStateBaseSalesTaxRows,
  parseSstRateCsv,
} from "@/lib/finance/saltImport/salesTaxNormalizer";
import {
  buildLocalIncomeTaxDatasetPayload,
  CONFIRMED_NO_LOCAL_INCOME_TAX_JURISDICTIONS,
} from "@/lib/finance/saltImport/localIncomeTaxNormalizer";
import { computeRatePpm, parseDecimalRateToPpm } from "@/lib/finance/saltImport/canonicalHash";

describe("SALT Import Normalizers (FIN-CALC-02-004)", () => {
  it("computes integer rate ppm deterministically without floating-point drift", () => {
    assert.equal(computeRatePpm(BigInt(5_000_000_000), BigInt(250_000_000_000)), 20_000);
    assert.equal(parseDecimalRateToPpm("0.0825", "decimal"), 82_500);
    assert.equal(parseDecimalRateToPpm("6.25%", "percent"), 62_500);
  });

  it("parses Census Gazetteer counties preserving leading zeros and tracking territories", () => {
    const sample = [
      "USPS\tGEOID\tANSICODE\tNAME\tALAND",
      "AL\t01001\t00161526\tAutauga County\t1539602123",
      "TX\t48201\t01383886\tHarris County\t4411988565",
      "PR\t72127\t01804544\tSan Juan Municipio\t123942705",
    ].join("\n");

    const parsed = parseCensusGazetteerCounties(sample, "2025");
    assert.equal(parsed.counties.length, 2);
    assert.equal(parsed.counties[0].county_fips, "01001");
    assert.equal(parsed.counties[0].state_ab, "AL");
    assert.equal(parsed.counties[1].county_fips, "48201");
    assert.deepEqual(parsed.excludedTerritories, [{ stateAb: "PR", count: 1 }]);
    assert.match(parsed.canonicalSha256, /^[0-9a-f]{64}$/);
  });

  it("normalizes Census ACS 5-year B25090/B25082 with exact rolling period and fails closed on suppressed counties", () => {
    const b25090 = [
      "GEO_ID|B25090_E001|B25090_M001",
      "0100000US|400000000000|1000000",
      "0500000US48201|5200000000|5000000",
      "0500000US48301|-666666666|-666666666",
      "0500000US72127|1000000|50000",
    ].join("\n");

    const b25082 = [
      "GEO_ID|B25082_E001|B25082_M001",
      "0100000US|35000000000000|50000000",
      "0500000US48201|260000000000|200000000",
      "0500000US48301|-666666666|-666666666",
      "0500000US72127|200000000|10000000",
    ].join("\n");

    const payload = buildAcsPropertyTaxPayload({
      acsEndYear: 2023,
      b25090RawText: b25090,
      b25082RawText: b25082,
    });

    assert.equal(payload.versionLabel, "acs-5yr-2023");
    assert.equal(payload.periodLabel, "2019–2023 ACS 5-Year");
    assert.equal(payload.periodStartYear, 2019);
    assert.equal(payload.periodEndYear, 2023);
    assert.equal(payload.validationReport.verifiedCount, 1);
    assert.equal(payload.validationReport.unavailableCount, 1);
    assert.equal(payload.validationReport.excludedTerritoryCount, 1);

    const harris = payload.rows.find((r) => r.county_fips === "48201");
    assert.equal(harris?.availability, "VERIFIED");
    assert.equal(harris?.effective_rate_ppm, 20_000);

    const loving = payload.rows.find((r) => r.county_fips === "48301");
    assert.equal(loving?.availability, "UNAVAILABLE");
    assert.equal(loving?.effective_rate_ppm, null);
  });

  it("parses SST Rate CSV and preserves exact min–max combined sales-tax ranges for multi-jurisdiction ZIPs (H4)", () => {
    const sstCsv = [
      "State,Type,Code,Intra,Inter,Food,Begin,End",
      "53,00,5300,0.0650,0.0650,0.0000,20260101,20991231",
      "53,45,1726,0.1025,0.1025,0.0000,20260101,20991231",
      "53,45,1799,0.0880,0.0880,0.0000,20200101,20251231",
    ].join("\n");

    const parsedRates = parseSstRateCsv(sstCsv, "20261215");
    assert.equal(parsedRates.length, 2);
    assert.equal(parsedRates[1].generalRatePpm, 102_500);

    const zipRows = aggregateZipSalesTaxRanges({
      stateAb: "TX",
      stateRatePpm: 62_500,
      effectiveDate: "2026-10-01",
      sourceCode: "TX_COMPTROLLER",
      zipJurisdictionRates: [
        { zipCode: "77002", countyFips: "48201", jurisdictionCode: "HOUSTON_MTA", combinedRatePpm: 82_500 },
        { zipCode: "77002", countyFips: "48201", jurisdictionCode: "HARRIS_UNINC", combinedRatePpm: 72_500 },
      ],
    });

    assert.equal(zipRows.length, 1);
    assert.equal(zipRows[0].combined_rate_min_ppm, 72_500);
    assert.equal(zipRows[0].combined_rate_max_ppm, 82_500);
    assert.equal(zipRows[0].local_rate_min_ppm, 10_000);
    assert.equal(zipRows[0].local_rate_max_ppm, 20_000);
    assert.equal(zipRows[0].jurisdiction_count, 2);

    const stateRows = buildStateBaseSalesTaxRows({ OR: 0, NJ: 66_250, TX: 62_500 }, "2026-10-01");
    const dataset = buildSalesTaxDatasetPayload({
      versionLabel: "sales-2026-q4",
      periodLabel: "2026 Q4",
      periodYear: 2026,
      effectiveStart: "2026-10-01",
      sourceSummary: "State base + TX sample",
      rawSourceDigestInput: sstCsv,
      rows: [...stateRows, ...zipRows],
    });

    assert.equal(dataset.validationReport.multiJurisdictionZipCount, 1);
    assert.equal(stateRows.find((r) => r.state_ab === "OR")?.availability, "NOT_APPLICABLE");
    assert.equal(stateRows.find((r) => r.state_ab === "NJ")?.source_code, "STATUTE_NO_LOCAL");
  });

  it("builds Local Income Tax payload enforcing NOT_APPLICABLE vs VERIFIED vs UNAVAILABLE invariants", () => {
    const payload = buildLocalIncomeTaxDatasetPayload({
      versionLabel: "local-income-2026.1",
      taxYear: 2026,
      effectiveStart: "2026-01-01",
      sourceSummary: "Confirmed no-local states + MD sample",
      rawSourceDigestInput: "md-2026-schedule",
      verifiedAndUnavailableRows: [
        {
          scope_type: "county",
          state_ab: "MD",
          county_fips: "24031",
          place_key: "",
          place_name: "Montgomery County",
          tax_model: "flat_state_taxable",
          rate_ppm: 32_000,
          model_params: {},
          availability: "VERIFIED",
          source_reference: "Comptroller of Maryland 2026 Local Tax Rates",
          unavailability_reason: null,
        },
        {
          scope_type: "city",
          state_ab: "KY",
          county_fips: "21111",
          place_key: "unverified-local",
          place_name: null,
          tax_model: "flat_gross",
          rate_ppm: null,
          model_params: {},
          availability: "UNAVAILABLE",
          source_reference: "Unmodeled local occupational tax",
          unavailability_reason: "NO_FREE_STATE_BULK_REGISTER",
        },
      ],
    });

    assert.equal(
      payload.validationReport.confirmedNoLocalStateCount,
      CONFIRMED_NO_LOCAL_INCOME_TAX_JURISDICTIONS.length,
    );
    assert.equal(payload.validationReport.verifiedScheduleCount, 1);
    assert.equal(payload.validationReport.unavailableRowCount, 1);
    assert.equal(payload.periodLabel, "Tax Year 2026");

    assert.throws(() =>
      buildLocalIncomeTaxDatasetPayload({
        versionLabel: "bad-2026",
        taxYear: 2026,
        effectiveStart: "2026-01-01",
        sourceSummary: "Invalid",
        rawSourceDigestInput: "invalid",
        verifiedAndUnavailableRows: [
          {
            scope_type: "city",
            state_ab: "OH",
            county_fips: null,
            place_key: "bad",
            place_name: null,
            tax_model: "flat_gross",
            rate_ppm: 0,
            model_params: {},
            availability: "UNAVAILABLE",
            source_reference: "Invalid",
            unavailability_reason: "SHOULD_REJECT",
          },
        ],
      }),
    );
  });
});
