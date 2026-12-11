import { FINANCE_CALCULATION_ENGINE_VERSION, type CalculationSuccess, type MoneyCents } from "@/lib/finance/calculationFoundation";
import { compareTaxRulesetProvenance } from "@/lib/finance/rulesetVersioning";
import { calculateTakeHomePay, calculateTakeHomePayWithTrustedAuthorizationProvider } from "@/lib/finance/takeHomePay/calculate";
import type { TrustedTaxAuthorizationProvider } from "@/lib/finance/takeHomePay/trustedRuntimeTaxEngine";
import { getTakeHomePayRuleset } from "@/lib/finance/takeHomePay/rulesets";
import { FILING_STATUSES, type FilingStatus, type TakeHomePayBreakdown, type TakeHomePayInput, type TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";
import {
  parseStateSpecificInputBundleStructure,
  pruneNonApplicableStateSpecificInputs,
  stripTimeSensitiveInputsOnTaxYearChange,
  validateStateSpecificInputsForTier,
  type StateSpecificInputBundle,
  type StateSpecificInputKey,
} from "@/lib/finance/taxInputs";
import type { SubscriptionTier } from "@/lib/subscription/tiers";

export const TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY = "take-home-pay-savings";
export const TAKE_HOME_PAY_SAVINGS_SCENARIO_SCHEMA_VERSION = 1;
export const SAVED_SCENARIO_NAME_MAX_LENGTH = 40;
export const SAVED_SCENARIO_LIMIT_BY_TIER: Readonly<Record<SubscriptionTier, number>> = {
  free: 0,
  pro: 5,
  power: 20,
} as const;

export function savedScenarioLimit(tier: SubscriptionTier): number {
  return SAVED_SCENARIO_LIMIT_BY_TIER[tier];
}

export type SavedScenarioQuotaSnapshot = Readonly<{
  scenarios: readonly SavedScenario[];
  limit: number;
  totalRetainedCount: number;
  hiddenRetainedCount: number;
  canSaveNew: boolean;
}>;

/**
 * Returns the authoritative activity timestamp matching SQL `COALESCE(updated_at, created_at)`
 * so list ordering and UI display always stay in lockstep.
 */
export function getSavedScenarioActivityTimestamp(
  scenario: Pick<SavedScenario, "createdAt" | "updatedAt">,
): string {
  return scenario.updatedAt ?? scenario.createdAt;
}

/**
 * Compares two saved scenarios using the authoritative activity ordering:
 * `COALESCE(updated_at, created_at) DESC, id DESC`.
 */
export function compareSavedScenariosByActivity(
  left: Pick<SavedScenario, "id" | "createdAt" | "updatedAt">,
  right: Pick<SavedScenario, "id" | "createdAt" | "updatedAt">,
): number {
  const leftActivityRaw = getSavedScenarioActivityTimestamp(left);
  const rightActivityRaw = getSavedScenarioActivityTimestamp(right);
  const leftTime = Date.parse(leftActivityRaw);
  const rightTime = Date.parse(rightActivityRaw);

  if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
    return rightTime - leftTime;
  }
  if (leftActivityRaw !== rightActivityRaw) {
    return leftActivityRaw < rightActivityRaw ? 1 : -1;
  }
  if (left.id === right.id) return 0;
  return left.id < right.id ? 1 : -1;
}

export function sortSavedScenariosByActivity<
  T extends Pick<SavedScenario, "id" | "createdAt" | "updatedAt">,
>(scenarios: readonly T[]): T[] {
  return [...scenarios].sort(compareSavedScenariosByActivity);
}

/**
 * Applies the current subscription tier quota strictly at the server level without
 * deleting or archiving retained scenarios. Save New is permitted only when total
 * retained scenarios are strictly below the current tier quota.
 */
export function applySavedScenarioQuota(
  retainedScenarios: readonly SavedScenario[],
  tier: SubscriptionTier,
): SavedScenarioQuotaSnapshot {
  const sorted = sortSavedScenariosByActivity(retainedScenarios);
  const limit = savedScenarioLimit(tier);
  const scenarios = limit > 0 ? sorted.slice(0, limit) : [];
  const totalRetainedCount = sorted.length;
  const hiddenRetainedCount = Math.max(0, totalRetainedCount - scenarios.length);
  return {
    scenarios,
    limit,
    totalRetainedCount,
    hiddenRetainedCount,
    canSaveNew: totalRetainedCount < limit,
  };
}

