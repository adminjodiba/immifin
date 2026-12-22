import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type {
  HousingConfigurationInput,
  LocationCostResult,
  LocationExpenseOverrides,
} from "@/lib/finance/locationCost/types";
import type { FilingStatus, TaxDataAvailability } from "@/lib/finance/takeHomePay/types";

export const SALARY_LOCATION_CALCULATOR_KEY = "salary-location-comparison" as const;

export type SalaryLocationAudienceTier = "public" | "free" | "pro" | "power";

export type SalaryLocationSideInput = {
  readonly label?: string;
  readonly stateCode: string;
  readonly countyFips?: string | null;
  readonly countyName?: string | null;
  readonly zipCode?: string | null;
  readonly cityName?: string | null;
  readonly primaryAnnualW2Cents: MoneyCents;
  /** Pro/Power only; ignored/rejected for Public and Free. */
  readonly spouseAnnualW2Cents?: MoneyCents;
  /** Pro/Power only; Free defaults to standard rental housing. */
  readonly housing?: HousingConfigurationInput;
  /** Pro/Power only; Free uses benchmark living costs. */
  readonly expenseOverrides?: LocationExpenseOverrides;
};

export type SalaryLocationComparisonInput = {
  readonly taxYear: number;
  readonly filingStatus: FilingStatus;
  /** Pro/Power only; Free derives deterministically from filingStatus. */
  readonly adults?: number;
  readonly children?: number;
  /** Pro/Power only; paid childcare must be explicitly applicable. */
  readonly paidChildcareApplicable?: boolean;
  /** Explicit federal dependent-credit eligibility passed through to the shared tax engine. */
  readonly dependentCreditEligibility?: "CONFIRMED_ELIGIBLE" | "CONFIRMED_NONE" | "UNKNOWN";
  readonly qualifyingChildrenUnder17?: number;
  readonly otherQualifyingDependents?: number;
  readonly locationA: SalaryLocationSideInput;
  readonly locationB: SalaryLocationSideInput;
};

export type LocalIncomeTaxEvaluated = {
  readonly availability: TaxDataAvailability;
  readonly annualCents: MoneyCents | null;
  readonly sourceLabel: string;
  readonly disclosure: string | null;
};

export type SalaryLocationSideResult = {
  readonly side: "A" | "B";
  readonly stateCode: string;
  readonly countyFips: string | null;
  readonly countyName: string | null;
  readonly zipCode: string | null;
  readonly cityName: string | null;
  readonly primaryAnnualW2Cents: MoneyCents;
  readonly spouseAnnualW2Cents: MoneyCents;
  readonly grossAnnualCents: MoneyCents;
  readonly grossMonthlyCents: MoneyCents;
  readonly rppAllItemsBps: number | null;
  /** Free/Pro/Power tax breakdown (null for Public tier). */
  readonly taxes: Readonly<{
    federalIncomeBeforeCreditsCents: MoneyCents;
    appliedFederalTaxCreditsCents: MoneyCents;
    federalDependentCreditsAvailability: "CALCULATED" | "UNAVAILABLE";
    federalIncomeCents: MoneyCents;
    socialSecurityCents: MoneyCents;
    medicareCents: MoneyCents;
    additionalMedicareCents: MoneyCents;
    totalPayrollCents: MoneyCents;
    stateIncomeCents: MoneyCents | null;
    stateIncomeAvailability: TaxDataAvailability;
    stateEmployeePayrollCents: MoneyCents | null;
    stateEmployeePayrollAvailability: TaxDataAvailability;
    localIncomeCents: MoneyCents | null;
    localIncomeAvailability: TaxDataAvailability;
    localEmployeePayrollCents: MoneyCents | null;
    localEmployeePayrollAvailability: TaxDataAvailability;
    totalVerifiedAnnualTaxesCents: MoneyCents;
    totalAnnualTaxesCents: MoneyCents | null;
    isPartialTaxEstimate: boolean;
  }> | null;
  /** Estimated take-home using verified taxes; consult taxes.isPartialTaxEstimate. Null for Public. */
  readonly annualTakeHomeCents: MoneyCents | null;
  readonly monthlyTakeHomeCents: MoneyCents | null;
  readonly annualKnownTaxTakeHomeCents: MoneyCents | null;
  readonly monthlyKnownTaxTakeHomeCents: MoneyCents | null;
  /** Shared Location Cost Engine output (null for Public tier). */
  readonly locationCost: LocationCostResult | null;
  /** Free: disposable income; Pro/Power: estimated savings using available taxes and expenses. Consult isPartialEstimate. Null for Public. */
  readonly annualNetSavingsCents: MoneyCents | null;
  readonly monthlyNetSavingsCents: MoneyCents | null;
  /** Pro/Power only: savings rate based strictly on take-home income: round((annualSavings / annualTakeHome) * 10000). Null for Public and Free tiers. */
  readonly savingsRateOnTakeHomeBps: number | null;
  /** Human-readable geographic resolution summary for dataset fallback disclosure. */
  readonly geoResolutionSummary?: Readonly<{
    rppGeoScope: string;
    rppGeoName: string | null;
    hudFmrGeoScope: string | null;
    childcareGeoScope: string | null;
    propertyTaxGeoScope: string | null;
  }>;
  readonly isPartialEstimate: boolean;
  readonly missingComponents: readonly string[];
  readonly disclosures: readonly string[];
};

