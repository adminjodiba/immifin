import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { FILING_STATUSES, type FilingStatus } from "@/lib/finance/takeHomePay/types";
import {
  STATE_SPECIFIC_INPUT_CATALOG,
} from "@/lib/finance/taxInputs/catalog";
import {
  STATE_SPECIFIC_INPUT_KEYS,
  STATE_SPECIFIC_INPUT_MAX_BOUND_REFS,
  STATE_SPECIFIC_INPUT_REQUIREMENT_MODES,
  STATE_SPECIFIC_INPUT_SCOPES,
  STATE_SPECIFIC_INPUT_VALUE_TYPES,
  type StateSpecificInputCondition,
  type StateSpecificInputDeclaration,
  type StateSpecificInputKey,
  type StateSpecificInputMaxBoundRef,
  type StateSpecificInputRequirementMode,
  type StateSpecificInputScope,
  type StateSpecificInputValueType,
} from "@/lib/finance/taxInputs/types";
import {
  SUPPORTED_FEDERAL_CREDIT_DEPENDENCY_KINDS,
  TAX_RULESET_KEY_US_W2_INCOME_PAYROLL,
  TAX_RULESET_SCHEMA_VERSION,
  TAX_RULESET_SCHEMA_VERSION_V2,
  type AnnualStateIncomeTaxAuthorityStatus,
  type AnnualStateIncomeTaxBase,
  type AnnualStateIncomeTaxParameterPacket,
  type AnnualStateIncomeTaxRateModel,
  type AnnualStateIncomeTaxSurtaxRule,
  type CanonicalTaxRuleset,
  type FederalCreditDependencyKind,
  type OfficialSourceReference,
  type PublishedStateTaxBracketRow,
  type StateFederalCreditDependencyDeclaration,
  type SupportedStateWageTaxTreatment,
  type TaxRateBracket,
  type TaxRulesetValidationIssue,
  type TaxRulesetValidationResult,
} from "./types";

