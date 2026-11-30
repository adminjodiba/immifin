import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseOptionalNonNegativeMoney, parseRequiredNonNegativeMoney } from "./inputNormalization";

describe("Take-Home Pay input normalization", () => {
  it("requires primary income while accepting a valid formatted amount", () => {
    assert.equal(parseRequiredNonNegativeMoney(""), null);
    assert.equal(parseRequiredNonNegativeMoney("100,000.00"), 10_000_000);
  });

  it("treats blank optional income and expense fields as zero", () => {
    assert.equal(parseOptionalNonNegativeMoney(""), 0);
    assert.equal(parseOptionalNonNegativeMoney("   "), 0);
    assert.equal(parseOptionalNonNegativeMoney("  650.00 "), 65_000);
  });

  it("keeps malformed and negative optional values invalid instead of silently treating them as zero", () => {
    assert.equal(parseOptionalNonNegativeMoney("not-a-number"), null);
    assert.equal(parseOptionalNonNegativeMoney("-1"), null);
  });

  it("accepts the reported $999,999.00 monthly housing value without expanding numeric limits", () => {
    assert.equal(parseOptionalNonNegativeMoney("999,999.00"), 99_999_900);
  });
});