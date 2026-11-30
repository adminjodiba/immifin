import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { aggregateTaxCoverage } from "../coverage";
import { evaluateStateWageIncomeTax } from "../stateIncomeTaxEvaluator";
import {
  TEXAS_2026_ACCEPTANCE_RECORD_ID,
  TEXAS_2026_EVIDENCE_PACKET_ID,
  TEXAS_2026_EVIDENCE_PACKET_REFERENCE,
  TEXAS_2026_PENDING_RULES,
  currentTexas2026AcceptanceRecordSha256,
  currentTexas2026EvidencePacketSha256,
  determineTexas2026ProductionEligibility,
  resolveTexas2026RulesForProduction,
  type Texas2026AcceptanceAuthorization,
} from "./texas2026";
import { evaluateTexas2026StateEmployeePayrollApplicability } from "./texasEmploymentApplicability2026";

const cents = (value: number) => value as MoneyCents;
const texasTwoEarnerInput = {
  taxYear: 2026 as const,
  filingStatus: "marriedFilingJointly" as const,
  earners: [
    { id: "earner-one", annualW2WagesCents: cents(6_000_000) },
    { id: "earner-two", annualW2WagesCents: cents(4_000_000) },
  ],
  geography: { residenceStateCode: "TX" as const },
};

const federalSource = { authority: "Synthetic federal fixture", title: "Synthetic federal fixture", citation: "Synthetic federal fixture", url: null, publishedDate: null, accessedDate: null, version: "test" } as const;

function authorization(overrides: Partial<Texas2026AcceptanceAuthorization> = {}): Texas2026AcceptanceAuthorization {
  return {
    reviewerAttested: true,
    reviewerId: "external-reviewer-123",
    acceptanceRecordId: TEXAS_2026_ACCEPTANCE_RECORD_ID,
    evidencePacketId: TEXAS_2026_EVIDENCE_PACKET_ID,
    acceptanceRecordSha256: currentTexas2026AcceptanceRecordSha256(),
    evidencePacketSha256: currentTexas2026EvidencePacketSha256(),
    ...overrides,
  };
}

