"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  StateLocalTaxSavedLocations,
  type LoadedLocationPayload,
  type SavedLocationItem,
} from "@/components/finance/StateLocalTaxSavedLocations";
import { SAVED_SCENARIO_NAME_MAX_LENGTH } from "@/lib/finance/savedScenarios";
import { US_STATE_AND_DC_CODES, type StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";
import type {
  StateLocalTaxAudienceTier,
  StateLocalTaxComparisonResult,
  StateLocalTaxFilingStatus,
  StateLocalTaxResult,
} from "@/lib/finance/stateLocalTax/types";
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

function formatStateLabel(code: StateOrDistrictCode): string {
  return `${US_STATE_NAMES[code]} (${code})`;
}

function formatLocationHeader(loc: {
  stateCode: StateOrDistrictCode;
  countyName?: string | null;
  zipCode?: string | null;
}): string {
  const stateLabel = formatStateLabel(loc.stateCode);
  const base = loc.countyName ? `${loc.countyName}, ${stateLabel}` : stateLabel;
  return loc.zipCode ? `${base} · ZIP ${loc.zipCode}` : base;
}

function formatDollars(cents: number | null): string {
  if (cents === null) return "Not available";
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents) / 100;
  return `${sign}$${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDollarDelta(cents: number | null): string {
  if (cents === null) return "Not comparable";
  if (cents === 0) return "$0.00";
  const sign = cents > 0 ? "+" : "-";
  const abs = Math.abs(cents) / 100;
  return `${sign}$${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatRatePpm(ppm: number | null): string {
  if (ppm === null) return "Not available";
  return `${(ppm / 10_000).toFixed(2)}%`;
}

function formatRateDeltaPp(ppm: number | null): string {
  if (ppm === null) return "Not comparable";
  if (ppm === 0) return "0.00 pp";
  const sign = ppm > 0 ? "+" : "-";
  return `${sign}${(Math.abs(ppm) / 10_000).toFixed(2)} pp`;
}

function formatCombinedSalesCell(sales: StateLocalTaxResult["salesTax"]): string {
  if (sales.combinedRateMinPpm === null) return "Not available";
  const core = sales.isRange
    ? `${formatRatePpm(sales.combinedRateMinPpm)} – ${formatRatePpm(sales.combinedRateMaxPpm)}`
    : formatRatePpm(sales.combinedRateMinPpm);
  return sales.scopeType === "county" ? `${core} (Countywide)` : core;
}

function taxDeltaColorClass(delta: number | null, invertPolarity = false): string {
  if (delta === null || delta === 0) return "text-slate-600";
  const isFavorable = invertPolarity ? delta > 0 : delta < 0;
  return isFavorable ? "text-emerald-700 font-semibold" : "text-rose-700 font-semibold";
}

function extractFiveDigitZip(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^[0-9]{5}$/.test(trimmed)) return trimmed;
  if (/^[0-9]{5}-[0-9]{4}$/.test(trimmed) || /^[0-9]{9}$/.test(trimmed)) {
    return trimmed.slice(0, 5);
  }
  return null;
}

type LoadedScenarioBanner = {
  name: string;
  mode: "active" | "historical";
  versionLabel?: string;
};

type Props = {
  surface: "visitor" | "workspace";
  initialTier?: StateLocalTaxAudienceTier;
  initialStateCode?: StateOrDistrictCode | "";
  intelligenceEnabled?: boolean;
};

export function StateLocalTaxCalculator({
  surface,
  initialTier = surface === "visitor" ? "public" : "free",
  initialStateCode = "",
  intelligenceEnabled = false,
}: Props) {
  const [tier] = useState<StateLocalTaxAudienceTier>(initialTier);
  const isPublic = tier === "public";
  const isProOrPower = tier === "pro" || tier === "power";
  const isPower = tier === "power";

  // Location 1 state (defaults to profile state when available, otherwise "" -> Select State)
  const [filingStatus, setFilingStatus] = useState<StateLocalTaxFilingStatus>("single");
  const [stateCode, setStateCode] = useState<StateOrDistrictCode | "">(initialStateCode);
  const [counties, setCounties] = useState<FinanceCountyRecord[]>([]);
  const [countyFips, setCountyFips] = useState<string>("");
  const [zipInput, setZipInput] = useState<string>("");
  const [zipResolution, setZipResolution] = useState<FinanceZipResolution | null>(null);
  const [zipResolving, setZipResolving] = useState<boolean>(false);
  const pendingCountyFipsRef = useRef<string | null>(null);
  const lastAutoResolvedZipRef = useRef<string>("");

  const [result, setResult] = useState<StateLocalTaxResult | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Modals (closing preserves main calculation `result`)
  const [compareModalOpen, setCompareModalOpen] = useState<boolean>(false);
  const [saveModalOpen, setSaveModalOpen] = useState<boolean>(false);

  // Location 2 state (inside centered comparison modal; inherits filingStatus from Location 1)
  const [stateCodeB, setStateCodeB] = useState<StateOrDistrictCode | "">("");
  const [countiesB, setCountiesB] = useState<FinanceCountyRecord[]>([]);
  const [countyFipsB, setCountyFipsB] = useState<string>("");
  const [zipInputB, setZipInputB] = useState<string>("");
  const [zipResolutionB, setZipResolutionB] = useState<FinanceZipResolution | null>(null);
  const [zipResolvingB, setZipResolvingB] = useState<boolean>(false);
  const pendingCountyFipsBRef = useRef<string | null>(null);
  const lastAutoResolvedZipBRef = useRef<string>("");

  const [comparison, setComparison] = useState<StateLocalTaxComparisonResult | null>(null);
  const [comparing, setComparing] = useState<boolean>(false);
  const [compareError, setCompareError] = useState<string | null>(null);

  // Saved locations (0/5/20 per-calculator quota)
  const [savedItems, setSavedItems] = useState<SavedLocationItem[]>([]);
  const [savedLimit, setSavedLimit] = useState<number>(isPower ? 20 : isProOrPower ? 5 : 0);
  const [savedTotalRetained, setSavedTotalRetained] = useState<number>(0);
  const [savedHiddenRetained, setSavedHiddenRetained] = useState<number>(0);
  const [savedLoading, setSavedLoading] = useState<boolean>(isProOrPower);
  const [saveName, setSaveName] = useState<string>("");
  const [saving, setSaving] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadedBanner, setLoadedBanner] = useState<LoadedScenarioBanner | null>(null);

  // Load counties for Location 1
  useEffect(() => {
    if (isPublic || !stateCode) {
      setCounties([]);
      setCountyFips("");
      return;
    }
    let cancelled = false;
    fetch(`/api/finance/state-local-tax/geography?state=${stateCode}`)
      .then((r) => (r.ok ? r.json() : { counties: [] }))
      .then((data: { counties?: FinanceCountyRecord[] }) => {
        if (cancelled) return;
        const loaded = data.counties ?? [];
        setCounties(loaded);
        const pending = pendingCountyFipsRef.current;
        if (pending && loaded.some((c) => c.countyFips === pending)) {
          setCountyFips(pending);
          pendingCountyFipsRef.current = null;
        } else {
          pendingCountyFipsRef.current = null;
          setCountyFips((current) =>
            loaded.some((c) => c.countyFips === current) ? current : "",
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          pendingCountyFipsRef.current = null;
          setCounties([]);
          setCountyFips("");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [stateCode, isPublic]);

  // Load counties for Location 2
  useEffect(() => {
    if (!isProOrPower || !compareModalOpen || !stateCodeB) {
      if (!stateCodeB) {
        setCountiesB([]);
        setCountyFipsB("");
      }
      return;
    }
    let cancelled = false;
    fetch(`/api/finance/state-local-tax/geography?state=${stateCodeB}`)
      .then((r) => (r.ok ? r.json() : { counties: [] }))
      .then((data: { counties?: FinanceCountyRecord[] }) => {
        if (cancelled) return;
        const loaded = data.counties ?? [];
        setCountiesB(loaded);
        const pending = pendingCountyFipsBRef.current;
        if (pending && loaded.some((c) => c.countyFips === pending)) {
          setCountyFipsB(pending);
          pendingCountyFipsBRef.current = null;
        } else {
          pendingCountyFipsBRef.current = null;
          setCountyFipsB((current) =>
            loaded.some((c) => c.countyFips === current) ? current : "",
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          pendingCountyFipsBRef.current = null;
          setCountiesB([]);
          setCountyFipsB("");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [stateCodeB, isProOrPower, compareModalOpen]);

  // Load saved locations
  async function refreshSavedLocations() {
    if (!isProOrPower) return;
    try {
      const r = await fetch("/api/finance/state-local-tax/scenarios", { cache: "no-store" });
      if (!r.ok) return;
      const data = (await r.json()) as {
        scenarios?: SavedLocationItem[];
        limit?: number;
        totalRetainedCount?: number;
        hiddenRetainedCount?: number;
      };
      const loaded = data.scenarios ?? [];
      setSavedItems(loaded);
      if (typeof data.limit === "number") setSavedLimit(data.limit);
      setSavedTotalRetained(
        typeof data.totalRetainedCount === "number" ? data.totalRetainedCount : loaded.length,
      );
      setSavedHiddenRetained(
        typeof data.hiddenRetainedCount === "number" ? data.hiddenRetainedCount : 0,
      );
    } catch {
      // ignore network refresh failure
    } finally {
      setSavedLoading(false);
    }
  }

  useEffect(() => {
    void refreshSavedLocations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isProOrPower]);

  async function lookupZipForLocation1(rawZip: string, explicitCountyFips?: string) {
    if (!isProOrPower) return;
    const normalized = extractFiveDigitZip(rawZip);
    if (!normalized) return;

    setZipResolving(true);
    setError(null);
    try {
      const q = new URLSearchParams({ zip: normalized });
      if (explicitCountyFips) q.set("countyFips", explicitCountyFips);
      const resp = await fetch(`/api/finance/state-local-tax/geography?${q.toString()}`);
      const data = (await resp.json()) as { resolution?: FinanceZipResolution; error?: string };
      if (!resp.ok || !data.resolution) {
        setZipResolution(null);
        setError(data.error ?? "Unable to look up that ZIP code.");
        return;
      }

      setZipResolution(data.resolution);
      if (data.resolution.outcome === "AUTO" && data.resolution.resolvedCounty) {
        const targetState = data.resolution.resolvedCounty.stateAb;
        const targetFips = data.resolution.resolvedCounty.countyFips;
        if (targetState !== stateCode) {
          pendingCountyFipsRef.current = targetFips;
          setStateCode(targetState);
        } else {
          pendingCountyFipsRef.current = null;
          setCountyFips(targetFips);
        }
      }
    } catch {
      setError("Network error while looking up that ZIP code.");
    } finally {
      setZipResolving(false);
    }
  }

  async function lookupZipForLocation2(rawZip: string, explicitCountyFips?: string) {
    if (!isProOrPower) return;
    const normalized = extractFiveDigitZip(rawZip);
    if (!normalized) return;

    setZipResolvingB(true);
    setCompareError(null);
    try {
      const q = new URLSearchParams({ zip: normalized });
      if (explicitCountyFips) q.set("countyFips", explicitCountyFips);
      const resp = await fetch(`/api/finance/state-local-tax/geography?${q.toString()}`);
      const data = (await resp.json()) as { resolution?: FinanceZipResolution; error?: string };
      if (!resp.ok || !data.resolution) {
        setZipResolutionB(null);
        setCompareError(data.error ?? "Unable to look up Location 2 ZIP code.");
        return;
      }

      setZipResolutionB(data.resolution);
      if (data.resolution.outcome === "AUTO" && data.resolution.resolvedCounty) {
        const targetState = data.resolution.resolvedCounty.stateAb;
        const targetFips = data.resolution.resolvedCounty.countyFips;
        if (targetState !== stateCodeB) {
          pendingCountyFipsBRef.current = targetFips;
          setStateCodeB(targetState);
        } else {
          pendingCountyFipsBRef.current = null;
          setCountyFipsB(targetFips);
        }
      }
    } catch {
      setCompareError("Network error while looking up Location 2 ZIP code.");
    } finally {
      setZipResolvingB(false);
    }
  }

  // Auto-resolve Location 1 ZIP
  useEffect(() => {
    if (!isProOrPower) return;
    const trimmed = zipInput.trim();
    if (!trimmed) {
      lastAutoResolvedZipRef.current = "";
      setZipResolution(null);
      return;
    }
    const fiveDigit = extractFiveDigitZip(trimmed);
    if (!fiveDigit) {
      setZipResolution(null);
      return;
    }
    if (fiveDigit === lastAutoResolvedZipRef.current) return;

    const timer = setTimeout(() => {
      lastAutoResolvedZipRef.current = fiveDigit;
      void lookupZipForLocation1(fiveDigit);
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zipInput, isProOrPower]);

  // Auto-resolve Location 2 ZIP
  useEffect(() => {
    if (!isProOrPower || !compareModalOpen) return;
    const trimmed = zipInputB.trim();
    if (!trimmed) {
      lastAutoResolvedZipBRef.current = "";
      setZipResolutionB(null);
      return;
    }
    const fiveDigit = extractFiveDigitZip(trimmed);
    if (!fiveDigit) {
      setZipResolutionB(null);
      return;
    }
    if (fiveDigit === lastAutoResolvedZipBRef.current) return;

    const timer = setTimeout(() => {
      lastAutoResolvedZipBRef.current = fiveDigit;
      void lookupZipForLocation2(fiveDigit);
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zipInputB, isProOrPower, compareModalOpen]);

  function handleManualStateChange(nextState: StateOrDistrictCode | "") {
    pendingCountyFipsRef.current = null;
    lastAutoResolvedZipRef.current = "";
    setZipInput("");
    setZipResolution(null);
    setStateCode(nextState);
    setCountyFips("");
    setLoadedBanner(null);
  }

  function handleManualCountyChange(nextCountyFips: string) {
    if (zipResolution && zipResolution.resolvedCounty?.countyFips !== nextCountyFips) {
      lastAutoResolvedZipRef.current = "";
      setZipInput("");
      setZipResolution(null);
    }
    setCountyFips(nextCountyFips);
    setLoadedBanner(null);
  }

  function handleManualStateBChange(nextState: StateOrDistrictCode | "") {
    pendingCountyFipsBRef.current = null;
    lastAutoResolvedZipBRef.current = "";
    setZipInputB("");
    setZipResolutionB(null);
    setStateCodeB(nextState);
    setCountyFipsB("");
  }

  function handleManualCountyBChange(nextCountyFips: string) {
    if (zipResolutionB && zipResolutionB.resolvedCounty?.countyFips !== nextCountyFips) {
      lastAutoResolvedZipBRef.current = "";
      setZipInputB("");
      setZipResolutionB(null);
    }
    setCountyFipsB(nextCountyFips);
  }

  // Location 1 validation
  const missingState1 = !stateCode;
  const hasPartialZipInput =
    isProOrPower && zipInput.trim().length > 0 && extractFiveDigitZip(zipInput) === null;
  const hasUnresolvedMultiCountyZip =
    isProOrPower && zipResolution?.outcome === "CHOICE_REQUIRED";
  const hasInvalidZipResolution =
    isProOrPower && zipResolution?.outcome === "UNAVAILABLE";
  const missingProLocationPrecision =
    isProOrPower && !countyFips && zipResolution?.outcome !== "AUTO";
  const geographyBlocked =
    missingState1 ||
    zipResolving ||
    hasPartialZipInput ||
    hasUnresolvedMultiCountyZip ||
    hasInvalidZipResolution ||
    missingProLocationPrecision;

  // Location 2 validation (identical rules)
  const missingState2 = !stateCodeB;
  const hasPartialZipInputB =
    isProOrPower && zipInputB.trim().length > 0 && extractFiveDigitZip(zipInputB) === null;
  const hasUnresolvedMultiCountyZipB =
    isProOrPower && zipResolutionB?.outcome === "CHOICE_REQUIRED";
  const hasInvalidZipResolutionB =
    isProOrPower && zipResolutionB?.outcome === "UNAVAILABLE";
  const missingProLocationPrecisionB =
    isProOrPower && !countyFipsB && zipResolutionB?.outcome !== "AUTO";
  const geographyBlockedB =
    missingState2 ||
    zipResolvingB ||
    hasPartialZipInputB ||
    hasUnresolvedMultiCountyZipB ||
    hasInvalidZipResolutionB ||
    missingProLocationPrecisionB;

  const selectedCountyObj = counties.find((c) => c.countyFips === countyFips) ?? null;
  const resolvedCountyName1 =
    selectedCountyObj?.countyName ?? zipResolution?.resolvedCounty?.countyName ?? null;
  const location1DisplayLabel = stateCode
    ? formatLocationHeader({
        stateCode,
        countyName: resolvedCountyName1,
        zipCode: zipResolution?.outcome === "AUTO" ? zipResolution.zipNormalized : null,
      })
    : "No location selected";

  async function runCalculation() {
    if (geographyBlocked || !stateCode) return;
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch("/api/finance/state-local-tax/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taxYear: 2026,
          filingStatus: isPublic ? "single" : filingStatus,
          location: {
            stateCode,
            countyFips: isPublic ? null : countyFips || null,
            countyName: isPublic ? null : resolvedCountyName1,
            zipCode:
              isProOrPower && zipResolution?.outcome === "AUTO"
                ? zipResolution.zipNormalized
                : null,
          },
        }),
      });
      const data = (await resp.json()) as { result?: StateLocalTaxResult; error?: string };
      if (!resp.ok || !data.result) {
        setError(data.error ?? "Unable to calculate State & Local Tax.");
      } else {
        setResult(data.result);
        setLoadedBanner(null);
      }
    } catch {
      setError("Network error while calculating State & Local Tax.");
    } finally {
      setLoading(false);
    }
  }

  async function runComparison() {
    if (!isProOrPower || geographyBlocked || geographyBlockedB || !stateCode || !stateCodeB) return;
    setComparing(true);
    setCompareError(null);
    try {
      const countyB = countiesB.find((c) => c.countyFips === countyFipsB) ?? null;
      const resp = await fetch("/api/finance/state-local-tax/comparison", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taxYear: 2026,
          filingStatus,
          locationA: {
            stateCode,
            countyFips: countyFips || null,
            countyName: resolvedCountyName1,
            zipCode: zipResolution?.outcome === "AUTO" ? zipResolution.zipNormalized : null,
          },
          locationB: {
            stateCode: stateCodeB,
            countyFips: countyFipsB || null,
            countyName: countyB?.countyName ?? zipResolutionB?.resolvedCounty?.countyName ?? null,
            zipCode: zipResolutionB?.outcome === "AUTO" ? zipResolutionB.zipNormalized : null,
          },
        }),
      });
      const data = (await resp.json()) as {
        comparison?: StateLocalTaxComparisonResult;
        error?: string;
      };
      if (!resp.ok || !data.comparison) {
        setCompareError(data.error ?? "Unable to compare locations.");
      } else {
        setComparison(data.comparison);
      }
    } catch {
      setCompareError("Network error while comparing locations.");
    } finally {
      setComparing(false);
    }
  }

  async function handleConfirmSaveLocation() {
    if (!isProOrPower || !saveName.trim() || geographyBlocked || !stateCode) return;
    setSaving(true);
    setSaveError(null);
    try {
      const resp = await fetch("/api/finance/state-local-tax/scenarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: saveName.trim(),
          taxYear: 2026,
          filingStatus,
          location: {
            stateCode,
            countyFips: countyFips || null,
            countyName: resolvedCountyName1,
            zipCode: zipResolution?.outcome === "AUTO" ? zipResolution.zipNormalized : null,
          },
        }),
      });
      const data = (await resp.json()) as { id?: string; result?: StateLocalTaxResult; error?: string };
      if (!resp.ok) {
        setSaveError(data.error ?? "Unable to save this location right now.");
      } else {
        if (data.result) setResult(data.result);
        setSaveName("");
        setSaveModalOpen(false);
        await refreshSavedLocations();
      }
    } catch {
      setSaveError("Network error while saving location.");
    } finally {
      setSaving(false);
    }
  }

  function applyRestoredLocationInputs(item: SavedLocationItem) {
    setError(null);
    setComparison(null);
    setFilingStatus(item.filingStatus);
    pendingCountyFipsRef.current = item.location.countyFips ?? null;
    if (item.location.zipCode) {
      lastAutoResolvedZipRef.current = item.location.zipCode;
      setZipInput(item.location.zipCode);
      setZipResolution({
        outcome: "AUTO",
        reasonCode: "AUTO_SELECTED_COUNTY",
        zipRaw: item.location.zipCode,
        zipNormalized: item.location.zipCode,
        resolvedCounty:
          item.location.countyFips && item.location.countyName
            ? {
                countyFips: item.location.countyFips,
                stateAb: item.location.stateCode,
                countyName: item.location.countyName,
              }
            : null,
        choiceOptions: [],
        unmappedCountyFips: [],
        postalPrefCity: null,
        provenance: {
          hudCrosswalkVersionId: null,
          hudYear: null,
          hudQuarter: null,
          gazetteerVintage: null,
          zipNormalized: item.location.zipCode,
        },
      });
    } else {
      lastAutoResolvedZipRef.current = "";
      setZipInput("");
      setZipResolution(null);
    }
    if (item.location.stateCode === stateCode) {
      setCountyFips(item.location.countyFips ?? "");
      if (
        !item.location.countyFips ||
        counties.some((c) => c.countyFips === item.location.countyFips)
      ) {
        pendingCountyFipsRef.current = null;
      }
    } else {
      setStateCode(item.location.stateCode);
    }
  }

  function handleSavedLocationLoaded(payload: LoadedLocationPayload) {
    applyRestoredLocationInputs(payload.scenario);
    setResult(payload.result);
    setLoadedBanner({
      name: payload.scenario.name,
      mode: payload.mode,
      versionLabel: payload.versionLabel,
    });
  }

  return (
    <div className="w-full space-y-5">
      <section className="w-full space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
      <header className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-sky-700">
            IMMIFIN Finance
          </p>
          <h1 className="mt-0.5 text-2xl font-bold text-slate-900">State &amp; Local Tax</h1>
          <p className="mt-1 text-sm text-slate-600">
            Compare state and local income, sales, and property taxes using a standardized{" "}
            <strong>$100,000 Reference Income</strong> and{" "}
            <strong>$500,000 Market-Value Reference Home</strong>.
          </p>
        </div>
        <Link
          href="/calculators"
          aria-label="Close and return to calculators"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
          </svg>
        </Link>
      </header>

      {/* Location 1 Controls */}
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
        <div className={`grid items-end gap-3 ${isProOrPower ? "md:grid-cols-4" : "md:grid-cols-3"}`}>
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-700">
            <span className="inline-flex items-center gap-1 leading-5">
              <span>State</span>
              <span className="text-rose-600" aria-hidden="true">*</span>
            </span>
            <select
              value={stateCode}
              onChange={(e) => handleManualStateChange(e.target.value as StateOrDistrictCode | "")}
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900"
            >
              <option value="">Select State</option>
              {US_STATE_AND_DC_CODES.map((code) => (
                <option key={code} value={code}>
                  {formatStateLabel(code)}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-700">
            <span className="inline-flex items-center gap-1 leading-5">
              <span>County</span>
              {isProOrPower ? (
                <span className="text-sky-700" aria-hidden="true">**</span>
              ) : isPublic ? (
                <span className="font-normal text-slate-500">(Sign in to unlock)</span>
              ) : null}
            </span>
            <select
              value={countyFips}
              disabled={isPublic || !stateCode || counties.length === 0}
              onChange={(e) => handleManualCountyChange(e.target.value)}
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
            >
              <option value="">{isProOrPower ? "Select county" : "Statewide"}</option>
              {counties.map((c) => (
                <option key={c.countyFips} value={c.countyFips}>
                  {c.countyName}
                </option>
              ))}
            </select>
          </label>

          {isProOrPower ? (
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-700">
              <span className="inline-flex items-center gap-1 leading-5">
                <span>ZIP Code</span>
                <span className="text-sky-700" aria-hidden="true">**</span>
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={zipInput}
                onChange={(e) => setZipInput(e.target.value)}
                placeholder="5-digit ZIP"
                maxLength={10}
                className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900"
              />
            </label>
          ) : null}

          <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-700">
            <span className="inline-flex items-center gap-1 leading-5">
              <span>Filing Status</span>
            </span>
            <select
              value={isPublic ? "single" : filingStatus}
              disabled={isPublic}
              onChange={(e) => setFilingStatus(e.target.value as StateLocalTaxFilingStatus)}
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
            >
              <option value="single">Single</option>
              {!isPublic ? <option value="marriedFilingJointly">Married Filing Jointly</option> : null}
            </select>
          </label>
        </div>

        <p className="mt-2.5 text-xs text-slate-600">
          <span className="font-semibold text-rose-600">*</span> Required
          {isProOrPower ? (
            <>
              {" · "}
              <span className="font-semibold text-sky-700">**</span> Select a County or enter a 5-digit ZIP Code (entering a ZIP automatically populates State and County).
            </>
          ) : !isPublic ? (
            <> · Select a County for county-level property and local tax estimates.</>
          ) : null}
        </p>

        {zipResolving ? (
          <p className="mt-2 text-xs text-slate-600">Looking up ZIP code...</p>
        ) : null}

        {hasPartialZipInput ? (
          <p className="mt-2 text-xs text-amber-800">
            Enter a complete 5-digit ZIP code or clear the ZIP field to calculate by state and county.
          </p>
        ) : null}

        {hasInvalidZipResolution ? (
          <p className="mt-2 text-xs text-rose-700">
            We could not match ZIP code {zipInput.trim()} to a U.S. county. Clear the ZIP field or enter another 5-digit ZIP code.
          </p>
        ) : null}

        {hasUnresolvedMultiCountyZip && zipResolution ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <span className="font-semibold">
              ZIP {zipResolution.zipNormalized} spans multiple counties — select one to continue:
            </span>
            {zipResolution.choiceOptions.map((opt) => (
              <button
                key={opt.countyFips}
                type="button"
                onClick={() => void lookupZipForLocation1(zipResolution.zipNormalized, opt.countyFips)}
                className="btn-secondary !min-h-[32px] !rounded-lg !px-3 !py-1 !text-xs"
              >
                {opt.countyName}, {formatStateLabel(opt.stateAb)}
              </button>
            ))}
          </div>
        ) : null}

        {/* Primary Action Row (DS 2.0 btn-primary / btn-secondary) */}
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void runCalculation()}
            disabled={loading || geographyBlocked}
            className="btn-primary !min-h-[40px] !px-5 !py-2"
          >
            {loading ? "Calculating..." : "Calculate Taxes"}
          </button>

          {isProOrPower ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setCompareError(null);
                  setCompareModalOpen(true);
                }}
                disabled={geographyBlocked}
                className="btn-secondary !min-h-[40px] !px-4 !py-2"
              >
                Compare Two Locations
              </button>

              <button
                type="button"
                onClick={() => {
                  setSaveError(null);
                  setSaveModalOpen(true);
                }}
                disabled={geographyBlocked}
                className="btn-secondary !min-h-[40px] !px-4 !py-2"
              >
                Save Location
              </button>
            </>
          ) : null}
        </div>
      </div>

      {error ? (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      ) : null}

      {result ? (
        <div className="space-y-4">
          {loadedBanner ? (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
                loadedBanner.mode === "historical"
                  ? "border-amber-300 bg-amber-50 text-amber-950"
                  : "border-sky-200 bg-sky-50/70 text-sky-950"
              }`}
            >
              <p>
                {loadedBanner.mode === "historical" ? (
                  <>
                    Viewing saved location <strong>{loadedBanner.name}</strong> under original{" "}
                    <strong>{loadedBanner.versionLabel}</strong>.
                  </>
                ) : (
                  <>
                    Loaded saved location <strong>{loadedBanner.name}</strong>
                    {loadedBanner.versionLabel ? ` (${loadedBanner.versionLabel})` : ""}.
                  </>
                )}
              </p>
              {loadedBanner.mode === "historical" ? (
                <button
                  type="button"
                  onClick={() => void runCalculation()}
                  disabled={loading || geographyBlocked}
                  className="btn-secondary !min-h-[32px] !rounded-lg !px-3 !py-1 !text-xs"
                >
                  Recalculate with Latest Rules
                </button>
              ) : null}
            </div>
          ) : null}

          {result.incomeBenchmark.isIncompleteIncomeTotal ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900">
              <p className="font-semibold">
                Partial Income-Tax Estimate — Unavailable income-tax components are excluded rather than treated as $0.
              </p>
              <p className="mt-1 text-xs">
                Excluded from income-tax total: {result.coverage.unavailableComponents.join(" · ")}
              </p>
            </div>
          ) : null}

          <div className="grid gap-4 md:grid-cols-3">
            <article className="rounded-lg border border-slate-200 p-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Income &amp; Payroll ($100,000 Reference)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">{result.assumptionsDisclosure}</p>
              <dl className="mt-3 space-y-1.5 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Federal income tax</dt>
                  <dd className="whitespace-nowrap font-medium">
                    {formatDollars(result.incomeBenchmark.federalIncomeTaxCents)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Payroll taxes (FICA)</dt>
                  <dd className="whitespace-nowrap font-medium">
                    {formatDollars(
                      result.incomeBenchmark.socialSecurityTaxCents +
                        result.incomeBenchmark.medicareTaxCents +
                        result.incomeBenchmark.additionalMedicareTaxCents,
                    )}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">State employee payroll tax</dt>
                  <dd className="whitespace-nowrap font-medium">
                    {result.incomeBenchmark.stateEmployeePayrollAvailability === "NOT_APPLICABLE"
                      ? "$0.00 (None)"
                      : formatDollars(result.incomeBenchmark.stateEmployeePayrollTaxCents)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">State income tax</dt>
                  <dd className="whitespace-nowrap font-medium">
                    {formatDollars(result.incomeBenchmark.stateIncomeTaxCents)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Local income tax</dt>
                  <dd className="whitespace-nowrap font-medium">
                    {result.incomeBenchmark.localIncomeTax.availability === "NOT_APPLICABLE"
                      ? "$0.00 (None)"
                      : formatDollars(result.incomeBenchmark.localIncomeTax.estimatedAnnualTaxCents)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 border-t border-slate-200 pt-2 font-semibold">
                  <dt>
                    {result.incomeBenchmark.isIncompleteIncomeTotal
                      ? "Total Income & Payroll Taxes (Partial)"
                      : "Total Income & Payroll Taxes"}
                  </dt>
                  <dd className="whitespace-nowrap">
                    {formatDollars(result.incomeBenchmark.totalKnownIncomeAndPayrollTaxesCents)}
                  </dd>
                </div>
              </dl>
            </article>

            <article className="rounded-lg border border-slate-200 p-4">
              <h2 className="text-sm font-semibold text-slate-900">Sales Tax Rate</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Period: {result.salesTax.periodLabel ?? "Current"}
              </p>
              <dl className="mt-3 space-y-1.5 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">State base rate</dt>
                  <dd className="whitespace-nowrap font-medium">
                    {formatRatePpm(result.salesTax.stateRatePpm)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">
                    {result.salesTax.scopeType === "county"
                      ? "Combined state + local (Countywide)"
                      : "Combined state + local"}
                  </dt>
                  <dd className="whitespace-nowrap font-medium">
                    {result.salesTax.combinedRateMinPpm === null
                      ? "Not available"
                      : result.salesTax.isRange
                        ? `${formatRatePpm(result.salesTax.combinedRateMinPpm)} – ${formatRatePpm(result.salesTax.combinedRateMaxPpm)}`
                        : formatRatePpm(result.salesTax.combinedRateMinPpm)}
                  </dd>
                </div>
              </dl>
              <p className="mt-2 text-xs text-slate-600">{result.salesTax.disclosure}</p>
            </article>

            <article className="rounded-lg border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <h2 className="text-sm font-semibold text-slate-900">
                  Property Tax ($500,000 Home)
                </h2>
                {result.propertyTax.scopeLabel ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      result.propertyTax.scopeType === "zcta"
                        ? "bg-sky-100 text-sky-900"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {result.propertyTax.scopeLabel}
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Data period: {result.propertyTax.periodLabel ?? "U.S. Census Bureau"}
              </p>
              {result.propertyTax.availability === "VERIFIED" &&
              result.propertyTax.scopeType === "county" &&
              !result.propertyTax.usedCountyFallback ? (
                isProOrPower ? (
                  <p className="mt-2 rounded-md border border-teal-200 border-l-4 border-l-teal-600 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900">
                    Enter your ZIP code for a more localized property-tax estimate, where available.
                  </p>
                ) : tier === "free" ? (
                  <p className="mt-2 rounded-md border border-teal-200 border-l-4 border-l-teal-600 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900">
                    Upgrade to Pro for more localized ZIP-area property-tax estimates, where available.
                  </p>
                ) : null
              ) : null}
              <dl className="mt-3 space-y-1.5 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">
                    {result.propertyTax.scopeType === "zcta"
                      ? "ZIP-area effective rate"
                      : "County effective rate"}
                  </dt>
                  <dd className="whitespace-nowrap font-medium">
                    {formatRatePpm(result.propertyTax.effectiveRatePpm)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Estimated annual</dt>
                  <dd className="whitespace-nowrap font-medium">
                    {formatDollars(result.propertyTax.estimatedAnnualTaxCents)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Monthly equivalent</dt>
                  <dd className="whitespace-nowrap font-medium">
                    {formatDollars(result.propertyTax.estimatedMonthlyTaxCents)}
                  </dd>
                </div>
                {result.propertyTax.scopeType === "zcta" &&
                result.propertyTax.countyBenchmarkReference?.availability === "VERIFIED" ? (
                  <div className="flex justify-between gap-2 border-t border-slate-100 pt-1.5 text-xs text-slate-600">
                    <dt>
                      Countywide benchmark
                      {result.propertyTax.countyBenchmarkReference.countyName
                        ? ` (${result.propertyTax.countyBenchmarkReference.countyName})`
                        : ""}
                    </dt>
                    <dd className="whitespace-nowrap font-medium text-slate-800">
                      {formatRatePpm(result.propertyTax.countyBenchmarkReference.effectiveRatePpm)} (
                      {formatDollars(
                        result.propertyTax.countyBenchmarkReference.estimatedAnnualTaxCents,
                      )}
                      /yr)
                    </dd>
                  </div>
                ) : null}
              </dl>
              <p className="mt-2 text-xs text-slate-600">{result.propertyTax.disclosure}</p>
              <p className="mt-1 text-xs text-slate-500">
                School-district rates, special taxing districts (such as Texas MUDs), homestead exemptions, and newly purchased homes in assessment-cap states (such as CA, FL, and TX) are not separately modeled and can result in materially different actual tax bills.
              </p>
            </article>
          </div>

          {isProOrPower && result.propertyTax.historicalTrend.length > 0 ? (
            <div className="rounded-lg border border-slate-200 p-4">
              <h3 className="text-sm font-semibold text-slate-900">
                {result.propertyTax.scopeType === "zcta" && result.propertyTax.scopeLabel
                  ? `Historical ZIP-Area Effective Property-Tax Trend (${result.propertyTax.scopeLabel})`
                  : "Historical County Effective Property-Tax Trend"}
              </h3>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {result.propertyTax.historicalTrend.map((pt) => (
                  <div key={pt.versionLabel} className="rounded border border-slate-200 bg-slate-50 p-2.5 text-xs">
                    <p className="font-semibold text-slate-800">{pt.periodLabel}</p>
                    <p className="mt-1 text-slate-700">
                      Rate: {formatRatePpm(pt.effectiveRatePpm)} · Annual: {formatDollars(pt.estimatedAnnualTaxCents)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Centered Wide Landscape-Oriented DS 2.0 Comparison Modal */}
      {isProOrPower && compareModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="salt-compare-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
        >
          <div className="flex max-h-[90vh] w-[95vw] max-w-[95vw] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 id="salt-compare-modal-title" className="text-lg font-bold text-slate-900">
                  Two-Location Tax Comparison
                </h2>
                <p className="text-xs text-slate-600">
                  Location 1: <strong>{location1DisplayLabel}</strong> · Filing Status:{" "}
                  <strong>{filingStatus === "single" ? "Single" : "Married Filing Jointly"}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompareModalOpen(false)}
                aria-label="Close comparison modal"
                className="inline-flex h-9 w-9 items-center justify-center rounded border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-5">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Location 2
                </p>
                <div className="grid items-end gap-3 md:grid-cols-4">
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-700">
                    <span className="inline-flex items-center gap-1 leading-5">
                      <span>State</span>
                      <span className="text-rose-600" aria-hidden="true">*</span>
                    </span>
                    <select
                      value={stateCodeB}
                      onChange={(e) => handleManualStateBChange(e.target.value as StateOrDistrictCode | "")}
                      className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900"
                    >
                      <option value="">Select State</option>
                      {US_STATE_AND_DC_CODES.map((code) => (
                        <option key={code} value={code}>
                          {formatStateLabel(code)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-700">
                    <span className="inline-flex items-center gap-1 leading-5">
                      <span>County</span>
                      <span className="text-sky-700" aria-hidden="true">**</span>
                    </span>
                    <select
                      value={countyFipsB}
                      disabled={!stateCodeB || countiesB.length === 0}
                      onChange={(e) => handleManualCountyBChange(e.target.value)}
                      className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                    >
                      <option value="">Select county</option>
                      {countiesB.map((c) => (
                        <option key={c.countyFips} value={c.countyFips}>
                          {c.countyName}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-700">
                    <span className="inline-flex items-center gap-1 leading-5">
                      <span>ZIP Code</span>
                      <span className="text-sky-700" aria-hidden="true">**</span>
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={zipInputB}
                      onChange={(e) => setZipInputB(e.target.value)}
                      placeholder="5-digit ZIP"
                      maxLength={10}
                      className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => void runComparison()}
                    disabled={comparing || geographyBlocked || geographyBlockedB}
                    className="btn-primary !min-h-[40px] w-full !px-4 !py-2"
                  >
                    {comparing ? "Comparing..." : "Compare Taxes"}
                  </button>
                </div>

                <p className="mt-2.5 text-xs text-slate-600">
                  <span className="font-semibold text-rose-600">*</span> Required ·{" "}
                  <span className="font-semibold text-sky-700">**</span> Select a County or enter a 5-digit ZIP Code for Location 2.
                </p>

                {zipResolvingB ? (
                  <p className="mt-2 text-xs text-slate-600">Looking up Location 2 ZIP code...</p>
                ) : null}

                {hasPartialZipInputB ? (
                  <p className="mt-2 text-xs text-amber-800">
                    Enter a complete 5-digit ZIP code or clear the Location 2 ZIP field.
                  </p>
                ) : null}

                {hasInvalidZipResolutionB ? (
                  <p className="mt-2 text-xs text-rose-700">
                    We could not match Location 2 ZIP code {zipInputB.trim()} to a U.S. county.
                  </p>
                ) : null}

                {hasUnresolvedMultiCountyZipB && zipResolutionB ? (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <span className="font-semibold">
                      ZIP {zipResolutionB.zipNormalized} spans multiple counties — select one for Location 2:
                    </span>
                    {zipResolutionB.choiceOptions.map((opt) => (
                      <button
                        key={opt.countyFips}
                        type="button"
                        onClick={() =>
                          void lookupZipForLocation2(zipResolutionB.zipNormalized, opt.countyFips)
                        }
                        className="btn-secondary !min-h-[32px] !rounded-lg !px-3 !py-1 !text-xs"
                      >
                        {opt.countyName}, {formatStateLabel(opt.stateAb)}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {compareError ? (
                <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                  {compareError}
                </div>
              ) : null}

              {comparison ? (
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full table-auto border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-sm font-semibold text-slate-700">
                        <th className="whitespace-nowrap px-4 py-2.5">Tax Component</th>
                        <th className="whitespace-nowrap px-4 py-2.5 text-right">
                          {formatLocationHeader(comparison.locationA.location)}
                        </th>
                        <th className="whitespace-nowrap px-4 py-2.5 text-right">
                          {formatLocationHeader(comparison.locationB.location)}
                        </th>
                        <th className="whitespace-nowrap px-4 py-2.5 text-right">
                          Difference (Location 2 − Location 1)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      <tr>
                        <td className="px-3.5 py-2 text-slate-700">Federal income tax</td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatDollars(comparison.locationA.incomeBenchmark.federalIncomeTaxCents)}
                        </td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatDollars(comparison.locationB.incomeBenchmark.federalIncomeTaxCents)}
                        </td>
                        <td className={`px-3.5 py-2 text-right whitespace-nowrap ${taxDeltaColorClass(comparison.deltas.federalIncomeTaxDeltaCents)}`}>
                          {formatDollarDelta(comparison.deltas.federalIncomeTaxDeltaCents)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3.5 py-2 text-slate-700">Payroll taxes (FICA)</td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatDollars(
                            comparison.locationA.incomeBenchmark.socialSecurityTaxCents +
                              comparison.locationA.incomeBenchmark.medicareTaxCents +
                              comparison.locationA.incomeBenchmark.additionalMedicareTaxCents,
                          )}
                        </td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatDollars(
                            comparison.locationB.incomeBenchmark.socialSecurityTaxCents +
                              comparison.locationB.incomeBenchmark.medicareTaxCents +
                              comparison.locationB.incomeBenchmark.additionalMedicareTaxCents,
                          )}
                        </td>
                        <td className={`px-3.5 py-2 text-right whitespace-nowrap ${taxDeltaColorClass(comparison.deltas.payrollTaxDeltaCents)}`}>
                          {formatDollarDelta(comparison.deltas.payrollTaxDeltaCents)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3.5 py-2 text-slate-700">State employee payroll tax</td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {comparison.locationA.incomeBenchmark.stateEmployeePayrollAvailability === "NOT_APPLICABLE"
                            ? "$0.00"
                            : formatDollars(comparison.locationA.incomeBenchmark.stateEmployeePayrollTaxCents)}
                        </td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {comparison.locationB.incomeBenchmark.stateEmployeePayrollAvailability === "NOT_APPLICABLE"
                            ? "$0.00"
                            : formatDollars(comparison.locationB.incomeBenchmark.stateEmployeePayrollTaxCents)}
                        </td>
                        <td className={`px-3.5 py-2 text-right whitespace-nowrap ${taxDeltaColorClass(comparison.deltas.stateEmployeePayrollTaxDeltaCents)}`}>
                          {formatDollarDelta(comparison.deltas.stateEmployeePayrollTaxDeltaCents)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3.5 py-2 text-slate-700">State income tax</td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatDollars(comparison.locationA.incomeBenchmark.stateIncomeTaxCents)}
                        </td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatDollars(comparison.locationB.incomeBenchmark.stateIncomeTaxCents)}
                        </td>
                        <td className={`px-3.5 py-2 text-right whitespace-nowrap ${taxDeltaColorClass(comparison.deltas.stateIncomeTaxDeltaCents)}`}>
                          {formatDollarDelta(comparison.deltas.stateIncomeTaxDeltaCents)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3.5 py-2 text-slate-700">Local income tax</td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {comparison.locationA.incomeBenchmark.localIncomeTax.availability === "NOT_APPLICABLE"
                            ? "$0.00"
                            : formatDollars(comparison.locationA.incomeBenchmark.localIncomeTax.estimatedAnnualTaxCents)}
                        </td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {comparison.locationB.incomeBenchmark.localIncomeTax.availability === "NOT_APPLICABLE"
                            ? "$0.00"
                            : formatDollars(comparison.locationB.incomeBenchmark.localIncomeTax.estimatedAnnualTaxCents)}
                        </td>
                        <td className={`px-3.5 py-2 text-right whitespace-nowrap ${taxDeltaColorClass(comparison.deltas.localIncomeTaxDeltaCents)}`}>
                          {formatDollarDelta(comparison.deltas.localIncomeTaxDeltaCents)}
                        </td>
                      </tr>
                      <tr className="bg-slate-50/70 font-semibold">
                        <td className="px-3.5 py-2.5 text-slate-900">
                          Total Income &amp; Payroll Taxes
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          {formatDollars(comparison.locationA.incomeBenchmark.totalKnownIncomeAndPayrollTaxesCents)}
                          {comparison.locationA.incomeBenchmark.isIncompleteIncomeTotal ? " (Partial)" : ""}
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          {formatDollars(comparison.locationB.incomeBenchmark.totalKnownIncomeAndPayrollTaxesCents)}
                          {comparison.locationB.incomeBenchmark.isIncompleteIncomeTotal ? " (Partial)" : ""}
                        </td>
                        <td className={`px-3.5 py-2.5 text-right whitespace-nowrap ${taxDeltaColorClass(comparison.deltas.totalKnownIncomeAndPayrollDeltaCents)}`}>
                          {formatDollarDelta(comparison.deltas.totalKnownIncomeAndPayrollDeltaCents)}
                        </td>
                      </tr>
                      <tr className="bg-slate-50/70 font-semibold">
                        <td className="px-3.5 py-2.5 text-slate-900">
                          Estimated After-Tax Income ($100,000 Reference)
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          {formatDollars(comparison.locationA.incomeBenchmark.estimatedAfterTaxReferenceIncomeCents)}
                          {comparison.locationA.incomeBenchmark.isIncompleteIncomeTotal ? " (Partial)" : ""}
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          {formatDollars(comparison.locationB.incomeBenchmark.estimatedAfterTaxReferenceIncomeCents)}
                          {comparison.locationB.incomeBenchmark.isIncompleteIncomeTotal ? " (Partial)" : ""}
                        </td>
                        <td className={`px-3.5 py-2.5 text-right whitespace-nowrap ${taxDeltaColorClass(comparison.deltas.afterTaxReferenceIncomeDeltaCents, true)}`}>
                          {formatDollarDelta(comparison.deltas.afterTaxReferenceIncomeDeltaCents)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3.5 py-2 text-slate-700">State sales-tax rate</td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatRatePpm(comparison.locationA.salesTax.stateRatePpm)}
                        </td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatRatePpm(comparison.locationB.salesTax.stateRatePpm)}
                        </td>
                        <td className={`px-3.5 py-2 text-right whitespace-nowrap ${taxDeltaColorClass(comparison.deltas.salesTaxStateRateDeltaPpm)}`}>
                          {formatRateDeltaPp(comparison.deltas.salesTaxStateRateDeltaPpm)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3.5 py-2 text-slate-700">Combined state + local sales-tax rate</td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatCombinedSalesCell(comparison.locationA.salesTax)}
                        </td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatCombinedSalesCell(comparison.locationB.salesTax)}
                        </td>
                        <td className={`px-3.5 py-2 text-right whitespace-nowrap ${taxDeltaColorClass(comparison.deltas.salesTaxCombinedRateDeltaPpm)}`}>
                          {formatRateDeltaPp(comparison.deltas.salesTaxCombinedRateDeltaPpm)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3.5 py-2 text-slate-700">Estimated annual property tax ($500,000 Home)</td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatDollars(comparison.locationA.propertyTax.estimatedAnnualTaxCents)}
                          {comparison.locationA.propertyTax.availability === "VERIFIED" &&
                          comparison.locationA.propertyTax.scopeType
                            ? comparison.locationA.propertyTax.scopeType === "zcta"
                              ? " (ZIP Area)"
                              : " (Countywide)"
                            : ""}
                        </td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatDollars(comparison.locationB.propertyTax.estimatedAnnualTaxCents)}
                          {comparison.locationB.propertyTax.availability === "VERIFIED" &&
                          comparison.locationB.propertyTax.scopeType
                            ? comparison.locationB.propertyTax.scopeType === "zcta"
                              ? " (ZIP Area)"
                              : " (Countywide)"
                            : ""}
                        </td>
                        <td className={`px-3.5 py-2 text-right whitespace-nowrap ${taxDeltaColorClass(comparison.deltas.propertyTaxAnnualDeltaCents)}`}>
                          {formatDollarDelta(comparison.deltas.propertyTaxAnnualDeltaCents)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3.5 py-2 text-slate-700">Estimated monthly property tax ($500,000 Home)</td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatDollars(comparison.locationA.propertyTax.estimatedMonthlyTaxCents)}
                        </td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {formatDollars(comparison.locationB.propertyTax.estimatedMonthlyTaxCents)}
                        </td>
                        <td className={`px-3.5 py-2 text-right whitespace-nowrap ${taxDeltaColorClass(comparison.deltas.propertyTaxMonthlyDeltaCents)}`}>
                          {formatDollarDelta(comparison.deltas.propertyTaxMonthlyDeltaCents)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  {comparison.hasIncompleteTotals ? (
                    <p className="border-t border-slate-200 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-900">
                      Unavailable components are marked “Not available.” Totals and rates that cannot be fairly compared are marked “Not comparable.”
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="flex justify-end border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                onClick={() => setCompareModalOpen(false)}
                className="btn-secondary !min-h-[38px] !px-4 !py-1.5"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Compact Centered Save Location Modal */}
      {isProOrPower && saveModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="salt-save-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2 id="salt-save-modal-title" className="text-base font-bold text-slate-900">
                Save Location
              </h2>
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                aria-label="Close save modal"
                className="inline-flex h-8 w-8 items-center justify-center rounded border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="space-y-3.5 p-5">
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-slate-700">
                Location Name
                <input
                  type="text"
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="e.g. Houston Home Search"
                  maxLength={SAVED_SCENARIO_NAME_MAX_LENGTH}
                  aria-describedby="salt-save-name-count"
                  className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900"
                />
                <span id="salt-save-name-count" className="text-[11px] font-normal text-slate-500">
                  {SAVED_SCENARIO_NAME_MAX_LENGTH - saveName.length} characters remaining
                </span>
              </label>

              <dl className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Selected Geography</dt>
                  <dd className="text-right font-semibold text-slate-900">{location1DisplayLabel}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Filing Status</dt>
                  <dd className="font-semibold text-slate-900">
                    {filingStatus === "single" ? "Single" : "Married Filing Jointly"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Saved Locations Quota</dt>
                  <dd className="font-semibold text-slate-900">
                    {savedItems.length} / {savedLimit}
                  </dd>
                </div>
              </dl>

              {saveError ? (
                <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {saveError}
                </p>
              ) : null}
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="btn-secondary !min-h-[38px] !px-4 !py-1.5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSaveLocation()}
                disabled={saving || !saveName.trim()}
                className="btn-primary !min-h-[38px] !px-4 !py-1.5"
              >
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      </section>

      {/* Inline Saved Locations Table (Pro / Power — matches Calculator #1 presentation & controls) */}
      {isProOrPower ? (
        <StateLocalTaxSavedLocations
          items={savedItems}
          limit={savedLimit}
          totalRetainedCount={savedTotalRetained}
          hiddenRetainedCount={savedHiddenRetained}
          isLoading={savedLoading}
          formatLocation={formatLocationHeader}
          onLoaded={handleSavedLocationLoaded}
          onRefresh={refreshSavedLocations}
        />
      ) : null}

      {/* Separate Full-Width IMMIFIN Intelligence Card (Power tier) */}
      {isPower ? (
        <section
          aria-label="IMMIFIN Intelligence"
          className="w-full rounded-xl border border-violet-200 bg-violet-50/50 p-5 text-sm text-violet-950 shadow-sm"
        >
          <h2 className="text-base font-bold text-violet-950">IMMIFIN Intelligence</h2>
          <p className="mt-1 text-xs text-violet-800">
            {intelligenceEnabled
              ? "IMMIFIN Intelligence is ready to explain tax differences for your selected locations."
              : "Coming soon — IMMIFIN Intelligence."}
          </p>
        </section>
      ) : null}
    </div>
  );
}
