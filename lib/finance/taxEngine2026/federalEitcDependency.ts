/**
 * FIN-01-TAX-015C.2 / FIN-01-TAX-015C.4 — Reusable, Year-Agnostic Federal EITC Dependency Evaluator.
 *
 * Architectural boundary:
 * - Contains ZERO hardcoded tax-year-specific dollar amounts or IRS Rev. Proc. constants.
 * - Requires an explicitly bound, tax-year-compatible immutable annual federal ruleset
 *   (`boundFederalRuleset: TakeHomeTaxRuleset`) carrying verified provenance and
 *   `federalEitcCompletedPhaseoutByStatusCents`.
 * - Intentionally disallows detached threshold overrides or implicit latest-ruleset fallback,
 *   ensuring historical rulesets (such as immutable 2026.1 / 2026.2) can never accidentally
 *   inherit candidate or newer-version federal parameters.
 * - Evaluates whether federal IRC § 32 Earned Income Tax Credit (and therefore any
 *   dependent state credit such as PA WPTC, IN EITC, IA EITC, or MI EITC) is
 *   conclusively $0 using the statutory federal income basis:
 *     max(federalAGI, federalEarnedIncome) >= completedPhaseoutThresholdCents
 *   in exact cents.
 * - Never substitutes gross W-2 wages, state taxable compensation (e.g., PA Box 16),
 *   or incomplete/unconfirmed AGI.
 * - Fails closed whenever the bound federal ruleset is missing/malformed, tax year
 *   mismatches, ruleset EITC parameters are absent/malformed, federal income facts are
 *   missing/incomplete, or income is strictly below the threshold (including one cent below,
 *   respecting IRC § 6102 optional exact-cent reporting).
 */

import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  FILING_STATUSES,
  type FilingStatus,
  type TakeHomeTaxRuleset,
} from "@/lib/finance/takeHomePay/types";
import type { StateFederalCreditDependencyDeclaration } from "@/lib/finance/taxRules/types";

export type FederalEitcDependencyFailureCode =
  | "MISSING_BOUND_FEDERAL_RULESET"
  | "RULESET_TAX_YEAR_MISMATCH"
  | "MISSING_OR_MALFORMED_RULESET_PARAMETERS"
  | "MALFORMED_DEPENDENCY_DECLARATION"
  | "INCOMPLETE_FEDERAL_INCOME_BASIS"
  | "MISSING_OR_INVALID_FEDERAL_AGI"
  | "INVALID_FEDERAL_EARNED_INCOME"
  | "BELOW_COMPLETED_PHASEOUT_THRESHOLD";

export type BoundFederalRulesetProvenance = Readonly<{
  taxYear: number;
  rulesetId: string;
  version: string;
}>;

export type FederalEitcDependencyEvaluationInput = Readonly<{
  taxYear: number;
  filingStatus: FilingStatus;
  /**
   * Explicitly bound immutable annual federal ruleset matching `taxYear`.
   * Detached threshold overrides and implicit latest-ruleset fallback are intentionally disallowed.
   */
  boundFederalRuleset?: TakeHomeTaxRuleset | null;
  /**
   * Confirmed complete federal Adjusted Gross Income (Form 1040 Line 11) in exact cents.
   * Never substitute gross W-2 wages or state-modified wages.
   */
  federalAgiCents?: MoneyCents | null;
  /**
   * Optional confirmed federal earned income (IRC § 32(c)(2)) in exact cents.
   * When supplied, IRC § 32(a)(2)(B) evaluates completed phaseout against
   * `max(federalAgiCents, federalEarnedIncomeCents)`.
   */
  federalEarnedIncomeCents?: MoneyCents | null;
  /**
   * Explicit completeness flag for federal AGI. When `false`, evaluator fails closed
   * even if `federalAgiCents` is numerically above the threshold.
   */
  federalIncomeBasisComplete?: boolean;
}>;

export type FederalEitcDependencyEvaluationResult =
  | Readonly<{
      conclusivelyZero: true;
      effectiveIncomeCents: MoneyCents;
      thresholdCents: MoneyCents;
      rulesetProvenance: BoundFederalRulesetProvenance;
      failureCode: null;
      reason: null;
    }>
  | Readonly<{
      conclusivelyZero: false;
      effectiveIncomeCents: MoneyCents | null;
      thresholdCents: MoneyCents | null;
      rulesetProvenance: BoundFederalRulesetProvenance | null;
      failureCode: FederalEitcDependencyFailureCode;
      reason: string;
    }>;

