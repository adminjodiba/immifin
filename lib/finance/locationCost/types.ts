import type { MoneyCents } from "@/lib/finance/calculationFoundation";

export const HOUSING_MODES = [
  "renting",
  "owning_with_mortgage",
  "owning_without_mortgage",
] as const;

export type HousingMode = (typeof HOUSING_MODES)[number];

export const EXPENSE_INPUT_MODES = ["ESTIMATED", "ACTUAL", "NOT_APPLICABLE"] as const;
export type ExpenseInputMode = (typeof EXPENSE_INPUT_MODES)[number];

export type LocationCostAvailability =
  | "VERIFIED"
  | "NOT_APPLICABLE"
  | "INCLUDED_IN_RENT"
  | "INCLUDED_IN_PITI"
  | "UNAVAILABLE";

export type GeoResolutionScope =
  | "ZIP_AREA"
  | "COUNTY"
  | "METRO_AREA"
  | "STATE_NONMETRO"
  | "STATE"
  | "STATE_FALLBACK"
  | "USER_ACTUAL"
  | "NONE";

export type ExpenseCategoryOverride = {
  readonly mode: ExpenseInputMode;
  readonly actualMonthlyCents?: MoneyCents | null;
};

export type HousingConfigurationInput = {
  readonly mode: HousingMode;
  /** Renting: optional ACTUAL monthly rent; when omitted in ESTIMATED mode uses HUD FMR/SAFMR. */
  readonly rentMode?: ExpenseInputMode;
  readonly actualMonthlyRentCents?: MoneyCents | null;
  readonly utilitiesIncludedInRent?: boolean;
  /** Owning: monthly mortgage payment (owning_with_mortgage only). */
  readonly monthlyMortgagePaymentCents?: MoneyCents | null;
  /** When true, mortgage payment already includes property tax & homeowners insurance (PITI). */
  readonly mortgageIncludesEscrowPiti?: boolean;
  /** Owning: estimated or actual home market value (required for ACS property tax & 0.35%/1.0% assumptions). */
  readonly homeValueCents?: MoneyCents | null;
  /** Optional overrides for insurance, HOA, maintenance, property tax. */
  readonly insuranceOverride?: ExpenseCategoryOverride;
  readonly hoaOverride?: ExpenseCategoryOverride;
  readonly maintenanceOverride?: ExpenseCategoryOverride;
  readonly propertyTaxOverride?: ExpenseCategoryOverride;
};

export type LocationExpenseOverrides = {
  readonly utilities?: ExpenseCategoryOverride;
  readonly food?: ExpenseCategoryOverride;
  readonly transportation?: ExpenseCategoryOverride;
  readonly childcare?: ExpenseCategoryOverride;
  readonly healthcare?: ExpenseCategoryOverride;
  readonly other?: ExpenseCategoryOverride;
};

export type LocationCostInput = {
  readonly stateCode: string;
  readonly countyFips?: string | null;
  readonly zipCode?: string | null;
  readonly adults: number;
  readonly children: number;
  /** Paid childcare must be explicitly opted in; never silently assumed. */
  readonly paidChildcareApplicable: boolean;
  readonly housing: HousingConfigurationInput;
  readonly expenseOverrides?: LocationExpenseOverrides;
};

export type ResolvedRppRecord = {
  readonly datasetVersionId: string;
  readonly versionLabel: string;
  readonly vintageYear: number;
  readonly geoScope: "METRO_AREA" | "STATE_NONMETRO" | "STATE";
  readonly geoName: string;
  readonly allItemsBps: number;
  readonly goodsBps: number;
  readonly rentsBps: number;
  readonly utilitiesBps: number;
  readonly otherServicesBps: number;
};

export type ResolvedHudFmrRecord = {
  readonly datasetVersionId: string;
  readonly versionLabel: string;
  readonly vintageYear: number;
  readonly geoScope: "ZIP_AREA" | "COUNTY" | "STATE";
  readonly br0Cents: MoneyCents;
  readonly br1Cents: MoneyCents;
  readonly br2Cents: MoneyCents;
  readonly br3Cents: MoneyCents;
  readonly br4Cents: MoneyCents;
};

