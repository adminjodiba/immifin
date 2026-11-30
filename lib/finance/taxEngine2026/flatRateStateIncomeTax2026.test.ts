import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { evaluateStateWageIncomeTax } from "./stateIncomeTaxEvaluator";
import { PENDING_FLAT_RATE_STATE_INCOME_TAX_2026, currentFlatRateStateIncomeTaxEvidenceSha256, resolvePendingFlatRateStateIncomeTax2026 } from "./flatRateStateIncomeTax2026";

const expected: Record<string, readonly number[]> = { GA: [124750, 249500, 499000, 898200, 1247500, 2495000], IA: [95000, 190000, 380000, 684000, 950000, 1900000], IL: [123750, 247500, 495000, 891000, 1237500, 2475000], IN: [73750, 147500, 295000, 531000, 737500, 1475000], LA: [75000, 150000, 300000, 540000, 750000, 1500000], MS: [60000, 160000, 360000, 680000, 960000, 1960000], NC: [99750, 199500, 399000, 718200, 997500, 1995000], PA: [76750, 153500, 307000, 552600, 767500, 1535000] };
const amounts = [2500000, 5000000, 10000000, 18000000, 25000000, 50000000];
const cents = (value: number) => value as MoneyCents;
const input = (state: string, taxable: number, filingStatus = "single") => ({ taxYear: 2026 as const, filingStatus: filingStatus as "single", geography: { residenceStateCode: state as "GA" }, earners: [{ id: "one", annualW2WagesCents: cents(taxable) }], householdStateSpecificFacts: { [`${state}-2026-taxableIncomeCents`]: cents(taxable), [`${state}-2026-residency`]: "FULL_YEAR_RESIDENT" } });
describe("2026 retained-evidence flat-rate state income-tax definitions", () => {
  it("calculates independently derived annual results across the six requested incomes", () => {
    for (const rule of PENDING_FLAT_RATE_STATE_INCOME_TAX_2026) amounts.forEach((amount, index) => assert.equal(evaluateStateWageIncomeTax(rule, input(rule.stateCode, amount, rule.stateCode === "MS" ? "single" : "single")).annualCents, expected[rule.stateCode]![index]));
  });
  it("enforces Mississippi's threshold immediately below, at, and above $10,000", () => {
    const rule = PENDING_FLAT_RATE_STATE_INCOME_TAX_2026.find((candidate) => candidate.stateCode === "MS")!;
    assert.equal(evaluateStateWageIncomeTax(rule, input("MS", 999999)).annualCents, 0);
    assert.equal(evaluateStateWageIncomeTax(rule, input("MS", 1000000)).annualCents, 0);
    assert.equal(evaluateStateWageIncomeTax(rule, input("MS", 1000001)).annualCents, 0);
    assert.equal(evaluateStateWageIncomeTax(rule, input("MS", 1000025)).annualCents, 1);
  });
  it("requires an explicit supported resident scenario and taxable base rather than assuming W-2 wages", () => {
    const rule = PENDING_FLAT_RATE_STATE_INCOME_TAX_2026[0]!;
    assert.match(evaluateStateWageIncomeTax(rule, { ...input("GA", 2500000), householdStateSpecificFacts: { "GA-2026-residency": "FULL_YEAR_RESIDENT" } }).missingReason ?? "", /Required state-specific fact/);
    assert.match(evaluateStateWageIncomeTax(rule, { ...input("GA", 2500000), householdStateSpecificFacts: { "GA-2026-taxableIncomeCents": cents(2500000), "GA-2026-residency": "NONRESIDENT" } }).missingReason ?? "", /supported scenario/);
  });
  it("uses household taxable-base treatment for married/two-earner flat-rate scenarios and keeps unsupported Mississippi joint treatment unavailable", () => {
    for (const state of ["GA", "IA", "IL", "IN", "LA", "NC", "PA"] as const) {
      const rule = PENDING_FLAT_RATE_STATE_INCOME_TAX_2026.find((candidate) => candidate.stateCode === state)!;
      const married = { ...input(state, 10000000, "marriedFilingJointly"), earners: [{ id: "one", annualW2WagesCents: cents(5000000) }, { id: "two", annualW2WagesCents: cents(5000000) }] };
      assert.equal(evaluateStateWageIncomeTax(rule, married).annualCents, expected[state]![2]);
    }
    const mississippi = PENDING_FLAT_RATE_STATE_INCOME_TAX_2026.find((candidate) => candidate.stateCode === "MS")!;
    assert.match(evaluateStateWageIncomeTax(mississippi, { ...input("MS", 10000000, "marriedFilingJointly"), earners: [{ id: "one", annualW2WagesCents: cents(5000000) }, { id: "two", annualW2WagesCents: cents(5000000) }] }).missingReason ?? "", /filing status/);
  });
  it("remains evidence-hash and reviewer-decision gated", () => {
    assert.equal(resolvePendingFlatRateStateIncomeTax2026("GA", undefined), null);
    assert.equal(resolvePendingFlatRateStateIncomeTax2026("GA", { reviewerAttested: true, reviewerId: "external", jurisdiction: "GA", component: "stateIndividualIncomeTax", evidencePacketSha256: "0".repeat(64), acceptanceRecordSha256: null }), null);
    assert.equal(resolvePendingFlatRateStateIncomeTax2026("GA", { reviewerAttested: true, reviewerId: "external", jurisdiction: "GA", component: "stateIndividualIncomeTax", evidencePacketSha256: currentFlatRateStateIncomeTaxEvidenceSha256(), acceptanceRecordSha256: null })?.stateCode, "GA");
  });
});