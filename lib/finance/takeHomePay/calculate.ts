import {
  addCents,
  calculationSuccess,
  createCalculationMetadata,
  scaleCents,
  subtractCents,
  unsupportedCalculation,
  type CalculationResult,
  type MoneyCents,
} from "@/lib/finance/calculationFoundation";
import { getWageTaxJurisdictionAvailability } from "./jurisdictions";
import { parseStateSpecificInputBundleStructure } from "./inputNormalization";
import { getTakeHomePayRuleset } from "./rulesets";
import type { ProgressiveBracket, TakeHomePayBreakdown, TakeHomePayInput, TakeHomeTaxRuleset } from "./types";
import { aggregateTaxCoverage } from "@/lib/finance/taxEngine2026/coverage";
import type { StateOrDistrictCode, TaxComponentResult, TaxEngine2026Input } from "@/lib/finance/taxEngine2026/contracts";
import { US_STATE_AND_DC_CODES } from "@/lib/finance/taxEngine2026/contracts";
import { evaluateTrustedRuntimeTaxComponents, type TrustedTaxAuthorizationProvider } from "./trustedRuntimeTaxEngine";
import { publishedTrustedTaxAuthorizationProvider } from "./publishedTrustedTaxAuthorization";

const ZERO = 0 as MoneyCents;


function valueOrThrow(result: ReturnType<typeof addCents> | ReturnType<typeof subtractCents> | ReturnType<typeof scaleCents>): MoneyCents {
  if (result.status !== "ok") throw new Error("Validated take-home calculation exceeded supported arithmetic range.");
  return result.value;
}

function percentage(amount: MoneyCents, basisPoints: number): MoneyCents {
  return valueOrThrow(scaleCents(amount, (basisPoints / 10_000).toFixed(4), "tax-rate"));
}

function progressiveTax(taxableIncomeCents: MoneyCents, brackets: readonly ProgressiveBracket[]): MoneyCents {
  let remaining = taxableIncomeCents;
  let lowerBound = ZERO;
  let total = ZERO;
  for (const bracket of brackets) {
    if (remaining <= ZERO) break;
    const span = bracket.upToCents === null ? remaining : Math.max(0, bracket.upToCents - lowerBound) as MoneyCents;
    const taxableAtRate = Math.min(remaining, span) as MoneyCents;
    total = valueOrThrow(addCents(total, percentage(taxableAtRate, bracket.rateBasisPoints)));
    remaining = valueOrThrow(subtractCents(remaining, taxableAtRate));
    if (bracket.upToCents !== null) lowerBound = bracket.upToCents;
  }
  return total;
}

function nonNegative(value: MoneyCents | undefined, field: string): void {
  if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
    throw new Error(`${field} must be a non-negative safe integer-cent amount.`);
  }
}

function annualizeMonthly(monthly: MoneyCents | undefined): MoneyCents {
  return ((monthly ?? ZERO) * 12) as MoneyCents;
}

function perEarnerSocialSecurity(income: MoneyCents, ruleset: TakeHomeTaxRuleset): MoneyCents {
  return percentage(Math.min(income, ruleset.socialSecurityWageBaseCents) as MoneyCents, ruleset.socialSecurityRateBasisPoints);
}

function perEarnerStateEmployeePayrollTax(income: MoneyCents, rateBasisPoints: number | null, wageBaseCents: MoneyCents | null): MoneyCents | null {
  if (rateBasisPoints === null) return null;
  return percentage(wageBaseCents === null ? income : Math.min(income, wageBaseCents) as MoneyCents, rateBasisPoints);
}

function notApplicableAmount(availability: "VERIFIED" | "PREVIOUSLY_VERIFIED" | "UNAVAILABLE" | "NOT_APPLICABLE"): MoneyCents | null {
  return availability === "NOT_APPLICABLE" ? ZERO : null;
}

const FEDERAL_SOURCE = "IRS Rev. Proc. 2025-32 / IRB 2025-45; SSA 2026 Contribution and Benefit Base; IRS Additional Medicare Tax guidance";
const FEDERAL_CREDIT_SOURCE = "IRS Rev. Proc. 2025-32 / IRB 2025-45 §3.11 and §3.12; 2026 Schedule 8812 and Instructions";

