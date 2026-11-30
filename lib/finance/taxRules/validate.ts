import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { FILING_STATUSES, type FilingStatus } from "@/lib/finance/takeHomePay/types";
import {
  TAX_RULESET_KEY_US_W2_INCOME_PAYROLL,
  TAX_RULESET_SCHEMA_VERSION,
  type CanonicalTaxRuleset,
  type OfficialSourceReference,
  type SupportedStateWageTaxTreatment,
  type TaxRateBracket,
  type TaxRulesetValidationIssue,
  type TaxRulesetValidationResult,
} from "./types";

const MAX_TAX_YEAR = 9999;
const MAX_RATE_BASIS_POINTS = 10_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const VERSION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const RULESET_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const STATE_CODE = /^[A-Z]{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function onlyExpectedKeys(value: Record<string, unknown>, expected: readonly string[], path: string, errors: TaxRulesetValidationIssue[]): void {
  for (const key of Object.keys(value)) {
    if (!expected.includes(key)) errors.push({ path: `${path}.${key}`, message: "Unsupported field." });
  }
  for (const key of expected) {
    if (!(key in value)) errors.push({ path: `${path}.${key}`, message: "Required field is missing." });
  }
}

function stringValue(value: unknown, path: string, errors: TaxRulesetValidationIssue[], nullable = false, pattern?: RegExp): string | null {
  if (value === null && nullable) return null;
  if (typeof value !== "string" || value.trim() === "") {
    errors.push({ path, message: nullable ? "Must be a non-empty string or null." : "Must be a non-empty string." });
    return null;
  }
  if (value !== value.trim()) errors.push({ path, message: "Must not include leading or trailing whitespace." });
  if (pattern && !pattern.test(value)) errors.push({ path, message: "Has an invalid format." });
  return value;
}

function dateValue(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): string | null {
  const date = stringValue(value, path, errors, false, ISO_DATE);
  if (!date) return null;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) errors.push({ path, message: "Must be a real ISO calendar date." });
  return date;
}

function moneyCents(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): MoneyCents | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    errors.push({ path, message: "Must be a non-negative safe integer amount in cents." });
    return null;
  }
  return value as MoneyCents;
}

function basisPoints(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > MAX_RATE_BASIS_POINTS) {
    errors.push({ path, message: `Must be an integer rate from 0 through ${MAX_RATE_BASIS_POINTS} basis points.` });
    return null;
  }
  return value;
}

function parseSource(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): OfficialSourceReference | null {
  if (!isRecord(value)) {
    errors.push({ path, message: "Must be an object." });
    return null;
  }
  onlyExpectedKeys(value, ["authority", "title", "citation", "url", "publishedDate", "notes"], path, errors);
  const authority = stringValue(value.authority, `${path}.authority`, errors);
  const title = stringValue(value.title, `${path}.title`, errors);
  const citation = stringValue(value.citation, `${path}.citation`, errors);
  const url = stringValue(value.url, `${path}.url`, errors, true);
  const publishedDate = value.publishedDate === null ? null : dateValue(value.publishedDate, `${path}.publishedDate`, errors);
  const notes = stringValue(value.notes, `${path}.notes`, errors, true);
  return authority && title && citation ? { authority, title, citation, url, publishedDate, notes } : null;
}

function parseSources(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): OfficialSourceReference[] {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push({ path, message: "At least one official source reference is required." });
    return [];
  }
  return value.flatMap((source, index) => {
    const parsed = parseSource(source, `${path}[${index}]`, errors);
    return parsed ? [parsed] : [];
  });
}

function parseStatusMoney(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): Record<FilingStatus, MoneyCents> {
  if (!isRecord(value)) {
    errors.push({ path, message: "Must be an object keyed by every filing status." });
    return {} as Record<FilingStatus, MoneyCents>;
  }
  onlyExpectedKeys(value, FILING_STATUSES, path, errors);
  return Object.fromEntries(FILING_STATUSES.map((status) => [status, moneyCents(value[status], `${path}.${status}`, errors) ?? 0])) as Record<FilingStatus, MoneyCents>;
}