export type TakeHomePaySavingsScenarioInput = {
  taxYear: number;
  filingStatus: FilingStatus;
  stateCode: string;
  earner1AnnualW2IncomeCents: number;
  earner2AnnualW2IncomeCents: number | null;
  monthlyHousingCents: number;
  monthlyLivingExpensesCents: number;
  expenseBreakdownCents: {
    food: number;
    transportation: number;
    utilities: number;
    childcare: number;
    healthcare: number;
    other: number;
  };
  qualifyingChildrenUnder17?: number;
  otherQualifyingDependents?: number;
  dependentCreditEligibility?: "CONFIRMED_ELIGIBLE" | "CONFIRMED_NONE" | "UNKNOWN";
  residenceZipCode?: string;
  residenceCounty?: string;
  residenceCity?: string;
  workStateCode?: string;
  fullYearResidentConfirmed?: boolean;
  earner1EmploymentClassification?: "PRIVATE_SECTOR_W2" | "FEDERAL_GOVERNMENT_W2" | "STATE_OR_LOCAL_GOVERNMENT_W2" | "OTHER_OR_UNKNOWN";
  earner2EmploymentClassification?: "PRIVATE_SECTOR_W2" | "FEDERAL_GOVERNMENT_W2" | "STATE_OR_LOCAL_GOVERNMENT_W2" | "OTHER_OR_UNKNOWN";
  stateSpecificInputs?: StateSpecificInputBundle;
};

export type TakeHomePaySavingsScenarioCalculation = {
  schemaVersion: number;
  engineVersion: string;
  rulesetId: string;
  rulesetVersion: string;
  taxYear?: number;
  rulesetCanonicalSha256?: string | null;
};

export type SavedScenario = {
  id: string;
  logicalScenarioId?: string;
  revisionNumber?: number;
  name: string;
  createdAt: string;
  updatedAt?: string;
  taxRulesetId: string | null;
  input: TakeHomePaySavingsScenarioInput;
  calculation: TakeHomePaySavingsScenarioCalculation;
};

export type BoundTaxRulesetForScenario = Readonly<{
  databaseId: string;
  ruleset: TakeHomeTaxRuleset;
  canonicalSha256: string;
  authorizationProvider?: TrustedTaxAuthorizationProvider;
}>;

export type ValidatedScenarioPayload = {
  input: TakeHomePaySavingsScenarioInput;
  calculation: TakeHomePaySavingsScenarioCalculation;
  taxRulesetId: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function isFilingStatus(value: unknown): value is FilingStatus {
  return typeof value === "string" && (FILING_STATUSES as readonly string[]).includes(value);
}

export function normalizeScenarioName(value: string): string {
  return canonicalizeScenarioName(value).toLowerCase();
}

export function canonicalizeScenarioName(value: string): string {
  return value.replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, "").replace(/[ \t\n\r\f\v]+/g, " ");
}

export function validateScenarioName(value: unknown): { ok: true; name: string } | { ok: false; error: string } {
  if (typeof value !== "string") {
    return { ok: false, error: "Enter a scenario name." };
  }

  const name = canonicalizeScenarioName(value);
  if (!name) {
    return { ok: false, error: "Enter a scenario name." };
  }
  if (name.length > SAVED_SCENARIO_NAME_MAX_LENGTH) {
    return { ok: false, error: `Scenario names can be at most ${SAVED_SCENARIO_NAME_MAX_LENGTH} characters.` };
  }

  return { ok: true, name };
}

/**
 * Validates the request envelope for updating an existing saved scenario.
 * Accepts ONLY `{ input, expectedUpdatedAt }` so clients can never supply
 * trusted calculation outputs, ruleset IDs, or override ownership/name.
 */
