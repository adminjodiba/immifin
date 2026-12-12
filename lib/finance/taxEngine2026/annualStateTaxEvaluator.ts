/**
 * FIN-01-ARCH-001 — Year-Agnostic Reusable Annual State Income Tax Evaluator.
 *
 * Architectural boundary:
 * - Contains ONLY reusable, stateless statutory calculation logic (marginal
 *   brackets, linear/step/sliding-scale phaseouts, tiered exemptions, federal
 *   tax deductions, surtaxes, recapture tables, and fail-closed guards).
 * - Contains ZERO tax-year-specific annual monetary parameters. All annual
 *   CPI-indexed thresholds, standard deductions, exemption amounts, rates, and
 *   bracket tables live in serializable `AnnualStateIncomeTaxParameterPacket`
 *   data (e.g., `provisionalStateParameterPackets2026.ts` or a future 2027 JSON
 *   `CanonicalTaxRulesetV2` packet).
 * - Never activates state income tax at runtime: callers and validators enforce
 *   `runtimeAuthorization: "NOT_AUTHORIZED"` / `reviewerAttested: false` until
 *   independently attested and explicitly authorized.
 * - Fails closed on tax-year mismatch, missing residency confirmation, missing
 *   required federal deduction inputs, or statutory missing-fact guards (e.g. SC
 *   dependent exemption).
 */

import { addCents, scaleCents, type MoneyCents } from "@/lib/finance/calculationFoundation";
import type { FilingStatus, TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";
import {
  validateStateSpecificInputBundle,
  type HouseholdStateSpecificInputKey,
  type StateSpecificInputBundle,
} from "@/lib/finance/taxInputs";
import {
  TAX_RULESET_SCHEMA_VERSION_V2,
  type AnnualStateIncomeTaxParameterPacket,
  type CanonicalTaxRulesetV1,
  type CanonicalTaxRulesetV2,
  type PublishedStateTaxBracketRow,
} from "@/lib/finance/taxRules/types";
import { evaluateStateFederalCreditDependencies } from "./federalEitcDependency";

export { PROVISIONAL_2026_STATE_PARAMETER_PACKETS } from "./provisionalStateParameterPackets2026";

export type EvaluateAnnualStateIncomeTaxInput = Readonly<{
  taxYear: number;
  filingStatus: FilingStatus;
  federalAgiCents: MoneyCents;
  federalTaxableIncomeCents: MoneyCents;
  w2GrossWagesCents: MoneyCents;
  qualifyingDependentCount: number;
  fullYearResidentConfirmed: boolean;
  /** Optional explicitly declared work state code; a different work state fails closed conservatively. */
  workStateCode?: string | null;
  /** Optional extended profile inputs used by states with child, dependent-filer, multi-earner, or federal-tax-deduction rules. */
  qualifyingChildCount?: number;
  taxpayerCanBeClaimedAsDependent?: boolean;
  earnerWagesCents?: readonly MoneyCents[];
  federalStandardDeductionCents?: MoneyCents;
  ordinaryFederalIncomeTaxCents?: MoneyCents;
  firstTimeAdditionalDependentChildCount?: number;
  stateModifiedWagesCents?: MoneyCents;
  /** Explicit household & per-earner state-specific inputs (omitted keys never coerce to 0 or false). */
  stateSpecificInputs?: StateSpecificInputBundle;
  /**
   * Explicitly bound immutable annual federal ruleset (`TakeHomeTaxRuleset`) matching `taxYear`.
   * Required whenever `packet.federalCreditDependencies` declares `FEDERAL_EITC`; omitted,
   * tax-year-mismatched, or parameter-absent rulesets (including historical 2026.1 / 2026.2)
   * fail closed. Detached threshold overrides are intentionally disallowed.
   */
  federalRuleset?: TakeHomeTaxRuleset | null;
  /** Optional confirmed federal earned income in exact cents (IRC § 32(a)(2)(B) tests max(AGI, earned income)). */
  federalEarnedIncomeCents?: MoneyCents | null;
  /** Explicit completeness flag for federal AGI; `false` forces fail-closed on federal credit dependencies. */
  federalIncomeBasisComplete?: boolean;
}>;

export type EvaluatedAnnualStateIncomeTax = Readonly<{
  stateCode: string;
  taxYear: number;
  calculable: boolean;
  taxableIncomeCents: MoneyCents | null;
  baseTaxCents: MoneyCents | null;
  surtaxCents: MoneyCents | null;
  taxBeforeCreditsCents: MoneyCents | null;
  nonrefundableCreditsCents: MoneyCents | null;
  estimatedTaxAfterCreditsCents: MoneyCents | null;
  missingFactKeys: readonly string[];
  unsupportedReason: string | null;
}>;

const ZERO = 0 as MoneyCents;
const cents = (value: number): MoneyCents => value as MoneyCents;
const dollars = (value: number): MoneyCents => cents(Math.round(value * 100));

function valueOrThrow(value: ReturnType<typeof addCents> | ReturnType<typeof scaleCents>): MoneyCents {
  if (value.status !== "ok") {
    throw new Error("Annual state tax evaluation exceeded the supported safe-integer money range.");
  }
  return value.value;
}

function sumCents(values: readonly MoneyCents[]): MoneyCents {
  return values.reduce((total, value) => valueOrThrow(addCents(total, value)), ZERO);
}

function floorCents(value: number): MoneyCents {
  return cents(Math.max(0, Math.round(value)));
}

function ratePpmToDecimal(ratePpm: number): string {
  const whole = Math.floor(ratePpm / 1_000_000);
  const frac = String(ratePpm % 1_000_000).padStart(6, "0");
  return `${whole}.${frac}`;
}

function scaleByPpm(amount: MoneyCents, ratePpm: number, label: string): MoneyCents {
  return valueOrThrow(scaleCents(amount, ratePpmToDecimal(ratePpm), label));
}

function ratioReduceCents(base: MoneyCents, excess: number, span: number): MoneyCents {
  if (excess <= 0 || span <= 0) return ZERO;
  if (excess >= span) return base;
  const num = BigInt(base) * BigInt(excess);
  const den = BigInt(span);
  return cents(Number((num * BigInt(2) + den) / (den * BigInt(2))));
}

function statusParamKey(prefix: string, status: FilingStatus, suffix = "Cents"): string {
  const statusTag =
    status === "single"
      ? "Single"
      : status === "marriedFilingJointly"
        ? "Mfj"
        : status === "marriedFilingSeparately"
          ? "Mfs"
          : "Hoh";
  return `${prefix}${statusTag}${suffix}`;
}

function optionalNumberParam(
  params: Readonly<Record<string, number | string | boolean>>,
  key: string,
): number | null {
  const raw = params[key];
  return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
}

function optionalStringParam(
  params: Readonly<Record<string, number | string | boolean>>,
  key: string,
): string | null {
  const raw = params[key];
  return typeof raw === "string" && raw.length > 0 ? raw : null;
}

function optionalBoolParam(
  params: Readonly<Record<string, number | string | boolean>>,
  key: string,
): boolean {
  return params[key] === true;
}

function failClosed(
  packet: AnnualStateIncomeTaxParameterPacket,
  reason: string,
  missingFactKeys: readonly string[],
): EvaluatedAnnualStateIncomeTax {
  return {
    stateCode: packet.stateCode,
    taxYear: packet.taxYear,
    calculable: false,
    taxableIncomeCents: null,
    baseTaxCents: null,
    surtaxCents: null,
    taxBeforeCreditsCents: null,
    nonrefundableCreditsCents: null,
    estimatedTaxAfterCreditsCents: null,
    missingFactKeys,
    unsupportedReason: reason,
  };
}

function beforeCreditFailClosed(
  packet: AnnualStateIncomeTaxParameterPacket,
  taxableIncomeCents: MoneyCents,
  baseTaxCents: MoneyCents,
  surtaxCents: MoneyCents,
  taxBeforeCreditsCents: MoneyCents,
  reason: string,
  missingFactKeys: readonly string[],
): EvaluatedAnnualStateIncomeTax {
  return {
    stateCode: packet.stateCode,
    taxYear: packet.taxYear,
    calculable: false,
    taxableIncomeCents,
    baseTaxCents,
    surtaxCents,
    taxBeforeCreditsCents,
    nonrefundableCreditsCents: null,
    estimatedTaxAfterCreditsCents: null,
    missingFactKeys,
    unsupportedReason: reason,
  };
}

function evaluateMarginalSchedule(
  taxable: MoneyCents,
  rows: readonly PublishedStateTaxBracketRow[],
): MoneyCents {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i];
    if (taxable >= row.lowerCents) {
      const excess = cents(taxable - row.lowerCents);
      const marginal = scaleByPpm(excess, row.ratePpm, "annual-state-marginal-tax");
      return valueOrThrow(addCents(row.baseTaxCents, marginal));
    }
  }
  return ZERO;
}

