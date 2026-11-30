import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateTakeHomePayComparison, rankSavedScenarioComparisonScenarios } from "./comparison";

const base = {
  taxYear: 2026,
  filingStatus: "single" as const,
  earner1AnnualW2IncomeCents: 10_000_000,
  earner2AnnualW2IncomeCents: null,
  monthlyHousingCents: 200_000,
  monthlyLivingExpensesCents: 100_000,
  expenseBreakdownCents: { food: 40_000, transportation: 20_000, utilities: 10_000, childcare: 0, healthcare: 20_000, other: 10_000 },
};

describe("Take-Home Pay scenario comparison", () => {
  it("calculates each scenario independently through the existing engine", () => {
    const comparison = calculateTakeHomePayComparison({ ...base, stateCode: "TX" }, { ...base, stateCode: "CA", earner1AnnualW2IncomeCents: 12_000_000 });
    assert.equal(comparison.left.result.annualHouseholdIncomeCents, 10_000_000);
    assert.equal(comparison.right.result.annualHouseholdIncomeCents, 12_000_000);
    assert.notEqual(comparison.left.result.verifiedTaxSubtotalCents, comparison.right.result.verifiedTaxSubtotalCents);
  });

  it("keeps jurisdiction coverage and exclusions independent for each side", () => {
    const comparison = calculateTakeHomePayComparison({ ...base, stateCode: "TX" }, { ...base, stateCode: "WA" });
    assert.deepEqual(comparison.left.unavailableComponents, ["State income tax", "State employee payroll tax", "Local income tax", "Local employee payroll tax"]);
    assert.deepEqual(comparison.right.unavailableComponents, ["State income tax", "State employee payroll tax", "Local income tax", "Local employee payroll tax"]);
  });


  it("ranks known-tax take-home highest first while preserving selection order for ties", () => {
    const scenarios = [
      { id: "first-tie", result: { annualKnownTaxTakeHomeCents: 900 } },
      { id: "highest", result: { annualKnownTaxTakeHomeCents: 1_100 } },
      { id: "second-tie", result: { annualKnownTaxTakeHomeCents: 900 } },
      { id: "unavailable", result: { annualKnownTaxTakeHomeCents: null } },
    ] as const;
    assert.deepEqual(rankSavedScenarioComparisonScenarios(scenarios).map((scenario) => scenario.id), ["highest", "first-tie", "second-tie", "unavailable"]);
  });

  it("supports two, three, and four ranked scenario columns", () => {
    const scenarios = [
      { id: "one", result: { annualKnownTaxTakeHomeCents: 100 } },
      { id: "two", result: { annualKnownTaxTakeHomeCents: 300 } },
      { id: "three", result: { annualKnownTaxTakeHomeCents: 200 } },
      { id: "four", result: { annualKnownTaxTakeHomeCents: 0 } },
    ] as const;
    assert.deepEqual(rankSavedScenarioComparisonScenarios(scenarios.slice(0, 2)).map((scenario) => scenario.id), ["two", "one"]);
    assert.deepEqual(rankSavedScenarioComparisonScenarios(scenarios.slice(0, 3)).map((scenario) => scenario.id), ["two", "three", "one"]);
    assert.deepEqual(rankSavedScenarioComparisonScenarios(scenarios).map((scenario) => scenario.id), ["two", "three", "one", "four"]);
  });

  it("compares known-tax values without manufacturing complete after-all-tax totals", () => {
    const comparison = calculateTakeHomePayComparison({ ...base, stateCode: "CA" }, { ...base, stateCode: "TX" });
    assert.equal(comparison.left.result.completeTotalsAvailable, false);
    assert.equal(comparison.right.result.completeTotalsAvailable, false);
    assert.equal(comparison.left.result.annualTakeHomeCents, null);
    assert.equal(comparison.right.result.annualSavingsCents, null);
    assert.notEqual(comparison.left.result.annualKnownTaxTakeHomeCents, null);
    assert.notEqual(comparison.right.result.annualKnownTaxSavingsCents, null);
  });
});