export function validateReplaceSavedScenarioEnvelope(
  body: unknown,
): { ok: true; input: unknown; expectedUpdatedAt: string } | { ok: false; error: string } {
  if (!isRecord(body)) {
    return { ok: false, error: "Scenario update request is invalid." };
  }
  if (Object.keys(body).some((key) => key !== "input" && key !== "expectedUpdatedAt")) {
    return { ok: false, error: "Scenario update request contains unsupported fields." };
  }
  if (typeof body.expectedUpdatedAt !== "string") {
    return { ok: false, error: "Scenario update timestamp is required." };
  }
  const expectedUpdatedAt = body.expectedUpdatedAt.trim();
  if (!expectedUpdatedAt || Number.isNaN(Date.parse(expectedUpdatedAt))) {
    return { ok: false, error: "Scenario update timestamp is invalid." };
  }
  if (!isRecord(body.input)) {
    return { ok: false, error: "Scenario inputs are invalid." };
  }
  return { ok: true, input: body.input, expectedUpdatedAt };
}

export function parseTakeHomePaySavingsScenarioInputStructure(
  value: unknown,
): { ok: true; input: TakeHomePaySavingsScenarioInput } | { ok: false; error: string } {
  if (!isRecord(value)) {
    return { ok: false, error: "Scenario inputs are invalid." };
  }

  const allowedKeys = new Set([
    "taxYear",
    "filingStatus",
    "stateCode",
    "earner1AnnualW2IncomeCents",
    "earner2AnnualW2IncomeCents",
    "monthlyHousingCents",
    "monthlyLivingExpensesCents",
    "expenseBreakdownCents",
    "qualifyingChildrenUnder17", "otherQualifyingDependents", "dependentCreditEligibility", "residenceZipCode", "residenceCounty", "residenceCity", "workStateCode", "fullYearResidentConfirmed", "earner1EmploymentClassification", "earner2EmploymentClassification", "stateSpecificInputs",
  ]);
  if (Object.keys(value).some((key) => !allowedKeys.has(key))) {
    return { ok: false, error: "Scenario inputs are invalid." };
  }

  const taxYear = value.taxYear;
  const stateCode = value.stateCode;
  const earner1AnnualW2IncomeCents = value.earner1AnnualW2IncomeCents;
  const earner2AnnualW2IncomeCents = value.earner2AnnualW2IncomeCents;
  const monthlyHousingCents = value.monthlyHousingCents;
  const monthlyLivingExpensesCents = value.monthlyLivingExpensesCents;
  const expenseBreakdown = value.expenseBreakdownCents;
  if (
    !isSafeInteger(taxYear) ||
    !isFilingStatus(value.filingStatus) ||
    typeof stateCode !== "string" ||
    !isNonNegativeSafeInteger(earner1AnnualW2IncomeCents) ||
    !(earner2AnnualW2IncomeCents === null || isNonNegativeSafeInteger(earner2AnnualW2IncomeCents)) ||
    !isNonNegativeSafeInteger(monthlyHousingCents) ||
    !isNonNegativeSafeInteger(monthlyLivingExpensesCents) ||
    !isRecord(expenseBreakdown)
  ) {
    return { ok: false, error: "Scenario inputs are invalid." };
  }

  const expenseKeys = ["food", "transportation", "utilities", "childcare", "healthcare", "other"] as const;
  if (Object.keys(expenseBreakdown).length !== expenseKeys.length || expenseKeys.some((key) => !isNonNegativeSafeInteger(expenseBreakdown[key]))) {
    return { ok: false, error: "Scenario inputs are invalid." };
  }
  const expenseBreakdownCents = Object.fromEntries(expenseKeys.map((key) => [key, expenseBreakdown[key]])) as TakeHomePaySavingsScenarioInput["expenseBreakdownCents"];
  const breakdownTotal = expenseKeys.reduce((total, key) => total + expenseBreakdownCents[key], 0);
  if (breakdownTotal !== monthlyLivingExpensesCents) {
    return { ok: false, error: "Scenario expense inputs are inconsistent." };
  }

  const qualifyingChildrenUnder17 = isNonNegativeSafeInteger(value.qualifyingChildrenUnder17)
    ? value.qualifyingChildrenUnder17
    : undefined;
  const otherQualifyingDependents = isNonNegativeSafeInteger(value.otherQualifyingDependents)
    ? value.otherQualifyingDependents
    : undefined;
  const earnerWagesCents =
    earner2AnnualW2IncomeCents === null
      ? [earner1AnnualW2IncomeCents]
      : [earner1AnnualW2IncomeCents, earner2AnnualW2IncomeCents];
  const parsedStateInputs = parseStateSpecificInputBundleStructure(value.stateSpecificInputs, {
    earnerCount: earnerWagesCents.length,
    qualifyingDependentCount: (qualifyingChildrenUnder17 ?? 0) + (otherQualifyingDependents ?? 0),
    qualifyingChildCount: qualifyingChildrenUnder17 ?? 0,
    earnerWagesCents,
  });
  if (!parsedStateInputs.ok) {
    return { ok: false, error: parsedStateInputs.error };
  }

  const input: TakeHomePaySavingsScenarioInput = {
    taxYear,
    filingStatus: value.filingStatus,
    stateCode: stateCode.trim().toUpperCase(),
    earner1AnnualW2IncomeCents,
    earner2AnnualW2IncomeCents,
    monthlyHousingCents,
    monthlyLivingExpensesCents,
    expenseBreakdownCents,
    ...(qualifyingChildrenUnder17 !== undefined ? { qualifyingChildrenUnder17 } : {}),
    ...(otherQualifyingDependents !== undefined ? { otherQualifyingDependents } : {}),
    ...(value.dependentCreditEligibility === "CONFIRMED_ELIGIBLE" || value.dependentCreditEligibility === "CONFIRMED_NONE" || value.dependentCreditEligibility === "UNKNOWN" ? { dependentCreditEligibility: value.dependentCreditEligibility } : {}),
    ...(typeof value.residenceZipCode === "string" ? { residenceZipCode: value.residenceZipCode.trim() } : {}),
    ...(typeof value.residenceCounty === "string" ? { residenceCounty: value.residenceCounty.trim() } : {}),
    ...(typeof value.residenceCity === "string" ? { residenceCity: value.residenceCity.trim() } : {}),
    ...(typeof value.workStateCode === "string" ? { workStateCode: value.workStateCode.trim().toUpperCase() } : {}),
    ...(typeof value.fullYearResidentConfirmed === "boolean" ? { fullYearResidentConfirmed: value.fullYearResidentConfirmed } : {}),
    ...(typeof value.earner1EmploymentClassification === "string" ? { earner1EmploymentClassification: value.earner1EmploymentClassification as TakeHomePaySavingsScenarioInput["earner1EmploymentClassification"] } : {}),
    ...(typeof value.earner2EmploymentClassification === "string" ? { earner2EmploymentClassification: value.earner2EmploymentClassification as TakeHomePaySavingsScenarioInput["earner2EmploymentClassification"] } : {}),
    ...(parsedStateInputs.bundle ? { stateSpecificInputs: parsedStateInputs.bundle } : {}),
  };

  return { ok: true, input };
}

