import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { FILING_STATUSES } from "@/lib/finance/takeHomePay/types";
import { TAX_ENGINE_2026_YEAR, US_STATE_AND_DC_CODES, type NationwideTaxEngine2026Ruleset, type StateOrDistrictCode, type TaxEngine2026Input } from "./contracts";

export type TaxEngine2026ValidationIssue = Readonly<{ path: string; message: string }>;
export type TaxEngine2026ValidationResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: readonly TaxEngine2026ValidationIssue[] };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isStateCode = (value: unknown): value is StateOrDistrictCode => typeof value === "string" && (US_STATE_AND_DC_CODES as readonly string[]).includes(value);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isSafeNonNegativeCents = (value: unknown): value is MoneyCents => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isRate = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 10_000;

function sourceIsValid(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return ["authority", "title", "citation", "version"].every((key) => typeof value[key] === "string" && value[key].trim() !== "")
    && ["url", "publishedDate", "accessedDate"].every((key) => value[key] === null || typeof value[key] === "string");
}

function validateBrackets(value: unknown, path: string, errors: TaxEngine2026ValidationIssue[]): void {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push({ path, message: "Must contain at least one bracket." });
    return;
  }
  let previous = -1;
  value.forEach((bracket, index) => {
    const bracketPath = `${path}[${index}]`;
    if (!isRecord(bracket) || !isRate(bracket.rateBasisPoints) || !(bracket.upToCents === null || isSafeNonNegativeCents(bracket.upToCents)) || !(bracket.baseTaxCents === undefined || isSafeNonNegativeCents(bracket.baseTaxCents))) {
      errors.push({ path: bracketPath, message: "Bracket must contain a valid rate and non-negative upper bound or null." });
      return;
    }
    if (bracket.upToCents === null) {
      if (index !== value.length - 1) errors.push({ path: `${bracketPath}.upToCents`, message: "The open-ended bracket must be last." });
    } else if (bracket.upToCents <= previous) {
      errors.push({ path: `${bracketPath}.upToCents`, message: "Bracket limits must be strictly increasing." });
    } else previous = bracket.upToCents;
  });
  if (isRecord(value[value.length - 1]) && value[value.length - 1].upToCents !== null) errors.push({ path, message: "The final bracket must be open-ended." });
}

