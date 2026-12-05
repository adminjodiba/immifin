import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { rankSavedScenarioComparisonScenarios } from "./comparison";
import { displayPeriodAmount, type TakeHomePayDisplayPeriod } from "./displayPeriod";
import type { TakeHomePayBreakdown, TaxComponentAvailability, TaxDataAvailability } from "./types";

export type StateLocalTaxComponent = Readonly<{
  readonly availability: TaxDataAvailability;
  readonly annualCents: MoneyCents | null;
}>;

export type StateLocalTaxSummary = Readonly<{
  readonly annualKnownComponentsCents: MoneyCents;
  readonly hasUnavailableComponents: boolean;
}>;

export type StateLocalTaxComponentId =
  | "stateIncomeTax"
  | "stateEmployeePayrollTax"
  | "localIncomeTax"
  | "localEmployeePayrollTax";

export type StateLocalTaxPresentationStatus =
  | "COMPLETE_CALCULATED"
  | "COMPLETE_NOT_APPLICABLE"
  | "PARTIAL_CALCULATED"
  | "PARTIAL_NOT_APPLICABLE"
  | "ALL_UNAVAILABLE";

export type StateLocalTaxComponentPresentation = Readonly<{
  readonly id: StateLocalTaxComponentId;
  readonly label: string;
  readonly shortLabel: string;
  readonly availability: TaxDataAvailability;
  readonly annualCents: MoneyCents | null;
  readonly displayCents: MoneyCents | null;
  readonly formattedValue: string;
  readonly isDeduction: boolean;
  readonly isKnown: boolean;
  readonly explanation: string;
}>;

export type StateLocalTaxPresentation = Readonly<{
  readonly status: StateLocalTaxPresentationStatus;
  readonly displayPeriod: TakeHomePayDisplayPeriod;
  /**
   * Annual sum of known state/local components in cents.
   * Strictly `null` when `status === "ALL_UNAVAILABLE"` so unavailable taxes never become zero.
   */
  readonly annualKnownSubtotalCents: MoneyCents | null;
  /** Period-adjusted known subtotal (`yearly` or `monthly`); strictly `null` when `ALL_UNAVAILABLE`. */
  readonly displayKnownSubtotalCents: MoneyCents | null;
  readonly primaryDisplay: string;
  readonly isDeduction: boolean;
  readonly hasUnavailableComponents: boolean;
  readonly knownComponentCount: number;
  readonly unavailableComponentCount: number;
  readonly badgeLabel: string | null;
  readonly popoverTitle: string;
  readonly popoverSummary: string;
  readonly comparisonValueLabel: string;
  readonly comparisonSubLabel: string;
  readonly components: readonly StateLocalTaxComponentPresentation[];
  readonly includedComponents: readonly StateLocalTaxComponentPresentation[];
  readonly unavailableComponents: readonly StateLocalTaxComponentPresentation[];
}>;

export type StateLocalTaxBreakdownSlice = Pick<
  TakeHomePayBreakdown,
  | "stateIncomeTaxCents"
  | "stateEmployeePayrollTaxCents"
  | "localIncomeTaxCents"
  | "localEmployeePayrollTaxCents"
  | "taxComponentAvailability"
>;

export type ScenarioComparisonPresentation<
  T extends {
    readonly result: Pick<
      TakeHomePayBreakdown,
      "completeTotalsAvailable" | "annualKnownTaxTakeHomeCents" | "annualTakeHomeCents"
    >;
  },
> = Readonly<{
  readonly orderedScenarios: readonly T[];
  readonly allScenariosComplete: boolean;
  readonly showFinancialWinnerIndicators: boolean;
  readonly highestTakeHomeCents: MoneyCents | null;
  readonly headerDescription: string;
  readonly incompleteCoverageNotice: string | null;
}>;

const ZERO = 0 as MoneyCents;

