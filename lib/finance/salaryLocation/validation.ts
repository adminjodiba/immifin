import { AuthError } from "@/lib/auth/errors";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  EXPENSE_INPUT_MODES,
  HOUSING_MODES,
  type ExpenseCategoryOverride,
  type ExpenseInputMode,
  type HousingConfigurationInput,
  type HousingMode,
  type LocationExpenseOverrides,
} from "@/lib/finance/locationCost/types";
import type {
  SalaryLocationComparisonInput,
  SalaryLocationSideInput,
} from "@/lib/finance/salaryLocation/types";
import { FILING_STATUSES, type FilingStatus } from "@/lib/finance/takeHomePay/types";
import { isSupportedFinanceStateCode } from "@/lib/geo/financeGeography";

function parseNonNegativeCents(raw: unknown, field: string, required = false): MoneyCents | undefined {
  if (raw === undefined || raw === null) {
    if (required) throw new AuthError(`${field} is required.`, 400);
    return undefined;
  }
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0 || raw > 1_000_000_000_00) {
    throw new AuthError(`${field} must be a valid non-negative integer-cent amount.`, 400);
  }
  return raw as MoneyCents;
}

function parseExpenseOverride(raw: unknown, field: string): ExpenseCategoryOverride | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new AuthError(`${field} must be an object.`, 400);
  }
  const obj = raw as Record<string, unknown>;
  const mode = obj.mode;
  if (typeof mode !== "string" || !EXPENSE_INPUT_MODES.includes(mode as ExpenseInputMode)) {
    throw new AuthError(`${field}.mode must be ESTIMATED, ACTUAL, or NOT_APPLICABLE.`, 400);
  }
  const actualMonthlyCents =
    mode === "ACTUAL"
      ? (parseNonNegativeCents(obj.actualMonthlyCents, `${field}.actualMonthlyCents`, false) ?? null)
      : null;
  return { mode: mode as ExpenseInputMode, actualMonthlyCents };
}

