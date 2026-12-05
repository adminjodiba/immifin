import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { currentFlatRateStateIncomeTaxEvidenceSha256 } from "@/lib/finance/taxEngine2026/flatRateStateIncomeTax2026";
import { calculateTakeHomePay, calculateTakeHomePayWithTrustedAuthorizationProvider } from "./calculate";
import { createTrustedPublishedTaxAuthorizationProvider } from "./publishedTrustedTaxAuthorization";
import { TAX_YEAR_2026_EITC_CANDIDATE_RULESET } from "./rulesets/taxYear2026";

const cents = (value: number) => value as MoneyCents;
const batch2FixtureProvider = createTrustedPublishedTaxAuthorizationProvider({
  taxYear: 2026,
  decisions: [{
    jurisdiction: "PA",
    component: "stateIndividualIncomeTax",
    evidencePacket: { sha256: currentFlatRateStateIncomeTaxEvidenceSha256() },
    acceptanceRecord: null,
    reviewerAttestation: { required: true, attested: true, reviewerId: "isolated-batch-2-fixture", reviewedAt: "2026-11-26T12:00:00.000Z" },
    productionUseAuthorized: true,
  }],
});

const batch3IllinoisFixtureProvider = createTrustedPublishedTaxAuthorizationProvider({
  taxYear: 2026,
  decisions: [{
    jurisdiction: "IL",
    component: "stateIndividualIncomeTax",
    evidencePacket: { sha256: currentFlatRateStateIncomeTaxEvidenceSha256() },
    acceptanceRecord: null,
    reviewerAttestation: { required: true, attested: true, reviewerId: "isolated-batch-3-fixture", reviewedAt: "2026-11-26T12:00:00.000Z" },
    productionUseAuthorized: true,
  }],
});

const pennsylvaniaInput = {
  taxYear: 2026 as const,
  filingStatus: "single" as const,
  stateCode: "PA",
  fullYearResidentConfirmed: true,
  earner1AnnualW2IncomeCents: cents(6_375_000),
  qualifyingChildrenUnder17: 6,
  otherQualifyingDependents: 0,
  dependentCreditEligibility: "CONFIRMED_ELIGIBLE" as const,
  monthlyHousingCents: cents(0),
  monthlyLivingExpensesCents: cents(0),
  stateSpecificInputs: {
    household: { taxpayerCanBeClaimedAsDependent: false },
    confirmedForTaxYear: 2026,
  },
};

