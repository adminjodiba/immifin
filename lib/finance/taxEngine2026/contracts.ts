import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { FilingStatus } from "@/lib/finance/takeHomePay/types";

export const TAX_ENGINE_2026_YEAR = 2026 as const;
export type TaxEngine2026Year = typeof TAX_ENGINE_2026_YEAR;

export const US_STATE_AND_DC_CODES = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
] as const;

export type StateOrDistrictCode = (typeof US_STATE_AND_DC_CODES)[number];
export type TaxEngineFilingStatus = FilingStatus;
export type TaxDataAvailability = "VERIFIED" | "PREVIOUSLY_VERIFIED" | "NOT_APPLICABLE" | "UNAVAILABLE";
export type CalculationScope = "household" | "perEarner";

/** Explicit authorization required before prior verification can support a 2026 estimate. */
export type PreviouslyVerifiedEvidenceRetentionPolicy = Readonly<{
  policyId: string;
  documentReference: string;
  authorizedTaxYear: TaxEngine2026Year;
  authorizesUse: boolean;
}>;

/** Evidence supplied with a calculated component; absence is never inferred as approval. */
export type TaxComponentCoverageEvidence = Readonly<{
  ruleAppliesToTaxYear: boolean;
  requiredFactsAvailable: boolean;
  previouslyVerifiedRetentionPolicy: PreviouslyVerifiedEvidenceRetentionPolicy | null;
}>;

export type OfficialTaxSourceProvenance = Readonly<{
  authority: string;
  title: string;
  citation: string;
  url: string | null;
  publishedDate: string | null;
  accessedDate: string | null;
  version: string;
}>;

export type TaxEngineRulesetMetadata = Readonly<{
  id: string;
  version: string;
  taxYear: TaxEngine2026Year;
  effectiveStart: string;
  effectiveEnd: string;
  sources: readonly OfficialTaxSourceProvenance[];
}>;

export type GeographicInputs = Readonly<{
  residenceStateCode: StateOrDistrictCode;
  workStateCode?: StateOrDistrictCode;
  zipCode?: string;
  city?: string;
  county?: string;
  schoolDistrict?: string;
}>;

export type StateSpecificFactValue = string | number | boolean | MoneyCents;
export type StateSpecificFacts = Readonly<Record<string, StateSpecificFactValue>>;

/** Employment classification is explicit: omission is intentionally treated as unknown, never private-sector. */
export type W2EmploymentClassification = "PRIVATE_SECTOR_W2" | "FEDERAL_GOVERNMENT_W2" | "STATE_OR_LOCAL_GOVERNMENT_W2" | "OTHER_OR_UNKNOWN";
export type EmploymentApplicabilityFacts = Readonly<{
  employerFacts?: StateSpecificFacts;
  planFacts?: StateSpecificFacts;
}>;
export type W2EmploymentApplicabilityInput = Readonly<{
  classification: W2EmploymentClassification;
  facts?: EmploymentApplicabilityFacts;
}>;

/** Separate from evidence coverage: explains whether a component can apply to this employee scenario. */
export type TaxComponentApplicabilityStatus = "LEGALLY_NOT_APPLICABLE" | "APPLICABLE_CALCULABLE" | "APPLICABLE_MISSING_REQUIRED_INPUTS" | "APPLICABILITY_UNRESOLVED" | "OUTSIDE_SUPPORTED_SCOPE";
export type TaxComponentApplicability = Readonly<{
  status: TaxComponentApplicabilityStatus;
  employmentClassification: W2EmploymentClassification;
  reason: string | null;
}>;

export type EmploymentApplicabilityRequiredFact = Readonly<{
  key: string;
  scope: "employer" | "plan";
  description: string;
}>;

/**
 * A synthetic or future jurisdiction policy. It never changes evidence coverage;
 * it only evaluates whether a component belongs to the selected employment scenario.
 */
export type TaxEmploymentApplicabilityPolicy = Readonly<{
  supportedEmploymentClassifications: readonly W2EmploymentClassification[];
  legallyNotApplicableEmploymentClassifications: readonly W2EmploymentClassification[];
  requiredFactsByEmploymentClassification?: Readonly<Partial<Record<W2EmploymentClassification, readonly EmploymentApplicabilityRequiredFact[]>>>;
  outOfScopeReason: string;
  unresolvedUnknownEmploymentReason: string;
}>;

export type SupportedTaxAdjustment = Readonly<{
  id: string;
  amountCents: MoneyCents;
}>;

export type SupportedTaxCredit = Readonly<{
  id: string;
  amountCents: MoneyCents;
}>;

export type TaxEngineW2Earner = Readonly<{
  id: string;
  annualW2WagesCents: MoneyCents;
  workStateCode?: StateOrDistrictCode;
  stateSpecificFacts?: StateSpecificFacts;
  employment?: W2EmploymentApplicabilityInput;
}>;

/** Inputs are intentionally limited to supported, explicitly declared facts. */
export type TaxEngine2026Input = Readonly<{
  taxYear: TaxEngine2026Year;
  filingStatus: TaxEngineFilingStatus;
  earners: readonly TaxEngineW2Earner[];
  geography: GeographicInputs;
  /** Optional canonical federal result supplied by an upstream federal calculation. */
  federalIncome?: Readonly<{
    adjustedGrossIncomeCents: MoneyCents;
    taxableIncomeCents: MoneyCents;
  }>;
  householdStateSpecificFacts?: StateSpecificFacts;
  deductions?: readonly SupportedTaxAdjustment[];
  exemptions?: readonly SupportedTaxAdjustment[];
  credits?: readonly SupportedTaxCredit[];
}>;