/**
 * Parses threshold bands encoded as `"<=4000000:240000;<75000000:190000;*:0"`
 * (upper bound in cents with `<=`, `<`, or `*` wildcard -> numeric value).
 */
function lookupCentsBand(encoded: string, valueCents: number): number {
  for (const segment of encoded.split(";")) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) continue;
    const cond = trimmed.slice(0, colonIdx).trim();
    const out = Number(trimmed.slice(colonIdx + 1).trim());
    if (!Number.isFinite(out)) continue;
    if (cond === "*") return out;
    if (cond.startsWith("<=")) {
      const limit = Number(cond.slice(2));
      if (valueCents <= limit) return out;
    } else if (cond.startsWith("<")) {
      const limit = Number(cond.slice(1));
      if (valueCents < limit) return out;
    }
  }
  return 0;
}

function evaluateRateSlidingScale(
  params: Readonly<Record<string, number | string | boolean>>,
  baseStdByStatus: Record<FilingStatus, MoneyCents>,
  status: FilingStatus,
  agi: MoneyCents,
): MoneyCents {
  const evalFor = (s: FilingStatus): MoneyCents => {
    const base = baseStdByStatus[s];
    const start = optionalNumberParam(params, statusParamKey("stdDedSlideStart", s));
    const end = optionalNumberParam(params, statusParamKey("stdDedSlideEnd", s));
    const ratePpm = optionalNumberParam(params, statusParamKey("stdDedSlideRate", s, "Ppm"));
    if (start === null || ratePpm === null) return base;
    if (agi <= start) return base;
    if (end !== null && agi > end) return ZERO;
    return floorCents(base - scaleByPpm(cents(agi - start), ratePpm, "annual-state-std-ded-slide"));
  };

  if (status === "headOfHousehold") {
    const hohFallbackAbove = optionalNumberParam(params, "stdDedSlideHohFallbackToSingleAboveCents");
    if (hohFallbackAbove !== null && agi > hohFallbackAbove) {
      return evalFor("single");
    }
  }
  return evalFor(status);
}

function evaluateStepSlidingScaleStdDed(
  params: Readonly<Record<string, number | string | boolean>>,
  baseStd: MoneyCents,
  status: FilingStatus,
  agi: MoneyCents,
): MoneyCents {
  const start = optionalNumberParam(params, statusParamKey("stdDedStepStart", status));
  const end = optionalNumberParam(params, statusParamKey("stdDedStepEnd", status));
  const stepSize = optionalNumberParam(params, statusParamKey("stdDedStepSize", status));
  const minCents = optionalNumberParam(params, statusParamKey("stdDedStepMin", status));
  const decTenthsDollars = optionalNumberParam(params, statusParamKey("stdDedStepDecrement", status, "TenthsDollars"));
  if (start === null || end === null || stepSize === null || minCents === null || decTenthsDollars === null) {
    return baseStd;
  }
  if (agi < start) return baseStd;
  if (agi >= end) return cents(minCents);
  const step = Math.floor((agi - start) / stepSize) + 1;
  const maxDollars = Math.round(baseStd / 100);
  const minDollars = Math.round(minCents / 100);
  const reductionDollars = Math.round((step * decTenthsDollars) / 10);
  return dollars(Math.max(minDollars, maxDollars - reductionDollars));
}

function evaluateStandardDeduction(
  packet: AnnualStateIncomeTaxParameterPacket,
  status: FilingStatus,
  agi: MoneyCents,
  wages: MoneyCents,
  taxpayerCanBeClaimedAsDependent: boolean,
): MoneyCents {
  const params = packet.stateSpecificParameters;
  let stdDed = packet.standardDeductionByStatus ? packet.standardDeductionByStatus[status] : ZERO;

  const depSingleStd = optionalNumberParam(params, "dependentFilerSingleStdDedCents");
  if (taxpayerCanBeClaimedAsDependent && status === "single" && depSingleStd !== null) {
    stdDed = cents(depSingleStd);
  }

  const depMin = optionalNumberParam(params, "dependentFilerStdDedMinCents");
  const depEarnedAdd = optionalNumberParam(params, "dependentFilerStdDedEarnedAddCents");
  const depCapAfterPhaseout = optionalBoolParam(params, "stdDedDependentCapAfterPhaseout");

  if (taxpayerCanBeClaimedAsDependent && !depCapAfterPhaseout && depMin !== null && depEarnedAdd !== null) {
    stdDed = cents(Math.min(stdDed, Math.max(depMin, valueOrThrow(addCents(wages, cents(depEarnedAdd))))));
  }

  // Sliding scale (rate-based, e.g., WI)
  if (
    packet.standardDeductionByStatus &&
    optionalNumberParam(params, statusParamKey("stdDedSlideStart", status)) !== null
  ) {
    stdDed = evaluateRateSlidingScale(params, packet.standardDeductionByStatus, status, agi);
  }

  // Sliding scale (step-down, e.g., AL)
  if (optionalNumberParam(params, statusParamKey("stdDedStepStart", status)) !== null) {
    stdDed = evaluateStepSlidingScaleStdDed(params, stdDed, status, agi);
  }

  // Linear ratio phaseout (e.g., ME, SC)
  const stdStart = optionalNumberParam(params, statusParamKey("stdDedPhaseoutStart", status));
  const stdSpan = optionalNumberParam(params, statusParamKey("stdDedPhaseoutSpan", status));
  if (stdDed > 0 && stdStart !== null && stdSpan !== null && stdSpan > 0) {
    stdDed = floorCents(stdDed - ratioReduceCents(stdDed, agi - stdStart, stdSpan));
  }

  // Two-tier marginal reduction with max cap (e.g., MN)
  const t1 = optionalNumberParam(params, statusParamKey("stdDedTier1Start", status));
  const t2 = optionalNumberParam(params, statusParamKey("stdDedTier2Start", status));
  const r1Ppm = optionalNumberParam(params, "stdDedTier1RatePpm");
  const r2Ppm = optionalNumberParam(params, "stdDedTier2RatePpm");
  const maxRedPpm = optionalNumberParam(params, "stdDedMaxReductionPpm");
  if (stdDed > 0 && t1 !== null && t2 !== null && r1Ppm !== null && r2Ppm !== null && maxRedPpm !== null && agi > t1) {
    const tier1 = scaleByPpm(cents(Math.min(agi, t2) - t1), r1Ppm, "annual-state-std-ded-tier1");
    const tier2 = agi > t2 ? scaleByPpm(cents(agi - t2), r2Ppm, "annual-state-std-ded-tier2") : ZERO;
    const maxReduction = scaleByPpm(stdDed, maxRedPpm, "annual-state-std-ded-max-reduction");
    const totalReduction = cents(Math.min(maxReduction, valueOrThrow(addCents(tier1, tier2))));
    stdDed = floorCents(stdDed - totalReduction);
  }

  if (taxpayerCanBeClaimedAsDependent && depCapAfterPhaseout && depMin !== null && depEarnedAdd !== null) {
    stdDed = cents(Math.min(stdDed, Math.max(depMin, valueOrThrow(addCents(wages, cents(depEarnedAdd))))));
  }

  return stdDed;
}

