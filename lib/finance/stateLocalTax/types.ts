import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import type { TaxDataAvailability } from "@/lib/finance/takeHomePay/types";

export const STATE_LOCAL_TAX_CALCULATOR_KEY = "state-local-tax" as const;
export const STATE_LOCAL_TAX_ENGINE_VERSION = "finance-salt-v1" as const;

/** Standardized IMMIFIN $100,000 Reference Income in integer cents. */
export const REFERENCE_INCOME_CENTS = 10_000_000 as MoneyCents;

/** Standardized IMMIFIN $500,000 Market-Value Reference Home in integer cents (Decision H1). */
export const REFERENCE_HOME_MARKET_VALUE_CENTS = 50_000_000 as MoneyCents;

export type StateLocalTaxFilingStatus = "single" | "marriedFilingJointly";
export type StateLocalTaxAudienceTier = "public" | "free" | "pro" | "power";

export type StateLocalTaxLocationInput = Readonly<{
  stateCode: StateOrDistrictCode;
  countyFips?: string | null;
  countyName?: string | null;
  zipCode?: string | null;
  placeKey?: string | null;
  placeName?: string | null;
}>;

export type StateLocalTaxRequestInput = Readonly<{
  taxYear: number;
  filingStatus: StateLocalTaxFilingStatus;
  location: StateLocalTaxLocationInput;
}>;

export type SaltDatasetVersionMeta = Readonly<{
  id: string;
  versionLabel: string;
  periodLabel: string;
  periodStartYear: number;
  periodEndYear: number;
  sourceSummary: string;
  canonicalSha256: string;
}>;

export type PropertyTaxHistoricalPoint = Readonly<{
  versionLabel: string;
  periodLabel: string;
  acsStartYear: number;
  acsEndYear: number;
  effectiveRatePpm: number | null;
  estimatedAnnualTaxCents: MoneyCents | null;
  availability: "VERIFIED" | "UNAVAILABLE";
}>;

export type PropertyTaxCountyReference = Readonly<{
  countyName: string | null;
  effectiveRatePpm: number | null;
  estimatedAnnualTaxCents: MoneyCents | null;
  estimatedMonthlyTaxCents: MoneyCents | null;
  availability: "VERIFIED" | "UNAVAILABLE";
  periodLabel: string | null;
}>;

export type PropertyTaxEvaluation = Readonly<{
  benchmarkMarketValueCents: MoneyCents;
  availability: "VERIFIED" | "UNAVAILABLE";
  effectiveRatePpm: number | null;
  estimatedAnnualTaxCents: MoneyCents | null;
  estimatedMonthlyTaxCents: MoneyCents | null;
  periodLabel: string | null;
  disclosure: string;
  unavailabilityReason: string | null;
  /** Geographic scope of the displayed property-tax benchmark (FIN-CALC-02-008). */
  scopeType?: "zcta" | "county" | null;
  scopeLabel?: string | null;
  /** True when Pro/Power user entered a ZIP whose ZCTA was unavailable/noisy and fell back to countywide average. */
  usedCountyFallback?: boolean;
  /** Countywide benchmark reference displayed alongside ZIP-area estimates for context. */
  countyBenchmarkReference?: PropertyTaxCountyReference | null;
  /** V1 deferred per Founder Decision H2 — always disclosed UNAVAILABLE. */
  detailedDistrictsAvailability: "UNAVAILABLE";
  exemptionsAvailability: "UNAVAILABLE";
  historicalTrend: readonly PropertyTaxHistoricalPoint[];
}>;

export type SalesTaxEvaluation = Readonly<{
  scopeType: "state" | "county" | "city" | "zip_summary" | null;
  stateRatePpm: number | null;
  localRateMinPpm: number | null;
  localRateMaxPpm: number | null;
  combinedRateMinPpm: number | null;
  combinedRateMaxPpm: number | null;
  isRange: boolean;
  jurisdictionCount: number;
  localAvailability: "VERIFIED" | "NOT_APPLICABLE" | "UNAVAILABLE";
  sourceCode: string | null;
  periodLabel: string | null;
  disclosure: string;
}>;

