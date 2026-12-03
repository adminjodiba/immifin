import { dollarsToCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
import type { FilingStatus } from "@/lib/finance/takeHomePay/types";
import type { AnnualStateIncomeTaxParameterPacket } from "@/lib/finance/taxRules/types";
import type {
  EarnerStateSpecificInputKey,
  HouseholdStateSpecificInputKey,
  StateSpecificInputBundle,
  StateSpecificInputCondition,
  StateSpecificInputDeclaration,
  StateSpecificInputKey,
} from "./types";

export type ExplicitParsedInput<T> =
  | { readonly status: "missing" }
  | { readonly status: "value"; readonly value: T }
  | { readonly status: "invalid"; readonly error: string };

/**
 * Explicit non-negative whole-number parser.
 * Blank strings return `{ status: "missing" }` and are NEVER coerced to `0`.
 * `"0"` returns `{ status: "value", value: 0 }`.
 */
export function parseExplicitNonNegativeIntegerInput(
  raw: string,
): ExplicitParsedInput<number> {
  const trimmed = raw.trim();
  if (!trimmed) return { status: "missing" };
  if (!/^\d+$/.test(trimmed)) {
    return { status: "invalid", error: "Enter a non-negative whole number." };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return { status: "invalid", error: "Enter a valid non-negative whole number." };
  }
  return { status: "value", value: parsed };
}

/**
 * Explicit non-negative currency parser (cents).
 * Blank strings return `{ status: "missing" }` and are NEVER coerced to `0`.
 * `"0"` or `"0.00"` returns `{ status: "value", value: 0 }`.
 */
export function parseExplicitNonNegativeMoneyCentsInput(
  raw: string,
): ExplicitParsedInput<MoneyCents> {
  const normalized = raw.replace(/,/g, "").trim();
  if (!normalized) return { status: "missing" };
  const result = dollarsToCents(normalized);
  if (result.status !== "ok" || result.value < 0) {
    return {
      status: "invalid",
      error: "Enter a non-negative dollar amount with no more than two decimal places.",
    };
  }
  return { status: "value", value: result.value };
}

export type TriStateBooleanInput = "" | "UNKNOWN" | "YES" | "NO";

/**
 * Explicit tri-state boolean parser.
 * `""` and `"UNKNOWN"` return `{ status: "missing" }` and are NEVER coerced to `false`.
 */
export function parseExplicitTriStateBooleanInput(
  raw: TriStateBooleanInput | string,
): ExplicitParsedInput<boolean> {
  const normalized = raw.trim().toUpperCase();
  if (!normalized || normalized === "UNKNOWN") return { status: "missing" };
  if (normalized === "YES" || normalized === "TRUE") {
    return { status: "value", value: true };
  }
  if (normalized === "NO" || normalized === "FALSE") {
    return { status: "value", value: false };
  }
  return { status: "invalid", error: "Select Yes, No, or Unknown." };
}

export type StateSpecificInputEvaluationContext = Readonly<{
  filingStatus?: FilingStatus;
  qualifyingDependentCount?: number;
  qualifyingChildCount?: number;
  earnerWagesCents?: readonly MoneyCents[];
}>;

export function isStateSpecificInputConditionMet(
  condition: StateSpecificInputCondition,
  context: StateSpecificInputEvaluationContext,
): boolean {
  switch (condition.kind) {
    case "always":
      return true;
    case "whenDependentsPositive":
      return (context.qualifyingDependentCount ?? 0) > 0;
    case "whenQualifyingChildrenPositive":
      return (context.qualifyingChildCount ?? 0) > 0;
    case "whenFilingStatusIn":
      return context.filingStatus !== undefined && condition.statuses.includes(context.filingStatus);
  }
}

export type StateSpecificInputValidationIssue = Readonly<{
  key: StateSpecificInputKey;
  scope: "household" | "earner";
  earnerIndex?: number;
  missingFactKey: string;
  code:
    | "MISSING_REQUIRED_INPUT"
    | "RECONFIRMATION_REQUIRED_FOR_TAX_YEAR"
    | "INVALID_VALUE_TYPE"
    | "EXCEEDS_MAX_BOUND"
    | "MUTUALLY_EXCLUSIVE_INPUTS";
  message: string;
}>;

export type StateSpecificInputBundleValidationResult = Readonly<{
  ok: boolean;
  issues: readonly StateSpecificInputValidationIssue[];
  missingFactKeys: readonly string[];
  reconfirmationRequiredKeys: readonly StateSpecificInputKey[];
}>;

function yearScopedFactKey(
  stateCode: string,
  taxYear: number,
  key: StateSpecificInputKey,
  earnerIndex?: number,
): string {
  return earnerIndex === undefined
    ? `${stateCode}-${taxYear}-${key}`
    : `${stateCode}-${taxYear}-${key}:earner-${earnerIndex + 1}`;
}

function validatePrimitiveType(
  value: unknown,
  valueType: StateSpecificInputDeclaration["valueType"],
): boolean {
  if (valueType === "boolean") return typeof value === "boolean";
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function resolveMaxBound(
  ref: NonNullable<StateSpecificInputDeclaration["maxBoundRef"]>,
  context: StateSpecificInputEvaluationContext,
  earnerIndex?: number,
): number | null {
  if (ref === "qualifyingDependentCount") {
    return typeof context.qualifyingDependentCount === "number"
      ? context.qualifyingDependentCount
      : null;
  }
  if (ref === "qualifyingChildCount") {
    return typeof context.qualifyingChildCount === "number"
      ? context.qualifyingChildCount
      : null;
  }
  if (ref === "earnerW2WagesCents") {
    if (earnerIndex === undefined || !context.earnerWagesCents) return null;
    const wage = context.earnerWagesCents[earnerIndex];
    return typeof wage === "number" ? wage : null;
  }
  return null;
}

/**
 * Validates a `StateSpecificInputBundle` against an annual state parameter
 * packet's declared `requiredInputs`. Enforces missing-vs-zero semantics,
 * tax-year reconfirmation of time-sensitive facts, bounds, and mutual exclusion.
 */
export function validateStateSpecificInputBundle(
  packet: Pick<AnnualStateIncomeTaxParameterPacket, "stateCode" | "taxYear" | "requiredInputs">,
  context: StateSpecificInputEvaluationContext,
  bundle?: StateSpecificInputBundle,
): StateSpecificInputBundleValidationResult {
  const declarations = packet.requiredInputs ?? [];
  if (declarations.length === 0) {
    return { ok: true, issues: [], missingFactKeys: [], reconfirmationRequiredKeys: [] };
  }

  const issues: StateSpecificInputValidationIssue[] = [];
  const reconfirmationRequired = new Set<StateSpecificInputKey>();
  const isStaleTaxYear =
    bundle?.confirmedForTaxYear !== undefined && bundle.confirmedForTaxYear !== packet.taxYear;
  const earnerCount = Math.max(1, context.earnerWagesCents?.length ?? 1);

  for (const decl of declarations) {
    if (!isStateSpecificInputConditionMet(decl.requiredWhen, context)) {
      continue;
    }

    if (decl.scope === "household") {
      const rawValue = bundle?.household?.[decl.key as HouseholdStateSpecificInputKey];

      if (rawValue !== undefined && decl.reconfirmOnTaxYearChange && isStaleTaxYear) {
        reconfirmationRequired.add(decl.key);
        issues.push({
          key: decl.key,
          scope: "household",
          missingFactKey: yearScopedFactKey(packet.stateCode, packet.taxYear, decl.key),
          code: "RECONFIRMATION_REQUIRED_FOR_TAX_YEAR",
          message: `Time-sensitive fact "${decl.key}" was confirmed for tax year ${bundle?.confirmedForTaxYear} and must be reconfirmed for tax year ${packet.taxYear}.`,
        });
        continue;
      }

      if (rawValue === undefined) {
        if (decl.requirementMode === "REQUIRED_FOR_CALCULATION") {
          issues.push({
            key: decl.key,
            scope: "household",
            missingFactKey: yearScopedFactKey(packet.stateCode, packet.taxYear, decl.key),
            code: "MISSING_REQUIRED_INPUT",
            message: `Required ${packet.stateCode} (${packet.taxYear}) input "${decl.key}" is missing and cannot be assumed to be zero or false.`,
          });
        }
        continue;
      }

      if (!validatePrimitiveType(rawValue, decl.valueType)) {
        issues.push({
          key: decl.key,
          scope: "household",
          missingFactKey: yearScopedFactKey(packet.stateCode, packet.taxYear, decl.key),
          code: "INVALID_VALUE_TYPE",
          message: `${packet.stateCode} (${packet.taxYear}) input "${decl.key}" has an invalid value for type ${decl.valueType}.`,
        });
        continue;
      }

      if (decl.maxBoundRef && typeof rawValue === "number") {
        const maxBound = resolveMaxBound(decl.maxBoundRef, context);
        if (maxBound !== null && rawValue > maxBound) {
          issues.push({
            key: decl.key,
            scope: "household",
            missingFactKey: yearScopedFactKey(packet.stateCode, packet.taxYear, decl.key),
            code: "EXCEEDS_MAX_BOUND",
            message: `${packet.stateCode} (${packet.taxYear}) input "${decl.key}" (${rawValue}) cannot exceed ${decl.maxBoundRef} (${maxBound}).`,
          });
        }
      }

      if (decl.mutuallyExclusiveWith?.length) {
        for (const otherKey of decl.mutuallyExclusiveWith) {
          if (bundle?.household?.[otherKey as HouseholdStateSpecificInputKey] !== undefined) {
            issues.push({
              key: decl.key,
              scope: "household",
              missingFactKey: yearScopedFactKey(packet.stateCode, packet.taxYear, decl.key),
              code: "MUTUALLY_EXCLUSIVE_INPUTS",
              message: `${packet.stateCode} (${packet.taxYear}) inputs "${decl.key}" and "${otherKey}" cannot both be provided.`,
            });
          }
        }
      }
      continue;
    }

    // Per-earner validation
    for (let earnerIndex = 0; earnerIndex < earnerCount; earnerIndex += 1) {
      const earnerMap = bundle?.earners?.[earnerIndex];
      const rawValue = earnerMap?.[decl.key as EarnerStateSpecificInputKey];

      if (rawValue !== undefined && decl.reconfirmOnTaxYearChange && isStaleTaxYear) {
        reconfirmationRequired.add(decl.key);
        issues.push({
          key: decl.key,
          scope: "earner",
          earnerIndex,
          missingFactKey: yearScopedFactKey(packet.stateCode, packet.taxYear, decl.key, earnerIndex),
          code: "RECONFIRMATION_REQUIRED_FOR_TAX_YEAR",
          message: `Time-sensitive per-earner fact "${decl.key}" (earner ${earnerIndex + 1}) was confirmed for tax year ${bundle?.confirmedForTaxYear} and must be reconfirmed for tax year ${packet.taxYear}.`,
        });
        continue;
      }

      if (rawValue === undefined) {
        if (decl.requirementMode === "REQUIRED_FOR_CALCULATION") {
          issues.push({
            key: decl.key,
            scope: "earner",
            earnerIndex,
            missingFactKey: yearScopedFactKey(packet.stateCode, packet.taxYear, decl.key, earnerIndex),
            code: "MISSING_REQUIRED_INPUT",
            message: `Required ${packet.stateCode} (${packet.taxYear}) per-earner input "${decl.key}" for earner ${earnerIndex + 1} is missing.`,
          });
        }
        continue;
      }

      if (!validatePrimitiveType(rawValue, decl.valueType)) {
        issues.push({
          key: decl.key,
          scope: "earner",
          earnerIndex,
          missingFactKey: yearScopedFactKey(packet.stateCode, packet.taxYear, decl.key, earnerIndex),
          code: "INVALID_VALUE_TYPE",
          message: `${packet.stateCode} (${packet.taxYear}) per-earner input "${decl.key}" (earner ${earnerIndex + 1}) has an invalid value for type ${decl.valueType}.`,
        });
        continue;
      }

      if (decl.maxBoundRef && typeof rawValue === "number") {
        const maxBound = resolveMaxBound(decl.maxBoundRef, context, earnerIndex);
        if (maxBound !== null && rawValue > maxBound) {
          issues.push({
            key: decl.key,
            scope: "earner",
            earnerIndex,
            missingFactKey: yearScopedFactKey(packet.stateCode, packet.taxYear, decl.key, earnerIndex),
            code: "EXCEEDS_MAX_BOUND",
            message: `${packet.stateCode} (${packet.taxYear}) per-earner input "${decl.key}" (earner ${earnerIndex + 1}) cannot exceed ${decl.maxBoundRef} (${maxBound}).`,
          });
        }
      }

      if (decl.mutuallyExclusiveWith?.length) {
        for (const otherKey of decl.mutuallyExclusiveWith) {
          if (earnerMap?.[otherKey as EarnerStateSpecificInputKey] !== undefined) {
            issues.push({
              key: decl.key,
              scope: "earner",
              earnerIndex,
              missingFactKey: yearScopedFactKey(packet.stateCode, packet.taxYear, decl.key, earnerIndex),
              code: "MUTUALLY_EXCLUSIVE_INPUTS",
              message: `${packet.stateCode} (${packet.taxYear}) per-earner inputs "${decl.key}" and "${otherKey}" cannot both be provided for earner ${earnerIndex + 1}.`,
            });
          }
        }
      }
    }
  }

  const missingFactKeys = Array.from(new Set(issues.map((issue) => issue.missingFactKey)));
  return {
    ok: issues.length === 0,
    issues,
    missingFactKeys,
    reconfirmationRequiredKeys: Array.from(reconfirmationRequired),
  };
}

/**
 * Returns every time-sensitive input key currently populated in `bundle` that
 * requires explicit user reconfirmation when switching to `targetTaxYear`.
 */
export function getTimeSensitiveInputsRequiringReconfirmation(
  packets: readonly Pick<AnnualStateIncomeTaxParameterPacket, "taxYear" | "requiredInputs">[],
  targetTaxYear: number,
  bundle?: StateSpecificInputBundle,
): readonly StateSpecificInputKey[] {
  if (!bundle || bundle.confirmedForTaxYear === targetTaxYear) return [];
  const timeSensitiveKeys = new Set<StateSpecificInputKey>();
  for (const packet of packets) {
    if (packet.taxYear !== targetTaxYear) continue;
    for (const decl of packet.requiredInputs ?? []) {
      if (decl.reconfirmOnTaxYearChange) timeSensitiveKeys.add(decl.key);
    }
  }
  const flagged = new Set<StateSpecificInputKey>();
  for (const key of Object.keys(bundle.household ?? {}) as HouseholdStateSpecificInputKey[]) {
    if (bundle.household?.[key] !== undefined && timeSensitiveKeys.has(key)) {
      flagged.add(key);
    }
  }
  for (const earner of bundle.earners ?? []) {
    for (const key of Object.keys(earner ?? {}) as EarnerStateSpecificInputKey[]) {
      if (earner?.[key] !== undefined && timeSensitiveKeys.has(key)) {
        flagged.add(key);
      }
    }
  }
  return Array.from(flagged);
}

/**
 * Produces a clean rollover bundle when changing tax years (e.g., saved scenario
 * recalculation under a newer tax year): strips all time-sensitive facts marked
 * `reconfirmOnTaxYearChange: true` so prior-year answers are never silently reused.
 */
export function stripTimeSensitiveInputsOnTaxYearChange(
  packets: readonly Pick<AnnualStateIncomeTaxParameterPacket, "taxYear" | "requiredInputs">[],
  targetTaxYear: number,
  bundle?: StateSpecificInputBundle,
): Readonly<{
  bundle: StateSpecificInputBundle;
  clearedKeys: readonly StateSpecificInputKey[];
}> {
  if (!bundle) {
    return { bundle: { confirmedForTaxYear: targetTaxYear }, clearedKeys: [] };
  }
  if (bundle.confirmedForTaxYear === targetTaxYear) {
    return { bundle, clearedKeys: [] };
  }
  const clearedKeys = getTimeSensitiveInputsRequiringReconfirmation(packets, targetTaxYear, bundle);
  const clearedSet = new Set<StateSpecificInputKey>(clearedKeys);

  const nextHousehold: Partial<Record<HouseholdStateSpecificInputKey, number | boolean>> = {};
  for (const [k, v] of Object.entries(bundle.household ?? {})) {
    const key = k as HouseholdStateSpecificInputKey;
    if (v !== undefined && !clearedSet.has(key)) nextHousehold[key] = v;
  }

  const nextEarners = bundle.earners?.map((earner) => {
    const cleaned: Partial<Record<EarnerStateSpecificInputKey, number | boolean>> = {};
    for (const [k, v] of Object.entries(earner ?? {})) {
      const key = k as EarnerStateSpecificInputKey;
      if (v !== undefined && !clearedSet.has(key)) cleaned[key] = v;
    }
    return cleaned;
  });

  return {
    bundle: {
      ...(Object.keys(nextHousehold).length > 0 ? { household: nextHousehold } : {}),
      ...(nextEarners && nextEarners.some((e) => Object.keys(e).length > 0)
        ? { earners: nextEarners }
        : {}),
      confirmedForTaxYear: targetTaxYear,
    },
    clearedKeys,
  };
}