function rulesetSupportsDependentCredits(ruleset: TakeHomeTaxRuleset): boolean {
  return (
    ruleset.childTaxCreditPerQualifyingChildCents !== undefined &&
    ruleset.creditForOtherDependentPerDependentCents !== undefined &&
    ruleset.dependentCreditPhaseoutThresholdByStatus !== undefined &&
    ruleset.dependentCreditPhaseoutReductionPerThousandCents !== undefined
  );
}

function federalDependentCredits(input: TakeHomePayInput, ruleset: TakeHomeTaxRuleset, householdIncome: MoneyCents, taxBeforeCredits: MoneyCents): Readonly<{ appliedCents: MoneyCents; availability: "CALCULATED" | "UNAVAILABLE"; message: string | null }> {
  const eligibility = input.dependentCreditEligibility ?? "UNKNOWN";
  const children = input.qualifyingChildrenUnder17 ?? 0;
  const otherDependents = input.otherQualifyingDependents ?? 0;
  if (!Number.isSafeInteger(children) || children < 0 || !Number.isSafeInteger(otherDependents) || otherDependents < 0) throw new Error("Dependent counts must be non-negative whole numbers.");
  if (!rulesetSupportsDependentCredits(ruleset)) {
    if (eligibility === "CONFIRMED_NONE" && children === 0 && otherDependents === 0) {
      return { appliedCents: ZERO, availability: "CALCULATED", message: null };
    }
    return {
      appliedCents: ZERO,
      availability: "UNAVAILABLE",
      message: "Dependent credits are not included in this historical tax ruleset version. Federal income tax is shown before dependent credits.",
    };
  }
  if (eligibility === "UNKNOWN") return { appliedCents: ZERO, availability: "UNAVAILABLE", message: "Dependent-credit eligibility has not been confirmed. Federal income tax is shown before any unsupported child or other-dependent credit." };
  if (eligibility === "CONFIRMED_NONE") {
    if (children !== 0 || otherDependents !== 0) throw new Error("Confirmed no dependent credits requires zero qualifying-child and other-dependent counts.");
    return { appliedCents: ZERO, availability: "CALCULATED", message: null };
  }
  const potential = valueOrThrow(addCents(
    (children * ruleset.childTaxCreditPerQualifyingChildCents!) as MoneyCents,
    (otherDependents * ruleset.creditForOtherDependentPerDependentCents!) as MoneyCents,
  ));
  const threshold = ruleset.dependentCreditPhaseoutThresholdByStatus![input.filingStatus];
  const excess = Math.max(0, householdIncome - threshold);
  const phaseoutSteps = Math.ceil(excess / 100_000);
  const phaseout = (phaseoutSteps * ruleset.dependentCreditPhaseoutReductionPerThousandCents!) as MoneyCents;
  return { appliedCents: Math.min(taxBeforeCredits, Math.max(0, potential - phaseout)) as MoneyCents, availability: "CALCULATED", message: null };
}

function component(id: TaxComponentResult["id"], availability: TaxComponentResult["availability"], annualCents: MoneyCents | null, source: string, missingReason: string | null, taxYear = 2026): TaxComponentResult {
  return { id, availability, annualCents, requiredForCompleteTotals: true, missingReason, source: { authority: "IMMIFIN calculator ruleset", title: id, citation: source, url: null, publishedDate: null, accessedDate: null, version: String(taxYear) }, coverageEvidence: availability === "UNAVAILABLE" ? null : { ruleAppliesToTaxYear: true, requiredFactsAvailable: true, previouslyVerifiedRetentionPolicy: null } };
}

function asStateCode(value: string): StateOrDistrictCode | null {
  const normalized = value.trim().toUpperCase();
  return (US_STATE_AND_DC_CODES as readonly string[]).includes(normalized) ? normalized as StateOrDistrictCode : null;
}

function availabilityFromComponent(result: TaxComponentResult) {
  return { availability: result.availability, source: result.source?.citation ?? "Relevant tax authority", message: result.missingReason } as const;
}

