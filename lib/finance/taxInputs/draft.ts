import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { ResolvedStateSpecificInputField } from "./resolveApplicableInputs";
import type {
  EarnerStateSpecificInputKey,
  EarnerStateSpecificInputValues,
  HouseholdStateSpecificInputKey,
  HouseholdStateSpecificInputValues,
  StateSpecificInputBundle,
  StateSpecificInputKey,
} from "./types";
import {
  parseExplicitNonNegativeIntegerInput,
  parseExplicitNonNegativeMoneyCentsInput,
  parseExplicitTriStateBooleanInput,
  type TriStateBooleanInput,
} from "./validation";

export type StateSpecificInputDraft = Readonly<{
  household: Readonly<Partial<Record<HouseholdStateSpecificInputKey, string>>>;
  earners: readonly Readonly<Partial<Record<EarnerStateSpecificInputKey, string>>>[];
}>;

export const EMPTY_STATE_SPECIFIC_INPUT_DRAFT: StateSpecificInputDraft = {
  household: {},
  earners: [],
};

function centsToEditableDollars(cents: number): string {
  const dollars = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, "0");
  return `${dollars}.${fraction}`;
}

export function stateSpecificInputFieldErrorKey(
  key: StateSpecificInputKey,
  earnerIndex?: number,
): string {
  return earnerIndex === undefined ? key : `${key}:earner-${earnerIndex}`;
}

/**
 * Converts a persisted/canonical `StateSpecificInputBundle` back into UI draft
 * strings without collapsing `undefined` to `"0"` or `"NO"`.
 */
export function stateSpecificInputBundleToDraft(
  bundle?: StateSpecificInputBundle,
): StateSpecificInputDraft {
  if (!bundle) return EMPTY_STATE_SPECIFIC_INPUT_DRAFT;

  const household: Partial<Record<HouseholdStateSpecificInputKey, string>> = {};
  if (bundle.household) {
    if (typeof bundle.household.dependentUnderSixCount === "number") {
      household.dependentUnderSixCount = String(bundle.household.dependentUnderSixCount);
    }
    if (typeof bundle.household.firstTimeAdditionalDependentChildCount === "number") {
      household.firstTimeAdditionalDependentChildCount = String(
        bundle.household.firstTimeAdditionalDependentChildCount,
      );
    }
    if (typeof bundle.household.taxpayerCanBeClaimedAsDependent === "boolean") {
      household.taxpayerCanBeClaimedAsDependent = bundle.household.taxpayerCanBeClaimedAsDependent
        ? "YES"
        : "NO";
    }
  }

  const earners: Array<Partial<Record<EarnerStateSpecificInputKey, string>>> = (
    bundle.earners ?? []
  ).map((earner) => {
    const mapped: Partial<Record<EarnerStateSpecificInputKey, string>> = {};
    if (typeof earner?.paW2Box16CompensationCents === "number") {
      mapped.paW2Box16CompensationCents = centsToEditableDollars(
        earner.paW2Box16CompensationCents,
      );
    }
    if (typeof earner?.paSupportedPreTaxHealthDeductionsCents === "number") {
      mapped.paSupportedPreTaxHealthDeductionsCents = centsToEditableDollars(
        earner.paSupportedPreTaxHealthDeductionsCents,
      );
    }
    return mapped;
  });

  return { household, earners };
}

export function hasPopulatedStateSpecificDraft(draft: StateSpecificInputDraft): boolean {
  const householdEntered = Object.values(draft.household).some((raw) => {
    if (!raw) return false;
    const trimmed = raw.trim().toUpperCase();
    return trimmed !== "" && trimmed !== "UNKNOWN";
  });
  if (householdEntered) return true;
  return draft.earners.some((earner) =>
    Object.values(earner).some((raw) => Boolean(raw && raw.trim() !== "")),
  );
}

export type DraftToBundleContext = Readonly<{
  taxYear: number;
  qualifyingDependentCount?: number;
  qualifyingChildCount?: number;
  earnerWagesCents?: readonly MoneyCents[];
}>;

export type DraftToBundleResult =
  | Readonly<{
      ok: true;
      bundle: StateSpecificInputBundle | undefined;
      missingRequiredKeys: readonly StateSpecificInputKey[];
      hasMissingAdvancedRequired: boolean;
      errorsByFieldKey: Readonly<Record<string, string>>;
    }>
  | Readonly<{
      ok: false;
      bundle: undefined;
      missingRequiredKeys: readonly StateSpecificInputKey[];
      hasMissingAdvancedRequired: boolean;
      errorsByFieldKey: Readonly<Record<string, string>>;
      firstError: string;
    }>;

/**
 * Parses and validates raw UI `StateSpecificInputDraft` strings against the
 * active resolved fields. Preserves explicit blank/UNKNOWN (`undefined`) vs
 * explicit `"0"` / `"NO"` / `"YES"`, enforces bounds and per-earner mutual
 * exclusion, and reports whether Advanced Tax Details contains missing
 * required inputs (for automatic expansion).
 */
