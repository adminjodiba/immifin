import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { deriveStateTaxableIncome2026 } from "./stateTaxableIncomeDerivation";

const cents = (value: number) => value as MoneyCents;
const input = (stateCode: "GA" | "IA" | "LA" | "MS" | "NC", income: number, filingStatus = "single", facts: Record<string, boolean | number | string> = {}) => ({ taxYear: 2026 as const, filingStatus: filingStatus as "single", geography: { residenceStateCode: stateCode }, earners: [{ id: "one", annualW2WagesCents: cents(income) }], householdStateSpecificFacts: { [`${stateCode}-2026-residency`]: "FULL_YEAR_RESIDENT", ...facts } });
describe("pending-review 2026 state taxable-income derivation", () => {
  it("derives Georgia from W-2 gross income and the confirmed 2026 standard deduction", () => {
    const result = deriveStateTaxableIncome2026("GA", input("GA", 10_000_000, "single", { "GA-2026-additionsCents": 0, "GA-2026-subtractionsCents": 0 }));
    assert.equal(result.availability, "DERIVED");
    assert.equal(result.taxableIncomeCents, 8_500_000);
  });
  it("does not silently treat Georgia adjustments or credits as zero", () => {
    const result = deriveStateTaxableIncome2026("GA", input("GA", 2_500_000));
    assert.equal(result.availability, "UNAVAILABLE");
    assert.deepEqual(result.missingFactKeys, ["GA-2026-additionsCents", "GA-2026-subtractionsCents"]);
  });
  it("uses Mississippi W-2 gross income, exemptions, deduction, and separate per-spouse taxable bases", () => {
    const facts = { "MS-2026-qualifyingDependentCount": 2, "MS-2026-itemizedDeductionsCents": 0, "MS-2026-noOtherAdjustmentsConfirmed": true };
    const single = deriveStateTaxableIncome2026("MS", input("MS", 5_000_000, "single", facts));
    assert.equal(single.taxableIncomeCents, 3_870_000);
    const joint = deriveStateTaxableIncome2026("MS", { ...input("MS", 10_000_000, "marriedFilingJointly", facts), earners: [{ id: "one", annualW2WagesCents: cents(5_000_000) }, { id: "two", annualW2WagesCents: cents(5_000_000) }] });
    assert.equal(joint.availability, "UNAVAILABLE");
    assert.deepEqual(joint.missingFactKeys, ["MS-2026-perSpouseDeductionAndExemptionAllocation"]);
  });
  it("derives North Carolina from federal AGI, NC deduction, and required adjustment facts", () => {
    const result = deriveStateTaxableIncome2026("NC", input("NC", 10_000_000, "single", { "NC-2026-additionsCents": 0, "NC-2026-subtractionsCents": 0, "NC-2026-childDeductionCents": 0 }));
    assert.equal(result.taxableIncomeCents, 8_725_000);
  });
  it("uses an upstream canonical federal result for Iowa and requires net modifications", () => {
    const result = deriveStateTaxableIncome2026("IA", { ...input("IA", 10_000_000, "single", { "IA-2026-netModificationsCents": -100_000 }), federalIncome: { adjustedGrossIncomeCents: cents(9_000_000), taxableIncomeCents: cents(7_000_000) } });
    assert.equal(result.availability, "PARTIAL");
    assert.equal(result.taxableIncomeCents, 6_900_000);
  });
  it("keeps Louisiana automatic derivation unavailable and rejects unsupported residency", () => {
    assert.equal(deriveStateTaxableIncome2026("LA", input("LA", 10_000_000)).availability, "UNAVAILABLE");
    assert.equal(deriveStateTaxableIncome2026("NC", { ...input("NC", 10_000_000), householdStateSpecificFacts: { "NC-2026-residency": "NONRESIDENT" } }).availability, "UNAVAILABLE");
  });
});