function buildTaxEngineInput(input: TakeHomePayInput, householdIncome: MoneyCents, taxableIncome: MoneyCents, earner2: MoneyCents): TaxEngine2026Input | null {
  const residenceStateCode = asStateCode(input.stateCode);
  if (!residenceStateCode) return null;
  const workStateCode = input.workStateCode ? asStateCode(input.workStateCode) ?? undefined : undefined;
  const earnerFactsFor = (index: number): Record<string, number | boolean | string> | undefined => {
    const entry = input.stateSpecificInputs?.earners?.[index];
    if (!entry) return undefined;
    const mapped: Record<string, number | boolean | string> = {};
    if (typeof entry.paW2Box16CompensationCents === "number") {
      mapped["PA-2026-w2Box16CompensationCents"] = entry.paW2Box16CompensationCents;
    }
    if (typeof entry.paSupportedPreTaxHealthDeductionsCents === "number") {
      mapped["PA-2026-supportedPreTaxHealthAndBenefitDeductionsCents"] =
        entry.paSupportedPreTaxHealthDeductionsCents;
    }
    return Object.keys(mapped).length > 0 ? mapped : undefined;
  };
  const earner1Facts = earnerFactsFor(0);
  const earner2Facts = earnerFactsFor(1);
  const earners = [
    {
      id: "earner-1",
      annualW2WagesCents: input.earner1AnnualW2IncomeCents,
      workStateCode,
      ...(earner1Facts ? { stateSpecificFacts: earner1Facts } : {}),
      employment: { classification: input.earner1EmploymentClassification ?? "OTHER_OR_UNKNOWN" },
    },
    ...(input.earner2AnnualW2IncomeCents === undefined
      ? []
      : [
          {
            id: "earner-2",
            annualW2WagesCents: earner2,
            workStateCode,
            ...(earner2Facts ? { stateSpecificFacts: earner2Facts } : {}),
            employment: { classification: input.earner2EmploymentClassification ?? "OTHER_OR_UNKNOWN" },
          },
        ]),
  ];
  const householdFacts: Record<string, number | boolean | string> = {
    ...(input.fullYearResidentConfirmed ? { [`${residenceStateCode}-2026-residency`]: "FULL_YEAR_RESIDENT" } : {}),
  };
  const firstTimeChild = input.stateSpecificInputs?.household?.firstTimeAdditionalDependentChildCount;
  if (typeof firstTimeChild === "number") {
    householdFacts["IN-2026-firstTimeAdditionalDependentChildCount"] = firstTimeChild;
  }
  const underSix = input.stateSpecificInputs?.household?.dependentUnderSixCount;
  if (typeof underSix === "number") {
    householdFacts["SC-2026-dependentUnderSixCount"] = underSix;
  }
  return {
    taxYear: 2026,
    filingStatus: input.filingStatus,
    earners,
    geography: { residenceStateCode, workStateCode, zipCode: input.residenceZipCode || undefined, county: input.residenceCounty || undefined, city: input.residenceCity || undefined },
    federalIncome: { adjustedGrossIncomeCents: householdIncome, taxableIncomeCents: taxableIncome },
    householdStateSpecificFacts: householdFacts,
  };
}


/** Pure V1 W-2 model: standard deduction only; unavailable state/local data never becomes zero. */
export function calculateTakeHomePay(
  input: TakeHomePayInput,
  options?: Readonly<{ rulesetOverride?: TakeHomeTaxRuleset }>,
): CalculationResult<TakeHomePayBreakdown> {
  return calculateTakeHomePayWithTrustedAuthorizationProvider(
    input,
    publishedTrustedTaxAuthorizationProvider,
    options?.rulesetOverride,
  );
}

