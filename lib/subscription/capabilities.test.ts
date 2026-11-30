import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CAPABILITY,
  canAccessFinanceTakeHomePayDetails,
  canAccessFinanceTakeHomePayScenarioPlanning,
  hasCapability,
} from "./capabilities";

describe("Take-Home Pay Finance capabilities", () => {
  it("keeps the public visitor surface outside subscription entitlements", () => {
    assert.equal(typeof CAPABILITY.financeTakeHomePayDetails, "string");
    assert.equal(typeof CAPABILITY.financeTakeHomePayScenarioPlanning, "string");
  });

  it("keeps Free users out of Pro household and scenario controls", () => {
    assert.equal(canAccessFinanceTakeHomePayDetails("free"), false);
    assert.equal(canAccessFinanceTakeHomePayScenarioPlanning("free"), false);
  });

  it("enables Pro calculator detail capabilities", () => {
    assert.equal(canAccessFinanceTakeHomePayDetails("pro"), true);
    assert.equal(canAccessFinanceTakeHomePayScenarioPlanning("pro"), true);
  });

  it("retains those capabilities for Power", () => {
    assert.equal(hasCapability("power", CAPABILITY.financeTakeHomePayDetails), true);
    assert.equal(hasCapability("power", CAPABILITY.financeTakeHomePayScenarioPlanning), true);
  });
});