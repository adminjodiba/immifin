import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { calculateTakeHomePay } from "./calculate";
import { calculateSavedScenarioComparison } from "./comparison";
import { displayPeriodAmount } from "./displayPeriod";
import { getJurisdictionLabel } from "./jurisdictions";
import {
  buildStateLocalTaxPresentation,
  prepareScenarioComparisonPresentation,
  summarizeStateLocalTaxes,
  type StateLocalTaxBreakdownSlice,
} from "./taxSummary";
import type { TaxComponentAvailability, TaxDataAvailability } from "./types";

const cents = (value: number) => value as MoneyCents;

function calculate(stateCode: string) {
  const result = calculateTakeHomePay({
    taxYear: 2026,
    filingStatus: "single",
    stateCode,
    fullYearResidentConfirmed: true,
    earner1AnnualW2IncomeCents: cents(10_000_000),
    monthlyHousingCents: cents(200_000),
    monthlyLivingExpensesCents: cents(100_000),
  });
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

function avail(availability: TaxDataAvailability, message: string | null = null): TaxComponentAvailability {
  return { availability, source: "Synthetic authority", message };
}

function makeSlice(params: {
  stateIncome: [TaxDataAvailability, MoneyCents | null, string?];
  statePayroll: [TaxDataAvailability, MoneyCents | null, string?];
  localIncome: [TaxDataAvailability, MoneyCents | null, string?];
  localPayroll: [TaxDataAvailability, MoneyCents | null, string?];
}): StateLocalTaxBreakdownSlice {
  return {
    stateIncomeTaxCents: params.stateIncome[1],
    stateEmployeePayrollTaxCents: params.statePayroll[1],
    localIncomeTaxCents: params.localIncome[1],
    localEmployeePayrollTaxCents: params.localPayroll[1],
    taxComponentAvailability: {
      federalIncomeTax: avail("VERIFIED"),
      socialSecurity: avail("VERIFIED"),
      medicare: avail("VERIFIED"),
      additionalMedicare: avail("VERIFIED"),
      stateIncomeTax: avail(params.stateIncome[0], params.stateIncome[2] ?? null),
      stateEmployeePayrollTax: avail(params.statePayroll[0], params.statePayroll[2] ?? null),
      localIncomeTax: avail(params.localIncome[0], params.localIncome[2] ?? null),
      localEmployeePayrollTax: avail(params.localPayroll[0], params.localPayroll[2] ?? null),
    },
  };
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

describe("FIN-01-TAX-016B — Reusable State & Local Tax Presentation & Comparison Safeguards", () => {
  it("classifies all five presentation statuses accurately and respects annual/monthly display conversion", () => {
    // 1. COMPLETE_CALCULATED (positive tax + monthly conversion)
    const completeCalculated = buildStateLocalTaxPresentation(
      makeSlice({
        stateIncome: ["VERIFIED", cents(307_000), "Verified 2026 state income tax."],
        statePayroll: ["NOT_APPLICABLE", cents(0)],
        localIncome: ["NOT_APPLICABLE", cents(0)],
        localPayroll: ["NOT_APPLICABLE", cents(0)],
      }),
      "yearly",
      "PA",
    );
    assert.equal(completeCalculated.status, "COMPLETE_CALCULATED");
    assert.equal(completeCalculated.annualKnownSubtotalCents, 307_000);
    assert.equal(completeCalculated.primaryDisplay, "- $3,070.00");
    assert.equal(completeCalculated.isDeduction, true);
    assert.equal(completeCalculated.hasUnavailableComponents, false);
    assert.equal(completeCalculated.badgeLabel, null);
    assert.equal(completeCalculated.comparisonValueLabel, "- $3,070.00");
    assert.equal(completeCalculated.comparisonSubLabel, "Complete");

    const completeCalculatedMonthly = buildStateLocalTaxPresentation(
      makeSlice({
        stateIncome: ["VERIFIED", cents(307_000)],
        statePayroll: ["NOT_APPLICABLE", cents(0)],
        localIncome: ["NOT_APPLICABLE", cents(0)],
        localPayroll: ["NOT_APPLICABLE", cents(0)],
      }),
      "monthly",
      "PA",
    );
    assert.equal(completeCalculatedMonthly.displayKnownSubtotalCents, 25_583);
    assert.equal(completeCalculatedMonthly.primaryDisplay, "- $255.83");
    assert.equal(completeCalculatedMonthly.components[0].formattedValue, "- $255.83");

    // 1b. COMPLETE_CALCULATED with verified $0 liability (distinguishable from NOT_APPLICABLE and UNAVAILABLE)
    const verifiedZeroComplete = buildStateLocalTaxPresentation(
      makeSlice({
        stateIncome: ["VERIFIED", cents(0), "100% credit reduced liability to $0.00."],
        statePayroll: ["NOT_APPLICABLE", cents(0)],
        localIncome: ["NOT_APPLICABLE", cents(0)],
        localPayroll: ["NOT_APPLICABLE", cents(0)],
      }),
      "yearly",
      "PA",
    );
    assert.equal(verifiedZeroComplete.status, "COMPLETE_CALCULATED");
    assert.equal(verifiedZeroComplete.primaryDisplay, "$0.00");
    assert.equal(verifiedZeroComplete.isDeduction, false);
    assert.equal(verifiedZeroComplete.badgeLabel, "Verified zero");
    assert.equal(verifiedZeroComplete.components[0].formattedValue, "Verified zero ($0.00)");

    // 2. COMPLETE_NOT_APPLICABLE (e.g., future fully authorized Texas)
    const completeNotApplicable = buildStateLocalTaxPresentation(
      makeSlice({
        stateIncome: ["NOT_APPLICABLE", cents(0), "Texas imposes no personal income tax."],
        statePayroll: ["NOT_APPLICABLE", cents(0)],
        localIncome: ["NOT_APPLICABLE", cents(0)],
        localPayroll: ["NOT_APPLICABLE", cents(0)],
      }),
      "yearly",
      "TX",
    );
    assert.equal(completeNotApplicable.status, "COMPLETE_NOT_APPLICABLE");
    assert.equal(completeNotApplicable.annualKnownSubtotalCents, 0);
    assert.equal(completeNotApplicable.primaryDisplay, "$0.00");
    assert.equal(completeNotApplicable.isDeduction, false);
    assert.equal(completeNotApplicable.hasUnavailableComponents, false);
    assert.equal(completeNotApplicable.badgeLabel, "No state or local wage tax");
    assert.equal(completeNotApplicable.components[0].formattedValue, "Not applicable");

    // 3. PARTIAL_CALCULATED (e.g., California SDI/PFL verified while PIT & local unavailable)
    const partialCalculated = buildStateLocalTaxPresentation(
      makeSlice({
        stateIncome: ["UNAVAILABLE", null, "California PIT requires DE 4 withholding elections."],
        statePayroll: ["VERIFIED", cents(130_000), "California SDI/PFL at 1.3%."],
        localIncome: ["UNAVAILABLE", null],
        localPayroll: ["UNAVAILABLE", null],
      }),
      "monthly",
      "CA",
    );
    assert.equal(partialCalculated.status, "PARTIAL_CALCULATED");
    assert.equal(partialCalculated.annualKnownSubtotalCents, 130_000);
    assert.equal(partialCalculated.displayKnownSubtotalCents, 10_833);
    assert.equal(partialCalculated.primaryDisplay, "- $108.33");
    assert.equal(partialCalculated.isDeduction, true);
    assert.equal(partialCalculated.hasUnavailableComponents, true);
    assert.equal(partialCalculated.badgeLabel, "Partial · 1 of 4 known");
    assert.equal(partialCalculated.includedComponents.length, 1);
    assert.equal(partialCalculated.unavailableComponents.length, 3);
    assert.equal(partialCalculated.includedComponents[0].shortLabel, "California SDI/PFL");
    assert.equal(partialCalculated.unavailableComponents[0].shortLabel, "California PIT");

    // 4. PARTIAL_NOT_APPLICABLE (e.g., synthetic authorized TX state income tax before local/payroll)
    const partialNotApplicable = buildStateLocalTaxPresentation(
      makeSlice({
        stateIncome: ["NOT_APPLICABLE", cents(0), "Texas imposes no personal wage income tax."],
        statePayroll: ["UNAVAILABLE", null],
        localIncome: ["UNAVAILABLE", null],
        localPayroll: ["UNAVAILABLE", null],
      }),
      "yearly",
      "TX",
    );
    assert.equal(partialNotApplicable.status, "PARTIAL_NOT_APPLICABLE");
    assert.equal(partialNotApplicable.annualKnownSubtotalCents, 0);
    assert.equal(partialNotApplicable.primaryDisplay, "$0.00");
    assert.equal(partialNotApplicable.isDeduction, false);
    assert.equal(partialNotApplicable.hasUnavailableComponents, true);
    assert.equal(partialNotApplicable.badgeLabel, "Partial · No state income tax");
    assert.equal(partialNotApplicable.includedComponents.length, 1);
    assert.equal(partialNotApplicable.unavailableComponents.length, 3);
    assert.equal(partialNotApplicable.comparisonValueLabel, "$0.00");
    assert.equal(partialNotApplicable.comparisonSubLabel, "No state income tax · Partial (1 of 4)");

    // 5. ALL_UNAVAILABLE (never converted to zero!)
    const allUnavailable = buildStateLocalTaxPresentation(
      makeSlice({
        stateIncome: ["UNAVAILABLE", null],
        statePayroll: ["UNAVAILABLE", null],
        localIncome: ["UNAVAILABLE", null],
        localPayroll: ["UNAVAILABLE", null],
      }),
      "yearly",
      "PA",
    );
    assert.equal(allUnavailable.status, "ALL_UNAVAILABLE");
    assert.equal(allUnavailable.annualKnownSubtotalCents, null);
    assert.equal(allUnavailable.displayKnownSubtotalCents, null);
    assert.equal(allUnavailable.primaryDisplay, "Unavailable");
    assert.equal(allUnavailable.isDeduction, false);
    assert.equal(allUnavailable.hasUnavailableComponents, true);
    assert.equal(allUnavailable.badgeLabel, "4 components excluded");
    assert.equal(allUnavailable.badgeLabel?.includes("Unavailable"), false);
    assert.equal(allUnavailable.includedComponents.length, 0);
    assert.equal(allUnavailable.unavailableComponents.length, 4);
  });

  it("preserves current TX, CA, PA, and IN runtime calculation numbers unchanged while presenting accurate coverage", () => {
    const tx = calculate("TX");
    const ca = calculate("CA");
    const pa = calculate("PA");
    const indiana = calculate("IN");

    // Existing authorized 2026.2 numbers remain 100% unchanged
    assert.equal(tx.verifiedTaxSubtotalCents, 2_082_000);
    assert.equal(tx.annualKnownTaxTakeHomeCents, 7_918_000);
    assert.equal(tx.annualTakeHomeCents, null);
    assert.equal(ca.stateEmployeePayrollTaxCents, 130_000);
    assert.equal(ca.verifiedTaxSubtotalCents, 2_212_000);
    assert.equal(ca.annualKnownTaxTakeHomeCents, 7_788_000);
    assert.equal(ca.annualTakeHomeCents, null);
    assert.equal(pa.verifiedTaxSubtotalCents, 2_082_000);
    assert.equal(indiana.verifiedTaxSubtotalCents, 2_082_000);

    const txPres = buildStateLocalTaxPresentation(tx, "yearly", "TX");
    assert.equal(txPres.status, "PARTIAL_NOT_APPLICABLE");
    assert.equal(txPres.primaryDisplay, "$0.00");
    assert.equal(txPres.badgeLabel, "Partial · 3 of 4 not applicable");
    assert.equal(txPres.annualKnownSubtotalCents, 0);
    assert.equal(
      txPres.components[0].explanation,
      "Not yet supported for this state; excluded from totals (not assumed $0).",
    );
    assert.equal(
      txPres.components[2].explanation,
      "No local individual wage income tax applies in this jurisdiction.",
    );

    const caPresYearly = buildStateLocalTaxPresentation(ca, "yearly", "CA");
    assert.equal(caPresYearly.status, "PARTIAL_CALCULATED");
    assert.equal(caPresYearly.primaryDisplay, "- $1,300.00");
    assert.equal(caPresYearly.badgeLabel, "Partial · 1 of 4 known");
    assert.equal(
      caPresYearly.components[0].explanation,
      "California PIT requires DE 4 withholding details; excluded from totals.",
    );
    assert.equal(
      caPresYearly.components[1].explanation,
      "California SDI/PFL is included at the verified 2026 employee rate.",
    );
    const caPresMonthly = buildStateLocalTaxPresentation(ca, "monthly", "CA");
    assert.equal(caPresMonthly.primaryDisplay, "- $108.33");

    const paPres = buildStateLocalTaxPresentation(pa, "yearly", "PA");
    assert.equal(paPres.status, "ALL_UNAVAILABLE");
    assert.equal(paPres.primaryDisplay, "Unavailable");
    assert.equal(paPres.badgeLabel, "4 components excluded");

    const inPres = buildStateLocalTaxPresentation(indiana, "yearly", "IN");
    assert.equal(inPres.status, "PARTIAL_NOT_APPLICABLE");
    assert.equal(inPres.primaryDisplay, "$0.00");
    assert.equal(inPres.badgeLabel, "Partial · 1 of 4 not applicable");

    // All customer-facing component explanations remain concise (<= 95 chars)
    for (const pres of [txPres, caPresYearly, paPres, inPres]) {
      for (const item of pres.components) {
        assert.ok(item.explanation.length > 0 && item.explanation.length <= 95, item.explanation);
      }
    }
  });

  it("suppresses financial winner indicators and superiority rankings whenever any compared scenario has incomplete coverage", () => {
    const baseInput = {
      taxYear: 2026,
      filingStatus: "single" as const,
      earner1AnnualW2IncomeCents: 10_000_000,
      earner2AnnualW2IncomeCents: null,
      monthlyHousingCents: 200_000,
      monthlyLivingExpensesCents: 100_000,
      expenseBreakdownCents: {
        food: 40_000,
        transportation: 20_000,
        utilities: 10_000,
        childcare: 0,
        healthcare: 20_000,
        other: 10_000,
      },
    };
    const makeSaved = (id: string, stateCode: string) => ({
      id,
      name: `${stateCode} Plan`,
      taxRulesetId: null,
      input: { ...baseInput, stateCode },
      calculation: {
        rulesetId: "us-federal-w2-2026-v2-dependent-credits",
        rulesetVersion: "2026.2",
        taxYear: 2026,
      },
    });

    // CA selected FIRST (lower known-tax take-home $77,880), TX selected SECOND ($79,180):
    // Because coverage is incomplete, CA must remain FIRST (selection order preserved) and no winner indicators shown.
    const liveComparison = calculateSavedScenarioComparison([
      makeSaved("ca-id", "CA"),
      makeSaved("tx-id", "TX"),
    ]);
    const incompletePres = prepareScenarioComparisonPresentation(liveComparison.scenarios);
    assert.equal(incompletePres.allScenariosComplete, false);
    assert.equal(incompletePres.showFinancialWinnerIndicators, false);
    assert.equal(incompletePres.highestTakeHomeCents, null);
    assert.deepEqual(
      incompletePres.orderedScenarios.map((s) => s.id),
      ["ca-id", "tx-id"],
    );
    assert.match(incompletePres.incompleteCoverageNotice ?? "", /Incomplete tax coverage/i);

    // Mixed complete + incomplete: STILL suppresses ranking & winner indicators!
    const mixedPres = prepareScenarioComparisonPresentation([
      {
        id: "complete-low",
        result: {
          completeTotalsAvailable: true,
          annualKnownTaxTakeHomeCents: cents(7_500_000),
          annualTakeHomeCents: cents(7_500_000),
        },
      },
      {
        id: "incomplete-high",
        result: {
          completeTotalsAvailable: false,
          annualKnownTaxTakeHomeCents: cents(7_918_000),
          annualTakeHomeCents: null,
        },
      },
    ]);
    assert.equal(mixedPres.allScenariosComplete, false);
    assert.equal(mixedPres.showFinancialWinnerIndicators, false);
    assert.equal(mixedPres.highestTakeHomeCents, null);
    assert.deepEqual(
      mixedPres.orderedScenarios.map((s) => s.id),
      ["complete-low", "incomplete-high"],
    );

    // All scenarios complete: enables highest-first ranking and winner reference amount
    const completePres = prepareScenarioComparisonPresentation([
      {
        id: "complete-low",
        result: {
          completeTotalsAvailable: true,
          annualKnownTaxTakeHomeCents: cents(7_500_000),
          annualTakeHomeCents: cents(7_500_000),
        },
      },
      {
        id: "complete-high",
        result: {
          completeTotalsAvailable: true,
          annualKnownTaxTakeHomeCents: cents(8_100_000),
          annualTakeHomeCents: cents(8_100_000),
        },
      },
    ]);
    assert.equal(completePres.allScenariosComplete, true);
    assert.equal(completePres.showFinancialWinnerIndicators, true);
    assert.equal(completePres.highestTakeHomeCents, cents(8_100_000));
    assert.equal(completePres.incompleteCoverageNotice, null);
    assert.deepEqual(
      completePres.orderedScenarios.map((s) => s.id),
      ["complete-high", "complete-low"],
    );
  });

  it("resolves US state and DC display names from the jurisdiction catalog instead of international country codes", () => {
    assert.equal(getJurisdictionLabel("TX"), "Texas");
    assert.equal(getJurisdictionLabel("CA"), "California");
    assert.equal(getJurisdictionLabel("PA"), "Pennsylvania");
    assert.equal(getJurisdictionLabel("IN"), "Indiana");
    assert.equal(getJurisdictionLabel("DC"), "District of Columbia");
    assert.equal(getJurisdictionLabel(" ca "), "California");
  });
});