const MAX_TAX_YEAR = 9999;
const MAX_RATE_BASIS_POINTS = 10_000;
const MAX_RATE_PPM = 1_000_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const VERSION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const RULESET_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const STATE_CODE = /^[A-Z]{2}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const AUTHORITY_STATUSES: readonly AnnualStateIncomeTaxAuthorityStatus[] = [
  "NO_STATE_INCOME_TAX",
  "BOUNDED_FULL_LIABILITY",
  "BOUNDED_TAX_BEFORE_CREDITS",
];
const TAX_BASES: readonly AnnualStateIncomeTaxBase[] = [
  "NONE",
  "FEDERAL_AGI",
  "FEDERAL_TAXABLE_INCOME",
  "W2_GROSS_WAGES",
  "STATE_MODIFIED_WAGES",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function onlyExpectedKeys(
  value: Record<string, unknown>,
  expected: readonly string[],
  path: string,
  errors: TaxRulesetValidationIssue[],
  optional: readonly string[] = [],
): void {
  for (const key of Object.keys(value)) {
    if (!expected.includes(key) && !optional.includes(key)) {
      errors.push({ path: `${path}.${key}`, message: "Unsupported field." });
    }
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

function ratePpmValue(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > MAX_RATE_PPM) {
    errors.push({ path, message: `Must be an integer rate from 0 through ${MAX_RATE_PPM} parts per million.` });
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

function parsePositiveStatusMoney(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): Record<FilingStatus, MoneyCents> {
  if (!isRecord(value)) {
    errors.push({ path, message: "Must be an object keyed by every filing status." });
    return {} as Record<FilingStatus, MoneyCents>;
  }
  onlyExpectedKeys(value, FILING_STATUSES, path, errors);
  return Object.fromEntries(
    FILING_STATUSES.map((status) => {
      const amount = moneyCents(value[status], `${path}.${status}`, errors);
      if (amount !== null && amount <= 0) {
        errors.push({ path: `${path}.${status}`, message: "Must be a strictly positive safe integer amount in cents." });
      }
      return [status, amount ?? (0 as MoneyCents)];
    }),
  ) as Record<FilingStatus, MoneyCents>;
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

function parsePublishedStateBrackets(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): PublishedStateTaxBracketRow[] {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push({ path, message: "At least one state bracket row is required." });
    return [];
  }
  let previousLower: MoneyCents | null = null;
  const rows: PublishedStateTaxBracketRow[] = [];
  value.forEach((row, index) => {
    const rowPath = `${path}[${index}]`;
    if (!isRecord(row)) {
      errors.push({ path: rowPath, message: "Must be an object." });
      return;
    }
    onlyExpectedKeys(row, ["lowerCents", "baseTaxCents", "ratePpm"], rowPath, errors);
    const lowerCents = moneyCents(row.lowerCents, `${rowPath}.lowerCents`, errors);
    const baseTaxCents = moneyCents(row.baseTaxCents, `${rowPath}.baseTaxCents`, errors);
    const ratePpm = ratePpmValue(row.ratePpm, `${rowPath}.ratePpm`, errors);
    if (index === 0 && lowerCents !== null && lowerCents !== 0) {
      errors.push({ path: `${rowPath}.lowerCents`, message: "First marginal bracket row must begin at 0 cents." });
    }
    if (lowerCents !== null && previousLower !== null && lowerCents <= previousLower) {
      errors.push({ path: `${rowPath}.lowerCents`, message: "Marginal bracket lower bounds must be strictly increasing." });
    }
    if (lowerCents !== null) previousLower = lowerCents;
    if (lowerCents !== null && baseTaxCents !== null && ratePpm !== null) {
      rows.push({ lowerCents, baseTaxCents, ratePpm });
    }
  });
  return rows;
}

function parseStateRateModel(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): AnnualStateIncomeTaxRateModel | null {
  if (!isRecord(value)) {
    errors.push({ path, message: "Must be an object." });
    return null;
  }
  if (value.kind === "none") {
    onlyExpectedKeys(value, ["kind"], path, errors);
    return { kind: "none" };
  }
  if (value.kind === "flat") {
    onlyExpectedKeys(value, ["kind", "ratePpm"], path, errors);
    const ratePpm = ratePpmValue(value.ratePpm, `${path}.ratePpm`, errors);
    return ratePpm === null ? null : { kind: "flat", ratePpm };
  }
  if (value.kind === "marginal") {
    onlyExpectedKeys(value, ["kind", "schedulesByStatus"], path, errors);
    if (!isRecord(value.schedulesByStatus)) {
      errors.push({ path: `${path}.schedulesByStatus`, message: "Must be an object keyed by every filing status." });
      return null;
    }
    const schedulesInput = value.schedulesByStatus;
    onlyExpectedKeys(schedulesInput, FILING_STATUSES, `${path}.schedulesByStatus`, errors);
    const schedulesByStatus = Object.fromEntries(
      FILING_STATUSES.map((status) => [
        status,
        parsePublishedStateBrackets(schedulesInput[status], `${path}.schedulesByStatus.${status}`, errors),
      ]),
    ) as unknown as Record<FilingStatus, readonly PublishedStateTaxBracketRow[]>;
    return { kind: "marginal", schedulesByStatus };
  }
  errors.push({ path: `${path}.kind`, message: "Rate model kind must be 'none', 'flat', or 'marginal'." });
  return null;
}

function parseSurtaxes(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): AnnualStateIncomeTaxSurtaxRule[] {
  if (!Array.isArray(value)) {
    errors.push({ path, message: "Must be an array." });
    return [];
  }
  const seenIds = new Set<string>();
  return value.flatMap((entry, index) => {
    const entryPath = `${path}[${index}]`;
    if (!isRecord(entry)) {
      errors.push({ path: entryPath, message: "Must be an object." });
      return [];
    }
    onlyExpectedKeys(entry, ["id", "thresholdByStatusCents", "ratePpm"], entryPath, errors);
    const id = stringValue(entry.id, `${entryPath}.id`, errors, false, RULESET_ID);
    if (id && seenIds.has(id)) errors.push({ path: `${entryPath}.id`, message: "Duplicate surtax id." });
    if (id) seenIds.add(id);
    const thresholdByStatusCents = parseStatusMoney(entry.thresholdByStatusCents, `${entryPath}.thresholdByStatusCents`, errors);
    const ratePpm = ratePpmValue(entry.ratePpm, `${entryPath}.ratePpm`, errors);
    return id && ratePpm !== null ? [{ id, thresholdByStatusCents, ratePpm }] : [];
  });
}

const DISALLOWED_DUPLICATED_FEDERAL_EITC_PARAM_PATTERN = /(federal.*eitc|eitc.*(threshold|ceiling|phaseout|limit))/i;

function parseStateSpecificParameters(value: unknown, path: string, errors: TaxRulesetValidationIssue[]): Readonly<Record<string, number | string | boolean>> {
  if (!isRecord(value)) {
    errors.push({ path, message: "Must be an object of primitive parameters." });
    return {};
  }
  const parsed: Record<string, number | string | boolean> = {};
  for (const [key, item] of Object.entries(value)) {
    if (DISALLOWED_DUPLICATED_FEDERAL_EITC_PARAM_PATTERN.test(key)) {
      errors.push({
        path: `${path}.${key}`,
        message:
          "Federal EITC thresholds must not be duplicated in stateSpecificParameters; declare a FEDERAL_EITC entry in federalCreditDependencies and resolve thresholds from federalIncomeTax.federalEitcCompletedPhaseoutByStatusCents.",
      });
      continue;
    }
    if (typeof item === "number") {
      if (!Number.isFinite(item)) {
        errors.push({ path: `${path}.${key}`, message: "Numeric parameter must be finite." });
      } else {
        parsed[key] = item;
      }
    } else if (typeof item === "string" || typeof item === "boolean") {
      parsed[key] = item;
    } else {
      errors.push({ path: `${path}.${key}`, message: "State parameter values must be finite numbers, strings, or booleans." });
    }
  }
  const hasUnresolvedKey = parsed.unresolvedCreditsMissingFactKey !== undefined;
  const hasUnresolvedReason = parsed.unresolvedCreditsReason !== undefined;
  if (hasUnresolvedKey || hasUnresolvedReason) {
    if (
      typeof parsed.unresolvedCreditsMissingFactKey !== "string" ||
      parsed.unresolvedCreditsMissingFactKey.trim() === "" ||
      parsed.unresolvedCreditsMissingFactKey !== parsed.unresolvedCreditsMissingFactKey.trim()
    ) {
      errors.push({
        path: `${path}.unresolvedCreditsMissingFactKey`,
        message: "unresolvedCreditsMissingFactKey must be a non-empty trimmed string when unresolvedCreditsReason is declared.",
      });
    }
    if (
      typeof parsed.unresolvedCreditsReason !== "string" ||
      parsed.unresolvedCreditsReason.trim() === "" ||
      parsed.unresolvedCreditsReason !== parsed.unresolvedCreditsReason.trim()
    ) {
      errors.push({
        path: `${path}.unresolvedCreditsReason`,
        message: "unresolvedCreditsReason must be a non-empty trimmed string when unresolvedCreditsMissingFactKey is declared.",
      });
    }
  }
  return parsed;
}

function parseFederalCreditDependencies(
  value: unknown,
  path: string,
  errors: TaxRulesetValidationIssue[],
): StateFederalCreditDependencyDeclaration[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    errors.push({ path, message: "federalCreditDependencies must be an array when provided." });
    return undefined;
  }
  const seenCredits = new Set<string>();
  const declarations: StateFederalCreditDependencyDeclaration[] = [];
  value.forEach((entry, index) => {
    const entryPath = `${path}[${index}]`;
    if (!isRecord(entry)) {
      errors.push({ path: entryPath, message: "Must be an object." });
      return;
    }
    onlyExpectedKeys(
      entry,
      ["credit", "stateCreditName", "missingFactKey", "failClosedReason"],
      entryPath,
      errors,
    );
    const credit =
      typeof entry.credit === "string" &&
      (SUPPORTED_FEDERAL_CREDIT_DEPENDENCY_KINDS as readonly string[]).includes(entry.credit)
        ? (entry.credit as FederalCreditDependencyKind)
        : null;
    if (!credit) {
      errors.push({
        path: `${entryPath}.credit`,
        message: `credit must be one of: ${SUPPORTED_FEDERAL_CREDIT_DEPENDENCY_KINDS.join(", ")}.`,
      });
    } else if (seenCredits.has(credit)) {
      errors.push({
        path: `${entryPath}.credit`,
        message: `Duplicate federalCreditDependencies declaration for '${credit}'.`,
      });
    } else {
      seenCredits.add(credit);
    }
    const stateCreditName = stringValue(entry.stateCreditName, `${entryPath}.stateCreditName`, errors);
    const missingFactKey = stringValue(entry.missingFactKey, `${entryPath}.missingFactKey`, errors);
    const failClosedReason = stringValue(entry.failClosedReason, `${entryPath}.failClosedReason`, errors);
    if (credit && stateCreditName && missingFactKey && failClosedReason) {
      declarations.push({ credit, stateCreditName, missingFactKey, failClosedReason });
    }
  });
  return declarations;
}

const DEPENDENT_FILER_PARAMETER_KEYS = [
  "dependentFilerSingleStdDedCents",
  "dependentFilerStdDedMinCents",
  "dependentFilerStdDedEarnedAddCents",
  "dependentFilerZeroSelfExemption",
  "dependentFilerZeroDependentExemption",
  "dependentFilerFixedExemptionCents",
] as const;

function parseRequiredInputCondition(
  value: unknown,
  path: string,
  errors: TaxRulesetValidationIssue[],
): StateSpecificInputCondition | null {
  if (!isRecord(value)) {
    errors.push({ path, message: "requiredWhen must be an object." });
    return null;
  }
  if (value.kind === "always") {
    onlyExpectedKeys(value, ["kind"], path, errors);
    return { kind: "always" };
  }
  if (value.kind === "whenDependentsPositive") {
    onlyExpectedKeys(value, ["kind"], path, errors);
    return { kind: "whenDependentsPositive" };
  }
  if (value.kind === "whenQualifyingChildrenPositive") {
    onlyExpectedKeys(value, ["kind"], path, errors);
    return { kind: "whenQualifyingChildrenPositive" };
  }
  if (value.kind === "whenFilingStatusIn") {
    onlyExpectedKeys(value, ["kind", "statuses"], path, errors);
    if (!Array.isArray(value.statuses) || value.statuses.length === 0) {
      errors.push({ path: `${path}.statuses`, message: "Must be a non-empty array of filing statuses." });
      return null;
    }
    const seen = new Set<FilingStatus>();
    const statuses: FilingStatus[] = [];
    value.statuses.forEach((status, idx) => {
      if (typeof status !== "string" || !(FILING_STATUSES as readonly string[]).includes(status)) {
        errors.push({ path: `${path}.statuses[${idx}]`, message: "Invalid filing status." });
        return;
      }
      const typed = status as FilingStatus;
      if (seen.has(typed)) {
        errors.push({ path: `${path}.statuses[${idx}]`, message: "Duplicate filing status." });
        return;
      }
      seen.add(typed);
      statuses.push(typed);
    });
    return statuses.length > 0 ? { kind: "whenFilingStatusIn", statuses } : null;
  }
  errors.push({ path: `${path}.kind`, message: "Unsupported requiredWhen condition kind." });
  return null;
}

function parseRequiredInputs(
  value: unknown,
  path: string,
  errors: TaxRulesetValidationIssue[],
): StateSpecificInputDeclaration[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    errors.push({ path, message: "requiredInputs must be an array when provided." });
    return undefined;
  }
  const seenKeys = new Set<string>();
  const declarations: StateSpecificInputDeclaration[] = [];
  value.forEach((entry, index) => {
    const entryPath = `${path}[${index}]`;
    if (!isRecord(entry)) {
      errors.push({ path: entryPath, message: "Must be an object." });
      return;
    }
    onlyExpectedKeys(
      entry,
      ["key", "scope", "valueType", "requiredWhen", "requirementMode", "reconfirmOnTaxYearChange"],
      entryPath,
      errors,
      ["maxBoundRef", "mutuallyExclusiveWith"],
    );

    const key =
      typeof entry.key === "string" && (STATE_SPECIFIC_INPUT_KEYS as readonly string[]).includes(entry.key)
        ? (entry.key as StateSpecificInputKey)
        : null;
    if (!key) {
      errors.push({ path: `${entryPath}.key`, message: "Unsupported state-specific input key." });
    }

    const scope =
      typeof entry.scope === "string" && (STATE_SPECIFIC_INPUT_SCOPES as readonly string[]).includes(entry.scope)
        ? (entry.scope as StateSpecificInputScope)
        : null;
    if (!scope) {
      errors.push({ path: `${entryPath}.scope`, message: "scope must be 'household' or 'earner'." });
    }

    const valueType =
      typeof entry.valueType === "string" &&
      (STATE_SPECIFIC_INPUT_VALUE_TYPES as readonly string[]).includes(entry.valueType)
        ? (entry.valueType as StateSpecificInputValueType)
        : null;
    if (!valueType) {
      errors.push({
        path: `${entryPath}.valueType`,
        message: "valueType must be 'nonNegativeInteger', 'moneyCents', or 'boolean'.",
      });
    }

    const requirementMode =
      typeof entry.requirementMode === "string" &&
      (STATE_SPECIFIC_INPUT_REQUIREMENT_MODES as readonly string[]).includes(entry.requirementMode)
        ? (entry.requirementMode as StateSpecificInputRequirementMode)
        : null;
    if (!requirementMode) {
      errors.push({
        path: `${entryPath}.requirementMode`,
        message: "requirementMode must be 'REQUIRED_FOR_CALCULATION' or 'OPTIONAL_OVERRIDE'.",
      });
    }

    if (typeof entry.reconfirmOnTaxYearChange !== "boolean") {
      errors.push({
        path: `${entryPath}.reconfirmOnTaxYearChange`,
        message: "reconfirmOnTaxYearChange must be a boolean.",
      });
    }

    const requiredWhen = parseRequiredInputCondition(entry.requiredWhen, `${entryPath}.requiredWhen`, errors);

    let maxBoundRef: StateSpecificInputMaxBoundRef | undefined;
    if (entry.maxBoundRef !== undefined) {
      if (
        typeof entry.maxBoundRef === "string" &&
        (STATE_SPECIFIC_INPUT_MAX_BOUND_REFS as readonly string[]).includes(entry.maxBoundRef)
      ) {
        maxBoundRef = entry.maxBoundRef as StateSpecificInputMaxBoundRef;
        if (valueType === "boolean") {
          errors.push({ path: `${entryPath}.maxBoundRef`, message: "Boolean inputs cannot declare maxBoundRef." });
        }
        if (maxBoundRef === "earnerW2WagesCents" && scope !== "earner") {
          errors.push({
            path: `${entryPath}.maxBoundRef`,
            message: "earnerW2WagesCents bound is only valid for earner-scoped inputs.",
          });
        }
        if (
          (maxBoundRef === "qualifyingDependentCount" || maxBoundRef === "qualifyingChildCount") &&
          scope !== "household"
        ) {
          errors.push({
            path: `${entryPath}.maxBoundRef`,
            message: `${maxBoundRef} bound is only valid for household-scoped inputs.`,
          });
        }
      } else {
        errors.push({ path: `${entryPath}.maxBoundRef`, message: "Unsupported maxBoundRef." });
      }
    }

    let mutuallyExclusiveWith: StateSpecificInputKey[] | undefined;
    if (entry.mutuallyExclusiveWith !== undefined) {
      if (!Array.isArray(entry.mutuallyExclusiveWith)) {
        errors.push({ path: `${entryPath}.mutuallyExclusiveWith`, message: "Must be an array of input keys." });
      } else {
        const parsedExclusive: StateSpecificInputKey[] = [];
        entry.mutuallyExclusiveWith.forEach((other, idx) => {
          if (typeof other !== "string" || !(STATE_SPECIFIC_INPUT_KEYS as readonly string[]).includes(other)) {
            errors.push({
              path: `${entryPath}.mutuallyExclusiveWith[${idx}]`,
              message: "Unsupported state-specific input key.",
            });
            return;
          }
          if (other === key) {
            errors.push({
              path: `${entryPath}.mutuallyExclusiveWith[${idx}]`,
              message: "Input cannot be mutually exclusive with itself.",
            });
            return;
          }
          parsedExclusive.push(other as StateSpecificInputKey);
        });
        mutuallyExclusiveWith = parsedExclusive;
      }
    }

    if (key) {
      const catalog = STATE_SPECIFIC_INPUT_CATALOG[key];
      if (scope && scope !== catalog.scope) {
        errors.push({
          path: `${entryPath}.scope`,
          message: `Input '${key}' must use canonical scope '${catalog.scope}'.`,
        });
      }
      if (valueType && valueType !== catalog.valueType) {
        errors.push({
          path: `${entryPath}.valueType`,
          message: `Input '${key}' must use canonical valueType '${catalog.valueType}'.`,
        });
      }
      const dedupeKey = `${scope ?? catalog.scope}:${key}`;
      if (seenKeys.has(dedupeKey)) {
        errors.push({ path: `${entryPath}.key`, message: `Duplicate requiredInputs declaration for '${key}'.` });
      } else {
        seenKeys.add(dedupeKey);
      }
    }

    if (
      key &&
      scope &&
      valueType &&
      requiredWhen &&
      requirementMode &&
      typeof entry.reconfirmOnTaxYearChange === "boolean"
    ) {
      declarations.push({
        key,
        scope,
        valueType,
        requiredWhen,
        requirementMode,
        ...(maxBoundRef ? { maxBoundRef } : {}),
        ...(mutuallyExclusiveWith ? { mutuallyExclusiveWith } : {}),
        reconfirmOnTaxYearChange: entry.reconfirmOnTaxYearChange,
      });
    }
  });

  // Verify symmetric mutual exclusion within the same packet
  for (const decl of declarations) {
    for (const exclusiveKey of decl.mutuallyExclusiveWith ?? []) {
      const counterpart = declarations.find(
        (candidate) => candidate.key === exclusiveKey && candidate.scope === decl.scope,
      );
      if (!counterpart || !(counterpart.mutuallyExclusiveWith ?? []).includes(decl.key)) {
        errors.push({
          path,
          message: `Mutual exclusion between '${decl.key}' and '${exclusiveKey}' must be declared symmetrically in requiredInputs.`,
        });
      }
    }
  }

  return declarations;
}

/**
 * Enforces that any packet configuring a dependent-sensitive or modified-wage
 * calculation method explicitly declares its mandatory `requiredInputs`.
 */
function validateMandatoryRequiredInputsForPacket(
  stateCode: string,
  taxBase: AnnualStateIncomeTaxBase,
  params: Readonly<Record<string, number | string | boolean>>,
  requiredInputs: readonly StateSpecificInputDeclaration[] | undefined,
  path: string,
  errors: TaxRulesetValidationIssue[],
): void {
  const decls = requiredInputs ?? [];
  const findDecl = (key: StateSpecificInputKey) => decls.find((d) => d.key === key);

  const failClosedKeys =
    typeof params.failClosedDependentMissingFactKeys === "string"
      ? params.failClosedDependentMissingFactKeys
      : "";
  const requiresUnderSix =
    params.dependentUnderSixAdditionalExemptionCents !== undefined ||
    (params.failClosedWhenDependentsPresent === true && failClosedKeys.includes("dependentUnderSixCount"));
  if (requiresUnderSix) {
    const decl = findDecl("dependentUnderSixCount");
    if (
      !decl ||
      decl.requirementMode !== "REQUIRED_FOR_CALCULATION" ||
      decl.requiredWhen.kind !== "whenDependentsPositive" ||
      decl.maxBoundRef !== "qualifyingDependentCount" ||
      decl.reconfirmOnTaxYearChange !== true
    ) {
      errors.push({
        path: `${path}.requiredInputs`,
        message: `${stateCode} under-age-6 dependent calculation method requires a mandatory 'dependentUnderSixCount' declaration (REQUIRED_FOR_CALCULATION, whenDependentsPositive, maxBoundRef=qualifyingDependentCount, reconfirmOnTaxYearChange=true).`,
      });
    }
  }

  const requiresFirstTimeChild =
    params.firstTimeAdditionalChildExemptionCents !== undefined ||
    params.validateFirstTimeChildCount === true;
  if (requiresFirstTimeChild) {
    const decl = findDecl("firstTimeAdditionalDependentChildCount");
    if (
      !decl ||
      decl.requirementMode !== "REQUIRED_FOR_CALCULATION" ||
      decl.requiredWhen.kind !== "whenQualifyingChildrenPositive" ||
      decl.maxBoundRef !== "qualifyingChildCount" ||
      decl.reconfirmOnTaxYearChange !== true
    ) {
      errors.push({
        path: `${path}.requiredInputs`,
        message: `${stateCode} first-time additional dependent-child calculation method requires a mandatory 'firstTimeAdditionalDependentChildCount' declaration (REQUIRED_FOR_CALCULATION, whenQualifyingChildrenPositive, maxBoundRef=qualifyingChildCount, reconfirmOnTaxYearChange=true).`,
      });
    }
  }

  const hasDependentFilerParam = DEPENDENT_FILER_PARAMETER_KEYS.some((key) => params[key] !== undefined);
  if (hasDependentFilerParam) {
    const decl = findDecl("taxpayerCanBeClaimedAsDependent");
    if (
      !decl ||
      decl.requirementMode !== "REQUIRED_FOR_CALCULATION" ||
      decl.reconfirmOnTaxYearChange !== true
    ) {
      errors.push({
        path: `${path}.requiredInputs`,
        message: `${stateCode} dependent-filer calculation method requires a mandatory 'taxpayerCanBeClaimedAsDependent' declaration (REQUIRED_FOR_CALCULATION, reconfirmOnTaxYearChange=true).`,
      });
    }
  }

  if (taxBase === "STATE_MODIFIED_WAGES") {
    const box16 = findDecl("paW2Box16CompensationCents");
    const preTax = findDecl("paSupportedPreTaxHealthDeductionsCents");
    if (
      !box16 ||
      !preTax ||
      box16.scope !== "earner" ||
      preTax.scope !== "earner" ||
      box16.reconfirmOnTaxYearChange !== true ||
      preTax.reconfirmOnTaxYearChange !== true ||
      preTax.maxBoundRef !== "earnerW2WagesCents"
    ) {
      errors.push({
        path: `${path}.requiredInputs`,
        message: `${stateCode} STATE_MODIFIED_WAGES calculation method requires per-earner 'paW2Box16CompensationCents' and 'paSupportedPreTaxHealthDeductionsCents' declarations (reconfirmOnTaxYearChange=true, earnerW2WagesCents bound).`,
      });
    }
  }

  const scheduleSpKeys = [
    "scheduleSpBaseSingleDollars",
    "scheduleSpBaseMfjDollars",
    "scheduleSpPerChildDollars",
    "scheduleSpStepDollars",
    "scheduleSpStepPct",
    "scheduleSpMaxPhaseoutDollars",
  ] as const;
  const hasAnyScheduleSpParam =
    scheduleSpKeys.some((key) => params[key] !== undefined) ||
    params.scheduleSpMaxDependentChildren !== undefined;
  if (hasAnyScheduleSpParam) {
    const spBaseSingle = params.scheduleSpBaseSingleDollars;
    const spBaseMfj = params.scheduleSpBaseMfjDollars;
    const spPerChild = params.scheduleSpPerChildDollars;
    const spStepDollars = params.scheduleSpStepDollars;
    const spStepPct = params.scheduleSpStepPct;
    const spMaxPhaseout = params.scheduleSpMaxPhaseoutDollars;
    const spMaxChildren = params.scheduleSpMaxDependentChildren;
    const validScheduleSp =
      typeof spBaseSingle === "number" &&
      Number.isSafeInteger(spBaseSingle) &&
      spBaseSingle >= 0 &&
      typeof spBaseMfj === "number" &&
      Number.isSafeInteger(spBaseMfj) &&
      spBaseMfj >= 0 &&
      typeof spPerChild === "number" &&
      Number.isSafeInteger(spPerChild) &&
      spPerChild >= 0 &&
      typeof spStepDollars === "number" &&
      Number.isSafeInteger(spStepDollars) &&
      spStepDollars > 0 &&
      typeof spStepPct === "number" &&
      Number.isSafeInteger(spStepPct) &&
      spStepPct > 0 &&
      spStepPct <= 100 &&
      typeof spMaxPhaseout === "number" &&
      Number.isSafeInteger(spMaxPhaseout) &&
      spMaxPhaseout >= 0 &&
      spMaxPhaseout % spStepDollars === 0 &&
      (spMaxPhaseout / spStepDollars) * spStepPct < 100 &&
      (spMaxChildren === undefined ||
        (typeof spMaxChildren === "number" &&
          Number.isSafeInteger(spMaxChildren) &&
          spMaxChildren >= 0));
    if (!validScheduleSp) {
      errors.push({
        path: `${path}.stateSpecificParameters`,
        message: `${stateCode} Schedule SP tax forgiveness requires all six valid integer parameters (scheduleSpBaseSingleDollars, scheduleSpBaseMfjDollars, scheduleSpPerChildDollars, scheduleSpStepDollars > 0, 0 < scheduleSpStepPct <= 100, and scheduleSpMaxPhaseoutDollars as an exact step multiple with total step reduction < 100%).`,
      });
    }
    const depFilerDecl = findDecl("taxpayerCanBeClaimedAsDependent");
    const coversSingleAndMfj =
      depFilerDecl !== undefined &&
      (depFilerDecl.requiredWhen.kind === "always" ||
        (depFilerDecl.requiredWhen.kind === "whenFilingStatusIn" &&
          depFilerDecl.requiredWhen.statuses.includes("single") &&
          depFilerDecl.requiredWhen.statuses.includes("marriedFilingJointly")));
    if (
      !depFilerDecl ||
      depFilerDecl.scope !== "household" ||
      depFilerDecl.valueType !== "boolean" ||
      depFilerDecl.reconfirmOnTaxYearChange !== true ||
      !coversSingleAndMfj
    ) {
      errors.push({
        path: `${path}.requiredInputs`,
        message: `${stateCode} Schedule SP tax forgiveness requires a 'taxpayerCanBeClaimedAsDependent' declaration covering single and marriedFilingJointly (reconfirmOnTaxYearChange=true) so conditional dependent-filer prompts remain actionable.`,
      });
    }
  }
}

function parseStateIncomeTaxRulesets(
  value: unknown,
  parentTaxYear: number | null,
  path: string,
  errors: TaxRulesetValidationIssue[],
): AnnualStateIncomeTaxParameterPacket[] {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push({ path, message: "Schema version 2 requires at least one stateIncomeTaxRulesets entry." });
    return [];
  }
  const seenStates = new Set<string>();
  return value.flatMap((entry, index) => {
    const entryPath = `${path}[${index}]`;
    if (!isRecord(entry)) {
      errors.push({ path: entryPath, message: "Must be an object." });
      return [];
    }
    onlyExpectedKeys(
      entry,
      [
        "stateCode",
        "taxYear",
        "authorityStatus",
        "runtimeAuthorization",
        "reviewerAttested",
        "evidencePacketSha256",
        "taxBase",
        "rateModel",
        "standardDeductionByStatus",
        "personalExemptionByStatus",
        "dependentExemptionCents",
        "surtaxes",
        "stateSpecificParameters",
        "sourceReference",
      ],
      entryPath,
      errors,
      ["requiredInputs", "federalCreditDependencies", "authorizationMode"],
    );
    const stateCode = stringValue(entry.stateCode, `${entryPath}.stateCode`, errors, false, STATE_CODE);
    if (stateCode && seenStates.has(stateCode)) errors.push({ path: `${entryPath}.stateCode`, message: "Duplicate stateCode in stateIncomeTaxRulesets." });
    if (stateCode) seenStates.add(stateCode);

    const taxYear = entry.taxYear;
    if (typeof taxYear !== "number" || !Number.isSafeInteger(taxYear) || taxYear < 2000 || taxYear > MAX_TAX_YEAR) {
      errors.push({ path: `${entryPath}.taxYear`, message: "Must be an integer tax year from 2000 through 9999." });
    } else if (parentTaxYear !== null && taxYear !== parentTaxYear) {
      errors.push({ path: `${entryPath}.taxYear`, message: `State ruleset taxYear (${taxYear}) must match parent ruleset taxYear (${parentTaxYear}).` });
    }

    const authorityStatus = entry.authorityStatus;
    if (typeof authorityStatus !== "string" || !AUTHORITY_STATUSES.includes(authorityStatus as AnnualStateIncomeTaxAuthorityStatus)) {
      errors.push({ path: `${entryPath}.authorityStatus`, message: "Invalid state authorityStatus." });
    }
    const runtimeAuthorization = entry.runtimeAuthorization;
    if (runtimeAuthorization !== "NOT_AUTHORIZED" && runtimeAuthorization !== "AUTHORIZED") {
      errors.push({ path: `${entryPath}.runtimeAuthorization`, message: "runtimeAuthorization must be 'NOT_AUTHORIZED' or 'AUTHORIZED'." });
    }
    const authorizationMode = entry.authorizationMode;
    if (
      authorizationMode !== undefined &&
      authorizationMode !== "TECHNICAL_FOUNDER_VERIFIED" &&
      authorizationMode !== "INDEPENDENT_PROFESSIONAL_ATTESTED"
    ) {
      errors.push({
        path: `${entryPath}.authorizationMode`,
        message: "authorizationMode must be 'TECHNICAL_FOUNDER_VERIFIED' or 'INDEPENDENT_PROFESSIONAL_ATTESTED' when specified.",
      });
    }
    if (typeof entry.reviewerAttested !== "boolean") {
      errors.push({ path: `${entryPath}.reviewerAttested`, message: "reviewerAttested must be a boolean." });
    }
    if (runtimeAuthorization === "AUTHORIZED") {
      if (authorizationMode === "TECHNICAL_FOUNDER_VERIFIED") {
        if (entry.reviewerAttested !== false) {
          errors.push({
            path: `${entryPath}.reviewerAttested`,
            message: "TECHNICAL_FOUNDER_VERIFIED state rules must keep reviewerAttested=false (not independent professional attestation).",
          });
        }
      } else if (entry.reviewerAttested !== true) {
        errors.push({ path: `${entryPath}.runtimeAuthorization`, message: "Unattested state rules cannot be runtime-authorized." });
      }
    }

    const evidencePacketSha256 = stringValue(entry.evidencePacketSha256, `${entryPath}.evidencePacketSha256`, errors, true, SHA256_HEX);
    if ((runtimeAuthorization === "AUTHORIZED" || entry.reviewerAttested === true) && !evidencePacketSha256) {
      errors.push({ path: `${entryPath}.evidencePacketSha256`, message: "Attested or runtime-authorized state rules require a non-null evidencePacketSha256." });
    }
    const taxBase = entry.taxBase;
    if (typeof taxBase !== "string" || !TAX_BASES.includes(taxBase as AnnualStateIncomeTaxBase)) {
      errors.push({ path: `${entryPath}.taxBase`, message: "Invalid state taxBase." });
    }
    const rateModel = parseStateRateModel(entry.rateModel, `${entryPath}.rateModel`, errors);
    const standardDeductionByStatus =
      entry.standardDeductionByStatus === null
        ? null
        : parseStatusMoney(entry.standardDeductionByStatus, `${entryPath}.standardDeductionByStatus`, errors);
    const personalExemptionByStatus =
      entry.personalExemptionByStatus === null
        ? null
        : parseStatusMoney(entry.personalExemptionByStatus, `${entryPath}.personalExemptionByStatus`, errors);
    const dependentExemptionCents =
      entry.dependentExemptionCents === null
        ? null
        : moneyCents(entry.dependentExemptionCents, `${entryPath}.dependentExemptionCents`, errors);
    const surtaxes = parseSurtaxes(entry.surtaxes, `${entryPath}.surtaxes`, errors);
    const stateSpecificParameters = parseStateSpecificParameters(entry.stateSpecificParameters, `${entryPath}.stateSpecificParameters`, errors);
    const requiredInputs = parseRequiredInputs(entry.requiredInputs, `${entryPath}.requiredInputs`, errors);
    const federalCreditDependencies = parseFederalCreditDependencies(entry.federalCreditDependencies, `${entryPath}.federalCreditDependencies`, errors);
    const sourceReference = parseSource(entry.sourceReference, `${entryPath}.sourceReference`, errors);

    if (
      stateCode &&
      typeof taxBase === "string" &&
      TAX_BASES.includes(taxBase as AnnualStateIncomeTaxBase)
    ) {
      validateMandatoryRequiredInputsForPacket(
        stateCode,
        taxBase as AnnualStateIncomeTaxBase,
        stateSpecificParameters,
        requiredInputs,
        entryPath,
        errors,
      );
    }

    if (
      stateCode &&
      typeof taxYear === "number" &&
      Number.isSafeInteger(taxYear) &&
      typeof authorityStatus === "string" &&
      AUTHORITY_STATUSES.includes(authorityStatus as AnnualStateIncomeTaxAuthorityStatus) &&
      (runtimeAuthorization === "NOT_AUTHORIZED" || runtimeAuthorization === "AUTHORIZED") &&
      typeof entry.reviewerAttested === "boolean" &&
      (evidencePacketSha256 !== null || entry.evidencePacketSha256 === null) &&
      typeof taxBase === "string" &&
      TAX_BASES.includes(taxBase as AnnualStateIncomeTaxBase) &&
      rateModel &&
      sourceReference
    ) {
      return [
        {
          stateCode,
          taxYear,
          authorityStatus: authorityStatus as AnnualStateIncomeTaxAuthorityStatus,
          runtimeAuthorization,
          ...(authorizationMode === "TECHNICAL_FOUNDER_VERIFIED" ||
          authorizationMode === "INDEPENDENT_PROFESSIONAL_ATTESTED"
            ? { authorizationMode }
            : {}),
          reviewerAttested: entry.reviewerAttested,
          evidencePacketSha256,
          taxBase: taxBase as AnnualStateIncomeTaxBase,
          rateModel,
          standardDeductionByStatus,
          personalExemptionByStatus,
          dependentExemptionCents,
          surtaxes,
          stateSpecificParameters,
          ...(requiredInputs !== undefined ? { requiredInputs } : {}),
          ...(federalCreditDependencies !== undefined ? { federalCreditDependencies } : {}),
          sourceReference,
        },
      ];
    }
    return [];
  });
}

const V1_KEYS = [
  "schemaVersion",
  "rulesetKey",
  "id",
  "taxYear",
  "version",
  "effectiveStart",
  "effectiveEnd",
  "sources",
  "federalIncomeTax",
  "payrollTax",
  "supportedStateWageTaxTreatments",
] as const;

const V2_KEYS = [...V1_KEYS, "stateIncomeTaxRulesets"] as const;

export function validateCanonicalTaxRuleset(value: unknown): TaxRulesetValidationResult {
  const errors: TaxRulesetValidationIssue[] = [];
  if (!isRecord(value)) return { ok: false, errors: [{ path: "$", message: "Ruleset must be an object." }] };

  const isV1 = value.schemaVersion === TAX_RULESET_SCHEMA_VERSION;
  const isV2 = value.schemaVersion === TAX_RULESET_SCHEMA_VERSION_V2;
  if (!isV1 && !isV2) {
    errors.push({
      path: "$.schemaVersion",
      message: `Only schema versions ${TAX_RULESET_SCHEMA_VERSION} and ${TAX_RULESET_SCHEMA_VERSION_V2} are supported.`,
    });
  }
  onlyExpectedKeys(value, isV2 ? V2_KEYS : V1_KEYS, "$", errors);

  if (value.rulesetKey !== TAX_RULESET_KEY_US_W2_INCOME_PAYROLL) errors.push({ path: "$.rulesetKey", message: `Only '${TAX_RULESET_KEY_US_W2_INCOME_PAYROLL}' is supported.` });
  const id = stringValue(value.id, "$.id", errors, false, RULESET_ID);
  const version = stringValue(value.version, "$.version", errors, false, VERSION);
  const taxYear = value.taxYear;
  const validTaxYear = typeof taxYear === "number" && Number.isSafeInteger(taxYear) && taxYear >= 2000 && taxYear <= MAX_TAX_YEAR;
  if (!validTaxYear) errors.push({ path: "$.taxYear", message: "Must be an integer tax year from 2000 through 9999." });
  const effectiveStart = dateValue(value.effectiveStart, "$.effectiveStart", errors);
  const effectiveEnd = dateValue(value.effectiveEnd, "$.effectiveEnd", errors);
  if (validTaxYear && effectiveStart && effectiveEnd && (effectiveStart.slice(0, 4) !== String(taxYear) || effectiveEnd.slice(0, 4) !== String(taxYear) || effectiveStart > effectiveEnd)) {
    errors.push({ path: "$.effectiveStart", message: "Effective dates must be ordered and remain within the declared tax year." });
  }
  const sources = parseSources(value.sources, "$.sources", errors);
  let federalIncomeTax: CanonicalTaxRuleset["federalIncomeTax"] | null = null;
  if (!isRecord(value.federalIncomeTax)) {
    errors.push({ path: "$.federalIncomeTax", message: "Must be an object." });
  } else {
    const federalIncomeTaxInput = value.federalIncomeTax;
    onlyExpectedKeys(
      federalIncomeTaxInput,
      ["standardDeductionByStatus", "bracketsByStatus"],
      "$.federalIncomeTax",
      errors,
      [
        "federalEitcCompletedPhaseoutByStatusCents",
        "childTaxCreditPerQualifyingChildCents",
        "creditForOtherDependentPerDependentCents",
        "dependentCreditPhaseoutThresholdByStatus",
        "dependentCreditPhaseoutReductionPerThousandCents",
      ],
    );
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
    const federalEitcCompletedPhaseoutByStatusCents =
      federalIncomeTaxInput.federalEitcCompletedPhaseoutByStatusCents === undefined
        ? undefined
        : parsePositiveStatusMoney(
            federalIncomeTaxInput.federalEitcCompletedPhaseoutByStatusCents,
            "$.federalIncomeTax.federalEitcCompletedPhaseoutByStatusCents",
            errors,
          );
    const dependentCreditKeys = [
      "childTaxCreditPerQualifyingChildCents",
      "creditForOtherDependentPerDependentCents",
      "dependentCreditPhaseoutThresholdByStatus",
      "dependentCreditPhaseoutReductionPerThousandCents",
    ] as const;
    const presentDependentCreditKeys = dependentCreditKeys.filter(
      (key) => federalIncomeTaxInput[key] !== undefined,
    );
    let childTaxCreditPerQualifyingChildCents: MoneyCents | undefined;
    let creditForOtherDependentPerDependentCents: MoneyCents | undefined;
    let dependentCreditPhaseoutThresholdByStatus: Record<FilingStatus, MoneyCents> | undefined;
    let dependentCreditPhaseoutReductionPerThousandCents: MoneyCents | undefined;
    if (presentDependentCreditKeys.length > 0) {
      if (presentDependentCreditKeys.length !== dependentCreditKeys.length) {
        for (const key of dependentCreditKeys) {
          if (federalIncomeTaxInput[key] === undefined) {
            errors.push({
              path: `$.federalIncomeTax.${key}`,
              message: "All four federal dependent-credit parameters must be provided together.",
            });
          }
        }
      } else {
        const parsedCtc = moneyCents(
          federalIncomeTaxInput.childTaxCreditPerQualifyingChildCents,
          "$.federalIncomeTax.childTaxCreditPerQualifyingChildCents",
          errors,
        );
        const parsedOdc = moneyCents(
          federalIncomeTaxInput.creditForOtherDependentPerDependentCents,
          "$.federalIncomeTax.creditForOtherDependentPerDependentCents",
          errors,
        );
        const parsedThresholds = parsePositiveStatusMoney(
          federalIncomeTaxInput.dependentCreditPhaseoutThresholdByStatus,
          "$.federalIncomeTax.dependentCreditPhaseoutThresholdByStatus",
          errors,
        );
        const parsedReduction = moneyCents(
          federalIncomeTaxInput.dependentCreditPhaseoutReductionPerThousandCents,
          "$.federalIncomeTax.dependentCreditPhaseoutReductionPerThousandCents",
          errors,
        );
        if (parsedCtc !== null) childTaxCreditPerQualifyingChildCents = parsedCtc;
        if (parsedOdc !== null) creditForOtherDependentPerDependentCents = parsedOdc;
        dependentCreditPhaseoutThresholdByStatus = parsedThresholds;
        if (parsedReduction !== null) dependentCreditPhaseoutReductionPerThousandCents = parsedReduction;
      }
    }
    federalIncomeTax = {
      standardDeductionByStatus,
      bracketsByStatus,
      ...(federalEitcCompletedPhaseoutByStatusCents !== undefined
        ? { federalEitcCompletedPhaseoutByStatusCents }
        : {}),
      ...(childTaxCreditPerQualifyingChildCents !== undefined
        ? { childTaxCreditPerQualifyingChildCents }
        : {}),
      ...(creditForOtherDependentPerDependentCents !== undefined
        ? { creditForOtherDependentPerDependentCents }
        : {}),
      ...(dependentCreditPhaseoutThresholdByStatus !== undefined
        ? { dependentCreditPhaseoutThresholdByStatus }
        : {}),
      ...(dependentCreditPhaseoutReductionPerThousandCents !== undefined
        ? { dependentCreditPhaseoutReductionPerThousandCents }
        : {}),
    };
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
  const stateIncomeTaxRulesets = isV2
    ? parseStateIncomeTaxRulesets(value.stateIncomeTaxRulesets, validTaxYear ? taxYear : null, "$.stateIncomeTaxRulesets", errors)
    : [];

  if (isV2 && federalIncomeTax && !federalIncomeTax.federalEitcCompletedPhaseoutByStatusCents) {
    stateIncomeTaxRulesets.forEach((packet, index) => {
      const hasEitcDep = packet.federalCreditDependencies?.some((dep) => dep.credit === "FEDERAL_EITC");
      if (hasEitcDep && packet.runtimeAuthorization === "AUTHORIZED") {
        errors.push({
          path: `$.stateIncomeTaxRulesets[${index}].federalCreditDependencies`,
          message: `Runtime-authorized state packet '${packet.stateCode}' declares a FEDERAL_EITC dependency, which requires federalIncomeTax.federalEitcCompletedPhaseoutByStatusCents on the parent ruleset.`,
        });
      }
    });
  }

  if (errors.length || !id || !version || !validTaxYear || !effectiveStart || !effectiveEnd || !federalIncomeTax || !payrollTax) return { ok: false, errors };

  if (isV2) {
    return {
      ok: true,
      value: {
        schemaVersion: TAX_RULESET_SCHEMA_VERSION_V2,
        rulesetKey: TAX_RULESET_KEY_US_W2_INCOME_PAYROLL,
        id,
        taxYear,
        version,
        effectiveStart,
        effectiveEnd,
        sources,
        federalIncomeTax,
        payrollTax,
        supportedStateWageTaxTreatments,
        stateIncomeTaxRulesets,
      },
    };
  }

  return {
    ok: true,
    value: {
      schemaVersion: TAX_RULESET_SCHEMA_VERSION,
      rulesetKey: TAX_RULESET_KEY_US_W2_INCOME_PAYROLL,
      id,
      taxYear,
      version,
      effectiveStart,
      effectiveEnd,
      sources,
      federalIncomeTax,
      payrollTax,
      supportedStateWageTaxTreatments,
    },
  };
}
