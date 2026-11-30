import { FINANCE_CALCULATION_ENGINE_VERSION, type MoneyCents } from "@/lib/finance/calculationFoundation";
import { calculateTakeHomePay } from "@/lib/finance/takeHomePay/calculate";
import { FILING_STATUSES, type FilingStatus, type TakeHomePayInput } from "@/lib/finance/takeHomePay/types";

export const TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY = "take-home-pay-savings";
export const TAKE_HOME_PAY_SAVINGS_SCENARIO_SCHEMA_VERSION = 1;
export const SAVED_SCENARIO_NAME_MAX_LENGTH = 40;
export const SAVED_SCENARIO_LIMIT_BY_TIER = { pro: 5, power: 20 } as const;

export function savedScenarioLimit(tier: "pro" | "power"): number {
  return SAVED_SCENARIO_LIMIT_BY_TIER[tier];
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
};

export type TakeHomePaySavingsScenarioCalculation = {
  schemaVersion: number;
  engineVersion: string;
  rulesetId: string;
  rulesetVersion: string;
};

export type SavedScenario = {
  id: string;
  name: string;
  createdAt: string;
  input: TakeHomePaySavingsScenarioInput;
  calculation: TakeHomePaySavingsScenarioCalculation;
};

export type ValidatedScenarioPayload = {
  input: TakeHomePaySavingsScenarioInput;
  calculation: TakeHomePaySavingsScenarioCalculation;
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

export function validateTakeHomePaySavingsScenarioInput(value: unknown): { ok: true; input: TakeHomePaySavingsScenarioInput; calculation: TakeHomePaySavingsScenarioCalculation } | { ok: false; error: string } {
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
    "qualifyingChildrenUnder17", "otherQualifyingDependents", "dependentCreditEligibility", "residenceZipCode", "residenceCounty", "residenceCity", "workStateCode", "fullYearResidentConfirmed", "earner1EmploymentClassification", "earner2EmploymentClassification",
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

  const input: TakeHomePaySavingsScenarioInput = {
    taxYear,
    filingStatus: value.filingStatus,
    stateCode: stateCode.trim().toUpperCase(),
    earner1AnnualW2IncomeCents,
    earner2AnnualW2IncomeCents,
    monthlyHousingCents,
    monthlyLivingExpensesCents,
    expenseBreakdownCents,
    ...(isNonNegativeSafeInteger(value.qualifyingChildrenUnder17) ? { qualifyingChildrenUnder17: value.qualifyingChildrenUnder17 } : {}),
    ...(isNonNegativeSafeInteger(value.otherQualifyingDependents) ? { otherQualifyingDependents: value.otherQualifyingDependents } : {}),
    ...(value.dependentCreditEligibility === "CONFIRMED_ELIGIBLE" || value.dependentCreditEligibility === "CONFIRMED_NONE" || value.dependentCreditEligibility === "UNKNOWN" ? { dependentCreditEligibility: value.dependentCreditEligibility } : {}),
    ...(typeof value.residenceZipCode === "string" ? { residenceZipCode: value.residenceZipCode.trim() } : {}),
    ...(typeof value.residenceCounty === "string" ? { residenceCounty: value.residenceCounty.trim() } : {}),
    ...(typeof value.residenceCity === "string" ? { residenceCity: value.residenceCity.trim() } : {}),
    ...(typeof value.workStateCode === "string" ? { workStateCode: value.workStateCode.trim().toUpperCase() } : {}),
    ...(typeof value.fullYearResidentConfirmed === "boolean" ? { fullYearResidentConfirmed: value.fullYearResidentConfirmed } : {}),
    ...(typeof value.earner1EmploymentClassification === "string" ? { earner1EmploymentClassification: value.earner1EmploymentClassification as TakeHomePaySavingsScenarioInput["earner1EmploymentClassification"] } : {}),
    ...(typeof value.earner2EmploymentClassification === "string" ? { earner2EmploymentClassification: value.earner2EmploymentClassification as TakeHomePaySavingsScenarioInput["earner2EmploymentClassification"] } : {}),
  };

  const result = calculateTakeHomePay({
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
  } satisfies TakeHomePayInput);

  if (result.status !== "ok") {
    return { ok: false, error: result.errors[0]?.message ?? "Scenario inputs cannot be calculated." };
  }

  return {
    ok: true,
    input,
    calculation: {
      schemaVersion: TAKE_HOME_PAY_SAVINGS_SCENARIO_SCHEMA_VERSION,
      engineVersion: result.metadata.engineVersion,
      rulesetId: result.metadata.ruleset.rulesetId,
      rulesetVersion: result.metadata.ruleset.version,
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