function evaluateExemptions(
  packet: AnnualStateIncomeTaxParameterPacket,
  status: FilingStatus,
  agi: MoneyCents,
  qualifyingDependentCount: number,
  qualifyingChildCount: number,
  firstTimeAdditionalDependentChildCount: number,
  dependentUnderSixCount: number,
  taxpayerCanBeClaimedAsDependent: boolean,
): Readonly<{ personalExemption: MoneyCents; dependentExemption: MoneyCents }> {
  const params = packet.stateSpecificParameters;

  // Fixed replacement exemption for dependent filers (e.g., WV $500)
  const depFilerFixed = optionalNumberParam(params, "dependentFilerFixedExemptionCents");
  if (taxpayerCanBeClaimedAsDependent && depFilerFixed !== null) {
    return { personalExemption: cents(depFilerFixed), dependentExemption: ZERO };
  }

  // AGI cliff elimination (e.g., IL)
  const exemptionCliff = optionalNumberParam(params, statusParamKey("exemptionAgiCliff", status));
  if (exemptionCliff !== null && agi > exemptionCliff) {
    return { personalExemption: ZERO, dependentExemption: ZERO };
  }

  const selfCount = taxpayerCanBeClaimedAsDependent && optionalBoolParam(params, "dependentFilerZeroSelfExemption") ? 0 : 1;
  const spouseCount = status === "marriedFilingJointly" ? 1 : 0;
  const totalPersonCount = selfCount + spouseCount + qualifyingDependentCount;

  // AGI-tiered per-person exemptions (e.g., OH, MD)
  const tieredPersonBands =
    optionalStringParam(params, statusParamKey("tieredExemptionBands", status, "")) ??
    optionalStringParam(params, "tieredExemptionBands");
  if (tieredPersonBands !== null) {
    const perPerson = lookupCentsBand(tieredPersonBands, agi);
    return {
      personalExemption: cents(perPerson * (selfCount + spouseCount)),
      dependentExemption: cents(perPerson * qualifyingDependentCount),
    };
  }

  // Linear AGI phaseout per-person exemption (e.g., NM Low- and Middle-Income exemption)
  const perPersonBase = optionalNumberParam(params, "perPersonExPhaseoutBaseCents");
  const perPersonStart = optionalNumberParam(params, statusParamKey("perPersonExPhaseoutStart", status));
  const perPersonRatePpm = optionalNumberParam(params, statusParamKey("perPersonExPhaseoutRate", status, "Ppm"));
  if (perPersonBase !== null && perPersonStart !== null && perPersonRatePpm !== null) {
    const perPerson =
      agi <= perPersonStart
        ? cents(perPersonBase)
        : floorCents(
            perPersonBase - scaleByPpm(cents(agi - perPersonStart), perPersonRatePpm, "annual-state-per-person-ex-phaseout"),
          );
    return {
      personalExemption: cents(perPerson * totalPersonCount),
      dependentExemption: ZERO,
    };
  }

  let personalExemption = packet.personalExemptionByStatus ? packet.personalExemptionByStatus[status] : ZERO;

  // Zero out self exemption when taxpayer can be claimed as dependent (e.g., ME, OK, RI, WI, VT, HI)
  if (taxpayerCanBeClaimedAsDependent && optionalBoolParam(params, "dependentFilerZeroSelfExemption")) {
    const selfExCents = optionalNumberParam(params, "selfExemptionCents");
    if (selfExCents !== null) {
      personalExemption = floorCents(personalExemption - selfExCents);
    }
  }

  // Step-down personal exemption (e.g., CT Table A)
  const exStepStart = optionalNumberParam(params, statusParamKey("personalExStepStart", status));
  const exStepSize = optionalNumberParam(params, "personalExStepSizeCents");
  const exStepDec = optionalNumberParam(params, "personalExStepDecrementCents");
  if (personalExemption > 0 && exStepStart !== null && exStepSize !== null && exStepDec !== null && agi > exStepStart) {
    const steps = Math.ceil((agi - exStepStart) / exStepSize);
    personalExemption = floorCents(personalExemption - steps * exStepDec);
  }

  // Linear ratio personal exemption phaseout (e.g., ME)
  const exStart = optionalNumberParam(params, statusParamKey("personalExPhaseoutStart", status));
  const exSpan = optionalNumberParam(params, statusParamKey("personalExPhaseoutSpan", status));
  if (personalExemption > 0 && exStart !== null && exSpan !== null && exSpan > 0) {
    personalExemption = floorCents(
      personalExemption - ratioReduceCents(personalExemption, agi - exStart, exSpan),
    );
  }

  // Dependent / child exemptions
  let dependentExemption = ZERO;
  const tieredDepBands = optionalStringParam(params, "tieredDependentExemptionBands");
  if (tieredDepBands !== null) {
    const perDep = lookupCentsBand(tieredDepBands, agi);
    dependentExemption = cents(perDep * qualifyingDependentCount);
  } else if (
    !(taxpayerCanBeClaimedAsDependent && optionalBoolParam(params, "dependentFilerZeroDependentExemption")) &&
    packet.dependentExemptionCents !== null
  ) {
    dependentExemption = cents(packet.dependentExemptionCents * qualifyingDependentCount);
  }

  // Step-percentage dependent exemption phaseout (e.g., MN)
  const depStart = optionalNumberParam(params, statusParamKey("depExPhaseoutStart", status));
  const depStep = optionalNumberParam(params, statusParamKey("depExPhaseoutStep", status));
  const depMaxExcess = optionalNumberParam(params, statusParamKey("depExPhaseoutMaxExcess", status));
  const depStepPct = optionalNumberParam(params, "depExPhaseoutStepPct");
  if (
    dependentExemption > 0 &&
    depStart !== null &&
    depStep !== null &&
    depMaxExcess !== null &&
    depStepPct !== null &&
    agi > depStart
  ) {
    const excess = agi - depStart;
    if (excess > depMaxExcess) {
      dependentExemption = ZERO;
    } else {
      const steps = Math.ceil(excess / depStep);
      const retainPct = Math.max(0, 100 - steps * depStepPct);
      dependentExemption = scaleByPpm(dependentExemption, retainPct * 10_000, "annual-state-dep-ex-phaseout");
    }
  }

  // AGI-banded per-child deduction (e.g., NC)
  const childBands = optionalStringParam(params, statusParamKey("childDeductionBands", status, ""));
  if (childBands !== null && qualifyingChildCount > 0) {
    const perChild = lookupCentsBand(childBands, agi);
    dependentExemption = valueOrThrow(addCents(dependentExemption, cents(perChild * qualifyingChildCount)));
  }

  // Additional qualifying child & first-time child exemptions (e.g., IN)
  const addChildEx = optionalNumberParam(params, "additionalChildExemptionCents");
  if (addChildEx !== null && qualifyingChildCount > 0) {
    dependentExemption = valueOrThrow(addCents(dependentExemption, cents(addChildEx * qualifyingChildCount)));
  }
  const firstTimeChildEx = optionalNumberParam(params, "firstTimeAdditionalChildExemptionCents");
  if (firstTimeChildEx !== null && firstTimeAdditionalDependentChildCount > 0) {
    dependentExemption = valueOrThrow(
      addCents(dependentExemption, cents(firstTimeChildEx * firstTimeAdditionalDependentChildCount)),
    );
  }

  // Additional exemption for qualifying dependents under age 6 (e.g., SC § 12-6-1160 once published)
  const underSixAddEx = optionalNumberParam(params, "dependentUnderSixAdditionalExemptionCents");
  if (underSixAddEx !== null && dependentUnderSixCount > 0) {
    dependentExemption = valueOrThrow(
      addCents(dependentExemption, cents(underSixAddEx * dependentUnderSixCount)),
    );
  }

  return { personalExemption, dependentExemption };
}

function evaluateCtRecapture(encodedTiers: string, maxDollars: number, agi: MoneyCents): MoneyCents {
  // Tiers encoded in ascending order: "startDollars:endDollars:stepDollars:addDollars:prevPlateauDollars;..."
  const tiers = encodedTiers
    .split(";")
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => {
      const [s, e, step, add, prevPlateau, endPlateau] = segment.split(":").map(Number);
      return { s, e, step, add, prevPlateau, endPlateau };
    });
  if (tiers.length === 0) return ZERO;
  const highest = tiers[tiers.length - 1];
  if (agi > dollars(highest.e)) return dollars(maxDollars);
  for (let i = tiers.length - 1; i >= 0; i -= 1) {
    const t = tiers[i];
    if (agi > dollars(t.e)) return dollars(t.endPlateau);
    if (agi > dollars(t.s)) {
      return dollars(t.prevPlateau + Math.ceil((agi - dollars(t.s)) / dollars(t.step)) * t.add);
    }
  }
  return ZERO;
}

function evaluateBenefitRecapture(
  rows: readonly PublishedStateTaxBracketRow[],
  encodedTiers: string,
  windowCents: number,
  agi: MoneyCents,
): MoneyCents {
  // Tiers encoded as "agiThresholdDollars:targetBracketIndex;..."
  const tiers = encodedTiers
    .split(";")
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => {
      const [thresholdDollars, bracketIdx] = segment.split(":").map(Number);
      return [thresholdDollars, bracketIdx] as const;
    });

  let totalRecapture = ZERO;
  let prevFullBenefit = ZERO;
  for (const [thresholdDollars, bracketIdx] of tiers) {
    const targetRow = rows[bracketIdx];
    const cutoffCents = targetRow.lowerCents;
    const flatAtCutoff = scaleByPpm(cutoffCents, targetRow.ratePpm, "annual-state-recapture-flat");
    const progAtCutoff = targetRow.baseTaxCents;
    const fullBenefit = floorCents(flatAtCutoff - progAtCutoff);
    const incrementalBenefit = floorCents(fullBenefit - prevFullBenefit);
    prevFullBenefit = fullBenefit;
    const thresholdCents = dollars(thresholdDollars);
    if (agi > thresholdCents) {
      const excess = agi - thresholdCents;
      totalRecapture = valueOrThrow(
        addCents(totalRecapture, ratioReduceCents(incrementalBenefit, excess, windowCents)),
      );
    }
  }
  return totalRecapture;
}