describe("Batch 2 state individual income-tax activation boundary", () => {
  it("keeps Pennsylvania unavailable in normal runtime without genuine publication authorization", () => {
    const result = calculateTakeHomePay(pennsylvaniaInput);
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.stateIncomeTaxCents, null);
    assert.equal(result.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
  });

  it("uses the profile's credit-aware Pennsylvania final liability only behind an isolated trusted fixture with an explicitly bound 2026.3 candidate ruleset and fails closed on 2026.2 or below federal EITC phaseout", () => {
    // Active embedded 2026.2 does not carry federal EITC thresholds and therefore fails closed on PA WPTC
    const active2026v2Result = calculateTakeHomePayWithTrustedAuthorizationProvider(pennsylvaniaInput, batch2FixtureProvider);
    assert.equal(active2026v2Result.status, "ok");
    if (active2026v2Result.status !== "ok") return;
    assert.equal(active2026v2Result.value.stateIncomeTaxCents, null);
    assert.equal(active2026v2Result.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
    assert.match(active2026v2Result.value.taxComponentAvailability.stateIncomeTax.message ?? "", /absent or invalid in bound annual federal ruleset/i);

    // Single 6ch $63,750 under inactive 2026.3 candidate (>= $62,974 federal EITC ceiling; $63,500 Schedule SP 100% threshold -> 90% forgiveness):
    // $63,750 * 3.07% = $1,957.13 (195,713 cents); 90% credit = 176,142 cents; net = 19,571 cents ($195.71)
    const result = calculateTakeHomePayWithTrustedAuthorizationProvider(
      pennsylvaniaInput,
      batch2FixtureProvider,
      TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
    );
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.stateIncomeTaxCents, 19_571);
    assert.equal(result.value.taxComponentAvailability.stateIncomeTax.availability, "VERIFIED");
    assert.equal(result.value.completeTotalsAvailable, false);
    assert.equal(result.value.localIncomeTaxCents, null);
    assert.equal(result.value.stateEmployeePayrollTaxCents, null);

    // Below $62,974 federal EITC ceiling ($6,750 Single): fails closed on refundable Working Pennsylvanians Tax Credit
    const lowIncomeResult = calculateTakeHomePayWithTrustedAuthorizationProvider(
      { ...pennsylvaniaInput, earner1AnnualW2IncomeCents: cents(675_000), qualifyingChildrenUnder17: 0 },
      batch2FixtureProvider,
      TAX_YEAR_2026_EITC_CANDIDATE_RULESET,
    );
    assert.equal(lowIncomeResult.status, "ok");
    if (lowIncomeResult.status !== "ok") return;
    assert.equal(lowIncomeResult.value.stateIncomeTaxCents, null);
    assert.equal(lowIncomeResult.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
    assert.match(lowIncomeResult.value.taxComponentAvailability.stateIncomeTax.message ?? "", /Working Pennsylvanians Tax Credit/i);
  });

  it("does not downgrade unsupported Pennsylvania Schedule SP scenarios into gross flat-tax calculations", () => {
    const result = calculateTakeHomePayWithTrustedAuthorizationProvider({ ...pennsylvaniaInput, filingStatus: "marriedFilingSeparately" }, batch2FixtureProvider);
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.stateIncomeTaxCents, null);
    assert.equal(result.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");

    // Omitting dependent-filer status inside the Schedule SP threshold range must also fail closed (never coerce unknown -> false)
    const { stateSpecificInputs: _omitted, ...withoutDepFiler } = pennsylvaniaInput;
    void _omitted;
    const unknownDepResult = calculateTakeHomePayWithTrustedAuthorizationProvider(withoutDepFiler, batch2FixtureProvider);
    assert.equal(unknownDepResult.status, "ok");
    if (unknownDepResult.status !== "ok") return;
    assert.equal(unknownDepResult.value.stateIncomeTaxCents, null);
    assert.equal(unknownDepResult.value.taxComponentAvailability.stateIncomeTax.availability, "UNAVAILABLE");
  });

  it("uses Illinois's bounded exemption-aware final liability only behind an isolated trusted fixture", () => {
    const result = calculateTakeHomePayWithTrustedAuthorizationProvider({
      taxYear: 2026,
      filingStatus: "single",
      stateCode: "IL",
      fullYearResidentConfirmed: true,
      earner1AnnualW2IncomeCents: cents(100_000_00),
      monthlyHousingCents: cents(0),
      monthlyLivingExpensesCents: cents(0),
    }, batch3IllinoisFixtureProvider);
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.stateIncomeTaxCents, 4_805_21);
    assert.equal(result.value.taxComponentAvailability.stateIncomeTax.availability, "VERIFIED");
  });

  it("calculates the ordinary Illinois MFJ household with taxpayer, spouse, and two dependent exemptions behind the isolated fixture", () => {
    const result = calculateTakeHomePayWithTrustedAuthorizationProvider({
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      stateCode: "IL",
      fullYearResidentConfirmed: true,
      earner1AnnualW2IncomeCents: cents(125_000_00),
      earner2AnnualW2IncomeCents: cents(125_000_00),
      qualifyingChildrenUnder17: 2,
      otherQualifyingDependents: 0,
      dependentCreditEligibility: "CONFIRMED_ELIGIBLE",
      monthlyHousingCents: cents(0),
      monthlyLivingExpensesCents: cents(0),
    }, batch3IllinoisFixtureProvider);
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.value.stateIncomeTaxCents, 1_179_585);
    assert.equal(result.value.taxComponentAvailability.stateIncomeTax.availability, "VERIFIED");
  });
});