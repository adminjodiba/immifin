import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildAcsZctaPropertyTaxPayload } from "@/lib/finance/saltImport/censusAcsPropertyTax";
import { getTakeHomePayRuleset } from "@/lib/finance/takeHomePay/rulesets";
import type { TrustedTaxAuthorizationProvider } from "@/lib/finance/takeHomePay/trustedRuntimeTaxEngine";
import {
  applyRatePpmToCents,
  calculateStateLocalTax,
  compareStateLocalTaxLocations,
  divideAnnualCentsBy12,
} from "@/lib/finance/stateLocalTax/calculate";
import { applyStateLocalTaxScenarioQuota } from "@/lib/finance/stateLocalTax/savedScenarios";
import {
  REFERENCE_HOME_MARKET_VALUE_CENTS,
  REFERENCE_INCOME_CENTS,
  STATE_LOCAL_TAX_CALCULATOR_KEY,
} from "@/lib/finance/stateLocalTax/types";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";

const RULESET_2026 = getTakeHomePayRuleset(2026);
assert.ok(RULESET_2026, "Expected 2026 Take-Home Pay ruleset");

const ALLOW_NONE_PROVIDER: TrustedTaxAuthorizationProvider = {
  authorizationFor: () => null,
};

const PROP_META = {
  id: "prop-2024",
  versionLabel: "acs-5yr-2024",
  periodLabel: "2020–2024 ACS 5-Year",
  periodStartYear: 2020,
  periodEndYear: 2024,
  sourceSummary: "US Census ACS 5-Year",
  canonicalSha256: "a".repeat(64),
} as const;

const SALES_META = {
  id: "sales-2026-q4",
  versionLabel: "sales-2026-q4-state-baseline",
  periodLabel: "2026 Q4",
  periodStartYear: 2026,
  periodEndYear: 2026,
  sourceSummary: "State base",
  canonicalSha256: "b".repeat(64),
} as const;

const LOCAL_INC_META = {
  id: "local-2026-1",
  versionLabel: "local-income-2026.1",
  periodLabel: "Tax Year 2026",
  periodStartYear: 2026,
  periodEndYear: 2026,
  sourceSummary: "State DOR",
  canonicalSha256: "c".repeat(64),
} as const;

