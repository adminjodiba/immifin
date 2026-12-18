/**
 * Pure deterministic calculation engine for Finance Calculator #2
 * (State & Local Tax — FIN-CALC-02-005).
 *
 * Reuses Calculator #1's governed tax engine (`calculateTakeHomePayWithTrustedAuthorizationProvider`)
 * for the standardized $100,000 Reference Income benchmark (Single default, MFJ on
 * Free/Pro/Power, automatic full-year resident assumption with explicit disclosure),
 * and evaluates Sales Tax, ACS Market-Value Property Tax ($500K Reference Home),
 * and Local Income Tax strictly in integer cents/ppm with fail-closed UNAVAILABLE rules.
 */

import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { calculateTakeHomePayWithTrustedAuthorizationProvider } from "@/lib/finance/takeHomePay/calculate";
import type { TrustedTaxAuthorizationProvider } from "@/lib/finance/takeHomePay/trustedRuntimeTaxEngine";
import type { TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";
import {
  REFERENCE_HOME_MARKET_VALUE_CENTS,
  REFERENCE_INCOME_CENTS,
  STATE_LOCAL_TAX_ENGINE_VERSION,
  type LocalIncomeTaxEvaluation,
  type PropertyTaxEvaluation,
  type PropertyTaxHistoricalPoint,
  type SalesTaxEvaluation,
  type SaltDatasetVersionMeta,
  type StateLocalTaxAudienceTier,
  type StateLocalTaxComparisonResult,
  type StateLocalTaxFilingStatus,
  type StateLocalTaxLocationInput,
  type StateLocalTaxResult,
} from "@/lib/finance/stateLocalTax/types";

export const AUTOMATIC_RESIDENCY_DISCLOSURE =
  "Assumes full-year residency, $100,000 in annual W-2 wages, standard deduction, and no dependents.";

export const PROPERTY_TAX_MARKET_VALUE_DISCLOSURE =
  "Estimated effective property tax on a $500,000 market-value home based on U.S. Census Bureau county data — not a statutory property-tax bill on assessed value.";

/**
 * 34 U.S. states confirmed to have NO mandatory employee-paid state payroll
 * tax (no employee SUI, SDI, PFML, or LTC payroll deduction).
 * States with mandatory employee-paid state payroll programs (AK, CA, CO, CT,
 * DE, HI, MA, MD, ME, MN, NJ, NY, OR, PA, RI, WA) and DC remain governed by
 * Calculator #1's verified rules (CA) or fail-closed UNAVAILABLE.
 */
export const CONFIRMED_NO_EMPLOYEE_STATE_PAYROLL_STATES = new Set<string>([
  "AL", "AR", "AZ", "FL", "GA", "IA", "ID", "IL", "IN", "KS",
  "KY", "LA", "MI", "MO", "MS", "MT", "NC", "ND", "NE", "NH",
  "NM", "NV", "OH", "OK", "SC", "SD", "TN", "TX", "UT", "VA",
  "VT", "WI", "WV", "WY",
]);

export type PropertyTaxZctaDatasetRecord = Readonly<{
  zcta5: string;
  acsStartYear: number;
  acsEndYear: number;
  effectiveRatePpm: number | null;
  availability: "VERIFIED" | "UNAVAILABLE";
  unavailabilityReason: string | null;
  versionLabel: string;
  periodLabel: string;
}>;

export type PropertyTaxDatasetRecord = Readonly<{
  countyFips: string;
  acsStartYear: number;
  acsEndYear: number;
  effectiveRatePpm: number | null;
  availability: "VERIFIED" | "UNAVAILABLE";
  unavailabilityReason: string | null;
  versionLabel: string;
  periodLabel: string;
}>;

export type SalesTaxDatasetRecord = Readonly<{
  scopeType: "state" | "county" | "city" | "zip_summary";
  stateRatePpm: number;
  localRateMinPpm: number | null;
  localRateMaxPpm: number | null;
  combinedRateMinPpm: number | null;
  combinedRateMaxPpm: number | null;
  jurisdictionCount: number;
  availability: "VERIFIED" | "NOT_APPLICABLE" | "UNAVAILABLE";
  sourceCode: string;
  unavailabilityReason: string | null;
}>;

export type LocalIncomeTaxDatasetRecord = Readonly<{
  scopeType: "state_none" | "county" | "city" | "school_district" | "regional";
  placeName: string | null;
  taxModel: string;
  ratePpm: number | null;
  modelParams: Readonly<Record<string, unknown>>;
  availability: "VERIFIED" | "NOT_APPLICABLE" | "UNAVAILABLE";
  sourceReference: string;
  unavailabilityReason: string | null;
}>;

export type StateLocalTaxCalculationContext = Readonly<{
  taxYear: number;
  filingStatus: StateLocalTaxFilingStatus;
  tier: StateLocalTaxAudienceTier;
  location: StateLocalTaxLocationInput;
  incomeRuleset: TakeHomeTaxRuleset;
  incomeRulesetSha256: string;
  authorizationProvider?: TrustedTaxAuthorizationProvider;
  propertyTaxVersion: SaltDatasetVersionMeta | null;
  currentPropertyTaxRow: PropertyTaxDatasetRecord | null;
  historicalPropertyTaxRows: readonly PropertyTaxDatasetRecord[];
  propertyTaxZctaVersion?: SaltDatasetVersionMeta | null;
  currentPropertyTaxZctaRow?: PropertyTaxZctaDatasetRecord | null;
  historicalPropertyTaxZctaRows?: readonly PropertyTaxZctaDatasetRecord[];
  salesTaxVersion: SaltDatasetVersionMeta | null;
  stateSalesTaxRow: SalesTaxDatasetRecord | null;
  localSalesTaxRow: SalesTaxDatasetRecord | null;
  localIncomeTaxVersion: SaltDatasetVersionMeta | null;
  localIncomeTaxRow: LocalIncomeTaxDatasetRecord | null;
}>;

/** Integer half-away-from-zero multiplication of cents by rate_ppm / 1_000_000. */
export function applyRatePpmToCents(amountCents: MoneyCents, ratePpm: number): MoneyCents {
  const scaled = BigInt(amountCents) * BigInt(ratePpm);
  const divisor = BigInt(1_000_000);
  const quotient = scaled / divisor;
  const remainder = scaled % divisor;
  const rounded = remainder * BigInt(2) >= divisor ? quotient + BigInt(1) : quotient;
  return Number(rounded) as MoneyCents;
}

/** Integer half-away-from-zero division by 12 for monthly equivalent. */
export function divideAnnualCentsBy12(annualCents: MoneyCents): MoneyCents {
  const num = BigInt(annualCents);
  const div = BigInt(12);
  const quotient = num / div;
  const remainder = num % div;
  const rounded = remainder * BigInt(2) >= div ? quotient + BigInt(1) : quotient;
  return Number(rounded) as MoneyCents;
}

function buildHistoricalTrendPoints(
  rows: readonly {
    versionLabel: string;
    periodLabel: string;
    acsStartYear: number;
    acsEndYear: number;
    effectiveRatePpm: number | null;
    availability: "VERIFIED" | "UNAVAILABLE";
  }[],
): PropertyTaxHistoricalPoint[] {
  return rows.map((row) => ({
    versionLabel: row.versionLabel,
    periodLabel: row.periodLabel,
    acsStartYear: row.acsStartYear,
    acsEndYear: row.acsEndYear,
    effectiveRatePpm: row.availability === "VERIFIED" ? row.effectiveRatePpm : null,
    estimatedAnnualTaxCents:
      row.availability === "VERIFIED" && row.effectiveRatePpm !== null
        ? applyRatePpmToCents(REFERENCE_HOME_MARKET_VALUE_CENTS, row.effectiveRatePpm)
        : null,
    availability: row.availability,
  }));
}

function evaluatePropertyTax(input: Readonly<{
  tier: StateLocalTaxAudienceTier;
  location: StateLocalTaxLocationInput;
  countyVersion: SaltDatasetVersionMeta | null;
  currentCountyRow: PropertyTaxDatasetRecord | null;
  historicalCountyRows: readonly PropertyTaxDatasetRecord[];
  zctaVersion?: SaltDatasetVersionMeta | null;
  currentZctaRow?: PropertyTaxZctaDatasetRecord | null;
  historicalZctaRows?: readonly PropertyTaxZctaDatasetRecord[];
}>): PropertyTaxEvaluation {
  const {
    tier,
    location,
    countyVersion,
    currentCountyRow,
    historicalCountyRows,
    zctaVersion,
    currentZctaRow,
    historicalZctaRows = [],
  } = input;

  const isProOrPower = tier === "pro" || tier === "power";
  const hasCounty = Boolean(location.countyFips);
  const zipCode = isProOrPower ? (location.zipCode ?? null) : null;
  const countyName = location.countyName ?? null;
  const countyHistoricalTrend = isProOrPower
    ? buildHistoricalTrendPoints(historicalCountyRows)
    : [];

  if (tier === "public" || (!hasCounty && !zipCode)) {
    return {
      benchmarkMarketValueCents: REFERENCE_HOME_MARKET_VALUE_CENTS,
      availability: "UNAVAILABLE",
      effectiveRatePpm: null,
      estimatedAnnualTaxCents: null,
      estimatedMonthlyTaxCents: null,
      periodLabel: countyVersion?.periodLabel ?? null,
      disclosure:
        tier === "public"
          ? "Sign in to select a county and view estimated property tax on a $500,000 home."
          : "Select a county to view estimated property tax on a $500,000 home.",
      unavailabilityReason: tier === "public" ? "TIER_REQUIRES_FREE_COUNTY" : "COUNTY_NOT_SELECTED",
      scopeType: null,
      scopeLabel: null,
      usedCountyFallback: false,
      countyBenchmarkReference: null,
      detailedDistrictsAvailability: "UNAVAILABLE",
      exemptionsAvailability: "UNAVAILABLE",
      historicalTrend: [],
    };
  }

  // Build countywide benchmark reference (used both for county evaluations and as context alongside ZCTA estimates)
  const countyVerified =
    currentCountyRow !== null &&
    currentCountyRow.availability === "VERIFIED" &&
    currentCountyRow.effectiveRatePpm !== null;
  const countyAnnualCents =
    countyVerified && currentCountyRow.effectiveRatePpm !== null
      ? applyRatePpmToCents(REFERENCE_HOME_MARKET_VALUE_CENTS, currentCountyRow.effectiveRatePpm)
      : null;
  const countyMonthlyCents =
    countyAnnualCents !== null ? divideAnnualCentsBy12(countyAnnualCents) : null;

  // Pro / Power ZIP-area (ZCTA) evaluation when a verified ZCTA rate is available
  if (
    isProOrPower &&
    zipCode &&
    currentZctaRow &&
    currentZctaRow.availability === "VERIFIED" &&
    currentZctaRow.effectiveRatePpm !== null
  ) {
    const zctaAnnualCents = applyRatePpmToCents(
      REFERENCE_HOME_MARKET_VALUE_CENTS,
      currentZctaRow.effectiveRatePpm,
    );
    const zctaMonthlyCents = divideAnnualCentsBy12(zctaAnnualCents);
    const zctaHistoricalTrend = buildHistoricalTrendPoints(historicalZctaRows);

    return {
      benchmarkMarketValueCents: REFERENCE_HOME_MARKET_VALUE_CENTS,
      availability: "VERIFIED",
      effectiveRatePpm: currentZctaRow.effectiveRatePpm,
      estimatedAnnualTaxCents: zctaAnnualCents,
      estimatedMonthlyTaxCents: zctaMonthlyCents,
      periodLabel: currentZctaRow.periodLabel ?? zctaVersion?.periodLabel ?? null,
      disclosure: `Estimated effective property tax on a $500,000 market-value home based on U.S. Census Bureau ZIP-area (ZIP ${zipCode}) data — not a statutory property-tax bill on assessed value.`,
      unavailabilityReason: null,
      scopeType: "zcta",
      scopeLabel: `ZIP Area ${zipCode}`,
      usedCountyFallback: false,
      countyBenchmarkReference: countyVerified
        ? {
            countyName,
            effectiveRatePpm: currentCountyRow!.effectiveRatePpm,
            estimatedAnnualTaxCents: countyAnnualCents,
            estimatedMonthlyTaxCents: countyMonthlyCents,
            availability: "VERIFIED",
            periodLabel: currentCountyRow!.periodLabel,
          }
        : null,
      detailedDistrictsAvailability: "UNAVAILABLE",
      exemptionsAvailability: "UNAVAILABLE",
      historicalTrend:
        zctaHistoricalTrend.length > 0 ? zctaHistoricalTrend : countyHistoricalTrend,
    };
  }

  // Explicit countywide evaluation (or explicit fallback when Pro/Power ZIP lacked a reliable ZCTA)
  const usedCountyFallback = Boolean(isProOrPower && zipCode);

  if (!countyVerified || currentCountyRow === null || currentCountyRow.effectiveRatePpm === null) {
    return {
      benchmarkMarketValueCents: REFERENCE_HOME_MARKET_VALUE_CENTS,
      availability: "UNAVAILABLE",
      effectiveRatePpm: null,
      estimatedAnnualTaxCents: null,
      estimatedMonthlyTaxCents: null,
      periodLabel: countyVersion?.periodLabel ?? null,
      disclosure:
        "Property-tax data is not available for this area and is not shown as $0.",
      unavailabilityReason: currentCountyRow?.unavailabilityReason ?? "CENSUS_ACS_UNAVAILABLE",
      scopeType: "county",
      scopeLabel: countyName ? `${countyName} (Countywide Average)` : "Countywide Average",
      usedCountyFallback,
      countyBenchmarkReference: null,
      detailedDistrictsAvailability: "UNAVAILABLE",
      exemptionsAvailability: "UNAVAILABLE",
      historicalTrend: countyHistoricalTrend,
    };
  }

  return {
    benchmarkMarketValueCents: REFERENCE_HOME_MARKET_VALUE_CENTS,
    availability: "VERIFIED",
    effectiveRatePpm: currentCountyRow.effectiveRatePpm,
    estimatedAnnualTaxCents: countyAnnualCents,
    estimatedMonthlyTaxCents: countyMonthlyCents,
    periodLabel: currentCountyRow.periodLabel,
    disclosure: usedCountyFallback
      ? `ZIP-area property-tax data is unavailable for ZIP ${zipCode}; showing the ${countyName ?? "county"} countywide average on a $500,000 market-value home based on U.S. Census Bureau data — not a statutory property-tax bill.`
      : PROPERTY_TAX_MARKET_VALUE_DISCLOSURE,
    unavailabilityReason: null,
    scopeType: "county",
    scopeLabel: countyName ? `${countyName} (Countywide Average)` : "Countywide Average",
    usedCountyFallback,
    countyBenchmarkReference: null,
    detailedDistrictsAvailability: "UNAVAILABLE",
    exemptionsAvailability: "UNAVAILABLE",
    historicalTrend: countyHistoricalTrend,
  };
}

function evaluateSalesTax(
  tier: StateLocalTaxAudienceTier,
  location: StateLocalTaxLocationInput,
  version: SaltDatasetVersionMeta | null,
  stateRow: SalesTaxDatasetRecord | null,
  localRow: SalesTaxDatasetRecord | null,
): SalesTaxEvaluation {
  if (!stateRow) {
    return {
      scopeType: null,
      stateRatePpm: null,
      localRateMinPpm: null,
      localRateMaxPpm: null,
      combinedRateMinPpm: null,
      combinedRateMaxPpm: null,
      isRange: false,
      jurisdictionCount: 0,
      localAvailability: "UNAVAILABLE",
      sourceCode: null,
      periodLabel: version?.periodLabel ?? null,
      disclosure: "State sales-tax data is not available.",
    };
  }

  if (tier === "public") {
    return {
      scopeType: "state",
      stateRatePpm: stateRow.stateRatePpm,
      localRateMinPpm: null,
      localRateMaxPpm: null,
      combinedRateMinPpm: null,
      combinedRateMaxPpm: null,
      isRange: false,
      jurisdictionCount: 1,
      localAvailability:
        stateRow.sourceCode === "STATUTE_NO_SALES_TAX" || stateRow.sourceCode === "STATUTE_NO_LOCAL"
          ? "NOT_APPLICABLE"
          : "UNAVAILABLE",
      sourceCode: stateRow.sourceCode,
      periodLabel: version?.periodLabel ?? null,
      disclosure:
        stateRow.sourceCode === "STATUTE_NO_SALES_TAX"
          ? "This state levies no general state or local sales tax."
          : stateRow.sourceCode === "STATUTE_NO_LOCAL"
            ? "This state levies a statewide base sales tax with no general local sales tax."
            : "Statewide base sales-tax rate shown. County, city, and combined local rates vary by location.",
    };
  }

  // Confirmed no-sales-tax or no-local-sales-tax state
  if (stateRow.sourceCode === "STATUTE_NO_SALES_TAX" || stateRow.sourceCode === "STATUTE_NO_LOCAL") {
    return {
      scopeType: "state",
      stateRatePpm: stateRow.stateRatePpm,
      localRateMinPpm: 0,
      localRateMaxPpm: 0,
      combinedRateMinPpm: stateRow.stateRatePpm,
      combinedRateMaxPpm: stateRow.stateRatePpm,
      isRange: false,
      jurisdictionCount: 1,
      localAvailability: "NOT_APPLICABLE",
      sourceCode: stateRow.sourceCode,
      periodLabel: version?.periodLabel ?? null,
      disclosure:
        stateRow.sourceCode === "STATUTE_NO_SALES_TAX"
          ? "No general state or local sales tax applies in this state."
          : "No general local sales tax applies; the statewide base rate is the combined rate.",
    };
  }

  if (
    localRow &&
    localRow.availability === "VERIFIED" &&
    localRow.combinedRateMinPpm !== null &&
    localRow.combinedRateMaxPpm !== null
  ) {
    const isRange = localRow.combinedRateMinPpm !== localRow.combinedRateMaxPpm;
    let disclosure: string;
    if (localRow.scopeType === "zip_summary") {
      disclosure = isRange
        ? `ZIP ${location.zipCode ?? ""} spans ${localRow.jurisdictionCount} taxing jurisdictions with combined rates across the shown range.`
        : "Combined state and local sales-tax rate for this ZIP code.";
    } else if (localRow.scopeType === "county") {
      const countyLabel = location.countyName ?? "this county";
      if (location.zipCode) {
        disclosure = isRange
          ? `ZIP-level sales-tax precision is not yet available for ZIP ${location.zipCode}. Showing the countywide rate range for ${countyLabel}.`
          : `ZIP-level sales-tax precision is not yet available for ZIP ${location.zipCode}. Showing the countywide combined rate for ${countyLabel}.`;
      } else {
        disclosure = isRange
          ? `Countywide sales-tax range across local jurisdictions in ${countyLabel}.`
          : `Countywide combined sales-tax rate for ${countyLabel}.`;
      }
    } else {
      disclosure = "Combined state and local sales-tax rate from official government schedules.";
    }

    return {
      scopeType: localRow.scopeType,
      stateRatePpm: stateRow.stateRatePpm,
      localRateMinPpm: localRow.localRateMinPpm,
      localRateMaxPpm: localRow.localRateMaxPpm,
      combinedRateMinPpm: localRow.combinedRateMinPpm,
      combinedRateMaxPpm: localRow.combinedRateMaxPpm,
      isRange,
      jurisdictionCount: localRow.jurisdictionCount,
      localAvailability: "VERIFIED",
      sourceCode: localRow.sourceCode,
      periodLabel: version?.periodLabel ?? null,
      disclosure,
    };
  }

  return {
    scopeType: "state",
    stateRatePpm: stateRow.stateRatePpm,
    localRateMinPpm: null,
    localRateMaxPpm: null,
    combinedRateMinPpm: null,
    combinedRateMaxPpm: null,
    isRange: false,
    jurisdictionCount: 0,
    localAvailability: "UNAVAILABLE",
    sourceCode: stateRow.sourceCode,
    periodLabel: version?.periodLabel ?? null,
    disclosure:
      "Local sales-tax rates are not yet available for this location and are excluded rather than shown as 0%.",
  };
}

function evaluateLocalIncomeTax(input: Readonly<{
  tier: StateLocalTaxAudienceTier;
  filingStatus: StateLocalTaxFilingStatus;
  version: SaltDatasetVersionMeta | null;
  row: LocalIncomeTaxDatasetRecord | null;
  stateIncomeTaxCents: MoneyCents | null;
  federalTaxableProxyCents: MoneyCents;
}>): LocalIncomeTaxEvaluation {
  if (input.tier === "public") {
    return {
      availability: "UNAVAILABLE",
      taxModel: null,
      ratePpm: null,
      estimatedAnnualTaxCents: null,
      jurisdictionName: null,
      periodLabel: input.version?.periodLabel ?? null,
      sourceReference: null,
      disclosure: "Sign in (Free tier) and select a county to view applicable local income tax.",
    };
  }

  const row = input.row;
  if (!row || row.availability === "UNAVAILABLE") {
    return {
      availability: "UNAVAILABLE",
      taxModel: row?.taxModel ?? null,
      ratePpm: null,
      estimatedAnnualTaxCents: null,
      jurisdictionName: row?.placeName ?? null,
      periodLabel: input.version?.periodLabel ?? null,
      sourceReference: row?.sourceReference ?? null,
      disclosure:
        "Local income-tax data is not available for this location and is excluded from the total rather than shown as $0.",
    };
  }

  if (row.availability === "NOT_APPLICABLE" || row.taxModel === "none") {
    return {
      availability: "NOT_APPLICABLE",
      taxModel: "none",
      ratePpm: 0,
      estimatedAnnualTaxCents: 0 as MoneyCents,
      jurisdictionName: row.placeName,
      periodLabel: input.version?.periodLabel ?? null,
      sourceReference: row.sourceReference,
      disclosure: "Confirmed no sub-state individual wage income tax applies in this jurisdiction.",
    };
  }

  if (row.ratePpm === null) {
    return {
      availability: "UNAVAILABLE",
      taxModel: row.taxModel,
      ratePpm: null,
      estimatedAnnualTaxCents: null,
      jurisdictionName: row.placeName,
      periodLabel: input.version?.periodLabel ?? null,
      sourceReference: row.sourceReference,
      disclosure: "Local income-tax schedule requires verification and is disclosed as UNAVAILABLE.",
    };
  }

  if (row.taxModel === "flat_gross") {
    return {
      availability: "VERIFIED",
      taxModel: row.taxModel,
      ratePpm: row.ratePpm,
      estimatedAnnualTaxCents: applyRatePpmToCents(REFERENCE_INCOME_CENTS, row.ratePpm),
      jurisdictionName: row.placeName,
      periodLabel: input.version?.periodLabel ?? null,
      sourceReference: row.sourceReference,
      disclosure: "Flat local wage income tax applied to standardized $100,000 Reference Income.",
    };
  }

  if (row.taxModel === "flat_state_taxable") {
    if (input.stateIncomeTaxCents === null) {
      return {
        availability: "UNAVAILABLE",
        taxModel: row.taxModel,
        ratePpm: row.ratePpm,
        estimatedAnnualTaxCents: null,
        jurisdictionName: row.placeName,
        periodLabel: input.version?.periodLabel ?? null,
        sourceReference: row.sourceReference,
        disclosure:
          "Local county income tax depends on state taxable income, which is currently unavailable for this state.",
      };
    }
    return {
      availability: "VERIFIED",
      taxModel: row.taxModel,
      ratePpm: row.ratePpm,
      estimatedAnnualTaxCents: applyRatePpmToCents(input.federalTaxableProxyCents, row.ratePpm),
      jurisdictionName: row.placeName,
      periodLabel: input.version?.periodLabel ?? null,
      sourceReference: row.sourceReference,
      disclosure:
        "County piggyback income tax applied to standardized reference taxable income (standard deduction basis).",
    };
  }

  if (row.taxModel === "pct_of_state_tax") {
    if (input.stateIncomeTaxCents === null) {
      return {
        availability: "UNAVAILABLE",
        taxModel: row.taxModel,
        ratePpm: row.ratePpm,
        estimatedAnnualTaxCents: null,
        jurisdictionName: row.placeName,
        periodLabel: input.version?.periodLabel ?? null,
        sourceReference: row.sourceReference,
        disclosure:
          "Local surcharge depends on state income tax liability, which is currently unavailable.",
      };
    }
    return {
      availability: "VERIFIED",
      taxModel: row.taxModel,
      ratePpm: row.ratePpm,
      estimatedAnnualTaxCents: applyRatePpmToCents(input.stateIncomeTaxCents, row.ratePpm),
      jurisdictionName: row.placeName,
      periodLabel: input.version?.periodLabel ?? null,
      sourceReference: row.sourceReference,
      disclosure: "Local income-tax surcharge calculated as a percentage of estimated state income tax.",
    };
  }

  if (row.taxModel === "threshold_surtax") {
    const thresholdRaw =
      input.filingStatus === "marriedFilingJointly"
        ? Number(row.modelParams.mfjThresholdCents ?? 20_000_000)
        : Number(row.modelParams.singleThresholdCents ?? 12_500_000);
    const taxableOverThreshold = Math.max(0, REFERENCE_INCOME_CENTS - thresholdRaw) as MoneyCents;
    const taxCents =
      taxableOverThreshold > 0
        ? applyRatePpmToCents(taxableOverThreshold, row.ratePpm)
        : (0 as MoneyCents);
    return {
      availability: "VERIFIED",
      taxModel: row.taxModel,
      ratePpm: row.ratePpm,
      estimatedAnnualTaxCents: taxCents,
      jurisdictionName: row.placeName,
      periodLabel: input.version?.periodLabel ?? null,
      sourceReference: row.sourceReference,
      disclosure:
        taxCents === 0
          ? "Regional high-earner surtax threshold exceeds the $100,000 Reference Income ($0 at benchmark)."
          : "Regional high-earner surtax applied above statutory filing-status threshold.",
    };
  }

  if (row.taxModel === "progressive_brackets") {
    const bracketsMap = row.modelParams.bracketsByStatus as
      | Record<string, Array<{ upToCents: number | null; ratePpm: number }>>
      | undefined;
    const brackets = bracketsMap?.[input.filingStatus];
    if (!Array.isArray(brackets) || brackets.length === 0) {
      return {
        availability: "UNAVAILABLE",
        taxModel: row.taxModel,
        ratePpm: null,
        estimatedAnnualTaxCents: null,
        jurisdictionName: row.placeName,
        periodLabel: input.version?.periodLabel ?? null,
        sourceReference: row.sourceReference,
        disclosure: "Progressive local bracket schedule is unavailable for this filing status.",
      };
    }

    const baseCents =
      row.modelParams.taxBase === "gross"
        ? REFERENCE_INCOME_CENTS
        : input.federalTaxableProxyCents;
    let remaining = Number(baseCents);
    let previousCap = 0;
    let totalTax = 0;
    let topRatePpm = 0;

    for (const bracket of brackets) {
      if (remaining <= 0) break;
      const sliceWidth =
        bracket.upToCents === null ? remaining : Math.max(0, bracket.upToCents - previousCap);
      const taxableInSlice = Math.min(remaining, sliceWidth);
      if (taxableInSlice > 0) {
        totalTax += Number(applyRatePpmToCents(taxableInSlice as MoneyCents, bracket.ratePpm));
        topRatePpm = bracket.ratePpm;
        remaining -= taxableInSlice;
      }
      if (bracket.upToCents !== null) {
        previousCap = bracket.upToCents;
      }
    }

    return {
      availability: "VERIFIED",
      taxModel: row.taxModel,
      ratePpm: topRatePpm,
      estimatedAnnualTaxCents: totalTax as MoneyCents,
      jurisdictionName: row.placeName,
      periodLabel: input.version?.periodLabel ?? null,
      sourceReference: row.sourceReference,
      disclosure:
        "Progressive local income-tax brackets applied to standardized reference taxable income.",
    };
  }

  return {
    availability: "UNAVAILABLE",
    taxModel: row.taxModel,
    ratePpm: null,
    estimatedAnnualTaxCents: null,
    jurisdictionName: row.placeName,
    periodLabel: input.version?.periodLabel ?? null,
    sourceReference: row.sourceReference,
    disclosure: "Unsupported local income-tax calculation model; disclosed as UNAVAILABLE.",
  };
}

/**
 * Evaluates a single location deterministically under IMMIFIN's approved benchmarks.
 */
export function calculateStateLocalTax(ctx: StateLocalTaxCalculationContext): StateLocalTaxResult {
  // Enforce Public tier Single-only filing status
  const effectiveFilingStatus: StateLocalTaxFilingStatus =
    ctx.tier === "public" ? "single" : ctx.filingStatus;

  // Reuse Calculator #1 governed engine for $100K Reference Income (automatic full-year resident,
  // independent adult reference benchmark with 0 dependents so authorized states like OK, NY, MD, OH evaluate cleanly).
  const calc1Result = calculateTakeHomePayWithTrustedAuthorizationProvider(
    {
      taxYear: ctx.taxYear,
      filingStatus: effectiveFilingStatus,
      stateCode: ctx.location.stateCode,
      earner1AnnualW2IncomeCents: REFERENCE_INCOME_CENTS,
      fullYearResidentConfirmed: true,
      dependentCreditEligibility: "CONFIRMED_NONE",
      qualifyingChildrenUnder17: 0,
      otherQualifyingDependents: 0,
      stateSpecificInputs: {
        household: {
          taxpayerCanBeClaimedAsDependent: false,
          dependentUnderSixCount: 0,
          firstTimeAdditionalDependentChildCount: 0,
        },
      },
    },
    ctx.authorizationProvider ?? { authorizationFor: () => null },
    ctx.incomeRuleset,
  );

  if (calc1Result.status !== "ok") {
    throw new Error(`Calculator #1 income engine failed for ${ctx.location.stateCode}: ${calc1Result.status}`);
  }

  const breakdown = calc1Result.value;
  const stateIncomeComp = breakdown.taxComponentAvailability.stateIncomeTax;
  const statePayrollComp = breakdown.taxComponentAvailability.stateEmployeePayrollTax;
  const federalTaxableProxyCents = breakdown.taxableIncomeCents;

  const localIncomeTax = evaluateLocalIncomeTax({
    tier: ctx.tier,
    filingStatus: effectiveFilingStatus,
    version: ctx.localIncomeTaxVersion,
    row: ctx.localIncomeTaxRow,
    stateIncomeTaxCents: breakdown.stateIncomeTaxCents,
    federalTaxableProxyCents,
  });

  const knownTaxesParts: MoneyCents[] = [
    breakdown.federalIncomeTaxCents,
    breakdown.socialSecurityTaxCents,
    breakdown.medicareTaxCents,
    breakdown.additionalMedicareTaxCents,
    (breakdown.stateIncomeTaxCents ?? 0) as MoneyCents,
    (breakdown.stateEmployeePayrollTaxCents ?? 0) as MoneyCents,
    (localIncomeTax.estimatedAnnualTaxCents ?? 0) as MoneyCents,
  ];
  const totalKnownIncomeAndPayrollTaxesCents = knownTaxesParts.reduce(
    (acc, val) => (acc + val) as MoneyCents,
    0 as MoneyCents,
  );
  const estimatedAfterTaxReferenceIncomeCents = (REFERENCE_INCOME_CENTS -
    totalKnownIncomeAndPayrollTaxesCents) as MoneyCents;

  const stateIncomeUnavailable =
    breakdown.stateIncomeTaxCents === null || stateIncomeComp?.availability === "UNAVAILABLE";

  const isConfirmedNoEmployeeStatePayroll =
    statePayrollComp?.availability === "UNAVAILABLE" &&
    CONFIRMED_NO_EMPLOYEE_STATE_PAYROLL_STATES.has(ctx.location.stateCode);

  const effectiveStatePayrollAvailability = isConfirmedNoEmployeeStatePayroll
    ? ("NOT_APPLICABLE" as const)
    : (statePayrollComp?.availability ?? "NOT_APPLICABLE");
  const effectiveStatePayrollCents: MoneyCents | null = isConfirmedNoEmployeeStatePayroll
    ? (0 as MoneyCents)
    : breakdown.stateEmployeePayrollTaxCents;

  const statePayrollUnavailable = effectiveStatePayrollAvailability === "UNAVAILABLE";
  const localIncomeUnavailable =
    ctx.tier !== "public" && localIncomeTax.availability === "UNAVAILABLE";

  const isIncompleteIncomeTotal =
    stateIncomeUnavailable || statePayrollUnavailable || localIncomeUnavailable;

  const salesTax = evaluateSalesTax(
    ctx.tier,
    ctx.location,
    ctx.salesTaxVersion,
    ctx.stateSalesTaxRow,
    ctx.localSalesTaxRow,
  );

  const propertyTax = evaluatePropertyTax({
    tier: ctx.tier,
    location: ctx.location,
    countyVersion: ctx.propertyTaxVersion,
    currentCountyRow: ctx.currentPropertyTaxRow,
    historicalCountyRows: ctx.historicalPropertyTaxRows,
    zctaVersion: ctx.propertyTaxZctaVersion,
    currentZctaRow: ctx.currentPropertyTaxZctaRow,
    historicalZctaRows: ctx.historicalPropertyTaxZctaRows,
  });

  const unavailableComponents: string[] = [];
  const disclosures: string[] = [AUTOMATIC_RESIDENCY_DISCLOSURE];

  if (stateIncomeUnavailable) {
    unavailableComponents.push("State income tax");
    disclosures.push(
      `State income tax for ${ctx.location.stateCode} is not available and is excluded from the income-tax total.`,
    );
  }
  if (statePayrollUnavailable) {
    unavailableComponents.push("State employee payroll tax");
  }
  if (localIncomeUnavailable) {
    unavailableComponents.push("Local income tax");
  }

  return {
    engineVersion: STATE_LOCAL_TAX_ENGINE_VERSION,
    taxYear: ctx.taxYear,
    filingStatus: effectiveFilingStatus,
    tier: ctx.tier,
    assumptionsDisclosure: AUTOMATIC_RESIDENCY_DISCLOSURE,
    location: {
      stateCode: ctx.location.stateCode,
      countyFips: ctx.tier === "public" ? null : (ctx.location.countyFips ?? null),
      countyName: ctx.tier === "public" ? null : (ctx.location.countyName ?? null),
      zipCode: ctx.tier === "pro" || ctx.tier === "power" ? (ctx.location.zipCode ?? null) : null,
      placeName: ctx.tier === "pro" || ctx.tier === "power" ? (ctx.location.placeName ?? null) : null,
    },
    incomeBenchmark: {
      referenceIncomeCents: REFERENCE_INCOME_CENTS,
      federalIncomeTaxCents: breakdown.federalIncomeTaxCents,
      socialSecurityTaxCents: breakdown.socialSecurityTaxCents,
      medicareTaxCents: breakdown.medicareTaxCents,
      additionalMedicareTaxCents: breakdown.additionalMedicareTaxCents,
      stateIncomeTaxCents: breakdown.stateIncomeTaxCents,
      stateIncomeTaxAvailability: stateIncomeComp?.availability ?? "UNAVAILABLE",
      stateEmployeePayrollTaxCents: effectiveStatePayrollCents,
      stateEmployeePayrollAvailability: effectiveStatePayrollAvailability,
      localIncomeTax,
      totalKnownIncomeAndPayrollTaxesCents,
      estimatedAfterTaxReferenceIncomeCents,
      isIncompleteIncomeTotal,
    },
    salesTax,
    propertyTax,
    coverage: {
      isPartialEstimate: unavailableComponents.length > 0,
      unavailableComponents,
      disclosures,
    },
    provenance: {
      incomeRulesetVersion: `${ctx.incomeRuleset.year}`,
      incomeRulesetSha256: ctx.incomeRulesetSha256,
      propertyTaxVersion: ctx.propertyTaxVersion,
      propertyTaxZctaVersion: ctx.propertyTaxZctaVersion ?? null,
      salesTaxVersion: ctx.salesTaxVersion,
      localIncomeTaxVersion: ctx.localIncomeTaxVersion,
    },
  };
}

/**
 * Tax-only comparison of EXACTLY TWO locations (Pro / Power).
 * Deltas are computed strictly as (Location B - Location A) when BOTH sides
 * are known, and `null` whenever either side is UNAVAILABLE.
 */
export function compareStateLocalTaxLocations(
  locationA: StateLocalTaxResult,
  locationB: StateLocalTaxResult,
): StateLocalTaxComparisonResult {
  const payrollA =
    locationA.incomeBenchmark.socialSecurityTaxCents +
    locationA.incomeBenchmark.medicareTaxCents +
    locationA.incomeBenchmark.additionalMedicareTaxCents;
  const payrollB =
    locationB.incomeBenchmark.socialSecurityTaxCents +
    locationB.incomeBenchmark.medicareTaxCents +
    locationB.incomeBenchmark.additionalMedicareTaxCents;

  const stateEmployeePayrollTaxDeltaCents =
    locationA.incomeBenchmark.stateEmployeePayrollTaxCents !== null &&
    locationB.incomeBenchmark.stateEmployeePayrollTaxCents !== null
      ? locationB.incomeBenchmark.stateEmployeePayrollTaxCents -
        locationA.incomeBenchmark.stateEmployeePayrollTaxCents
      : null;

  const stateIncomeTaxDeltaCents =
    locationA.incomeBenchmark.stateIncomeTaxCents !== null &&
    locationB.incomeBenchmark.stateIncomeTaxCents !== null
      ? locationB.incomeBenchmark.stateIncomeTaxCents -
        locationA.incomeBenchmark.stateIncomeTaxCents
      : null;

  const localIncomeTaxDeltaCents =
    locationA.incomeBenchmark.localIncomeTax.estimatedAnnualTaxCents !== null &&
    locationB.incomeBenchmark.localIncomeTax.estimatedAnnualTaxCents !== null
      ? locationB.incomeBenchmark.localIncomeTax.estimatedAnnualTaxCents -
        locationA.incomeBenchmark.localIncomeTax.estimatedAnnualTaxCents
      : null;

  // Never calculate misleading total differences when either side has an incomplete income-tax total
  const incomeTotalsComparable =
    !locationA.incomeBenchmark.isIncompleteIncomeTotal &&
    !locationB.incomeBenchmark.isIncompleteIncomeTotal;

  const totalKnownIncomeAndPayrollDeltaCents = incomeTotalsComparable
    ? locationB.incomeBenchmark.totalKnownIncomeAndPayrollTaxesCents -
      locationA.incomeBenchmark.totalKnownIncomeAndPayrollTaxesCents
    : null;

  const afterTaxReferenceIncomeDeltaCents = incomeTotalsComparable
    ? locationB.incomeBenchmark.estimatedAfterTaxReferenceIncomeCents -
      locationA.incomeBenchmark.estimatedAfterTaxReferenceIncomeCents
    : null;

  const propertyTaxAnnualDeltaCents =
    locationA.propertyTax.estimatedAnnualTaxCents !== null &&
    locationB.propertyTax.estimatedAnnualTaxCents !== null
      ? locationB.propertyTax.estimatedAnnualTaxCents -
        locationA.propertyTax.estimatedAnnualTaxCents
      : null;

  const propertyTaxMonthlyDeltaCents =
    locationA.propertyTax.estimatedMonthlyTaxCents !== null &&
    locationB.propertyTax.estimatedMonthlyTaxCents !== null
      ? locationB.propertyTax.estimatedMonthlyTaxCents -
        locationA.propertyTax.estimatedMonthlyTaxCents
      : null;

  const salesTaxStateRateDeltaPpm =
    locationA.salesTax.stateRatePpm !== null && locationB.salesTax.stateRatePpm !== null
      ? locationB.salesTax.stateRatePpm - locationA.salesTax.stateRatePpm
      : null;

  // Only compare combined sales-tax rates when BOTH sides are exact (non-range)
  // and geographically compatible (never compare county fallback against ZIP-specific precision)
  const bothExactCombinedSales =
    !locationA.salesTax.isRange &&
    !locationB.salesTax.isRange &&
    locationA.salesTax.combinedRateMinPpm !== null &&
    locationB.salesTax.combinedRateMinPpm !== null;
  const salesScopesCompatible =
    locationA.salesTax.scopeType === locationB.salesTax.scopeType ||
    locationA.salesTax.localAvailability === "NOT_APPLICABLE" ||
    locationB.salesTax.localAvailability === "NOT_APPLICABLE";
  const salesTaxCombinedRateDeltaPpm =
    bothExactCombinedSales && salesScopesCompatible
      ? locationB.salesTax.combinedRateMinPpm! - locationA.salesTax.combinedRateMinPpm!
      : null;

  return {
    engineVersion: STATE_LOCAL_TAX_ENGINE_VERSION,
    taxYear: locationA.taxYear,
    filingStatus: locationA.filingStatus,
    locationA,
    locationB,
    deltas: {
      federalIncomeTaxDeltaCents:
        locationB.incomeBenchmark.federalIncomeTaxCents -
        locationA.incomeBenchmark.federalIncomeTaxCents,
      payrollTaxDeltaCents: payrollB - payrollA,
      stateEmployeePayrollTaxDeltaCents,
      stateIncomeTaxDeltaCents,
      localIncomeTaxDeltaCents,
      totalKnownIncomeAndPayrollDeltaCents,
      afterTaxReferenceIncomeDeltaCents,
      propertyTaxAnnualDeltaCents,
      propertyTaxMonthlyDeltaCents,
      salesTaxStateRateDeltaPpm,
      salesTaxCombinedRateDeltaPpm,
    },
    hasIncompleteTotals:
      locationA.incomeBenchmark.isIncompleteIncomeTotal ||
      locationB.incomeBenchmark.isIncompleteIncomeTotal ||
      locationA.propertyTax.availability === "UNAVAILABLE" ||
      locationB.propertyTax.availability === "UNAVAILABLE",
  };
}