export function createCanonicalTaxRulesetV2(
  v1: CanonicalTaxRulesetV1,
  stateIncomeTaxRulesets: readonly AnnualStateIncomeTaxParameterPacket[],
  options?: Readonly<{
    federalEitcCompletedPhaseoutByStatusCents?: Record<FilingStatus, MoneyCents>;
  }>,
): CanonicalTaxRulesetV2 {
  const federalEitcCompletedPhaseoutByStatusCents =
    options?.federalEitcCompletedPhaseoutByStatusCents ??
    v1.federalIncomeTax.federalEitcCompletedPhaseoutByStatusCents;
  return {
    schemaVersion: TAX_RULESET_SCHEMA_VERSION_V2,
    rulesetKey: v1.rulesetKey,
    id: v1.id,
    taxYear: v1.taxYear,
    version: v1.version,
    effectiveStart: v1.effectiveStart,
    effectiveEnd: v1.effectiveEnd,
    sources: v1.sources,
    federalIncomeTax: {
      ...v1.federalIncomeTax,
      ...(federalEitcCompletedPhaseoutByStatusCents !== undefined
        ? { federalEitcCompletedPhaseoutByStatusCents }
        : {}),
    },
    payrollTax: v1.payrollTax,
    supportedStateWageTaxTreatments: v1.supportedStateWageTaxTreatments,
    stateIncomeTaxRulesets: [...stateIncomeTaxRulesets],
  };
}

function mergeExplicitStateSpecificInputs(
  input: EvaluateAnnualStateIncomeTaxInput,
): StateSpecificInputBundle {
  const household: Partial<Record<HouseholdStateSpecificInputKey, number | boolean>> = {
    ...(input.stateSpecificInputs?.household ?? {}),
  };
  if (
    household.taxpayerCanBeClaimedAsDependent === undefined &&
    input.taxpayerCanBeClaimedAsDependent !== undefined
  ) {
    household.taxpayerCanBeClaimedAsDependent = input.taxpayerCanBeClaimedAsDependent;
  }
  if (
    household.firstTimeAdditionalDependentChildCount === undefined &&
    input.firstTimeAdditionalDependentChildCount !== undefined
  ) {
    household.firstTimeAdditionalDependentChildCount = input.firstTimeAdditionalDependentChildCount;
  }
  return {
    ...(Object.keys(household).length > 0 ? { household } : {}),
    ...(input.stateSpecificInputs?.earners ? { earners: input.stateSpecificInputs.earners } : {}),
    ...(input.stateSpecificInputs?.confirmedForTaxYear !== undefined
      ? { confirmedForTaxYear: input.stateSpecificInputs.confirmedForTaxYear }
      : {}),
  };
}

function resolveStateModifiedWagesCents(
  earnerWages: readonly MoneyCents[],
  grossWagesTotal: MoneyCents,
  bundle: StateSpecificInputBundle,
  legacyOverrideCents?: MoneyCents,
): Readonly<{ wagesCents: MoneyCents; reducedBelowGrossWages: boolean }> {
  const hasEarnerFacts = Boolean(
    bundle.earners?.some(
      (earner) =>
        earner?.paW2Box16CompensationCents !== undefined ||
        earner?.paSupportedPreTaxHealthDeductionsCents !== undefined,
    ),
  );
  if (hasEarnerFacts) {
    let reducedBelowGrossWages = false;
    const perEarner = earnerWages.map((wage, idx) => {
      const earnerFacts = bundle.earners?.[idx];
      const box16 = earnerFacts?.paW2Box16CompensationCents;
      if (typeof box16 === "number") {
        if (box16 < wage) reducedBelowGrossWages = true;
        return cents(box16);
      }
      const preTaxDed = earnerFacts?.paSupportedPreTaxHealthDeductionsCents;
      if (typeof preTaxDed === "number") {
        if (preTaxDed > 0) reducedBelowGrossWages = true;
        return floorCents(wage - preTaxDed);
      }
      return wage;
    });
    return { wagesCents: sumCents(perEarner), reducedBelowGrossWages };
  }
  if (legacyOverrideCents !== undefined) {
    return {
      wagesCents: legacyOverrideCents,
      reducedBelowGrossWages: legacyOverrideCents < grossWagesTotal,
    };
  }
  return { wagesCents: grossWagesTotal, reducedBelowGrossWages: false };
}

function zeroStateIncomeTaxResult(
  packet: AnnualStateIncomeTaxParameterPacket,
): EvaluatedAnnualStateIncomeTax {
  return {
    stateCode: packet.stateCode,
    taxYear: packet.taxYear,
    calculable: true,
    taxableIncomeCents: ZERO,
    baseTaxCents: ZERO,
    surtaxCents: ZERO,
    taxBeforeCreditsCents: ZERO,
    nonrefundableCreditsCents: ZERO,
    estimatedTaxAfterCreditsCents: ZERO,
    missingFactKeys: [],
    unsupportedReason: null,
  };
}