export function calculateScenarioTakeHomePay(
  input: TakeHomePaySavingsScenarioInput,
  ruleset?: TakeHomeTaxRuleset,
  provider?: TrustedTaxAuthorizationProvider,
) {
  const calculationInput = {
    ...input,
    earner1AnnualW2IncomeCents: input.earner1AnnualW2IncomeCents as MoneyCents,
    earner2AnnualW2IncomeCents: input.earner2AnnualW2IncomeCents === null ? undefined : input.earner2AnnualW2IncomeCents as MoneyCents,
    monthlyHousingCents: input.monthlyHousingCents as MoneyCents,
    monthlyLivingExpensesCents: input.monthlyLivingExpensesCents as MoneyCents,
    qualifyingChildrenUnder17: input.qualifyingChildrenUnder17,
    otherQualifyingDependents: input.otherQualifyingDependents,
    dependentCreditEligibility: input.dependentCreditEligibility,
    residenceZipCode: input.residenceZipCode,
    residenceCounty: input.residenceCounty,
    residenceCity: input.residenceCity,
    workStateCode: input.workStateCode,
    fullYearResidentConfirmed: input.fullYearResidentConfirmed,
    earner1EmploymentClassification: input.earner1EmploymentClassification,
    earner2EmploymentClassification: input.earner2EmploymentClassification,
    stateSpecificInputs: input.stateSpecificInputs,
  } satisfies TakeHomePayInput;
  return provider
    ? calculateTakeHomePayWithTrustedAuthorizationProvider(calculationInput, provider, ruleset)
    : calculateTakeHomePay(calculationInput, ruleset ? { rulesetOverride: ruleset } : undefined);
}

