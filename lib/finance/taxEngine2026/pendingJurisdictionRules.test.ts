import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PENDING_EMPLOYER_PAID_EXCLUSIONS, PENDING_LOCAL_INCOME_TAX_DEFINITIONS, PENDING_STATE_WAGE_INCOME_TAX_DEFINITIONS, resolvePendingEmployerPaidExclusion, resolvePendingLocalNoIncomeTaxCoverage, resolvePendingStateNoIncomeTaxRule, type PendingJurisdictionRuleAuthorization } from "./pendingJurisdictionRules";

const authorization = (jurisdiction: string, component: PendingJurisdictionRuleAuthorization["component"]): PendingJurisdictionRuleAuthorization => {
  const decision = require("@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/reviewer-decision-register.json").decisions.find((candidate: { jurisdiction: string; component: string }) => candidate.jurisdiction === jurisdiction && candidate.component === component);
  return { reviewerAttested: true, reviewerId: "external-reviewer", jurisdiction: jurisdiction as PendingJurisdictionRuleAuthorization["jurisdiction"], component, evidencePacketSha256: decision.evidencePacket.sha256, acceptanceRecordSha256: decision.acceptanceRecord?.sha256 ?? null };
};

describe("shared pending jurisdiction no-income-tax definitions", () => {
  it("defines exactly the nine state and three local income-exclusion candidates while retaining three separate employer-paid candidates", () => {
    assert.deepEqual(PENDING_STATE_WAGE_INCOME_TAX_DEFINITIONS.map((definition) => definition.stateCode), ["AK", "TX", "FL", "NV", "NH", "SD", "TN", "WA", "WY"]);
    assert.deepEqual(PENDING_LOCAL_INCOME_TAX_DEFINITIONS.map((definition) => definition.stateCode), ["TX", "WA", "WY"]);
    assert.deepEqual(PENDING_EMPLOYER_PAID_EXCLUSIONS.map((definition) => definition.stateCode), ["TX", "FL", "TN"]);
  });

  it("blocks missing and stale reviewer authorization", () => {
    const texas = PENDING_STATE_WAGE_INCOME_TAX_DEFINITIONS[0]!;
    assert.equal(resolvePendingStateNoIncomeTaxRule(texas, undefined), null);
    assert.equal(resolvePendingStateNoIncomeTaxRule(texas, { ...authorization("TX", "stateIndividualIncomeTax"), evidencePacketSha256: "0".repeat(64) }), null);
  });

  it("resolves every authorized state no-income-tax definition without adding required facts", () => {
    for (const definition of PENDING_STATE_WAGE_INCOME_TAX_DEFINITIONS) {
      const rule = resolvePendingStateNoIncomeTaxRule(definition, authorization(definition.stateCode, "stateIndividualIncomeTax"));
      assert.equal(rule?.model, "none");
      assert.equal(rule?.stateCode, definition.stateCode);
      assert.deepEqual(rule?.requiredFacts, []);
    }
  });

  it("resolves statewide Texas, Washington, and Wyoming local exemptions without ZIP, city, or county input", () => {
    for (const definition of PENDING_LOCAL_INCOME_TAX_DEFINITIONS) {
      const coverage = resolvePendingLocalNoIncomeTaxCoverage(definition, authorization(definition.stateCode, "localIndividualIncomeTax"));
      assert.equal(coverage?.availability, "NOT_APPLICABLE");
      assert.equal(coverage?.resolutionStatus, "RESOLVED");
      assert.equal(coverage?.jurisdiction, null);
    }
  });

  it("keeps documented unemployment exclusions separate from unresolved employee-payroll inventory", () => {
    for (const definition of PENDING_EMPLOYER_PAID_EXCLUSIONS) {
      const exclusion = resolvePendingEmployerPaidExclusion(definition, authorization(definition.stateCode, "employerPaidExclusions"));
      assert.equal(exclusion?.availability, "NOT_APPLICABLE");
      assert.equal(exclusion?.requiredForCompleteTotals, false);
    }
  });
});