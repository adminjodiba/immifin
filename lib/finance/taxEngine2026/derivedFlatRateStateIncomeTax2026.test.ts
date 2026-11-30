import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { evaluateDerivedFlatRateStateIncomeTax2026 } from "./derivedFlatRateStateIncomeTax2026";

const cents = (value: number) => value as MoneyCents;
const base = (stateCode: "GA" | "IA" | "LA" | "MS" | "NC", income: number, filingStatus = "single", facts: Record<string, boolean | number | string> = {}) => ({ taxYear: 2026 as const, filingStatus: filingStatus as "single", geography: { residenceStateCode: stateCode }, earners: [{ id: "one", annualW2WagesCents: cents(income) }], householdStateSpecificFacts: { [`${stateCode}-2026-residency`]: "FULL_YEAR_RESIDENT", ...facts } });
describe("pending-review gross-W-2 to state-tax composition", () => {
  it("validates Georgia's 4.99% and $15,000 single deduction with the $100,000 illustration", () => {
    const result = evaluateDerivedFlatRateStateIncomeTax2026("GA", base("GA", 10_000_000, "single", { "GA-2026-additionsCents": 0, "GA-2026-subtractionsCents": 0 }));
    assert.equal(result.derivation.taxableIncomeCents, 8_500_000);
    assert.equal(result.taxBeforeCreditsCents, 424_150);
    assert.equal(result.supportedAnnualLiabilityCalculable, false);
  });
  it("calculates tax before credits for ordinary supported Georgia and North Carolina W-2 inputs across requested income points", () => {
    const incomes = [2_500_000, 5_000_000, 10_000_000, 18_000_000, 25_000_000, 50_000_000];
    const gaExpected = [49_900, 174_650, 424_150, 823_350, 1_172_650, 2_420_150];
    const ncExpected = [48_878, 148_628, 348_128, 667_328, 946_628, 1_944_128];
    incomes.forEach((income, index) => {
      assert.equal(evaluateDerivedFlatRateStateIncomeTax2026("GA", base("GA", income, "single", { "GA-2026-additionsCents": 0, "GA-2026-subtractionsCents": 0 })).taxBeforeCreditsCents, gaExpected[index]);
      assert.equal(evaluateDerivedFlatRateStateIncomeTax2026("NC", base("NC", income, "single", { "NC-2026-additionsCents": 0, "NC-2026-subtractionsCents": 0, "NC-2026-childDeductionCents": 0 })).taxBeforeCreditsCents, ncExpected[index]);
    });
  });
  it("handles married/two-earner Georgia and preserves known partial/unavailable coverage", () => {
    const result = evaluateDerivedFlatRateStateIncomeTax2026("GA", { ...base("GA", 10_000_000, "marriedFilingJointly", { "GA-2026-additionsCents": 0, "GA-2026-subtractionsCents": 0 }), earners: [{ id: "one", annualW2WagesCents: cents(5_000_000) }, { id: "two", annualW2WagesCents: cents(5_000_000) }] });
    assert.equal(result.taxBeforeCreditsCents, 349_300);
    assert.equal(evaluateDerivedFlatRateStateIncomeTax2026("IA", base("IA", 10_000_000)).taxBeforeCreditsCents, null);
    assert.equal(evaluateDerivedFlatRateStateIncomeTax2026("LA", base("LA", 10_000_000)).taxBeforeCreditsCents, null);
    assert.equal(evaluateDerivedFlatRateStateIncomeTax2026("MS", base("MS", 10_000_000, "marriedFilingJointly", { "MS-2026-qualifyingDependentCount": 0, "MS-2026-itemizedDeductionsCents": 0, "MS-2026-noOtherAdjustmentsConfirmed": true })).taxBeforeCreditsCents, null);
  });
  it("calculates Mississippi single tax before credits at its zero-tax threshold and above", () => {
    const facts = { "MS-2026-qualifyingDependentCount": 0, "MS-2026-itemizedDeductionsCents": 0, "MS-2026-noOtherAdjustmentsConfirmed": true };
    assert.equal(evaluateDerivedFlatRateStateIncomeTax2026("MS", base("MS", 1_830_000, "single", facts)).taxBeforeCreditsCents, 0);
    assert.equal(evaluateDerivedFlatRateStateIncomeTax2026("MS", base("MS", 1_830_025, "single", facts)).taxBeforeCreditsCents, 1);
  });
});