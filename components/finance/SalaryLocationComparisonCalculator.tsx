"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import deleteDialogStyles from "./TakeHomePaySavedScenarioDeleteDialog.module.css";
import { SalaryLocationSavedScenarios } from "@/components/finance/SalaryLocationSavedScenarios";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type {
  ExpenseCategoryOverride,
  ExpenseInputMode,
  HousingConfigurationInput,
  HousingMode,
  LocationExpenseOverrides,
} from "@/lib/finance/locationCost/types";
import type { SalaryLocationSavedScenario } from "@/lib/finance/salaryLocation/savedScenarios";
import type {
  SalaryLocationAudienceTier,
  SalaryLocationComparisonInput,
  SalaryLocationComparisonResult,
  SalaryLocationSideInput,
} from "@/lib/finance/salaryLocation/types";
import {
  SAVED_SCENARIO_NAME_MAX_LENGTH,
  validateScenarioName,
} from "@/lib/finance/savedScenarios";
import { US_STATE_AND_DC_CODES, type StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import type { FilingStatus } from "@/lib/finance/takeHomePay/types";
import type { FinanceCountyRecord, FinanceZipResolution } from "@/lib/geo/financeGeography";

const US_STATE_NAMES: Readonly<Record<StateOrDistrictCode, string>> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida",
  GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana",
  IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine",
  MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi",
  MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire",
  NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island",
  SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin",
  WY: "Wyoming",
};

const FILING_STATUS_OPTIONS: ReadonlyArray<{ value: FilingStatus; label: string }> = [
  { value: "single", label: "Single" },
  { value: "marriedFilingJointly", label: "Married Filing Jointly" },
  { value: "marriedFilingSeparately", label: "Married Filing Separately" },
  { value: "headOfHousehold", label: "Head of Household" },
];

type ExpenseCategoryKey = keyof LocationExpenseOverrides;

const EXPENSE_CATEGORIES: ReadonlyArray<{ key: ExpenseCategoryKey; label: string }> = [
  { key: "utilities", label: "Utilities" },
  { key: "food", label: "Food (Home & Away)" },
  { key: "transportation", label: "Transportation" },
  { key: "childcare", label: "Paid Childcare" },
  { key: "healthcare", label: "Healthcare (Out-of-Pocket)" },
  { key: "other", label: "Other Living Expenses" },
];

type ExpenseFormState = {
  mode: ExpenseInputMode;
  actualMonthlyDollars: string;
};

type LocationFormState = {
  stateCode: StateOrDistrictCode | "";
  countyFips: string;
  countyName: string;
  zipInput: string;
  zipResolution: FinanceZipResolution | null;
  zipResolving: boolean;
  counties: FinanceCountyRecord[];
  primaryAnnualDollars: string;
  spouseAnnualDollars: string;
  housingMode: HousingMode;
  rentMode: ExpenseInputMode;
  actualMonthlyRentDollars: string;
  utilitiesIncludedInRent: boolean;
  monthlyMortgageDollars: string;
  mortgageIncludesEscrowPiti: boolean;
  homeValueDollars: string;
  propertyTaxOverride: ExpenseFormState;
  insuranceOverride: ExpenseFormState;
  hoaOverride: ExpenseFormState;
  maintenanceOverride: ExpenseFormState;
  expenses: Record<ExpenseCategoryKey, ExpenseFormState>;
  expensesExpanded: boolean;
};

function createDefaultExpenses(): Record<ExpenseCategoryKey, ExpenseFormState> {
  return {
    utilities: { mode: "ESTIMATED", actualMonthlyDollars: "" },
    food: { mode: "ESTIMATED", actualMonthlyDollars: "" },
    transportation: { mode: "ESTIMATED", actualMonthlyDollars: "" },
    childcare: { mode: "ESTIMATED", actualMonthlyDollars: "" },
    healthcare: { mode: "ESTIMATED", actualMonthlyDollars: "" },
    other: { mode: "ESTIMATED", actualMonthlyDollars: "" },
  };
}

function createInitialLocationState(
  defaultState: StateOrDistrictCode | "",
  defaultSalary: string,
): LocationFormState {
  return {
    stateCode: defaultState,
    countyFips: "",
    countyName: "",
    zipInput: "",
    zipResolution: null,
    zipResolving: false,
    counties: [],
    primaryAnnualDollars: defaultSalary,
    spouseAnnualDollars: "",
    housingMode: "renting",
    rentMode: "ESTIMATED",
    actualMonthlyRentDollars: "",
    utilitiesIncludedInRent: false,
    monthlyMortgageDollars: "",
    mortgageIncludesEscrowPiti: false,
    homeValueDollars: "",
    propertyTaxOverride: { mode: "ESTIMATED", actualMonthlyDollars: "" },
    insuranceOverride: { mode: "ESTIMATED", actualMonthlyDollars: "" },
    hoaOverride: { mode: "NOT_APPLICABLE", actualMonthlyDollars: "" },
    maintenanceOverride: { mode: "ESTIMATED", actualMonthlyDollars: "" },
    expenses: createDefaultExpenses(),
    expensesExpanded: false,
  };
}

function parseDollarsToCents(raw: string): MoneyCents | null {
  const cleaned = raw.replace(/[$,\s]/g, "");
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) as MoneyCents;
}

function formatCents(cents: number | null | undefined, period: "annual" | "monthly"): string {
  if (cents === null || cents === undefined) return "Not available";
  const value = period === "monthly" ? cents / 12 : cents;
  const sign = value < 0 ? "-" : "";
  return `${sign}$${Math.round(Math.abs(value) / 100).toLocaleString("en-US")}`;
}

function formatExactCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "Not available";
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${Math.round(Math.abs(cents) / 100).toLocaleString("en-US")}`;
}

function formatDeltaCents(cents: number | null | undefined, period: "annual" | "monthly"): string {
  if (cents === null || cents === undefined) return "Not comparable";
  const value = period === "monthly" ? cents / 12 : cents;
  const roundedDollars = Math.round(value / 100);
  if (roundedDollars === 0) return "$0";
  const sign = roundedDollars > 0 ? "+" : "-";
  return `${sign}$${Math.abs(roundedDollars).toLocaleString("en-US")}`;
}

function formatBpsPct(bps: number | null | undefined, signed = false): string {
  if (bps === null || bps === undefined) return "Not available";
  const pct = (Math.abs(bps) / 100).toFixed(1);
  if (!signed) return `${bps < 0 ? "-" : ""}${pct}%`;
  if (bps === 0) return "0.0%";
  return `${bps > 0 ? "+" : "-"}${pct}%`;
}

function deltaColor(delta: number | null | undefined, higherIsBetter: boolean): string {
  if (delta === null || delta === undefined || delta === 0) return "text-slate-600";
  const good = higherIsBetter ? delta > 0 : delta < 0;
  return good ? "font-semibold text-emerald-700" : "font-semibold text-rose-700";
}

function toOverridePayload(state: ExpenseFormState): ExpenseCategoryOverride {
  return {
    mode: state.mode,
    actualMonthlyCents: state.mode === "ACTUAL" ? parseDollarsToCents(state.actualMonthlyDollars) : null,
  };
}

function fromOverridePayload(
  override: ExpenseCategoryOverride | undefined,
  defaultMode: ExpenseInputMode = "ESTIMATED",
): ExpenseFormState {
  if (!override) return { mode: defaultMode, actualMonthlyDollars: "" };
  return {
    mode: override.mode,
    actualMonthlyDollars:
      override.mode === "ACTUAL" && override.actualMonthlyCents !== null && override.actualMonthlyCents !== undefined
        ? String(Math.round(override.actualMonthlyCents / 100))
        : "",
  };
}

function restoreLocationFromInput(side: SalaryLocationSideInput): LocationFormState {
  const base = createInitialLocationState(
    (side.stateCode as StateOrDistrictCode) || "TX",
    String(Math.round(side.primaryAnnualW2Cents / 100)),
  );
  const h = side.housing;
  return {
    ...base,
    countyFips: side.countyFips ?? "",
    countyName: side.countyName ?? "",
    zipInput: side.zipCode ?? "",
    spouseAnnualDollars:
      side.spouseAnnualW2Cents && side.spouseAnnualW2Cents > 0
        ? String(Math.round(side.spouseAnnualW2Cents / 100))
        : "",
    housingMode: h?.mode ?? "renting",
    rentMode: h?.rentMode ?? "ESTIMATED",
    actualMonthlyRentDollars:
      h?.actualMonthlyRentCents != null ? String(Math.round(h.actualMonthlyRentCents / 100)) : "",
    utilitiesIncludedInRent: Boolean(h?.utilitiesIncludedInRent),
    monthlyMortgageDollars:
      h?.monthlyMortgagePaymentCents != null
        ? String(Math.round(h.monthlyMortgagePaymentCents / 100))
        : "",
    mortgageIncludesEscrowPiti: Boolean(h?.mortgageIncludesEscrowPiti),
    homeValueDollars:
      h?.homeValueCents != null ? String(Math.round(h.homeValueCents / 100)) : "",
    propertyTaxOverride: fromOverridePayload(h?.propertyTaxOverride, "ESTIMATED"),
    insuranceOverride: fromOverridePayload(h?.insuranceOverride, "ESTIMATED"),
    hoaOverride: fromOverridePayload(h?.hoaOverride, "NOT_APPLICABLE"),
    maintenanceOverride: fromOverridePayload(h?.maintenanceOverride, "ESTIMATED"),
    expenses: {
      utilities: fromOverridePayload(side.expenseOverrides?.utilities),
      food: fromOverridePayload(side.expenseOverrides?.food),
      transportation: fromOverridePayload(side.expenseOverrides?.transportation),
      childcare: fromOverridePayload(side.expenseOverrides?.childcare),
      healthcare: fromOverridePayload(side.expenseOverrides?.healthcare),
      other: fromOverridePayload(side.expenseOverrides?.other),
    },
  };
}

type Props = {
  readonly surface: "visitor" | "workspace";
  readonly initialTier?: SalaryLocationAudienceTier;
  readonly initialStateA?: StateOrDistrictCode | "";
  readonly intelligenceEnabled?: boolean;
};

export function SalaryLocationComparisonCalculator({
  surface,
  initialTier = surface === "visitor" ? "public" : "free",
  initialStateA = "TX",
  intelligenceEnabled = false,
}: Props) {
  const tier = initialTier;
  const isPublic = tier === "public";
  const isFree = tier === "free";
  const isProOrPower = tier === "pro" || tier === "power";
  const isPower = tier === "power";

  const [displayPeriod, setDisplayPeriod] = useState<"annual" | "monthly">("annual");
  const [filingStatus, setFilingStatus] = useState<FilingStatus>("single");
  const [adults, setAdults] = useState<number>(1);
  const [children, setChildren] = useState<number>(0);
  const [paidChildcareApplicable, setPaidChildcareApplicable] = useState<boolean>(false);

  const [locA, setLocA] = useState<LocationFormState>(() =>
    createInitialLocationState(initialStateA || "TX", "120000"),
  );
  const [locB, setLocB] = useState<LocationFormState>(() =>
    createInitialLocationState(initialStateA === "CA" ? "TX" : "CA", "145000"),
  );

  const [result, setResult] = useState<SalaryLocationComparisonResult | null>(null);
  const [lastSubmittedInput, setLastSubmittedInput] =
    useState<SalaryLocationComparisonInput | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedScenarioName, setLoadedScenarioName] = useState<string | null>(null);

  // Save Scenario modal state
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Saved Scenarios state (Pro/Power)
  const [savedItems, setSavedItems] = useState<readonly SalaryLocationSavedScenario[]>([]);
  const [savedLimit, setSavedLimit] = useState<number>(isPower ? 20 : isProOrPower ? 5 : 0);
  const [savedTotalRetained, setSavedTotalRetained] = useState<number>(0);
  const [savedHiddenRetained, setSavedHiddenRetained] = useState<number>(0);
  const [savedLoading, setSavedLoading] = useState<boolean>(isProOrPower);

  const refreshSavedScenarios = useCallback(async () => {
    if (!isProOrPower) return;
    setSavedLoading(true);
    try {
      const res = await fetch("/api/finance/salary-location-comparison/scenarios");
      if (!res.ok) return;
      const data = (await res.json()) as {
        scenarios: SalaryLocationSavedScenario[];
        limit: number;
        totalRetainedCount: number;
        hiddenRetainedCount: number;
      };
      setSavedItems(data.scenarios ?? []);
      setSavedLimit(data.limit ?? (isPower ? 20 : 5));
      setSavedTotalRetained(data.totalRetainedCount ?? 0);
      setSavedHiddenRetained(data.hiddenRetainedCount ?? 0);
    } finally {
      setSavedLoading(false);
    }
  }, [isProOrPower, isPower]);

  useEffect(() => {
    void refreshSavedScenarios();
  }, [refreshSavedScenarios]);

  const loadCountiesForSide = useCallback(
    async (
      stateCode: StateOrDistrictCode | "",
      setter: React.Dispatch<React.SetStateAction<LocationFormState>>,
    ) => {
      if (!isProOrPower || !stateCode) return;
      try {
        const res = await fetch(
          `/api/finance/salary-location-comparison/geography?state=${encodeURIComponent(stateCode)}`,
        );
        if (!res.ok) return;
        const data = (await res.json()) as { counties?: FinanceCountyRecord[] };
        setter((prev) =>
          prev.stateCode === stateCode ? { ...prev, counties: data.counties ?? [] } : prev,
        );
      } catch {
        // Non-blocking; state-level calculation remains available
      }
    },
    [isProOrPower],
  );

  useEffect(() => {
    void loadCountiesForSide(locA.stateCode, setLocA);
  }, [locA.stateCode, loadCountiesForSide]);

  useEffect(() => {
    void loadCountiesForSide(locB.stateCode, setLocB);
  }, [locB.stateCode, loadCountiesForSide]);

  async function resolveZipForSide(
    zipRaw: string,
    selectedCountyFips: string | undefined,
    setter: React.Dispatch<React.SetStateAction<LocationFormState>>,
  ) {
    if (!isProOrPower) return;
    const trimmed = zipRaw.trim();
    if (!/^[0-9]{5}$/.test(trimmed)) return;
    setter((prev) => ({ ...prev, zipResolving: true }));
    try {
      const qs = new URLSearchParams({ zip: trimmed });
      if (selectedCountyFips) qs.set("countyFips", selectedCountyFips);
      const res = await fetch(`/api/finance/salary-location-comparison/geography?${qs.toString()}`);
      if (!res.ok) {
        setter((prev) => ({ ...prev, zipResolving: false }));
        return;
      }
      const data = (await res.json()) as { resolution?: FinanceZipResolution };
      const resolution = data.resolution ?? null;
      setter((prev) => {
        if (!resolution) return { ...prev, zipResolving: false };
        if (resolution.outcome === "AUTO" && resolution.resolvedCounty) {
          return {
            ...prev,
            zipResolving: false,
            zipResolution: resolution,
            stateCode: resolution.resolvedCounty.stateAb as StateOrDistrictCode,
            countyFips: resolution.resolvedCounty.countyFips,
            countyName: resolution.resolvedCounty.countyName,
          };
        }
        return { ...prev, zipResolving: false, zipResolution: resolution };
      });
    } catch {
      setter((prev) => ({ ...prev, zipResolving: false }));
    }
  }

  function buildSidePayload(state: LocationFormState, label: string): SalaryLocationSideInput | string {
    if (!state.stateCode) return `Select a state for ${label}.`;
    const primaryCents = parseDollarsToCents(state.primaryAnnualDollars);
    if (primaryCents === null) return `Enter a valid annual primary salary for ${label}.`;

    if (!isProOrPower) {
      return {
        stateCode: state.stateCode,
        primaryAnnualW2Cents: primaryCents,
      };
    }

    const spouseCents = state.spouseAnnualDollars.trim()
      ? parseDollarsToCents(state.spouseAnnualDollars)
      : (0 as MoneyCents);
    if (spouseCents === null) return `Enter a valid spouse salary for ${label}.`;

    const housing: HousingConfigurationInput = {
      mode: state.housingMode,
      rentMode: state.rentMode,
      actualMonthlyRentCents:
        state.housingMode === "renting" && state.rentMode === "ACTUAL"
          ? parseDollarsToCents(state.actualMonthlyRentDollars)
          : null,
      utilitiesIncludedInRent: state.utilitiesIncludedInRent,
      monthlyMortgagePaymentCents:
        state.housingMode === "owning_with_mortgage"
          ? parseDollarsToCents(state.monthlyMortgageDollars)
          : null,
      mortgageIncludesEscrowPiti: state.mortgageIncludesEscrowPiti,
      homeValueCents:
        state.housingMode !== "renting" ? parseDollarsToCents(state.homeValueDollars) : null,
      propertyTaxOverride: toOverridePayload(state.propertyTaxOverride),
      insuranceOverride: toOverridePayload(state.insuranceOverride),
      hoaOverride: toOverridePayload(state.hoaOverride),
      maintenanceOverride: toOverridePayload(state.maintenanceOverride),
    };

    const expenseOverrides: LocationExpenseOverrides = {
      utilities: toOverridePayload(state.expenses.utilities),
      food: toOverridePayload(state.expenses.food),
      transportation: toOverridePayload(state.expenses.transportation),
      childcare: paidChildcareApplicable
        ? toOverridePayload(state.expenses.childcare)
        : { mode: "NOT_APPLICABLE", actualMonthlyCents: null },
      healthcare: toOverridePayload(state.expenses.healthcare),
      other: toOverridePayload(state.expenses.other),
    };

    const selectedCounty = state.counties.find((c) => c.countyFips === state.countyFips);
    return {
      stateCode: state.stateCode,
      countyFips: state.countyFips || null,
      countyName: selectedCounty?.countyName ?? (state.countyName || null),
      zipCode: /^[0-9]{5}$/.test(state.zipInput.trim()) ? state.zipInput.trim() : null,
      primaryAnnualW2Cents: primaryCents,
      spouseAnnualW2Cents: spouseCents,
      housing,
      expenseOverrides,
    };
  }

  async function handleCompare() {
    setError(null);
    const sideA = buildSidePayload(locA, "Location A");
    if (typeof sideA === "string") {
      setError(sideA);
      return;
    }
    const sideB = buildSidePayload(locB, "Location B");
    if (typeof sideB === "string") {
      setError(sideB);
      return;
    }

    const payload: SalaryLocationComparisonInput = {
      taxYear: 2026,
      filingStatus: isPublic ? "single" : filingStatus,
      adults: isProOrPower ? adults : undefined,
      children: isProOrPower ? children : undefined,
      paidChildcareApplicable: isProOrPower ? paidChildcareApplicable : false,
      locationA: sideA,
      locationB: sideB,
    };

    setLoading(true);
    try {
      const res = await fetch("/api/finance/salary-location-comparison/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { result?: SalaryLocationComparisonResult; error?: string };
      if (!res.ok || !data.result) {
        setError(data.error ?? "Unable to calculate Salary & Location Comparison.");
        return;
      }
      setResult(data.result);
      setLastSubmittedInput(payload);
      setLoadedScenarioName(null);
    } catch {
      setError("Network error while calculating Salary & Location Comparison.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveScenario() {
    if (!isProOrPower || !lastSubmittedInput) return;
    const check = validateScenarioName(saveName);
    if (!check.ok) {
      setSaveError(check.error);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/finance/salary-location-comparison/scenarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: check.name,
          input: lastSubmittedInput,
        }),
      });
      const data = (await res.json()) as {
        result?: SalaryLocationComparisonResult;
        error?: string;
      };
      if (!res.ok) {
        setSaveError(data.error ?? "Unable to save comparison scenario.");
        return;
      }
      if (data.result) setResult(data.result);
      setSaveName("");
      setSaveModalOpen(false);
      await refreshSavedScenarios();
    } catch {
      setSaveError("Network error while saving comparison scenario.");
    } finally {
      setSaving(false);
    }
  }

  function handleLoadSavedScenario(scenario: SalaryLocationSavedScenario) {
    setError(null);
    setFilingStatus(scenario.input.filingStatus);
    if (scenario.input.adults) setAdults(scenario.input.adults);
    if (scenario.input.children !== undefined) setChildren(scenario.input.children);
    setPaidChildcareApplicable(Boolean(scenario.input.paidChildcareApplicable));
    setLocA(restoreLocationFromInput(scenario.input.locationA));
    setLocB(restoreLocationFromInput(scenario.input.locationB));
    setLastSubmittedInput(scenario.input);
    setResult(scenario.result);
    setLoadedScenarioName(scenario.name);
  }

  function renderLocationCard(
    side: "A" | "B",
    state: LocationFormState,
    setter: React.Dispatch<React.SetStateAction<LocationFormState>>,
  ) {
    const label = side === "A" ? "Location A (Current / Baseline)" : "Location B (Offer / Target)";
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <h2 className="text-sm font-semibold text-slate-900">{label}</h2>
          {state.stateCode ? (
            <span className="rounded bg-white px-2 py-0.5 text-xs font-medium text-slate-700 border border-slate-200">
              {US_STATE_NAMES[state.stateCode]} ({state.stateCode})
            </span>
          ) : null}
        </div>

        {/* Salaries */}
        <div className={`grid gap-3 ${isProOrPower ? "sm:grid-cols-2" : "grid-cols-1"}`}>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            <span>Primary Annual W-2 Salary ($)</span>
            <input
              type="number"
              min={0}
              step={1000}
              value={state.primaryAnnualDollars}
              onChange={(e) => setter((p) => ({ ...p, primaryAnnualDollars: e.target.value }))}
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900"
              placeholder="120000"
            />
          </label>
          {isProOrPower ? (
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Spouse Annual W-2 Salary ($, optional)</span>
              <input
                type="number"
                min={0}
                step={1000}
                value={state.spouseAnnualDollars}
                onChange={(e) => setter((p) => ({ ...p, spouseAnnualDollars: e.target.value }))}
                className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900"
                placeholder="0"
              />
            </label>
          ) : null}
        </div>

        {/* Geography */}
        <div className={`grid gap-3 ${isProOrPower ? "sm:grid-cols-3" : "grid-cols-1"}`}>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            <span>State *</span>
            <select
              value={state.stateCode}
              onChange={(e) =>
                setter((p) => ({
                  ...p,
                  stateCode: e.target.value as StateOrDistrictCode | "",
                  countyFips: "",
                  countyName: "",
                  zipInput: "",
                  zipResolution: null,
                }))
              }
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900"
            >
              <option value="">Select State</option>
              {US_STATE_AND_DC_CODES.map((code) => (
                <option key={code} value={code}>
                  {US_STATE_NAMES[code]} ({code})
                </option>
              ))}
            </select>
          </label>

          {isProOrPower ? (
            <>
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                <span>County (optional)</span>
                <select
                  value={state.countyFips}
                  disabled={!state.stateCode || state.counties.length === 0}
                  onChange={(e) => {
                    const nextFips = e.target.value;
                    const found = state.counties.find((c) => c.countyFips === nextFips);
                    setter((p) => ({
                      ...p,
                      countyFips: nextFips,
                      countyName: found?.countyName ?? "",
                    }));
                  }}
                  className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900 disabled:bg-slate-100"
                >
                  <option value="">Statewide benchmark</option>
                  {state.counties.map((c) => (
                    <option key={c.countyFips} value={c.countyFips}>
                      {c.countyName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                <span>5-Digit ZIP (optional)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  value={state.zipInput}
                  onChange={(e) => {
                    const next = e.target.value.replace(/[^0-9]/g, "").slice(0, 5);
                    setter((p) => ({ ...p, zipInput: next, zipResolution: null }));
                    if (next.length === 5) {
                      void resolveZipForSide(next, undefined, setter);
                    }
                  }}
                  placeholder="e.g. 77002"
                  className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900"
                />
              </label>
            </>
          ) : null}
        </div>

        {isProOrPower && state.zipResolving ? (
          <p className="text-xs text-slate-500">Resolving ZIP geography…</p>
        ) : null}

        {isProOrPower && state.zipResolution?.outcome === "CHOICE_REQUIRED" ? (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
            <p className="font-semibold">ZIP {state.zipInput} spans multiple counties — choose one:</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {state.zipResolution.choiceOptions.map((opt) => (
                <button
                  key={opt.countyFips}
                  type="button"
                  onClick={() => void resolveZipForSide(state.zipInput, opt.countyFips, setter)}
                  className="rounded border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
                >
                  {opt.countyName}, {opt.stateAb}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {isProOrPower && state.zipResolution?.outcome === "UNAVAILABLE" ? (
          <p className="text-xs text-rose-700">
            ZIP {state.zipInput} could not be resolved. Clear the ZIP or select a county manually.
          </p>
        ) : null}

        {/* Pro/Power Housing Mode */}
        {isProOrPower ? (
          <div className="space-y-3 rounded-md border border-slate-200 bg-white p-3">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Housing Mode</span>
              <select
                value={state.housingMode}
                onChange={(e) =>
                  setter((p) => ({ ...p, housingMode: e.target.value as HousingMode }))
                }
                className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm font-normal text-slate-900"
              >
                <option value="renting">Renting</option>
                <option value="owning_with_mortgage">Owning with Mortgage</option>
                <option value="owning_without_mortgage">Owning without Mortgage</option>
              </select>
            </label>

            {state.housingMode === "renting" ? (
              <div className="space-y-2">
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                    <span>Monthly Rent Source</span>
                    <select
                      value={state.rentMode}
                      onChange={(e) =>
                        setter((p) => ({ ...p, rentMode: e.target.value as ExpenseInputMode }))
                      }
                      className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                    >
                      <option value="ESTIMATED">Estimated (HUD FMR/SAFMR)</option>
                      <option value="ACTUAL">Actual Monthly Rent</option>
                      <option value="NOT_APPLICABLE">Not Applicable ($0)</option>
                    </select>
                  </label>
                  {state.rentMode === "ACTUAL" ? (
                    <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                      <span>Actual Monthly Rent ($)</span>
                      <input
                        type="number"
                        min={0}
                        value={state.actualMonthlyRentDollars}
                        onChange={(e) =>
                          setter((p) => ({ ...p, actualMonthlyRentDollars: e.target.value }))
                        }
                        className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                        placeholder="2200"
                      />
                    </label>
                  ) : null}
                </div>
                {state.rentMode === "ACTUAL" ? (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={state.utilitiesIncludedInRent}
                      onChange={(e) =>
                        setter((p) => ({ ...p, utilitiesIncludedInRent: e.target.checked }))
                      }
                    />
                    <span>Utilities are included in my rent (prevents double-counting)</span>
                  </label>
                ) : null}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                    <span>Estimated Home Value ($)</span>
                    <input
                      type="number"
                      min={0}
                      step={5000}
                      value={state.homeValueDollars}
                      onChange={(e) => setter((p) => ({ ...p, homeValueDollars: e.target.value }))}
                      className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                      placeholder="500000"
                    />
                  </label>
                  {state.housingMode === "owning_with_mortgage" ? (
                    <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                      <span>Monthly Mortgage Payment ($)</span>
                      <input
                        type="number"
                        min={0}
                        value={state.monthlyMortgageDollars}
                        onChange={(e) =>
                          setter((p) => ({ ...p, monthlyMortgageDollars: e.target.value }))
                        }
                        className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                        placeholder="2600"
                      />
                    </label>
                  ) : null}
                </div>
                {state.housingMode === "owning_with_mortgage" ? (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={state.mortgageIncludesEscrowPiti}
                      onChange={(e) =>
                        setter((p) => ({ ...p, mortgageIncludesEscrowPiti: e.target.checked }))
                      }
                    />
                    <span>Mortgage payment includes property tax &amp; insurance escrow (PITI)</span>
                  </label>
                ) : null}
                <p className="text-[11px] text-slate-500">
                  Defaults use Census ACS effective property tax, 0.35%/yr homeowners insurance, and
                  1.0%/yr maintenance (disclosed, overridable educational assumptions).
                </p>
              </div>
            )}

            {/* Expandable Detailed Expenses */}
            <div className="border-t border-slate-100 pt-2">
              <button
                type="button"
                onClick={() => setter((p) => ({ ...p, expensesExpanded: !p.expensesExpanded }))}
                className="flex w-full items-center justify-between text-xs font-semibold text-sky-700 hover:text-sky-900"
              >
                <span>
                  {state.expensesExpanded ? "Hide" : "Customize"} Living Expenses &amp; Overrides
                </span>
                <span aria-hidden="true">{state.expensesExpanded ? "▲" : "▼"}</span>
              </button>

              {state.expensesExpanded ? (
                <div className="mt-3 space-y-2">
                  {EXPENSE_CATEGORIES.map(({ key, label: catLabel }) => {
                    if (key === "childcare" && !paidChildcareApplicable) return null;
                    const item = state.expenses[key];
                    return (
                      <div
                        key={key}
                        className="grid items-center gap-2 sm:grid-cols-[1.2fr_1fr_1fr]"
                      >
                        <span className="text-xs font-medium text-slate-700">{catLabel}</span>
                        <select
                          value={item.mode}
                          onChange={(e) =>
                            setter((p) => ({
                              ...p,
                              expenses: {
                                ...p.expenses,
                                [key]: { ...p.expenses[key], mode: e.target.value as ExpenseInputMode },
                              },
                            }))
                          }
                          className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
                          aria-label={`${label} ${catLabel} mode`}
                        >
                          <option value="ESTIMATED">Estimated</option>
                          <option value="ACTUAL">Actual ($/mo)</option>
                          <option value="NOT_APPLICABLE">Not Applicable</option>
                        </select>
                        {item.mode === "ACTUAL" ? (
                          <input
                            type="number"
                            min={0}
                            value={item.actualMonthlyDollars}
                            onChange={(e) =>
                              setter((p) => ({
                                ...p,
                                expenses: {
                                  ...p.expenses,
                                  [key]: { ...p.expenses[key], actualMonthlyDollars: e.target.value },
                                },
                              }))
                            }
                            placeholder="$/month"
                            className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
                            aria-label={`${label} ${catLabel} actual monthly amount`}
                          />
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {item.mode === "ESTIMATED" ? "Benchmark" : "Excluded"}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="w-full space-y-5">
      <section className="w-full space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
        {/* Header with Annual/Monthly Toggle & Canonical Close X Button */}
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-sky-700">
              IMMIFIN Finance
            </p>
            <h1 className="mt-0.5 text-2xl font-bold text-slate-900">
              Salary &amp; Location Comparison
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Compare two W-2 salaries and U.S. locations side by side to see how taxes, housing,
              and household living costs change what you keep.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div
              role="group"
              aria-label="Display period"
              className="inline-flex rounded-md border border-slate-300 bg-slate-50 p-0.5 text-xs font-semibold"
            >
              <button
                type="button"
                onClick={() => setDisplayPeriod("annual")}
                className={`rounded px-2.5 py-1 ${
                  displayPeriod === "annual"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Annual
              </button>
              <button
                type="button"
                onClick={() => setDisplayPeriod("monthly")}
                className={`rounded px-2.5 py-1 ${
                  displayPeriod === "monthly"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Monthly
              </button>
            </div>
            <Link
              href="/calculators"
              aria-label="Close and return to calculators"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
              </svg>
            </Link>
          </div>
        </header>

        {loadedScenarioName ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-900">
            <span>
              Loaded saved scenario: <strong>{loadedScenarioName}</strong>
            </span>
            <button
              type="button"
              onClick={() => setLoadedScenarioName(null)}
              className="font-semibold underline hover:text-sky-700"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {/* Shared Household Inputs Bar */}
        {!isPublic ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <div className={`grid items-end gap-3 ${isProOrPower ? "md:grid-cols-4" : "md:grid-cols-2"}`}>
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                <span>Filing Status</span>
                <select
                  value={filingStatus}
                  onChange={(e) => setFilingStatus(e.target.value as FilingStatus)}
                  className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900"
                >
                  {FILING_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              {isProOrPower ? (
                <>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                    <span>Adults in Household</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={adults}
                      onChange={(e) => setAdults(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                      className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                    <span>Children</span>
                    <input
                      type="number"
                      min={0}
                      max={12}
                      value={children}
                      onChange={(e) => {
                        const next = Math.max(0, Math.min(12, Number(e.target.value) || 0));
                        setChildren(next);
                        if (next === 0) setPaidChildcareApplicable(false);
                      }}
                      className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900"
                    />
                  </label>
                  <label className="flex h-10 items-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={paidChildcareApplicable}
                      disabled={children === 0}
                      onChange={(e) => setPaidChildcareApplicable(e.target.checked)}
                    />
                    <span>Paid childcare applies</span>
                  </label>
                </>
              ) : (
                <p className="text-xs text-slate-600">
                  Free tier uses a standardized household benchmark based on filing status (rental
                  housing, paid childcare excluded). Upgrade to Pro to customize household size,
                  spouse income, housing mode, and actual expenses.
                </p>
              )}
            </div>
          </div>
        ) : null}

        {/* Side-by-Side Location A & B Input Cards */}
        <div className="grid gap-4 lg:grid-cols-2">
          {renderLocationCard("A", locA, setLocA)}
          {renderLocationCard("B", locB, setLocB)}
        </div>

        {/* Action Bar: Compare + Save Scenario / Saved Scenarios */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleCompare()}
              className="btn-primary"
            >
              {loading ? "Comparing…" : "Compare"}
            </button>
            {isProOrPower ? (
              <>
                <button
                  type="button"
                  disabled={!result || !lastSubmittedInput}
                  onClick={() => {
                    setSaveError(null);
                    setSaveName(
                      result
                        ? `${result.locationA.stateCode} vs ${result.locationB.stateCode}`
                        : "",
                    );
                    setSaveModalOpen(true);
                  }}
                  className="btn-secondary disabled:opacity-50"
                >
                  Save Scenario
                </button>
                <a href="#saved-scenarios-section" className="btn-secondary">
                  Saved Scenarios ({savedItems.length}/{savedLimit})
                </a>
              </>
            ) : null}
          </div>
          <p className="text-xs text-slate-500">
            Differences are shown as <strong>Location B − Location A</strong>.
          </p>
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            {error}
          </div>
        ) : null}

        {/* Results */}
        {result ? (
          <div className="space-y-5 border-t border-slate-200 pt-5">
            {/* Executive Summary Cards */}
            <div className="grid gap-4 md:grid-cols-3">
              {/* Winner / Net Position Card */}
              <div
                className={`rounded-xl border p-4 ${
                  result.winnerStatus === "INCONCLUSIVE_PARTIAL_DATA"
                    ? "border-amber-300 bg-amber-50/70"
                    : "border-slate-200 bg-slate-50/70"
                }`}
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {result.winnerStatus === "INCONCLUSIVE_PARTIAL_DATA"
                    ? "Incomplete Comparison — Missing Data"
                    : result.winnerStatus === "PUBLIC_COL_ONLY"
                      ? "Public COL Summary"
                      : "Net Financial Advantage (B − A)"}
                </p>
                <p className="mt-1.5 text-lg font-bold text-slate-900">
                  {result.winnerStatus === "LOCATION_B"
                    ? `Location B (${result.locationB.stateCode})`
                    : result.winnerStatus === "LOCATION_A"
                      ? `Location A (${result.locationA.stateCode})`
                      : result.winnerStatus === "TIE"
                        ? "Roughly Equivalent"
                        : result.winnerStatus === "PUBLIC_COL_ONLY"
                          ? formatDeltaCents(result.deltasBMinusA.grossAnnualCents, displayPeriod)
                          : "No Definitive Winner"}
                </p>
                <p className="mt-1 text-xs text-slate-600">{result.winnerSummary}</p>
              </div>

              {/* COL-Based Equivalent Salary Card (Gross) */}
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  COL-Adjusted Equivalent Salary (Gross)
                </p>
                <p className="mt-1.5 text-lg font-bold text-slate-900">
                  {formatCents(result.colEquivalentSalaryB.annualCents, displayPeriod)}
                  <span className="ml-1 text-xs font-normal text-slate-500">
                    /{displayPeriod === "annual" ? "yr" : "mo"}
                  </span>
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Gross cost-of-living index parity only (BEA RPP{" "}
                  {formatBpsPct(result.colEquivalentSalaryB.colIndexDeltaPctBps, true)} vs A). Does
                  not account for taxes or personalized expenses.
                </p>
              </div>

              {/* Power-Only Household Savings-Based Break-Even Salary Card */}
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">
                  Savings Break-Even Salary (Power)
                </p>
                {result.savingsBreakEvenSalaryB.status === "CALCULATED" ? (
                  <>
                    <p className="mt-1.5 text-lg font-bold text-slate-900">
                      {formatCents(
                        result.savingsBreakEvenSalaryB.requiredPrimaryAnnualW2Cents,
                        displayPeriod,
                      )}
                      <span className="ml-1 text-xs font-normal text-slate-500">
                        primary/{displayPeriod === "annual" ? "yr" : "mo"}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      {result.savingsBreakEvenSalaryB.disclosure}
                    </p>
                  </>
                ) : result.savingsBreakEvenSalaryB.status === "INTELLIGENCE_DISABLED" ? (
                  <p className="mt-2 text-xs text-slate-600">
                    Coming soon — IMMIFIN Intelligence.
                  </p>
                ) : result.savingsBreakEvenSalaryB.status === "LOCKED_POWER_ONLY" ? (
                  <p className="mt-2 text-xs text-slate-600">
                    Available on <strong>Power</strong> (IMMIFIN Intelligence). Accounts for taxes
                    and your Location B household expenses to solve for exact net-savings parity.
                  </p>
                ) : (
                  <p className="mt-2 text-xs text-amber-800">
                    {result.savingsBreakEvenSalaryB.disclosure}
                  </p>
                )}
              </div>
            </div>

            {/* Side-by-Side Comparison Table */}
            <div className="w-full overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <th className="py-3 pl-4 pr-3">Category ({displayPeriod === "annual" ? "Annual" : "Monthly"})</th>
                    <th className="py-3 px-3 text-right">
                      Location A ({result.locationA.stateCode})
                    </th>
                    <th className="py-3 px-3 text-right">
                      Location B ({result.locationB.stateCode})
                    </th>
                    <th className="py-3 pl-3 pr-4 text-right">Difference (B − A)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-white font-semibold text-slate-900">
                    <td className="py-2.5 pl-4 pr-3">Gross Household W-2 Income</td>
                    <td className="py-2.5 px-3 text-right">
                      {formatCents(result.locationA.grossAnnualCents, displayPeriod)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {formatCents(result.locationB.grossAnnualCents, displayPeriod)}
                    </td>
                    <td
                      className={`py-2.5 pl-3 pr-4 text-right ${deltaColor(result.deltasBMinusA.grossAnnualCents, true)}`}
                    >
                      {formatDeltaCents(result.deltasBMinusA.grossAnnualCents, displayPeriod)}
                    </td>
                  </tr>

                  {result.locationA.taxes && result.locationB.taxes ? (
                    <>
                      <tr className="bg-slate-50/50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <td colSpan={4} className="py-2 pl-4">
                          Estimated Taxes
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 pl-4 pr-3 text-slate-700">Federal Income Tax</td>
                        <td className="py-2 px-3 text-right">
                          {formatCents(result.locationA.taxes.federalIncomeCents, displayPeriod)}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {formatCents(result.locationB.taxes.federalIncomeCents, displayPeriod)}
                        </td>
                        <td className="py-2 pl-3 pr-4 text-right text-slate-600">
                          {formatDeltaCents(
                            result.locationB.taxes.federalIncomeCents -
                              result.locationA.taxes.federalIncomeCents,
                            displayPeriod,
                          )}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 pl-4 pr-3 text-slate-700">FICA Payroll (SS + Medicare)</td>
                        <td className="py-2 px-3 text-right">
                          {formatCents(result.locationA.taxes.totalPayrollCents, displayPeriod)}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {formatCents(result.locationB.taxes.totalPayrollCents, displayPeriod)}
                        </td>
                        <td className="py-2 pl-3 pr-4 text-right text-slate-600">
                          {formatDeltaCents(
                            result.locationB.taxes.totalPayrollCents -
                              result.locationA.taxes.totalPayrollCents,
                            displayPeriod,
                          )}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 pl-4 pr-3 text-slate-700">State Income Tax</td>
                        <td className="py-2 px-3 text-right">
                          {formatCents(result.locationA.taxes.stateIncomeCents, displayPeriod)}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {formatCents(result.locationB.taxes.stateIncomeCents, displayPeriod)}
                        </td>
                        <td className="py-2 pl-3 pr-4 text-right text-slate-600">
                          {result.locationA.taxes.stateIncomeCents !== null &&
                          result.locationB.taxes.stateIncomeCents !== null
                            ? formatDeltaCents(
                                result.locationB.taxes.stateIncomeCents -
                                  result.locationA.taxes.stateIncomeCents,
                                displayPeriod,
                              )
                            : "Not comparable"}
                        </td>
                      </tr>
                      {isProOrPower ? (
                        <tr>
                          <td className="py-2 pl-4 pr-3 text-slate-700">Local Income Tax</td>
                          <td className="py-2 px-3 text-right">
                            {formatCents(result.locationA.taxes.localIncomeCents, displayPeriod)}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {formatCents(result.locationB.taxes.localIncomeCents, displayPeriod)}
                          </td>
                          <td className="py-2 pl-3 pr-4 text-right text-slate-600">
                            {result.locationA.taxes.localIncomeCents !== null &&
                            result.locationB.taxes.localIncomeCents !== null
                              ? formatDeltaCents(
                                  result.locationB.taxes.localIncomeCents -
                                    result.locationA.taxes.localIncomeCents,
                                  displayPeriod,
                                )
                              : "Not comparable"}
                          </td>
                        </tr>
                      ) : null}
                      <tr className="bg-slate-50/70 font-semibold text-slate-900">
                        <td className="py-2.5 pl-4 pr-3">Estimated Take-Home Pay</td>
                        <td className="py-2.5 px-3 text-right">
                          {formatCents(result.locationA.annualTakeHomeCents, displayPeriod)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatCents(result.locationB.annualTakeHomeCents, displayPeriod)}
                        </td>
                        <td
                          className={`py-2.5 pl-3 pr-4 text-right ${deltaColor(result.deltasBMinusA.annualTakeHomeCents, true)}`}
                        >
                          {formatDeltaCents(result.deltasBMinusA.annualTakeHomeCents, displayPeriod)}
                        </td>
                      </tr>
                    </>
                  ) : null}

                  {result.locationA.locationCost && result.locationB.locationCost ? (
                    <>
                      <tr className="bg-slate-50/50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <td colSpan={4} className="py-2 pl-4">
                          Housing &amp; Household Living Costs
                        </td>
                      </tr>
                      {(
                        [
                          ["shelter", "Rent / Shelter"],
                          ["mortgagePi", "Mortgage"],
                          ["propertyTax", "Property Tax"],
                          ["insurance", "Housing Insurance"],
                          ["hoa", "HOA Fees"],
                          ["maintenance", "Home Maintenance"],
                          ["utilities", "Utilities"],
                          ["food", "Food"],
                          ["transportation", "Transportation"],
                          ["childcare", "Paid Childcare"],
                          ["healthcare", "Healthcare"],
                          ["other", "Other Living Expenses"],
                        ] as const
                      ).map(([key, rowLabel]) => {
                        const a = result.locationA.locationCost?.items[key] ?? null;
                        const b = result.locationB.locationCost?.items[key] ?? null;
                        if (
                          (!a || a.availability === "NOT_APPLICABLE") &&
                          (!b || b.availability === "NOT_APPLICABLE")
                        ) {
                          return null;
                        }
                        const aVal = a?.annualCents ?? null;
                        const bVal = b?.annualCents ?? null;
                        return (
                          <tr key={key}>
                            <td className="py-2 pl-4 pr-3 text-slate-700">{rowLabel}</td>
                            <td className="py-2 px-3 text-right">
                              {formatCents(aVal, displayPeriod)}
                            </td>
                            <td className="py-2 px-3 text-right">
                              {formatCents(bVal, displayPeriod)}
                            </td>
                            <td
                              className={`py-2 pl-3 pr-4 text-right ${deltaColor(
                                aVal !== null && bVal !== null ? bVal - aVal : null,
                                false,
                              )}`}
                            >
                              {aVal !== null && bVal !== null
                                ? formatDeltaCents(bVal - aVal, displayPeriod)
                                : "Not comparable"}
                            </td>
                          </tr>
                        );
                      })}
                      <tr className="bg-slate-50/70 font-semibold text-slate-900">
                        <td className="py-2.5 pl-4 pr-3">Total Household Living Costs</td>
                        <td className="py-2.5 px-3 text-right">
                          {formatCents(
                            result.locationA.locationCost.totalAnnualExpensesCents,
                            displayPeriod,
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatCents(
                            result.locationB.locationCost.totalAnnualExpensesCents,
                            displayPeriod,
                          )}
                        </td>
                        <td
                          className={`py-2.5 pl-3 pr-4 text-right ${deltaColor(result.deltasBMinusA.annualExpensesCents, false)}`}
                        >
                          {formatDeltaCents(result.deltasBMinusA.annualExpensesCents, displayPeriod)}
                        </td>
                      </tr>
                      <tr className="bg-sky-50/60 font-bold text-slate-900">
                        <td className="py-3 pl-4 pr-3">
                          {isFree ? "Estimated Disposable Income" : "Estimated Net Savings"}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {formatCents(result.locationA.annualNetSavingsCents, displayPeriod)}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {formatCents(result.locationB.annualNetSavingsCents, displayPeriod)}
                        </td>
                        <td
                          className={`py-3 pl-3 pr-4 text-right ${deltaColor(result.deltasBMinusA.annualNetSavingsCents, true)}`}
                        >
                          {formatDeltaCents(
                            result.deltasBMinusA.annualNetSavingsCents,
                            displayPeriod,
                          )}
                        </td>
                      </tr>
                      <tr className="bg-white font-semibold text-slate-800">
                        <td className="py-2.5 pl-4 pr-3">Savings Rate (% of Take-Home)</td>
                        <td className="py-2.5 px-3 text-right">
                          {formatBpsPct(result.locationA.savingsRateOnTakeHomeBps)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatBpsPct(result.locationB.savingsRateOnTakeHomeBps)}
                        </td>
                        <td
                          className={`py-2.5 pl-3 pr-4 text-right ${deltaColor(result.deltasBMinusA.savingsRateOnTakeHomeBps, true)}`}
                        >
                          {result.deltasBMinusA.savingsRateOnTakeHomeBps !== null
                            ? `${result.deltasBMinusA.savingsRateOnTakeHomeBps > 0 ? "+" : ""}${(result.deltasBMinusA.savingsRateOnTakeHomeBps / 100).toFixed(1)} pp`
                            : "Not comparable"}
                        </td>
                      </tr>
                    </>
                  ) : null}
                </tbody>
              </table>
            </div>

            {/* Disclosures & Provenance */}
            {result.disclosures.length > 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600 space-y-1.5">
                <p className="font-semibold text-slate-800">Assumptions &amp; Disclosures</p>
                <ul className="list-disc space-y-1 pl-4">
                  {result.disclosures.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
                <p className="pt-1 text-[11px] text-slate-500">
                  Tax ruleset: {result.provenance.taxRulesetVersion ?? "Active 2026"} · Gross A:{" "}
                  {formatExactCents(result.locationA.grossAnnualCents)}/yr · Gross B:{" "}
                  {formatExactCents(result.locationB.grossAnnualCents)}/yr
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Grouped Tier Upgrade Preview */}
        {isPublic ? (
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 text-sm text-slate-700">
            <p className="font-semibold text-slate-900">
              Unlock Taxes, Household Living Costs &amp; Personalization
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Sign in for free to unlock filing status, federal &amp; state income taxes, FICA,
              take-home pay, and benchmark household living costs. Upgrade to Pro for spouse income,
              county/ZIP precision, 3 housing modes, custom expense overrides, and saved scenarios.
            </p>
          </div>
        ) : isFree ? (
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 text-sm text-slate-700">
            <p className="font-semibold text-slate-900">Unlock Pro Relocation &amp; Household Controls</p>
            <p className="mt-1 text-xs text-slate-600">
              Upgrade to Pro for optional spouse W-2 income (per-earner FICA), county/ZIP precision,
              local income tax, renting vs. mortgage vs. owned-outright housing modes, custom
              expense overrides, and up to 5 saved comparison scenarios.
            </p>
          </div>
        ) : null}
      </section>

      {/* Inline Saved Scenarios Table (Pro/Power) */}
      {isProOrPower ? (
        <SalaryLocationSavedScenarios
          items={savedItems}
          limit={savedLimit}
          totalRetainedCount={savedTotalRetained}
          hiddenRetainedCount={savedHiddenRetained}
          isLoading={savedLoading}
          onLoad={handleLoadSavedScenario}
          onRefresh={refreshSavedScenarios}
        />
      ) : null}

      {/* Power IMMIFIN Intelligence Card (placed below Saved Scenarios, matching Calc #2) */}
      {isPower ? (
        <section
          aria-label="IMMIFIN Intelligence"
          className="w-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-sky-700">
            Power · IMMIFIN Intelligence
          </p>
          <h2 className="mt-0.5 text-base font-semibold text-slate-900">
            Relocation &amp; Break-Even Analysis
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            {intelligenceEnabled
              ? "Deterministic savings-based break-even salary is active above. AI-assisted what-if relocation commentary will appear here when enabled."
              : "Coming soon — IMMIFIN Intelligence."}
          </p>
        </section>
      ) : null}

      {/* Viewport-Centered Save Scenario Modal */}
      {saveModalOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              className={deleteDialogStyles.backdrop}
              role="dialog"
              aria-modal="true"
              aria-labelledby="save-salary-location-scenario-title"
            >
              <div className={deleteDialogStyles.dialog}>
                <h3
                  id="save-salary-location-scenario-title"
                  className={deleteDialogStyles.title}
                >
                  Save comparison scenario
                </h3>
                <p className={deleteDialogStyles.body}>
                  Name this Salary &amp; Location comparison (up to {SAVED_SCENARIO_NAME_MAX_LENGTH}{" "}
                  characters).
                </p>
                <input
                  type="text"
                  maxLength={SAVED_SCENARIO_NAME_MAX_LENGTH}
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="e.g. Austin vs San Jose Offer"
                  className="mt-3 h-10 w-full rounded-md border border-slate-300 px-3 text-sm text-slate-900"
                  aria-label="Scenario name"
                />
                {saveError ? (
                  <p className="mt-2 text-xs text-rose-600" role="alert">
                    {saveError}
                  </p>
                ) : null}
                <div className={deleteDialogStyles.actions}>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setSaveModalOpen(false)}
                    className="btn-secondary"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveScenario()}
                    className="btn-primary"
                  >
                    {saving ? "Saving…" : "Save Scenario"}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
