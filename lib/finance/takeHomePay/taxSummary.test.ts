import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { calculateTakeHomePay } from "./calculate";
import { displayPeriodAmount } from "./displayPeriod";
import { summarizeStateLocalTaxes } from "./taxSummary";

const cents = (value: number) => value as MoneyCents;

function calculate(stateCode: string) {
  const result = calculateTakeHomePay({ taxYear: 2026, filingStatus: "single", stateCode, earner1AnnualW2IncomeCents: cents(10_000_000) });
  assert.equal(result.status, "ok");
  if (result.status !== "ok") throw new Error(stateCode);
  return result.value;
}

function summaryFor(stateCode: string) {
  const value = calculate(stateCode);
  return summarizeStateLocalTaxes([
    { availability: value.taxComponentAvailability.stateIncomeTax.availability, annualCents: value.stateIncomeTaxCents },
    { availability: value.taxComponentAvailability.stateEmployeePayrollTax.availability, annualCents: value.stateEmployeePayrollTaxCents },
    { availability: value.taxComponentAvailability.localIncomeTax.availability, annualCents: value.localIncomeTaxCents },
    { availability: value.taxComponentAvailability.localEmployeePayrollTax.availability, annualCents: value.localEmployeePayrollTaxCents },
  ]);
}

describe("Take-Home Pay four-card state/local presentation", () => {
  it("marks an all-unresolved state/local set unavailable with no known subtotal", () => {
    const summary = summarizeStateLocalTaxes([
      { availability: "UNAVAILABLE", annualCents: null },
      { availability: "UNAVAILABLE", annualCents: null },
      { availability: "UNAVAILABLE", annualCents: null },
      { availability: "UNAVAILABLE", annualCents: null },
    ]);
    assert.equal(summary.annualKnownComponentsCents, 0);
    assert.equal(summary.hasUnavailableComponents, true);
  });

  it("shows an authorized zero subtotal as partial when other components remain unresolved", () => {
    const summary = summarizeStateLocalTaxes([
      { availability: "NOT_APPLICABLE", annualCents: null },
      { availability: "UNAVAILABLE", annualCents: null },
      { availability: "NOT_APPLICABLE", annualCents: null },
      { availability: "UNAVAILABLE", annualCents: null },
    ]);
    assert.equal(summary.annualKnownComponentsCents, 0);
    assert.equal(summary.hasUnavailableComponents, true);
  });

  it("retains a positive known subtotal as partial when another component remains unresolved", () => {
    const summary = summarizeStateLocalTaxes([
      { availability: "VERIFIED", annualCents: cents(12_345) },
      { availability: "UNAVAILABLE", annualCents: null },
      { availability: "NOT_APPLICABLE", annualCents: null },
      { availability: "NOT_APPLICABLE", annualCents: null },
    ]);
    assert.equal(summary.annualKnownComponentsCents, 12_345);
    assert.equal(summary.hasUnavailableComponents, true);
  });

  it("keeps unauthorized Texas components unavailable instead of treating them as zero", () => {
    const summary = summaryFor("TX");
    assert.equal(summary.annualKnownComponentsCents, 0);
    assert.equal(summary.hasUnavailableComponents, true);
  });

  it("includes verified California SDI/PFL but flags unavailable PIT and local components", () => {
    const value = calculate("CA");
    const summary = summaryFor("CA");
    assert.equal(summary.annualKnownComponentsCents, value.stateEmployeePayrollTaxCents);
    assert.equal(summary.hasUnavailableComponents, true);
  });

  it("keeps unsupported New York components unavailable instead of treating them as zero", () => {
    const summary = summaryFor("NY");
    assert.equal(summary.annualKnownComponentsCents, 0);
    assert.equal(summary.hasUnavailableComponents, true);
  });

  it("reconciles an all-resolved complete total and uses the existing annual/monthly display conversion", () => {
    const summary = summarizeStateLocalTaxes([
      { availability: "VERIFIED", annualCents: cents(12_345) },
      { availability: "PREVIOUSLY_VERIFIED", annualCents: cents(6_789) },
      { availability: "NOT_APPLICABLE", annualCents: cents(0) },
      { availability: "NOT_APPLICABLE", annualCents: cents(0) },
    ]);
    assert.equal(summary.annualKnownComponentsCents, 19_134);
    assert.equal(summary.hasUnavailableComponents, false);
    assert.equal(displayPeriodAmount(summary.annualKnownComponentsCents, "yearly"), 19_134);
    assert.equal(displayPeriodAmount(summary.annualKnownComponentsCents, "monthly"), 1_595);
  });
});