export function validateTakeHomePaySavingsScenarioInput(
  value: unknown,
  boundRuleset?: BoundTaxRulesetForScenario | null,
  options?: Readonly<{ tier?: SubscriptionTier }>,
): { ok: true; input: TakeHomePaySavingsScenarioInput; calculation: TakeHomePaySavingsScenarioCalculation; taxRulesetId: string | null; result: CalculationSuccess<TakeHomePayBreakdown> } | { ok: false; error: string } {
  const parsed = parseTakeHomePaySavingsScenarioInputStructure(value);
  if (!parsed.ok) return parsed;
  let { input } = parsed;

  if (options?.tier !== undefined && input.stateSpecificInputs !== undefined) {
    const tierCheck = validateStateSpecificInputsForTier(input.stateSpecificInputs, options.tier);
    if (!tierCheck.ok) return { ok: false, error: tierCheck.error };
  }

  if (
    input.stateSpecificInputs?.confirmedForTaxYear !== undefined &&
    input.stateSpecificInputs.confirmedForTaxYear !== input.taxYear
  ) {
    return {
      ok: false,
      error: `Time-sensitive state-specific tax inputs were confirmed for tax year ${input.stateSpecificInputs.confirmedForTaxYear} and must be reconfirmed for tax year ${input.taxYear}.`,
    };
  }

  if (input.stateSpecificInputs !== undefined) {
    const pruned = pruneNonApplicableStateSpecificInputs(
      input.stateSpecificInputs,
      input.stateCode,
      input.taxYear,
      boundRuleset?.ruleset.stateIncomeTaxRulesets,
    );
    const normalizedBundle = pruned
      ? { ...pruned, confirmedForTaxYear: input.taxYear }
      : undefined;
    const { stateSpecificInputs: _prev, ...restInput } = input;
    void _prev;
    input = normalizedBundle ? { ...restInput, stateSpecificInputs: normalizedBundle } : restInput;
  }

  const result = calculateScenarioTakeHomePay(input, boundRuleset?.ruleset, boundRuleset?.authorizationProvider);

  if (result.status !== "ok") {
    return { ok: false, error: result.errors[0]?.message ?? "Scenario inputs cannot be calculated." };
  }

  return {
    ok: true,
    input,
    result,
    taxRulesetId: boundRuleset ? boundRuleset.databaseId : null,
    calculation: {
      schemaVersion: TAKE_HOME_PAY_SAVINGS_SCENARIO_SCHEMA_VERSION,
      engineVersion: result.metadata.engineVersion,
      rulesetId: result.metadata.ruleset.rulesetId,
      rulesetVersion: result.metadata.ruleset.version,
      taxYear: input.taxYear,
      ...(boundRuleset ? { rulesetCanonicalSha256: boundRuleset.canonicalSha256 } : {}),
    },
  };
}

export function isSupportedSavedScenarioCalculation(value: unknown): value is TakeHomePaySavingsScenarioCalculation {
  return isRecord(value) &&
    value.schemaVersion === TAKE_HOME_PAY_SAVINGS_SCENARIO_SCHEMA_VERSION &&
    value.engineVersion === FINANCE_CALCULATION_ENGINE_VERSION &&
    typeof value.rulesetId === "string" &&
    typeof value.rulesetVersion === "string";
}

/**
 * Verifies that an evaluated tax ruleset matches a saved scenario's recorded
 * ruleset provenance. Fails closed so historical scenarios can never silently
 * recalculate under a newer or different ruleset.
 */
