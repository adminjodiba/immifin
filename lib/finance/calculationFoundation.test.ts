import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FINANCE_CALCULATION_ENGINE_VERSION,
  addCents,
  calculationSuccess,
  centsToDollars,
  createCalculationMetadata,
  dollarsToCents,
  scaleCents,
  subtractCents,
  unavailableCalculation,
  unsupportedCalculation,
  validateFiniteNumber,
} from "./calculationFoundation";
import type { MoneyCents } from "./calculationFoundation";

function cents(value: string): MoneyCents {
  const result = dollarsToCents(value);
  assert.equal(result.status, "ok", value);
  if (result.status !== "ok") {
    throw new Error(`Expected valid cents for ${value}.`);
  }

  return result.value;
}

describe("Finance money conversion and arithmetic", () => {
  it("parses decimal dollars into integer cents with explicit half-away-from-zero rounding", () => {
    assert.equal(dollarsToCents("0").value, 0);
    assert.equal(dollarsToCents("-12.34").value, -1234);
    assert.equal(dollarsToCents("1.004").value, 100);
    assert.equal(dollarsToCents("1.005").value, 101);
    assert.equal(dollarsToCents("-1.005").value, -101);
    assert.equal(centsToDollars(cents("1.01")).value, "1.01");
  });

  it("uses deterministic integer-cent arithmetic and decimal scaling", () => {
    const base = dollarsToCents("100.00");
    assert.equal(base.status, "ok");
    if (base.status !== "ok") return;

    assert.equal(addCents(base.value, cents("0.25"), cents("-0.10")).value, 10015);
    assert.equal(subtractCents(base.value, cents("0.25")).value, 9975);
    assert.equal(scaleCents(base.value, "1.075").value, 10750);
    assert.equal(scaleCents(cents("0.01"), "0.5").value, 1);
    assert.equal(scaleCents(cents("-0.01"), "0.5").value, -1);
  });

  it("rejects malformed, non-finite, unsafe, and overflow values", () => {
    assert.equal(dollarsToCents("1,000.00").status, "invalid");
    assert.equal(dollarsToCents(" 1.00").status, "invalid");
    assert.equal(dollarsToCents(Number.POSITIVE_INFINITY).status, "invalid");
    assert.equal(dollarsToCents("90071992547409.92").status, "invalid");
    assert.equal(addCents(Number.MAX_SAFE_INTEGER as MoneyCents, cents("0.01")).status, "invalid");
    assert.equal(scaleCents(Number.MAX_SAFE_INTEGER as MoneyCents, "1").value, Number.MAX_SAFE_INTEGER);
    assert.equal(scaleCents(Number.MAX_SAFE_INTEGER as MoneyCents, "2").status, "invalid");
    assert.equal(scaleCents(cents("0.01"), "1e3").status, "invalid");
  });
});

describe("Finance calculation contracts", () => {
  const metadata = createCalculationMetadata({
    rulesetId: "fixture-ruleset",
    source: "fixture source",
    version: "2026.10",
  });

  it("returns structured validation results without inserting assumptions", () => {
    const invalid = validateFiniteNumber(Number.NaN, { field: "income", minimum: 0 });
    assert.equal(invalid.status, "invalid");
    assert.equal(invalid.status === "invalid" ? invalid.errors[0]?.code : null, "invalid-number");

    const outOfRange = validateFiniteNumber(-1, { field: "income", minimum: 0 });
    assert.equal(outOfRange.status, "invalid");
    assert.equal(outOfRange.status === "invalid" ? outOfRange.errors[0]?.code : null, "out-of-range");
  });

  it("represents unavailable and unsupported states with provenance boundaries", () => {
    const unavailable = unavailableCalculation(
      { code: "out-of-range", field: "income", message: "Income is outside the approved input range." },
      metadata,
      [{ code: "source-stale", message: "Ruleset refresh is required." }],
    );
    const unsupported = unsupportedCalculation("tax", "Tax methodology is not approved.", metadata);

    assert.equal(unavailable.status, "unavailable");
    assert.deepEqual(unavailable.metadata, metadata);
    assert.equal(unavailable.warnings[0]?.code, "source-stale");
    assert.equal(unsupported.status, "unsupported");
    assert.equal(unsupported.errors[0]?.code, "unsupported");
  });

  it("uses stable metadata and produces repeatable results", () => {
    const first = calculationSuccess({ netCents: 12345 }, metadata);
    const second = calculationSuccess({ netCents: 12345 }, metadata);

    assert.deepEqual(first, second);
    assert.equal(first.metadata.engineVersion, FINANCE_CALCULATION_ENGINE_VERSION);
    assert.deepEqual(first.metadata.ruleset, {
      rulesetId: "fixture-ruleset",
      source: "fixture source",
      version: "2026.10",
    });
  });
});