describe("Calculator #2 State & Local Tax Engine (FIN-CALC-02-005)", () => {
  it("computes integer-cent property tax and monthly equivalent accurately", () => {
    // Harris County TX: 1.5049% (15,049 ppm) on $500,000 = $7,524.50/yr, $627.04/mo
    const annual = applyRatePpmToCents(REFERENCE_HOME_MARKET_VALUE_CENTS, 15_049);
    assert.equal(annual, 752_450);
    assert.equal(divideAnnualCentsBy12(annual), 62_704);
  });

  it("enforces Public tier Single-only filing status and automatic residency disclosure", () => {
    const res = calculateStateLocalTax({
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      tier: "public",
      location: { stateCode: "TX", countyFips: "48201", countyName: "Harris County" },
      incomeRuleset: RULESET_2026,
      incomeRulesetSha256: "f".repeat(64),
      authorizationProvider: ALLOW_NONE_PROVIDER,
      propertyTaxVersion: PROP_META,
      currentPropertyTaxRow: null,
      historicalPropertyTaxRows: [],
      salesTaxVersion: SALES_META,
      stateSalesTaxRow: {
        scopeType: "state",
        stateRatePpm: 62_500,
        localRateMinPpm: null,
        localRateMaxPpm: null,
        combinedRateMinPpm: null,
        combinedRateMaxPpm: null,
        jurisdictionCount: 1,
        availability: "VERIFIED",
        sourceCode: "STATE_DOR",
        unavailabilityReason: null,
      },
      localSalesTaxRow: null,
      localIncomeTaxVersion: LOCAL_INC_META,
      localIncomeTaxRow: null,
    });

    assert.equal(res.filingStatus, "single");
    assert.equal(res.location.countyFips, null);
    assert.equal(res.incomeBenchmark.referenceIncomeCents, REFERENCE_INCOME_CENTS);
    // Without a live governed authorization provider, Calculator #1's double fail-closed gate keeps state tax UNAVAILABLE
    assert.equal(res.incomeBenchmark.stateIncomeTaxCents, null);
    assert.equal(res.salesTax.stateRatePpm, 62_500);
    assert.equal(res.propertyTax.availability, "UNAVAILABLE");
    assert.match(res.assumptionsDisclosure, /full-year residen/i);
  });

  it("evaluates Pro tier TX + ACS history + multi-jurisdiction ZIP sales-tax range (H4) + confirmed no-local income tax", () => {
    const res = calculateStateLocalTax({
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      tier: "pro",
      location: {
        stateCode: "TX",
        countyFips: "48201",
        countyName: "Harris County",
        zipCode: "77002",
      },
      incomeRuleset: RULESET_2026,
      incomeRulesetSha256: "f".repeat(64),
      authorizationProvider: ALLOW_NONE_PROVIDER,
      propertyTaxVersion: PROP_META,
      currentPropertyTaxRow: {
        countyFips: "48201",
        acsStartYear: 2020,
        acsEndYear: 2024,
        effectiveRatePpm: 15_049,
        availability: "VERIFIED",
        unavailabilityReason: null,
        versionLabel: "acs-5yr-2024",
        periodLabel: "2020–2024 ACS 5-Year",
      },
      historicalPropertyTaxRows: [
        {
          countyFips: "48201",
          acsStartYear: 2020,
          acsEndYear: 2024,
          effectiveRatePpm: 15_049,
          availability: "VERIFIED",
          unavailabilityReason: null,
          versionLabel: "acs-5yr-2024",
          periodLabel: "2020–2024 ACS 5-Year",
        },
        {
          countyFips: "48201",
          acsStartYear: 2019,
          acsEndYear: 2023,
          effectiveRatePpm: 15_400,
          availability: "VERIFIED",
          unavailabilityReason: null,
          versionLabel: "acs-5yr-2023",
          periodLabel: "2019–2023 ACS 5-Year",
        },
      ],
      salesTaxVersion: SALES_META,
      stateSalesTaxRow: {
        scopeType: "state",
        stateRatePpm: 62_500,
        localRateMinPpm: null,
        localRateMaxPpm: null,
        combinedRateMinPpm: null,
        combinedRateMaxPpm: null,
        jurisdictionCount: 1,
        availability: "VERIFIED",
        sourceCode: "STATE_DOR",
        unavailabilityReason: null,
      },
      localSalesTaxRow: {
        scopeType: "zip_summary",
        stateRatePpm: 62_500,
        localRateMinPpm: 10_000,
        localRateMaxPpm: 20_000,
        combinedRateMinPpm: 72_500,
        combinedRateMaxPpm: 82_500,
        jurisdictionCount: 2,
        availability: "VERIFIED",
        sourceCode: "TX_COMPTROLLER",
        unavailabilityReason: null,
      },
      localIncomeTaxVersion: LOCAL_INC_META,
      localIncomeTaxRow: {
        scopeType: "state_none",
        placeName: null,
        taxModel: "none",
        ratePpm: 0,
        modelParams: {},
        availability: "NOT_APPLICABLE",
        sourceReference: "No local income tax",
        unavailabilityReason: null,
      },
    });

    assert.equal(res.filingStatus, "marriedFilingJointly");
    assert.equal(res.incomeBenchmark.localIncomeTax.availability, "NOT_APPLICABLE");
    assert.equal(res.incomeBenchmark.isIncompleteIncomeTotal, true);
    assert.equal(res.salesTax.isRange, true);
    assert.equal(res.salesTax.combinedRateMinPpm, 72_500);
    assert.equal(res.salesTax.combinedRateMaxPpm, 82_500);
    assert.equal(res.propertyTax.estimatedAnnualTaxCents, 752_450);
    assert.equal(res.propertyTax.periodLabel, "2020–2024 ACS 5-Year");
    assert.equal(res.propertyTax.historicalTrend.length, 2);
    assert.equal(res.propertyTax.detailedDistrictsAvailability, "UNAVAILABLE");
    assert.equal(res.propertyTax.exemptionsAvailability, "UNAVAILABLE");
  });

  it("flags incomplete income totals and fails closed on suppressed counties and unmodeled states", () => {
    const res = calculateStateLocalTax({
      taxYear: 2026,
      filingStatus: "single",
      tier: "free",
      location: { stateCode: "WI", countyFips: "02013", countyName: "Suppressed Sample" },
      incomeRuleset: RULESET_2026,
      incomeRulesetSha256: "f".repeat(64),
      authorizationProvider: ALLOW_NONE_PROVIDER,
      propertyTaxVersion: PROP_META,
      currentPropertyTaxRow: {
        countyFips: "02013",
        acsStartYear: 2020,
        acsEndYear: 2024,
        effectiveRatePpm: null,
        availability: "UNAVAILABLE",
        unavailabilityReason: "CENSUS_ACS_SUPPRESSED_OR_MISSING",
        versionLabel: "acs-5yr-2024",
        periodLabel: "2020–2024 ACS 5-Year",
      },
      historicalPropertyTaxRows: [],
      salesTaxVersion: SALES_META,
      stateSalesTaxRow: null,
      localSalesTaxRow: null,
      localIncomeTaxVersion: LOCAL_INC_META,
      localIncomeTaxRow: null,
    });

    assert.equal(res.incomeBenchmark.stateIncomeTaxCents, null);
    assert.equal(res.incomeBenchmark.isIncompleteIncomeTotal, true);
    assert.equal(res.propertyTax.availability, "UNAVAILABLE");
    assert.equal(res.propertyTax.estimatedAnnualTaxCents, null);
    assert.equal(res.coverage.isPartialEstimate, true);
  });

  it("compares two locations with null deltas when either side is UNAVAILABLE and enforces 0/5/20 per-calculator quotas", () => {
    const locA = calculateStateLocalTax({
      taxYear: 2026,
      filingStatus: "single",
      tier: "pro",
      location: { stateCode: "TX", countyFips: "48201", countyName: "Harris County" },
      incomeRuleset: RULESET_2026,
      incomeRulesetSha256: "f".repeat(64),
      authorizationProvider: ALLOW_NONE_PROVIDER,
      propertyTaxVersion: PROP_META,
      currentPropertyTaxRow: {
        countyFips: "48201",
        acsStartYear: 2020,
        acsEndYear: 2024,
        effectiveRatePpm: 15_049,
        availability: "VERIFIED",
        unavailabilityReason: null,
        versionLabel: "acs-5yr-2024",
        periodLabel: "2020–2024 ACS 5-Year",
      },
      historicalPropertyTaxRows: [],
      salesTaxVersion: SALES_META,
      stateSalesTaxRow: {
        scopeType: "state",
        stateRatePpm: 62_500,
        localRateMinPpm: null,
        localRateMaxPpm: null,
        combinedRateMinPpm: null,
        combinedRateMaxPpm: null,
        jurisdictionCount: 1,
        availability: "VERIFIED",
        sourceCode: "STATE_DOR",
        unavailabilityReason: null,
      },
      localSalesTaxRow: null,
      localIncomeTaxVersion: LOCAL_INC_META,
      localIncomeTaxRow: {
        scopeType: "state_none",
        placeName: null,
        taxModel: "none",
        ratePpm: 0,
        modelParams: {},
        availability: "NOT_APPLICABLE",
        sourceReference: "No local income tax",
        unavailabilityReason: null,
      },
    });

    const locB = calculateStateLocalTax({
      taxYear: 2026,
      filingStatus: "single",
      tier: "pro",
      location: { stateCode: "OR", countyFips: "41051", countyName: "Multnomah County" },
      incomeRuleset: RULESET_2026,
      incomeRulesetSha256: "f".repeat(64),
      authorizationProvider: ALLOW_NONE_PROVIDER,
      propertyTaxVersion: PROP_META,
      currentPropertyTaxRow: {
        countyFips: "41051",
        acsStartYear: 2020,
        acsEndYear: 2024,
        effectiveRatePpm: 9_800,
        availability: "VERIFIED",
        unavailabilityReason: null,
        versionLabel: "acs-5yr-2024",
        periodLabel: "2020–2024 ACS 5-Year",
      },
      historicalPropertyTaxRows: [],
      salesTaxVersion: SALES_META,
      stateSalesTaxRow: {
        scopeType: "state",
        stateRatePpm: 0,
        localRateMinPpm: 0,
        localRateMaxPpm: 0,
        combinedRateMinPpm: 0,
        combinedRateMaxPpm: 0,
        jurisdictionCount: 1,
        availability: "NOT_APPLICABLE",
        sourceCode: "STATUTE_NO_SALES_TAX",
        unavailabilityReason: null,
      },
      localSalesTaxRow: null,
      localIncomeTaxVersion: LOCAL_INC_META,
      localIncomeTaxRow: {
        scopeType: "regional",
        placeName: "Multnomah County (Metro SHS + PFA)",
        taxModel: "threshold_surtax",
        ratePpm: 25_000,
        modelParams: { singleThresholdCents: 12_500_000, mfjThresholdCents: 20_000_000 },
        availability: "VERIFIED",
        sourceReference: "Portland Revenue Division",
        unavailabilityReason: null,
      },
    });

    const cmp = compareStateLocalTaxLocations(locA, locB);
    assert.equal(cmp.deltas.stateIncomeTaxDeltaCents, null); // OR state income unauthorized in test provider
    assert.equal(cmp.deltas.totalKnownIncomeAndPayrollDeltaCents, null); // Never compute misleading total delta on incomplete income
    assert.equal(cmp.deltas.afterTaxReferenceIncomeDeltaCents, null);
    assert.equal(cmp.deltas.salesTaxCombinedRateDeltaPpm, null); // TX local sales unavailable vs OR 0%
    assert.equal(cmp.deltas.propertyTaxAnnualDeltaCents, 490_000 - 752_450);
    assert.equal(cmp.deltas.salesTaxStateRateDeltaPpm, -62_500);
    assert.equal(locB.incomeBenchmark.localIncomeTax.estimatedAnnualTaxCents, 0 as MoneyCents);
    assert.equal(cmp.hasIncompleteTotals, true);

    const mockScenarios = Array.from({ length: 6 }, (_, idx) => ({
      id: `s-${idx}`,
      name: `Location ${idx}`,
      calculatorKey: STATE_LOCAL_TAX_CALCULATOR_KEY,
      taxYear: 2026,
      filingStatus: "single" as const,
      location: { stateCode: "TX" as const },
      result: locA,
      createdAt: `2026-12-0${idx + 1}T00:00:00Z`,
      updatedAt: undefined,
    }));

    assert.equal(applyStateLocalTaxScenarioQuota(mockScenarios, "free").limit, 0);
    assert.equal(applyStateLocalTaxScenarioQuota(mockScenarios, "pro").scenarios.length, 5);
    assert.equal(applyStateLocalTaxScenarioQuota(mockScenarios, "pro").hiddenRetainedCount, 1);
    assert.equal(applyStateLocalTaxScenarioQuota(mockScenarios, "power").limit, 20);
    assert.equal(applyStateLocalTaxScenarioQuota(mockScenarios, "power").canSaveNew, true);
  });

  it("marks TX state employee payroll tax NOT_APPLICABLE ($0) while keeping WA fail-closed UNAVAILABLE, and labels county sales fallback honestly for ZIP 77433", () => {
    const txRes = calculateStateLocalTax({
      taxYear: 2026,
      filingStatus: "single",
      tier: "pro",
      location: {
        stateCode: "TX",
        countyFips: "48201",
        countyName: "Harris County",
        zipCode: "77433",
      },
      incomeRuleset: RULESET_2026,
      incomeRulesetSha256: "f".repeat(64),
      authorizationProvider: ALLOW_NONE_PROVIDER,
      propertyTaxVersion: PROP_META,
      currentPropertyTaxRow: null,
      historicalPropertyTaxRows: [],
      salesTaxVersion: SALES_META,
      stateSalesTaxRow: {
        scopeType: "state",
        stateRatePpm: 62_500,
        localRateMinPpm: null,
        localRateMaxPpm: null,
        combinedRateMinPpm: null,
        combinedRateMaxPpm: null,
        jurisdictionCount: 1,
        availability: "VERIFIED",
        sourceCode: "STATE_DOR",
        unavailabilityReason: null,
      },
      localSalesTaxRow: {
        scopeType: "county",
        stateRatePpm: 62_500,
        localRateMinPpm: 0,
        localRateMaxPpm: 20_000,
        combinedRateMinPpm: 62_500,
        combinedRateMaxPpm: 82_500,
        jurisdictionCount: 15,
        availability: "VERIFIED",
        sourceCode: "TX_COMPTROLLER",
        unavailabilityReason: null,
      },
      localIncomeTaxVersion: LOCAL_INC_META,
      localIncomeTaxRow: null,
    });

    assert.equal(txRes.incomeBenchmark.stateEmployeePayrollAvailability, "NOT_APPLICABLE");
    assert.equal(txRes.incomeBenchmark.stateEmployeePayrollTaxCents, 0);
    assert.equal(txRes.salesTax.scopeType, "county");
    assert.match(txRes.salesTax.disclosure, /ZIP-level sales-tax precision is not yet available for ZIP 77433/i);
    assert.doesNotMatch(txRes.salesTax.disclosure, /15 taxing jurisdictions/i);

    const waRes = calculateStateLocalTax({
      taxYear: 2026,
      filingStatus: "single",
      tier: "pro",
      location: { stateCode: "WA", countyFips: "53033", countyName: "King County" },
      incomeRuleset: RULESET_2026,
      incomeRulesetSha256: "f".repeat(64),
      authorizationProvider: ALLOW_NONE_PROVIDER,
      propertyTaxVersion: PROP_META,
      currentPropertyTaxRow: null,
      historicalPropertyTaxRows: [],
      salesTaxVersion: SALES_META,
      stateSalesTaxRow: null,
      localSalesTaxRow: null,
      localIncomeTaxVersion: LOCAL_INC_META,
      localIncomeTaxRow: null,
    });
    assert.equal(waRes.incomeBenchmark.stateEmployeePayrollAvailability, "UNAVAILABLE");
    assert.equal(waRes.incomeBenchmark.stateEmployeePayrollTaxCents, null);
  });

  it("validates ACS ZCTA quality gates (suppression, low sample, high MOE, out-of-range) and verified 77433 rate", () => {
    const b25090 = [
      "GEO_ID|B25090_E001|B25090_M001",
      "860Z200US77433|246453300|15795472", // valid (~6.4% MOE, 1.88%)
      "860Z200US99901|-666666666|-333333333", // suppressed
      "860Z200US99902|4000|500", // low aggregate taxes (< $5,000)
      "860Z200US99903|100000|45000", // high MOE (45% > 35%)
      "860Z200US99904|900000|50000", // implausible rate (9.00% > 6.00%)
    ].join("\n");
    const b25082 = [
      "GEO_ID|B25082_E001|B25082_M001",
      "860Z200US77433|13113671000|768663367",
      "860Z200US99901|50000000|2000000",
      "860Z200US99902|500000|50000",
      "860Z200US99903|10000000|1000000",
      "860Z200US99904|10000000|500000",
    ].join("\n");

    const payload = buildAcsZctaPropertyTaxPayload({
      acsEndYear: 2024,
      b25090RawText: b25090,
      b25082RawText: b25082,
    });

    assert.equal(payload.validationReport.totalZctas, 5);
    assert.equal(payload.validationReport.verifiedCount, 1);
    assert.equal(payload.validationReport.suppressedOrMissingCount, 1);
    assert.equal(payload.validationReport.lowSampleAggregateCount, 1);
    assert.equal(payload.validationReport.highMoeCount, 1);
    assert.equal(payload.validationReport.outOfRangeRateCount, 1);

    const byZip = new Map(payload.rows.map((r) => [r.zcta5, r]));
    assert.equal(byZip.get("77433")?.availability, "VERIFIED");
    assert.equal(byZip.get("77433")?.effective_rate_ppm, 18_794);
    assert.equal(byZip.get("99901")?.unavailability_reason, "CENSUS_SUPPRESSED_OR_MISSING");
    assert.equal(byZip.get("99902")?.unavailability_reason, "LOW_SAMPLE_AGGREGATE");
    assert.equal(byZip.get("99903")?.unavailability_reason, "HIGH_MARGIN_OF_ERROR");
    assert.equal(byZip.get("99904")?.unavailability_reason, "OUT_OF_RANGE_RATE");
  });

  it("uses ZCTA property-tax benchmark + county reference for Pro/Power, falls back explicitly when unavailable, and restricts Free to county", () => {
    const countyRow = {
      countyFips: "48201",
      acsStartYear: 2020,
      acsEndYear: 2024,
      effectiveRatePpm: 15_049,
      availability: "VERIFIED" as const,
      unavailabilityReason: null,
      versionLabel: "acs-5yr-2024",
      periodLabel: "2020–2024 ACS 5-Year",
    };
    const zctaRow77433 = {
      zcta5: "77433",
      acsStartYear: 2020,
      acsEndYear: 2024,
      effectiveRatePpm: 18_794,
      availability: "VERIFIED" as const,
      unavailabilityReason: null,
      versionLabel: "acs-zcta-5yr-2024",
      periodLabel: "2020–2024 ACS 5-Year",
    };

    // Pro with verified ZCTA 77433
    const proZcta = calculateStateLocalTax({
      taxYear: 2026,
      filingStatus: "single",
      tier: "pro",
      location: { stateCode: "TX", countyFips: "48201", countyName: "Harris County", zipCode: "77433" },
      incomeRuleset: RULESET_2026,
      incomeRulesetSha256: "f".repeat(64),
      authorizationProvider: ALLOW_NONE_PROVIDER,
      propertyTaxVersion: PROP_META,
      currentPropertyTaxRow: countyRow,
      historicalPropertyTaxRows: [countyRow],
      currentPropertyTaxZctaRow: zctaRow77433,
      historicalPropertyTaxZctaRows: [zctaRow77433],
      salesTaxVersion: SALES_META,
      stateSalesTaxRow: null,
      localSalesTaxRow: null,
      localIncomeTaxVersion: LOCAL_INC_META,
      localIncomeTaxRow: null,
    });
    assert.equal(proZcta.propertyTax.scopeType, "zcta");
    assert.equal(proZcta.propertyTax.scopeLabel, "ZIP Area 77433");
    assert.equal(proZcta.propertyTax.usedCountyFallback, false);
    assert.equal(proZcta.propertyTax.effectiveRatePpm, 18_794);
    assert.equal(proZcta.propertyTax.estimatedAnnualTaxCents, 939_700);
    assert.equal(proZcta.propertyTax.countyBenchmarkReference?.effectiveRatePpm, 15_049);
    assert.equal(proZcta.propertyTax.countyBenchmarkReference?.estimatedAnnualTaxCents, 752_450);

    // Pro with unavailable ZCTA -> explicit county fallback
    const proFallback = calculateStateLocalTax({
      taxYear: 2026,
      filingStatus: "single",
      tier: "pro",
      location: { stateCode: "TX", countyFips: "48201", countyName: "Harris County", zipCode: "77001" },
      incomeRuleset: RULESET_2026,
      incomeRulesetSha256: "f".repeat(64),
      authorizationProvider: ALLOW_NONE_PROVIDER,
      propertyTaxVersion: PROP_META,
      currentPropertyTaxRow: countyRow,
      historicalPropertyTaxRows: [countyRow],
      currentPropertyTaxZctaRow: {
        ...zctaRow77433,
        zcta5: "77001",
        effectiveRatePpm: null,
        availability: "UNAVAILABLE",
        unavailabilityReason: "HIGH_MARGIN_OF_ERROR",
      },
      historicalPropertyTaxZctaRows: [],
      salesTaxVersion: SALES_META,
      stateSalesTaxRow: null,
      localSalesTaxRow: null,
      localIncomeTaxVersion: LOCAL_INC_META,
      localIncomeTaxRow: null,
    });
    assert.equal(proFallback.propertyTax.scopeType, "county");
    assert.equal(proFallback.propertyTax.usedCountyFallback, true);
    assert.equal(proFallback.propertyTax.effectiveRatePpm, 15_049);
    assert.match(proFallback.propertyTax.disclosure, /ZIP-area property-tax data is unavailable for ZIP 77001/i);

    // Free tier strictly stays countywide with no historical trend
    const freeCounty = calculateStateLocalTax({
      taxYear: 2026,
      filingStatus: "single",
      tier: "free",
      location: { stateCode: "TX", countyFips: "48201", countyName: "Harris County", zipCode: "77433" },
      incomeRuleset: RULESET_2026,
      incomeRulesetSha256: "f".repeat(64),
      authorizationProvider: ALLOW_NONE_PROVIDER,
      propertyTaxVersion: PROP_META,
      currentPropertyTaxRow: countyRow,
      historicalPropertyTaxRows: [countyRow],
      currentPropertyTaxZctaRow: zctaRow77433,
      historicalPropertyTaxZctaRows: [zctaRow77433],
      salesTaxVersion: SALES_META,
      stateSalesTaxRow: null,
      localSalesTaxRow: null,
      localIncomeTaxVersion: LOCAL_INC_META,
      localIncomeTaxRow: null,
    });
    assert.equal(freeCounty.propertyTax.scopeType, "county");
    assert.equal(freeCounty.propertyTax.effectiveRatePpm, 15_049);
    assert.equal(freeCounty.propertyTax.historicalTrend.length, 0);
  });
});