export function evaluateAnnualStateIncomeTaxFromPacket(
  packet: AnnualStateIncomeTaxParameterPacket,
  input: EvaluateAnnualStateIncomeTaxInput,
): EvaluatedAnnualStateIncomeTax {
  if (input.taxYear !== packet.taxYear) {
    return failClosed(
      packet,
      `State tax parameter packet for ${packet.stateCode} applies only to tax year ${packet.taxYear}; requested tax year ${String(input.taxYear)} cannot silently reuse another year's parameters.`,
      ["taxYear"],
    );
  }

  const normalizedWorkState =
    typeof input.workStateCode === "string" && input.workStateCode.trim().length > 0
      ? input.workStateCode.trim().toUpperCase()
      : null;
  if (normalizedWorkState !== null && normalizedWorkState !== packet.stateCode) {
    return failClosed(
      packet,
      `Cross-state work (${packet.stateCode} residence with ${normalizedWorkState} work state) requires multi-state nonresident and reciprocity rules not yet modeled.`,
      [`${packet.stateCode}-${packet.taxYear}-crossStateWork`],
    );
  }

  if (!Number.isSafeInteger(input.qualifyingDependentCount) || input.qualifyingDependentCount < 0) {
    return failClosed(
      packet,
      "Qualifying dependent count must be a non-negative whole number.",
      ["qualifyingDependentCount"],
    );
  }

  const qualifyingChildCount = input.qualifyingChildCount ?? input.qualifyingDependentCount;
  if (!Number.isSafeInteger(qualifyingChildCount) || qualifyingChildCount < 0) {
    return failClosed(
      packet,
      "Qualifying child count must be a non-negative whole number.",
      ["qualifyingChildCount"],
    );
  }

  const hasNoStateIncomeTaxAuthority = packet.authorityStatus === "NO_STATE_INCOME_TAX";
  const hasNoStateRateModel = packet.rateModel.kind === "none";
  const hasNoStateTaxBase = packet.taxBase === "NONE";
  if (hasNoStateIncomeTaxAuthority && hasNoStateRateModel && hasNoStateTaxBase) {
    return zeroStateIncomeTaxResult(packet);
  }
  if (hasNoStateIncomeTaxAuthority || hasNoStateRateModel || hasNoStateTaxBase) {
    return failClosed(
      packet,
      `State tax parameter packet for ${packet.stateCode} (${packet.taxYear}) has inconsistent no-state-income-tax metadata.`,
      [`${packet.stateCode}-${packet.taxYear}-packetIntegrity`],
    );
  }

  if (!input.fullYearResidentConfirmed) {
    return failClosed(
      packet,
      "Annual state parameter evaluation supports only explicitly confirmed full-year residents.",
      [`${packet.stateCode}-${packet.taxYear}-residency`],
    );
  }

  const earnerWages = input.earnerWagesCents?.length ? input.earnerWagesCents : [input.w2GrossWagesCents];
  const mergedBundle = mergeExplicitStateSpecificInputs(input);
  const params = packet.stateSpecificParameters;
  const bundleValidation = validateStateSpecificInputBundle(
    packet,
    {
      filingStatus: input.filingStatus,
      qualifyingDependentCount: input.qualifyingDependentCount,
      qualifyingChildCount,
      earnerWagesCents: earnerWages,
    },
    mergedBundle,
  );

  // Statutory fail-closed guard when dependents are present (e.g., SC §§12-6-1140(13), 12-6-1160)
  if (optionalBoolParam(params, "failClosedWhenDependentsPresent") && input.qualifyingDependentCount > 0) {
    const rawKeys = optionalStringParam(params, "failClosedDependentMissingFactKeys") ?? "";
    const configuredKeys = rawKeys
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);
    const hasUnderSixIssue = bundleValidation.issues.some((issue) => issue.key === "dependentUnderSixCount");
    const underSixKey = `${packet.stateCode}-${packet.taxYear}-dependentUnderSixCount`;
    const missingFactKeys = Array.from(
      new Set([
        ...configuredKeys.filter((key) => key !== underSixKey || hasUnderSixIssue),
        ...bundleValidation.missingFactKeys,
      ]),
    );
    const reason =
      optionalStringParam(params, "failClosedDependentReason") ??
      `Dependent-household calculation for ${packet.stateCode} (${packet.taxYear}) requires unpublished or uncollected statutory facts.`;
    return failClosed(packet, reason, missingFactKeys);
  }

  // Enforce declared requiredInputs strictly: missing required facts never coerce to 0 or false.
  if (!bundleValidation.ok) {
    return failClosed(
      packet,
      bundleValidation.issues.map((issue) => issue.message).join(" "),
      bundleValidation.missingFactKeys,
    );
  }

  const rawFirstTimeChild = mergedBundle.household?.firstTimeAdditionalDependentChildCount;
  const firstTimeChildCount = typeof rawFirstTimeChild === "number" ? rawFirstTimeChild : 0;
  if (
    optionalBoolParam(params, "validateFirstTimeChildCount") &&
    (!Number.isSafeInteger(firstTimeChildCount) || firstTimeChildCount < 0 || firstTimeChildCount > qualifyingChildCount)
  ) {
    return failClosed(
      packet,
      "First-time additional dependent-child count must be a non-negative whole number no greater than qualifying-child count.",
      [`${packet.stateCode}-${packet.taxYear}-firstTimeAdditionalDependentChildCount`],
    );
  }

  const rawUnderSix = mergedBundle.household?.dependentUnderSixCount;
  const dependentUnderSixCount = typeof rawUnderSix === "number" ? rawUnderSix : 0;

  const status = input.filingStatus;
  const rawDependentFiler = mergedBundle.household?.taxpayerCanBeClaimedAsDependent;
  const taxpayerCanBeClaimedAsDependent = rawDependentFiler === true;
  const grossWagesTotal = sumCents(earnerWages);

  const stateModifiedWagesResolution =
    packet.taxBase === "STATE_MODIFIED_WAGES"
      ? resolveStateModifiedWagesCents(
          earnerWages,
          grossWagesTotal,
          mergedBundle,
          input.stateModifiedWagesCents,
        )
      : null;

  const startingBase =
    packet.taxBase === "FEDERAL_AGI"
      ? input.federalAgiCents
      : packet.taxBase === "FEDERAL_TAXABLE_INCOME"
        ? input.federalTaxableIncomeCents
        : stateModifiedWagesResolution
          ? stateModifiedWagesResolution.wagesCents
          : grossWagesTotal;

  // 1. Standard deduction
  const standardDeduction = evaluateStandardDeduction(
    packet,
    status,
    input.federalAgiCents,
    grossWagesTotal,
    taxpayerCanBeClaimedAsDependent,
  );

  // 2. Personal, spouse, HOH, dependent, child, and under-age-6 exemptions
  const { personalExemption, dependentExemption } = evaluateExemptions(
    packet,
    status,
    input.federalAgiCents,
    input.qualifyingDependentCount,
    qualifyingChildCount,
    firstTimeChildCount,
    dependentUnderSixCount,
    taxpayerCanBeClaimedAsDependent,
  );

  // 3. Combined standard deduction + exemptions step-percentage phaseout (e.g., RI)
  let combinedStdAndEx = valueOrThrow(
    addCents(valueOrThrow(addCents(standardDeduction, personalExemption)), dependentExemption),
  );
  const combStart = optionalNumberParam(params, "combinedDedExPhaseoutStartCents");
  const combStep = optionalNumberParam(params, "combinedDedExPhaseoutStepCents");
  const combStepPct = optionalNumberParam(params, "combinedDedExPhaseoutStepPct");
  if (combStart !== null && combStep !== null && combStepPct !== null && input.federalAgiCents > combStart) {
    const steps = Math.ceil((input.federalAgiCents - combStart) / combStep);
    const retainPct = Math.max(0, 100 - steps * combStepPct);
    combinedStdAndEx = scaleByPpm(combinedStdAndEx, retainPct * 10_000, "annual-state-combined-phaseout");
  }

  // 4. Per-earner FICA deduction (e.g., MA)
  let ficaDeduction = ZERO;
  const ficaCap = optionalNumberParam(params, "perEarnerFicaDeductionCapCents");
  const ficaSsWageBase = optionalNumberParam(params, "ficaSsWageBaseCents");
  const ficaSsRatePpm = optionalNumberParam(params, "ficaSsRatePpm");
  const ficaMedRatePpm = optionalNumberParam(params, "ficaMedicareRatePpm");
  if (ficaCap !== null && ficaSsWageBase !== null && ficaSsRatePpm !== null && ficaMedRatePpm !== null) {
    ficaDeduction = sumCents(
      earnerWages.map((earnerWage) => {
        const ss = scaleByPpm(cents(Math.min(earnerWage, ficaSsWageBase)), ficaSsRatePpm, "annual-state-fica-ss");
        const med = scaleByPpm(earnerWage, ficaMedRatePpm, "annual-state-fica-medicare");
        return cents(Math.min(ficaCap, valueOrThrow(addCents(ss, med))));
      }),
    );
  }

  // 5. Federal income tax deduction (e.g., AL full, MO AGI-pct-capped, OR AGI-tiered-cap)
  let federalTaxDeduction = ZERO;
  const fedTaxDedMode = optionalStringParam(params, "federalTaxDeductionMode");
  if (fedTaxDedMode !== null) {
    if (input.ordinaryFederalIncomeTaxCents === undefined) {
      return failClosed(
        packet,
        `${packet.stateCode} (${packet.taxYear}) requires ordinary federal income tax liability to compute its federal tax deduction.`,
        ["ordinaryFederalIncomeTaxCents"],
      );
    }
    const fedTax = input.ordinaryFederalIncomeTaxCents;
    if (fedTaxDedMode === "full") {
      federalTaxDeduction = fedTax;
    } else if (fedTaxDedMode === "agi_pct_capped") {
      const pctBands = optionalStringParam(params, "fedTaxDedPctBands") ?? "";
      const cap = optionalNumberParam(params, statusParamKey("fedTaxDedCap", status)) ?? 0;
      const pctPpm = lookupCentsBand(pctBands, input.federalAgiCents);
      federalTaxDeduction =
        pctPpm <= 0 ? ZERO : cents(Math.min(cap, scaleByPpm(fedTax, pctPpm, "annual-state-fed-tax-ded")));
    } else if (fedTaxDedMode === "agi_tiered_cap") {
      const capBands = optionalStringParam(params, statusParamKey("fedTaxDedCapBands", status, "")) ?? "";
      const cap = lookupCentsBand(capBands, input.federalAgiCents);
      federalTaxDeduction = cents(Math.min(fedTax, cap));
    }
  }

  const totalDeductions = valueOrThrow(
    addCents(valueOrThrow(addCents(combinedStdAndEx, ficaDeduction)), federalTaxDeduction),
  );
  const taxableIncomeCents = floorCents(startingBase - totalDeductions);

  // 6. Statutory zero-tax thresholds
  const filingThreshold = optionalNumberParam(params, statusParamKey("filingThreshold", status));
  if (filingThreshold !== null && input.federalAgiCents <= filingThreshold) {
    return {
      stateCode: packet.stateCode,
      taxYear: packet.taxYear,
      calculable: true,
      taxableIncomeCents,
      baseTaxCents: ZERO,
      surtaxCents: ZERO,
      taxBeforeCreditsCents: ZERO,
      nonrefundableCreditsCents: ZERO,
      estimatedTaxAfterCreditsCents: ZERO,
      missingFactKeys: [],
      unsupportedReason: null,
    };
  }

  const ntsBase = optionalNumberParam(params, statusParamKey("noTaxStatusBase", status));
  if (ntsBase !== null) {
    const ntsPerDep = optionalNumberParam(params, statusParamKey("noTaxStatusPerDependent", status)) ?? 0;
    const ntsThreshold = ntsBase + ntsPerDep * input.qualifyingDependentCount;
    if (grossWagesTotal <= ntsThreshold) {
      return {
        stateCode: packet.stateCode,
        taxYear: packet.taxYear,
        calculable: true,
        taxableIncomeCents,
        baseTaxCents: ZERO,
        surtaxCents: ZERO,
        taxBeforeCreditsCents: ZERO,
        nonrefundableCreditsCents: ZERO,
        estimatedTaxAfterCreditsCents: ZERO,
        missingFactKeys: [],
        unsupportedReason: null,
      };
    }
  }

  if (optionalBoolParam(params, "lowIncomeThresholdUsesFedStdDed")) {
    const fedStd =
      input.federalStandardDeductionCents ??
      cents(Math.max(0, input.federalAgiCents - input.federalTaxableIncomeCents));
    const perDep = optionalNumberParam(params, "lowIncomeThresholdPerDependentCents") ?? 0;
    const exemptThreshold = valueOrThrow(addCents(fedStd, cents(perDep * input.qualifyingDependentCount)));
    if (taxableIncomeCents <= exemptThreshold) {
      return {
        stateCode: packet.stateCode,
        taxYear: packet.taxYear,
        calculable: true,
        taxableIncomeCents,
        baseTaxCents: ZERO,
        surtaxCents: ZERO,
        taxBeforeCreditsCents: ZERO,
        nonrefundableCreditsCents: ZERO,
        estimatedTaxAfterCreditsCents: ZERO,
        missingFactKeys: [],
        unsupportedReason: null,
      };
    }
  }

  // 7. Base tax calculation
  const zeroTaxUpTo = optionalNumberParam(params, "zeroTaxUpToTaxableCents");
  const mfjPerEarnerZeroBand = optionalNumberParam(params, "mfjOptimalPerEarnerZeroBandCents");
  const highIncomeAbove = optionalNumberParam(params, "highIncomeScheduleAboveCents");

  let baseTaxCents: MoneyCents;

  if (zeroTaxUpTo !== null && taxableIncomeCents <= zeroTaxUpTo) {
    baseTaxCents = ZERO;
  } else if (status === "marriedFilingJointly" && mfjPerEarnerZeroBand !== null) {
    // Optimal combined per-earner zero-band allocation (e.g., MS)
    const excessAboveZeroBands = sumCents(earnerWages.map((w) => floorCents(w - mfjPerEarnerZeroBand)));
    const optimalTaxable = floorCents(excessAboveZeroBands - totalDeductions);
    const excessRatePpm = optionalNumberParam(params, "mfjOptimalExcessRatePpm") ?? 0;
    baseTaxCents = scaleByPpm(optimalTaxable, excessRatePpm, "annual-state-mfj-optimal-tax");
  } else if (highIncomeAbove !== null && taxableIncomeCents > highIncomeAbove) {
    // Alternate high-income flat/offset schedule with optional transition step-down (e.g., AR)
    const highBaseTax = optionalNumberParam(params, "highIncomeBaseTaxCents") ?? 0;
    const highOffset = optionalNumberParam(params, "highIncomeBaseOffsetCents") ?? 0;
    const highRatePpm = optionalNumberParam(params, "highIncomeRatePpm") ?? 0;
    const highBase = valueOrThrow(
      addCents(
        cents(highBaseTax),
        scaleByPpm(cents(taxableIncomeCents - highOffset), highRatePpm, "annual-state-high-income"),
      ),
    );
    const transUpper = optionalNumberParam(params, "highIncomeTransitionUpperCents");
    let adjustment = ZERO;
    if (transUpper !== null && taxableIncomeCents <= transUpper) {
      const startDollars = optionalNumberParam(params, "highIncomeTransitionBaseStartDollars") ?? 0;
      const stepDollars = optionalNumberParam(params, "highIncomeTransitionStepDollars") ?? 100;
      const maxAdjCents = optionalNumberParam(params, "highIncomeTransitionMaxAdjustmentCents") ?? 0;
      const decCents = optionalNumberParam(params, "highIncomeTransitionStepDecrementCents") ?? 0;
      const wholeDollars = Math.ceil(taxableIncomeCents / 100);
      const stepIndex = Math.max(0, Math.floor((wholeDollars - startDollars) / stepDollars));
      adjustment = cents(Math.max(0, maxAdjCents - stepIndex * decCents));
    }
    baseTaxCents = floorCents(highBase - adjustment);
  } else if (
    optionalBoolParam(params, "mfjDualEarnerProportionalSplit") &&
    status === "marriedFilingJointly" &&
    earnerWages.length === 2 &&
    earnerWages[0] > 0 &&
    earnerWages[1] > 0 &&
    packet.rateModel.kind === "marginal"
  ) {
    // Combined-return proportional spousal income split (e.g., MO)
    const totalW = earnerWages[0] + earnerWages[1];
    const t1 = ratioReduceCents(taxableIncomeCents, earnerWages[0], totalW);
    const t2 = floorCents(taxableIncomeCents - t1);
    const schedule = packet.rateModel.schedulesByStatus[status];
    baseTaxCents = valueOrThrow(
      addCents(evaluateMarginalSchedule(t1, schedule), evaluateMarginalSchedule(t2, schedule)),
    );
  } else if (packet.rateModel.kind === "flat") {
    baseTaxCents = scaleByPpm(taxableIncomeCents, packet.rateModel.ratePpm, "annual-state-flat-tax");
  } else {
    baseTaxCents = evaluateMarginalSchedule(taxableIncomeCents, packet.rateModel.schedulesByStatus[status]);
  }

  // 8. Optional post-schedule add-backs, recaptures, personal credit tables, and minimum tax floors
  // 8a. Step-based phase-out add-back (e.g., CT Table C)
  const addBackStart = optionalNumberParam(params, statusParamKey("phaseoutAddBackStart", status));
  const addBackStep = optionalNumberParam(params, statusParamKey("phaseoutAddBackStep", status));
  const addBackInc = optionalNumberParam(params, statusParamKey("phaseoutAddBackIncrement", status));
  const addBackMax = optionalNumberParam(params, statusParamKey("phaseoutAddBackMax", status));
  if (
    addBackStart !== null &&
    addBackStep !== null &&
    addBackInc !== null &&
    addBackMax !== null &&
    input.federalAgiCents > addBackStart
  ) {
    const steps = Math.ceil((input.federalAgiCents - addBackStart) / addBackStep);
    const addBack = cents(Math.min(addBackMax, steps * addBackInc));
    baseTaxCents = valueOrThrow(addCents(baseTaxCents, addBack));
  }

  // 8b. Multi-tier step tax recapture (e.g., CT Table D)
  const ctRecaptureTiers = optionalStringParam(params, statusParamKey("recaptureTiers", status, ""));
  const ctRecaptureMax = optionalNumberParam(params, statusParamKey("recaptureMax", status, "Dollars"));
  if (ctRecaptureTiers !== null && ctRecaptureMax !== null) {
    const recapture = evaluateCtRecapture(ctRecaptureTiers, ctRecaptureMax, input.federalAgiCents);
    baseTaxCents = valueOrThrow(addCents(baseTaxCents, recapture));
  }

  // 8c. Percentage personal tax credit table applied to combined initial+addback+recapture tax (e.g., CT Table E)
  const creditTable = optionalStringParam(params, statusParamKey("personalCreditTable", status, ""));
  const creditMinAgi = optionalNumberParam(params, statusParamKey("personalCreditMinAgi", status));
  if (creditTable !== null && creditMinAgi !== null && input.federalAgiCents > creditMinAgi) {
    const creditRatePpm = lookupCentsBand(creditTable, input.federalAgiCents);
    if (creditRatePpm > 0) {
      const credit = scaleByPpm(baseTaxCents, creditRatePpm, "annual-state-personal-credit-table");
      baseTaxCents = floorCents(baseTaxCents - credit);
    }
  }

  // 8d. Progressive bracket benefit recapture over AGI window (e.g., NY §601(d))
  const benefitRecaptureMinAgi = optionalNumberParam(params, "benefitRecaptureMinAgiCents");
  const benefitRecaptureWindow = optionalNumberParam(params, "benefitRecaptureWindowCents");
  const benefitRecaptureTiers = optionalStringParam(params, statusParamKey("benefitRecaptureTiers", status, ""));
  if (
    taxableIncomeCents > 0 &&
    packet.rateModel.kind === "marginal" &&
    benefitRecaptureMinAgi !== null &&
    benefitRecaptureWindow !== null &&
    benefitRecaptureTiers !== null &&
    input.federalAgiCents > benefitRecaptureMinAgi
  ) {
    const recapture = evaluateBenefitRecapture(
      packet.rateModel.schedulesByStatus[status],
      benefitRecaptureTiers,
      benefitRecaptureWindow,
      input.federalAgiCents,
    );
    baseTaxCents = valueOrThrow(addCents(baseTaxCents, recapture));
  }

  // 8e. Statutory minimum tax floor on federal AGI (e.g., VT >$150k 3% floor)
  const minFloorThreshold = optionalNumberParam(params, "minTaxFloorAgiThresholdCents");
  const minFloorRatePpm = optionalNumberParam(params, "minTaxFloorRatePpm");
  if (minFloorThreshold !== null && minFloorRatePpm !== null && input.federalAgiCents > minFloorThreshold) {
    const floorTax = scaleByPpm(input.federalAgiCents, minFloorRatePpm, "annual-state-min-tax-floor");
    if (floorTax > baseTaxCents) {
      baseTaxCents = floorTax;
    }
  }

  // 9. Surtaxes (e.g., CA Mental Health Services Tax, MA Fair Share Surtax, ME 2% High-Income Surcharge)
  let surtaxCents = ZERO;
  for (const surtax of packet.surtaxes) {
    const threshold = surtax.thresholdByStatusCents[status];
    if (taxableIncomeCents > threshold) {
      const excess = cents(taxableIncomeCents - threshold);
      const addition = scaleByPpm(excess, surtax.ratePpm, `annual-state-surtax-${surtax.id}`);
      surtaxCents = valueOrThrow(addCents(surtaxCents, addition));
    }
  }

  const taxBeforeCreditsCents = valueOrThrow(addCents(baseTaxCents, surtaxCents));

  // 10. Nonrefundable age-tiered dependent tax credit (e.g., AZ A.R.S. § 43-1073.01)
  let nonrefundableCreditsCents = ZERO;
  const depCreditUnder17Max = optionalNumberParam(params, "dependentCreditUnder17MaxCents");
  const depCreditOtherMax = optionalNumberParam(params, "dependentCreditOtherMaxCents");
  if (depCreditUnder17Max !== null && depCreditOtherMax !== null) {
    const explicitUnder17Count = input.qualifyingChildCount;
    if (
      explicitUnder17Count !== undefined &&
      (!Number.isSafeInteger(explicitUnder17Count) ||
        explicitUnder17Count < 0 ||
        explicitUnder17Count > input.qualifyingDependentCount)
    ) {
      return failClosed(
        packet,
        `${packet.stateCode} (${packet.taxYear}) dependents-under-17 count must be a non-negative whole number no greater than qualifying dependent count.`,
        [`${packet.stateCode}-${packet.taxYear}-dependentUnderSeventeenCount`],
      );
    }

    const phaseoutThreshold =
      optionalNumberParam(params, statusParamKey("dependentCreditPhaseoutStart", status)) ??
      optionalNumberParam(
        params,
        status === "marriedFilingJointly"
          ? "dependentCreditPhaseoutStartMfjCents"
          : "dependentCreditPhaseoutStartSingleCents",
      );
    const phaseoutStepCents = optionalNumberParam(params, "dependentCreditPhaseoutStepCents");
    const phaseoutStepPct = optionalNumberParam(params, "dependentCreditPhaseoutStepPct");

    if (
      phaseoutThreshold !== null &&
      (phaseoutStepCents === null || phaseoutStepCents <= 0 || phaseoutStepPct === null || phaseoutStepPct <= 0)
    ) {
      return failClosed(
        packet,
        `${packet.stateCode} (${packet.taxYear}) dependent tax credit phaseout parameters are incomplete.`,
        [`${packet.stateCode}-${packet.taxYear}-dependentCreditPhaseoutParameters`],
      );
    }

    let retainPct = 100;
    if (
      phaseoutThreshold !== null &&
      phaseoutStepCents !== null &&
      phaseoutStepPct !== null &&
      input.federalAgiCents > phaseoutThreshold
    ) {
      const phaseoutSteps = Math.ceil((input.federalAgiCents - phaseoutThreshold) / phaseoutStepCents);
      retainPct = Math.max(0, 100 - phaseoutSteps * phaseoutStepPct);
    }

    if (input.qualifyingDependentCount > 0 && retainPct > 0) {
      if (explicitUnder17Count === undefined) {
        return failClosed(
          packet,
          `${packet.stateCode} (${packet.taxYear}) dependent tax credit distinguishes qualifying dependents under age 17 from dependents age 17 and older. Provide an explicit under-17 dependent count (0 if none) below the phaseout ceiling.`,
          [`${packet.stateCode}-${packet.taxYear}-dependentUnderSeventeenCount`],
        );
      }
      const otherDependentCount = input.qualifyingDependentCount - explicitUnder17Count;
      const perUnder17 = scaleByPpm(
        cents(depCreditUnder17Max),
        retainPct * 10_000,
        "annual-state-dep-credit-under17",
      );
      const perOther = scaleByPpm(
        cents(depCreditOtherMax),
        retainPct * 10_000,
        "annual-state-dep-credit-other",
      );
      const rawDependentCreditCents = valueOrThrow(
        addCents(
          cents(perUnder17 * explicitUnder17Count),
          cents(perOther * otherDependentCount),
        ),
      );
      nonrefundableCreditsCents = cents(Math.min(taxBeforeCreditsCents, rawDependentCreditCents));
    }
  }

  // 11. Data-driven percentage tax forgiveness credit (e.g., PA Schedule SP, 72 P.S. § 7304)
  const scheduleSpParamKeys = [
    "scheduleSpBaseSingleDollars",
    "scheduleSpBaseMfjDollars",
    "scheduleSpPerChildDollars",
    "scheduleSpStepDollars",
    "scheduleSpStepPct",
    "scheduleSpMaxPhaseoutDollars",
  ] as const;
  const hasAnyScheduleSpParam =
    scheduleSpParamKeys.some((key) => params[key] !== undefined) ||
    params.scheduleSpMaxDependentChildren !== undefined;
  if (hasAnyScheduleSpParam) {
    const spBaseSingleDollars = optionalNumberParam(params, "scheduleSpBaseSingleDollars");
    const spBaseMfjDollars = optionalNumberParam(params, "scheduleSpBaseMfjDollars");
    const spPerChildDollars = optionalNumberParam(params, "scheduleSpPerChildDollars");
    const spStepDollars = optionalNumberParam(params, "scheduleSpStepDollars");
    const spStepPct = optionalNumberParam(params, "scheduleSpStepPct");
    const spMaxPhaseoutDollars = optionalNumberParam(params, "scheduleSpMaxPhaseoutDollars");
    const spMaxDependentChildrenRaw = params.scheduleSpMaxDependentChildren;
    const spMaxDependentChildren =
      spMaxDependentChildrenRaw === undefined
        ? null
        : typeof spMaxDependentChildrenRaw === "number" &&
            Number.isSafeInteger(spMaxDependentChildrenRaw) &&
            spMaxDependentChildrenRaw >= 0
          ? spMaxDependentChildrenRaw
          : -1;

    const validScheduleSpParams =
      spBaseSingleDollars !== null &&
      Number.isSafeInteger(spBaseSingleDollars) &&
      spBaseSingleDollars >= 0 &&
      spBaseMfjDollars !== null &&
      Number.isSafeInteger(spBaseMfjDollars) &&
      spBaseMfjDollars >= 0 &&
      spPerChildDollars !== null &&
      Number.isSafeInteger(spPerChildDollars) &&
      spPerChildDollars >= 0 &&
      spStepDollars !== null &&
      Number.isSafeInteger(spStepDollars) &&
      spStepDollars > 0 &&
      spStepPct !== null &&
      Number.isSafeInteger(spStepPct) &&
      spStepPct > 0 &&
      spStepPct <= 100 &&
      spMaxPhaseoutDollars !== null &&
      Number.isSafeInteger(spMaxPhaseoutDollars) &&
      spMaxPhaseoutDollars >= 0 &&
      spMaxPhaseoutDollars % spStepDollars === 0 &&
      (spMaxPhaseoutDollars / spStepDollars) * spStepPct < 100 &&
      (spMaxDependentChildren === null || spMaxDependentChildren >= 0);

    if (!validScheduleSpParams) {
      return failClosed(
        packet,
        `${packet.stateCode} (${packet.taxYear}) tax forgiveness credit parameters are incomplete or malformed.`,
        [`${packet.stateCode}-${packet.taxYear}-scheduleSpParameters`],
      );
    }

    if (status === "marriedFilingSeparately") {
      return beforeCreditFailClosed(
        packet,
        taxableIncomeCents,
        baseTaxCents,
        surtaxCents,
        taxBeforeCreditsCents,
        "Pennsylvania Schedule SP treats married filers as married even when they file separate returns and requires spouse eligibility income; that spouse-income scenario is outside this profile.",
        [`${packet.stateCode}-${packet.taxYear}-spouseEligibilityIncome`],
      );
    }

    if (qualifyingChildCount > input.qualifyingDependentCount) {
      return failClosed(
        packet,
        `${packet.stateCode} (${packet.taxYear}) qualifying child count cannot exceed qualifying dependent count.`,
        [`${packet.stateCode}-${packet.taxYear}-qualifyingChildCount`],
      );
    }

    // Annual PA Schedule SP tables use whole-dollar eligibility income rounded to the nearest dollar.
    const eligibilityIncomeWholeDollars = Math.round(taxableIncomeCents / 100);
    const filingStatusBaseDollars =
      status === "marriedFilingJointly" ? spBaseMfjDollars : spBaseSingleDollars;

    // Schedule SP counts only qualifying dependent children (minor or adult children claimed as federal
    // dependents), excluding non-child dependents (e.g., parents, aunts/uncles). Fail closed whenever
    // uncategorized or other qualifying dependents exist within the maximum possible Schedule SP ceiling.
    const maxPossibleDependentChildCount =
      spMaxDependentChildren !== null
        ? Math.min(input.qualifyingDependentCount, spMaxDependentChildren)
        : input.qualifyingDependentCount;
    const maxPossibleCeilingDollars =
      filingStatusBaseDollars +
      maxPossibleDependentChildCount * spPerChildDollars +
      spMaxPhaseoutDollars;
    const hasAmbiguousOtherDependents =
      input.qualifyingDependentCount > 0 &&
      (input.qualifyingChildCount === undefined ||
        input.qualifyingDependentCount > input.qualifyingChildCount);
    if (hasAmbiguousOtherDependents && eligibilityIncomeWholeDollars <= maxPossibleCeilingDollars) {
      return beforeCreditFailClosed(
        packet,
        taxableIncomeCents,
        baseTaxCents,
        surtaxCents,
        taxBeforeCreditsCents,
        "Pennsylvania Schedule SP counts only qualifying dependent children (minor or adult children claimed as federal dependents), not non-child dependents. Because other qualifying dependents are present within the potential Schedule SP income ceiling, Schedule SP-eligible dependent children cannot be determined safely.",
        [`${packet.stateCode}-${packet.taxYear}-scheduleSpEligibleDependentChildrenCount`],
      );
    }

    // Explicitly calculate the child-adjusted 100% forgiveness threshold before applying phaseout steps.
    // Under 72 P.S. § 7304(d)(1), each dependent child adds spPerChildDollars linearly (including >9 children)
    // unless a packet explicitly declares scheduleSpMaxDependentChildren.
    const effectiveDependentChildCount =
      spMaxDependentChildren !== null
        ? Math.min(qualifyingChildCount, spMaxDependentChildren)
        : qualifyingChildCount;
    const childAdjusted100PctThresholdDollars =
      filingStatusBaseDollars + effectiveDependentChildCount * spPerChildDollars;
    const maxEligibilityDollars = childAdjusted100PctThresholdDollars + spMaxPhaseoutDollars;

    if (eligibilityIncomeWholeDollars <= maxEligibilityDollars) {
      // Schedule SP Line 10 requires adding back certain nontaxable employee withholding-plan payments
      // (hospitalization, sickness, disability, death, supplemental unemployment/strike benefits).
      // When PA taxable compensation was reduced below gross W-2 wages, eligibility income cannot be
      // assumed to equal reduced PA taxable compensation inside the Schedule SP threshold range.
      if (stateModifiedWagesResolution?.reducedBelowGrossWages) {
        return beforeCreditFailClosed(
          packet,
          taxableIncomeCents,
          baseTaxCents,
          surtaxCents,
          taxBeforeCreditsCents,
          "Pennsylvania Schedule SP eligibility income (Line 11) differs from PA taxable compensation when pre-tax employer benefit deductions or Box 16 exclusions reduce PA wages below gross W-2 wages (Schedule SP Line 10 adds back certain nontaxable withholding-plan payments). Because PA taxable compensation is within the Schedule SP threshold range, eligibility income cannot be assumed to equal reduced PA taxable compensation.",
          [`${packet.stateCode}-${packet.taxYear}-scheduleSpEligibilityIncome`],
        );
      }

      if (rawDependentFiler === true) {
        return beforeCreditFailClosed(
          packet,
          taxableIncomeCents,
          baseTaxCents,
          surtaxCents,
          taxBeforeCreditsCents,
          "Pennsylvania Schedule SP eligibility for a taxpayer who may be claimed as another taxpayer's dependent depends on the claiming household's tax-forgiveness eligibility.",
          [`${packet.stateCode}-${packet.taxYear}-claimingHouseholdTaxForgivenessEligibility`],
        );
      }

      if (status !== "headOfHousehold" && rawDependentFiler === undefined) {
        return beforeCreditFailClosed(
          packet,
          taxableIncomeCents,
          baseTaxCents,
          surtaxCents,
          taxBeforeCreditsCents,
          "Pennsylvania Schedule SP requires confirming whether you can be claimed as a dependent on another taxpayer's federal return when income is within the Schedule SP threshold range. Confirm dependent-filer status in Advanced tax details.",
          [`${packet.stateCode}-${packet.taxYear}-taxpayerCanBeClaimedAsDependent`],
        );
      }

      const phaseoutSteps =
        eligibilityIncomeWholeDollars <= childAdjusted100PctThresholdDollars
          ? 0
          : Math.ceil(
              (eligibilityIncomeWholeDollars - childAdjusted100PctThresholdDollars) / spStepDollars,
            );
      const forgivenessPct = Math.max(0, 100 - phaseoutSteps * spStepPct);
      if (forgivenessPct > 0) {
        const rawForgivenessCents = scaleByPpm(
          taxBeforeCreditsCents,
          forgivenessPct * 10_000,
          "annual-state-schedule-sp-tax-forgiveness",
        );
        nonrefundableCreditsCents = cents(
          Math.min(
            taxBeforeCreditsCents,
            valueOrThrow(addCents(nonrefundableCreditsCents, rawForgivenessCents)),
          ),
        );
      }
    }
  }

  // 12. Declared federal tax credit dependencies (e.g., PA WPTC, IN/IA/MI state EITC).
  // Resolved strictly against the bound immutable annual federal ruleset and confirmed federal
  // income basis (never substituting gross W-2 wages or state-modified wages).
  const federalCreditCheck = evaluateStateFederalCreditDependencies(
    packet.federalCreditDependencies,
    {
      taxYear: packet.taxYear,
      filingStatus: status,
      boundFederalRuleset: input.federalRuleset,
      federalAgiCents: input.federalAgiCents,
      federalEarnedIncomeCents: input.federalEarnedIncomeCents,
      federalIncomeBasisComplete: input.federalIncomeBasisComplete,
    },
  );
  if (!federalCreditCheck.satisfied) {
    return beforeCreditFailClosed(
      packet,
      taxableIncomeCents,
      baseTaxCents,
      surtaxCents,
      taxBeforeCreditsCents,
      federalCreditCheck.reason,
      [federalCreditCheck.missingFactKey],
    );
  }

  // 12B. Declared AGI-threshold low-income credit fail-closed guard (e.g., GA low-income credit < $20,000 AGI).
  const lowIncomeCreditBelowAgi = optionalNumberParam(
    params,
    "lowIncomeCreditFailClosedBelowAgiCents",
  );
  if (lowIncomeCreditBelowAgi !== null) {
    const lowIncomeMissingKey =
      optionalStringParam(params, "lowIncomeCreditFailClosedMissingFactKey") ??
      `${packet.stateCode}-${packet.taxYear}-lowIncomeCreditEligibilityAndAmount`;
    const lowIncomeReason =
      optionalStringParam(params, "lowIncomeCreditFailClosedReason") ??
      `${packet.stateCode} (${packet.taxYear}) low-income credit eligibility below the statutory AGI threshold is not modeled; tax before credits is retained and final liability fails closed.`;
    if (
      input.federalIncomeBasisComplete === false ||
      !Number.isSafeInteger(input.federalAgiCents) ||
      input.federalAgiCents < lowIncomeCreditBelowAgi
    ) {
      return beforeCreditFailClosed(
        packet,
        taxableIncomeCents,
        baseTaxCents,
        surtaxCents,
        taxBeforeCreditsCents,
        lowIncomeReason,
        [lowIncomeMissingKey],
      );
    }
  }

  // 13. Declared unresolved post-dependency state credits (e.g., MI non-EITC credit exclusions).
  const unresolvedCreditsKey = optionalStringParam(params, "unresolvedCreditsMissingFactKey");
  const unresolvedCreditsReason = optionalStringParam(params, "unresolvedCreditsReason");
  if (unresolvedCreditsKey !== null || unresolvedCreditsReason !== null) {
    return beforeCreditFailClosed(
      packet,
      taxableIncomeCents,
      baseTaxCents,
      surtaxCents,
      taxBeforeCreditsCents,
      unresolvedCreditsReason ??
        `${packet.stateCode} (${packet.taxYear}) unresolved state credit exclusions prevent reporting complete final liability.`,
      [unresolvedCreditsKey ?? `${packet.stateCode}-${packet.taxYear}-otherCreditEligibilityAndAmount`],
    );
  }

  const estimatedTaxAfterCreditsCents = floorCents(taxBeforeCreditsCents - nonrefundableCreditsCents);

  return {
    stateCode: packet.stateCode,
    taxYear: packet.taxYear,
    calculable: true,
    taxableIncomeCents,
    baseTaxCents,
    surtaxCents,
    taxBeforeCreditsCents,
    nonrefundableCreditsCents,
    estimatedTaxAfterCreditsCents,
    missingFactKeys: [],
    unsupportedReason: null,
  };
}