export function draftToStateSpecificInputBundle(
  draft: StateSpecificInputDraft,
  fields: readonly ResolvedStateSpecificInputField[],
  context: DraftToBundleContext,
): DraftToBundleResult {
  const householdOut: Partial<Record<HouseholdStateSpecificInputKey, number | boolean>> = {};
  const maxEarners = Math.max(
    1,
    context.earnerWagesCents?.length ?? 1,
    ...fields.map((f) => f.earnerSlotCount),
  );
  const earnersOut: Array<Partial<Record<EarnerStateSpecificInputKey, number | boolean>>> =
    Array.from({ length: maxEarners }, () => ({}));

  const errorsByFieldKey: Record<string, string> = {};
  const missingRequired = new Set<StateSpecificInputKey>();
  let hasMissingAdvancedRequired = false;

  for (const field of fields) {
    if (field.blockedByEntitlement) {
      if (field.requirementMode === "REQUIRED_FOR_CALCULATION") {
        missingRequired.add(field.key);
      }
      continue;
    }

    if (field.scope === "household") {
      const key = field.key as HouseholdStateSpecificInputKey;
      const raw = draft.household[key] ?? "";
      const errKey = stateSpecificInputFieldErrorKey(key);

      if (field.catalog.valueType === "boolean") {
        const parsed = parseExplicitTriStateBooleanInput(raw as TriStateBooleanInput);
        if (parsed.status === "invalid") {
          errorsByFieldKey[errKey] = parsed.error;
        } else if (parsed.status === "missing") {
          if (field.requirementMode === "REQUIRED_FOR_CALCULATION") {
            missingRequired.add(key);
            if (field.catalog.displayGroup === "advancedTaxDetails") {
              hasMissingAdvancedRequired = true;
            }
          }
        } else {
          householdOut[key] = parsed.value;
        }
      } else if (field.catalog.valueType === "nonNegativeInteger") {
        const parsed = parseExplicitNonNegativeIntegerInput(raw);
        if (parsed.status === "invalid") {
          errorsByFieldKey[errKey] = parsed.error;
        } else if (parsed.status === "missing") {
          if (field.requirementMode === "REQUIRED_FOR_CALCULATION") {
            missingRequired.add(key);
            if (field.catalog.displayGroup === "advancedTaxDetails") {
              hasMissingAdvancedRequired = true;
            }
          }
        } else {
          if (
            field.maxBoundRef === "qualifyingDependentCount" &&
            context.qualifyingDependentCount !== undefined &&
            parsed.value > context.qualifyingDependentCount
          ) {
            errorsByFieldKey[errKey] =
              `Cannot exceed total qualifying dependents (${context.qualifyingDependentCount}).`;
          } else if (
            field.maxBoundRef === "qualifyingChildCount" &&
            context.qualifyingChildCount !== undefined &&
            parsed.value > context.qualifyingChildCount
          ) {
            errorsByFieldKey[errKey] =
              `Cannot exceed qualifying children (${context.qualifyingChildCount}).`;
          } else {
            householdOut[key] = parsed.value;
          }
        }
      }
      continue;
    }

    // Per-earner fields
    for (let earnerIdx = 0; earnerIdx < field.earnerSlotCount; earnerIdx += 1) {
      const key = field.key as EarnerStateSpecificInputKey;
      const raw = draft.earners[earnerIdx]?.[key] ?? "";
      const errKey = stateSpecificInputFieldErrorKey(key, earnerIdx);

      const parsed = parseExplicitNonNegativeMoneyCentsInput(raw);
      if (parsed.status === "invalid") {
        errorsByFieldKey[errKey] = parsed.error;
      } else if (parsed.status === "missing") {
        if (field.requirementMode === "REQUIRED_FOR_CALCULATION") {
          missingRequired.add(key);
          if (field.catalog.displayGroup === "advancedTaxDetails") {
            hasMissingAdvancedRequired = true;
          }
        }
      } else {
        const earnerWage = context.earnerWagesCents?.[earnerIdx];
        if (
          field.maxBoundRef === "earnerW2WagesCents" &&
          earnerWage !== undefined &&
          parsed.value > earnerWage
        ) {
          errorsByFieldKey[errKey] =
            `Cannot exceed earner ${earnerIdx + 1} annual W-2 wages.`;
        } else {
          earnersOut[earnerIdx][key] = parsed.value;
        }
      }
    }
  }

  // Enforce symmetric mutual exclusion across parsed values per scope
  for (const field of fields) {
    if (field.blockedByEntitlement || field.mutuallyExclusiveWith.length === 0) continue;
    if (field.scope === "earner") {
      for (let earnerIdx = 0; earnerIdx < field.earnerSlotCount; earnerIdx += 1) {
        const key = field.key as EarnerStateSpecificInputKey;
        if (earnersOut[earnerIdx][key] === undefined) continue;
        for (const otherKey of field.mutuallyExclusiveWith) {
          if (earnersOut[earnerIdx][otherKey as EarnerStateSpecificInputKey] !== undefined) {
            const errKey = stateSpecificInputFieldErrorKey(key, earnerIdx);
            errorsByFieldKey[errKey] =
              "Enter either W-2 Box 16 wages OR pre-tax health deductions for the same earner, not both.";
          }
        }
      }
    }
  }

  const errorMessages = Object.values(errorsByFieldKey);
  if (errorMessages.length > 0) {
    return {
      ok: false,
      bundle: undefined,
      missingRequiredKeys: Array.from(missingRequired),
      hasMissingAdvancedRequired,
      errorsByFieldKey,
      firstError: errorMessages[0]!,
    };
  }

  const hasHousehold = Object.keys(householdOut).length > 0;
  const hasEarners = earnersOut.some((entry) => Object.keys(entry).length > 0);
  const trimmedEarners = hasEarners ? earnersOut.slice(0, maxEarners) : undefined;

  const bundle: StateSpecificInputBundle | undefined =
    hasHousehold || hasEarners
      ? {
          ...(hasHousehold
            ? { household: householdOut as HouseholdStateSpecificInputValues }
            : {}),
          ...(trimmedEarners
            ? { earners: trimmedEarners as readonly EarnerStateSpecificInputValues[] }
            : {}),
          confirmedForTaxYear: context.taxYear,
        }
      : undefined;

  return {
    ok: true,
    bundle,
    missingRequiredKeys: Array.from(missingRequired),
    hasMissingAdvancedRequired,
    errorsByFieldKey: {},
  };
}
