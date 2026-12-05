import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { TAX_YEAR_2026_EITC_CANDIDATE_RULESET } from "@/lib/finance/takeHomePay/rulesets/taxYear2026";
import { estimateStandardW2StateIncomeTax2026, STANDARD_W2_ESTIMATION_PROFILE_2026 } from "./standardW2EstimationProfile2026";

const cents = (value: number) => value as MoneyCents;
const input = (stateCode: "AZ" | "CA" | "CO" | "GA" | "IA" | "ID" | "IL" | "IN" | "KS" | "KY" | "LA" | "MI" | "MS" | "NC" | "PA", income: number, filingStatus = "single") => ({ taxYear: 2026 as const, filingStatus: filingStatus as "single", geography: { residenceStateCode: stateCode }, earners: [{ id: "one", annualW2WagesCents: cents(income) }], householdStateSpecificFacts: { [`${stateCode}-2026-residency`]: "FULL_YEAR_RESIDENT" } });
const profile = { qualifyingDependentCount: 0, qualifyingChildCount: 0, noUnsupportedPreTaxAdjustmentsConfirmed: true, taxpayerCanBeClaimedAsDependent: false, federalRuleset: TAX_YEAR_2026_EITC_CANDIDATE_RULESET } as const;

describe("Standard W-2 Estimation Profile V2.0", () => {
  it("documents a bounded ordinary W-2 profile rather than a tax-return preparation contract", () => {
    assert.equal(STANDARD_W2_ESTIMATION_PROFILE_2026.id, "standard-w2-estimation-profile-v2.0");
    assert.ok(STANDARD_W2_ESTIMATION_PROFILE_2026.exclusions.includes("itemized deductions unless explicitly supported"));
    assert.ok(STANDARD_W2_ESTIMATION_PROFILE_2026.assumptions.includes("under age 65"));
    assert.ok(STANDARD_W2_ESTIMATION_PROFILE_2026.assumptions.includes("no qualified tips unless explicitly supported and entered"));
  });
  it("calculates ordinary single final estimates without state-tax-return inputs for GA, MS, and NC", () => {
    assert.equal(estimateStandardW2StateIncomeTax2026("GA", input("GA", 2_500_000), profile).annualEstimatedStateIncomeTaxCents, 49900);
    assert.equal(estimateStandardW2StateIncomeTax2026("MS", input("MS", 2_500_000), profile).annualEstimatedStateIncomeTaxCents, 26800);
    assert.equal(estimateStandardW2StateIncomeTax2026("NC", input("NC", 2_500_000), profile).annualEstimatedStateIncomeTaxCents, 48878);
  });
  it("derives Arizona's 2026 indexed standard deduction and applies the supported ordinary dependent credit", () => {
    const highIncome = estimateStandardW2StateIncomeTax2026("AZ", input("AZ", 25_000_000), profile);
    assert.equal(highIncome.taxableIncomeCents, 23_390_000);
    assert.equal(highIncome.taxBeforeCreditsCents, 584_750);
    assert.equal(highIncome.annualEstimatedStateIncomeTaxCents, 584_750);
    const zeroDepBelowThreshold = estimateStandardW2StateIncomeTax2026("AZ", input("AZ", 10_000_000), profile);
    assert.equal(zeroDepBelowThreshold.finalEstimatedAnnualLiabilityCalculable, true);
    assert.equal(zeroDepBelowThreshold.creditsCents, 0);
    assert.equal(zeroDepBelowThreshold.annualEstimatedStateIncomeTaxCents, 209_750);
    const dependentCredit = estimateStandardW2StateIncomeTax2026("AZ", {
      ...input("AZ", 19_900_000),
      householdStateSpecificFacts: { "AZ-2026-residency": "FULL_YEAR_RESIDENT", "AZ-2026-dependentUnderSeventeenCount": 1 },
    }, { ...profile, qualifyingDependentCount: 1, qualifyingChildCount: 1 });
    assert.equal(dependentCredit.taxBeforeCreditsCents, 457_250);
    assert.equal(dependentCredit.creditsCents, 12_500);
    assert.equal(dependentCredit.annualEstimatedStateIncomeTaxCents, 444_750);
    const countRequired = estimateStandardW2StateIncomeTax2026("AZ", input("AZ", 10_000_000), { ...profile, qualifyingDependentCount: 1 });
    assert.deepEqual(countRequired.missingFactKeys, ["AZ-2026-dependentUnderSeventeenCount"]);
    const atLastPositiveBoundary = estimateStandardW2StateIncomeTax2026("AZ", input("AZ", 21_900_000), { ...profile, qualifyingDependentCount: 1 });
    assert.deepEqual(atLastPositiveBoundary.missingFactKeys, ["AZ-2026-dependentUnderSeventeenCount"]);
    const justAboveFullPhaseout = estimateStandardW2StateIncomeTax2026("AZ", input("AZ", 21_900_001), { ...profile, qualifyingDependentCount: 1 });
    assert.equal(justAboveFullPhaseout.finalEstimatedAnnualLiabilityCalculable, true);
    assert.equal(justAboveFullPhaseout.creditsCents, 0);
    const nonrefundableCapped = estimateStandardW2StateIncomeTax2026("AZ", {
      ...input("AZ", 1_700_000),
      householdStateSpecificFacts: { "AZ-2026-residency": "FULL_YEAR_RESIDENT", "AZ-2026-dependentUnderSeventeenCount": 2 },
    }, { ...profile, qualifyingDependentCount: 2, qualifyingChildCount: 2 });
    assert.equal(nonrefundableCapped.taxBeforeCreditsCents, 2_250);
    assert.equal(nonrefundableCapped.creditsCents, 2_250);
    assert.equal(nonrefundableCapped.annualEstimatedStateIncomeTaxCents, 0);
  });
  it("calculates California's 2026 ordinary W-2 statewide tax base, published marginal schedules, and high-income surcharge without combining SDI", () => {
    // Independently derived from FTB 2026 Schedule X/Y/Z base-tax rows and rates,
    // plus the published $5,900/$11,800 standard deductions. Exemption credits are
    // intentionally not treated as zero, so every result remains tax-before-credit.
    const single25k = estimateStandardW2StateIncomeTax2026("CA", input("CA", 2_500_000), profile);
    assert.equal(single25k.taxableIncomeCents, 1_910_000);
    assert.equal(single25k.taxBeforeCreditsCents, 26_744);
    assert.equal(single25k.annualEstimatedStateIncomeTaxCents, null);
    assert.deepEqual(single25k.missingFactKeys, ["CA-2026-exemptionCreditPhaseoutAndOrdinaryCreditEligibility"]);
    assert.equal(estimateStandardW2StateIncomeTax2026("CA", input("CA", 10_000_000), profile).taxBeforeCreditsCents, 506_886);
    const joint100k = estimateStandardW2StateIncomeTax2026("CA", {
      ...input("CA", 10_000_000, "marriedFilingJointly"),
      earners: [{ id: "one", annualW2WagesCents: cents(5_000_000) }, { id: "two", annualW2WagesCents: cents(5_000_000) }],
    }, profile);
    assert.equal(joint100k.taxBeforeCreditsCents, 226_216);
    const joint360k = estimateStandardW2StateIncomeTax2026("CA", {
      ...input("CA", 36_000_000, "marriedFilingJointly"),
      earners: [{ id: "one", annualW2WagesCents: cents(18_000_000) }, { id: "two", annualW2WagesCents: cents(18_000_000) }],
    }, { ...profile, qualifyingDependentCount: 2, qualifyingChildCount: 2 });
    assert.equal(joint360k.taxBeforeCreditsCents, 2_501_772);
    assert.equal(estimateStandardW2StateIncomeTax2026("CA", input("CA", 100_000_000), profile).taxBeforeCreditsCents, 10_245_937);
    assert.equal(estimateStandardW2StateIncomeTax2026("CA", input("CA", 10_000_000, "headOfHousehold"), profile).taxBeforeCreditsCents, 260_697);
    assert.equal(estimateStandardW2StateIncomeTax2026("CA", input("CA", 2_500_000, "marriedFilingSeparately"), profile).taxBeforeCreditsCents, 26_744);
    assert.equal(estimateStandardW2StateIncomeTax2026("CA", input("CA", 590_000), profile).taxBeforeCreditsCents, 0);
    const surchargeBoundary = estimateStandardW2StateIncomeTax2026("CA", input("CA", 100_590_000), profile);
    assert.equal(surchargeBoundary.taxableIncomeCents, 100_000_000);
    assert.equal(surchargeBoundary.taxBeforeCreditsCents, 10_318_507);
    const surchargeApplies = estimateStandardW2StateIncomeTax2026("CA", input("CA", 100_590_100), profile);
    assert.equal(surchargeApplies.taxableIncomeCents, 100_000_100);
    assert.equal(surchargeApplies.taxBeforeCreditsCents, 10_318_520);
  });
  it("derives the North Carolina child deduction automatically and preserves Louisiana's material gap", () => {
    assert.equal(estimateStandardW2StateIncomeTax2026("NC", input("NC", 5_000_000), { ...profile, qualifyingChildCount: 2 }).annualEstimatedStateIncomeTaxCents, 136658);
    assert.equal(estimateStandardW2StateIncomeTax2026("LA", input("LA", 5_000_000), profile).finalEstimatedAnnualLiabilityCalculable, false);
  });
  it("retains supported statewide tax-before-credit estimates for Iowa, Kentucky, Idaho, and Colorado", () => {
    const iowa = estimateStandardW2StateIncomeTax2026("IA", input("IA", 10_000_000), profile);
    assert.equal(iowa.taxableIncomeCents, 8_390_000);
    assert.equal(iowa.annualEstimatedStateIncomeTaxCents, 318_820);
    const iowaLowIncome = estimateStandardW2StateIncomeTax2026("IA", input("IA", 5_000_000), profile);
    assert.equal(iowaLowIncome.taxBeforeCreditsCents, 128_820);
    assert.deepEqual(iowaLowIncome.missingFactKeys, ["IA-2026-federalEitcEligibilityAndAmount"]);
    const kentucky = estimateStandardW2StateIncomeTax2026("KY", input("KY", 10_000_000), profile);
    assert.equal(kentucky.taxableIncomeCents, 9_664_000);
    assert.equal(kentucky.taxBeforeCreditsCents, 338_240);
    assert.deepEqual(kentucky.missingFactKeys, ["KY-2026-familySizeTaxCreditPercentage"]);
    const colorado = estimateStandardW2StateIncomeTax2026("CO", input("CO", 10_000_000), profile);
    assert.equal(colorado.taxableIncomeCents, 8_390_000);
    assert.equal(colorado.taxBeforeCreditsCents, 369_160);
    assert.deepEqual(colorado.missingFactKeys, ["CO-2026-creditAndTaborEligibility"]);
    const idaho = estimateStandardW2StateIncomeTax2026("ID", input("ID", 10_000_000), profile);
    assert.equal(idaho.taxableIncomeCents, 8_390_000);
    assert.equal(idaho.taxBeforeCreditsCents, 444_670);
    assert.deepEqual(idaho.missingFactKeys, ["ID-2026-foodTaxAndOtherCreditEligibility"]);
  });
  it("calculates Kansas's statutory standard-deduction and ordinary exemption taxable income before 2024-and-later resident schedules", () => {
    const singleAtFirstBracket = estimateStandardW2StateIncomeTax2026("KS", input("KS", 3_576_500), profile);
    assert.equal(singleAtFirstBracket.taxableIncomeCents, 2_300_000);
    assert.equal(singleAtFirstBracket.taxBeforeCreditsCents, 119_600);
    const single100k = estimateStandardW2StateIncomeTax2026("KS", input("KS", 10_000_000), profile);
    assert.equal(single100k.taxableIncomeCents, 8_723_500);
    assert.equal(single100k.taxBeforeCreditsCents, 478_031);
    assert.equal(single100k.annualEstimatedStateIncomeTaxCents, null);
    assert.deepEqual(single100k.missingFactKeys, ["KS-2026-individualCreditEligibilityAndAmount"]);
    const joint100k = estimateStandardW2StateIncomeTax2026("KS", {
      ...input("KS", 10_000_000, "marriedFilingJointly"),
      earners: [{ id: "one", annualW2WagesCents: cents(5_000_000) }, { id: "two", annualW2WagesCents: cents(5_000_000) }],
    }, profile);
    assert.equal(joint100k.taxableIncomeCents, 7_344_000);
    assert.equal(joint100k.taxBeforeCreditsCents, 392_315);
    const hoh100k = estimateStandardW2StateIncomeTax2026("KS", input("KS", 10_000_000, "headOfHousehold"), profile);
    assert.equal(hoh100k.taxableIncomeCents, 8_234_000);
    assert.equal(hoh100k.taxBeforeCreditsCents, 450_717);
    const mfs100k = estimateStandardW2StateIncomeTax2026("KS", input("KS", 10_000_000, "marriedFilingSeparately"), profile);
    assert.equal(mfs100k.taxableIncomeCents, 8_672_000);
    assert.equal(mfs100k.taxBeforeCreditsCents, 475_158);
    const joint360kWithTwoDependents = estimateStandardW2StateIncomeTax2026("KS", {
      ...input("KS", 36_000_000, "marriedFilingJointly"),
      earners: [{ id: "one", annualW2WagesCents: cents(18_000_000) }, { id: "two", annualW2WagesCents: cents(18_000_000) }],
    }, { ...profile, qualifyingDependentCount: 2, qualifyingChildCount: 2 });
    assert.equal(joint360kWithTwoDependents.taxableIncomeCents, 32_880_000);
    assert.equal(joint360kWithTwoDependents.taxBeforeCreditsCents, 1_817_224);
  });
  it("calculates Illinois ordinary full-year resident households with all taxpayer, spouse, and dependent exemptions", () => {
    assert.equal(estimateStandardW2StateIncomeTax2026("IL", input("IL", 10_000_000), profile).annualEstimatedStateIncomeTaxCents, 480_521);
    assert.equal(estimateStandardW2StateIncomeTax2026("IL", { ...input("IL", 25_000_000, "marriedFilingJointly"), earners: [{ id: "one", annualW2WagesCents: cents(12_500_000) }, { id: "two", annualW2WagesCents: cents(12_500_000) }] }, { ...profile, qualifyingDependentCount: 2, qualifyingChildCount: 2 }).annualEstimatedStateIncomeTaxCents, 1_179_585);
    assert.equal(estimateStandardW2StateIncomeTax2026("IL", input("IL", 25_000_001), { ...profile, qualifyingDependentCount: 2 }).annualEstimatedStateIncomeTaxCents, 1_237_500);
  });
  it("calculates Indiana's statewide full-year resident W-2 liability independently from unresolved county tax", () => {
    const single = estimateStandardW2StateIncomeTax2026("IN", input("IN", 10_000_000), profile);
    assert.equal(single.taxableIncomeCents, 9_900_000);
    assert.equal(single.annualEstimatedStateIncomeTaxCents, 292_050);
    const joint = estimateStandardW2StateIncomeTax2026("IN", {
      ...input("IN", 10_000_000, "marriedFilingJointly"),
      earners: [{ id: "one", annualW2WagesCents: cents(5_000_000) }, { id: "two", annualW2WagesCents: cents(5_000_000) }],
      householdStateSpecificFacts: { "IN-2026-residency": "FULL_YEAR_RESIDENT" },
    }, { ...profile, qualifyingDependentCount: 2, qualifyingChildCount: 2 });
    assert.equal(joint.taxableIncomeCents, 9_300_000);
    assert.equal(joint.annualEstimatedStateIncomeTaxCents, 274_350);
  });
  it("retains Indiana lower-income tax before credits without falsely claiming final liability when federal EITC may apply", () => {
    const ordinary = estimateStandardW2StateIncomeTax2026("IN", {
      ...input("IN", 5_000_000),
    }, { ...profile, qualifyingDependentCount: 1, qualifyingChildCount: 1 });
    assert.equal(ordinary.taxableIncomeCents, 4_650_000);
    assert.equal(ordinary.taxBeforeCreditsCents, 137_175);
    assert.equal(ordinary.annualEstimatedStateIncomeTaxCents, null);
    assert.equal(ordinary.finalEstimatedAnnualLiabilityCalculable, false);
    assert.deepEqual(ordinary.missingFactKeys, ["IN-2026-federalEitcEligibilityAndAmount"]);
    const firstTime = estimateStandardW2StateIncomeTax2026("IN", {
      ...input("IN", 5_000_000),
      householdStateSpecificFacts: { "IN-2026-residency": "FULL_YEAR_RESIDENT", "IN-2026-firstTimeAdditionalDependentChildCount": 1 },
    }, { ...profile, qualifyingDependentCount: 1, qualifyingChildCount: 1 });
    assert.equal(firstTime.taxableIncomeCents, 4_500_000);
    assert.equal(firstTime.taxBeforeCreditsCents, 132_750);
    assert.equal(firstTime.annualEstimatedStateIncomeTaxCents, null);
  });
  it("requires canonical federal results or a declared no-unsupported-pre-tax fallback", () => {
    const result = estimateStandardW2StateIncomeTax2026("GA", input("GA", 5_000_000), { ...profile, noUnsupportedPreTaxAdjustmentsConfirmed: false });
    assert.equal(result.finalEstimatedAnnualLiabilityCalculable, false);
    assert.deepEqual(result.missingFactKeys, ["canonicalFederalIncomeOrNoUnsupportedPreTaxAdjustmentsConfirmed"]);
  });
  it("preserves material Mississippi MFJ and unsupported-residency boundaries", () => {
    const joint = estimateStandardW2StateIncomeTax2026("MS", { ...input("MS", 18_000_000, "marriedFilingJointly"), earners: [{ id: "one", annualW2WagesCents: cents(18_000_000) }, { id: "two", annualW2WagesCents: cents(18_000_000) }] }, profile);
    assert.equal(joint.finalEstimatedAnnualLiabilityCalculable, false);
    const nonresident = estimateStandardW2StateIncomeTax2026("NC", { ...input("NC", 5_000_000), householdStateSpecificFacts: { "NC-2026-residency": "NONRESIDENT" } }, profile);
    assert.equal(nonresident.finalEstimatedAnnualLiabilityCalculable, false);
  });
  it("covers the required ordinary-income grid, MFJ/dependent scenario, and pre-tax safeguard without state-tax-return inputs", () => {
    const incomes = [2_500_000, 5_000_000, 10_000_000, 18_000_000, 25_000_000, 50_000_000];
    const expected = {
      GA: [49900, 174650, 424150, 823350, 1172650, 2420150],
      MS: [26800, 126800, 326800, 646800, 926800, 1926800],
      NC: [48878, 148628, 348128, 667328, 946628, 1944128],
    } as const;
    for (const state of ["GA", "MS", "NC"] as const) incomes.forEach((income, index) => {
      assert.equal(estimateStandardW2StateIncomeTax2026(state, input(state, income), profile).annualEstimatedStateIncomeTaxCents, expected[state][index]);
    });
    const marriedGa = estimateStandardW2StateIncomeTax2026("GA", { ...input("GA", 18_000_000, "marriedFilingJointly"), earners: [{ id: "one", annualW2WagesCents: cents(18_000_000) }, { id: "two", annualW2WagesCents: cents(18_000_000) }] }, { ...profile, qualifyingDependentCount: 2 });
    assert.equal(marriedGa.annualEstimatedStateIncomeTaxCents, 1596800);
    const marriedNc = estimateStandardW2StateIncomeTax2026("NC", { ...input("NC", 18_000_000, "marriedFilingJointly"), earners: [{ id: "one", annualW2WagesCents: cents(18_000_000) }, { id: "two", annualW2WagesCents: cents(18_000_000) }] }, { ...profile, qualifyingChildCount: 2 });
    assert.equal(marriedNc.annualEstimatedStateIncomeTaxCents, 1334655);
    const canonical = estimateStandardW2StateIncomeTax2026("NC", { ...input("NC", 10_000_000), federalIncome: { adjustedGrossIncomeCents: cents(8_000_000), taxableIncomeCents: cents(6_390_000) } }, { ...profile, noUnsupportedPreTaxAdjustmentsConfirmed: false });
    assert.equal(canonical.annualEstimatedStateIncomeTaxCents, 268328);
  });
  it("keeps Georgia's low-income-credit boundary and every incomplete state from being labeled final", () => {
    assert.equal(estimateStandardW2StateIncomeTax2026("GA", input("GA", 1_999_999), profile).finalEstimatedAnnualLiabilityCalculable, false);
    assert.equal(estimateStandardW2StateIncomeTax2026("GA", input("GA", 2_000_000), profile).annualEstimatedStateIncomeTaxCents, 24950);
    assert.equal(estimateStandardW2StateIncomeTax2026("LA", input("LA", 10_000_000), profile).finalEstimatedAnnualLiabilityCalculable, false);
  });
  it("applies Georgia's retained 2026 $5,000 dependent deduction to supported ordinary MFJ annual estimates", () => {
    const marriedGa = (qualifyingDependentCount: number) => estimateStandardW2StateIncomeTax2026("GA", {
      ...input("GA", 18_000_000, "marriedFilingJointly"),
      earners: [{ id: "one", annualW2WagesCents: cents(18_000_000) }, { id: "two", annualW2WagesCents: cents(18_000_000) }],
    }, { ...profile, qualifyingDependentCount });
    assert.equal(marriedGa(0).annualEstimatedStateIncomeTaxCents, 1646700);
    assert.equal(marriedGa(1).annualEstimatedStateIncomeTaxCents, 1621750);
    assert.equal(marriedGa(2).annualEstimatedStateIncomeTaxCents, 1596800);
    assert.equal(estimateStandardW2StateIncomeTax2026("GA", input("GA", 1_999_999), { ...profile, qualifyingDependentCount: 1 }).finalEstimatedAnnualLiabilityCalculable, false);
  });
  it("preserves Mississippi's separate-spouse zero-band and joint-allocation boundary", () => {
    assert.equal(estimateStandardW2StateIncomeTax2026("MS", input("MS", 1_830_000), profile).annualEstimatedStateIncomeTaxCents, 0);
    assert.equal(estimateStandardW2StateIncomeTax2026("MS", input("MS", 1_830_100), profile).annualEstimatedStateIncomeTaxCents, 4);
    const joint = estimateStandardW2StateIncomeTax2026("MS", { ...input("MS", 18_000_000, "marriedFilingJointly"), earners: [{ id: "one", annualW2WagesCents: cents(9_000_000) }, { id: "two", annualW2WagesCents: cents(9_000_000) }] }, profile);
    assert.equal(joint.finalEstimatedAnnualLiabilityCalculable, false);
    assert.deepEqual(joint.missingFactKeys, ["MS-2026-jointDeductionAllocationElection"]);
  });
  it("calculates Michigan's statewide tax before credits with $5,900 taxpayer, spouse, and dependent exemptions while keeping federal-EITC scenarios unresolved", () => {
    const highIncome = estimateStandardW2StateIncomeTax2026("MI", input("MI", 10_000_000), profile);
    assert.equal(highIncome.taxableIncomeCents, 9_410_000);
    assert.equal(highIncome.taxBeforeCreditsCents, 399_925);
    assert.equal(highIncome.annualEstimatedStateIncomeTaxCents, null);
    assert.deepEqual(highIncome.missingFactKeys, ["MI-2026-otherCreditEligibilityAndAmount"]);
    const joint = estimateStandardW2StateIncomeTax2026("MI", {
      ...input("MI", 10_000_000, "marriedFilingJointly"),
      earners: [{ id: "one", annualW2WagesCents: cents(5_000_000) }, { id: "two", annualW2WagesCents: cents(5_000_000) }],
    }, { ...profile, qualifyingDependentCount: 2, qualifyingChildCount: 2 });
    assert.equal(joint.taxableIncomeCents, 7_640_000);
    assert.equal(joint.taxBeforeCreditsCents, 324_700);
    assert.equal(joint.annualEstimatedStateIncomeTaxCents, null);
    const lowIncome = estimateStandardW2StateIncomeTax2026("MI", input("MI", 5_000_000), profile);
    assert.equal(lowIncome.taxBeforeCreditsCents, 187_425);
    assert.equal(lowIncome.annualEstimatedStateIncomeTaxCents, null);
    assert.deepEqual(lowIncome.missingFactKeys, ["MI-2026-federalEitcEligibilityAndAmount"]);
  });
  it("derives Pennsylvania taxable compensation from ordinary salary, applies Schedule SP above federal EITC phaseout, and fails closed on WPTC below phaseout", () => {
    // Above federal EITC completed-phaseout ($62,974 Single): 6-child Schedule SP rounding boundaries resolve cleanly
    const sixChildren = { ...profile, qualifyingDependentCount: 6, qualifyingChildCount: 6 };
    assert.equal(estimateStandardW2StateIncomeTax2026("PA", input("PA", 6_350_000), sixChildren).annualEstimatedStateIncomeTaxCents, 0);
    assert.equal(estimateStandardW2StateIncomeTax2026("PA", input("PA", 6_375_000), sixChildren).annualEstimatedStateIncomeTaxCents, 19_571);
    assert.equal(estimateStandardW2StateIncomeTax2026("PA", input("PA", 6_375_001), sixChildren).annualEstimatedStateIncomeTaxCents, 19_571);
    assert.equal(estimateStandardW2StateIncomeTax2026("PA", input("PA", 6_375_050), sixChildren).annualEstimatedStateIncomeTaxCents, 39_143);
    // Below federal EITC ceiling ($6,500 / $6,750 / $25,000 Single): fails closed on refundable WPTC while preserving taxBeforeCreditsCents
    const lowWptc = estimateStandardW2StateIncomeTax2026("PA", input("PA", 2_500_000), profile);
    assert.equal(lowWptc.finalEstimatedAnnualLiabilityCalculable, false);
    assert.equal(lowWptc.taxBeforeCreditsCents, 76_750);
    assert.equal(lowWptc.annualEstimatedStateIncomeTaxCents, null);
    assert.deepEqual(lowWptc.missingFactKeys, ["PA-2026-federalEitcEligibilityAndAmount"]);
    const retirement = estimateStandardW2StateIncomeTax2026("PA", { ...input("PA", 10_000_000), federalIncome: { adjustedGrossIncomeCents: cents(9_000_000), taxableIncomeCents: cents(7_500_000) } }, { ...profile, noUnsupportedPreTaxAdjustmentsConfirmed: false });
    assert.equal(retirement.taxableIncomeCents, 10_000_000);
    assert.equal(retirement.annualEstimatedStateIncomeTaxCents, 307000);
    assert.equal(estimateStandardW2StateIncomeTax2026("PA", input("PA", 5_000_000, "marriedFilingSeparately"), profile).finalEstimatedAnnualLiabilityCalculable, false);
    // Unknown dependent-filer status within Schedule SP range fails closed (never silently coerced to false)
    const unknownDepFiler = estimateStandardW2StateIncomeTax2026("PA", input("PA", 800_000), {
      qualifyingDependentCount: 0,
      qualifyingChildCount: 0,
      noUnsupportedPreTaxAdjustmentsConfirmed: true,
    });
    assert.equal(unknownDepFiler.finalEstimatedAnnualLiabilityCalculable, false);
    assert.deepEqual(unknownDepFiler.missingFactKeys, ["PA-2026-taxpayerCanBeClaimedAsDependent"]);
    // >9 dependent children scales linearly (+$9,500/child per 72 P.S. § 7304(d)(1))
    assert.equal(
      estimateStandardW2StateIncomeTax2026("PA", input("PA", 10_150_000), {
        ...profile,
        qualifyingDependentCount: 10,
        qualifyingChildCount: 10,
      }).annualEstimatedStateIncomeTaxCents,
      0,
    );
  });
  it("supports Pennsylvania health/benefit deductions and actual Box 16 overrides without duplicate reductions", () => {
    const health = estimateStandardW2StateIncomeTax2026("PA", { ...input("PA", 10_000_000), earners: [{ id: "one", annualW2WagesCents: cents(10_000_000), stateSpecificFacts: { "PA-2026-supportedPreTaxHealthAndBenefitDeductionsCents": cents(500_000) } }] }, profile);
    assert.equal(health.taxableIncomeCents, 9_500_000);
    assert.equal(health.annualEstimatedStateIncomeTaxCents, 291650);
    const box16 = estimateStandardW2StateIncomeTax2026("PA", { ...input("PA", 9_000_000), earners: [{ id: "one", annualW2WagesCents: cents(9_000_000), stateSpecificFacts: { "PA-2026-w2Box16CompensationCents": cents(10_000_000) } }], federalIncome: { adjustedGrossIncomeCents: cents(9_000_000), taxableIncomeCents: cents(7_500_000) } }, { ...profile, noUnsupportedPreTaxAdjustmentsConfirmed: false });
    assert.equal(box16.taxableIncomeCents, 10_000_000);
    assert.equal(box16.annualEstimatedStateIncomeTaxCents, 307000);
    const duplicate = estimateStandardW2StateIncomeTax2026("PA", { ...input("PA", 10_000_000), earners: [{ id: "one", annualW2WagesCents: cents(10_000_000), stateSpecificFacts: { "PA-2026-w2Box16CompensationCents": cents(9_500_000), "PA-2026-supportedPreTaxHealthAndBenefitDeductionsCents": cents(500_000) } }] }, profile);
    assert.equal(duplicate.finalEstimatedAnnualLiabilityCalculable, false);
    assert.deepEqual(duplicate.missingFactKeys, ["PA-2026-w2Box16CompensationCents-or-PA-2026-supportedPreTaxHealthAndBenefitDeductionsCents:one"]);
    const missingMaterial = estimateStandardW2StateIncomeTax2026("PA", { ...input("PA", 10_000_000), earners: [{ id: "one", annualW2WagesCents: cents(10_000_000), stateSpecificFacts: { "PA-2026-supportedPreTaxHealthAndBenefitDeductionsCents": cents(10_000_001) } }] }, profile);
    assert.equal(missingMaterial.finalEstimatedAnnualLiabilityCalculable, false);
  });
  it("covers Pennsylvania's required ordinary-income grid, MFJ/dependent scenario, and salary-estimation base", () => {
    const lowIncomes = [2_500_000, 5_000_000];
    const lowExpectedBeforeCredits = [76750, 153500];
    lowIncomes.forEach((income, index) => {
      const res = estimateStandardW2StateIncomeTax2026("PA", input("PA", income), profile);
      assert.equal(res.finalEstimatedAnnualLiabilityCalculable, false);
      assert.equal(res.taxBeforeCreditsCents, lowExpectedBeforeCredits[index]);
      assert.equal(res.annualEstimatedStateIncomeTaxCents, null);
      assert.deepEqual(res.missingFactKeys, ["PA-2026-federalEitcEligibilityAndAmount"]);
    });
    const incomes = [10_000_000, 18_000_000, 25_000_000, 50_000_000];
    const expected = [307000, 552600, 767500, 1535000];
    incomes.forEach((income, index) => assert.equal(estimateStandardW2StateIncomeTax2026("PA", input("PA", income), profile).annualEstimatedStateIncomeTaxCents, expected[index]));
    const jointInput = { ...input("PA", 18_000_000, "marriedFilingJointly"), earners: [{ id: "one", annualW2WagesCents: cents(18_000_000) }, { id: "two", annualW2WagesCents: cents(18_000_000) }] };
    assert.equal(estimateStandardW2StateIncomeTax2026("PA", jointInput, profile).annualEstimatedStateIncomeTaxCents, 1105200);
    assert.equal(estimateStandardW2StateIncomeTax2026("PA", jointInput, { ...profile, qualifyingDependentCount: 2, qualifyingChildCount: 2 }).annualEstimatedStateIncomeTaxCents, 1105200);
    const unsupportedResidency = estimateStandardW2StateIncomeTax2026("PA", { ...input("PA", 10_000_000), householdStateSpecificFacts: { "PA-2026-residency": "NONRESIDENT" } }, profile);
    assert.equal(unsupportedResidency.finalEstimatedAnnualLiabilityCalculable, false);
  });
});