function isValidPositiveCents(value: unknown): value is MoneyCents {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isValidNonNegativeCents(value: unknown): value is MoneyCents {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isNonEmptyTrimmedString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value === value.trim();
}

function extractValidatedRulesetProvenance(
  ruleset: unknown,
): BoundFederalRulesetProvenance | null {
  if (typeof ruleset !== "object" || ruleset === null || Array.isArray(ruleset)) {
    return null;
  }
  const candidate = ruleset as Partial<TakeHomeTaxRuleset>;
  if (
    typeof candidate.year !== "number" ||
    !Number.isSafeInteger(candidate.year) ||
    !isNonEmptyTrimmedString(candidate.id) ||
    !isNonEmptyTrimmedString(candidate.version) ||
    typeof candidate.provenance !== "object" ||
    candidate.provenance === null ||
    !isNonEmptyTrimmedString(candidate.provenance.rulesetId) ||
    !isNonEmptyTrimmedString(candidate.provenance.version) ||
    candidate.id !== candidate.provenance.rulesetId ||
    candidate.version !== candidate.provenance.version
  ) {
    return null;
  }
  return {
    taxYear: candidate.year,
    rulesetId: candidate.provenance.rulesetId,
    version: candidate.provenance.version,
  };
}

/**
 * Validates that an annual federal ruleset's `federalEitcCompletedPhaseoutByStatusCents`
 * table contains strictly positive safe-integer cent thresholds for every filing status.
 */
export function isValidFederalEitcCompletedPhaseoutTable(
  table: unknown,
): table is Readonly<Record<FilingStatus, MoneyCents>> {
  if (typeof table !== "object" || table === null || Array.isArray(table)) {
    return false;
  }
  const record = table as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== FILING_STATUSES.length) {
    return false;
  }
  for (const status of FILING_STATUSES) {
    if (!Object.prototype.hasOwnProperty.call(record, status)) {
      return false;
    }
    if (!isValidPositiveCents(record[status])) {
      return false;
    }
  }
  return true;
}

/**
 * Evaluates whether federal IRC § 32 EITC is conclusively $0 for the given tax year,
 * filing status, explicitly bound immutable federal ruleset, and confirmed federal income basis.
 */
export function evaluateFederalEitcCompletedPhaseout(
  input: FederalEitcDependencyEvaluationInput,
): FederalEitcDependencyEvaluationResult {
  const provenance = extractValidatedRulesetProvenance(input.boundFederalRuleset);
  if (!provenance || !input.boundFederalRuleset) {
    return {
      conclusivelyZero: false,
      effectiveIncomeCents: null,
      thresholdCents: null,
      rulesetProvenance: null,
      failureCode: "MISSING_BOUND_FEDERAL_RULESET",
      reason:
        "An explicitly bound immutable annual federal ruleset with valid provenance is required to evaluate federal EITC completed phaseout; static fallback and detached threshold overrides are disallowed.",
    };
  }

  if (!Number.isSafeInteger(input.taxYear) || provenance.taxYear !== input.taxYear) {
    return {
      conclusivelyZero: false,
      effectiveIncomeCents: null,
      thresholdCents: null,
      rulesetProvenance: provenance,
      failureCode: "RULESET_TAX_YEAR_MISMATCH",
      reason: `Bound annual federal ruleset '${provenance.rulesetId}' (${provenance.version}, tax year ${provenance.taxYear}) does not match requested tax year ${String(input.taxYear)}.`,
    };
  }

  const completedPhaseoutByStatusCents =
    input.boundFederalRuleset.federalEitcCompletedPhaseoutByStatusCents;
  if (!isValidFederalEitcCompletedPhaseoutTable(completedPhaseoutByStatusCents)) {
    return {
      conclusivelyZero: false,
      effectiveIncomeCents: null,
      thresholdCents: null,
      rulesetProvenance: provenance,
      failureCode: "MISSING_OR_MALFORMED_RULESET_PARAMETERS",
      reason: `Authoritative federal EITC completed-phaseout thresholds are absent or invalid in bound annual federal ruleset '${provenance.rulesetId}' (${provenance.version}).`,
    };
  }

  const thresholdCents = completedPhaseoutByStatusCents[input.filingStatus];
  if (!isValidPositiveCents(thresholdCents)) {
    return {
      conclusivelyZero: false,
      effectiveIncomeCents: null,
      thresholdCents: null,
      rulesetProvenance: provenance,
      failureCode: "MISSING_OR_MALFORMED_RULESET_PARAMETERS",
      reason: `Authoritative federal EITC completed-phaseout threshold is unavailable for filing status '${input.filingStatus}' in bound ruleset '${provenance.rulesetId}' (${provenance.version}).`,
    };
  }

  if (input.federalIncomeBasisComplete === false) {
    return {
      conclusivelyZero: false,
      effectiveIncomeCents: null,
      thresholdCents,
      rulesetProvenance: provenance,
      failureCode: "INCOMPLETE_FEDERAL_INCOME_BASIS",
      reason:
        "Complete federal Adjusted Gross Income is unavailable, so federal EITC completed phaseout cannot be conclusively verified.",
    };
  }

  if (!isValidNonNegativeCents(input.federalAgiCents)) {
    return {
      conclusivelyZero: false,
      effectiveIncomeCents: null,
      thresholdCents,
      rulesetProvenance: provenance,
      failureCode: "MISSING_OR_INVALID_FEDERAL_AGI",
      reason:
        "Valid federal Adjusted Gross Income is required to verify federal EITC completed phaseout; gross wages or state taxable compensation cannot be substituted.",
    };
  }

  let effectiveIncomeCents: MoneyCents = input.federalAgiCents;
  if (input.federalEarnedIncomeCents !== undefined && input.federalEarnedIncomeCents !== null) {
    if (!isValidNonNegativeCents(input.federalEarnedIncomeCents)) {
      return {
        conclusivelyZero: false,
        effectiveIncomeCents: null,
        thresholdCents,
        rulesetProvenance: provenance,
        failureCode: "INVALID_FEDERAL_EARNED_INCOME",
        reason:
          "Federal earned income must be a valid non-negative amount in cents when supplied for IRC § 32 completed-phaseout evaluation.",
      };
    }
    if (input.federalEarnedIncomeCents > effectiveIncomeCents) {
      effectiveIncomeCents = input.federalEarnedIncomeCents;
    }
  }

  // Exact-cent comparison: under IRC § 6102 optional exact-cent reporting, even $0.01 below
  // the published completed-phaseout amount remains potentially EITC-eligible and must fail closed.
  if (effectiveIncomeCents >= thresholdCents) {
    return {
      conclusivelyZero: true,
      effectiveIncomeCents,
      thresholdCents,
      rulesetProvenance: provenance,
      failureCode: null,
      reason: null,
    };
  }

  return {
    conclusivelyZero: false,
    effectiveIncomeCents,
    thresholdCents,
    rulesetProvenance: provenance,
    failureCode: "BELOW_COMPLETED_PHASEOUT_THRESHOLD",
    reason:
      "Confirmed federal income is below the annual federal EITC completed-phaseout ceiling for this filing status, so federal EITC eligibility and amount remain material.",
  };
}

