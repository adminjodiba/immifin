import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { US_STATE_AND_DC_CODES } from "@/lib/finance/taxEngine2026/contracts";
import {
  hasConfirmedNoEmployeeStatePayrollTax,
  hasConfirmedNoLocalEmployeePayrollTax,
  hasConfirmedNoLocalIncomeTax,
} from "@/lib/finance/taxEngine2026/jurisdictionApplicability";
import { getWageTaxJurisdictionAvailability, SUPPORTED_WAGE_TAX_JURISDICTIONS } from "./jurisdictions";

describe("nationwide take-home jurisdiction selection", () => {
  it("offers exactly all 50 states plus DC from the frozen tax-engine contract", () => {
    assert.equal(SUPPORTED_WAGE_TAX_JURISDICTIONS.length, 51);
    assert.deepEqual(SUPPORTED_WAGE_TAX_JURISDICTIONS.map((jurisdiction) => jurisdiction.code), US_STATE_AND_DC_CODES);
    assert.equal(new Set(SUPPORTED_WAGE_TAX_JURISDICTIONS.map((jurisdiction) => jurisdiction.label)).size, 51);
  });

  it("classifies verified no-tax components as NOT_APPLICABLE and keeps unsupported components UNAVAILABLE across all 51 jurisdictions", () => {
    for (const code of US_STATE_AND_DC_CODES) {
      const jurisdiction = getWageTaxJurisdictionAvailability(code);
      assert.equal(jurisdiction.stateIncomeTax.availability, "UNAVAILABLE", code);
      if (code === "CA") {
        assert.equal(jurisdiction.stateEmployeePayrollTax.availability, "VERIFIED", code);
        assert.equal(jurisdiction.localIncomeTax.availability, "UNAVAILABLE", code);
        assert.equal(jurisdiction.localEmployeePayrollTax.availability, "UNAVAILABLE", code);
        continue;
      }
      assert.equal(
        jurisdiction.stateEmployeePayrollTax.availability,
        hasConfirmedNoEmployeeStatePayrollTax(code) ? "NOT_APPLICABLE" : "UNAVAILABLE",
        code,
      );
      assert.equal(
        jurisdiction.localIncomeTax.availability,
        hasConfirmedNoLocalIncomeTax(code) ? "NOT_APPLICABLE" : "UNAVAILABLE",
        code,
      );
      assert.equal(
        jurisdiction.localEmployeePayrollTax.availability,
        hasConfirmedNoLocalEmployeePayrollTax(code) ? "NOT_APPLICABLE" : "UNAVAILABLE",
        code,
      );
    }
  });
});