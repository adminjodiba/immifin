import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dollarsToCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
import { calculateTakeHomePay, calculateTakeHomePayWithTrustedAuthorizationProvider } from "./calculate";
import { currentFlatRateStateIncomeTaxEvidenceSha256 } from "@/lib/finance/taxEngine2026/flatRateStateIncomeTax2026";
import { resolvePendingFlatRateStateIncomeTax2026 } from "@/lib/finance/taxEngine2026/flatRateStateIncomeTax2026";
import type { PendingJurisdictionRuleAuthorization } from "@/lib/finance/taxEngine2026/pendingJurisdictionRules";
import type { TrustedTaxAuthorizationProvider } from "./trustedRuntimeTaxEngine";

const decisionRegister = require("@/scripts/research/artifacts/nationwide-jurisdiction-evidence-registry-2026/reviewer-decision-register.json") as {
  decisions: Array<{ jurisdiction: string; component: PendingJurisdictionRuleAuthorization["component"]; evidencePacket: { sha256: string }; acceptanceRecord?: { sha256: string } | null }>;
};

function jurisdictionAuthorization(jurisdiction: "TX", component: PendingJurisdictionRuleAuthorization["component"]): PendingJurisdictionRuleAuthorization {
  const decision = decisionRegister.decisions.find((candidate) => candidate.jurisdiction === jurisdiction && candidate.component === component);
  if (!decision) throw new Error(`Missing test decision for ${jurisdiction}:${component}`);
  return { reviewerAttested: true, reviewerId: "isolated-test-reviewer", jurisdiction, component, evidencePacketSha256: decision.evidencePacket.sha256, acceptanceRecordSha256: decision.acceptanceRecord?.sha256 ?? null };
}

const georgiaAuthorization: PendingJurisdictionRuleAuthorization = { reviewerAttested: true, reviewerId: "isolated-test-reviewer", jurisdiction: "GA", component: "stateIndividualIncomeTax", evidencePacketSha256: currentFlatRateStateIncomeTaxEvidenceSha256(), acceptanceRecordSha256: null };

function trustedProvider(authorizations: readonly PendingJurisdictionRuleAuthorization[]): TrustedTaxAuthorizationProvider {
  return { authorizationFor: (jurisdiction, component) => authorizations.find((authorization) => authorization.jurisdiction === jurisdiction && authorization.component === component) ?? null };
}

const cents = (value: string): MoneyCents => {
  const result = dollarsToCents(value);
  assert.equal(result.status, "ok");
  if (result.status !== "ok") throw new Error(value);
  return result.value;
};

function calculate(overrides: Partial<Parameters<typeof calculateTakeHomePay>[0]> = {}) {
  return calculateTakeHomePay({ taxYear: 2026, filingStatus: "single", stateCode: "TX", earner1AnnualW2IncomeCents: cents("100000"), ...overrides });
}

