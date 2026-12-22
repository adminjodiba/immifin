"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import deleteDialogStyles from "./TakeHomePaySavedScenarioDeleteDialog.module.css";
import { SalaryLocationCoveragePopover } from "@/components/finance/SalaryLocationCoveragePopover";
import { SalaryLocationComparisonCharts } from "@/components/finance/SalaryLocationComparisonCharts";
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

function formatEditableAmount(raw: string): string {
  const cents = parseDollarsToCents(raw);
  return cents === null ? raw : (cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function formatCents(cents: number | null | undefined, period: "annual" | "monthly"): string {
  if (cents === null || cents === undefined) return "Not available";
  const value = period === "monthly" ? cents / 12 : cents;
  const sign = value < 0 ? "-" : "";
  return `${sign}$${(Math.abs(value) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatExactCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "Not available";
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${Math.round(Math.abs(cents) / 100).toLocaleString("en-US")}`;
}

function formatDeltaCents(cents: number | null | undefined, period: "annual" | "monthly"): string {
  if (cents === null || cents === undefined) return "Not comparable";
  const value = period === "monthly" ? cents / 12 : cents;
  const roundedDollars = Math.round(value) / 100;
  if (roundedDollars === 0) return "$0";
  const sign = roundedDollars > 0 ? "+" : "-";
  return `${sign}$${Math.abs(roundedDollars).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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
    (side.stateCode as StateOrDistrictCode) || "",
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
  initialStateA = "",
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
    createInitialLocationState(initialStateA, ""),
  );
  const [locB, setLocB] = useState<LocationFormState>(() =>
    createInitialLocationState("", ""),
  );

  const [result, setResult] = useState<SalaryLocationComparisonResult | null>(null);
  const [lastSubmittedInput, setLastSubmittedInput] =
    useState<SalaryLocationComparisonInput | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedScenarioName, setLoadedScenarioName] = useState<string | null>(null);
  const [resetNonce, setResetNonce] = useState(0);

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

    const spouseCents = filingStatus === "marriedFilingJointly" && state.spouseAnnualDollars.trim()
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

  function handleResetAll() {
    setDisplayPeriod("annual");
    setFilingStatus("single");
    setAdults(1);
    setChildren(0);
    setPaidChildcareApplicable(false);
    setLocA(createInitialLocationState(initialStateA, ""));
    setLocB(createInitialLocationState("", ""));
    setResult(null);
    setLastSubmittedInput(null);
    setLoadedScenarioName(null);
    setError(null);
    setSaveModalOpen(false);
    setSaveName("");
    setSaveError(null);
    setResetNonce((n) => n + 1);
    if (initialStateA) {
      void loadCountiesForSide(initialStateA, setLocA);
    }
  }

  function handleLoadSavedScenario(scenario: SalaryLocationSavedScenario) {
    setError(null);
    setFilingStatus(scenario.input.filingStatus);
    const mfj = scenario.input.filingStatus === "marriedFilingJointly";
    const minimumAdults = mfj ? 2 : 1;
    const restoredAdults = Math.max(minimumAdults, scenario.input.adults ?? minimumAdults);
    const restoredChildren = scenario.input.children ?? 0;
    const restoredChildcare = restoredChildren > 0 && Boolean(scenario.input.paidChildcareApplicable);
    const incompatible = (!mfj && Boolean(scenario.input.locationA.spouseAnnualW2Cents || scenario.input.locationB.spouseAnnualW2Cents)) || restoredAdults !== (scenario.input.adults ?? minimumAdults) || restoredChildcare !== Boolean(scenario.input.paidChildcareApplicable);
    setAdults(restoredAdults);
    setChildren(restoredChildren);
    setPaidChildcareApplicable(restoredChildcare);
    setLocA(restoreLocationFromInput({ ...scenario.input.locationA, spouseAnnualW2Cents: mfj ? scenario.input.locationA.spouseAnnualW2Cents : undefined }));
    setLocB(restoreLocationFromInput({ ...scenario.input.locationB, spouseAnnualW2Cents: mfj ? scenario.input.locationB.spouseAnnualW2Cents : undefined }));
    setLastSubmittedInput(incompatible ? null : scenario.input);
    setResult(incompatible ? null : scenario.result);
    if (incompatible) setError("Saved household inputs have been adjusted. Compare again to refresh results.");
    setLoadedScenarioName(scenario.name);
  }

  function renderLocationCard(
    side: "A" | "B",
    state: LocationFormState,
    setter: React.Dispatch<React.SetStateAction<LocationFormState>>,
  ) {
    const label = side === "A" ? "Location A (Current / Baseline)" : "Location B (Offer / Target)";
    const accent = side === "A" ? "border-[#0e58b5] bg-[#0e58b5]" : "border-[#0d9488] bg-[#08756c]";
    return (
      <div className="min-w-0 space-y-3 rounded-xl border border-[#b9cce3] bg-white p-3 shadow-sm">
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-white ${accent}`}>
          <h2 className="text-sm font-extrabold">{label}</h2>
          {state.stateCode ? (
            <span className="rounded bg-white/95 px-2 py-0.5 text-xs font-bold text-[#08183d]">
              {US_STATE_NAMES[state.stateCode]} ({state.stateCode})
            </span>
          ) : null}
        </div>

        {/* Salaries */}
        <div className={`grid gap-3 ${isProOrPower ? "sm:grid-cols-2" : "grid-cols-1"}`}>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            <span>Primary Annual W-2 Salary ($)</span>
            <input
              type="text"
              inputMode="decimal"
              value={state.primaryAnnualDollars}
              onFocus={() => setter((p) => ({ ...p, primaryAnnualDollars: p.primaryAnnualDollars.replace(/,/g, "") }))}
              onBlur={() => setter((p) => ({ ...p, primaryAnnualDollars: formatEditableAmount(p.primaryAnnualDollars) }))}
              onChange={(e) => setter((p) => ({ ...p, primaryAnnualDollars: e.target.value }))}
              className="h-9 min-w-0 w-full rounded-md border border-[#a9bfd9] bg-white px-3 text-sm font-medium text-[#08183d] focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              placeholder="Enter salary"
            />
          </label>
          {isProOrPower ? (
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Spouse Annual W-2 Salary ($, optional)</span>
              <input
                type="text"
              inputMode="decimal"
              value={state.spouseAnnualDollars}
                disabled={filingStatus !== "marriedFilingJointly"}
              onFocus={() => setter((p) => ({ ...p, spouseAnnualDollars: p.spouseAnnualDollars.replace(/,/g, "") }))}
              onBlur={() => setter((p) => ({ ...p, spouseAnnualDollars: formatEditableAmount(p.spouseAnnualDollars) }))}
                onChange={(e) => setter((p) => ({ ...p, spouseAnnualDollars: e.target.value }))}
                className="h-9 min-w-0 w-full rounded-md border border-[#a9bfd9] bg-white px-3 text-sm font-medium text-[#08183d] focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-teal-600/30 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                placeholder={filingStatus === "marriedFilingJointly" ? "Optional" : "MFJ only"}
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
              className="h-9 min-w-0 w-full rounded-md border border-[#a9bfd9] bg-white px-3 text-sm font-medium text-[#08183d] focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-teal-600/30"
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
                  className="h-9 min-w-0 w-full rounded-md border border-[#a9bfd9] bg-white px-3 text-sm font-medium text-[#08183d] focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-teal-600/30 disabled:bg-slate-100"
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
                  className="h-9 min-w-0 w-full rounded-md border border-[#a9bfd9] bg-white px-3 text-sm font-medium text-[#08183d] focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-teal-600/30"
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
                        type="text"
                        inputMode="decimal"
                        value={state.actualMonthlyRentDollars}
                        onFocus={() => setter((p) => ({ ...p, actualMonthlyRentDollars: p.actualMonthlyRentDollars.replace(/,/g, "") }))}
                        onBlur={() => setter((p) => ({ ...p, actualMonthlyRentDollars: formatEditableAmount(p.actualMonthlyRentDollars) }))}
                        onChange={(e) =>
                          setter((p) => ({ ...p, actualMonthlyRentDollars: e.target.value }))
                        }
                        className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                        placeholder="Enter amount"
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
                      type="text"
              inputMode="decimal"
              value={state.homeValueDollars}
              onFocus={() => setter((p) => ({ ...p, homeValueDollars: p.homeValueDollars.replace(/,/g, "") }))}
              onBlur={() => setter((p) => ({ ...p, homeValueDollars: formatEditableAmount(p.homeValueDollars) }))}
                      onChange={(e) => setter((p) => ({ ...p, homeValueDollars: e.target.value }))}
                      className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                      placeholder="500000"
                    />
                  </label>
                  {state.housingMode === "owning_with_mortgage" ? (
                    <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                      <span>Monthly Mortgage Payment ($)</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={state.monthlyMortgageDollars}
                        onFocus={() => setter((p) => ({ ...p, monthlyMortgageDollars: p.monthlyMortgageDollars.replace(/,/g, "") }))}
                        onBlur={() => setter((p) => ({ ...p, monthlyMortgageDollars: formatEditableAmount(p.monthlyMortgageDollars) }))}
                        onChange={(e) =>
                          setter((p) => ({ ...p, monthlyMortgageDollars: e.target.value }))
                        }
                        className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                        placeholder="Enter amount"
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

  const advantageCents = result && isPublic
    ? result.deltasBMinusA.grossAnnualCents
    : result?.deltasBMinusA.annualNetSavingsCents ?? null;
  const advantageColor = advantageCents === null || advantageCents === 0
    ? "text-white"
    : advantageCents > 0 ? "text-emerald-300" : "text-rose-300";

  return (
    <div className="finance-fidelity w-full min-w-0 space-y-4">
      <section className="finance-fidelity-inputs w-full min-w-0 space-y-4">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-sky-700">
              IMMIFIN Finance
            </p>
            <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-[#08183d]">
              Salary &amp; Location Comparison
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Compare two W-2 salaries and U.S. locations side by side to see how taxes, housing,
              and household living costs change what you keep.
            </p>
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
          <div className="space-y-2 rounded-lg border border-[#b9cce3] bg-[#f0f6fc] p-3">
            <div className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0e58b5] text-xs font-bold text-white">1</span><h2 className="text-sm font-extrabold text-[#08183d]">Household and tax details</h2></div>
            <div className={`grid items-end gap-3 ${isProOrPower ? "md:grid-cols-4" : "md:grid-cols-2"}`}>
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                <span>Filing Status</span>
                <select
                  value={filingStatus}
                  onChange={(e) => {
                    const next = e.target.value as FilingStatus;
                    setFilingStatus(next);
                    setResult(null);
                    setLastSubmittedInput(null);
                    setLoadedScenarioName(null);
                    if (next === "marriedFilingJointly") setAdults((count) => Math.max(2, count));
                    else {
                      setLocA((old) => ({ ...old, spouseAnnualDollars: "" }));
                      setLocB((old) => ({ ...old, spouseAnnualDollars: "" }));
                    }
                  }}
                  className="h-9 min-w-0 w-full rounded-md border border-[#a9bfd9] bg-white px-3 text-sm font-medium text-[#08183d] focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-teal-600/30"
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
                      min={filingStatus === "marriedFilingJointly" ? 2 : 1}
                      max={10}
                      value={adults}
                      onChange={(e) => setAdults(Math.max(filingStatus === "marriedFilingJointly" ? 2 : 1, Math.min(10, Math.floor(Number(e.target.value) || 1))))}
                      className="h-9 min-w-0 w-full rounded-md border border-[#a9bfd9] bg-white px-3 text-sm font-medium text-[#08183d] focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-teal-600/30"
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
                        const next = Math.max(0, Math.min(12, Math.floor(Number(e.target.value) || 0)));
                        setChildren(next);
                        if (next === 0) setPaidChildcareApplicable(false);
                      }}
                      className="h-9 min-w-0 w-full rounded-md border border-[#a9bfd9] bg-white px-3 text-sm font-medium text-[#08183d] focus:border-[#0d9488] focus:outline-none focus:ring-2 focus:ring-teal-600/30"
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
        <div className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0e58b5] text-xs font-bold text-white">{isPublic ? 1 : 2}</span><h2 className="text-sm font-extrabold text-[#08183d]">Salary and location details</h2></div>
        <div className="grid gap-3 lg:grid-cols-2">
          {renderLocationCard("A", locA, setLocA)}
          {renderLocationCard("B", locB, setLocB)}
        </div>

        {/* Action Bar: Compare + Reset All + Save Scenario */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#b9cce3] bg-[#f0f6fc] p-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleCompare()}
              className="btn-primary !m-0 !h-10 !min-h-10 !px-4 !py-2 whitespace-nowrap"
            >
              {loading ? "Comparing…" : "Compare"}
            </button>
            <button
              type="button"
              className="finance-calc-reset btn-secondary !m-0 !h-10 !min-h-10 !px-4 !py-2 whitespace-nowrap"
              disabled={loading}
              onClick={handleResetAll}
            >
              Reset All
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
                  className="btn-secondary !m-0 !h-10 !min-h-10 !px-4 !py-2 whitespace-nowrap disabled:opacity-50"
                >
                  Save Scenario
                </button>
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0e58b5] text-xs font-bold text-white">{isPublic ? 2 : 3}</span><h2 className="text-lg font-extrabold text-[#08183d]">Comparison results</h2></div>
              <div className="finance-fidelity-period-tabs" role="group" aria-label="Display period">
                <span className={displayPeriod === "monthly" ? "is-monthly" : undefined} aria-hidden="true" />
                {(["annual", "monthly"] as const).map((period) => (
                  <button
                    key={period}
                    type="button"
                    aria-pressed={displayPeriod === period}
                    className={displayPeriod === period ? "is-active" : undefined}
                    onClick={() => setDisplayPeriod(period)}
                  >
                    {period === "annual" ? "Annual" : "Monthly"}
                  </button>
                ))}
              </div>
            </div>
            {isFree ? <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-slate-700">State-level estimates. Local income and employee payroll taxes are excluded; actual take-home pay and disposable income may differ.</p> : null}
            {/* Executive Summary Cards */}
            <div className="grid gap-4 md:grid-cols-3">
              {/* Winner / Net Position Card */}
              <div className={`rounded-xl border p-4 shadow-sm ${result.winnerStatus === "INCONCLUSIVE_PARTIAL_DATA" ? "border-amber-500 bg-amber-50 text-amber-950" : "border-[#0b315e] bg-[#08183d] text-white"}`}>
                <p className="text-xs font-bold uppercase tracking-wide">
                  {result.winnerStatus === "INCONCLUSIVE_PARTIAL_DATA"
                    ? isPublic ? "Gross salary difference (B - A)" : "Partial financial advantage (B - A)"
                    : result.winnerStatus === "PUBLIC_COL_ONLY"
                      ? "Gross salary difference (B - A)"
                      : isFree ? "State-level financial advantage (B - A)" : "Net financial advantage (B - A)"}
                </p>
                <p className={`mt-2 break-words text-3xl font-extrabold tracking-tight tabular-nums ${result.winnerStatus === "INCONCLUSIVE_PARTIAL_DATA" ? "text-amber-950" : advantageColor}`}>
                  {formatDeltaCents(advantageCents, displayPeriod)}
                  <SalaryLocationCoveragePopover locations={[result.locationA, result.locationB]} scope="advantage" show={!isPublic && result.isPartialComparison} />
                </p>
                <p className="mt-1 text-sm font-bold">
                  {result.winnerStatus === "INCONCLUSIVE_PARTIAL_DATA" ? "No definitive winner" : result.winnerStatus === "LOCATION_B" ? `Location B (${result.locationB.stateCode}) ahead` : result.winnerStatus === "LOCATION_A" ? `Location A (${result.locationA.stateCode}) ahead` : result.winnerStatus === "TIE" ? "Roughly equivalent" : ""}
                </p>
                <p className="mt-2 text-xs leading-relaxed">{result.winnerSummary}</p>
              </div>

              {/* COL-Based Equivalent Salary Card (Gross) */}
              <div className="rounded-xl border border-[#a9bfd9] bg-white p-4 shadow-sm">
                <p className="text-xs font-bold uppercase tracking-wide text-[#0e58b5]">
                  COL-Adjusted Equivalent Salary (Gross)
                </p>
                <p className="mt-1.5 text-2xl font-extrabold tracking-tight text-[#08183d] tabular-nums">
                  {formatCents(result.colEquivalentSalaryB.annualCents, displayPeriod)}
                  <SalaryLocationCoveragePopover locations={[result.locationA, result.locationB]} scope="col" show={result.colEquivalentSalaryB.annualCents === null} />
                  <span className="ml-1 text-xs font-normal text-slate-500">
                    /{displayPeriod === "annual" ? "yr" : "mo"}
                  </span>
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Required gross household salary in Location B = Location A gross household salary multiplied by the BEA all-items price index ratio (B / A). B is {formatBpsPct(result.colEquivalentSalaryB.colIndexDeltaPctBps, true)} vs A. Excludes taxes and personalized expenses.
                </p>
              </div>

              {/* Power-Only Household Savings-Based Break-Even Salary Card */}
              <div className="rounded-xl border border-violet-300 bg-violet-50 p-4 shadow-sm">
                <p className="mb-2 inline-flex rounded-full bg-[#4c2588] px-2.5 py-1 text-xs font-bold text-white">{result.savingsBreakEvenSalaryB.status === "LOCKED_POWER_ONLY" ? "Power - Locked" : "Power"}</p>
                <p className="text-xs font-bold uppercase tracking-wide text-violet-900">
                  Savings Break-Even Salary (Power)
                </p>
                {result.savingsBreakEvenSalaryB.status === "CALCULATED" ? (
                  <>
                    <p className="mt-1.5 text-2xl font-extrabold tracking-tight text-[#08183d] tabular-nums">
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
                    and your Location B household expenses to estimate a primary salary that yields equivalent net savings. <Link href="/pricing" className="mt-2 block font-bold text-violet-800 underline">Explore Power</Link>
                  </p>
                ) : (
                  <p className="mt-2 text-xs text-amber-800">
                    {result.savingsBreakEvenSalaryB.disclosure}
                  </p>
                )}
              </div>
            </div>

            {/* Side-by-Side Comparison Table */}
            {!isPublic ? <div className="grid gap-3 sm:grid-cols-2">
              {[result.locationA, result.locationB].map((location) => (
                <section key={location.side} className={`overflow-hidden rounded-xl border bg-white shadow-sm ${location.side === "A" ? "border-[#0e58b5]" : "border-[#0d9488]"}`}>
                  <p className={`px-4 py-2 text-sm font-bold text-white ${location.side === "A" ? "bg-[#0e58b5]" : "bg-[#08756c]"}`}>Location {location.side} ({location.stateCode})</p>
                  <div className="p-4">
                  <p className="mt-1 text-xs font-semibold text-slate-700">{location.taxes?.isPartialTaxEstimate ? "Known-tax take-home estimate" : isFree ? "State-level take-home estimate" : "Estimated take-home"}</p>
                  <p className="text-3xl font-extrabold text-[#08183d] tabular-nums">{formatCents(location.annualTakeHomeCents ?? location.annualKnownTaxTakeHomeCents, displayPeriod)}<SalaryLocationCoveragePopover locations={[location]} scope="take-home" show={Boolean(location.taxes?.isPartialTaxEstimate)} /></p>
                  <p className="mt-2 text-xs text-slate-600">{location.isPartialEstimate ? (isFree ? "Partial disposable income estimate" : "Partial net savings estimate") : isFree ? "State-level disposable income estimate" : "Estimated net savings"} <strong className={`block text-xl tabular-nums ${deltaColor(location.annualNetSavingsCents, true)}`}>{formatCents(location.annualNetSavingsCents, displayPeriod)}<SalaryLocationCoveragePopover locations={[location]} scope="savings" show={location.isPartialEstimate} /></strong></p>
                  {isProOrPower ? <p className="mt-2 text-xs text-slate-700">{location.isPartialEstimate ? "Partial savings rate" : "Savings rate"} <strong>{formatBpsPct(location.savingsRateOnTakeHomeBps)}<SalaryLocationCoveragePopover locations={[location]} scope="savings-rate" show={location.isPartialEstimate} /></strong></p> : null}
                  </div>
                </section>
              ))}
            </div> : null}
            <SalaryLocationComparisonCharts
              result={result}
              displayPeriod={displayPeriod}
              locationALabel={`A - ${result.locationA.stateCode}`}
              locationBLabel={`B - ${result.locationB.stateCode}`}
            />
            <div className="w-full overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[540px] border-collapse text-left text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-[#a9bfd9] bg-[#eef4fb] text-xs font-bold uppercase tracking-wide text-[#08183d]">
                    <th className="py-3 pl-4 pr-3">Category ({displayPeriod === "annual" ? "Annual" : "Monthly"})</th>
                    <th className="bg-[#0e58b5] py-3 px-3 text-right text-white">
                      Location A ({result.locationA.stateCode})
                    </th>
                    <th className="bg-[#08756c] py-3 px-3 text-right text-white">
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
                      {([
                        ["stateEmployeePayrollCents", "stateEmployeePayrollAvailability", "State Employee Payroll Tax"],
                        ["localEmployeePayrollCents", "localEmployeePayrollAvailability", "Local Employee Payroll Tax"],
                      ] as const).map(([key, availabilityKey, label]) => {
                        const a = result.locationA.taxes?.[key] ?? null;
                        const b = result.locationB.taxes?.[key] ?? null;
                        return (
                          <tr key={key}>
                            <td className="py-2 pl-4 pr-3 text-slate-700">{label}</td>
                            <td className="py-2 px-3 text-right">{result.locationA.taxes?.[availabilityKey] === "NOT_APPLICABLE" ? "Not applicable" : isFree && key === "localEmployeePayrollCents" ? "Excluded - local tax not assessed" : formatCents(a, displayPeriod)}</td>
                            <td className="py-2 px-3 text-right">{result.locationB.taxes?.[availabilityKey] === "NOT_APPLICABLE" ? "Not applicable" : isFree && key === "localEmployeePayrollCents" ? "Excluded - local tax not assessed" : formatCents(b, displayPeriod)}</td>
                            <td className="py-2 pl-3 pr-4 text-right">{formatDeltaCents(a !== null && b !== null ? b - a : null, displayPeriod)}</td>
                          </tr>
                        );
                      })}
                      <tr>
                          <td className="py-2 pl-4 pr-3 text-slate-700">Local Income Tax</td>
                          <td className="py-2 px-3 text-right">
                            {result.locationA.taxes.localIncomeAvailability === "NOT_APPLICABLE" ? "Not applicable" : isFree ? "Excluded - local tax not assessed" : formatCents(result.locationA.taxes.localIncomeCents, displayPeriod)}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {result.locationB.taxes.localIncomeAvailability === "NOT_APPLICABLE" ? "Not applicable" : isFree ? "Excluded - local tax not assessed" : formatCents(result.locationB.taxes.localIncomeCents, displayPeriod)}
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
                      <tr className="bg-slate-50/70 font-semibold text-slate-900">
                        <td className="py-2.5 pl-4 pr-3">{isFree ? "State-level take-home estimate" : "Estimated Take-Home Pay"}</td>
                        <td className="py-2.5 px-3 text-right">
                          {formatCents(result.locationA.annualTakeHomeCents, displayPeriod)}<SalaryLocationCoveragePopover locations={[result.locationA]} scope="take-home" show={Boolean(result.locationA.taxes?.isPartialTaxEstimate)} />
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatCents(result.locationB.annualTakeHomeCents, displayPeriod)}<SalaryLocationCoveragePopover locations={[result.locationB]} scope="take-home" show={Boolean(result.locationB.taxes?.isPartialTaxEstimate)} />
                        </td>
                        <td
                          className={`py-2.5 pl-3 pr-4 text-right ${deltaColor(result.deltasBMinusA.annualTakeHomeCents, true)}`}
                        >
                          {formatDeltaCents(result.deltasBMinusA.annualTakeHomeCents, displayPeriod)}<SalaryLocationCoveragePopover locations={[result.locationA, result.locationB]} scope="take-home" show={Boolean(result.locationA.taxes?.isPartialTaxEstimate || result.locationB.taxes?.isPartialTaxEstimate)} />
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
                            result.locationA.locationCost.knownAnnualExpensesCents,
                            displayPeriod,
                          )}<SalaryLocationCoveragePopover locations={[result.locationA]} scope="expenses" show={result.locationA.locationCost.isPartialEstimate} />
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatCents(
                            result.locationB.locationCost.knownAnnualExpensesCents,
                            displayPeriod,
                          )}<SalaryLocationCoveragePopover locations={[result.locationB]} scope="expenses" show={result.locationB.locationCost.isPartialEstimate} />
                        </td>
                        <td
                          className={`py-2.5 pl-3 pr-4 text-right ${deltaColor(result.deltasBMinusA.annualExpensesCents, false)}`}
                        >
                          {formatDeltaCents(result.deltasBMinusA.annualExpensesCents, displayPeriod)}<SalaryLocationCoveragePopover locations={[result.locationA, result.locationB]} scope="expenses" show={Boolean(result.locationA.locationCost?.isPartialEstimate || result.locationB.locationCost?.isPartialEstimate)} />
                        </td>
                      </tr>
                      <tr className="bg-sky-50/60 font-bold text-slate-900">
                        <td className="py-3 pl-4 pr-3">
                          {isFree ? "State-level disposable income estimate" : "Estimated Net Savings"}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {formatCents(result.locationA.annualNetSavingsCents, displayPeriod)}<SalaryLocationCoveragePopover locations={[result.locationA]} scope="savings" show={result.locationA.isPartialEstimate} />
                        </td>
                        <td className="py-3 px-3 text-right">
                          {formatCents(result.locationB.annualNetSavingsCents, displayPeriod)}<SalaryLocationCoveragePopover locations={[result.locationB]} scope="savings" show={result.locationB.isPartialEstimate} />
                        </td>
                        <td
                          className={`py-3 pl-3 pr-4 text-right ${deltaColor(result.deltasBMinusA.annualNetSavingsCents, true)}`}
                        >
                          {formatDeltaCents(
                            result.deltasBMinusA.annualNetSavingsCents,
                            displayPeriod,
                          )}<SalaryLocationCoveragePopover locations={[result.locationA, result.locationB]} scope="advantage" show={result.isPartialComparison} />
                        </td>
                      </tr>
                      {isProOrPower ? <tr className="bg-white font-semibold text-slate-800">
                        <td className="py-2.5 pl-4 pr-3">Savings Rate (% of Take-Home)</td>
                        <td className="py-2.5 px-3 text-right">
                          {formatBpsPct(result.locationA.savingsRateOnTakeHomeBps)}<SalaryLocationCoveragePopover locations={[result.locationA]} scope="savings-rate" show={result.locationA.isPartialEstimate} />
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {formatBpsPct(result.locationB.savingsRateOnTakeHomeBps)}<SalaryLocationCoveragePopover locations={[result.locationB]} scope="savings-rate" show={result.locationB.isPartialEstimate} />
                        </td>
                        <td
                          className={`py-2.5 pl-3 pr-4 text-right ${deltaColor(result.deltasBMinusA.savingsRateOnTakeHomeBps, true)}`}
                        >
                          {result.deltasBMinusA.savingsRateOnTakeHomeBps !== null
                            ? `${result.deltasBMinusA.savingsRateOnTakeHomeBps > 0 ? "+" : ""}${(result.deltasBMinusA.savingsRateOnTakeHomeBps / 100).toFixed(1)} pp`
                            : "Not comparable"}<SalaryLocationCoveragePopover locations={[result.locationA, result.locationB]} scope="savings-rate" show={result.isPartialComparison} />
                        </td>
                      </tr> : null}
                    </>
                  ) : null}
                </tbody>
              </table>
            </div>

            {/* Disclosures & Provenance */}
            {result.disclosures.length > 0 ? (
              <details className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-600 space-y-1.5">
                <summary className="cursor-pointer font-semibold text-slate-800">Assumptions, dataset sources &amp; disclosures</summary>
                {result.provenance.colDatasetVintages ? <dl className="grid gap-1 sm:grid-cols-2">{Object.entries(result.provenance.colDatasetVintages).map(([key, vintage]) => <div key={key}><dt className="font-semibold">{({ beaRpp: "BEA regional price parities", hudFmr: "HUD fair market rents", blsCe: "BLS consumer expenditures", dolNdcp: "DOL childcare prices", propertyTax: "Property tax" } as Record<string, string>)[key]}</dt><dd>{vintage ?? "Not used or unavailable"}</dd></div>)}</dl> : null}
                <ul className="list-disc space-y-1 pl-4">
                  {result.disclosures.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
                <p className="pt-1 text-[11px] text-slate-500">
                  Tax ruleset: {result.provenance.taxRulesetVersion ?? "Not available"} · Gross A:{" "}
                  {formatExactCents(result.locationA.grossAnnualCents)}/yr · Gross B:{" "}
                  {formatExactCents(result.locationB.grossAnnualCents)}/yr
                </p>
              </details>
            ) : null}
          </div>
        ) : null}

        {/* Grouped Tier Upgrade Preview */}
        {isPublic ? (
          <div className="rounded-xl border border-[#0e58b5] bg-[#eef5ff] p-4 text-sm text-[#08183d] shadow-sm">
            <p className="font-semibold text-slate-900">
              Unlock Taxes, Household Living Costs &amp; Personalization
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Sign in for free to unlock filing status, federal &amp; state income taxes, FICA,
              take-home pay, and benchmark household living costs. Upgrade to Pro for spouse income,
              county/ZIP precision, 3 housing modes, custom expense overrides, and saved scenarios.
            </p>
            <Link href="/signup" className="mt-3 inline-flex btn-primary">Create free account</Link>
          </div>
        ) : isFree ? (
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 text-sm text-slate-700">
            <p className="font-semibold text-slate-900">Unlock Pro Relocation &amp; Household Controls</p>
            <p className="mt-1 text-xs text-slate-600">
              Upgrade to Pro for optional spouse W-2 income (per-earner FICA), county/ZIP precision,
              local income tax, renting vs. mortgage vs. owned-outright housing modes, custom
              expense overrides, and up to 5 saved comparison scenarios.
            </p>
            <Link href="/pricing" className="mt-3 inline-flex btn-primary">Explore Pro</Link>
          </div>
        ) : null}
      </section>

      {isProOrPower ? (
        <SalaryLocationSavedScenarios
          items={savedItems}
          limit={savedLimit}
          totalRetainedCount={savedTotalRetained}
          hiddenRetainedCount={savedHiddenRetained}
          isLoading={savedLoading}
          resetSignal={resetNonce}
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
              className={deleteDialogStyles.overlay}
              role="dialog"
              aria-modal="true"
              aria-labelledby="save-salary-location-scenario-title"
            >
              <div className={deleteDialogStyles.dialog}>
                <div className="flex items-center justify-between gap-2">
                  <h3 id="save-salary-location-scenario-title" className={deleteDialogStyles.title}>Save Scenario</h3>
                  <button type="button" aria-label="Close save modal" disabled={saving} onClick={() => setSaveModalOpen(false)} className="btn-secondary">Close</button>
                </div>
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
                <p className="mt-1 text-xs text-slate-600">{SAVED_SCENARIO_NAME_MAX_LENGTH - saveName.length} characters remaining</p>
                <dl className="mt-3 space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"><div className="flex justify-between"><dt>Locations</dt><dd>{result?.locationA.stateCode} vs {result?.locationB.stateCode}</dd></div><div className="flex justify-between"><dt>Saved scenarios quota</dt><dd>{savedItems.length} / {savedLimit}</dd></div></dl>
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
                    disabled={saving || !saveName.trim()}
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