export type ResolvedBlsCeRecord = {
  readonly datasetVersionId: string;
  readonly versionLabel: string;
  readonly vintageYear: number;
  readonly householdSize: 1 | 2 | 3 | 4 | 5;
  readonly foodHomeAnnualCents: MoneyCents;
  readonly foodAwayAnnualCents: MoneyCents;
  readonly transportationAnnualCents: MoneyCents;
  readonly utilitiesAnnualCents: MoneyCents;
  readonly healthcareAnnualCents: MoneyCents;
  readonly otherNonTaxAnnualCents: MoneyCents;
};

export type ResolvedChildcareRecord = {
  readonly datasetVersionId: string;
  readonly versionLabel: string;
  readonly vintageYear: number;
  readonly geoScope: "COUNTY" | "STATE_FALLBACK" | "NONE";
  readonly availability: "VERIFIED" | "UNAVAILABLE";
  readonly preschoolMonthlyCents: MoneyCents | null;
  readonly unavailabilityReason: string | null;
};

export type ResolvedPropertyTaxRateRecord = {
  readonly datasetVersionId: string | null;
  readonly versionLabel: string | null;
  readonly geoScope: "ZIP_AREA" | "COUNTY" | "NONE";
  readonly effectiveRatePpm: number | null;
  readonly availability: "VERIFIED" | "UNAVAILABLE";
};

export type ResolvedLocationCostData = {
  readonly rpp: ResolvedRppRecord | null;
  readonly hudFmr: ResolvedHudFmrRecord | null;
  readonly blsCe: ResolvedBlsCeRecord | null;
  readonly childcare: ResolvedChildcareRecord | null;
  readonly propertyTax: ResolvedPropertyTaxRateRecord | null;
};

export type LocationCostLineItem = {
  readonly key:
    | "shelter"
    | "mortgagePi"
    | "propertyTax"
    | "insurance"
    | "hoa"
    | "maintenance"
    | "utilities"
    | "food"
    | "transportation"
    | "childcare"
    | "healthcare"
    | "other";
  readonly label: string;
  readonly mode: ExpenseInputMode;
  readonly availability: LocationCostAvailability;
  readonly geoScope: GeoResolutionScope;
  readonly monthlyCents: MoneyCents | null;
  readonly annualCents: MoneyCents | null;
  readonly sourceLabel: string;
  readonly disclosure: string | null;
};

export type LocationCostResult = {
  readonly housingMode: HousingMode;
  readonly bedroomCount: 0 | 1 | 2 | 3 | 4;
  readonly rppAllItemsBps: number | null;
  readonly rppGeoScope: GeoResolutionScope;
  readonly items: Readonly<{
    shelter: LocationCostLineItem;
    mortgagePi: LocationCostLineItem;
    propertyTax: LocationCostLineItem;
    insurance: LocationCostLineItem;
    hoa: LocationCostLineItem;
    maintenance: LocationCostLineItem;
    utilities: LocationCostLineItem;
    food: LocationCostLineItem;
    transportation: LocationCostLineItem;
    childcare: LocationCostLineItem;
    healthcare: LocationCostLineItem;
    other: LocationCostLineItem;
  }>;
  readonly totalMonthlyHousingCents: MoneyCents | null;
  readonly totalAnnualHousingCents: MoneyCents | null;
  readonly totalMonthlyLivingCents: MoneyCents | null;
  readonly totalAnnualLivingCents: MoneyCents | null;
  readonly totalMonthlyExpensesCents: MoneyCents | null;
  readonly totalAnnualExpensesCents: MoneyCents | null;
  readonly knownMonthlyExpensesCents: MoneyCents;
  readonly knownAnnualExpensesCents: MoneyCents;
  readonly isPartialEstimate: boolean;
  readonly unavailableCategories: readonly string[];
  readonly disclosures: readonly string[];
  readonly datasetVersionIds: Readonly<{
    beaRpp: string | null;
    hudFmr: string | null;
    blsCe: string | null;
    dolNdcp: string | null;
    propertyTax: string | null;
  }>;
};
