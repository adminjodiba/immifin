import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCompleteTaxInsights,
  buildKnownTaxInsights,
} from "./insights";

const base = {
  annualHouseholdIncomeCents: 120_000_00,
  annualTakeHomeCents: 90_000_00,
  monthlyTakeHomeCents: 750_000,
  savingsRateBasisPoints: 2_900,
  monthlyHousingCents: 280_000,
  expenses: [
    { label: "Housing", value: 280_000 },
    { label: "Food", value: 120_000 },
    { label: "Transportation", value: 80_000 },
  ],
  displayPeriod: "monthly" as const,
} as const;

describe("Take-Home Pay insight presentation", () => {
  it("derives complete-tax percentages from actual results instead of a hardcoded value", () => {
    const insights = buildCompleteTaxInsights(base);
    assert.equal(insights.title, "Key insights");
    assert.deepEqual(insights.items, [
      "You keep about 75% of your income after taxes.",
      "Your housing cost is 37% of your after-tax take-home pay.",
      "Your potential savings rate is 29%.",
    ]);
  });

  it("uses only supplied known-tax values", () => {
    const insights = buildKnownTaxInsights({ ...base, annualTakeHomeCents: 95_000_00, monthlyTakeHomeCents: 790_000, savingsRateBasisPoints: 1_250 });
    assert.equal(insights.title, "Known-tax insights");
    assert.deepEqual(insights.items, [
      "Your housing cost is 35% of your known-tax take-home pay.",
      "Your known-tax savings rate is 13%.",
      "Your largest entered monthly expense is Housing ($2,800.00).",
    ]);
  });

  it("does not divide by zero or present a rate when income or take-home is zero", () => {
    const insights = buildKnownTaxInsights({ ...base, annualHouseholdIncomeCents: 0, annualTakeHomeCents: 0, monthlyTakeHomeCents: 0, savingsRateBasisPoints: 0 });
    assert.deepEqual(insights.items.slice(0, 2), [
      "Housing share is unavailable because known-tax take-home is $0 or less.",
      "Your known-tax savings rate is unavailable because household income is $0.",
    ]);
  });

  it("handles zero expenses and negative savings without misleading percentages", () => {
    const zeroExpenses = buildKnownTaxInsights({ ...base, expenses: [{ label: "Housing", value: 0 }, { label: "Food", value: 0 }] });
    assert.equal(zeroExpenses.items[2], "Your entered monthly expenses total $0.00.");

    const negativeSavings = buildKnownTaxInsights({ ...base, savingsRateBasisPoints: -1_275 });
    assert.equal(negativeSavings.items[1], "Your known-tax savings rate is -13%.");
  });

  it("presents the known-tax monetary insight in the selected display period", () => {
    const yearly = buildKnownTaxInsights({ ...base, displayPeriod: "yearly" });
    assert.equal(yearly.items[2], "Your largest entered yearly expense is Housing ($33,600.00).");
  });
});