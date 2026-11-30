import { addCents, scaleCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
import type { EmployeeStatePayrollTaxRule, TaxComponentCoverageEvidence, TaxComponentResult, TaxEngine2026Input } from "./contracts";
import { determineCoverageEligibility } from "./evidence";
import { validateRequiredTaxEngineInputs } from "./validate";

const ZERO = 0 as MoneyCents;
function valueOrThrow(result: ReturnType<typeof addCents> | ReturnType<typeof scaleCents>): MoneyCents {
  if (result.status !== "ok") throw new Error("State payroll-tax evaluation exceeded the supported money range.");
  return result.value;
}
function unavailable(rule: EmployeeStatePayrollTaxRule, reason: string, evidence: TaxComponentCoverageEvidence | null): TaxComponentResult {
  return { id: "stateEmployeePayrollTax", availability: "UNAVAILABLE", annualCents: null, requiredForCompleteTotals: true, missingReason: reason, source: rule.source, coverageEvidence: evidence };
}

/** Evaluates employee-paid contributions only; employer-paid taxes are explicitly excluded. */
export function evaluateEmployeeStatePayrollTax(rule: EmployeeStatePayrollTaxRule, input: TaxEngine2026Input, coverageEvidence?: TaxComponentCoverageEvidence | null): TaxComponentResult {
  const facts = validateRequiredTaxEngineInputs(input, rule.requiredFacts);
  const evidence = coverageEvidence ?? { ruleAppliesToTaxYear: true, requiredFactsAvailable: facts.ok, previouslyVerifiedRetentionPolicy: null };
  if (!facts.ok) return unavailable(rule, facts.errors.map((error) => error.message).join(" "), evidence);
  const eligibility = determineCoverageEligibility(rule.availability, evidence);
  if (!eligibility.eligible && rule.availability !== "NOT_APPLICABLE") return unavailable(rule, eligibility.reason ?? rule.unavailableReason ?? "State payroll-tax coverage is unavailable.", evidence);
  if (rule.availability === "NOT_APPLICABLE") return { id: "stateEmployeePayrollTax", availability: "NOT_APPLICABLE", annualCents: null, requiredForCompleteTotals: true, missingReason: null, source: rule.source, coverageEvidence: evidence };
  if (!rule.employeePaid) return unavailable(rule, "The supplied rule is not explicitly employee-paid and cannot be deducted from take-home pay.", evidence);
  if (rule.rateBasisPoints === null || !Number.isSafeInteger(rule.rateBasisPoints) || rule.rateBasisPoints < 0 || rule.rateBasisPoints > 10_000) return unavailable(rule, rule.unavailableReason ?? "A valid employee payroll-tax rate is unavailable.", evidence);
  if (rule.wageBaseCents !== null && (!Number.isSafeInteger(rule.wageBaseCents) || rule.wageBaseCents < 0)) return unavailable(rule, "The employee payroll-tax wage base is invalid.", evidence);
  const wageGroups = rule.calculationScope === "perEarner" ? input.earners.map((earner) => earner.annualW2WagesCents) : [input.earners.reduce((total, earner) => valueOrThrow(addCents(total, earner.annualW2WagesCents)), ZERO)];
  const annualCents = wageGroups.reduce((total, wages) => {
    const taxable = rule.wageBaseCents === null ? wages : Math.min(wages, rule.wageBaseCents) as MoneyCents;
    return valueOrThrow(addCents(total, valueOrThrow(scaleCents(taxable, (rule.rateBasisPoints! / 10_000).toFixed(4), "state-payroll-tax-rate"))));
  }, ZERO);
  return { id: "stateEmployeePayrollTax", availability: rule.availability, annualCents, requiredForCompleteTotals: true, missingReason: null, source: rule.source, coverageEvidence: evidence };
}