export type StateFederalCreditDependencyCheckOutcome =
  | Readonly<{ satisfied: true }>
  | Readonly<{
      satisfied: false;
      missingFactKey: string;
      reason: string;
      failureCode: FederalEitcDependencyFailureCode;
    }>;

/**
 * Evaluates all declared `federalCreditDependencies` on a state parameter packet against
 * the explicitly bound immutable annual federal ruleset and confirmed federal income basis.
 */
export function evaluateStateFederalCreditDependencies(
  dependencies: readonly StateFederalCreditDependencyDeclaration[] | undefined,
  input: FederalEitcDependencyEvaluationInput,
): StateFederalCreditDependencyCheckOutcome {
  if (dependencies === undefined) {
    return { satisfied: true };
  }
  if (!Array.isArray(dependencies)) {
    return {
      satisfied: false,
      missingFactKey: "federalCreditDependencies",
      reason: "State packet federalCreditDependencies declaration is malformed and cannot be evaluated safely.",
      failureCode: "MALFORMED_DEPENDENCY_DECLARATION",
    };
  }
  if (dependencies.length === 0) {
    return { satisfied: true };
  }

  for (const dependency of dependencies) {
    if (
      typeof dependency !== "object" ||
      dependency === null ||
      !isNonEmptyTrimmedString(dependency.stateCreditName) ||
      !isNonEmptyTrimmedString(dependency.missingFactKey) ||
      !isNonEmptyTrimmedString(dependency.failClosedReason)
    ) {
      return {
        satisfied: false,
        missingFactKey:
          typeof dependency === "object" &&
          dependency !== null &&
          isNonEmptyTrimmedString(dependency.missingFactKey)
            ? dependency.missingFactKey
            : "federalCreditDependencies",
        reason: "State packet federalCreditDependencies entry is incomplete or malformed.",
        failureCode: "MALFORMED_DEPENDENCY_DECLARATION",
      };
    }

    if (dependency.credit === "FEDERAL_EITC") {
      const evaluated = evaluateFederalEitcCompletedPhaseout(input);
      if (!evaluated.conclusivelyZero) {
        const reason =
          evaluated.failureCode === "BELOW_COMPLETED_PHASEOUT_THRESHOLD"
            ? dependency.failClosedReason
            : `${dependency.stateCreditName} depends on federal EITC completed phaseout: ${evaluated.reason}`;
        return {
          satisfied: false,
          missingFactKey: dependency.missingFactKey,
          reason,
          failureCode: evaluated.failureCode,
        };
      }
    } else {
      return {
        satisfied: false,
        missingFactKey: dependency.missingFactKey,
        reason: `Unsupported federal credit dependency '${String(dependency.credit)}' declared for ${dependency.stateCreditName}.`,
        failureCode: "MALFORMED_DEPENDENCY_DECLARATION",
      };
    }
  }

  return { satisfied: true };
}
