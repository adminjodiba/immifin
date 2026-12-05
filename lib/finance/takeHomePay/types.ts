import type { CalculationRulesetProvenance, MoneyCents } from "@/lib/finance/calculationFoundation";
import type { StateSpecificInputBundle } from "@/lib/finance/taxInputs/types";
import type { AnnualStateIncomeTaxParameterPacket } from "@/lib/finance/taxRules/types";

export const FILING_STATUSES = [
  "single",
  "marriedFilingJointly",
  "marriedFilingSeparately",
  "headOfHousehold",
] as const;

export type FilingStatus = (typeof FILING_STATUSES)[number];
export type TaxDataAvailability = "VERIFIED" | "PREVIOUSLY_VERIFIED" | "UNAVAILABLE" | "NOT_APPLICABLE";

export type TaxComponentAvailability = {
  readonly availability: TaxDataAvailability;
  readonly source: string;
  readonly message: string | null;
};

export type ProgressiveBracket = {
  readonly upToCents: MoneyCents | null;
  readonly rateBasisPoints: number;
};

export type TakeHomeTaxRuleset = {
  readonly year: number;
  readonly id: string;
  readonly version: string;
  readonly canonicalSha256?: string;
  readonly provenance: CalculationRulesetProvenance;
  readonly federalBracketsByStatus: Record<FilingStatus, readonly ProgressiveBracket[]>;
  readonly standardDeductionByStatus: Record<FilingStatus, MoneyCents>;
  readonly socialSecurityRateBasisPoints: number;
  readonly socialSecurityWageBaseCents: MoneyCents;
  readonly medicareRateBasisPoints: number;
  readonly additionalMedicareRateBasisPoints: number;
  readonly additionalMedicareThresholdByStatus: Record<FilingStatus, MoneyCents>;
  readonly childTaxCreditPerQualifyingChildCents?: MoneyCents;
  readonly creditForOtherDependentPerDependentCents?: MoneyCents;
  readonly dependentCreditPhaseoutThresholdByStatus?: Record<FilingStatus, MoneyCents>;
  readonly dependentCreditPhaseoutReductionPerThousandCents?: MoneyCents;
  readonly federalEitcCompletedPhaseoutByStatusCents?: Record<FilingStatus, MoneyCents>;
  readonly stateIncomeTaxRulesets?: readonly AnnualStateIncomeTaxParameterPacket[];
};

export type W2EmploymentClassification = "PRIVATE_SECTOR_W2" | "FEDERAL_GOVERNMENT_W2" | "STATE_OR_LOCAL_GOVERNMENT_W2" | "OTHER_OR_UNKNOWN";
export type DependentCreditEligibility = "CONFIRMED_ELIGIBLE" | "CONFIRMED_NONE" | "UNKNOWN";

export type TakeHomePayInput = {
  readonly taxYear: number;
  readonly filingStatus: FilingStatus;
  readonly stateCode: string;
  readonly earner1AnnualW2IncomeCents: MoneyCents;
  readonly earner2AnnualW2IncomeCents?: MoneyCents;
  readonly monthlyHousingCents?: MoneyCents;
  readonly monthlyLivingExpensesCents?: MoneyCents;
  readonly qualifyingChildrenUnder17?: number;
  readonly otherQualifyingDependents?: number;
  readonly dependentCreditEligibility?: DependentCreditEligibility;
  readonly residenceZipCode?: string;
  readonly residenceCounty?: string;
  readonly residenceCity?: string;
  readonly workStateCode?: string;
  readonly fullYearResidentConfirmed?: boolean;
  readonly earner1EmploymentClassification?: W2EmploymentClassification;
  readonly earner2EmploymentClassification?: W2EmploymentClassification;
  readonly stateSpecificInputs?: StateSpecificInputBundle;
};

export type TakeHomePayBreakdown = {
  readonly annualHouseholdIncomeCents: MoneyCents;
  readonly taxableIncomeCents: MoneyCents;
  readonly federalIncomeTaxBeforeCreditsCents: MoneyCents;
  readonly appliedFederalTaxCreditsCents: MoneyCents;
  readonly federalDependentCreditsAvailability: "CALCULATED" | "UNAVAILABLE";
  readonly federalDependentCreditsMessage: string | null;
  readonly federalIncomeTaxCents: MoneyCents;
  readonly socialSecurityTaxCents: MoneyCents;
  readonly medicareTaxCents: MoneyCents;
  readonly additionalMedicareTaxCents: MoneyCents;
  readonly stateIncomeTaxCents: MoneyCents | null;
  readonly stateEmployeePayrollTaxCents: MoneyCents | null;
  readonly localIncomeTaxCents: MoneyCents | null;
  readonly localEmployeePayrollTaxCents: MoneyCents | null;
  readonly verifiedTaxSubtotalCents: MoneyCents;
  readonly knownTaxEstimateAvailable: boolean;
  readonly annualKnownTaxTakeHomeCents: MoneyCents | null;
  readonly monthlyKnownTaxTakeHomeCents: MoneyCents | null;
  readonly annualKnownTaxSavingsCents: MoneyCents | null;
  readonly monthlyKnownTaxSavingsCents: MoneyCents | null;
  readonly knownTaxSavingsRateBasisPoints: number | null;
  readonly annualTakeHomeCents: MoneyCents | null;
  readonly monthlyTakeHomeCents: MoneyCents | null;
  readonly annualHousingCents: MoneyCents;
  readonly annualLivingExpensesCents: MoneyCents;
  readonly annualSavingsCents: MoneyCents | null;
  readonly monthlySavingsCents: MoneyCents | null;
  readonly savingsRateBasisPoints: number | null;
  readonly taxComponentAvailability: Readonly<{
    federalIncomeTax: TaxComponentAvailability;
    socialSecurity: TaxComponentAvailability;
    medicare: TaxComponentAvailability;
    additionalMedicare: TaxComponentAvailability;
    stateIncomeTax: TaxComponentAvailability;
    stateEmployeePayrollTax: TaxComponentAvailability;
    localIncomeTax: TaxComponentAvailability;
    localEmployeePayrollTax: TaxComponentAvailability;
  }>;
  readonly completeTotalsAvailable: boolean;
};
