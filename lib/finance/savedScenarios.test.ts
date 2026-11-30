import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizeScenarioName,
  SAVED_SCENARIO_NAME_MAX_LENGTH,
  savedScenarioLimit,
  validateScenarioName,
  validateTakeHomePaySavingsScenarioInput,
} from "./savedScenarios";

const validInput = {
  taxYear: 2026,
  filingStatus: "single",
  stateCode: " tx ",
  earner1AnnualW2IncomeCents: 10_000_000,
  earner2AnnualW2IncomeCents: null,
  monthlyHousingCents: 200_000,
  monthlyLivingExpensesCents: 100_000,
  expenseBreakdownCents: { food: 40_000, transportation: 20_000, utilities: 10_000, childcare: 0, healthcare: 20_000, other: 10_000 },
};

describe("saved Finance scenarios", () => {
  it("normalizes duplicate names by surrounding whitespace and capitalization", () => {
    assert.equal(normalizeScenarioName("  First Plan  "), "first plan");
    assert.deepEqual(validateScenarioName("  First   Plan "), { ok: true, name: "First Plan" });
  });

  it("uses the same case-insensitive, whitespace-collapsed duplicate semantics for create and rename validation", () => {
    assert.equal(normalizeScenarioName("First Plan"), normalizeScenarioName(" first   plan "));
    assert.equal(normalizeScenarioName("FIRST PLAN"), normalizeScenarioName("first plan"));
  });

  it("rejects empty and oversized names", () => {
    assert.equal(validateScenarioName("   ").ok, false);
    assert.equal(validateScenarioName("x".repeat(SAVED_SCENARIO_NAME_MAX_LENGTH)).ok, true);
    assert.equal(validateScenarioName("x".repeat(SAVED_SCENARIO_NAME_MAX_LENGTH + 1)).ok, false);
  });

  it("accepts only valid deterministic calculator inputs and derives metadata", () => {
    const result = validateTakeHomePaySavingsScenarioInput(validInput);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.input.stateCode, "TX");
    assert.equal(result.calculation.rulesetId, "us-federal-w2-2026-v2-dependent-credits");
  });

  it("rejects outputs and unsupported tax years instead of persisting them", () => {
    assert.equal(validateTakeHomePaySavingsScenarioInput({ ...validInput, output: { annualTakeHome: 1 } }).ok, false);
    assert.equal(validateTakeHomePaySavingsScenarioInput({ ...validInput, taxYear: 2027 }).ok, false);
  });

  it("rejects an expense breakdown that does not match the saved aggregate", () => {
    assert.equal(validateTakeHomePaySavingsScenarioInput({ ...validInput, expenseBreakdownCents: { ...validInput.expenseBreakdownCents, food: 1 } }).ok, false);
  });

  it("uses the approved server-side limits", () => {
    assert.equal(savedScenarioLimit("pro"), 5);
    assert.equal(savedScenarioLimit("power"), 20);
  });
});