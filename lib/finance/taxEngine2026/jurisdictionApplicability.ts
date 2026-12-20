import { US_STATE_AND_DC_CODES, type StateOrDistrictCode } from "./contracts";

const VALID_STATE_CODES = new Set<string>(US_STATE_AND_DC_CODES);

function normalizeStateCode(code: string): StateOrDistrictCode | null {
  const normalized = code.trim().toUpperCase();
  return VALID_STATE_CODES.has(normalized) ? (normalized as StateOrDistrictCode) : null;
}

/**
 * 34 U.S. states confirmed to have NO mandatory employee-paid state payroll
 * tax (no employee-paid SUI, SDI, PFML, or LTC payroll deduction).
 *
 * The remaining 17 jurisdictions (AK, CA, CO, CT, DC, DE, HI, MA, MD, ME, MN,
 * NJ, NY, OR, PA, RI, WA) levy mandatory employee-paid state payroll programs
 * and remain governed by verified program rules (e.g., CA SDI/PFL) or
 * fail-closed UNAVAILABLE.
 */
export const CONFIRMED_NO_EMPLOYEE_STATE_PAYROLL_STATE_LIST: readonly StateOrDistrictCode[] = Object.freeze([
  "AL", "AR", "AZ", "FL", "GA", "IA", "ID", "IL", "IN", "KS",
  "KY", "LA", "MI", "MO", "MS", "MT", "NC", "ND", "NE", "NH",
  "NM", "NV", "OH", "OK", "SC", "SD", "TN", "TX", "UT", "VA",
  "VT", "WI", "WV", "WY",
]);

export const CONFIRMED_NO_EMPLOYEE_STATE_PAYROLL_STATES: ReadonlySet<string> = new Set<string>(
  CONFIRMED_NO_EMPLOYEE_STATE_PAYROLL_STATE_LIST,
);

/**
 * 34 U.S. jurisdictions (33 states + DC) confirmed to have NO sub-state local
 * individual wage/earned-income tax.
 *
 * The remaining 17 states (AL, CA, CO, DE, IA, IN, KS, KY, MD, MI, MO, NJ, NY,
 * OH, OR, PA, WV) have local income, wage, occupational, school-district, or
 * regional payroll taxes and remain fail-closed UNAVAILABLE unless evaluated
 * by a verified local schedule.
 */
export const CONFIRMED_NO_LOCAL_INCOME_TAX_JURISDICTIONS: readonly StateOrDistrictCode[] = Object.freeze([
  "AK", "AZ", "AR", "CT", "DC", "FL", "GA", "HI", "ID", "IL",
  "LA", "ME", "MA", "MN", "MS", "MT", "NE", "NV", "NH", "NM",
  "NC", "ND", "OK", "RI", "SC", "SD", "TN", "TX", "UT", "VT",
  "VA", "WA", "WI", "WY",
]);

export const CONFIRMED_NO_LOCAL_INCOME_TAX_SET: ReadonlySet<string> = new Set<string>(
  CONFIRMED_NO_LOCAL_INCOME_TAX_JURISDICTIONS,
);

/**
 * 34 U.S. jurisdictions (33 states + DC) confirmed to have NO mandatory
 * employee-paid local payroll or local occupational privilege tax on W-2 wages.
 *
 * The remaining 17 states (AL, CA, CO, DE, IA, IN, KS, KY, MD, MI, MO, NJ, NY,
 * OH, OR, PA, WV) remain fail-closed UNAVAILABLE unless explicitly modeled.
 */
export const CONFIRMED_NO_LOCAL_EMPLOYEE_PAYROLL_TAX_JURISDICTIONS: readonly StateOrDistrictCode[] = Object.freeze([
  "AK", "AZ", "AR", "CT", "DC", "FL", "GA", "HI", "ID", "IL",
  "LA", "ME", "MA", "MN", "MS", "MT", "NE", "NV", "NH", "NM",
  "NC", "ND", "OK", "RI", "SC", "SD", "TN", "TX", "UT", "VT",
  "VA", "WA", "WI", "WY",
]);

export const CONFIRMED_NO_LOCAL_EMPLOYEE_PAYROLL_TAX_SET: ReadonlySet<string> = new Set<string>(
  CONFIRMED_NO_LOCAL_EMPLOYEE_PAYROLL_TAX_JURISDICTIONS,
);

export function hasConfirmedNoEmployeeStatePayrollTax(stateCode: string): boolean {
  const normalized = normalizeStateCode(stateCode);
  return normalized !== null && CONFIRMED_NO_EMPLOYEE_STATE_PAYROLL_STATES.has(normalized);
}

export function hasConfirmedNoLocalIncomeTax(stateCode: string): boolean {
  const normalized = normalizeStateCode(stateCode);
  return normalized !== null && CONFIRMED_NO_LOCAL_INCOME_TAX_SET.has(normalized);
}

export function hasConfirmedNoLocalEmployeePayrollTax(stateCode: string): boolean {
  const normalized = normalizeStateCode(stateCode);
  return normalized !== null && CONFIRMED_NO_LOCAL_EMPLOYEE_PAYROLL_TAX_SET.has(normalized);
}
