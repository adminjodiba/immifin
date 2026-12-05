import { addCents, scaleCents, subtractCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
import { getTakeHomePayRuleset } from "@/lib/finance/takeHomePay/rulesets";
import type { FilingStatus, TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";
import type { StateOrDistrictCode, TaxEngine2026Input } from "./contracts";
import { evaluateFederalEitcCompletedPhaseout } from "./federalEitcDependency";
import { estimateExtendedStandardW2StateIncomeTax2026 } from "./standardW2StateRules2026";

export const STANDARD_W2_ESTIMATION_PROFILE_2026 = {
  id: "standard-w2-estimation-profile-v2.0",
  version: "2.0",
  taxYear: 2026,
  customerSuppliedFacts: ["filingStatus", "fullYearResidenceState", "primaryAndSecondaryW2Compensation", "qualifyingDependentCount", "qualifyingChildCount", "ArizonaUnderSeventeenDependentCountWhenApplicable", "supportedFederalTaxableWages", "canonicalFederalIncomeWhenAvailable", "PennsylvaniaW2Box16CompensationWhenAvailable", "PennsylvaniaSupportedPreTaxHealthAndBenefitDeductionsWhenApplicable", "IndianaFirstTimeAdditionalDependentChildCountWhenApplicable"],
  automaticallyDerivedFacts: ["householdFederalAGI", "federalTaxableIncome", "stateStandardDeduction", "supportedPersonalAndDependentCredits", "ArizonaDependentCredit", "MichiganTaxpayerSpouseAndDependentExemptions", "KansasTaxpayerSpouseDependentAndHeadOfHouseholdExemptions", "northCarolinaChildDeduction", "IllinoisPersonalAndDependentExemptionAllowance", "IndianaTaxpayerSpouseAndOrdinaryDependentExemptions", "IndianaAdditionalDependentChildExemption"],
  assumptions: ["ordinary salaried full-year resident W-2 employment", "under age 65", "not blind", "no non-W-2 income", "standard deduction unless a supported alternative is selected", "no itemized deductions unless explicitly supported and entered", "no qualified tips unless explicitly supported and entered", "no qualified overtime unless explicitly supported and entered", "no qualified passenger-vehicle loan interest unless explicitly supported and entered", "no special adoption exemptions unless explicitly supported and entered", "no exceptional state-specific adjustments unless explicitly supported and entered", "Illinois ordinary W-2 households do not claim Schedule M modifications or Illinois credits outside this profile", "Pennsylvania ordinary gross W-2 compensation is the default state taxable-compensation base", "Pennsylvania traditional retirement deferrals remain taxable compensation", "only explicitly supplied supported Pennsylvania pre-tax health and benefit deductions reduce derived Pennsylvania compensation", "no supported pre-tax amount is omitted or double counted"],
  exclusions: ["nonresident or part-year resident allocation", "self-employment and investment income", "itemized deductions unless explicitly supported", "taxpayer-elected Mississippi MFJ deduction allocation", "special-purpose credits unless explicitly supported", "unresolved local and employee-payroll taxes"],
} as const;

export type StandardW2ProfileInput = Readonly<{
  qualifyingDependentCount: number;
  qualifyingChildCount: number;
  /** If canonical federal results are absent, every W-2 earner must either provide this already federal-taxable wage base or confirm no pre-tax exclusions. */
  noUnsupportedPreTaxAdjustmentsConfirmed: boolean;
  /** Tri-state dependent-filer status (`undefined` = unknown; never silently assumed to be `false`). */
  taxpayerCanBeClaimedAsDependent?: boolean;
  /**
   * Explicitly bound immutable annual federal ruleset (`TakeHomeTaxRuleset`) matching `input.taxYear`.
   * Required for states with federal EITC dependencies (PA, IN, IA, MI); never falls back to the
   * latest active embedded ruleset for EITC evaluation.
   */
  federalRuleset?: TakeHomeTaxRuleset | null;
  /** Optional confirmed federal earned income in exact cents (IRC § 32(a)(2)(B) evaluates max(AGI, earned income)). */
  federalEarnedIncomeCents?: MoneyCents | null;
  /** Explicit completeness flag for federal AGI; `false` forces fail-closed on federal credit dependencies. */
  federalIncomeBasisComplete?: boolean;
}>;

export type StandardW2EstimatedStateIncomeTax2026 = Readonly<{
  profileId: typeof STANDARD_W2_ESTIMATION_PROFILE_2026.id;
  stateCode: StateOrDistrictCode;
  finalEstimatedAnnualLiabilityCalculable: boolean;
  annualEstimatedStateIncomeTaxCents: MoneyCents | null;
  taxBeforeCreditsCents: MoneyCents | null;
  taxableIncomeCents: MoneyCents | null;
  creditsCents: MoneyCents | null;
  federalAdjustedGrossIncomeCents: MoneyCents | null;
  federalTaxableIncomeCents: MoneyCents | null;
  missingFactKeys: readonly string[];
  unsupportedReason: string | null;
}>;

const ZERO = 0 as MoneyCents;
const cents = (value: number): MoneyCents => value as MoneyCents;
const valueOrThrow = (value: ReturnType<typeof addCents> | ReturnType<typeof subtractCents> | ReturnType<typeof scaleCents>): MoneyCents => {
  if (value.status !== "ok") throw new Error("Standard W-2 estimation exceeded the supported money range.");
  return value.value;
};
const sum = (values: readonly MoneyCents[]) => values.reduce((total, value) => valueOrThrow(addCents(total, value)), ZERO);
const taxAt = (base: MoneyCents, rateBasisPoints: number) => valueOrThrow(scaleCents(base, (rateBasisPoints / 10_000).toFixed(4), "standard-w2-state-tax"));
const floor = (value: number): MoneyCents => cents(Math.max(0, value));
const householdWages = (input: TaxEngine2026Input) => sum(input.earners.map((earner) => earner.annualW2WagesCents));
const deductionByStatus = (status: FilingStatus, values: Record<FilingStatus, number>) => cents(values[status]);
const unavailable = (stateCode: StateOrDistrictCode, reason: string, missingFactKeys: readonly string[] = []): StandardW2EstimatedStateIncomeTax2026 => ({ profileId: STANDARD_W2_ESTIMATION_PROFILE_2026.id, stateCode, finalEstimatedAnnualLiabilityCalculable: false, annualEstimatedStateIncomeTaxCents: null, taxBeforeCreditsCents: null, taxableIncomeCents: null, creditsCents: null, federalAdjustedGrossIncomeCents: null, federalTaxableIncomeCents: null, missingFactKeys, unsupportedReason: reason });
type PublishedMarginalSchedule = readonly Readonly<{ lowerCents: MoneyCents; baseTaxCents: MoneyCents; rateBasisPoints: number }>[];
const publishedMarginalTax = (taxable: MoneyCents, schedule: PublishedMarginalSchedule): MoneyCents => {
  const bracket = [...schedule].reverse().find((candidate) => taxable >= candidate.lowerCents);
  if (!bracket) throw new Error("Published marginal schedule must begin at zero taxable income.");
  return valueOrThrow(addCents(bracket.baseTaxCents, taxAt(cents(taxable - bracket.lowerCents), bracket.rateBasisPoints)));
};
const nonNegativeWholeHouseholdFact = (input: TaxEngine2026Input, key: string): number | null => {
  const value = input.householdStateSpecificFacts?.[key];
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
};
const nonNegativeCentsHouseholdFact = (input: TaxEngine2026Input, key: string): MoneyCents | null => {
  const value = input.householdStateSpecificFacts?.[key];
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value as MoneyCents : null;
};

function federalIncome(input: TaxEngine2026Input, profile: StandardW2ProfileInput): Readonly<{ agi: MoneyCents; taxable: MoneyCents }> | null {
  if (input.federalIncome) return { agi: input.federalIncome.adjustedGrossIncomeCents, taxable: input.federalIncome.taxableIncomeCents };
  if (!profile.noUnsupportedPreTaxAdjustmentsConfirmed) return null;
  const ruleset = profile.federalRuleset ?? getTakeHomePayRuleset(input.taxYear);
  if (!ruleset || ruleset.year !== input.taxYear) return null;
  const agi = householdWages(input);
  return { agi, taxable: floor(agi - ruleset.standardDeductionByStatus[input.filingStatus]) };
}

function childDeduction(status: FilingStatus, agi: MoneyCents, count: number): MoneyCents {
  const bands = status === "marriedFilingJointly"
    ? [[4_000_000, 300_000], [6_000_000, 250_000], [8_000_000, 200_000], [10_000_000, 150_000], [12_000_000, 100_000], [14_000_000, 50_000]]
    : status === "headOfHousehold"
      ? [[3_000_000, 300_000], [4_500_000, 250_000], [6_000_000, 200_000], [7_500_000, 150_000], [9_000_000, 100_000], [10_500_000, 50_000]]
      : [[2_000_000, 300_000], [3_000_000, 250_000], [4_000_000, 200_000], [5_000_000, 150_000], [6_000_000, 100_000], [7_000_000, 50_000]];
  const perChild = bands.find(([upper]) => agi <= upper)?.[1] ?? 0;
  return cents(perChild * count);
}

function resolveFederalEitcDependencyForProfile(
  input: TaxEngine2026Input,
  profile: StandardW2ProfileInput,
  federalAgiCents: MoneyCents,
  stateCreditName: string,
  belowThresholdReason: string,
): Readonly<{ conclusivelyZero: true }> | Readonly<{ conclusivelyZero: false; reason: string }> {
  // Strictly require an explicitly bound, tax-year-compatible immutable federal ruleset.
  // Never fall back to getTakeHomePayRuleset(input.taxYear) so historical or unbound callers
  // cannot accidentally inherit candidate or newer-version federal EITC parameters.
  const evaluated = evaluateFederalEitcCompletedPhaseout({
    taxYear: input.taxYear,
    filingStatus: input.filingStatus,
    boundFederalRuleset: profile.federalRuleset,
    federalAgiCents,
    federalEarnedIncomeCents: profile.federalEarnedIncomeCents,
    federalIncomeBasisComplete: profile.federalIncomeBasisComplete,
  });
  if (evaluated.conclusivelyZero) {
    return { conclusivelyZero: true };
  }
  return {
    conclusivelyZero: false,
    reason:
      evaluated.failureCode === "BELOW_COMPLETED_PHASEOUT_THRESHOLD"
        ? belowThresholdReason
        : `${stateCreditName} depends on federal EITC completed phaseout: ${evaluated.reason}`,
  };
}

function arizonaDependentCredit(agi: MoneyCents, status: FilingStatus, underSeventeenDependentCount: number, otherDependentCount: number): MoneyCents {
  const threshold = status === "marriedFilingJointly" ? 40_000_000 : 20_000_000;
  const phaseoutSteps = Math.max(0, Math.ceil((agi - threshold) / 100_000));
  const underSeventeenCredit = Math.max(0, 12_500 - phaseoutSteps * 625) * underSeventeenDependentCount;
  const otherDependentCredit = Math.max(0, 2_500 - phaseoutSteps * 125) * otherDependentCount;
  return cents(underSeventeenCredit + otherDependentCredit);
}

function pennsylvaniaTaxableCompensation(input: TaxEngine2026Input): Readonly<{ compensationCents: MoneyCents | null; reducedBelowGrossWages: boolean; missingFactKeys: readonly string[]; reason: string | null }> {
  const missingFactKeys: string[] = [];
  let reducedBelowGrossWages = false;
  const compensation = input.earners.map((earner) => {
    const box16 = earner.stateSpecificFacts?.["PA-2026-w2Box16CompensationCents"];
    const supportedHealthAndBenefitDeductions = earner.stateSpecificFacts?.["PA-2026-supportedPreTaxHealthAndBenefitDeductionsCents"];
    if (box16 !== undefined) {
      if (!Number.isSafeInteger(box16) || (box16 as number) < 0) {
        missingFactKeys.push(`PA-2026-w2Box16CompensationCents:${earner.id}`);
        return ZERO;
      }
      if (supportedHealthAndBenefitDeductions !== undefined) {
        missingFactKeys.push(`PA-2026-w2Box16CompensationCents-or-PA-2026-supportedPreTaxHealthAndBenefitDeductionsCents:${earner.id}`);
        return ZERO;
      }
      if ((box16 as number) < earner.annualW2WagesCents) reducedBelowGrossWages = true;
      return box16 as MoneyCents;
    }
    if (supportedHealthAndBenefitDeductions === undefined) return earner.annualW2WagesCents;
    if (!Number.isSafeInteger(supportedHealthAndBenefitDeductions) || (supportedHealthAndBenefitDeductions as number) < 0 || (supportedHealthAndBenefitDeductions as number) > earner.annualW2WagesCents) {
      missingFactKeys.push(`PA-2026-supportedPreTaxHealthAndBenefitDeductionsCents:${earner.id}`);
      return ZERO;
    }
    if ((supportedHealthAndBenefitDeductions as number) > 0) reducedBelowGrossWages = true;
    return valueOrThrow(subtractCents(earner.annualW2WagesCents, supportedHealthAndBenefitDeductions as MoneyCents));
  });
  return {
    compensationCents: missingFactKeys.length ? null : sum(compensation),
    reducedBelowGrossWages,
    missingFactKeys,
    reason: missingFactKeys.length
      ? "Pennsylvania compensation cannot safely use both actual W-2 Box 16 and a separately derived supported health/benefit deduction for the same earner, and supplied Pennsylvania compensation facts must be valid non-negative amounts."
      : null,
  };
}

function pennsylvaniaTaxForgivenessPercent(
  status: FilingStatus,
  eligibilityIncomeCents: MoneyCents,
  qualifyingDependentCount: number,
  qualifyingChildCount: number,
  taxpayerCanBeClaimedAsDependent: boolean | undefined,
  reducedBelowGrossWages: boolean,
): Readonly<{ percent: number | null; reason: string | null; missingFactKeys: readonly string[] }> {
  if (status === "marriedFilingSeparately") return { percent: null, reason: "Pennsylvania Schedule SP treats married filers as married even when they file separate returns and requires spouse eligibility income; that spouse-income scenario is outside this profile.", missingFactKeys: ["PA-2026-spouseEligibilityIncome"] };
  // Schedule SP's annual eligibility-income table is expressed in whole dollars. PA annual forms round money amounts to whole dollars before table lookup.
  const eligibilityIncomeDollars = Math.round(eligibilityIncomeCents / 100);
  const filingStatusBaseDollars = status === "marriedFilingJointly" ? 13_000 : 6_500;
  const maxPossibleCeilingDollars = filingStatusBaseDollars + qualifyingDependentCount * 9_500 + 2_250;
  if (qualifyingDependentCount > qualifyingChildCount && eligibilityIncomeDollars <= maxPossibleCeilingDollars) {
    return {
      percent: null,
      reason: "Pennsylvania Schedule SP counts only qualifying dependent children (minor or adult children claimed as federal dependents), not non-child dependents. Because other qualifying dependents are present within the potential Schedule SP income ceiling, Schedule SP-eligible dependent children cannot be determined safely.",
      missingFactKeys: ["PA-2026-scheduleSpEligibleDependentChildrenCount"],
    };
  }
  // Explicitly calculate the child-adjusted 100% forgiveness threshold before applying phaseout steps.
  const childAdjusted100PctThresholdDollars = filingStatusBaseDollars + qualifyingChildCount * 9_500;
  const maxEligibilityDollars = childAdjusted100PctThresholdDollars + 2_250;
  if (eligibilityIncomeDollars > maxEligibilityDollars) return { percent: 0, reason: null, missingFactKeys: [] };
  if (reducedBelowGrossWages) {
    return {
      percent: null,
      reason: "Pennsylvania Schedule SP eligibility income (Line 11) differs from PA taxable compensation when pre-tax employer benefit deductions or Box 16 exclusions reduce PA wages below gross W-2 wages (Schedule SP Line 10 adds back certain nontaxable withholding-plan payments). Because PA taxable compensation is within the Schedule SP threshold range, eligibility income cannot be assumed to equal reduced PA taxable compensation.",
      missingFactKeys: ["PA-2026-scheduleSpEligibilityIncome"],
    };
  }
  if (taxpayerCanBeClaimedAsDependent === true) return { percent: null, reason: "Pennsylvania Schedule SP eligibility for a taxpayer who may be claimed as another taxpayer's dependent depends on the claiming household's tax-forgiveness eligibility.", missingFactKeys: ["PA-2026-claimingHouseholdTaxForgivenessEligibility"] };
  if (status !== "headOfHousehold" && taxpayerCanBeClaimedAsDependent === undefined) {
    return {
      percent: null,
      reason: "Pennsylvania Schedule SP requires confirming whether you can be claimed as a dependent on another taxpayer's federal return when income is within the Schedule SP threshold range. Confirm dependent-filer status in Advanced tax details.",
      missingFactKeys: ["PA-2026-taxpayerCanBeClaimedAsDependent"],
    };
  }
  const phaseoutSteps =
    eligibilityIncomeDollars <= childAdjusted100PctThresholdDollars
      ? 0
      : Math.ceil((eligibilityIncomeDollars - childAdjusted100PctThresholdDollars) / 250);
  return { percent: Math.max(0, 100 - phaseoutSteps * 10), reason: null, missingFactKeys: [] };
}

function result(stateCode: StateOrDistrictCode, federal: Readonly<{ agi: MoneyCents; taxable: MoneyCents }>, taxable: MoneyCents, gross: MoneyCents, credits: MoneyCents): StandardW2EstimatedStateIncomeTax2026 {
  return { profileId: STANDARD_W2_ESTIMATION_PROFILE_2026.id, stateCode, finalEstimatedAnnualLiabilityCalculable: true, annualEstimatedStateIncomeTaxCents: floor(gross - credits), taxBeforeCreditsCents: gross, taxableIncomeCents: taxable, creditsCents: credits, federalAdjustedGrossIncomeCents: federal.agi, federalTaxableIncomeCents: federal.taxable, missingFactKeys: [], unsupportedReason: null };
}
function beforeCreditEstimate(stateCode: StateOrDistrictCode, federal: Readonly<{ agi: MoneyCents; taxable: MoneyCents }>, taxable: MoneyCents, gross: MoneyCents, reason: string, missingFactKeys: readonly string[]): StandardW2EstimatedStateIncomeTax2026 {
  return { profileId: STANDARD_W2_ESTIMATION_PROFILE_2026.id, stateCode, finalEstimatedAnnualLiabilityCalculable: false, annualEstimatedStateIncomeTaxCents: null, taxBeforeCreditsCents: gross, taxableIncomeCents: taxable, creditsCents: null, federalAdjustedGrossIncomeCents: federal.agi, federalTaxableIncomeCents: federal.taxable, missingFactKeys, unsupportedReason: reason };
}

/**
 * Pending-review profile calculator. This does not authorize Calculator #1/runtime use,
 * and never turns unresolved local/payroll coverage into zero.
 */
export function estimateStandardW2StateIncomeTax2026(stateCode: StateOrDistrictCode, input: TaxEngine2026Input, profile: StandardW2ProfileInput): StandardW2EstimatedStateIncomeTax2026 {
  if (input.taxYear !== STANDARD_W2_ESTIMATION_PROFILE_2026.taxYear) {
    return unavailable(
      stateCode,
      `The 2026 Standard W-2 Estimation Profile supports only tax year ${STANDARD_W2_ESTIMATION_PROFILE_2026.taxYear}; requested tax year ${String(input.taxYear)} cannot silently fall back to 2026 rules.`,
      ["taxYear"],
    );
  }
  if (input.geography.residenceStateCode !== stateCode || input.householdStateSpecificFacts?.[`${stateCode}-2026-residency`] !== "FULL_YEAR_RESIDENT") return unavailable(stateCode, "The Standard W-2 Estimation Profile supports only explicitly confirmed full-year residents.", [`${stateCode}-2026-residency`]);
  if (!Number.isSafeInteger(profile.qualifyingDependentCount) || profile.qualifyingDependentCount < 0 || !Number.isSafeInteger(profile.qualifyingChildCount) || profile.qualifyingChildCount < 0) return unavailable(stateCode, "Qualifying dependent and child counts must be non-negative whole numbers.", ["qualifyingDependentCount", "qualifyingChildCount"]);
  const federal = federalIncome(input, profile);
  if (!federal) return unavailable(stateCode, "Canonical federal income results are absent and the profile cannot safely use gross W-2 compensation until unsupported pre-tax adjustments are explicitly excluded.", ["canonicalFederalIncomeOrNoUnsupportedPreTaxAdjustmentsConfirmed"]);
  const status = input.filingStatus;
  switch (stateCode) {
    case "AZ": {
      const underSeventeenDependentCount = input.householdStateSpecificFacts?.["AZ-2026-dependentUnderSeventeenCount"] === undefined
        ? null
        : nonNegativeWholeHouseholdFact(input, "AZ-2026-dependentUnderSeventeenCount");
      if (underSeventeenDependentCount !== null && underSeventeenDependentCount > profile.qualifyingDependentCount) {
        return unavailable("AZ", "Arizona dependent-under-seventeen count must be a non-negative whole number no greater than the qualifying-dependent count.", ["AZ-2026-dependentUnderSeventeenCount"]);
      }
      const standard = deductionByStatus(status, { single: 1_610_000, marriedFilingJointly: 3_220_000, marriedFilingSeparately: 1_610_000, headOfHousehold: 2_415_000 });
      const taxable = floor(federal.agi - standard);
      const gross = taxAt(taxable, 250);
      // A.R.S. § 43-1073.01(B)-(C) (as amended by Laws 2026, Ch. 140 / H.B. 4168 §§ 18, 35(B)):
      // 5% reduction per $1,000 or fraction thereof over $200k (Single/MFS/HOH) or $400k (MFJ).
      // At excess = $19,000 (19 steps), 5% remains; at any excess > $19,000 (20+ steps, i.e. FAGI > $219k / $419k), credit is $0.
      const dependentCreditThreshold = status === "marriedFilingJointly" ? 40_000_000 : 20_000_000;
      const dependentCreditLastPositiveFagi = dependentCreditThreshold + 1_900_000;
      if (profile.qualifyingDependentCount === 0 || federal.agi > dependentCreditLastPositiveFagi) {
        return result("AZ", federal, taxable, gross, ZERO);
      }
      if (underSeventeenDependentCount === null) {
        return beforeCreditEstimate("AZ", federal, taxable, gross, "Arizona's 2026 dependent credit distinguishes qualifying dependents under age 17 from other dependents. Until that credit is conclusively fully phased out, that count is required before the profile can resolve the supported ordinary dependent credit.", ["AZ-2026-dependentUnderSeventeenCount"]);
      }
      const rawCredits = arizonaDependentCredit(federal.agi, status, underSeventeenDependentCount, profile.qualifyingDependentCount - underSeventeenDependentCount);
      const appliedCredits = cents(Math.min(gross, rawCredits));
      return result("AZ", federal, taxable, gross, appliedCredits);
    }
    case "CA": {
      const standard = deductionByStatus(status, { single: 590_000, marriedFilingJointly: 1_180_000, marriedFilingSeparately: 590_000, headOfHousehold: 1_180_000 });
      const taxable = floor(federal.agi - standard);
      // FTB 2026 Schedule X/Y/Z, Form 540 line 19/31. The published base-tax rows
      // are retained rather than reconstructed from rounded prior brackets.
      const schedule = status === "marriedFilingJointly"
        ? [
          { lowerCents: cents(0), baseTaxCents: cents(0), rateBasisPoints: 100 },
          { lowerCents: cents(2_291_200), baseTaxCents: cents(22_912), rateBasisPoints: 200 },
          { lowerCents: cents(5_431_400), baseTaxCents: cents(85_716), rateBasisPoints: 400 },
          { lowerCents: cents(8_572_200), baseTaxCents: cents(211_348), rateBasisPoints: 600 },
          { lowerCents: cents(11_899_600), baseTaxCents: cents(410_992), rateBasisPoints: 800 },
          { lowerCents: cents(15_039_400), baseTaxCents: cents(662_176), rateBasisPoints: 930 },
          { lowerCents: cents(76_821_800), baseTaxCents: cents(6_407_939), rateBasisPoints: 1030 },
          { lowerCents: cents(92_185_400), baseTaxCents: cents(7_990_390), rateBasisPoints: 1130 },
          { lowerCents: cents(153_642_600), baseTaxCents: cents(14_935_054), rateBasisPoints: 1230 },
        ] as const
        : status === "headOfHousehold"
          ? [
            { lowerCents: cents(0), baseTaxCents: cents(0), rateBasisPoints: 100 },
            { lowerCents: cents(2_292_700), baseTaxCents: cents(22_927), rateBasisPoints: 200 },
            { lowerCents: cents(5_431_600), baseTaxCents: cents(85_705), rateBasisPoints: 400 },
            { lowerCents: cents(7_001_800), baseTaxCents: cents(148_513), rateBasisPoints: 600 },
            { lowerCents: cents(8_665_400), baseTaxCents: cents(248_329), rateBasisPoints: 800 },
            { lowerCents: cents(10_235_600), baseTaxCents: cents(373_945), rateBasisPoints: 930 },
            { lowerCents: cents(52_238_500), baseTaxCents: cents(4_280_215), rateBasisPoints: 1030 },
            { lowerCents: cents(62_686_400), baseTaxCents: cents(5_356_349), rateBasisPoints: 1130 },
            { lowerCents: cents(104_477_100), baseTaxCents: cents(10_078_698), rateBasisPoints: 1230 },
          ] as const
          : [
            { lowerCents: cents(0), baseTaxCents: cents(0), rateBasisPoints: 100 },
            { lowerCents: cents(1_145_600), baseTaxCents: cents(11_456), rateBasisPoints: 200 },
            { lowerCents: cents(2_715_700), baseTaxCents: cents(42_858), rateBasisPoints: 400 },
            { lowerCents: cents(4_286_100), baseTaxCents: cents(105_674), rateBasisPoints: 600 },
            { lowerCents: cents(5_949_800), baseTaxCents: cents(205_496), rateBasisPoints: 800 },
            { lowerCents: cents(7_519_700), baseTaxCents: cents(331_088), rateBasisPoints: 930 },
            { lowerCents: cents(38_410_900), baseTaxCents: cents(3_203_970), rateBasisPoints: 1030 },
            { lowerCents: cents(46_092_700), baseTaxCents: cents(3_995_195), rateBasisPoints: 1130 },
            { lowerCents: cents(76_821_300), baseTaxCents: cents(7_467_527), rateBasisPoints: 1230 },
          ] as const;
      const regularTax = publishedMarginalTax(taxable, schedule);
      const mentalHealthServicesTax = taxable > 100_000_000 ? taxAt(cents(taxable - 100_000_000), 100) : ZERO;
      const gross = valueOrThrow(addCents(regularTax, mentalHealthServicesTax));
      return beforeCreditEstimate("CA", federal, taxable, gross, "California's 2026 Schedule X/Y/Z, standard deduction, and 1% Mental Health Services Tax above $1,000,000 of taxable income are supported for the ordinary W-2 base. California personal and dependent exemption credits require retained 2026 phaseout treatment, and other ordinary credit eligibility remains outside this profile, so statewide tax before credits is shown rather than final liability. California employee SDI and Paid Family Leave are separate payroll components and are not included here.", ["CA-2026-exemptionCreditPhaseoutAndOrdinaryCreditEligibility"]);
    }
    case "GA": {
      const standard = deductionByStatus(status, { single: 1_500_000, marriedFilingJointly: 3_000_000, marriedFilingSeparately: 1_500_000, headOfHousehold: 1_500_000 });
      const dependentDeduction = profile.qualifyingDependentCount * 500_000;
      const taxable = floor(federal.agi - standard - dependentDeduction);
      const gross = taxAt(taxable, 499);
      if (federal.agi < 2_000_000) return beforeCreditEstimate("GA", federal, taxable, gross, "Georgia's common low-income credit can apply below $20,000 federal AGI; the retained official page establishes eligibility but not the calculation table required for a final estimate, so statewide tax before credits is shown.", ["GA-2026-lowIncomeCreditTable"]);
      return result("GA", federal, taxable, gross, ZERO);
    }
    case "NC": {
      const standard = deductionByStatus(status, { single: 1_275_000, marriedFilingJointly: 2_550_000, marriedFilingSeparately: 1_275_000, headOfHousehold: 1_912_500 });
      const children = childDeduction(status, federal.agi, profile.qualifyingChildCount);
      const taxable = floor(federal.agi - standard - children);
      return result("NC", federal, taxable, taxAt(taxable, 399), ZERO);
    }
    case "IA": {
      const taxable = federal.taxable;
      const gross = taxAt(taxable, 380);
      const eitcCheck = resolveFederalEitcDependencyForProfile(
        input,
        profile,
        federal.agi,
        "Iowa Earned Income Tax Credit",
        "Iowa's common earned-income-credit treatment can depend on a claimed federal EITC. This ordinary W-2 scenario is below the 2026 federal completed-phaseout ceiling, so the profile retains statewide tax before credits rather than treating an unresolved common credit as zero.",
      );
      if (eitcCheck.conclusivelyZero) return result("IA", federal, taxable, gross, ZERO);
      return beforeCreditEstimate("IA", federal, taxable, gross, eitcCheck.reason, ["IA-2026-federalEitcEligibilityAndAmount"]);
    }
    case "IL": {
      const threshold = status === "marriedFilingJointly" ? 50_000_000 : 25_000_000;
      const exemptionCount = (status === "marriedFilingJointly" ? 2 : 1) + profile.qualifyingDependentCount;
      const exemption = federal.agi > threshold ? ZERO : cents(exemptionCount * 292_500);
      const taxable = floor(federal.agi - exemption);
      return result("IL", federal, taxable, taxAt(taxable, 495), ZERO);
    }
    case "IN": {
      const firstTimeAdditionalDependentChildCount = input.householdStateSpecificFacts?.["IN-2026-firstTimeAdditionalDependentChildCount"] === undefined
        ? 0
        : nonNegativeWholeHouseholdFact(input, "IN-2026-firstTimeAdditionalDependentChildCount");
      if (firstTimeAdditionalDependentChildCount === null || firstTimeAdditionalDependentChildCount > profile.qualifyingChildCount) {
        return unavailable("IN", "Indiana first-time additional dependent-child count must be a non-negative whole number no greater than the qualifying-child count.", ["IN-2026-firstTimeAdditionalDependentChildCount"]);
      }
      const taxpayerAndSpouseExemption = status === "marriedFilingJointly" ? 200_000 : 100_000;
      const ordinaryDependentExemption = profile.qualifyingDependentCount * 100_000;
      const additionalDependentChildExemption = profile.qualifyingChildCount * 150_000;
      const firstTimeAdditionalExemption = firstTimeAdditionalDependentChildCount * 150_000;
      const taxable = floor(federal.agi - taxpayerAndSpouseExemption - ordinaryDependentExemption - additionalDependentChildExemption - firstTimeAdditionalExemption);
      const gross = taxAt(taxable, 295);
      const eitcCheck = resolveFederalEitcDependencyForProfile(
        input,
        profile,
        federal.agi,
        "Indiana Earned Income Tax Credit",
        "Indiana's EITC is 10% of a claimed federal EITC. This ordinary W-2 scenario is below the 2026 federal completed-phaseout ceiling, so federal-EITC eligibility and amount remain material. The state tax-before-credit estimate is shown, but final Indiana liability is unavailable.",
      );
      if (eitcCheck.conclusivelyZero) return result("IN", federal, taxable, gross, ZERO);
      return beforeCreditEstimate("IN", federal, taxable, gross, eitcCheck.reason, ["IN-2026-federalEitcEligibilityAndAmount"]);
    }
    case "KY": {
      const standard = status === "marriedFilingJointly" ? 672_000 : 336_000;
      const taxable = floor(federal.agi - standard);
      return beforeCreditEstimate("KY", federal, taxable, taxAt(taxable, 350), "Kentucky's Family Size Tax Credit is a common nonrefundable credit based on modified gross income and family size. The retained 2026 rate and standard deduction establish statewide tax before credits, but the annual family-size table and all required modified-income facts are not modeled in this profile.", ["KY-2026-familySizeTaxCreditPercentage"]);
    }
    case "KS": {
      // K.S.A. 79-32,117 starts with federal AGI and the V2 boundary excludes
      // Kansas additions/subtractions. K.S.A. 79-32,118/119 supply the standard
      // deduction path, and K.S.A. 79-32,121b supplies ordinary personal,
      // dependent, and HOH exemptions before K.S.A. 79-32,110's schedules.
      const standard = deductionByStatus(status, { single: 360_500, marriedFilingJointly: 824_000, marriedFilingSeparately: 412_000, headOfHousehold: 618_000 });
      const personalExemption = status === "marriedFilingJointly" ? 1_832_000 : 916_000;
      const dependentExemption = profile.qualifyingDependentCount * 232_000;
      const headOfHouseholdExemption = status === "headOfHousehold" ? 232_000 : 0;
      const taxable = floor(federal.agi - standard - personalExemption - dependentExemption - headOfHouseholdExemption);
      const joint = status === "marriedFilingJointly";
      const firstBracketUpper = joint ? 4_600_000 : 2_300_000;
      const firstBracketTax = joint ? 239_200 : 119_600;
      const gross = taxable <= firstBracketUpper
        ? taxAt(taxable, 520)
        : valueOrThrow(addCents(cents(firstBracketTax), taxAt(cents(taxable - firstBracketUpper), 558)));
      return beforeCreditEstimate("KS", federal, taxable, gross, "Kansas's 2026 resident standard-deduction and ordinary personal/dependent/HOH-exemption path, statutory federal-AGI starting point, and resident tax schedules are supported under the ordinary no-Kansas-modification boundary. Kansas individual credit eligibility and amounts require facts outside this profile, so statewide tax before credits is shown rather than final liability.", ["KS-2026-individualCreditEligibilityAndAmount"]);
    }
    case "CO": {
      const taxable = federal.taxable;
      return beforeCreditEstimate("CO", federal, taxable, taxAt(taxable, 440), "Colorado income tax begins with modified federal taxable income. The V2 ordinary-W-2 profile uses federal taxable income under its no-exception-adjustment boundary, but Colorado credits, TABOR refunds, and other modifications remain outside the supported calculation; statewide tax before credits is shown.", ["CO-2026-creditAndTaborEligibility"]);
    }
    case "ID": {
      const taxable = federal.taxable;
      return beforeCreditEstimate("ID", federal, taxable, taxAt(taxable, 530), "Idaho's ordinary calculation uses Idaho taxable income and the V2 profile uses federal taxable income under its no-exception-modification boundary. Idaho food-tax and other credit eligibility remain outside the supported calculation, so statewide tax before credits is shown.", ["ID-2026-foodTaxAndOtherCreditEligibility"]);
    }
    case "MS": {
      const standard = deductionByStatus(status, { single: 230_000, marriedFilingJointly: 460_000, marriedFilingSeparately: 230_000, headOfHousehold: 340_000 });
      const personal = deductionByStatus(status, { single: 600_000, marriedFilingJointly: 1_200_000, marriedFilingSeparately: 600_000, headOfHousehold: 950_000 });
      const totalDeductions = standard + personal + profile.qualifyingDependentCount * 150_000;
      const taxable = floor(householdWages(input) - totalDeductions);
      if (status === "marriedFilingJointly") {
        // Miss. Code Ann. §§27-7-5, 27-7-17, 27-7-21: each spouse gets an independent $10,000 0% band while
        // spouses may allocate the combined $4,600 standard deduction + $12,000 personal exemption + $1,500/dependent
        // in any manner. Optimal tax-minimizing allocation absorbs income above each spouse's $10,000 0% band first.
        const excessAboveZeroBands = sum(input.earners.map((earner) => floor(earner.annualW2WagesCents - 1_000_000)));
        const optimalTaxableAboveZeroBand = floor(excessAboveZeroBands - totalDeductions);
        const optimalGross = taxAt(optimalTaxableAboveZeroBand, 400);
        return beforeCreditEstimate(
          "MS",
          federal,
          taxable,
          optimalGross,
          "Mississippi permits spouses filing jointly/combined to allocate their joint standard deduction ($4,600), personal exemption ($12,000), and dependent exemptions ($1,500 each) in any manner across spouses while each spouse receives a $10,000 0% bracket (Miss. Code Ann. §§27-7-5, 27-7-17, 27-7-21). The tax-minimizing optimal combined-return estimate is shown before credits, while final liability remains unresolved pending the taxpayer's allocation election.",
          ["MS-2026-jointDeductionAllocationElection"],
        );
      }
      return result("MS", federal, taxable, taxAt(floor(taxable - 1_000_000), 400), ZERO);
    }
    case "MI": {
      const exemptionCount = (status === "marriedFilingJointly" ? 2 : 1) + profile.qualifyingDependentCount;
      const taxable = floor(federal.agi - exemptionCount * 590_000);
      const gross = taxAt(taxable, 425);
      const eitcCheck = resolveFederalEitcDependencyForProfile(
        input,
        profile,
        federal.agi,
        "Michigan Earned Income Tax Credit",
        "Michigan's earned income tax credit depends on claimed federal EITC. This ordinary W-2 scenario is below the 2026 federal completed-phaseout ceiling, so federal-EITC eligibility and amount remain material. The statewide tax-before-credit estimate is shown, but final Michigan liability is unavailable; city income tax remains independent.",
      );
      if (!eitcCheck.conclusivelyZero) return beforeCreditEstimate("MI", federal, taxable, gross, eitcCheck.reason, ["MI-2026-federalEitcEligibilityAndAmount"]);
      return beforeCreditEstimate("MI", federal, taxable, gross, "Michigan common-credit eligibility and amounts outside the federal-EITC path remain unresolved. The bounded Standard W-2 Profile shows statewide tax before credits and does not silently set potentially applicable credits to zero; city income tax remains independent.", ["MI-2026-otherCreditEligibilityAndAmount"]);
    }
    case "PA": {
      if (profile.qualifyingChildCount > profile.qualifyingDependentCount) {
        return unavailable("PA", "Pennsylvania qualifying child count cannot exceed qualifying dependent count.", ["PA-2026-qualifyingChildCount"]);
      }
      const compensation = pennsylvaniaTaxableCompensation(input);
      if (compensation.compensationCents === null) return unavailable("PA", compensation.reason!, compensation.missingFactKeys);
      const gross = taxAt(compensation.compensationCents, 307);
      const forgiveness = pennsylvaniaTaxForgivenessPercent(
        status,
        compensation.compensationCents,
        profile.qualifyingDependentCount,
        profile.qualifyingChildCount,
        profile.taxpayerCanBeClaimedAsDependent,
        compensation.reducedBelowGrossWages,
      );
      if (forgiveness.percent === null) return beforeCreditEstimate("PA", federal, compensation.compensationCents, gross, forgiveness.reason!, forgiveness.missingFactKeys);
      const wptcCheck = resolveFederalEitcDependencyForProfile(
        input,
        profile,
        federal.agi,
        "Pennsylvania Working Pennsylvanians Tax Credit",
        "Pennsylvania's refundable Working Pennsylvanians Tax Credit equals 10% of claimed federal EITC. Because confirmed federal income is below the annual federal EITC completed-phaseout ceiling, federal EITC eligibility and amount remain material (even when Schedule SP applies). Statewide tax before credits is retained, and final Pennsylvania liability fails closed.",
      );
      if (!wptcCheck.conclusivelyZero) {
        return beforeCreditEstimate("PA", federal, compensation.compensationCents, gross, wptcCheck.reason, ["PA-2026-federalEitcEligibilityAndAmount"]);
      }
      const credits = cents(Math.min(gross, valueOrThrow(scaleCents(gross, (forgiveness.percent / 100).toFixed(2), "pa-schedule-sp-tax-forgiveness"))));
      return result("PA", federal, compensation.compensationCents, gross, credits);
    }
    default: {
      const extended = estimateExtendedStandardW2StateIncomeTax2026(stateCode, input, profile, federal);
      if (extended) return extended;
      return unavailable(stateCode, "No Standard W-2 Estimation Profile rule is defined for this jurisdiction.");
    }
  }
}