function formatCurrencyCents(centsValue: MoneyCents): string {
  return `$${(Math.abs(centsValue) / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDeductionCents(centsValue: MoneyCents): string {
  return centsValue > 0 ? `- ${formatCurrencyCents(centsValue)}` : formatCurrencyCents(centsValue);
}

function defaultComponentExplanation(
  id: StateLocalTaxComponentId,
  availability: TaxDataAvailability,
  annualCents: MoneyCents | null,
): string {
  if (availability === "NOT_APPLICABLE") {
    if (id === "stateIncomeTax") return "No individual state wage income tax applies.";
    if (id === "stateEmployeePayrollTax") return "No mandatory employee-paid state payroll tax applies.";
    if (id === "localIncomeTax") return "No local individual wage income tax applies.";
    return "No mandatory local employee payroll tax applies.";
  }
  if (availability === "UNAVAILABLE" || annualCents === null) {
    return "Not modeled or not authorized for this scenario; excluded from totals.";
  }
  if (annualCents === 0) {
    return "Verified $0.00 liability for this scenario.";
  }
  return "Verified estimate included in known taxes.";
}

function componentLabelFor(
  id: StateLocalTaxComponentId,
  stateCode?: string,
): Readonly<{ label: string; shortLabel: string }> {
  const normalizedState = stateCode?.trim().toUpperCase();
  switch (id) {
    case "stateIncomeTax":
      return {
        label: "State individual income tax",
        shortLabel: normalizedState === "CA" ? "California PIT" : "State individual income tax",
      };
    case "stateEmployeePayrollTax":
      return {
        label: "State employee payroll tax",
        shortLabel:
          normalizedState === "WA"
            ? "Washington Paid Leave and WA Cares"
            : normalizedState === "CA"
              ? "California SDI/PFL"
              : "State employee payroll tax",
      };
    case "localIncomeTax":
      return {
        label: "Local income tax",
        shortLabel: "Local income tax",
      };
    case "localEmployeePayrollTax":
      return {
        label: "Local employee payroll tax",
        shortLabel: "Local employee payroll tax",
      };
  }
}

function simplifyComponentExplanation(
  id: StateLocalTaxComponentId,
  availability: TaxDataAvailability,
  annualCents: MoneyCents | null,
  rawMessage: string | null,
): string {
  const MAX_CONCISE_LENGTH = 95;
  if (availability === "NOT_APPLICABLE") {
    if (rawMessage && rawMessage.length <= MAX_CONCISE_LENGTH) return rawMessage;
    return defaultComponentExplanation(id, "NOT_APPLICABLE", ZERO);
  }
  if (availability === "UNAVAILABLE" || annualCents === null) {
    if (rawMessage) {
      if (/DE 4|California PIT/i.test(rawMessage)) {
        return "California PIT requires DE 4 withholding details; excluded from totals.";
      }
      if (/not currently authorized|authorized,\s*fact-complete rule/i.test(rawMessage)) {
        return "Not yet supported for this state; excluded from totals (not assumed $0).";
      }
      if (/selected location|local income-tax|local employee payroll-tax/i.test(rawMessage)) {
        return "Not yet supported for local jurisdictions; excluded from totals.";
      }
      if (/tax year/i.test(rawMessage)) {
        return "Not available for this tax year; excluded from totals.";
      }
      if (rawMessage.length <= MAX_CONCISE_LENGTH) return rawMessage;
    }
    return "Not supported for this scenario; excluded from totals.";
  }
  if (rawMessage && rawMessage.length <= MAX_CONCISE_LENGTH) return rawMessage;
  return defaultComponentExplanation(id, availability, annualCents);
}

function buildComponentPresentation(
  id: StateLocalTaxComponentId,
  availabilityInfo: TaxComponentAvailability,
  annualCents: MoneyCents | null,
  displayPeriod: TakeHomePayDisplayPeriod,
  stateCode?: string,
): StateLocalTaxComponentPresentation {
  const { label, shortLabel } = componentLabelFor(id, stateCode);
  const availability = availabilityInfo.availability;
  const trimmedMessage = availabilityInfo.message?.trim() || null;

  if (availability === "NOT_APPLICABLE") {
    return {
      id,
      label,
      shortLabel,
      availability,
      annualCents: ZERO,
      displayCents: ZERO,
      formattedValue: "Not applicable",
      isDeduction: false,
      isKnown: true,
      explanation: simplifyComponentExplanation(id, availability, ZERO, trimmedMessage),
    };
  }

  const isCalculated =
    (availability === "VERIFIED" || availability === "PREVIOUSLY_VERIFIED") && annualCents !== null;
  if (!isCalculated) {
    return {
      id,
      label,
      shortLabel,
      availability: "UNAVAILABLE",
      annualCents: null,
      displayCents: null,
      formattedValue: "Unavailable",
      isDeduction: false,
      isKnown: false,
      explanation: simplifyComponentExplanation(id, "UNAVAILABLE", null, trimmedMessage),
    };
  }

  const displayCents = displayPeriodAmount(annualCents, displayPeriod);
  const isVerifiedZero = annualCents === 0;
  return {
    id,
    label,
    shortLabel,
    availability,
    annualCents,
    displayCents,
    formattedValue: isVerifiedZero ? "Verified zero ($0.00)" : formatDeductionCents(displayCents),
    isDeduction: displayCents > 0,
    isKnown: true,
    explanation: simplifyComponentExplanation(id, availability, annualCents, trimmedMessage),
  };
}

/** Presentation-only subtotal: UNAVAILABLE components are omitted, never converted to zero. */
export function summarizeStateLocalTaxes(components: readonly StateLocalTaxComponent[]): StateLocalTaxSummary {
  let annualKnownComponentsCents = ZERO;
  let hasUnavailableComponents = false;

  for (const component of components) {
    if (component.availability === "UNAVAILABLE") {
      hasUnavailableComponents = true;
      continue;
    }
    if (component.availability === "NOT_APPLICABLE") continue;
    if (component.annualCents === null) {
      hasUnavailableComponents = true;
      continue;
    }
    annualKnownComponentsCents = (annualKnownComponentsCents + component.annualCents) as MoneyCents;
  }

  return { annualKnownComponentsCents, hasUnavailableComponents };
}

/**
 * Reusable presentation view-model for the four state/local tax components across
 * Calculator #1 cards, expandable breakdowns, popovers, and scenario comparisons.
 *
 * Pure presentation layer: does not alter tax calculations, fail-closed aggregation,
 * or authorization boundaries, and never converts unavailable taxes into zero.
 */
export function buildStateLocalTaxPresentation(
  breakdown: StateLocalTaxBreakdownSlice,
  displayPeriod: TakeHomePayDisplayPeriod = "yearly",
  stateCode?: string,
): StateLocalTaxPresentation {
  const components: readonly StateLocalTaxComponentPresentation[] = [
    buildComponentPresentation(
      "stateIncomeTax",
      breakdown.taxComponentAvailability.stateIncomeTax,
      breakdown.stateIncomeTaxCents,
      displayPeriod,
      stateCode,
    ),
    buildComponentPresentation(
      "stateEmployeePayrollTax",
      breakdown.taxComponentAvailability.stateEmployeePayrollTax,
      breakdown.stateEmployeePayrollTaxCents,
      displayPeriod,
      stateCode,
    ),
    buildComponentPresentation(
      "localIncomeTax",
      breakdown.taxComponentAvailability.localIncomeTax,
      breakdown.localIncomeTaxCents,
      displayPeriod,
      stateCode,
    ),
    buildComponentPresentation(
      "localEmployeePayrollTax",
      breakdown.taxComponentAvailability.localEmployeePayrollTax,
      breakdown.localEmployeePayrollTaxCents,
      displayPeriod,
      stateCode,
    ),
  ];

  const includedComponents = components.filter((item) => item.isKnown);
  const unavailableComponents = components.filter((item) => !item.isKnown);
  const calculatedComponents = components.filter(
    (item) =>
      (item.availability === "VERIFIED" || item.availability === "PREVIOUSLY_VERIFIED") &&
      item.annualCents !== null,
  );
  const notApplicableComponents = components.filter(
    (item) => item.availability === "NOT_APPLICABLE",
  );
  const totalCount = components.length;
  const knownComponentCount = includedComponents.length;
  const unavailableComponentCount = unavailableComponents.length;

  if (unavailableComponentCount === totalCount) {
    return {
      status: "ALL_UNAVAILABLE",
      displayPeriod,
      annualKnownSubtotalCents: null,
      displayKnownSubtotalCents: null,
      primaryDisplay: "Unavailable",
      isDeduction: false,
      hasUnavailableComponents: true,
      knownComponentCount: 0,
      unavailableComponentCount,
      badgeLabel: `${unavailableComponentCount} ${unavailableComponentCount === 1 ? "component" : "components"} excluded`,
      popoverTitle: "State & local taxes unavailable",
      popoverSummary:
        "None of the four modeled state or local tax components are authorized for this scenario yet. Unavailable taxes are never treated as zero and are excluded from known-tax totals.",
      comparisonValueLabel: "Unavailable",
      comparisonSubLabel: `0 of ${totalCount} modeled`,
      components,
      includedComponents,
      unavailableComponents,
    };
  }

  const annualKnownSubtotalCents = calculatedComponents.reduce(
    (sum, item) => (sum + (item.annualCents ?? 0)) as MoneyCents,
    ZERO,
  );
  const displayKnownSubtotalCents = displayPeriodAmount(annualKnownSubtotalCents, displayPeriod);
  const isDeduction = displayKnownSubtotalCents > 0;
  const primaryDisplay = formatDeductionCents(displayKnownSubtotalCents);

  if (unavailableComponentCount === 0 && calculatedComponents.length > 0) {
    const isVerifiedZero = annualKnownSubtotalCents === 0;
    return {
      status: "COMPLETE_CALCULATED",
      displayPeriod,
      annualKnownSubtotalCents,
      displayKnownSubtotalCents,
      primaryDisplay,
      isDeduction,
      hasUnavailableComponents: false,
      knownComponentCount,
      unavailableComponentCount: 0,
      badgeLabel: isVerifiedZero ? "Verified zero" : null,
      popoverTitle: "Complete state & local tax coverage",
      popoverSummary: "All modeled state and local tax components are verified for this scenario.",
      comparisonValueLabel: primaryDisplay,
      comparisonSubLabel: isVerifiedZero ? "Verified zero" : "Complete",
      components,
      includedComponents,
      unavailableComponents,
    };
  }

  if (unavailableComponentCount === 0 && calculatedComponents.length === 0) {
    return {
      status: "COMPLETE_NOT_APPLICABLE",
      displayPeriod,
      annualKnownSubtotalCents: ZERO,
      displayKnownSubtotalCents: ZERO,
      primaryDisplay: formatCurrencyCents(ZERO),
      isDeduction: false,
      hasUnavailableComponents: false,
      knownComponentCount,
      unavailableComponentCount: 0,
      badgeLabel: "No state or local wage tax",
      popoverTitle: "No state or local wage tax",
      popoverSummary:
        "All modeled state and local wage tax components are verified as not applicable ($0.00) for this scenario.",
      comparisonValueLabel: formatCurrencyCents(ZERO),
      comparisonSubLabel: "No state or local wage tax",
      components,
      includedComponents,
      unavailableComponents,
    };
  }

  if (calculatedComponents.length > 0) {
    const isVerifiedZero = annualKnownSubtotalCents === 0;
    return {
      status: "PARTIAL_CALCULATED",
      displayPeriod,
      annualKnownSubtotalCents,
      displayKnownSubtotalCents,
      primaryDisplay,
      isDeduction,
      hasUnavailableComponents: true,
      knownComponentCount,
      unavailableComponentCount,
      badgeLabel: isVerifiedZero
        ? `Partial · Verified zero (${knownComponentCount} of ${totalCount} known)`
        : `Partial · ${knownComponentCount} of ${totalCount} known`,
      popoverTitle: "Partial state & local tax coverage",
      popoverSummary:
        "This figure includes only verified state or local tax components. Unavailable components are excluded and are never treated as zero, so this is not a complete after-tax estimate.",
      comparisonValueLabel: primaryDisplay,
      comparisonSubLabel: isVerifiedZero
        ? `Verified zero · Partial (${knownComponentCount} of ${totalCount})`
        : `Partial (${knownComponentCount} of ${totalCount} known)`,
      components,
      includedComponents,
      unavailableComponents,
    };
  }

  // PARTIAL_NOT_APPLICABLE: >=1 NOT_APPLICABLE, 0 calculated, >=1 UNAVAILABLE
  const stateIncomeNotApplicable =
    breakdown.taxComponentAvailability.stateIncomeTax.availability === "NOT_APPLICABLE";
  return {
    status: "PARTIAL_NOT_APPLICABLE",
    displayPeriod,
    annualKnownSubtotalCents: ZERO,
    displayKnownSubtotalCents: ZERO,
    primaryDisplay: formatCurrencyCents(ZERO),
    isDeduction: false,
    hasUnavailableComponents: true,
    knownComponentCount,
    unavailableComponentCount,
    badgeLabel: stateIncomeNotApplicable
      ? "Partial · No state income tax"
      : `Partial · ${notApplicableComponents.length} of ${totalCount} not applicable`,
    popoverTitle: "Partial state & local tax coverage",
    popoverSummary:
      "At least one tax component is verified as not applicable ($0.00), while other state or local components remain unavailable and are excluded rather than assumed to be zero.",
    comparisonValueLabel: formatCurrencyCents(ZERO),
    comparisonSubLabel: stateIncomeNotApplicable
      ? `No state income tax · Partial (${knownComponentCount} of ${totalCount})`
      : `Partial (${knownComponentCount} of ${totalCount} known)`,
    components,
    includedComponents,
    unavailableComponents,
  };
}

/**
 * Prepares saved-scenario comparison ordering and winner-indicator controls.
 *
 * Whenever ANY compared scenario has incomplete tax coverage (`completeTotalsAvailable !== true`),
 * superiority rankings and financial winner/difference indicators are strictly suppressed and
 * scenarios remain in their original selection order so partial known-tax figures never imply
 * an after-all-tax financial winner.
 */
export function prepareScenarioComparisonPresentation<
  T extends {
    readonly result: Pick<
      TakeHomePayBreakdown,
      "completeTotalsAvailable" | "annualKnownTaxTakeHomeCents" | "annualTakeHomeCents"
    >;
  },
>(scenarios: readonly T[]): ScenarioComparisonPresentation<T> {
  const allScenariosComplete =
    scenarios.length > 0 &&
    scenarios.every((scenario) => scenario.result.completeTotalsAvailable === true);

  if (allScenariosComplete) {
    const orderedScenarios = rankSavedScenarioComparisonScenarios(scenarios);
    const highestTakeHomeCents =
      orderedScenarios[0]?.result.annualTakeHomeCents ??
      orderedScenarios[0]?.result.annualKnownTaxTakeHomeCents ??
      null;
    return {
      orderedScenarios,
      allScenariosComplete: true,
      showFinancialWinnerIndicators: true,
      highestTakeHomeCents,
      headerDescription:
        "Sorted by annual take-home pay (highest first). All modeled tax components are verified across the selected scenarios.",
      incompleteCoverageNotice: null,
    };
  }

  return {
    orderedScenarios: [...scenarios],
    allScenariosComplete: false,
    showFinancialWinnerIndicators: false,
    highestTakeHomeCents: null,
    headerDescription:
      "Displayed in selection order. Rankings and financial winner indicators are hidden because one or more scenarios have incomplete state or local tax coverage.",
    incompleteCoverageNotice:
      "Incomplete tax coverage: one or more selected scenarios exclude unavailable state or local tax components. Known-tax figures are shown for reference only, and superiority rankings and dollar differences are suppressed so partial coverage never implies a financial winner.",
  };
}