function parseBrackets(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): TaxRateBracket[] {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push({ path, message: "At least one bracket is required." });
    return [];
  }
  let previousCeiling: MoneyCents | null = null;
  let openEndedCount = 0;
  const brackets: TaxRateBracket[] = [];
  value.forEach((bracket, index) => {
    const bracketPath = `${path}[${index}]`;
    if (!isRecord(bracket)) {
      errors.push({ path: bracketPath, message: "Must be an object." });
      return;
    }
    onlyExpectedKeys(bracket, ["upToCents", "rateBasisPoints"], bracketPath, errors);
    const upToCents = bracket.upToCents === null ? null : moneyCents(bracket.upToCents, `${bracketPath}.upToCents`, errors);
    const rateBasisPoints = basisPoints(bracket.rateBasisPoints, `${bracketPath}.rateBasisPoints`, errors);
    if (upToCents === null) {
      openEndedCount += 1;
      if (index !== value.length - 1) errors.push({ path: `${bracketPath}.upToCents`, message: "The open-ended bracket must be last." });
    } else if (previousCeiling !== null && upToCents <= previousCeiling) {
      errors.push({ path: `${bracketPath}.upToCents`, message: "Bracket ceilings must be strictly increasing." });
    }
    if (upToCents !== null) previousCeiling = upToCents;
    if (rateBasisPoints !== null) brackets.push({ upToCents, rateBasisPoints });
  });
  if (openEndedCount !== 1) errors.push({ path, message: "Exactly one final open-ended bracket is required." });
  return brackets;
}

function parseStateTreatments(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): SupportedStateWageTaxTreatment[] {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push({ path, message: "At least one supported state wage-tax treatment is required." });
    return [];
  }
  const seen = new Set<string>();
  return value.flatMap((treatment, index) => {
    const treatmentPath = `${path}[${index}]`;
    if (!isRecord(treatment)) {
      errors.push({ path: treatmentPath, message: "Must be an object." });
      return [];
    }
    onlyExpectedKeys(treatment, ["stateCode", "individualWageIncomeTax", "sourceReference"], treatmentPath, errors);
    const stateCode = stringValue(treatment.stateCode, `${treatmentPath}.stateCode`, errors, false, STATE_CODE);
    if (stateCode && seen.has(stateCode)) errors.push({ path: `${treatmentPath}.stateCode`, message: "Duplicate supported state." });
    if (stateCode) seen.add(stateCode);
    if (treatment.individualWageIncomeTax !== "none") errors.push({ path: `${treatmentPath}.individualWageIncomeTax`, message: "Only the explicit 'none' treatment is supported in Calculator 1." });
    const sourceReference = parseSource(treatment.sourceReference, `${treatmentPath}.sourceReference`, errors);
    return stateCode && sourceReference && treatment.individualWageIncomeTax === "none"
      ? [{ stateCode, individualWageIncomeTax: "none" as const, sourceReference }]
      : [];
  });
}

