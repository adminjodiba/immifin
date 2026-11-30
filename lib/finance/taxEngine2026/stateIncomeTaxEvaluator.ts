import { addCents, scaleCents, subtractCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
import type { StateWageIncomeTaxRule, SupportedTaxAdjustment, SupportedTaxCredit, TaxComponentCoverageEvidence, TaxComponentResult, TaxEngine2026Input, TaxEngineW2Earner, TaxRateBracket } from "./contracts";
import { determineCoverageEligibility } from "./evidence";
import { validateRequiredTaxEngineInputs } from "./validate";

export type StateIncomeTaxEvaluation = TaxComponentResult & Readonly<{
  taxableIncomeCents: MoneyCents | null;
  grossTaxCents: MoneyCents | null;
  creditCents: MoneyCents | null;
}>;

const ZERO = 0 as MoneyCents;
const asCents = (value: number): MoneyCents => value as MoneyCents;
function valueOrThrow(result: ReturnType<typeof addCents> | ReturnType<typeof subtractCents> | ReturnType<typeof scaleCents>): MoneyCents {
  if (result.status !== "ok") throw new Error("State income-tax evaluation exceeded the supported money range.");
  return result.value;
}
function unavailable(rule: StateWageIncomeTaxRule, reason: string, evidence: TaxComponentCoverageEvidence | null): StateIncomeTaxEvaluation {
  return { id: "stateIncomeTax", availability: "UNAVAILABLE", annualCents: null, requiredForCompleteTotals: true, missingReason: reason, source: rule.source, coverageEvidence: evidence, taxableIncomeCents: null, grossTaxCents: null, creditCents: null };
}
function sumCents(amounts: readonly MoneyCents[]): MoneyCents {
  return amounts.reduce((total, amount) => valueOrThrow(addCents(total, amount)), ZERO);
}
function percentage(amount: MoneyCents, basisPoints: number): MoneyCents {
  return valueOrThrow(scaleCents(amount, (basisPoints / 10_000).toFixed(4), "state-income-tax-rate"));
}
function progressiveTax(taxableIncomeCents: MoneyCents, brackets: readonly TaxRateBracket[] | undefined): MoneyCents | null {
  if (!brackets || brackets.length === 0 || brackets[brackets.length - 1]?.upToCents !== null) return null;
  let lower = ZERO;
  let remaining = taxableIncomeCents;
  let total = ZERO;
  for (const bracket of brackets) {
    if (!Number.isSafeInteger(bracket.rateBasisPoints) || bracket.rateBasisPoints < 0 || bracket.rateBasisPoints > 10_000) return null;
    if (bracket.upToCents !== null && (bracket.upToCents <= lower || !Number.isSafeInteger(bracket.upToCents))) return null;
    if (bracket.baseTaxCents !== undefined && (!Number.isSafeInteger(bracket.baseTaxCents) || bracket.baseTaxCents < 0)) return null;
    const span = bracket.upToCents === null ? remaining : asCents(Math.max(0, bracket.upToCents - lower));
    const taxed = asCents(Math.min(remaining, span));
    if (taxed > ZERO && bracket.baseTaxCents !== undefined) return valueOrThrow(addCents(bracket.baseTaxCents, percentage(asCents(Math.max(0, taxableIncomeCents - lower)), bracket.rateBasisPoints)));
    total = valueOrThrow(addCents(total, percentage(taxed, bracket.rateBasisPoints)));
    remaining = valueOrThrow(subtractCents(remaining, taxed));
    if (bracket.upToCents !== null) lower = bracket.upToCents;
  }
  return total;
}
function selectedAmounts(selected: readonly SupportedTaxAdjustment[] | readonly SupportedTaxCredit[] | undefined, supportedIds: readonly string[]): { readonly amounts: readonly MoneyCents[]; readonly error: string | null } {
  const values = selected ?? [];
  for (const item of values) {
    if (!supportedIds.includes(item.id)) return { amounts: [], error: `Unsupported state tax item '${item.id}' was supplied.` };
    if (!Number.isSafeInteger(item.amountCents) || item.amountCents < 0) return { amounts: [], error: `State tax item '${item.id}' must have a non-negative safe-integer cent amount.` };
  }
  return { amounts: values.map((item) => item.amountCents), error: null };
}
function taxableIncome(wages: MoneyCents, deductions: readonly MoneyCents[], exemptions: readonly MoneyCents[], explicitTaxableIncome: MoneyCents | undefined): MoneyCents {
  if (explicitTaxableIncome !== undefined) return explicitTaxableIncome;
  const reductions = sumCents([...deductions, ...exemptions]);
  return asCents(Math.max(0, wages - reductions));
}
function evidenceFor(rule: StateWageIncomeTaxRule, factsAvailable: boolean, evidence: TaxComponentCoverageEvidence | null | undefined): TaxComponentCoverageEvidence {
  return evidence ?? { ruleAppliesToTaxYear: true, requiredFactsAvailable: factsAvailable, previouslyVerifiedRetentionPolicy: null };
}

/** Pure evaluator: only supplied rule values are used; no state tax data is embedded. */
export function evaluateStateWageIncomeTax(rule: StateWageIncomeTaxRule, input: TaxEngine2026Input, coverageEvidence?: TaxComponentCoverageEvidence | null): StateIncomeTaxEvaluation {
  const factValidation = validateRequiredTaxEngineInputs(input, rule.requiredFacts);
  const evidence = evidenceFor(rule, factValidation.ok, coverageEvidence);
  if (!factValidation.ok) return unavailable(rule, factValidation.errors.map((error) => error.message).join(" "), evidence);
  if (rule.supportedHouseholdFact) {
    const value = input.householdStateSpecificFacts?.[rule.supportedHouseholdFact.key];
    if (typeof value !== "string" || !rule.supportedHouseholdFact.values.includes(value)) return unavailable(rule, `Required supported scenario fact '${rule.supportedHouseholdFact.key}' must be one of: ${rule.supportedHouseholdFact.values.join(", ")}.`, evidence);
  }
  const eligibility = determineCoverageEligibility(rule.availability, evidence);
  if (!eligibility.eligible && rule.availability !== "NOT_APPLICABLE") return unavailable(rule, eligibility.reason ?? "State income-tax coverage is unavailable.", evidence);
  if (rule.model === "requiresAdditionalInputs" || rule.model === "unavailable") return unavailable(rule, rule.unavailableReason, evidence);
  if (rule.model === "none") return { id: "stateIncomeTax", availability: "NOT_APPLICABLE", annualCents: null, requiredForCompleteTotals: true, missingReason: null, source: rule.source, coverageEvidence: evidence, taxableIncomeCents: null, grossTaxCents: null, creditCents: null };

  const deductions = selectedAmounts(input.deductions, rule.adjustments.filter((adjustment) => adjustment.kind === "deduction").map((adjustment) => adjustment.id));
  const exemptions = selectedAmounts(input.exemptions, rule.adjustments.filter((adjustment) => adjustment.kind === "exemption").map((adjustment) => adjustment.id));
  const credits = selectedAmounts(input.credits, rule.credits.map((credit) => credit.id));
  const selectionError = deductions.error ?? exemptions.error ?? credits.error;
  if (selectionError) return unavailable(rule, selectionError, evidence);
  const explicitTaxableIncome = rule.taxableIncomeFactKey === undefined ? undefined : input.householdStateSpecificFacts?.[rule.taxableIncomeFactKey];
  if (rule.taxableIncomeFactKey !== undefined && (!Number.isSafeInteger(explicitTaxableIncome) || (explicitTaxableIncome as number) < 0)) return unavailable(rule, `Required taxable-income fact '${rule.taxableIncomeFactKey}' is missing or invalid.`, evidence);
  const groups: readonly (readonly TaxEngineW2Earner[])[] = rule.calculationScope === "household" ? [input.earners] : input.earners.map((earner) => [earner]);
  let annualTax = ZERO;
  let annualTaxable = ZERO;
  let annualGross = ZERO;
  let annualCredits = ZERO;
  for (const earners of groups) {
    const wages = sumCents(earners.map((earner) => earner.annualW2WagesCents));
    const taxable = taxableIncome(wages, deductions.amounts, exemptions.amounts, explicitTaxableIncome as MoneyCents | undefined);
    const gross = rule.model === "flat" ? percentage(taxable, rule.rateBasisPoints) : progressiveTax(taxable, rule.bracketsByStatus[input.filingStatus]);
    if (gross === null) return unavailable(rule, `No valid progressive bracket schedule is available for filing status '${input.filingStatus}'.`, evidence);
    const credit = asCents(Math.min(gross, sumCents(credits.amounts)));
    annualTax = valueOrThrow(addCents(annualTax, valueOrThrow(subtractCents(gross, credit))));
    annualTaxable = valueOrThrow(addCents(annualTaxable, taxable));
    annualGross = valueOrThrow(addCents(annualGross, gross));
    annualCredits = valueOrThrow(addCents(annualCredits, credit));
  }
  return { id: "stateIncomeTax", availability: rule.availability, annualCents: annualTax, requiredForCompleteTotals: true, missingReason: null, source: rule.source, coverageEvidence: evidence, taxableIncomeCents: annualTaxable, grossTaxCents: annualGross, creditCents: annualCredits };
}