export function verifySavedScenarioRulesetMatch(
  scenario: Readonly<{
    name: string;
    input: Pick<TakeHomePaySavingsScenarioInput, "taxYear">;
    calculation: Pick<TakeHomePaySavingsScenarioCalculation, "rulesetId" | "rulesetVersion" | "taxYear">;
  }>,
  evaluated: Readonly<{ rulesetId: string; rulesetVersion: string }>,
): { ok: true } | { ok: false; error: string } {
  if (
    scenario.calculation.taxYear !== undefined &&
    scenario.calculation.taxYear !== scenario.input.taxYear
  ) {
    return {
      ok: false,
      error: `Saved scenario "${scenario.name}" has inconsistent tax-year provenance (${scenario.calculation.taxYear} vs ${scenario.input.taxYear}) and cannot be recalculated safely.`,
    };
  }
  if (
    scenario.calculation.rulesetId !== evaluated.rulesetId ||
    scenario.calculation.rulesetVersion !== evaluated.rulesetVersion
  ) {
    return {
      ok: false,
      error: `Saved scenario "${scenario.name}" is bound to tax ruleset ${scenario.calculation.rulesetId} (${scenario.calculation.rulesetVersion}) and cannot silently recalculate under ${evaluated.rulesetId} (${evaluated.rulesetVersion}).`,
    };
  }
  return { ok: true };
}

/**
 * Validates whether a saved scenario can be safely loaded into the active
 * client calculator without silently recalculating under a different ruleset.
 */
export function validateSavedScenarioForActiveLoad(
  scenario: Pick<SavedScenario, "name" | "input" | "calculation">,
): { ok: true; input: TakeHomePaySavingsScenarioInput } | { ok: false; error: string } {
  const validated = validateTakeHomePaySavingsScenarioInput(scenario.input);
  if (!validated.ok) return validated;
  const match = verifySavedScenarioRulesetMatch(scenario, {
    rulesetId: validated.calculation.rulesetId,
    rulesetVersion: validated.calculation.rulesetVersion,
  });
  if (!match.ok) return match;
  return { ok: true, input: validated.input };
}

export type SavedScenarioLoadInspection =
  | Readonly<{
      status: "match";
      input: TakeHomePaySavingsScenarioInput;
      activeTaxYear: number;
      activeVersion: string;
    }>
  | Readonly<{
      status: "mismatch";
      mismatchReason: "tax_year_changed" | "ruleset_updated";
      originalInput: TakeHomePaySavingsScenarioInput;
      originalTaxYear: number;
      originalVersion: string;
      latestTaxYear: number;
      latestVersion: string;
      latestRecalculation:
        | Readonly<{
            available: true;
            input: TakeHomePaySavingsScenarioInput;
            reconfirmationRequiredKeys?: readonly StateSpecificInputKey[];
          }>
        | Readonly<{ available: false; reason: string }>;
    }>
  | Readonly<{ status: "invalid"; error: string }>;

/**
 * Inspects a saved scenario before loading into the calculator.
 * - Returns `"match"` when the saved tax year and ruleset version exactly match
 *   the current active ruleset (allowing immediate load without a popup).
 * - Returns `"mismatch"` when the tax year or ruleset version differs, allowing
 *   the UI to prompt the user explicitly between verified historical rules and
 *   latest rules without silently recalculating or exposing technical IDs.
 * - Returns `"invalid"` when stored inputs cannot be parsed safely.
 */
