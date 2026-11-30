import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { displayPeriodAmount } from "./displayPeriod";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";

const cents = (value: number) => value as MoneyCents;

describe("Take-Home Pay display period", () => {
  it("uses annual cent amounts directly for Yearly and rounds annual cents divided by 12 for Monthly", () => {
    assert.equal(displayPeriodAmount(cents(1_234_567), "yearly"), 1_234_567);
    assert.equal(displayPeriodAmount(cents(1_234_567), "monthly"), 102_881);
  });
  it("handles zero and negative savings amounts safely", () => {
    assert.equal(displayPeriodAmount(cents(0), "monthly"), 0);
    assert.equal(displayPeriodAmount(cents(-125), "monthly"), -10);
  });
  it("always derives from the original annual amount so tab changes cannot accumulate rounding drift", () => {
    const annual = 1_000_001;
    assert.equal(displayPeriodAmount(cents(annual), "yearly"), annual);
    assert.equal(displayPeriodAmount(cents(annual), "monthly"), 83_333);
    assert.equal(displayPeriodAmount(cents(annual), "yearly"), annual);
  });
});