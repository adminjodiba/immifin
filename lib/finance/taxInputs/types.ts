import type { FilingStatus } from "@/lib/finance/takeHomePay/types";

export const HOUSEHOLD_STATE_SPECIFIC_INPUT_KEYS = [
  "dependentUnderSixCount",
  "firstTimeAdditionalDependentChildCount",
  "taxpayerCanBeClaimedAsDependent",
] as const;

export const EARNER_STATE_SPECIFIC_INPUT_KEYS = [
  "paW2Box16CompensationCents",
  "paSupportedPreTaxHealthDeductionsCents",
] as const;

export const STATE_SPECIFIC_INPUT_KEYS = [
  ...HOUSEHOLD_STATE_SPECIFIC_INPUT_KEYS,
  ...EARNER_STATE_SPECIFIC_INPUT_KEYS,
] as const;

export type HouseholdStateSpecificInputKey =
  (typeof HOUSEHOLD_STATE_SPECIFIC_INPUT_KEYS)[number];
export type EarnerStateSpecificInputKey =
  (typeof EARNER_STATE_SPECIFIC_INPUT_KEYS)[number];
export type StateSpecificInputKey = (typeof STATE_SPECIFIC_INPUT_KEYS)[number];

export const STATE_SPECIFIC_INPUT_SCOPES = ["household", "earner"] as const;
export type StateSpecificInputScope = (typeof STATE_SPECIFIC_INPUT_SCOPES)[number];

export const STATE_SPECIFIC_INPUT_VALUE_TYPES = [
  "nonNegativeInteger",
  "moneyCents",
  "boolean",
] as const;
export type StateSpecificInputValueType =
  (typeof STATE_SPECIFIC_INPUT_VALUE_TYPES)[number];

export const STATE_SPECIFIC_INPUT_REQUIREMENT_MODES = [
  "REQUIRED_FOR_CALCULATION",
  "OPTIONAL_OVERRIDE",
] as const;
export type StateSpecificInputRequirementMode =
  (typeof STATE_SPECIFIC_INPUT_REQUIREMENT_MODES)[number];

/** Product Option 1 placement groups: high-signal dependent counts inline, broader flags/overrides in Advanced Tax Details. */
export const STATE_SPECIFIC_INPUT_DISPLAY_GROUPS = [
  "inlineHouseholdDependents",
  "advancedTaxDetails",
] as const;
export type StateSpecificInputDisplayGroup =
  (typeof STATE_SPECIFIC_INPUT_DISPLAY_GROUPS)[number];

export const STATE_SPECIFIC_INPUT_MAX_BOUND_REFS = [
  "qualifyingDependentCount",
  "qualifyingChildCount",
  "earnerW2WagesCents",
] as const;
export type StateSpecificInputMaxBoundRef =
  (typeof STATE_SPECIFIC_INPUT_MAX_BOUND_REFS)[number];

export type StateSpecificInputCondition =
  | { readonly kind: "always" }
  | { readonly kind: "whenDependentsPositive" }
  | { readonly kind: "whenQualifyingChildrenPositive" }
  | {
      readonly kind: "whenFilingStatusIn";
      readonly statuses: readonly FilingStatus[];
    };

/**
 * Serializable, year-agnostic declaration attached to an
 * `AnnualStateIncomeTaxParameterPacket`. Contains zero tax rates or dollar
 * amounts; annual parameters remain strictly in `stateSpecificParameters`.
 */
export type StateSpecificInputDeclaration = Readonly<{
  key: StateSpecificInputKey;
  scope: StateSpecificInputScope;
  valueType: StateSpecificInputValueType;
  requiredWhen: StateSpecificInputCondition;
  requirementMode: StateSpecificInputRequirementMode;
  maxBoundRef?: StateSpecificInputMaxBoundRef;
  mutuallyExclusiveWith?: readonly StateSpecificInputKey[];
  /** When true, switching tax years invalidates prior-year answers until explicitly reconfirmed. */
  reconfirmOnTaxYearChange: boolean;
}>;

export type StateSpecificInputPrimitiveValue = number | boolean;

/**
 * Explicit presence map: an omitted key (`undefined`) represents missing/unknown
 * information and must NEVER be silently converted to `0` or `false`.
 */
export type HouseholdStateSpecificInputValues = Readonly<
  Partial<Record<HouseholdStateSpecificInputKey, StateSpecificInputPrimitiveValue>>
>;

export type EarnerStateSpecificInputValues = Readonly<
  Partial<Record<EarnerStateSpecificInputKey, StateSpecificInputPrimitiveValue>>
>;

export type StateSpecificInputBundle = Readonly<{
  household?: HouseholdStateSpecificInputValues;
  earners?: readonly EarnerStateSpecificInputValues[];
  /** Tax year for which time-sensitive facts in this bundle were explicitly confirmed. */
  confirmedForTaxYear?: number;
}>;