export type RequiredFactScope = "household" | "earner" | "geography";
export type RequiredFact = Readonly<{
  key: string;
  scope: RequiredFactScope;
  description: string;
}>;

export type TaxRateBracket = Readonly<{
  upToCents: MoneyCents | null;
  rateBasisPoints: number;
  /** Fixed tax already due at this bracket's lower threshold; needed for published annual schedules such as Ohio 2026. */
  baseTaxCents?: MoneyCents;
}>;

export type StateTaxAdjustmentRule = Readonly<{
  id: string;
  kind: "deduction" | "exemption";
  requiredFactKeys: readonly string[];
  source: OfficialTaxSourceProvenance;
}>;

export type StateTaxCreditRule = Readonly<{
  id: string;
  requiredFactKeys: readonly string[];
  source: OfficialTaxSourceProvenance;
}>;

type StateIncomeTaxRuleBase = Readonly<{
  stateCode: StateOrDistrictCode;
  calculationScope: CalculationScope;
  requiredFacts: readonly RequiredFact[];
  adjustments: readonly StateTaxAdjustmentRule[];
  credits: readonly StateTaxCreditRule[];
  source: OfficialTaxSourceProvenance;
  /** When supplied, annual state taxable/base income must be explicitly provided; W-2 wages are never silently substituted. */
  taxableIncomeFactKey?: string;
  /** Optional explicit household fact gate for definitions that support only named residency scenarios. */
  supportedHouseholdFact?: Readonly<{ key: string; values: readonly string[] }>;
}>;

export type NoStateWageIncomeTaxRule = StateIncomeTaxRuleBase & Readonly<{
  model: "none";
  availability: "VERIFIED" | "PREVIOUSLY_VERIFIED" | "NOT_APPLICABLE";
}>;

export type FlatStateWageIncomeTaxRule = StateIncomeTaxRuleBase & Readonly<{
  model: "flat";
  availability: "VERIFIED" | "PREVIOUSLY_VERIFIED";
  rateBasisPoints: number;
}>;

export type ProgressiveStateWageIncomeTaxRule = StateIncomeTaxRuleBase & Readonly<{
  model: "progressive";
  availability: "VERIFIED" | "PREVIOUSLY_VERIFIED";
  bracketsByStatus: Partial<Record<TaxEngineFilingStatus, readonly TaxRateBracket[]>>;
}>;

export type RequiresAdditionalInputsStateWageIncomeTaxRule = StateIncomeTaxRuleBase & Readonly<{
  model: "requiresAdditionalInputs";
  availability: "UNAVAILABLE";
  unavailableReason: string;
}>;

export type UnavailableStateWageIncomeTaxRule = StateIncomeTaxRuleBase & Readonly<{
  model: "unavailable";
  availability: "UNAVAILABLE";
  unavailableReason: string;
}>;

export type StateWageIncomeTaxRule =
  | NoStateWageIncomeTaxRule
  | FlatStateWageIncomeTaxRule
  | ProgressiveStateWageIncomeTaxRule
  | RequiresAdditionalInputsStateWageIncomeTaxRule
  | UnavailableStateWageIncomeTaxRule;

export type EmployeeStatePayrollTaxRule = Readonly<{
  id: string;
  stateCode: StateOrDistrictCode;
  /** Employee-paid must be explicit; employer-paid taxes are never deducted here. */
  employeePaid: boolean;
  calculationScope: CalculationScope;
  availability: TaxDataAvailability;
  rateBasisPoints: number | null;
  wageBaseCents: MoneyCents | null;
  requiredFacts: readonly RequiredFact[];
  unavailableReason: string | null;
  source: OfficialTaxSourceProvenance;
}>;

export type LocalJurisdictionType = "city" | "county" | "schoolDistrict" | "other";
export type LocalJurisdictionResolutionStatus = "RESOLVED" | "AMBIGUOUS" | "INSUFFICIENT_GEOGRAPHY" | "UNAVAILABLE";

export type LocalTaxJurisdiction = Readonly<{
  id: string;
  type: LocalJurisdictionType;
  stateCode: StateOrDistrictCode;
  displayName: string;
  source: OfficialTaxSourceProvenance;
}>;

export type LocalTaxCoverage = Readonly<{
  availability: TaxDataAvailability;
  resolutionStatus: LocalJurisdictionResolutionStatus;
  jurisdiction: LocalTaxJurisdiction | null;
  unavailableReason: string | null;
  source: OfficialTaxSourceProvenance | null;
}>;

export type NationwideTaxEngine2026Ruleset = TaxEngineRulesetMetadata & Readonly<{
  stateWageIncomeTaxRules: readonly StateWageIncomeTaxRule[];
  employeeStatePayrollTaxRules: readonly EmployeeStatePayrollTaxRule[];
  localTaxCoverageByState: Readonly<Partial<Record<StateOrDistrictCode, LocalTaxCoverage>>>;
}>;

export type TaxComponentId = "federalIncomeTax" | "socialSecurity" | "medicare" | "additionalMedicare" | "stateIncomeTax" | "stateEmployeePayrollTax" | "localIncomeTax" | "localEmployeePayrollTax";

export type TaxComponentResult = Readonly<{
  id: TaxComponentId;
  availability: TaxDataAvailability;
  annualCents: MoneyCents | null;
  requiredForCompleteTotals: boolean;
  missingReason: string | null;
  source: OfficialTaxSourceProvenance | null;
  coverageEvidence: TaxComponentCoverageEvidence | null;
  applicability?: TaxComponentApplicability;
}>;