describe("Texas 2026 evidence-gated jurisdiction rules", () => {
  it("keeps Texas evidence definitions pending and blocks production without external attestation", () => {
    assert.equal(TEXAS_2026_PENDING_RULES.pendingAcceptance, true);
    assert.equal(TEXAS_2026_EVIDENCE_PACKET_REFERENCE, TEXAS_2026_EVIDENCE_PACKET_ID);
    const result = resolveTexas2026RulesForProduction(undefined);
    assert.equal(result.eligible, false);
    assert.equal(result.rules, null);
    assert.match(result.reason ?? "", /attestation authorization/);
  });

  it("requires the exact acceptance record and current content hash for production eligibility", () => {
    assert.equal(determineTexas2026ProductionEligibility(authorization()).eligible, true);
    const stale = resolveTexas2026RulesForProduction(authorization({ acceptanceRecordSha256: "0".repeat(64) }));
    assert.equal(stale.eligible, false);
    assert.match(stale.reason ?? "", /stale/);
    const stalePacket = resolveTexas2026RulesForProduction(authorization({ evidencePacketSha256: "0".repeat(64) }));
    assert.equal(stalePacket.eligible, false);
    assert.match(stalePacket.reason ?? "", /evidence-packet/);
    const wrongPacket = resolveTexas2026RulesForProduction(authorization({ evidencePacketId: "other-packet" }));
    assert.equal(wrongPacket.eligible, false);
    assert.match(wrongPacket.reason ?? "", /record and evidence packet/);
  });

  it("treats state and local Texas individual income tax as not applicable without county or ZIP facts", () => {
    const state = evaluateStateWageIncomeTax(TEXAS_2026_PENDING_RULES.stateIncomeTaxRule, texasTwoEarnerInput);
    assert.equal(state.availability, "NOT_APPLICABLE");
    assert.equal(state.annualCents, null);
    assert.equal(TEXAS_2026_PENDING_RULES.localIncomeTax.availability, "NOT_APPLICABLE");
    assert.equal(TEXAS_2026_PENDING_RULES.localIncomeTax.annualCents, null);
    assert.equal("zipCode" in texasTwoEarnerInput.geography, false);
    assert.equal("county" in texasTwoEarnerInput.geography, false);
  });

  it("excludes employer-paid unemployment while retaining unknown employee payroll coverage as unavailable", () => {
    assert.equal(TEXAS_2026_PENDING_RULES.unemploymentEmployeeDeduction.availability, "NOT_APPLICABLE");
    assert.equal(TEXAS_2026_PENDING_RULES.unemploymentEmployeeDeduction.annualCents, null);
    assert.equal(TEXAS_2026_PENDING_RULES.stateEmployeePayrollTax.availability, "UNAVAILABLE");
    assert.equal(TEXAS_2026_PENDING_RULES.stateEmployeePayrollTax.annualCents, null);
    assert.match(TEXAS_2026_PENDING_RULES.stateEmployeePayrollTax.missingReason ?? "", /employer-paid unemployment exclusion/);
    assert.equal(TEXAS_2026_PENDING_RULES.localEmployeePayrollTax.availability, "UNAVAILABLE");
    assert.equal(TEXAS_2026_PENDING_RULES.localEmployeePayrollTax.annualCents, null);
  });

  it("keeps Texas payroll coverage unresolved across private, federal, public, and unknown employment scenarios", () => {
    const privateSector = evaluateTexas2026StateEmployeePayrollApplicability({ classification: "PRIVATE_SECTOR_W2" });
    assert.equal(privateSector.status, "APPLICABILITY_UNRESOLVED");
    assert.match(privateSector.reason ?? "", /ordinary private-sector/);
    const federal = evaluateTexas2026StateEmployeePayrollApplicability({ classification: "FEDERAL_GOVERNMENT_W2" });
    assert.equal(federal.status, "APPLICABILITY_UNRESOLVED");
    const missingPublicFacts = evaluateTexas2026StateEmployeePayrollApplicability({ classification: "STATE_OR_LOCAL_GOVERNMENT_W2" });
    assert.equal(missingPublicFacts.status, "APPLICABLE_MISSING_REQUIRED_INPUTS");
    const suppliedPublicFacts = evaluateTexas2026StateEmployeePayrollApplicability({
      classification: "STATE_OR_LOCAL_GOVERNMENT_W2",
      facts: { employerFacts: { publicEmployerType: "county" }, planFacts: { retirementSystemMembership: true, mandatoryEmployeeContributionPlan: true } },
    });
    assert.equal(suppliedPublicFacts.status, "APPLICABILITY_UNRESOLVED");
    const unknown = evaluateTexas2026StateEmployeePayrollApplicability(undefined);
    assert.equal(unknown.status, "APPLICABILITY_UNRESOLVED");
    assert.match(unknown.reason ?? "", /cannot qualify/);
  });

  it("keeps known-tax take-home and savings available but suppresses complete totals with visible payroll gaps", () => {
    const result = aggregateTaxCoverage({
      annualHouseholdIncomeCents: cents(10_000_000),
      annualHousingCents: cents(2_400_000),
      annualLivingExpensesCents: cents(1_200_000),
      components: [
        { id: "federalIncomeTax", availability: "VERIFIED", annualCents: cents(1_100_000), requiredForCompleteTotals: true, missingReason: null, source: federalSource, coverageEvidence: { ruleAppliesToTaxYear: true, requiredFactsAvailable: true, previouslyVerifiedRetentionPolicy: null } },
        TEXAS_2026_PENDING_RULES.stateIncomeTaxRule.model === "none"
          ? { id: "stateIncomeTax" as const, availability: "NOT_APPLICABLE" as const, annualCents: null, requiredForCompleteTotals: true, missingReason: null, source: TEXAS_2026_PENDING_RULES.stateIncomeTaxRule.source, coverageEvidence: null }
          : assert.fail("Texas income-tax rule must be a no-tax rule."),
        TEXAS_2026_PENDING_RULES.localIncomeTax,
        TEXAS_2026_PENDING_RULES.stateEmployeePayrollTax,
        TEXAS_2026_PENDING_RULES.localEmployeePayrollTax,
      ],
    });
    assert.equal(result.knownTaxSubtotalCents, cents(1_100_000));
    assert.equal(result.annualKnownTaxTakeHomeCents, cents(8_900_000));
    assert.equal(result.annualKnownTaxSavingsCents, cents(5_300_000));
    assert.equal(result.completeTotalsEligible, false);
    assert.equal(result.annualCompleteTakeHomeCents, null);
    assert.deepEqual(result.missingComponents.map((item) => item.id), ["stateEmployeePayrollTax", "localEmployeePayrollTax"]);
    assert.match(result.missingComponents[0]!.reason, /statewide employee-paid payroll-tax coverage/);
    assert.match(result.missingComponents[1]!.reason, /local employee payroll-tax coverage/);
  });
});