export function inspectSavedScenarioForLoad(
  scenario: Pick<SavedScenario, "name" | "input" | "calculation">,
  activeRuleset: TakeHomeTaxRuleset | null = getTakeHomePayRuleset(2026),
): SavedScenarioLoadInspection {
  if (!activeRuleset) {
    return { status: "invalid", error: "Active tax rules are currently unavailable." };
  }

  const parsed = parseTakeHomePaySavingsScenarioInputStructure(scenario.input);
  if (!parsed.ok) {
    return { status: "invalid", error: parsed.error };
  }

  const savedTaxYear = scenario.calculation.taxYear ?? parsed.input.taxYear;
  const hasInconsistentTaxYear =
    scenario.calculation.taxYear !== undefined &&
    scenario.calculation.taxYear !== parsed.input.taxYear;

  const comparison = compareTaxRulesetProvenance(
    {
      taxYear: savedTaxYear,
      rulesetId: scenario.calculation.rulesetId,
      rulesetVersion: scenario.calculation.rulesetVersion,
    },
    {
      taxYear: activeRuleset.year,
      rulesetId: activeRuleset.provenance.rulesetId,
      rulesetVersion: activeRuleset.provenance.version,
    },
  );

  if (comparison.matches && !hasInconsistentTaxYear) {
    const activeCheck = calculateTakeHomePay(
      {
        ...parsed.input,
        earner1AnnualW2IncomeCents: parsed.input.earner1AnnualW2IncomeCents as MoneyCents,
        earner2AnnualW2IncomeCents:
          parsed.input.earner2AnnualW2IncomeCents === null
            ? undefined
            : (parsed.input.earner2AnnualW2IncomeCents as MoneyCents),
        monthlyHousingCents: parsed.input.monthlyHousingCents as MoneyCents,
        monthlyLivingExpensesCents: parsed.input.monthlyLivingExpensesCents as MoneyCents,
      },
      { rulesetOverride: activeRuleset },
    );
    if (activeCheck.status !== "ok") {
      return {
        status: "invalid",
        error: activeCheck.errors[0]?.message ?? "This saved scenario could not be loaded.",
      };
    }
    return {
      status: "match",
      input: parsed.input,
      activeTaxYear: activeRuleset.year,
      activeVersion: activeRuleset.provenance.version,
    };
  }

  const isTaxYearChanged = savedTaxYear !== activeRuleset.year;
  let reconfirmationRequiredKeys: readonly StateSpecificInputKey[] = [];
  let latestStateSpecificInputs = parsed.input.stateSpecificInputs;
  if (isTaxYearChanged && parsed.input.stateSpecificInputs) {
    const rolled = stripTimeSensitiveInputsOnTaxYearChange(
      activeRuleset.stateIncomeTaxRulesets ?? [],
      activeRuleset.year,
      parsed.input.stateSpecificInputs,
    );
    reconfirmationRequiredKeys = rolled.clearedKeys;
    const hasRemainingValues =
      Boolean(rolled.bundle.household && Object.keys(rolled.bundle.household).length > 0) ||
      Boolean(rolled.bundle.earners?.some((earner) => Object.keys(earner ?? {}).length > 0));
    latestStateSpecificInputs = hasRemainingValues ? rolled.bundle : undefined;
  }

  const {
    stateSpecificInputs: _originalStateInputs,
    fullYearResidentConfirmed: _originalResidency,
    ...restParsedInput
  } = parsed.input;
  void _originalStateInputs;
  void _originalResidency;
  const latestInput: TakeHomePaySavingsScenarioInput = {
    ...restParsedInput,
    taxYear: activeRuleset.year,
    ...(!isTaxYearChanged && typeof parsed.input.fullYearResidentConfirmed === "boolean"
      ? { fullYearResidentConfirmed: parsed.input.fullYearResidentConfirmed }
      : {}),
    ...(latestStateSpecificInputs ? { stateSpecificInputs: latestStateSpecificInputs } : {}),
  };
  const latestCheck = calculateTakeHomePay(
    {
      ...latestInput,
      earner1AnnualW2IncomeCents: latestInput.earner1AnnualW2IncomeCents as MoneyCents,
      earner2AnnualW2IncomeCents:
        latestInput.earner2AnnualW2IncomeCents === null
          ? undefined
          : (latestInput.earner2AnnualW2IncomeCents as MoneyCents),
      monthlyHousingCents: latestInput.monthlyHousingCents as MoneyCents,
      monthlyLivingExpensesCents: latestInput.monthlyLivingExpensesCents as MoneyCents,
    },
    { rulesetOverride: activeRuleset },
  );

  return {
    status: "mismatch",
    mismatchReason: comparison.matches ? "ruleset_updated" : comparison.reason,
    originalInput: parsed.input,
    originalTaxYear: savedTaxYear,
    originalVersion: scenario.calculation.rulesetVersion,
    latestTaxYear: activeRuleset.year,
    latestVersion: activeRuleset.provenance.version,
    latestRecalculation:
      latestCheck.status === "ok"
        ? {
            available: true,
            input: latestInput,
            ...(reconfirmationRequiredKeys.length > 0 ? { reconfirmationRequiredKeys } : {}),
          }
        : {
            available: false,
            reason:
              latestCheck.errors[0]?.message ??
              "These saved inputs cannot be calculated using the latest tax rules.",
          },
  };
}
