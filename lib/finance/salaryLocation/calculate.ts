import {
  addCents,
  subtractCents,
  type MoneyCents,
} from "@/lib/finance/calculationFoundation";
import { calculateLocationCost } from "@/lib/finance/locationCost/calculate";
import type {
  HousingConfigurationInput,
  LocationCostResult,
  ResolvedLocationCostData,
} from "@/lib/finance/locationCost/types";
import { calculateTakeHomePayWithTrustedAuthorizationProvider } from "@/lib/finance/takeHomePay/calculate";
import type { TrustedTaxAuthorizationProvider } from "@/lib/finance/takeHomePay/trustedRuntimeTaxEngine";
import type { FilingStatus, TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";
import {
  SALARY_LOCATION_CALCULATOR_KEY,
  type BreakEvenSalaryResult,
  type LocalIncomeTaxEvaluated,
  type SalaryLocationAudienceTier,
  type SalaryLocationComparisonInput,
  type SalaryLocationComparisonResult,
  type SalaryLocationSideInput,
  type SalaryLocationSideResult,
  type WinnerStatus,
} from "@/lib/finance/salaryLocation/types";

const ZERO = 0 as MoneyCents;
const TIE_THRESHOLD_ANNUAL_CENTS = 12000; // $120/yr ($10/mo)

function cents(v: number): MoneyCents {
  return v as MoneyCents;
}

function unwrap(r: ReturnType<typeof addCents> | ReturnType<typeof subtractCents>): MoneyCents {
  if (r.status !== "ok") {
    throw new RangeError("Salary location calculation exceeded safe integer range.");
  }
  return r.value;
}

function roundDivide(numerator: number, denominator: number): MoneyCents {
  if (denominator <= 0) throw new RangeError("Denominator must be positive.");
  const abs = Math.abs(numerator);
  const q = Math.floor(abs / denominator);
  const rem = abs % denominator;
  const rounded = rem * 2 >= denominator ? q + 1 : q;
  return cents(numerator < 0 ? -rounded : rounded);
}

function availableSavingsMetrics(takeHome: MoneyCents, knownExpenses: MoneyCents, tier: SalaryLocationAudienceTier) {
  const annualNetSavingsCents = unwrap(subtractCents(takeHome, knownExpenses));
  return {
    annualNetSavingsCents,
    monthlyNetSavingsCents: roundDivide(annualNetSavingsCents, 12),
    savingsRateOnTakeHomeBps: (tier === "pro" || tier === "power") && takeHome > 0
      ? Math.round((annualNetSavingsCents / takeHome) * 10_000)
      : null,
  };
}

/** Present historical partial snapshots using their original verified amounts; no new data lookup. */
export function presentSalaryLocationSnapshot(result: SalaryLocationComparisonResult): SalaryLocationComparisonResult {
  if (result.tier === "public" || !result.isPartialComparison) return result;
  const presentSide = (side: SalaryLocationSideResult): SalaryLocationSideResult => {
    const takeHome = side.annualKnownTaxTakeHomeCents;
    if (takeHome === null || !side.locationCost) return side;
    return {
      ...side,
      annualTakeHomeCents: takeHome,
      monthlyTakeHomeCents: roundDivide(takeHome, 12),
      ...availableSavingsMetrics(takeHome, side.locationCost.knownAnnualExpensesCents, result.tier),
    };
  };
  const locationA = presentSide(result.locationA);
  const locationB = presentSide(result.locationB);
  const diff = (b: MoneyCents | null | undefined, a: MoneyCents | null | undefined) =>
    b != null && a != null ? unwrap(subtractCents(b, a)) : null;
  const annualTakeHomeCents = diff(locationB.annualTakeHomeCents, locationA.annualTakeHomeCents);
  const annualNetSavingsCents = diff(locationB.annualNetSavingsCents, locationA.annualNetSavingsCents);
  const annualExpensesCents = diff(locationB.locationCost?.knownAnnualExpensesCents, locationA.locationCost?.knownAnnualExpensesCents);
  const annualTaxesCents = diff(locationB.taxes?.totalVerifiedAnnualTaxesCents, locationA.taxes?.totalVerifiedAnnualTaxesCents);
  const monthly = (amount: MoneyCents | null) => amount === null ? null : roundDivide(amount, 12);
  return {
    ...result,
    locationA,
    locationB,
    deltasBMinusA: {
      ...result.deltasBMinusA,
      annualTakeHomeCents, monthlyTakeHomeCents: monthly(annualTakeHomeCents),
      annualNetSavingsCents, monthlyNetSavingsCents: monthly(annualNetSavingsCents),
      annualExpensesCents, monthlyExpensesCents: monthly(annualExpensesCents),
      annualTaxesCents, monthlyTaxesCents: monthly(annualTaxesCents),
      savingsRateOnTakeHomeBps: locationA.savingsRateOnTakeHomeBps !== null && locationB.savingsRateOnTakeHomeBps !== null
        ? locationB.savingsRateOnTakeHomeBps - locationA.savingsRateOnTakeHomeBps : null,
    },
  };
}

/**
 * Founder Decision #5: Free-tier household benchmarks derived deterministically from filing status.
 */
export function resolveFreeTierHouseholdBenchmark(filingStatus: FilingStatus): {
  adults: number;
  children: number;
  disclosure: string;
} {
  if (filingStatus === "marriedFilingJointly") {
    return {
      adults: 2,
      children: 0,
      disclosure:
        "Free-tier living costs use a standardized Married Filing Jointly benchmark (2 adults, standard rental housing, paid childcare excluded). Upgrade to Pro to customize household size, spouse income, housing mode, and actual expenses.",
    };
  }
  if (filingStatus === "headOfHousehold") {
    return {
      adults: 1,
      children: 1,
      disclosure:
        "Free-tier living costs use a standardized Head of Household benchmark (1 adult and 1 dependent, standard rental housing, paid childcare excluded). Upgrade to Pro to customize household size, spouse income, housing mode, and actual expenses.",
    };
  }
  return {
    adults: 1,
    children: 0,
    disclosure:
      "Free-tier living costs use a standardized single-adult benchmark (1 adult, standard rental housing, paid childcare excluded). Upgrade to Pro to customize household size, spouse income, housing mode, and actual expenses.",
  };
}

export type LocalIncomeTaxEvaluator = (params: {
  readonly side: "A" | "B";
  readonly annualGrossCents: MoneyCents;
  readonly stateTaxableIncomeCents: MoneyCents;
  readonly stateIncomeTaxCents: MoneyCents | null;
}) => LocalIncomeTaxEvaluated;

type SideEvalDeps = {
  readonly tier: SalaryLocationAudienceTier;
  readonly taxYear: number;
  readonly filingStatus: FilingStatus;
  readonly adults: number;
  readonly children: number;
  readonly paidChildcareApplicable: boolean;
  readonly dependentCreditEligibility: "CONFIRMED_ELIGIBLE" | "CONFIRMED_NONE" | "UNKNOWN";
  readonly qualifyingChildrenUnder17: number;
  readonly otherQualifyingDependents: number;
  readonly ruleset: TakeHomeTaxRuleset;
  readonly rulesetCanonicalSha256?: string | null;
  readonly authProvider: TrustedTaxAuthorizationProvider;
  readonly colData: ResolvedLocationCostData;
  readonly evaluateLocalIncomeTax: LocalIncomeTaxEvaluator;
};

function evaluateSingleSide(
  side: "A" | "B",
  input: SalaryLocationSideInput,
  deps: SideEvalDeps,
): SalaryLocationSideResult {
  const isProOrPower = deps.tier === "pro" || deps.tier === "power";
  const primaryAnnualW2Cents = input.primaryAnnualW2Cents;
  // Founder Decision #1 & #3: Spouse W-2 income restricted strictly to Pro/Power.
  const spouseAnnualW2Cents = isProOrPower && deps.filingStatus === "marriedFilingJointly" ? (input.spouseAnnualW2Cents ?? ZERO) : ZERO;
  const grossAnnualCents = unwrap(addCents(primaryAnnualW2Cents, spouseAnnualW2Cents));
  const grossMonthlyCents = roundDivide(grossAnnualCents, 12);
  const rppAllItemsBps = deps.colData.rpp?.allItemsBps ?? null;
  const disclosures: string[] = [];
  const missingComponents: string[] = [];

  if (deps.tier === "public") {
    if (rppAllItemsBps === null) {
      missingComponents.push(`State Cost-of-Living Index (${input.stateCode})`);
      disclosures.push(`BEA Regional Price Parity index is unavailable for ${input.stateCode}.`);
    }
    return {
      side,
      stateCode: input.stateCode,
      countyFips: null,
      countyName: null,
      zipCode: null,
      cityName: null,
      primaryAnnualW2Cents,
      spouseAnnualW2Cents: ZERO,
      grossAnnualCents,
      grossMonthlyCents,
      rppAllItemsBps,
      taxes: null,
      annualTakeHomeCents: null,
      monthlyTakeHomeCents: null,
      annualKnownTaxTakeHomeCents: null,
      monthlyKnownTaxTakeHomeCents: null,
      locationCost: null,
      annualNetSavingsCents: null,
      monthlyNetSavingsCents: null,
      savingsRateOnTakeHomeBps: null,
      geoResolutionSummary: {
        rppGeoScope: deps.colData.rpp?.geoScope ?? "NONE",
        rppGeoName: deps.colData.rpp?.geoName ?? null,
        hudFmrGeoScope: null,
        childcareGeoScope: null,
        propertyTaxGeoScope: null,
      },
      isPartialEstimate: rppAllItemsBps === null,
      missingComponents,
      disclosures,
    };
  }

  // Free / Pro / Power: run Calculator #1's governed Tax Engine with per-earner FICA.
  const taxResult = calculateTakeHomePayWithTrustedAuthorizationProvider(
    {
      taxYear: deps.taxYear,
      filingStatus: deps.filingStatus,
      stateCode: input.stateCode,
      earner1AnnualW2IncomeCents: primaryAnnualW2Cents,
      earner2AnnualW2IncomeCents: spouseAnnualW2Cents > 0 ? spouseAnnualW2Cents : undefined,
      fullYearResidentConfirmed: true,
      dependentCreditEligibility: deps.dependentCreditEligibility,
      qualifyingChildrenUnder17: deps.qualifyingChildrenUnder17,
      otherQualifyingDependents: deps.otherQualifyingDependents,
      residenceZipCode: isProOrPower ? (input.zipCode ?? undefined) : undefined,
      stateSpecificInputs: {
        household: {
          taxpayerCanBeClaimedAsDependent: false,
          dependentUnderSixCount: 0,
          firstTimeAdditionalDependentChildCount: 0,
        },
      },
    },
    deps.authProvider,
    deps.ruleset,
  );

  if (taxResult.status !== "ok") {
    throw new Error(`Tax evaluation failed for Location ${side} (${input.stateCode}).`);
  }

  const tb = taxResult.value;
  const totalPayrollCents = unwrap(
    addCents(unwrap(addCents(tb.socialSecurityTaxCents, tb.medicareTaxCents)), tb.additionalMedicareTaxCents),
  );

  // Local income tax: Pro/Power evaluates county/local schedule; Free checks whether the state has confirmed no local income tax.
  const localTax: LocalIncomeTaxEvaluated = isProOrPower
    ? deps.evaluateLocalIncomeTax({
        side,
        annualGrossCents: grossAnnualCents,
        stateTaxableIncomeCents: tb.taxableIncomeCents,
        stateIncomeTaxCents: tb.stateIncomeTaxCents,
      })
    : tb.taxComponentAvailability.localIncomeTax.availability === "NOT_APPLICABLE"
      ? {
          availability: "NOT_APPLICABLE",
          annualCents: ZERO,
          sourceLabel: tb.taxComponentAvailability.localIncomeTax.source,
          disclosure: null,
        }
      : {
          availability: "UNAVAILABLE",
          annualCents: null,
          sourceLabel: tb.taxComponentAvailability.localIncomeTax.source,
          disclosure: `Local income tax may apply in ${input.stateCode} and is excluded on the state-level Free tier rather than treated as $0.`,
        };

  const stateIncomeUnavailable =
    tb.taxComponentAvailability.stateIncomeTax.availability === "UNAVAILABLE" ||
    tb.stateIncomeTaxCents === null;
  const effectiveStatePayrollAvailability =
    tb.taxComponentAvailability.stateEmployeePayrollTax.availability;
  const effectiveStatePayrollCents: MoneyCents | null = tb.stateEmployeePayrollTaxCents;
  const statePayrollUnavailable = effectiveStatePayrollAvailability === "UNAVAILABLE";
  const localIncomeUnavailable = isProOrPower && localTax.availability === "UNAVAILABLE";
  const localEmployeePayrollAvailability =
    tb.taxComponentAvailability.localEmployeePayrollTax.availability;
  const localEmployeePayrollCents: MoneyCents | null = tb.localEmployeePayrollTaxCents;
  const localEmployeePayrollUnavailable =
    isProOrPower && localEmployeePayrollAvailability === "UNAVAILABLE";

  if (stateIncomeUnavailable) {
    missingComponents.push(`State Income Tax (${input.stateCode})`);
    disclosures.push(
      `State income tax for ${input.stateCode} is currently unavailable in ruleset ${deps.ruleset.version} and is excluded rather than treated as $0.`,
    );
  }
  if (statePayrollUnavailable) {
    missingComponents.push(`State Employee Payroll Tax (${input.stateCode})`);
  }
  if (localIncomeUnavailable) {
    missingComponents.push(`Local Income Tax (${input.stateCode})`);
  }
  if (localEmployeePayrollUnavailable) {
    missingComponents.push(`Local Employee Payroll Tax (${input.stateCode})`);
  }
  if (!isProOrPower && localEmployeePayrollAvailability === "UNAVAILABLE") {
    disclosures.push(`Local employee payroll tax may apply in ${input.stateCode} and is excluded from the state-level Free estimate; no zero tax is assumed.`);
  }
  if (localTax.disclosure) {
    disclosures.push(localTax.disclosure);
  }
  if (tb.federalDependentCreditsMessage) {
    disclosures.push(tb.federalDependentCreditsMessage);
  }

  let verifiedTaxTotal = unwrap(addCents(tb.federalIncomeTaxCents, totalPayrollCents));
  if (!stateIncomeUnavailable && tb.stateIncomeTaxCents !== null) {
    verifiedTaxTotal = unwrap(addCents(verifiedTaxTotal, tb.stateIncomeTaxCents));
  }
  if (!statePayrollUnavailable && effectiveStatePayrollCents !== null) {
    verifiedTaxTotal = unwrap(addCents(verifiedTaxTotal, effectiveStatePayrollCents));
  }
  if (!localIncomeUnavailable && localTax.annualCents !== null) {
    verifiedTaxTotal = unwrap(addCents(verifiedTaxTotal, localTax.annualCents));
  }
  if (isProOrPower && !localEmployeePayrollUnavailable && localEmployeePayrollCents !== null) {
    verifiedTaxTotal = unwrap(addCents(verifiedTaxTotal, localEmployeePayrollCents));
  }

  const isPartialTaxEstimate =
    stateIncomeUnavailable ||
    statePayrollUnavailable ||
    localIncomeUnavailable ||
    localEmployeePayrollUnavailable;
  const totalAnnualTaxesCents = isPartialTaxEstimate ? null : verifiedTaxTotal;
  const annualKnownTaxTakeHomeCents = unwrap(subtractCents(grossAnnualCents, verifiedTaxTotal));
  const monthlyKnownTaxTakeHomeCents = roundDivide(annualKnownTaxTakeHomeCents, 12);
  const annualTakeHomeCents = annualKnownTaxTakeHomeCents;
  const monthlyTakeHomeCents = monthlyKnownTaxTakeHomeCents;

  // Shared Location Cost Engine
  const housingConfig: HousingConfigurationInput = isProOrPower
    ? (input.housing ?? { mode: "renting", rentMode: "ESTIMATED" })
    : { mode: "renting", rentMode: "ESTIMATED" };

  const locationCost: LocationCostResult = calculateLocationCost(
    {
      stateCode: input.stateCode,
      countyFips: isProOrPower ? input.countyFips : null,
      zipCode: isProOrPower ? input.zipCode : null,
      adults: deps.adults,
      children: deps.children,
      paidChildcareApplicable: isProOrPower ? deps.paidChildcareApplicable : false,
      housing: housingConfig,
      expenseOverrides: isProOrPower ? input.expenseOverrides : undefined,
    },
    deps.colData,
  );

  for (const cat of locationCost.unavailableCategories) {
    missingComponents.push(`${cat} (Location ${side})`);
  }
  for (const d of locationCost.disclosures) {
    disclosures.push(d);
  }

  const isPartialEstimate = isPartialTaxEstimate || locationCost.isPartialEstimate;
  const { annualNetSavingsCents, monthlyNetSavingsCents, savingsRateOnTakeHomeBps } =
    availableSavingsMetrics(annualTakeHomeCents, locationCost.knownAnnualExpensesCents, deps.tier);
  if (isPartialEstimate) {
    disclosures.push("Partial financial estimates use verified taxes and available expense amounts only. Missing components are excluded; actual take-home and savings may differ.");
  }

  // Geographic fallback disclosures when county/ZIP requested but engine fell back to state/non-metro.
  if (deps.colData.rpp?.geoScope === "STATE_NONMETRO") {
    disclosures.push(
      `Location ${side} (${input.stateCode}) uses BEA State Non-Metro Regional Price Parities (${deps.colData.rpp.versionLabel}) because the selected county is outside an OMB metropolitan statistical area.`,
    );
  } else if (isProOrPower && (input.countyFips || input.zipCode) && deps.colData.rpp?.geoScope === "STATE") {
    disclosures.push(
      `Location ${side} (${input.stateCode}) fell back to BEA statewide Regional Price Parities (${deps.colData.rpp.versionLabel}).`,
    );
  }
  if (isProOrPower && input.zipCode && deps.colData.hudFmr?.geoScope === "COUNTY") {
    disclosures.push(
      `Location ${side} (${input.stateCode}) uses HUD FY ${deps.colData.hudFmr.vintageYear} County Fair Market Rent fallback because ZIP-level SAFMR is not published for ZIP ${input.zipCode}.`,
    );
  } else if (isProOrPower && (input.countyFips || input.zipCode) && deps.colData.hudFmr?.geoScope === "STATE") {
    disclosures.push(
      `Location ${side} (${input.stateCode}) uses HUD FY ${deps.colData.hudFmr.vintageYear} statewide median rent fallback.`,
    );
  }

  return {
    side,
    stateCode: input.stateCode,
    countyFips: isProOrPower ? (input.countyFips ?? null) : null,
    countyName: isProOrPower ? (input.countyName ?? null) : null,
    zipCode: isProOrPower ? (input.zipCode ?? null) : null,
    cityName: isProOrPower ? (input.cityName ?? null) : null,
    primaryAnnualW2Cents,
    spouseAnnualW2Cents,
    grossAnnualCents,
    grossMonthlyCents,
    rppAllItemsBps,
    taxes: {
      federalIncomeBeforeCreditsCents: tb.federalIncomeTaxBeforeCreditsCents,
      appliedFederalTaxCreditsCents: tb.appliedFederalTaxCreditsCents,
      federalDependentCreditsAvailability: tb.federalDependentCreditsAvailability,
      federalIncomeCents: tb.federalIncomeTaxCents,
      socialSecurityCents: tb.socialSecurityTaxCents,
      medicareCents: tb.medicareTaxCents,
      additionalMedicareCents: tb.additionalMedicareTaxCents,
      totalPayrollCents,
      stateIncomeCents: tb.stateIncomeTaxCents,
      stateIncomeAvailability: tb.taxComponentAvailability.stateIncomeTax.availability,
      stateEmployeePayrollCents: effectiveStatePayrollCents,
      stateEmployeePayrollAvailability: effectiveStatePayrollAvailability,
      localIncomeCents: localTax.annualCents,
      localIncomeAvailability: localTax.availability,
      localEmployeePayrollCents,
      localEmployeePayrollAvailability,
      totalVerifiedAnnualTaxesCents: verifiedTaxTotal,
      totalAnnualTaxesCents,
      isPartialTaxEstimate,
    },
    annualTakeHomeCents,
    monthlyTakeHomeCents,
    annualKnownTaxTakeHomeCents,
    monthlyKnownTaxTakeHomeCents,
    locationCost,
    annualNetSavingsCents,
    monthlyNetSavingsCents,
    savingsRateOnTakeHomeBps,
    geoResolutionSummary: {
      rppGeoScope: deps.colData.rpp?.geoScope ?? "NONE",
      rppGeoName: deps.colData.rpp?.geoName ?? null,
      hudFmrGeoScope: deps.colData.hudFmr?.geoScope ?? null,
      childcareGeoScope: deps.paidChildcareApplicable ? (deps.colData.childcare?.geoScope ?? null) : null,
      propertyTaxGeoScope:
        housingConfig.mode !== "renting" ? (deps.colData.propertyTax?.geoScope ?? null) : null,
    },
    isPartialEstimate,
    missingComponents: Array.from(new Set(missingComponents)),
    disclosures: Array.from(new Set(disclosures)),
  };
}

/**
 * Founder Decisions #2 & #4:
 * Deterministic Household Savings-Based Break-Even Salary solver (Power-only, gated by Intelligence enablement).
 * Holds Location B spouse salary fixed and uses bounded integer-cent bisection to estimate the
 * Location B Primary W-2 Salary that yields equivalent estimated annual net savings to Location A.
 */
function solveSavingsBreakEvenPrimarySalaryB(params: {
  readonly targetAnnualSavingsCents: MoneyCents;
  readonly baseInputB: SalaryLocationSideInput;
  readonly depsB: SideEvalDeps;
  readonly referenceGrossACents: MoneyCents;
}): BreakEvenSalaryResult {
  const spouseFixed = params.baseInputB.spouseAnnualW2Cents ?? ZERO;
  const maxPrimary = Math.max(params.referenceGrossACents * 4, 200_000_000); // >= $2,000,000

  const evalSavingsAt = (primaryCents: number): MoneyCents | null => {
    const res = evaluateSingleSide(
      "B",
      { ...params.baseInputB, primaryAnnualW2Cents: cents(primaryCents) },
      params.depsB,
    );
    return res.isPartialEstimate ? null : res.annualNetSavingsCents;
  };

  const lowSavings = evalSavingsAt(0);
  const highSavings = evalSavingsAt(maxPrimary);

  if (lowSavings === null || highSavings === null) {
    return {
      status: "UNAVAILABLE_PARTIAL_DATA",
      requiredPrimaryAnnualW2Cents: null,
      requiredHouseholdAnnualW2Cents: null,
      spouseBHeldFixedAnnualCents: spouseFixed,
      disclosure:
        "Savings-based break-even salary cannot be calculated while material tax or expense data is unavailable.",
    };
  }

  if (lowSavings >= params.targetAnnualSavingsCents) {
    return {
      status: "CALCULATED",
      requiredPrimaryAnnualW2Cents: ZERO,
      requiredHouseholdAnnualW2Cents: spouseFixed,
      spouseBHeldFixedAnnualCents: spouseFixed,
      disclosure:
        spouseFixed > 0
          ? "Deterministic break-even holds Location B spouse salary fixed; even at $0 primary salary, Location B meets or exceeds Location A's net savings."
          : "Deterministic break-even accounts for taxes and household expenses; Location B meets Location A's net savings at $0 primary salary.",
    };
  }

  if (highSavings < params.targetAnnualSavingsCents) {
    return {
      status: "OUT_OF_RANGE",
      requiredPrimaryAnnualW2Cents: null,
      requiredHouseholdAnnualW2Cents: null,
      spouseBHeldFixedAnnualCents: spouseFixed,
      disclosure: "Required break-even salary exceeds the supported deterministic solver bound.",
    };
  }

  let lo = 0;
  let hi = maxPrimary;
  for (let iter = 0; iter < 36 && hi - lo > 100; iter++) {
    const mid = Math.floor((lo + hi) / 2);
    const s = evalSavingsAt(mid);
    if (s === null) {
      return {
        status: "UNAVAILABLE_PARTIAL_DATA",
        requiredPrimaryAnnualW2Cents: null,
        requiredHouseholdAnnualW2Cents: null,
        spouseBHeldFixedAnnualCents: spouseFixed,
        disclosure:
          "Savings-based break-even salary could not converge due to unavailable tax or expense data.",
      };
    }
    if (s < params.targetAnnualSavingsCents) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  // Round to nearest whole dollar (100 cents)
  const requiredPrimary = cents(Math.round(hi / 100) * 100);
  const requiredHousehold = unwrap(addCents(requiredPrimary, spouseFixed));

  return {
    status: "CALCULATED",
    requiredPrimaryAnnualW2Cents: requiredPrimary,
    requiredHouseholdAnnualW2Cents: requiredHousehold,
    spouseBHeldFixedAnnualCents: spouseFixed,
    disclosure:
      spouseFixed > 0
        ? "Deterministic savings break-even salary accounts for federal/state/local taxes and your Location B expenses while holding Location B spouse salary fixed."
        : "Deterministic savings break-even salary accounts for federal/state/local taxes and your Location B household expenses.",
  };
}

export function calculateSalaryLocationComparison(params: {
  readonly input: SalaryLocationComparisonInput;
  readonly tier: SalaryLocationAudienceTier;
  /** True only when Power tier + accessAI + platform Intelligence enablement flag is active. */
  readonly powerIntelligenceEnabled: boolean;
  readonly ruleset: TakeHomeTaxRuleset;
  readonly rulesetCanonicalSha256?: string | null;
  readonly authProvider: TrustedTaxAuthorizationProvider;
  readonly colDataA: ResolvedLocationCostData;
  readonly colDataB: ResolvedLocationCostData;
  readonly evaluateLocalIncomeTax: LocalIncomeTaxEvaluator;
}): SalaryLocationComparisonResult {
  const { input, tier, ruleset } = params;
  const isProOrPower = tier === "pro" || tier === "power";
  const freeBenchmark = resolveFreeTierHouseholdBenchmark(input.filingStatus);
  const adults = isProOrPower ? Math.max(input.filingStatus === "marriedFilingJointly" ? 2 : 1, Math.floor(input.adults ?? freeBenchmark.adults)) : freeBenchmark.adults;
  const children = isProOrPower ? Math.max(0, Math.floor(input.children ?? 0)) : freeBenchmark.children;
  const paidChildcareApplicable = isProOrPower && children > 0 && Boolean(input.paidChildcareApplicable);

  const dependentCreditEligibility = input.dependentCreditEligibility ?? "CONFIRMED_NONE";
  const qualifyingChildrenUnder17 =
    dependentCreditEligibility === "CONFIRMED_NONE"
      ? 0
      : Math.max(0, Math.floor(input.qualifyingChildrenUnder17 ?? 0));
  const otherQualifyingDependents =
    dependentCreditEligibility === "CONFIRMED_NONE"
      ? 0
      : Math.max(0, Math.floor(input.otherQualifyingDependents ?? 0));

  const baseDeps = {
    tier,
    taxYear: input.taxYear,
    filingStatus: input.filingStatus,
    adults,
    children,
    paidChildcareApplicable,
    dependentCreditEligibility,
    qualifyingChildrenUnder17,
    otherQualifyingDependents,
    ruleset,
    authProvider: params.authProvider,
    evaluateLocalIncomeTax: params.evaluateLocalIncomeTax,
  };

  const locationA = evaluateSingleSide("A", input.locationA, {
    ...baseDeps,
    colData: params.colDataA,
  });
  const locationB = evaluateSingleSide("B", input.locationB, {
    ...baseDeps,
    colData: params.colDataB,
  });

  // Signed B minus A differences (null-safe)
  const diffOrNull = (b: MoneyCents | null, a: MoneyCents | null): MoneyCents | null =>
    b !== null && a !== null ? unwrap(subtractCents(b, a)) : null;

  const grossAnnualDelta = unwrap(subtractCents(locationB.grossAnnualCents, locationA.grossAnnualCents));
  const grossMonthlyDelta = roundDivide(grossAnnualDelta, 12);
  const grossChangePctBps =
    locationA.grossAnnualCents > 0
      ? Math.round((grossAnnualDelta / locationA.grossAnnualCents) * 10_000)
      : null;

  const annualTaxesDelta = diffOrNull(
    locationB.taxes?.totalVerifiedAnnualTaxesCents ?? null,
    locationA.taxes?.totalVerifiedAnnualTaxesCents ?? null,
  );
  const annualTakeHomeDelta = diffOrNull(locationB.annualTakeHomeCents, locationA.annualTakeHomeCents);
  const annualExpensesDelta = diffOrNull(
    locationB.locationCost?.knownAnnualExpensesCents ?? null,
    locationA.locationCost?.knownAnnualExpensesCents ?? null,
  );
  const annualNetSavingsDelta = diffOrNull(
    locationB.annualNetSavingsCents,
    locationA.annualNetSavingsCents,
  );
  const savingsRateDeltaBps =
    locationB.savingsRateOnTakeHomeBps !== null && locationA.savingsRateOnTakeHomeBps !== null
      ? locationB.savingsRateOnTakeHomeBps - locationA.savingsRateOnTakeHomeBps
      : null;

  // COL-Based Equivalent Salary (Gross BEA RPP ratio — available across all tiers)
  const rppA = locationA.rppAllItemsBps;
  const rppB = locationB.rppAllItemsBps;
  const colEqAnnual =
    rppA !== null && rppB !== null && rppA > 0
      ? cents(Math.round((locationA.grossAnnualCents * rppB) / rppA))
      : null;
  const colIndexDeltaPctBps =
    rppA !== null && rppB !== null && rppA > 0 ? Math.round(((rppB - rppA) / rppA) * 10_000) : null;

  // Founder Decision #4: Household Savings-Based Break-Even Salary is Power-only + Intelligence-gated.
  let savingsBreakEvenSalaryB: BreakEvenSalaryResult;
  const spouseBFixed = locationB.spouseAnnualW2Cents;
  if (tier !== "power") {
    savingsBreakEvenSalaryB = {
      status: "LOCKED_POWER_ONLY",
      requiredPrimaryAnnualW2Cents: null,
      requiredHouseholdAnnualW2Cents: null,
      spouseBHeldFixedAnnualCents: spouseBFixed,
      disclosure:
        "Household savings-based break-even salary is a Power feature powered by IMMIFIN Intelligence.",
    };
  } else if (!params.powerIntelligenceEnabled) {
    savingsBreakEvenSalaryB = {
      status: "INTELLIGENCE_DISABLED",
      requiredPrimaryAnnualW2Cents: null,
      requiredHouseholdAnnualW2Cents: null,
      spouseBHeldFixedAnnualCents: spouseBFixed,
      disclosure: "Coming soon — IMMIFIN Intelligence.",
    };
  } else if (
    locationA.isPartialEstimate ||
    locationB.isPartialEstimate ||
    locationA.annualNetSavingsCents === null
  ) {
    savingsBreakEvenSalaryB = {
      status: "UNAVAILABLE_PARTIAL_DATA",
      requiredPrimaryAnnualW2Cents: null,
      requiredHouseholdAnnualW2Cents: null,
      spouseBHeldFixedAnnualCents: spouseBFixed,
      disclosure:
        "Savings-based break-even salary cannot be determined while material tax or expense data is unavailable.",
    };
  } else {
    savingsBreakEvenSalaryB = solveSavingsBreakEvenPrimarySalaryB({
      targetAnnualSavingsCents: locationA.annualNetSavingsCents,
      baseInputB: input.locationB,
      depsB: { ...baseDeps, colData: params.colDataB },
      referenceGrossACents: locationA.grossAnnualCents,
    });
  }

  // Founder Decision #6: Winner determination with strict partial-data guard.
  const isPartialComparison = locationA.isPartialEstimate || locationB.isPartialEstimate;
  let winnerStatus: WinnerStatus;
  let winnerSummary: string;

  if (tier === "public") {
    winnerStatus = isPartialComparison ? "INCONCLUSIVE_PARTIAL_DATA" : "PUBLIC_COL_ONLY";
    winnerSummary = isPartialComparison
      ? "State cost-of-living index data is unavailable for one or both states."
      : "Public view compares gross salary and BEA state cost-of-living purchasing power. Sign in free for taxes and household living costs.";
  } else if (isPartialComparison || annualNetSavingsDelta === null) {
    winnerStatus = "INCONCLUSIVE_PARTIAL_DATA";
    winnerSummary =
      "Estimated financial advantage is based on available taxes and expenses. No definitive winner can be declared while material components are unavailable.";
  } else if (Math.abs(annualNetSavingsDelta) <= TIE_THRESHOLD_ANNUAL_CENTS) {
    winnerStatus = "TIE";
    winnerSummary =
      "Both locations leave your household in a roughly equivalent financial position (within $10/month).";
  } else if (annualNetSavingsDelta > 0) {
    winnerStatus = "LOCATION_B";
    winnerSummary = `Location B (${locationB.stateCode}) leaves your household ahead by $${Math.round(annualNetSavingsDelta / 100).toLocaleString("en-US")}/year.`;
  } else {
    winnerStatus = "LOCATION_A";
    winnerSummary = `Location A (${locationA.stateCode}) leaves your household ahead by $${Math.round(Math.abs(annualNetSavingsDelta) / 100).toLocaleString("en-US")}/year.`;
  }

  if (tier === "free" && !isPartialComparison) {
    winnerSummary = `State-level estimate (local taxes excluded): ${winnerSummary}`;
  }

  const disclosures: string[] = [
    "Assumes full-year resident, W-2 wage income, and standard deduction in both locations; does not model part-year relocation tax splits or pre-tax payroll deductions.",
  ];
  if (tier === "free") {
    disclosures.push(freeBenchmark.disclosure);
    disclosures.push("Free results are state-level estimates using federal and state taxes. Local income and employee payroll taxes are outside the calculation scope; actual take-home pay and disposable income may differ.");
  }
  for (const d of locationA.disclosures) disclosures.push(d);
  for (const d of locationB.disclosures) disclosures.push(d);

  return {
    calculatorKey: SALARY_LOCATION_CALCULATOR_KEY,
    taxYear: input.taxYear,
    tier,
    filingStatus: input.filingStatus,
    householdBenchmark: {
      adults,
      children,
      isFreeTierBenchmark: tier === "free",
      paidChildcareApplicable,
    },
    locationA,
    locationB,
    deltasBMinusA: {
      grossAnnualCents: grossAnnualDelta,
      grossMonthlyCents: grossMonthlyDelta,
      grossChangePctBps,
      annualTaxesCents: annualTaxesDelta,
      monthlyTaxesCents: annualTaxesDelta !== null ? roundDivide(annualTaxesDelta, 12) : null,
      annualTakeHomeCents: annualTakeHomeDelta,
      monthlyTakeHomeCents: annualTakeHomeDelta !== null ? roundDivide(annualTakeHomeDelta, 12) : null,
      annualExpensesCents: annualExpensesDelta,
      monthlyExpensesCents: annualExpensesDelta !== null ? roundDivide(annualExpensesDelta, 12) : null,
      annualNetSavingsCents: annualNetSavingsDelta,
      monthlyNetSavingsCents:
        annualNetSavingsDelta !== null ? roundDivide(annualNetSavingsDelta, 12) : null,
      savingsRateOnTakeHomeBps: savingsRateDeltaBps,
    },
    colEquivalentSalaryB: {
      annualCents: colEqAnnual,
      monthlyCents: colEqAnnual !== null ? roundDivide(colEqAnnual, 12) : null,
      colIndexDeltaPctBps,
      disclosure:
        "COL-based equivalent salary reflects gross cost-of-living index parity (BEA Regional Price Parities) only and does not account for taxes or personalized expenses.",
    },
    savingsBreakEvenSalaryB,
    winnerStatus,
    winnerSummary,
    isPartialComparison,
    disclosures: Array.from(new Set(disclosures)),
    provenance: {
      taxRulesetId: ruleset.id,
      taxRulesetVersion: ruleset.version,
      taxRulesetCanonicalSha256: params.rulesetCanonicalSha256 ?? ruleset.canonicalSha256 ?? null,
      colDatasetVersionIds: {
        beaRpp: params.colDataA.rpp?.datasetVersionId ?? params.colDataB.rpp?.datasetVersionId ?? null,
        hudFmr:
          params.colDataA.hudFmr?.datasetVersionId ?? params.colDataB.hudFmr?.datasetVersionId ?? null,
        blsCe:
          params.colDataA.blsCe?.datasetVersionId ?? params.colDataB.blsCe?.datasetVersionId ?? null,
        dolNdcp:
          params.colDataA.childcare?.datasetVersionId ??
          params.colDataB.childcare?.datasetVersionId ??
          null,
      },
      colDatasetVintages: {
        beaRpp: params.colDataA.rpp
          ? `${params.colDataA.rpp.versionLabel} (${params.colDataA.rpp.vintageYear})`
          : params.colDataB.rpp
            ? `${params.colDataB.rpp.versionLabel} (${params.colDataB.rpp.vintageYear})`
            : null,
        hudFmr: params.colDataA.hudFmr
          ? `${params.colDataA.hudFmr.versionLabel} (FY ${params.colDataA.hudFmr.vintageYear})`
          : params.colDataB.hudFmr
            ? `${params.colDataB.hudFmr.versionLabel} (FY ${params.colDataB.hudFmr.vintageYear})`
            : null,
        blsCe: params.colDataA.blsCe
          ? `${params.colDataA.blsCe.versionLabel} (${params.colDataA.blsCe.vintageYear})`
          : params.colDataB.blsCe
            ? `${params.colDataB.blsCe.versionLabel} (${params.colDataB.blsCe.vintageYear})`
            : null,
        dolNdcp: params.colDataA.childcare
          ? `${params.colDataA.childcare.versionLabel} (${params.colDataA.childcare.vintageYear})`
          : params.colDataB.childcare
            ? `${params.colDataB.childcare.versionLabel} (${params.colDataB.childcare.vintageYear})`
            : null,
        propertyTax:
          params.colDataA.propertyTax?.versionLabel ??
          params.colDataB.propertyTax?.versionLabel ??
          null,
      },
    },
  };
}
