import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { US_STATE_AND_DC_CODES } from "@/lib/finance/taxEngine2026/contracts";
import {
  hasConfirmedNoEmployeeStatePayrollTax,
  hasConfirmedNoLocalEmployeePayrollTax,
  hasConfirmedNoLocalIncomeTax,
} from "@/lib/finance/taxEngine2026/jurisdictionApplicability";
import type { TaxComponentAvailability } from "./types";

export type WageTaxJurisdictionAvailability = Readonly<{
  stateIncomeTax: TaxComponentAvailability;
  stateEmployeePayrollTax: TaxComponentAvailability;
  localIncomeTax: TaxComponentAvailability;
  localEmployeePayrollTax: TaxComponentAvailability;
  stateEmployeePayrollTaxRateBasisPoints: number | null;
  stateEmployeePayrollTaxWageBaseCents: MoneyCents | null;
}>;

const STATE_TAX_UNAVAILABLE = "State income-tax estimate unavailable. The selected 2026 scenario is not currently authorized for runtime calculation, and IMMIFIN has not assumed a zero state tax.";
const STATE_PAYROLL_UNAVAILABLE = "Employee-paid state payroll-tax estimate unavailable. The calculator does not have an authorized, fact-complete rule for the selected 2026 scenario and has not assumed a zero state payroll tax.";
const LOCAL_INCOME_TAX_UNAVAILABLE = "Local income-tax estimate unavailable. The calculator does not have authorized coverage for the selected location and has not assumed zero local income tax.";
const LOCAL_EMPLOYEE_PAYROLL_TAX_UNAVAILABLE = "Local employee payroll-tax estimate unavailable. The calculator does not have authorized coverage for the selected location and has not assumed zero local employee payroll tax.";
const NO_STATE_PAYROLL_SOURCE = "IMMIFIN 2026 Statutory Verification — No Mandatory Employee-Paid State Payroll Tax";
const NO_STATE_PAYROLL_MESSAGE = "No mandatory employee-paid state payroll tax applies in this state.";
const NO_LOCAL_INCOME_SOURCE = "IMMIFIN 2026 Statutory Verification — No Sub-State Individual Wage Income Tax";
const NO_LOCAL_INCOME_MESSAGE = "No local individual wage income tax applies in this jurisdiction.";
const NO_LOCAL_PAYROLL_SOURCE = "IMMIFIN 2026 Statutory Verification — No Mandatory Local Employee-Paid Payroll Tax";
const NO_LOCAL_PAYROLL_MESSAGE = "No mandatory local employee-paid payroll tax applies in this jurisdiction.";
const CALIFORNIA_SDI_SOURCE = "California EDD, 2026 Contribution Rates and Benefit Amounts: employee SDI/PFL contribution rate is 1.3%; no taxable wage ceiling. https://edd.ca.gov/en/disability/Contribution_Rates_and_Benefit_Amounts/";
const CALIFORNIA_PIT_SOURCE = "California EDD, 2026 Rates and Withholding: PIT withholding depends on the employee's DE 4 and withholding schedules. https://edd.ca.gov/en/Payroll_Taxes/rates_and_withholding/";
const UNAVAILABLE = (source: string, message: string): TaxComponentAvailability => ({ availability: "UNAVAILABLE", source, message });
const NOT_APPLICABLE = (source: string, message: string): TaxComponentAvailability => ({ availability: "NOT_APPLICABLE", source, message });

/** Pending-review definitions are not runtime-authorized and must never become zero by omission. */
export function getWageTaxJurisdictionAvailability(code: string): WageTaxJurisdictionAvailability {
  const normalized = code.trim().toUpperCase();
  if (normalized === "CA") {
    return {
      stateIncomeTax: UNAVAILABLE(CALIFORNIA_PIT_SOURCE, "California PIT withholding depends on DE 4 elections and state withholding schedules that this calculator does not collect."),
      stateEmployeePayrollTax: { availability: "VERIFIED", source: CALIFORNIA_SDI_SOURCE, message: "California SDI/PFL is included at the verified 2026 employee rate." },
      localIncomeTax: UNAVAILABLE("Relevant California local tax authority", LOCAL_INCOME_TAX_UNAVAILABLE),
      localEmployeePayrollTax: UNAVAILABLE("Relevant California local payroll-tax authority", LOCAL_EMPLOYEE_PAYROLL_TAX_UNAVAILABLE),
      stateEmployeePayrollTaxRateBasisPoints: 130,
      stateEmployeePayrollTaxWageBaseCents: null,
    };
  }
  const state = (US_STATE_AND_DC_CODES as readonly string[]).includes(normalized) ? normalized : "the selected jurisdiction";
  const stateEmployeePayrollTax = hasConfirmedNoEmployeeStatePayrollTax(normalized)
    ? NOT_APPLICABLE(NO_STATE_PAYROLL_SOURCE, NO_STATE_PAYROLL_MESSAGE)
    : UNAVAILABLE("Relevant state workforce or tax authority", `${STATE_PAYROLL_UNAVAILABLE} Selected jurisdiction: ${state}.`);
  const localIncomeTax = hasConfirmedNoLocalIncomeTax(normalized)
    ? NOT_APPLICABLE(NO_LOCAL_INCOME_SOURCE, NO_LOCAL_INCOME_MESSAGE)
    : UNAVAILABLE("Relevant city, county, school-district, or other local income-tax authority", LOCAL_INCOME_TAX_UNAVAILABLE);
  const localEmployeePayrollTax = hasConfirmedNoLocalEmployeePayrollTax(normalized)
    ? NOT_APPLICABLE(NO_LOCAL_PAYROLL_SOURCE, NO_LOCAL_PAYROLL_MESSAGE)
    : UNAVAILABLE("Relevant city, county, school-district, or other local payroll-tax authority", LOCAL_EMPLOYEE_PAYROLL_TAX_UNAVAILABLE);
  return {
    stateIncomeTax: UNAVAILABLE("Relevant state government tax authority", `${STATE_TAX_UNAVAILABLE} Selected jurisdiction: ${state}.`),
    stateEmployeePayrollTax,
    localIncomeTax,
    localEmployeePayrollTax,
    stateEmployeePayrollTaxRateBasisPoints: null,
    stateEmployeePayrollTaxWageBaseCents: null,
  };
}

const JURISDICTION_LABELS: Readonly<Record<(typeof US_STATE_AND_DC_CODES)[number], string>> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

/** All 50 states plus DC are selectable independently from coverage completeness. */
export const SUPPORTED_WAGE_TAX_JURISDICTIONS = US_STATE_AND_DC_CODES.map((code) => ({ code, label: JURISDICTION_LABELS[code] })) as readonly Readonly<{ code: (typeof US_STATE_AND_DC_CODES)[number]; label: string }>[];

/** Resolves a US state or DC code to its canonical display name using the jurisdiction catalog. */
export function getJurisdictionLabel(code: string): string {
  const normalized = code.trim().toUpperCase();
  return (JURISDICTION_LABELS as Readonly<Record<string, string>>)[normalized] ?? (normalized || code);
}