function parseSideInput(
  raw: unknown,
  sideLabel: "locationA" | "locationB",
  allowProFields: boolean,
): SalaryLocationSideInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new AuthError(`${sideLabel} is required.`, 400);
  }
  const obj = raw as Record<string, unknown>;
  const stateCode = typeof obj.stateCode === "string" ? obj.stateCode.trim().toUpperCase() : "";
  if (!isSupportedFinanceStateCode(stateCode)) {
    throw new AuthError(`${sideLabel}.stateCode must be a valid U.S. state or DC code.`, 400);
  }

  const primaryAnnualW2Cents = parseNonNegativeCents(
    obj.primaryAnnualW2Cents,
    `${sideLabel}.primaryAnnualW2Cents`,
    true,
  )!;

  const spouseAnnualW2Cents = parseNonNegativeCents(
    obj.spouseAnnualW2Cents,
    `${sideLabel}.spouseAnnualW2Cents`,
    false,
  );
  if (spouseAnnualW2Cents && spouseAnnualW2Cents > 0 && !allowProFields) {
    throw new AuthError("Spouse income requires Pro or Power.", 403);
  }

  const countyFips =
    typeof obj.countyFips === "string" && /^[0-9]{5}$/.test(obj.countyFips.trim())
      ? obj.countyFips.trim()
      : null;
  const countyName =
    typeof obj.countyName === "string" && obj.countyName.trim().length > 0
      ? obj.countyName.trim().slice(0, 100)
      : null;
  const zipCode =
    typeof obj.zipCode === "string" && /^[0-9]{5}$/.test(obj.zipCode.trim())
      ? obj.zipCode.trim()
      : null;
  const cityName =
    typeof obj.cityName === "string" && obj.cityName.trim().length > 0
      ? obj.cityName.trim().slice(0, 100)
      : null;

  if ((countyFips || zipCode || cityName) && !allowProFields) {
    throw new AuthError("County, city, and ZIP location precision requires Pro or Power.", 403);
  }

  let housing: HousingConfigurationInput | undefined;
  if (obj.housing !== undefined && obj.housing !== null) {
    if (!allowProFields) {
      throw new AuthError("Custom housing modes require Pro or Power.", 403);
    }
    if (typeof obj.housing !== "object" || Array.isArray(obj.housing)) {
      throw new AuthError(`${sideLabel}.housing must be an object.`, 400);
    }
    const h = obj.housing as Record<string, unknown>;
    const mode = h.mode;
    if (typeof mode !== "string" || !HOUSING_MODES.includes(mode as HousingMode)) {
      throw new AuthError(`${sideLabel}.housing.mode is invalid.`, 400);
    }
    const rentMode =
      typeof h.rentMode === "string" && EXPENSE_INPUT_MODES.includes(h.rentMode as ExpenseInputMode)
        ? (h.rentMode as ExpenseInputMode)
        : "ESTIMATED";
    housing = {
      mode: mode as HousingMode,
      rentMode,
      actualMonthlyRentCents:
        parseNonNegativeCents(h.actualMonthlyRentCents, `${sideLabel}.housing.actualMonthlyRentCents`) ?? null,
      utilitiesIncludedInRent: h.utilitiesIncludedInRent === true,
      monthlyMortgagePaymentCents:
        parseNonNegativeCents(
          h.monthlyMortgagePaymentCents,
          `${sideLabel}.housing.monthlyMortgagePaymentCents`,
        ) ?? null,
      mortgageIncludesEscrowPiti: h.mortgageIncludesEscrowPiti === true,
      homeValueCents:
        parseNonNegativeCents(h.homeValueCents, `${sideLabel}.housing.homeValueCents`) ?? null,
      insuranceOverride: parseExpenseOverride(h.insuranceOverride, `${sideLabel}.housing.insuranceOverride`),
      hoaOverride: parseExpenseOverride(h.hoaOverride, `${sideLabel}.housing.hoaOverride`),
      maintenanceOverride: parseExpenseOverride(
        h.maintenanceOverride,
        `${sideLabel}.housing.maintenanceOverride`,
      ),
      propertyTaxOverride: parseExpenseOverride(
        h.propertyTaxOverride,
        `${sideLabel}.housing.propertyTaxOverride`,
      ),
    };
  }

  let expenseOverrides: LocationExpenseOverrides | undefined;
  if (obj.expenseOverrides !== undefined && obj.expenseOverrides !== null) {
    if (!allowProFields) {
      throw new AuthError("Custom expense overrides require Pro or Power.", 403);
    }
    if (typeof obj.expenseOverrides !== "object" || Array.isArray(obj.expenseOverrides)) {
      throw new AuthError(`${sideLabel}.expenseOverrides must be an object.`, 400);
    }
    const e = obj.expenseOverrides as Record<string, unknown>;
    expenseOverrides = {
      utilities: parseExpenseOverride(e.utilities, `${sideLabel}.expenseOverrides.utilities`),
      food: parseExpenseOverride(e.food, `${sideLabel}.expenseOverrides.food`),
      transportation: parseExpenseOverride(
        e.transportation,
        `${sideLabel}.expenseOverrides.transportation`,
      ),
      childcare: parseExpenseOverride(e.childcare, `${sideLabel}.expenseOverrides.childcare`),
      healthcare: parseExpenseOverride(e.healthcare, `${sideLabel}.expenseOverrides.healthcare`),
      other: parseExpenseOverride(e.other, `${sideLabel}.expenseOverrides.other`),
    };
  }

  return {
    stateCode,
    countyFips,
    countyName,
    zipCode,
    cityName,
    primaryAnnualW2Cents,
    spouseAnnualW2Cents: allowProFields ? spouseAnnualW2Cents : undefined,
    housing,
    expenseOverrides,
  };
}

/**
 * Shared server-side input validator & entitlement gate for Calculator #3
 * (`calculate` and `scenarios` API routes).
 */
