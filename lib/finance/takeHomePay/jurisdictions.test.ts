import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { US_STATE_AND_DC_CODES } from "@/lib/finance/taxEngine2026/contracts";
import { getWageTaxJurisdictionAvailability, SUPPORTED_WAGE_TAX_JURISDICTIONS } from "./jurisdictions";

describe("nationwide take-home jurisdiction selection", () => {
  it("offers exactly all 50 states plus DC from the frozen tax-engine contract", () => {
    assert.equal(SUPPORTED_WAGE_TAX_JURISDICTIONS.length, 51);
    assert.deepEqual(SUPPORTED_WAGE_TAX_JURISDICTIONS.map((jurisdiction) => jurisdiction.code), US_STATE_AND_DC_CODES);
    assert.equal(new Set(SUPPORTED_WAGE_TAX_JURISDICTIONS.map((jurisdiction) => jurisdiction.label)).size, 51);
  });

  it("does not convert pending or incomplete state and local coverage into zero in normal runtime", () => {
    for (const code of US_STATE_AND_DC_CODES) {
      const jurisdiction = getWageTaxJurisdictionAvailability(code);
      if (code === "CA") {
        assert.equal(jurisdiction.stateEmployeePayrollTax.availability, "VERIFIED");
        continue;
      }
      assert.equal(jurisdiction.stateIncomeTax.availability, "UNAVAILABLE", code);
      assert.equal(jurisdiction.stateEmployeePayrollTax.availability, "UNAVAILABLE", code);
      assert.equal(jurisdiction.localIncomeTax.availability, "UNAVAILABLE", code);
      assert.equal(jurisdiction.localEmployeePayrollTax.availability, "UNAVAILABLE", code);
    }
  });
});