describe("2026 Take-Home Pay tax engine", () => {
  it("selects only the official 2026 ruleset and records its provenance", () => {
    const result = calculate();
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.metadata.ruleset.rulesetId, "us-federal-w2-2026-v2-dependent-credits");
    assert.equal(calculate({ taxYear: 2027 }).status, "unsupported");
  });

  it("applies the standard deduction and federal bracket boundary exactly", () => {
    const atDeduction = calculate({ earner1AnnualW2IncomeCents: cents("16100") });
    const firstDollar = calculate({ earner1AnnualW2IncomeCents: cents("16101") });
    assert.equal(atDeduction.status, "ok");
    assert.equal(firstDollar.status, "ok");
    if (atDeduction.status !== "ok" || firstDollar.status !== "ok") return;
    assert.equal(atDeduction.value.federalIncomeTaxCents, 0);
    assert.equal(firstDollar.value.federalIncomeTaxCents, 10);
  });

  it("uses the appropriate standard deduction for every supported filing status", () => {
    const statuses = ["single", "marriedFilingJointly", "marriedFilingSeparately", "headOfHousehold"] as const;
    const expected = [3_390_000, 1_780_000, 3_390_000, 2_585_000];
    statuses.forEach((filingStatus, index) => {
      const result = calculate({ filingStatus, earner1AnnualW2IncomeCents: cents("50000") });
      assert.equal(result.status, "ok");
      if (result.status === "ok") assert.equal(result.value.taxableIncomeCents, expected[index]);
    });
  });

  it("caps Social Security for each earner, while Medicare remains uncapped", () => {
    const result = calculate({ filingStatus: "marriedFilingJointly", earner1AnnualW2IncomeCents: cents("200000"), earner2AnnualW2IncomeCents: cents("200000") });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.socialSecurityTaxCents, cents("22878"));
    assert.equal(result.value.medicareTaxCents, cents("5800"));
  });

  it("applies Additional Medicare once against combined household wages", () => {
    const result = calculate({ filingStatus: "marriedFilingJointly", earner1AnnualW2IncomeCents: cents("150000"), earner2AnnualW2IncomeCents: cents("150000") });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.additionalMedicareTaxCents, cents("450"));
  });

  it("applies the 2026 child credit through the live take-home pipeline without changing tax before credits", () => {
    const result = calculate({
      filingStatus: "marriedFilingJointly",
      earner1AnnualW2IncomeCents: cents("180000"),
      earner2AnnualW2IncomeCents: cents("180000"),
      monthlyHousingCents: cents("4000"),
      qualifyingChildrenUnder17: 2,
      otherQualifyingDependents: 0,
      dependentCreditEligibility: "CONFIRMED_ELIGIBLE",
    });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.federalIncomeTaxBeforeCreditsCents, cents("63868"));
    assert.equal(result.value.appliedFederalTaxCreditsCents, cents("4400"));
    assert.equal(result.value.federalIncomeTaxCents, cents("59468"));
    assert.equal(result.value.socialSecurityTaxCents, cents("22320"));
    assert.equal(result.value.medicareTaxCents, cents("5220"));
    assert.equal(result.value.additionalMedicareTaxCents, cents("990"));
    assert.equal(result.value.annualKnownTaxTakeHomeCents, cents("272002"));
    assert.equal(result.value.monthlyKnownTaxTakeHomeCents, cents("22666.83"));
    assert.equal(result.value.annualKnownTaxSavingsCents, cents("224002"));
  });

  it("keeps unknown dependent eligibility distinct from confirmed zero dependents", () => {
    const unknown = calculate({ qualifyingChildrenUnder17: 2, dependentCreditEligibility: "UNKNOWN" });
    const zero = calculate({ qualifyingChildrenUnder17: 0, otherQualifyingDependents: 0, dependentCreditEligibility: "CONFIRMED_NONE" });
    assert.equal(unknown.status, "ok"); assert.equal(zero.status, "ok");
    if (unknown.status !== "ok" || zero.status !== "ok") return;
    assert.equal(unknown.value.appliedFederalTaxCreditsCents, 0);
    assert.equal(unknown.value.federalDependentCreditsAvailability, "UNAVAILABLE");
    assert.equal(zero.value.appliedFederalTaxCreditsCents, 0);
    assert.equal(zero.value.federalDependentCreditsAvailability, "CALCULATED");
  });

  it("phases dependent credits down in $50 increments for each $1,000 over the filing-status threshold", () => {
    const result = calculate({ earner1AnnualW2IncomeCents: cents("201000"), qualifyingChildrenUnder17: 1, dependentCreditEligibility: "CONFIRMED_ELIGIBLE" });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.appliedFederalTaxCreditsCents, cents("2150"));
  });

  it("does not treat combined household income as one employee's Social Security wages", () => {
    const oneEarner = calculate({ earner1AnnualW2IncomeCents: cents("200000") });
    const twoEarners = calculate({ filingStatus: "marriedFilingJointly", earner1AnnualW2IncomeCents: cents("100000"), earner2AnnualW2IncomeCents: cents("100000") });
    assert.equal(oneEarner.status, "ok"); assert.equal(twoEarners.status, "ok");
    if (oneEarner.status !== "ok" || twoEarners.status !== "ok") return;
    assert.equal(oneEarner.value.socialSecurityTaxCents, cents("11439"));
    assert.equal(twoEarners.value.socialSecurityTaxCents, cents("12400"));
  });

  it("returns verified California SDI/PFL while leaving unmodeled California PIT and local tax unavailable", () => {
    const result = calculate({ stateCode: "CA" });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.ok(result.value.federalIncomeTaxCents > 0);
    assert.ok(result.value.socialSecurityTaxCents > 0);
    assert.ok(result.value.medicareTaxCents > 0);
    assert.equal(result.value.stateIncomeTaxCents, null);
    assert.equal(result.value.stateEmployeePayrollTaxCents, cents("1300"));
    assert.equal(result.value.localIncomeTaxCents, null);
    assert.equal(result.value.localEmployeePayrollTaxCents, null);
    assert.equal(result.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
    assert.equal(result.value.taxComponentAvailability.stateEmployeePayrollTax.availability, "VERIFIED");
    assert.equal(result.value.taxComponentAvailability.localIncomeTax.availability, "UNAVAILABLE");
    assert.equal(result.value.taxComponentAvailability.localEmployeePayrollTax.availability, "UNAVAILABLE");
    assert.equal(result.value.knownTaxEstimateAvailable, true);
    assert.equal(result.value.annualKnownTaxTakeHomeCents, result.value.annualHouseholdIncomeCents - result.value.verifiedTaxSubtotalCents);
    assert.equal(result.value.verifiedTaxSubtotalCents, result.value.federalIncomeTaxCents + result.value.socialSecurityTaxCents + result.value.medicareTaxCents + result.value.additionalMedicareTaxCents + result.value.stateEmployeePayrollTaxCents);
    assert.equal(result.value.completeTotalsAvailable, false);
  });

  it("keeps Texas state income tax unavailable without runtime authorization while applying verified non-applicability for payroll and local taxes", () => {
    const result = calculate({ stateCode: "TX", monthlyHousingCents: cents("2000"), monthlyLivingExpensesCents: cents("1000") });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.stateIncomeTaxCents, null);
    assert.equal(result.value.stateEmployeePayrollTaxCents, 0);
    assert.equal(result.value.localIncomeTaxCents, 0);
    assert.equal(result.value.localEmployeePayrollTaxCents, 0);
    assert.equal(result.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
    assert.equal(result.value.taxComponentAvailability.stateEmployeePayrollTax.availability, "NOT_APPLICABLE");
    assert.equal(result.value.taxComponentAvailability.localIncomeTax.availability, "NOT_APPLICABLE");
    assert.equal(result.value.taxComponentAvailability.localEmployeePayrollTax.availability, "NOT_APPLICABLE");
    assert.match(result.value.taxComponentAvailability.stateIncomeTax.message ?? "", /not currently authorized/i);
    assert.equal(result.value.verifiedTaxSubtotalCents, result.value.federalIncomeTaxCents + result.value.socialSecurityTaxCents + result.value.medicareTaxCents + result.value.additionalMedicareTaxCents);
    assert.equal(result.value.knownTaxEstimateAvailable, true);
    assert.equal(result.value.annualKnownTaxTakeHomeCents, result.value.annualHouseholdIncomeCents - result.value.verifiedTaxSubtotalCents);
    assert.equal(result.value.annualKnownTaxSavingsCents, result.value.annualKnownTaxTakeHomeCents! - result.value.annualHousingCents - result.value.annualLivingExpensesCents);
    assert.equal(result.value.completeTotalsAvailable, false);
    assert.equal(result.value.annualTakeHomeCents, null);
    assert.equal(result.value.annualSavingsCents, null);
  });

  it("uses the copied Standard W-2 state profile only through the isolated authorized test seam", () => {
    const missingAuthorization = calculate({ stateCode: "GA", fullYearResidentConfirmed: true, qualifyingChildrenUnder17: 1 });
    const noDependents = calculateTakeHomePayWithTrustedAuthorizationProvider({ taxYear: 2026, filingStatus: "single", stateCode: "GA", earner1AnnualW2IncomeCents: cents("100000"), fullYearResidentConfirmed: true }, trustedProvider([georgiaAuthorization]));
    const oneDependent = calculateTakeHomePayWithTrustedAuthorizationProvider({ taxYear: 2026, filingStatus: "single", stateCode: "GA", earner1AnnualW2IncomeCents: cents("100000"), fullYearResidentConfirmed: true, qualifyingChildrenUnder17: 1 }, trustedProvider([georgiaAuthorization]));
    assert.equal(missingAuthorization.status, "ok");
    assert.equal(noDependents.status, "ok");
    assert.equal(oneDependent.status, "ok");
    if (missingAuthorization.status !== "ok" || noDependents.status !== "ok" || oneDependent.status !== "ok") return;
    assert.equal(missingAuthorization.value.stateIncomeTaxCents, null);
    assert.equal(noDependents.value.stateIncomeTaxCents, cents("4241.50"));
    assert.equal(oneDependent.value.stateIncomeTaxCents, cents("3992.00"));
    assert.equal(oneDependent.value.stateIncomeTaxCents! - noDependents.value.stateIncomeTaxCents!, cents("-249.50"));
  });

  it("rejects stale test authorization and unsupported state-profile facts rather than fabricating a state tax", () => {
    const stale = calculateTakeHomePayWithTrustedAuthorizationProvider({ taxYear: 2026, filingStatus: "single", stateCode: "GA", earner1AnnualW2IncomeCents: cents("100000"), fullYearResidentConfirmed: true }, trustedProvider([{ ...georgiaAuthorization, evidencePacketSha256: "0".repeat(64) }]));
    const noResidenceFact = calculateTakeHomePayWithTrustedAuthorizationProvider({ taxYear: 2026, filingStatus: "single", stateCode: "GA", earner1AnnualW2IncomeCents: cents("100000") }, trustedProvider([georgiaAuthorization]));
    assert.equal(stale.status, "ok");
    assert.equal(noResidenceFact.status, "ok");
    if (stale.status !== "ok" || noResidenceFact.status !== "ok") return;
    assert.equal(stale.value.stateIncomeTaxCents, null);
    assert.equal(stale.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
    assert.equal(noResidenceFact.value.stateIncomeTaxCents, null);
    assert.match(noResidenceFact.value.taxComponentAvailability.stateIncomeTax.message ?? "", /full-year resident/i);
  });

  it("recognizes explicitly authorized Texas state/local exclusions and synchronizes localIncomeTaxCents with NOT_APPLICABLE", () => {
    const result = calculateTakeHomePayWithTrustedAuthorizationProvider({ taxYear: 2026, filingStatus: "single", stateCode: "TX", earner1AnnualW2IncomeCents: cents("100000") }, trustedProvider([jurisdictionAuthorization("TX", "stateIndividualIncomeTax"), jurisdictionAuthorization("TX", "localIndividualIncomeTax"), jurisdictionAuthorization("TX", "employerPaidExclusions")]));
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.stateIncomeTaxCents, null);
    assert.equal(result.value.stateEmployeePayrollTaxCents, 0);
    assert.equal(result.value.localIncomeTaxCents, 0);
    assert.equal(result.value.localEmployeePayrollTaxCents, 0);
    assert.equal(result.value.taxComponentAvailability.stateIncomeTax.availability, "NOT_APPLICABLE");
    assert.equal(result.value.taxComponentAvailability.stateEmployeePayrollTax.availability, "NOT_APPLICABLE");
    assert.equal(result.value.taxComponentAvailability.localIncomeTax.availability, "NOT_APPLICABLE");
    assert.equal(result.value.taxComponentAvailability.localEmployeePayrollTax.availability, "NOT_APPLICABLE");
    assert.equal(result.value.completeTotalsAvailable, true);
  });

  it("keeps Washington state income and state employee payroll unavailable without runtime authorization while classifying verified no-local taxes as NOT_APPLICABLE", () => {
    const result = calculate({ stateCode: "WA" });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.stateIncomeTaxCents, null);
    assert.equal(result.value.stateEmployeePayrollTaxCents, null);
    assert.equal(result.value.localIncomeTaxCents, 0);
    assert.equal(result.value.localEmployeePayrollTaxCents, 0);
    assert.equal(result.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
    assert.equal(result.value.taxComponentAvailability.stateEmployeePayrollTax.availability, "UNAVAILABLE");
    assert.equal(result.value.taxComponentAvailability.localIncomeTax.availability, "NOT_APPLICABLE");
    assert.equal(result.value.taxComponentAvailability.localEmployeePayrollTax.availability, "NOT_APPLICABLE");
    assert.equal(result.value.knownTaxEstimateAvailable, true);
    assert.equal(result.value.annualKnownTaxTakeHomeCents, result.value.annualHouseholdIncomeCents - result.value.verifiedTaxSubtotalCents);
  });

  it("suppresses complete totals and savings while required state or local tax data is unavailable", () => {
    const result = calculate({ stateCode: "CA", monthlyHousingCents: cents("2000"), monthlyLivingExpensesCents: cents("1000") });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.annualTakeHomeCents, null);
    assert.equal(result.value.monthlyTakeHomeCents, null);
    assert.equal(result.value.annualSavingsCents, null);
    assert.equal(result.value.monthlySavingsCents, null);
    assert.equal(result.value.savingsRateBasisPoints, null);
    assert.equal(result.value.knownTaxEstimateAvailable, true);
    assert.equal(result.value.annualKnownTaxTakeHomeCents, result.value.annualHouseholdIncomeCents - result.value.verifiedTaxSubtotalCents);
  });

  it("computes annual and monthly savings from validated monthly expenses", () => {
    const result = calculate({ monthlyHousingCents: cents("2000"), monthlyLivingExpensesCents: cents("1000") });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.annualHousingCents, cents("24000"));
    assert.equal(result.value.annualLivingExpensesCents, cents("12000"));
    assert.equal(result.value.annualSavingsCents, null);
    assert.equal(result.value.annualTakeHomeCents, null);
  });

  it("accepts omitted optional income and expense inputs as zero-valued engine inputs", () => {
    const result = calculate({ stateCode: "FL" });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.annualHousingCents, 0);
    assert.equal(result.value.annualLivingExpensesCents, 0);
    assert.equal(result.value.annualKnownTaxSavingsCents, result.value.annualKnownTaxTakeHomeCents);
  });

  it("calculates provisional known-tax savings for Alabama with blank and entered expenses", () => {
    const blankExpenses = calculate({ stateCode: "AL", earner1AnnualW2IncomeCents: cents("16100.05") });
    const housingOnly = calculate({ stateCode: "AL", earner1AnnualW2IncomeCents: cents("16100.05"), monthlyHousingCents: cents("500") });
    assert.equal(blankExpenses.status, "ok");
    assert.equal(housingOnly.status, "ok");
    if (blankExpenses.status !== "ok" || housingOnly.status !== "ok") return;
    assert.equal(blankExpenses.value.federalIncomeTaxCents, cents("0.01"));
    assert.equal(blankExpenses.value.socialSecurityTaxCents + blankExpenses.value.medicareTaxCents + blankExpenses.value.additionalMedicareTaxCents, cents("1231.65"));
    assert.equal(blankExpenses.value.annualKnownTaxTakeHomeCents, cents("14868.39"));
    assert.equal(blankExpenses.value.annualHousingCents + blankExpenses.value.annualLivingExpensesCents, 0);
    assert.equal(blankExpenses.value.annualKnownTaxSavingsCents, cents("14868.39"));
    assert.equal(blankExpenses.value.knownTaxSavingsRateBasisPoints, 9235);
    assert.equal(housingOnly.value.annualHousingCents, cents("6000"));
    assert.equal(housingOnly.value.annualKnownTaxSavingsCents, cents("8868.39"));
    assert.equal(housingOnly.value.knownTaxSavingsRateBasisPoints, 5508);
    assert.equal(housingOnly.value.completeTotalsAvailable, false);
    assert.equal(housingOnly.value.annualSavingsCents, null);
  });

  it("accepts $999,999.00 monthly housing and retains a negative known-tax savings result", () => {
    const result = calculate({ stateCode: "FL", monthlyHousingCents: cents("999999") });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.annualHousingCents, cents("11999988"));
    assert.ok(result.value.annualKnownTaxSavingsCents! < 0);
    assert.equal(result.value.monthlyKnownTaxSavingsCents, Math.round(result.value.annualKnownTaxSavingsCents! / 12));
  });

  it("rejects negative cent inputs", () => {
    const result = calculate({ monthlyHousingCents: -1 as MoneyCents });
    assert.equal(result.status, "unsupported");
  });
});