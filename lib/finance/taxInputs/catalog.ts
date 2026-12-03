import type { SubscriptionTier } from "@/lib/subscription/tiers";
import type {
  StateSpecificInputDisplayGroup,
  StateSpecificInputKey,
  StateSpecificInputScope,
  StateSpecificInputValueType,
} from "./types";

export type StateSpecificInputCatalogEntry = Readonly<{
  key: StateSpecificInputKey;
  scope: StateSpecificInputScope;
  valueType: StateSpecificInputValueType;
  displayGroup: StateSpecificInputDisplayGroup;
  /** Minimum subscription tier required to collect this input in Calculator #1 without altering tier entitlements. */
  requiredEntitlement: SubscriptionTier;
  reconfirmOnTaxYearChangeDefault: boolean;
  label: string;
  shortLabel: string;
  helpText: string;
  placeholder: string;
  triStateOptions?: Readonly<{
    unknownLabel: string;
    yesLabel: string;
    noLabel: string;
  }>;
}>;

/**
 * Centralized presentation & canonical-shape catalog keyed by canonical
 * `StateSpecificInputKey`. Deliberately contains ZERO tax rates, exemptions,
 * brackets, or annual monetary parameters.
 */
export const STATE_SPECIFIC_INPUT_CATALOG: Readonly<
  Record<StateSpecificInputKey, StateSpecificInputCatalogEntry>
> = {
  dependentUnderSixCount: {
    key: "dependentUnderSixCount",
    scope: "household",
    valueType: "nonNegativeInteger",
    displayGroup: "inlineHouseholdDependents",
    requiredEntitlement: "pro",
    reconfirmOnTaxYearChangeDefault: true,
    label: "Qualifying dependents under age 6",
    shortLabel: "Dependents under age 6",
    helpText:
      "Enter how many of your qualifying dependents are under age 6 at the end of the tax year. Enter 0 if none; leave blank if unknown.",
    placeholder: "Enter count (0 if none)",
  },
  firstTimeAdditionalDependentChildCount: {
    key: "firstTimeAdditionalDependentChildCount",
    scope: "household",
    valueType: "nonNegativeInteger",
    displayGroup: "inlineHouseholdDependents",
    requiredEntitlement: "pro",
    reconfirmOnTaxYearChangeDefault: true,
    label: "Qualifying children claimed for the first time this tax year",
    shortLabel: "First-time claimed children",
    helpText:
      "Enter how many of your qualifying dependent children are being claimed as a dependent for the first time in this tax year. Enter 0 if none.",
    placeholder: "Enter count (0 if none)",
  },
  taxpayerCanBeClaimedAsDependent: {
    key: "taxpayerCanBeClaimedAsDependent",
    scope: "household",
    valueType: "boolean",
    displayGroup: "advancedTaxDetails",
    requiredEntitlement: "pro",
    reconfirmOnTaxYearChangeDefault: true,
    label: "Can you be claimed as a dependent on someone else's tax return?",
    shortLabel: "Claimed as dependent by another taxpayer",
    helpText:
      "Several states adjust standard deductions or personal exemptions if another taxpayer can claim you as a dependent for the tax year.",
    placeholder: "Select status",
    triStateOptions: {
      unknownLabel: "Unknown — do not assume",
      noLabel: "No — cannot be claimed as a dependent",
      yesLabel: "Yes — can be claimed as a dependent",
    },
  },
  paW2Box16CompensationCents: {
    key: "paW2Box16CompensationCents",
    scope: "earner",
    valueType: "moneyCents",
    displayGroup: "advancedTaxDetails",
    requiredEntitlement: "pro",
    reconfirmOnTaxYearChangeDefault: true,
    label: "Pennsylvania W-2 Box 16 state wages (optional override)",
    shortLabel: "PA W-2 Box 16 wages",
    helpText:
      "Optional override when actual Pennsylvania W-2 Box 16 state wages differ from gross W-2 wages. Cannot be combined with a separate PA pre-tax health deduction for the same earner.",
    placeholder: "Optional — leave blank to use W-2 wages",
  },
  paSupportedPreTaxHealthDeductionsCents: {
    key: "paSupportedPreTaxHealthDeductionsCents",
    scope: "earner",
    valueType: "moneyCents",
    displayGroup: "advancedTaxDetails",
    requiredEntitlement: "pro",
    reconfirmOnTaxYearChangeDefault: true,
    label: "Pennsylvania supported pre-tax health & benefit deductions (optional)",
    shortLabel: "PA pre-tax health deductions",
    helpText:
      "Optional annual pre-tax health or cafeteria-plan deductions excluded from Pennsylvania taxable compensation. Cannot be combined with a W-2 Box 16 override for the same earner.",
    placeholder: "Optional — leave blank if none or unknown",
  },
} as const;

export function getStateSpecificInputCatalogEntry(
  key: StateSpecificInputKey,
): StateSpecificInputCatalogEntry {
  return STATE_SPECIFIC_INPUT_CATALOG[key];
}