export function validateCanonicalTaxRuleset(value: unknown): TaxRulesetValidationResult {
  const errors: TaxRulesetValidationIssue[] = [];
  if (!isRecord(value)) return { ok: false, errors: [{ path: "$", message: "Ruleset must be an object." }] };
  onlyExpectedKeys(value, ["schemaVersion", "rulesetKey", "id", "taxYear", "version", "effectiveStart", "effectiveEnd", "sources", "federalIncomeTax", "payrollTax", "supportedStateWageTaxTreatments"], "$", errors);
  if (value.schemaVersion !== TAX_RULESET_SCHEMA_VERSION) errors.push({ path: "$.schemaVersion", message: `Only schema version ${TAX_RULESET_SCHEMA_VERSION} is supported.` });
  if (value.rulesetKey !== TAX_RULESET_KEY_US_W2_INCOME_PAYROLL) errors.push({ path: "$.rulesetKey", message: `Only '${TAX_RULESET_KEY_US_W2_INCOME_PAYROLL}' is supported.` });
  const id = stringValue(value.id, "$.id", errors, false, RULESET_ID);
  const version = stringValue(value.version, "$.version", errors, false, VERSION);
  const taxYear = value.taxYear;
  if (typeof taxYear !== "number" || !Number.isSafeInteger(taxYear) || taxYear < 2000 || taxYear > MAX_TAX_YEAR) errors.push({ path: "$.taxYear", message: "Must be an integer tax year from 2000 through 9999." });
  const effectiveStart = dateValue(value.effectiveStart, "$.effectiveStart", errors);
  const effectiveEnd = dateValue(value.effectiveEnd, "$.effectiveEnd", errors);
  if (typeof taxYear === "number" && Number.isSafeInteger(taxYear) && effectiveStart && effectiveEnd && (effectiveStart.slice(0, 4) !== String(taxYear) || effectiveEnd.slice(0, 4) !== String(taxYear) || effectiveStart > effectiveEnd)) {
    errors.push({ path: "$.effectiveStart", message: "Effective dates must be ordered and remain within the declared tax year." });
  }
  const sources = parseSources(value.sources, "$.sources", errors);
  let federalIncomeTax: CanonicalTaxRuleset["federalIncomeTax"] | null = null;
  if (!isRecord(value.federalIncomeTax)) {
    errors.push({ path: "$.federalIncomeTax", message: "Must be an object." });
  } else {
    const federalIncomeTaxInput = value.federalIncomeTax;
    onlyExpectedKeys(federalIncomeTaxInput, ["standardDeductionByStatus", "bracketsByStatus"], "$.federalIncomeTax", errors);
    const standardDeductionByStatus = parseStatusMoney(federalIncomeTaxInput.standardDeductionByStatus, "$.federalIncomeTax.standardDeductionByStatus", errors);
    let bracketsByStatus = {} as Record<FilingStatus, readonly TaxRateBracket[]>;
    if (!isRecord(federalIncomeTaxInput.bracketsByStatus)) {
      errors.push({ path: "$.federalIncomeTax.bracketsByStatus", message: "Must be an object keyed by every filing status." });
    } else {
      const bracketInputs = federalIncomeTaxInput.bracketsByStatus;
      onlyExpectedKeys(bracketInputs, FILING_STATUSES, "$.federalIncomeTax.bracketsByStatus", errors);
      bracketsByStatus = Object.fromEntries(
        FILING_STATUSES.map((status) => [
          status,
          parseBrackets(bracketInputs[status], `$.federalIncomeTax.bracketsByStatus.${status}`, errors),
        ]),
      ) as unknown as Record<FilingStatus, readonly TaxRateBracket[]>;
    }
    federalIncomeTax = { standardDeductionByStatus, bracketsByStatus };
  }
  let payrollTax: CanonicalTaxRuleset["payrollTax"] | null = null;
  if (!isRecord(value.payrollTax)) {
    errors.push({ path: "$.payrollTax", message: "Must be an object." });
  } else {
    onlyExpectedKeys(value.payrollTax, ["socialSecurityRateBasisPoints", "socialSecurityWageBaseCents", "medicareRateBasisPoints", "additionalMedicareRateBasisPoints", "additionalMedicareThresholdByStatus"], "$.payrollTax", errors);
    const socialSecurityRateBasisPoints = basisPoints(value.payrollTax.socialSecurityRateBasisPoints, "$.payrollTax.socialSecurityRateBasisPoints", errors);
    const socialSecurityWageBaseCents = moneyCents(value.payrollTax.socialSecurityWageBaseCents, "$.payrollTax.socialSecurityWageBaseCents", errors);
    const medicareRateBasisPoints = basisPoints(value.payrollTax.medicareRateBasisPoints, "$.payrollTax.medicareRateBasisPoints", errors);
    const additionalMedicareRateBasisPoints = basisPoints(value.payrollTax.additionalMedicareRateBasisPoints, "$.payrollTax.additionalMedicareRateBasisPoints", errors);
    const additionalMedicareThresholdByStatus = parseStatusMoney(value.payrollTax.additionalMedicareThresholdByStatus, "$.payrollTax.additionalMedicareThresholdByStatus", errors);
    if (socialSecurityRateBasisPoints !== null && socialSecurityWageBaseCents !== null && medicareRateBasisPoints !== null && additionalMedicareRateBasisPoints !== null) {
      payrollTax = { socialSecurityRateBasisPoints, socialSecurityWageBaseCents, medicareRateBasisPoints, additionalMedicareRateBasisPoints, additionalMedicareThresholdByStatus };
    }
  }
  const supportedStateWageTaxTreatments = parseStateTreatments(value.supportedStateWageTaxTreatments, "$.supportedStateWageTaxTreatments", errors);
  if (errors.length || !id || !version || typeof taxYear !== "number" || !Number.isSafeInteger(taxYear) || !effectiveStart || !effectiveEnd || !federalIncomeTax || !payrollTax) return { ok: false, errors };
  return { ok: true, value: { schemaVersion: TAX_RULESET_SCHEMA_VERSION, rulesetKey: TAX_RULESET_KEY_US_W2_INCOME_PAYROLL, id, taxYear, version, effectiveStart, effectiveEnd, sources, federalIncomeTax, payrollTax, supportedStateWageTaxTreatments } };
}