/** Internal runtime entry point. The provider is server-owned/immutable and never derives authorization from calculator input. */
export function calculateTakeHomePayWithTrustedAuthorizationProvider(
  input: TakeHomePayInput,
  authorizationProvider: TrustedTaxAuthorizationProvider,
  rulesetOverride?: TakeHomeTaxRuleset,
): CalculationResult<TakeHomePayBreakdown> {
  if (rulesetOverride && rulesetOverride.year !== input.taxYear) {
    return unsupportedCalculation(
      "taxYear",
      `Bound tax ruleset ${rulesetOverride.id} (${rulesetOverride.year}) does not match requested tax year ${input.taxYear}.`,
      null,
    );
  }
  const ruleset = rulesetOverride ?? getTakeHomePayRuleset(input.taxYear);
  if (!ruleset) return unsupportedCalculation("taxYear", `Tax year ${input.taxYear} is not supported. Select an officially verified ruleset.`, null);
  const metadata = createCalculationMetadata(ruleset.provenance);

  try {
    nonNegative(input.earner1AnnualW2IncomeCents, "earner1AnnualW2IncomeCents");
    nonNegative(input.earner2AnnualW2IncomeCents, "earner2AnnualW2IncomeCents");
    nonNegative(input.monthlyHousingCents, "monthlyHousingCents");
    nonNegative(input.monthlyLivingExpensesCents, "monthlyLivingExpensesCents");
    if (input.stateSpecificInputs !== undefined) {
      const earnerWages =
        input.earner2AnnualW2IncomeCents === undefined
          ? [input.earner1AnnualW2IncomeCents]
          : [input.earner1AnnualW2IncomeCents, input.earner2AnnualW2IncomeCents];
      const totalDeps =
        (input.qualifyingChildrenUnder17 ?? 0) + (input.otherQualifyingDependents ?? 0);
      const parsedBundle = parseStateSpecificInputBundleStructure(input.stateSpecificInputs, {
        earnerCount: earnerWages.length,
        qualifyingDependentCount: totalDeps,
        qualifyingChildCount: input.qualifyingChildrenUnder17 ?? 0,
        earnerWagesCents: earnerWages,
      });
      if (!parsedBundle.ok) {
        return unsupportedCalculation("stateSpecificInputs", parsedBundle.error, metadata);
      }
    }
    const earner2 = input.earner2AnnualW2IncomeCents ?? ZERO;
    const householdIncome = valueOrThrow(addCents(input.earner1AnnualW2IncomeCents, earner2));
    const taxableIncome = Math.max(0, householdIncome - ruleset.standardDeductionByStatus[input.filingStatus]) as MoneyCents;
    const federalIncomeTaxBeforeCredits = progressiveTax(taxableIncome, ruleset.federalBracketsByStatus[input.filingStatus]);
    const dependentCredits = federalDependentCredits(input, ruleset, householdIncome, federalIncomeTaxBeforeCredits);
    const federalIncomeTax = valueOrThrow(subtractCents(federalIncomeTaxBeforeCredits, dependentCredits.appliedCents));
    const socialSecurityTax = valueOrThrow(addCents(perEarnerSocialSecurity(input.earner1AnnualW2IncomeCents, ruleset), perEarnerSocialSecurity(earner2, ruleset)));
    const medicareTax = percentage(householdIncome, ruleset.medicareRateBasisPoints);
    const additionalMedicareTax = percentage(Math.max(0, householdIncome - ruleset.additionalMedicareThresholdByStatus[input.filingStatus]) as MoneyCents, ruleset.additionalMedicareRateBasisPoints);
    const annualHousing = annualizeMonthly(input.monthlyHousingCents);
    const annualLivingExpenses = annualizeMonthly(input.monthlyLivingExpensesCents);
    const jurisdiction = getWageTaxJurisdictionAvailability(input.stateCode);
    const isTaxYear2026 = input.taxYear === 2026;
    const engineInput = isTaxYear2026 ? buildTaxEngineInput(input, householdIncome, taxableIncome, earner2) : null;
    const earner1StateEmployeePayrollTax = isTaxYear2026
      ? perEarnerStateEmployeePayrollTax(input.earner1AnnualW2IncomeCents, jurisdiction.stateEmployeePayrollTaxRateBasisPoints, jurisdiction.stateEmployeePayrollTaxWageBaseCents)
      : null;
    const earner2StateEmployeePayrollTax = isTaxYear2026
      ? perEarnerStateEmployeePayrollTax(earner2, jurisdiction.stateEmployeePayrollTaxRateBasisPoints, jurisdiction.stateEmployeePayrollTaxWageBaseCents)
      : null;
    let stateEmployeePayrollTax = !isTaxYear2026
      ? null
      : earner1StateEmployeePayrollTax === null || earner2StateEmployeePayrollTax === null
        ? jurisdiction.stateEmployeePayrollTax.availability === "NOT_APPLICABLE" ? ZERO : null
        : valueOrThrow(addCents(earner1StateEmployeePayrollTax, earner2StateEmployeePayrollTax));
    let stateIncomeTax: MoneyCents | null = null;
    let localIncomeTax = isTaxYear2026 ? notApplicableAmount(jurisdiction.localIncomeTax.availability) : null;
    const localEmployeePayrollTax = isTaxYear2026 ? notApplicableAmount(jurisdiction.localEmployeePayrollTax.availability) : null;
    let stateIncomeAvailability = jurisdiction.stateIncomeTax;
    let statePayrollAvailability = isTaxYear2026
      ? jurisdiction.stateEmployeePayrollTax
      : {
          availability: "UNAVAILABLE" as const,
          source: "Relevant state workforce or tax authority",
          message: `Employee-paid state payroll-tax estimate unavailable for tax year ${input.taxYear}.`,
        };
    let localIncomeAvailability = isTaxYear2026
      ? jurisdiction.localIncomeTax
      : {
          availability: "UNAVAILABLE" as const,
          source: "Relevant city, county, school-district, or other local income-tax authority",
          message: `Local income-tax estimate unavailable for tax year ${input.taxYear}.`,
        };
    const localEmployeePayrollAvailability = isTaxYear2026
      ? jurisdiction.localEmployeePayrollTax
      : {
          availability: "UNAVAILABLE" as const,
          source: "Relevant city, county, school-district, or other local payroll-tax authority",
          message: `Local employee payroll-tax estimate unavailable for tax year ${input.taxYear}.`,
        };
    if (engineInput || asStateCode(input.stateCode)) {
      const earnerWagesCents =
        input.earner2AnnualW2IncomeCents === undefined
          ? [input.earner1AnnualW2IncomeCents]
          : [input.earner1AnnualW2IncomeCents, earner2];
      const trustedComponents = evaluateTrustedRuntimeTaxComponents(input, engineInput, authorizationProvider, {
        ruleset,
        ordinaryFederalIncomeTaxCents: federalIncomeTaxBeforeCredits,
        federalAgiCents: householdIncome,
        federalTaxableIncomeCents: taxableIncome,
        earnerWagesCents,
      });
      const engineStateIncome = trustedComponents.stateIncomeTax;
      if (engineStateIncome) {
        stateIncomeTax = engineStateIncome.annualCents;
        stateIncomeAvailability = availabilityFromComponent(engineStateIncome);
      }
      const enginePayroll = trustedComponents.stateEmployeePayrollTax;
      if (enginePayroll) {
        stateEmployeePayrollTax = enginePayroll.availability === "NOT_APPLICABLE" ? ZERO : enginePayroll.annualCents;
        statePayrollAvailability = availabilityFromComponent(enginePayroll);
      }
      const engineLocalIncome = trustedComponents.localIncomeTax;
      if (engineLocalIncome) {
        localIncomeTax = engineLocalIncome.availability === "NOT_APPLICABLE" ? ZERO : engineLocalIncome.annualCents;
        localIncomeAvailability = availabilityFromComponent(engineLocalIncome);
      }
    }
    const coverage = aggregateTaxCoverage({ annualHouseholdIncomeCents: householdIncome, annualHousingCents: annualHousing, annualLivingExpensesCents: annualLivingExpenses, components: [
      component("federalIncomeTax", "VERIFIED", federalIncomeTax, dependentCredits.availability === "CALCULATED" ? FEDERAL_CREDIT_SOURCE : FEDERAL_SOURCE, dependentCredits.message, ruleset.year),
      component("socialSecurity", "VERIFIED", socialSecurityTax, FEDERAL_SOURCE, null, ruleset.year),
      component("medicare", "VERIFIED", medicareTax, FEDERAL_SOURCE, null, ruleset.year),
      component("additionalMedicare", "VERIFIED", additionalMedicareTax, FEDERAL_SOURCE, null, ruleset.year),
      component("stateIncomeTax", stateIncomeAvailability.availability, stateIncomeTax, stateIncomeAvailability.source, stateIncomeAvailability.message, ruleset.year),
      component("stateEmployeePayrollTax", statePayrollAvailability.availability, stateEmployeePayrollTax, statePayrollAvailability.source, statePayrollAvailability.message, ruleset.year),
      component("localIncomeTax", localIncomeAvailability.availability, localIncomeTax, localIncomeAvailability.source, localIncomeAvailability.message, ruleset.year),
      component("localEmployeePayrollTax", localEmployeePayrollAvailability.availability, localEmployeePayrollTax, localEmployeePayrollAvailability.source, localEmployeePayrollAvailability.message, ruleset.year),
    ] });
    const verifiedTaxSubtotal = coverage.knownTaxSubtotalCents;
    const completeTotalsAvailable = coverage.completeTotalsEligible;
    const knownTaxEstimateAvailable = true;
    const annualKnownTaxTakeHome = coverage.annualKnownTaxTakeHomeCents;
    const annualKnownTaxSavings = coverage.annualKnownTaxSavingsCents;
    const totalTax = coverage.annualCompleteTaxSubtotalCents;
    const annualTakeHome = coverage.annualCompleteTakeHomeCents;
    const annualSavings = coverage.annualCompleteSavingsCents;
    return calculationSuccess({
      annualHouseholdIncomeCents: householdIncome,
      taxableIncomeCents: taxableIncome,
      federalIncomeTaxBeforeCreditsCents: federalIncomeTaxBeforeCredits,
      appliedFederalTaxCreditsCents: dependentCredits.appliedCents,
      federalDependentCreditsAvailability: dependentCredits.availability,
      federalDependentCreditsMessage: dependentCredits.message,
      federalIncomeTaxCents: federalIncomeTax,
      socialSecurityTaxCents: socialSecurityTax,
      medicareTaxCents: medicareTax,
      additionalMedicareTaxCents: additionalMedicareTax,
      stateIncomeTaxCents: stateIncomeTax,
      stateEmployeePayrollTaxCents: stateEmployeePayrollTax,
      localIncomeTaxCents: localIncomeTax,
      localEmployeePayrollTaxCents: localEmployeePayrollTax,
      verifiedTaxSubtotalCents: verifiedTaxSubtotal,
      knownTaxEstimateAvailable,
      annualKnownTaxTakeHomeCents: annualKnownTaxTakeHome,
      monthlyKnownTaxTakeHomeCents: annualKnownTaxTakeHome === null ? null : Math.round(annualKnownTaxTakeHome / 12) as MoneyCents,
      annualKnownTaxSavingsCents: annualKnownTaxSavings,
      monthlyKnownTaxSavingsCents: annualKnownTaxSavings === null ? null : Math.round(annualKnownTaxSavings / 12) as MoneyCents,
      knownTaxSavingsRateBasisPoints: annualKnownTaxSavings === null ? null : householdIncome === ZERO ? 0 : Math.round((annualKnownTaxSavings / householdIncome) * 10_000),
      annualTakeHomeCents: annualTakeHome,
      monthlyTakeHomeCents: annualTakeHome === null ? null : Math.round(annualTakeHome / 12) as MoneyCents,
      annualHousingCents: annualHousing,
      annualLivingExpensesCents: annualLivingExpenses,
      annualSavingsCents: annualSavings,
      monthlySavingsCents: annualSavings === null ? null : Math.round(annualSavings / 12) as MoneyCents,
      savingsRateBasisPoints: annualSavings === null ? null : householdIncome === ZERO ? 0 : Math.round((annualSavings / householdIncome) * 10_000),
      taxComponentAvailability: {
        federalIncomeTax: { availability: "VERIFIED", source: FEDERAL_SOURCE, message: null },
        socialSecurity: { availability: "VERIFIED", source: FEDERAL_SOURCE, message: null },
        medicare: { availability: "VERIFIED", source: FEDERAL_SOURCE, message: null },
        additionalMedicare: { availability: "VERIFIED", source: FEDERAL_SOURCE, message: null },
        stateIncomeTax: stateIncomeAvailability,
        stateEmployeePayrollTax: statePayrollAvailability,
        localIncomeTax: localIncomeAvailability,
        localEmployeePayrollTax: localEmployeePayrollAvailability,
      },
      completeTotalsAvailable,
    }, metadata);
  } catch (error) {
    return unsupportedCalculation("input", error instanceof Error ? error.message : "Unable to calculate this estimate.", metadata);
  }
}