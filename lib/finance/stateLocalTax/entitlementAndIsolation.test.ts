import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  canAccessAI,
  canAccessFinanceStateLocalTaxComparison,
  canAccessFinanceStateLocalTaxPrecision,
} from "@/lib/subscription/capabilities";
import { getImmifinDatasets } from "@/lib/data/dataFreshness";
import { getTakeHomePayRuleset } from "@/lib/finance/takeHomePay/rulesets";
import { calculateStateLocalTax } from "@/lib/finance/stateLocalTax/calculate";
import {
  applyStateLocalTaxScenarioQuota,
  hasEntitledCompleteSnapshot,
  inspectStateLocalTaxScenarioLoad,
} from "@/lib/finance/stateLocalTax/savedScenarios";
import {
  STATE_LOCAL_TAX_CALCULATOR_KEY,
  type StateLocalTaxResult,
} from "@/lib/finance/stateLocalTax/types";
import { TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY } from "@/lib/finance/savedScenarios";

const RULESET_2026 = getTakeHomePayRuleset(2026);
assert.ok(RULESET_2026);

describe("FIN-CALC-02-006 — Tier Entitlements, Progressive Local Brackets, Isolation & Admin Freshness", () => {
  it("enforces server-side capability matrix across Free, Pro, and Power", () => {
    assert.equal(canAccessFinanceStateLocalTaxPrecision("free"), false);
    assert.equal(canAccessFinanceStateLocalTaxComparison("free"), false);
    assert.equal(canAccessAI("free"), false);

    assert.equal(canAccessFinanceStateLocalTaxPrecision("pro"), true);
    assert.equal(canAccessFinanceStateLocalTaxComparison("pro"), true);
    assert.equal(canAccessAI("pro"), false);

    assert.equal(canAccessFinanceStateLocalTaxPrecision("power"), true);
    assert.equal(canAccessFinanceStateLocalTaxComparison("power"), true);
    assert.equal(canAccessAI("power"), true);
  });

  it("evaluates NYC progressive resident brackets deterministically for Single and MFJ", () => {
    const nycParams = {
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
    };

    const singleRes = calculateStateLocalTax({
      taxYear: 2026,
      filingStatus: "single",
      tier: "pro",
      location: { stateCode: "NY", countyFips: "36061", countyName: "New York County" },
      incomeRuleset: RULESET_2026,
      incomeRulesetSha256: "f".repeat(64),
      propertyTaxVersion: null,
      currentPropertyTaxRow: null,
      historicalPropertyTaxRows: [],
      salesTaxVersion: null,
      stateSalesTaxRow: null,
      localSalesTaxRow: null,
      localIncomeTaxVersion: null,
      localIncomeTaxRow: {
        scopeType: "county",
        placeName: "New York County (Manhattan — NYC)",
        taxModel: "progressive_brackets",
        ratePpm: 38_760,
        modelParams: nycParams,
        availability: "VERIFIED",
        sourceReference: "NYS Form IT-201",
        unavailabilityReason: null,
      },
    });

    const mfjRes = calculateStateLocalTax({
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      tier: "pro",
      location: { stateCode: "NY", countyFips: "36061", countyName: "New York County" },
      incomeRuleset: RULESET_2026,
      incomeRulesetSha256: "f".repeat(64),
      propertyTaxVersion: null,
      currentPropertyTaxRow: null,
      historicalPropertyTaxRows: [],
      salesTaxVersion: null,
      stateSalesTaxRow: null,
      localSalesTaxRow: null,
      localIncomeTaxVersion: null,
      localIncomeTaxRow: {
        scopeType: "county",
        placeName: "New York County (Manhattan — NYC)",
        taxModel: "progressive_brackets",
        ratePpm: 38_760,
        modelParams: nycParams,
        availability: "VERIFIED",
        sourceReference: "NYS Form IT-201",
        unavailabilityReason: null,
      },
    });

    assert.equal(singleRes.incomeBenchmark.localIncomeTax.availability, "VERIFIED");
    assert.ok((singleRes.incomeBenchmark.localIncomeTax.estimatedAnnualTaxCents ?? 0) > 250_000);
    assert.equal(mfjRes.incomeBenchmark.localIncomeTax.availability, "VERIFIED");
    assert.ok(
      (mfjRes.incomeBenchmark.localIncomeTax.estimatedAnnualTaxCents ?? 0) <
        (singleRes.incomeBenchmark.localIncomeTax.estimatedAnnualTaxCents ?? 0),
    );
  });

  it("isolates Calculator #2 saved scenarios from Calculator #1 via distinct calculator_key and 0/5/20 quotas", () => {
    assert.notEqual(STATE_LOCAL_TAX_CALCULATOR_KEY, TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY);
    const dummyResult = {} as StateLocalTaxResult;
    const retained = Array.from({ length: 7 }, (_, i) => ({
      id: `salt-${i}`,
      name: `Saved ${i}`,
      calculatorKey: STATE_LOCAL_TAX_CALCULATOR_KEY,
      taxYear: 2026,
      filingStatus: "single" as const,
      location: { stateCode: "TX" as const },
      result: dummyResult,
      createdAt: `2026-12-0${i + 1}T00:00:00Z`,
    }));

    assert.equal(applyStateLocalTaxScenarioQuota(retained, "free").limit, 0);
    assert.equal(applyStateLocalTaxScenarioQuota(retained, "free").canSaveNew, false);
    assert.equal(applyStateLocalTaxScenarioQuota(retained, "pro").scenarios.length, 5);
    assert.equal(applyStateLocalTaxScenarioQuota(retained, "pro").hiddenRetainedCount, 2);
    assert.equal(applyStateLocalTaxScenarioQuota(retained, "pro").canSaveNew, false);
    assert.equal(applyStateLocalTaxScenarioQuota(retained, "power").scenarios.length, 7);
    assert.equal(applyStateLocalTaxScenarioQuota(retained, "power").canSaveNew, true);
  });

  it("registers all 5 Calculator #2 SALT datasets in Admin Data Refresh Center freshness catalog", () => {
    const datasets = getImmifinDatasets(new Date("2026-12-15T12:00:00Z"));
    const ids = new Set(datasets.map((d) => d.id));
    assert.ok(ids.has("census-gazetteer-counties"));
    assert.ok(ids.has("finance-salt-property-tax-acs"));
    assert.ok(ids.has("finance-salt-property-tax-acs-zcta"));
    assert.ok(ids.has("finance-salt-sales-tax"));
    assert.ok(ids.has("finance-salt-local-income-tax"));
  });

  it("reuses Calculator #1 ruleset provenance comparison for saved location load reconfirmation", () => {
    const activeRuleset = {
      taxYear: 2026,
      rulesetId: "us-federal-w2-2026-v5-release-candidate",
      rulesetVersion: "2026.5",
    };

    const matchingScenario = {
      taxYear: 2026,
      rulesetId: "us-federal-w2-2026-v5-release-candidate",
      rulesetVersion: "2026.5",
      result: {} as StateLocalTaxResult,
    };
    assert.deepEqual(inspectStateLocalTaxScenarioLoad(matchingScenario, activeRuleset), {
      status: "match",
    });

    const olderVersionScenario = {
      taxYear: 2026,
      rulesetId: "us-federal-w2-2026-v4",
      rulesetVersion: "2026.4",
      result: {} as StateLocalTaxResult,
    };
    const versionMismatch = inspectStateLocalTaxScenarioLoad(olderVersionScenario, activeRuleset);
    assert.equal(versionMismatch.status, "mismatch");
    if (versionMismatch.status === "mismatch") {
      assert.equal(versionMismatch.reason, "ruleset_updated");
      assert.equal(versionMismatch.originalVersion, "2026.4");
      assert.equal(versionMismatch.latestVersion, "2026.5");
    }

    const priorYearScenario = {
      taxYear: 2025,
      rulesetId: "us-federal-w2-2025-v1",
      rulesetVersion: "2025.1",
      result: {} as StateLocalTaxResult,
    };
    const yearMismatch = inspectStateLocalTaxScenarioLoad(priorYearScenario, activeRuleset);
    assert.equal(yearMismatch.status, "mismatch");
    if (yearMismatch.status === "mismatch") {
      assert.equal(yearMismatch.reason, "tax_year_changed");
      assert.equal(yearMismatch.originalTaxYear, 2025);
      assert.equal(yearMismatch.latestTaxYear, 2026);
    }
  });

  it("detects when a saved location snapshot is missing entitled historical data so Load hydrates automatically", () => {
    const baseResult = {
      incomeBenchmark: {},
      salesTax: {},
      provenance: {},
      propertyTax: {
        historicalTrend: [
          {
            versionLabel: "acs-5yr-2024",
            periodLabel: "2020–2024 ACS 5-Year",
            acsStartYear: 2020,
            acsEndYear: 2024,
            effectiveRatePpm: 5000,
            estimatedAnnualTaxCents: 250_000,
            availability: "VERIFIED",
          },
        ],
      },
    } as unknown as StateLocalTaxResult;

    const emptyHistoryResult = {
      ...baseResult,
      propertyTax: { historicalTrend: [] },
    } as unknown as StateLocalTaxResult;

    assert.equal(
      hasEntitledCompleteSnapshot(
        { location: { stateCode: "AL", countyFips: "01001" }, result: baseResult },
        "pro",
      ),
      true,
    );
    assert.equal(
      hasEntitledCompleteSnapshot(
        { location: { stateCode: "AL", countyFips: "01001" }, result: emptyHistoryResult },
        "pro",
      ),
      false,
    );
    assert.equal(
      hasEntitledCompleteSnapshot(
        { location: { stateCode: "AL", countyFips: "01001" }, result: emptyHistoryResult },
        "power",
      ),
      false,
    );
    assert.equal(
      hasEntitledCompleteSnapshot(
        { location: { stateCode: "AL", countyFips: "01001" }, result: emptyHistoryResult },
        "free",
      ),
      true,
    );
  });
});