export type LocalIncomeTaxEvaluation = Readonly<{
  availability: "VERIFIED" | "NOT_APPLICABLE" | "UNAVAILABLE";
  taxModel: string | null;
  ratePpm: number | null;
  estimatedAnnualTaxCents: MoneyCents | null;
  jurisdictionName: string | null;
  periodLabel: string | null;
  sourceReference: string | null;
  disclosure: string;
}>;

export type StateLocalTaxResult = Readonly<{
  engineVersion: typeof STATE_LOCAL_TAX_ENGINE_VERSION;
  taxYear: number;
  filingStatus: StateLocalTaxFilingStatus;
  tier: StateLocalTaxAudienceTier;
  assumptionsDisclosure: string;
  location: Readonly<{
    stateCode: StateOrDistrictCode;
    countyFips: string | null;
    countyName: string | null;
    zipCode: string | null;
    placeName: string | null;
  }>;
  incomeBenchmark: Readonly<{
    referenceIncomeCents: MoneyCents;
    federalIncomeTaxCents: MoneyCents;
    socialSecurityTaxCents: MoneyCents;
    medicareTaxCents: MoneyCents;
    additionalMedicareTaxCents: MoneyCents;
    stateIncomeTaxCents: MoneyCents | null;
    stateIncomeTaxAvailability: TaxDataAvailability;
    stateEmployeePayrollTaxCents: MoneyCents | null;
    stateEmployeePayrollAvailability: TaxDataAvailability;
    localIncomeTax: LocalIncomeTaxEvaluation;
    totalKnownIncomeAndPayrollTaxesCents: MoneyCents;
    estimatedAfterTaxReferenceIncomeCents: MoneyCents;
    /** Explicitly flags when state, payroll, or local income tax is UNAVAILABLE. */
    isIncompleteIncomeTotal: boolean;
  }>;
  salesTax: SalesTaxEvaluation;
  propertyTax: PropertyTaxEvaluation;
  coverage: Readonly<{
    isPartialEstimate: boolean;
    unavailableComponents: readonly string[];
    disclosures: readonly string[];
  }>;
  provenance: Readonly<{
    incomeRulesetVersion: string;
    incomeRulesetSha256: string;
    propertyTaxVersion: SaltDatasetVersionMeta | null;
    propertyTaxZctaVersion?: SaltDatasetVersionMeta | null;
    salesTaxVersion: SaltDatasetVersionMeta | null;
    localIncomeTaxVersion: SaltDatasetVersionMeta | null;
  }>;
}>;

export type StateLocalTaxComparisonDelta = Readonly<{
  federalIncomeTaxDeltaCents: number;
  payrollTaxDeltaCents: number;
  stateEmployeePayrollTaxDeltaCents: number | null;
  stateIncomeTaxDeltaCents: number | null;
  localIncomeTaxDeltaCents: number | null;
  totalKnownIncomeAndPayrollDeltaCents: number | null;
  afterTaxReferenceIncomeDeltaCents: number | null;
  propertyTaxAnnualDeltaCents: number | null;
  propertyTaxMonthlyDeltaCents: number | null;
  salesTaxStateRateDeltaPpm: number | null;
  salesTaxCombinedRateDeltaPpm: number | null;
}>;

export type StateLocalTaxComparisonResult = Readonly<{
  engineVersion: typeof STATE_LOCAL_TAX_ENGINE_VERSION;
  taxYear: number;
  filingStatus: StateLocalTaxFilingStatus;
  locationA: StateLocalTaxResult;
  locationB: StateLocalTaxResult;
  deltas: StateLocalTaxComparisonDelta;
  hasIncompleteTotals: boolean;
}>;