export function parseSalaryLocationComparisonInput(
  body: unknown,
  allowProFields: boolean,
): SalaryLocationComparisonInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AuthError("Comparison input must be an object.", 400);
  }

  const payload = body as Record<string, unknown>;
  const taxYear = typeof payload.taxYear === "number" ? payload.taxYear : 2026;
  if (taxYear !== 2026) {
    throw new AuthError("Only taxYear 2026 is currently supported.", 400);
  }

  const filingStatusRaw = payload.filingStatus ?? "single";
  if (
    typeof filingStatusRaw !== "string" ||
    !FILING_STATUSES.includes(filingStatusRaw as FilingStatus)
  ) {
    throw new AuthError("Invalid filing status.", 400);
  }
  const filingStatus = filingStatusRaw as FilingStatus;

  const minimumAdults = filingStatus === "marriedFilingJointly" ? 2 : 1;
  const adults = allowProFields ? (payload.adults ?? minimumAdults) : undefined;
  const children = allowProFields ? (payload.children ?? 0) : undefined;
  if (allowProFields && (typeof adults !== "number" || !Number.isInteger(adults) || adults < minimumAdults || adults > 10)) {
    throw new AuthError(`Household adults must be a whole number from ${minimumAdults} to 10.`, 400);
  }
  if (allowProFields && (typeof children !== "number" || !Number.isInteger(children) || children < 0 || children > 12)) {
    throw new AuthError("Household children must be a whole number from 0 to 12.", 400);
  }
  if (allowProFields && payload.paidChildcareApplicable !== undefined && typeof payload.paidChildcareApplicable !== "boolean") {
    throw new AuthError("Paid childcare applicability must be a boolean.", 400);
  }
  const paidChildcareApplicable = allowProFields && payload.paidChildcareApplicable === true;
  if (paidChildcareApplicable && children === 0) {
    throw new AuthError("Paid childcare requires at least one child in the household.", 400);
  }
  const eligibilityRaw = payload.dependentCreditEligibility;
  let dependentCreditEligibility: "CONFIRMED_ELIGIBLE" | "CONFIRMED_NONE" | "UNKNOWN" | undefined;
  if (eligibilityRaw !== undefined && eligibilityRaw !== null) {
    if (
      eligibilityRaw !== "CONFIRMED_ELIGIBLE" &&
      eligibilityRaw !== "CONFIRMED_NONE" &&
      eligibilityRaw !== "UNKNOWN"
    ) {
      throw new AuthError("Invalid dependentCreditEligibility value.", 400);
    }
    dependentCreditEligibility = eligibilityRaw;
  }
  const qualifyingChildrenUnder17 =
    typeof payload.qualifyingChildrenUnder17 === "number" &&
    Number.isInteger(payload.qualifyingChildrenUnder17)
      ? Math.min(12, Math.max(0, payload.qualifyingChildrenUnder17))
      : undefined;
  const otherQualifyingDependents =
    typeof payload.otherQualifyingDependents === "number" &&
    Number.isInteger(payload.otherQualifyingDependents)
      ? Math.min(12, Math.max(0, payload.otherQualifyingDependents))
      : undefined;

  const locationA = parseSideInput(payload.locationA, "locationA", allowProFields);
  const locationB = parseSideInput(payload.locationB, "locationB", allowProFields);
  if (filingStatus !== "marriedFilingJointly" && ((locationA.spouseAnnualW2Cents ?? 0) > 0 || (locationB.spouseAnnualW2Cents ?? 0) > 0)) {
    throw new AuthError("Spouse income requires Married Filing Jointly.", 400);
  }
  return {
    taxYear,
    filingStatus,
    adults: typeof adults === "number" ? adults : undefined,
    children: typeof children === "number" ? children : undefined,
    paidChildcareApplicable,
    ...(dependentCreditEligibility ? { dependentCreditEligibility } : {}),
    ...(qualifyingChildrenUnder17 !== undefined ? { qualifyingChildrenUnder17 } : {}),
    ...(otherQualifyingDependents !== undefined ? { otherQualifyingDependents } : {}),
    locationA,
    locationB,
  };
}