export type WinnerStatus =
  | "LOCATION_A"
  | "LOCATION_B"
  | "TIE"
  | "INCONCLUSIVE_PARTIAL_DATA"
  | "PUBLIC_COL_ONLY";

export type BreakEvenSalaryStatus =
  | "CALCULATED"
  | "LOCKED_POWER_ONLY"
  | "INTELLIGENCE_DISABLED"
  | "UNAVAILABLE_PARTIAL_DATA"
  | "OUT_OF_RANGE";

export type BreakEvenSalaryResult = {
  readonly status: BreakEvenSalaryStatus;
  /** Required Location B Primary W-2 Salary (holding Location B Spouse Salary fixed). */
  readonly requiredPrimaryAnnualW2Cents: MoneyCents | null;
  /** Required Location B Total Household W-2 Salary (requiredPrimary + fixedSpouseB). */
  readonly requiredHouseholdAnnualW2Cents: MoneyCents | null;
  readonly spouseBHeldFixedAnnualCents: MoneyCents;
  readonly disclosure: string;
};

export type SalaryLocationComparisonResult = {
  readonly calculatorKey: typeof SALARY_LOCATION_CALCULATOR_KEY;
  readonly taxYear: number;
  readonly tier: SalaryLocationAudienceTier;
  readonly filingStatus: FilingStatus;
  readonly householdBenchmark: Readonly<{
    adults: number;
    children: number;
    isFreeTierBenchmark: boolean;
    paidChildcareApplicable: boolean;
  }>;
  readonly locationA: SalaryLocationSideResult;
  readonly locationB: SalaryLocationSideResult;
  /** Signed B minus A differences (null whenever either side is unavailable/null). */
  readonly deltasBMinusA: Readonly<{
    grossAnnualCents: MoneyCents;
    grossMonthlyCents: MoneyCents;
    grossChangePctBps: number | null;
    annualTaxesCents: MoneyCents | null;
    monthlyTaxesCents: MoneyCents | null;
    annualTakeHomeCents: MoneyCents | null;
    monthlyTakeHomeCents: MoneyCents | null;
    annualExpensesCents: MoneyCents | null;
    monthlyExpensesCents: MoneyCents | null;
    annualNetSavingsCents: MoneyCents | null;
    monthlyNetSavingsCents: MoneyCents | null;
    savingsRateOnTakeHomeBps: number | null;
  }>;
  /** Gross COL-based equivalent salary in Location B using BEA RPP All Items. */
  readonly colEquivalentSalaryB: Readonly<{
    annualCents: MoneyCents | null;
    monthlyCents: MoneyCents | null;
    colIndexDeltaPctBps: number | null;
    disclosure: string;
  }>;
  /** Power-only, Intelligence-gated deterministic household savings break-even salary. */
  readonly savingsBreakEvenSalaryB: BreakEvenSalaryResult;
  readonly winnerStatus: WinnerStatus;
  readonly winnerSummary: string;
  readonly isPartialComparison: boolean;
  readonly disclosures: readonly string[];
  readonly provenance: Readonly<{
    taxRulesetId: string | null;
    taxRulesetVersion: string | null;
    taxRulesetCanonicalSha256: string | null;
    colDatasetVersionIds: Readonly<{
      beaRpp: string | null;
      hudFmr: string | null;
      blsCe: string | null;
      dolNdcp: string | null;
    }>;
    colDatasetVintages?: Readonly<{
      beaRpp: string | null;
      hudFmr: string | null;
      blsCe: string | null;
      dolNdcp: string | null;
      propertyTax: string | null;
    }>;
  }>;
};
