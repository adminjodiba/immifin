import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { TaxComponentResult, TaxEmploymentApplicabilityPolicy } from "./contracts";
import { aggregateTaxCoverage } from "./coverage";
import { employmentClassificationsFor, evaluateTaxEmploymentApplicability, withTaxEmploymentApplicability } from "./employmentApplicability";

const cents = (value: number) => value as MoneyCents;
const source = { authority: "Synthetic authority", title: "Synthetic source", citation: "Synthetic citation", url: null, publishedDate: null, accessedDate: null, version: "test" } as const;
const evidence = { ruleAppliesToTaxYear: true, requiredFactsAvailable: true, previouslyVerifiedRetentionPolicy: null } as const;
const policy: TaxEmploymentApplicabilityPolicy = {
  supportedEmploymentClassifications: ["PRIVATE_SECTOR_W2", "FEDERAL_GOVERNMENT_W2", "STATE_OR_LOCAL_GOVERNMENT_W2"],
  legallyNotApplicableEmploymentClassifications: ["FEDERAL_GOVERNMENT_W2"],
  requiredFactsByEmploymentClassification: {
    STATE_OR_LOCAL_GOVERNMENT_W2: [
      { key: "publicEmployerType", scope: "employer", description: "Public employer type" },
      { key: "mandatoryPlan", scope: "plan", description: "Mandatory employee plan status" },
    ],
  },
  outOfScopeReason: "Synthetic component does not support this employment classification.",
  unresolvedUnknownEmploymentReason: "Employment classification must be supplied; private-sector status cannot be inferred.",
};
const verifiedComponent = (id: TaxComponentResult["id"], amount: number): TaxComponentResult => ({ id, availability: "VERIFIED", annualCents: cents(amount), requiredForCompleteTotals: true, missingReason: null, source, coverageEvidence: evidence });

describe("W-2 employment applicability contracts", () => {
  it("supports explicit private, federal, and state/local government classifications without treating omission as private", () => {
    assert.equal(evaluateTaxEmploymentApplicability(policy, { classification: "PRIVATE_SECTOR_W2" }).status, "APPLICABLE_CALCULABLE");
    assert.equal(evaluateTaxEmploymentApplicability(policy, { classification: "FEDERAL_GOVERNMENT_W2" }).status, "LEGALLY_NOT_APPLICABLE");
    const omitted = evaluateTaxEmploymentApplicability(policy, undefined);
    assert.equal(omitted.status, "APPLICABILITY_UNRESOLVED");
    assert.match(omitted.reason ?? "", /cannot be inferred/);
  });

  it("requires declared employer/plan facts before a public-sector mandatory component can be calculated", () => {
    const missing = evaluateTaxEmploymentApplicability(policy, { classification: "STATE_OR_LOCAL_GOVERNMENT_W2" });
    assert.equal(missing.status, "APPLICABLE_MISSING_REQUIRED_INPUTS");
    assert.match(missing.reason ?? "", /Public employer type/);
    const available = evaluateTaxEmploymentApplicability(policy, {
      classification: "STATE_OR_LOCAL_GOVERNMENT_W2",
      facts: { employerFacts: { publicEmployerType: "municipality" }, planFacts: { mandatoryPlan: false } },
    });
    assert.equal(available.status, "APPLICABLE_CALCULABLE");
  });

  it("reports explicit out-of-scope classifications without producing a zero tax", () => {
    const outOfScopePolicy: TaxEmploymentApplicabilityPolicy = { ...policy, supportedEmploymentClassifications: ["PRIVATE_SECTOR_W2"], legallyNotApplicableEmploymentClassifications: [] };
    const result = evaluateTaxEmploymentApplicability(outOfScopePolicy, { classification: "FEDERAL_GOVERNMENT_W2" });
    assert.equal(result.status, "OUTSIDE_SUPPORTED_SCOPE");
    assert.match(result.reason ?? "", /does not support/);
  });

  it("preserves different employment classifications for multiple earners", () => {
    assert.deepEqual(employmentClassificationsFor([
      { employment: { classification: "PRIVATE_SECTOR_W2" } },
      { employment: { classification: "STATE_OR_LOCAL_GOVERNMENT_W2" } },
      {},
    ]), ["PRIVATE_SECTOR_W2", "STATE_OR_LOCAL_GOVERNMENT_W2", "OTHER_OR_UNKNOWN"]);
  });

  it("treats only legal inapplicability as complete-total neutral and retains known-tax results for all unresolved cases", () => {
    const federal = verifiedComponent("federalIncomeTax", 100_000);
    const neutral = withTaxEmploymentApplicability({ ...verifiedComponent("stateEmployeePayrollTax", 99_999), availability: "UNAVAILABLE", annualCents: null, coverageEvidence: null }, evaluateTaxEmploymentApplicability(policy, { classification: "FEDERAL_GOVERNMENT_W2" }));
    const complete = aggregateTaxCoverage({ annualHouseholdIncomeCents: cents(1_000_000), components: [federal, neutral] });
    assert.equal(complete.completeTotalsEligible, true);
    assert.equal(complete.knownTaxSubtotalCents, cents(100_000));

    const unknown = withTaxEmploymentApplicability({ ...neutral, id: "localEmployeePayrollTax" }, evaluateTaxEmploymentApplicability(policy, undefined));
    const partial = aggregateTaxCoverage({ annualHouseholdIncomeCents: cents(1_000_000), components: [federal, unknown] });
    assert.equal(partial.knownTaxSubtotalCents, cents(100_000));
    assert.equal(partial.annualKnownTaxTakeHomeCents, cents(900_000));
    assert.equal(partial.completeTotalsEligible, false);
    assert.equal(partial.annualCompleteTakeHomeCents, null);
    assert.match(partial.missingComponents[0]!.reason, /cannot be inferred/);
  });

  it("does not allow a required component with missing facts or out-of-scope applicability to disappear", () => {
    const federal = verifiedComponent("federalIncomeTax", 100_000);
    const missingFacts = withTaxEmploymentApplicability({ ...verifiedComponent("stateEmployeePayrollTax", 50_000), availability: "UNAVAILABLE", annualCents: null, coverageEvidence: null }, evaluateTaxEmploymentApplicability(policy, { classification: "STATE_OR_LOCAL_GOVERNMENT_W2" }));
    const outOfScopePolicy: TaxEmploymentApplicabilityPolicy = { ...policy, supportedEmploymentClassifications: ["PRIVATE_SECTOR_W2"], legallyNotApplicableEmploymentClassifications: [] };
    const outOfScope = withTaxEmploymentApplicability({ ...missingFacts, id: "localEmployeePayrollTax" }, evaluateTaxEmploymentApplicability(outOfScopePolicy, { classification: "FEDERAL_GOVERNMENT_W2" }));
    const result = aggregateTaxCoverage({ annualHouseholdIncomeCents: cents(1_000_000), components: [federal, missingFacts, outOfScope] });
    assert.equal(result.completeTotalsEligible, false);
    assert.deepEqual(result.missingComponents.map((item) => item.id), ["stateEmployeePayrollTax", "localEmployeePayrollTax"]);
    assert.match(result.missingComponents[0]!.reason, /Public employer type/);
    assert.match(result.missingComponents[1]!.reason, /does not support/);
  });
});