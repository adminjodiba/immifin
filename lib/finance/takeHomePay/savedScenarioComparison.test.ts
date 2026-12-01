import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateSavedScenarioComparison } from "./comparison";
import {
  canCompareSavedScenarios,
  MAX_SAVED_SCENARIOS_TO_COMPARE,
  selectedSavedScenarios,
  toggleSavedScenarioComparisonSelection,
} from "./savedScenarioComparison";

const input = {
  taxYear: 2026,
  filingStatus: "single" as const,
  stateCode: "TX",
  earner1AnnualW2IncomeCents: 10_000_000,
  earner2AnnualW2IncomeCents: null,
  monthlyHousingCents: 200_000,
  monthlyLivingExpensesCents: 100_000,
  expenseBreakdownCents: { food: 40_000, transportation: 20_000, utilities: 10_000, childcare: 0, healthcare: 20_000, other: 10_000 },
};
const scenario = (id: string, stateCode = "TX") => ({ id, name: `Scenario ${id}`, createdAt: "2026-01-01T00:00:00.000Z", taxRulesetId: null, input: { ...input, stateCode }, calculation: { schemaVersion: 1, engineVersion: "finance-calculation-engine-v1", rulesetId: "us-federal-w2-2026-v1", rulesetVersion: "2026.1" } });

describe("saved scenario comparison selection", () => {
  it("does not allow comparison with 0 or 1 selections", () => {
    assert.equal(canCompareSavedScenarios([]), false);
    assert.equal(canCompareSavedScenarios(["one"]), false);
  });
  it("allows 2 and 4 selections", () => {
    assert.equal(canCompareSavedScenarios(["one", "two"]), true);
    assert.equal(canCompareSavedScenarios(["one", "two", "three", "four"]), true);
  });
  it("holds at four selections and keeps individual removal synchronized", () => {
    const selected = ["one", "two", "three", "four"];
    assert.deepEqual(toggleSavedScenarioComparisonSelection(selected, "five"), selected);
    const afterRemovingTwo = toggleSavedScenarioComparisonSelection(selected, "two");
    assert.deepEqual(afterRemovingTwo, ["one", "three", "four"]);
    assert.equal(afterRemovingTwo.includes("two"), false);
    assert.deepEqual(selectedSavedScenarios([scenario("one"), scenario("two"), scenario("three"), scenario("four")], afterRemovingTwo).map((item) => item.id), ["one", "three", "four"]);
    assert.equal(MAX_SAVED_SCENARIOS_TO_COMPARE, 4);
  });
  it("drops stale selections when saved scenarios are deleted", () => {
    assert.deepEqual(selectedSavedScenarios([scenario("one"), scenario("two")], ["two", "missing", "one"]).map((item) => item.id), ["two", "one"]);
  });
  it("recalculates 2–4 persisted inputs independently and retains exclusions", () => {
    const comparison = calculateSavedScenarioComparison([scenario("one", "TX"), scenario("two", "WA"), scenario("three", "CA"), scenario("four", "TX")]);
    assert.equal(comparison.scenarios.length, 4);
    assert.deepEqual(comparison.scenarios[1].unavailableComponents, ["State income tax", "State employee payroll tax", "Local income tax", "Local employee payroll tax"]);
    assert.ok(comparison.scenarios[2].result.annualKnownTaxTakeHomeCents !== null);
    assert.equal(comparison.scenarios[2].result.annualTakeHomeCents, null);
  });
  it("rejects five or duplicate selections", () => {
    assert.throws(() => calculateSavedScenarioComparison([scenario("one"), scenario("two"), scenario("three"), scenario("four"), scenario("five")]));
    assert.throws(() => calculateSavedScenarioComparison([scenario("one"), scenario("one")]));
  });
});