/** Validates a future nationwide ruleset without publishing or calculating any tax. */
export function validateNationwideTaxEngine2026Ruleset(value: unknown): TaxEngine2026ValidationResult<NationwideTaxEngine2026Ruleset> {
  const errors: TaxEngine2026ValidationIssue[] = [];
  if (!isRecord(value)) return { ok: false, errors: [{ path: "$", message: "Ruleset must be an object." }] };
  if (value.taxYear !== TAX_ENGINE_2026_YEAR) errors.push({ path: "$.taxYear", message: "Tax year must be 2026." });
  if (!["id", "version"].every((key) => typeof value[key] === "string" && (value[key] as string).trim() !== "")) errors.push({ path: "$", message: "Ruleset id and version are required." });
  if (!["effectiveStart", "effectiveEnd"].every((key) => typeof value[key] === "string" && ISO_DATE.test(value[key] as string))) errors.push({ path: "$", message: "Effective dates must be ISO dates." });
  if (!Array.isArray(value.sources) || value.sources.length === 0 || !value.sources.every(sourceIsValid)) errors.push({ path: "$.sources", message: "At least one valid official source is required." });
  if (!Array.isArray(value.stateWageIncomeTaxRules)) {
    errors.push({ path: "$.stateWageIncomeTaxRules", message: "Must be an array." });
  } else {
    const seen = new Set<string>();
    value.stateWageIncomeTaxRules.forEach((rule, index) => {
      const path = `$.stateWageIncomeTaxRules[${index}]`;
      if (!isRecord(rule) || !isStateCode(rule.stateCode)) { errors.push({ path, message: "A supported state or DC code is required." }); return; }
      if (seen.has(rule.stateCode)) errors.push({ path: `${path}.stateCode`, message: "State rules must be unique." });
      seen.add(rule.stateCode);
      if (!sourceIsValid(rule.source)) errors.push({ path: `${path}.source`, message: "A valid official source is required." });
      if (!Array.isArray(rule.requiredFacts) || !Array.isArray(rule.adjustments) || !Array.isArray(rule.credits)) errors.push({ path, message: "requiredFacts, adjustments, and credits must be arrays." });
      if (rule.calculationScope !== "household" && rule.calculationScope !== "perEarner") errors.push({ path: `${path}.calculationScope`, message: "Must be household or perEarner." });
      switch (rule.model) {
        case "none":
          if (!["VERIFIED", "PREVIOUSLY_VERIFIED", "NOT_APPLICABLE"].includes(rule.availability as string)) errors.push({ path: `${path}.availability`, message: "No-tax rules require verified, previously verified, or not-applicable coverage." });
          break;
        case "flat":
          if (!["VERIFIED", "PREVIOUSLY_VERIFIED"].includes(rule.availability as string) || !isRate(rule.rateBasisPoints)) errors.push({ path, message: "Flat rules require verified coverage and a rate from 0 through 10000 basis points." });
          break;
        case "progressive":
          if (!["VERIFIED", "PREVIOUSLY_VERIFIED"].includes(rule.availability as string) || !isRecord(rule.bracketsByStatus)) { errors.push({ path, message: "Progressive rules require verified coverage and brackets by filing status." }); break; }
          const bracketsByStatus = rule.bracketsByStatus as Record<string, unknown>;
          const statuses = Object.keys(bracketsByStatus);
          if (statuses.length === 0 || statuses.some((status) => !(FILING_STATUSES as readonly string[]).includes(status))) errors.push({ path: `${path}.bracketsByStatus`, message: "Brackets must use supported filing statuses." });
          statuses.forEach((status) => validateBrackets(bracketsByStatus[status], `${path}.bracketsByStatus.${status}`, errors));
          break;
        case "requiresAdditionalInputs":
        case "unavailable":
          if (rule.availability !== "UNAVAILABLE" || typeof rule.unavailableReason !== "string" || rule.unavailableReason.trim() === "") errors.push({ path, message: "Unavailable models require UNAVAILABLE coverage and a reason." });
          break;
        default:
          errors.push({ path: `${path}.model`, message: "Unsupported state income-tax model." });
      }
    });
  }
  if (!Array.isArray(value.employeeStatePayrollTaxRules)) errors.push({ path: "$.employeeStatePayrollTaxRules", message: "Must be an array." });
  if (!isRecord(value.localTaxCoverageByState)) errors.push({ path: "$.localTaxCoverageByState", message: "Must be an object." });
  return errors.length ? { ok: false, errors } : { ok: true, value: value as unknown as NationwideTaxEngine2026Ruleset };
}

/** Rejects missing declared facts rather than assuming an unsupported fact value. */
export function validateRequiredTaxEngineInputs(input: TaxEngine2026Input, requiredFacts: readonly { readonly key: string; readonly scope: "household" | "earner" | "geography" }[]): TaxEngine2026ValidationResult<TaxEngine2026Input> {
  const errors: TaxEngine2026ValidationIssue[] = [];
  if (input.taxYear !== TAX_ENGINE_2026_YEAR) errors.push({ path: "$.taxYear", message: "Only tax year 2026 is supported." });
  if (input.earners.length === 0) errors.push({ path: "$.earners", message: "At least one W-2 earner is required." });
  input.earners.forEach((earner, index) => { if (!isSafeNonNegativeCents(earner.annualW2WagesCents)) errors.push({ path: `$.earners[${index}].annualW2WagesCents`, message: "Annual W-2 wages must be non-negative safe integer cents." }); });
  requiredFacts.forEach((fact) => {
    if (fact.scope === "household" && input.householdStateSpecificFacts?.[fact.key] === undefined) errors.push({ path: `$.householdStateSpecificFacts.${fact.key}`, message: "Required state-specific fact is missing." });
    if (fact.scope === "geography" && (input.geography as Record<string, unknown>)[fact.key] === undefined) errors.push({ path: `$.geography.${fact.key}`, message: "Required geographic fact is missing." });
    if (fact.scope === "earner") input.earners.forEach((earner, index) => { if (earner.stateSpecificFacts?.[fact.key] === undefined) errors.push({ path: `$.earners[${index}].stateSpecificFacts.${fact.key}`, message: "Required earner state-specific fact is missing." }); });
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: input };
}