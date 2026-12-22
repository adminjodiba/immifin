"use client";

import { useMemo } from "react";
import { SalaryLocationCoveragePopover } from "@/components/finance/SalaryLocationCoveragePopover";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SalaryLocationComparisonResult } from "@/lib/finance/salaryLocation/types";

type Props = {
  readonly result: SalaryLocationComparisonResult;
  readonly displayPeriod: "annual" | "monthly";
  readonly locationALabel: string;
  readonly locationBLabel: string;
};

type ChartDatum = {
  name: string;
  locA: number | null;
  locB: number | null;
};

const COLOR_A = "#0e58b5"; // IMMIFIN brand blue
const COLOR_B = "#0d9488"; // IMMIFIN teal-emerald

function toDisplayDollars(cents: number | null | undefined, period: "annual" | "monthly"): number | null {
  if (cents === null || cents === undefined) return null;
  const val = period === "monthly" ? cents / 12 : cents;
  return Math.round(val / 100);
}

function formatAxisDollar(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}$${Math.round(abs / 1_000)}k`;
  return `${sign}$${abs}`;
}

function formatTooltipDollar(value: number | null | undefined, period: "annual" | "monthly"): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "Not available";
  const sign = value < 0 ? "-" : "";
  const suffix = period === "annual" ? "/yr" : "/mo";
  return `${sign}$${Math.abs(Math.round(value)).toLocaleString("en-US")}${suffix}`;
}

function ComparisonTooltip({
  active,
  payload,
  label,
  locationALabel,
  locationBLabel,
  period,
}: {
  active?: boolean;
  payload?: Array<{ dataKey?: string; value?: number | null; color?: string }>;
  label?: string;
  locationALabel: string;
  locationBLabel: string;
  period: "annual" | "monthly";
}) {
  if (!active || !payload || payload.length === 0) return null;
  const valA = payload.find((p) => p.dataKey === "locA")?.value ?? null;
  const valB = payload.find((p) => p.dataKey === "locB")?.value ?? null;
  const diff = valA !== null && valB !== null ? valB - valA : null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-lg">
      <p className="font-bold text-slate-900">{label}</p>
      <div className="mt-1.5 space-y-1 tabular-nums">
        <p className="flex items-center justify-between gap-4 text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COLOR_A }} />
            <span>{locationALabel}</span>
          </span>
          <span className="font-semibold text-slate-900">{formatTooltipDollar(valA, period)}</span>
        </p>
        <p className="flex items-center justify-between gap-4 text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: COLOR_B }} />
            <span>{locationBLabel}</span>
          </span>
          <span className="font-semibold text-slate-900">{formatTooltipDollar(valB, period)}</span>
        </p>
        {diff !== null ? (
          <p className="mt-1 flex items-center justify-between gap-4 border-t border-slate-100 pt-1 text-slate-600">
            <span>Difference (B − A)</span>
            <span className="font-semibold text-slate-900">
              {diff > 0 ? "+" : ""}
              {formatTooltipDollar(diff, period)}
            </span>
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function SalaryLocationComparisonCharts({
  result,
  displayPeriod,
  locationALabel,
  locationBLabel,
}: Props) {
  const isPublic = result.tier === "public";
  const isFree = result.tier === "free";

  const overviewData = useMemo<ChartDatum[]>(() => {
    if (isPublic) {
      return [
        {
          name: "Gross Salary",
          locA: toDisplayDollars(result.locationA.grossAnnualCents, displayPeriod),
          locB: toDisplayDollars(result.locationB.grossAnnualCents, displayPeriod),
        },
        {
          name: "COL-Adjusted Parity",
          locA: toDisplayDollars(result.locationA.grossAnnualCents, displayPeriod),
          locB: toDisplayDollars(result.colEquivalentSalaryB.annualCents, displayPeriod),
        },
      ];
    }

    const rows: ChartDatum[] = [
      {
        name: "Gross Income",
        locA: toDisplayDollars(result.locationA.grossAnnualCents, displayPeriod),
        locB: toDisplayDollars(result.locationB.grossAnnualCents, displayPeriod),
      },
      {
        name: result.isPartialComparison ? "Verified Taxes" : isFree ? "State-level Taxes" : "Total Taxes",
        locA: toDisplayDollars(
          result.locationA.taxes?.totalAnnualTaxesCents ??
            result.locationA.taxes?.totalVerifiedAnnualTaxesCents,
          displayPeriod,
        ),
        locB: toDisplayDollars(
          result.locationB.taxes?.totalAnnualTaxesCents ??
            result.locationB.taxes?.totalVerifiedAnnualTaxesCents,
          displayPeriod,
        ),
      },
      {
        name: result.isPartialComparison ? "Known-tax Pay" : isFree ? "State-level Pay" : "Take-Home",
        locA: toDisplayDollars(
          result.locationA.annualTakeHomeCents ?? result.locationA.annualKnownTaxTakeHomeCents,
          displayPeriod,
        ),
        locB: toDisplayDollars(
          result.locationB.annualTakeHomeCents ?? result.locationB.annualKnownTaxTakeHomeCents,
          displayPeriod,
        ),
      },
      {
        name: result.isPartialComparison ? "Known Costs" : "Living Costs",
        locA: toDisplayDollars(
          result.locationA.locationCost?.totalAnnualExpensesCents ??
            result.locationA.locationCost?.knownAnnualExpensesCents,
          displayPeriod,
        ),
        locB: toDisplayDollars(
          result.locationB.locationCost?.totalAnnualExpensesCents ??
            result.locationB.locationCost?.knownAnnualExpensesCents,
          displayPeriod,
        ),
      },
    ];

    if (
      result.locationA.annualNetSavingsCents !== null &&
      result.locationB.annualNetSavingsCents !== null
    ) {
      rows.push({
        name: result.isPartialComparison ? (isFree ? "Est. Disposable" : "Est. Savings") : (isFree ? "Disposable" : "Net Savings"),
        locA: toDisplayDollars(result.locationA.annualNetSavingsCents, displayPeriod),
        locB: toDisplayDollars(result.locationB.annualNetSavingsCents, displayPeriod),
      });
    }

    return rows;
  }, [result, displayPeriod, isPublic, isFree]);

  const expenseBreakdownData = useMemo<ChartDatum[]>(() => {
    const costA = result.locationA.locationCost;
    const costB = result.locationB.locationCost;
    if (!costA || !costB) return [];

    const categories: Array<{ label: string; a: number | null; b: number | null }> = [
      { label: "Housing", a: costA.totalAnnualHousingCents, b: costB.totalAnnualHousingCents },
      { label: "Utilities", a: costA.items.utilities.annualCents, b: costB.items.utilities.annualCents },
      { label: "Food", a: costA.items.food.annualCents, b: costB.items.food.annualCents },
      { label: "Transport", a: costA.items.transportation.annualCents, b: costB.items.transportation.annualCents },
      { label: "Healthcare", a: costA.items.healthcare.annualCents, b: costB.items.healthcare.annualCents },
      { label: "Childcare", a: costA.items.childcare.annualCents, b: costB.items.childcare.annualCents },
      { label: "Other", a: costA.items.other.annualCents, b: costB.items.other.annualCents },
    ];

    return categories
      .filter((c) => c.a !== 0 || c.b !== 0)
      .map((c) => ({
        name: c.label,
        locA: toDisplayDollars(c.a, displayPeriod),
        locB: toDisplayDollars(c.b, displayPeriod),
      }));
  }, [result, displayPeriod]);

  return (
    <div className={`grid gap-4 ${expenseBreakdownData.length > 0 ? "xl:grid-cols-2" : "grid-cols-1"}`}>
      {/* Chart 1: Financial Overview Comparison */}
      <div className="min-w-0 rounded-xl border border-[#dbe7f6] bg-white p-4 shadow-[0_10px_28px_-24px_rgba(22,48,91,0.45)]">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold tracking-tight text-[#071638]">
              {isPublic
                ? "Gross Salary vs. Cost-of-Living Parity"
                : "Income, Taxes, Expenses & Savings"}
            </h3>
            <p className="text-[11px] text-[#587092]">
              {displayPeriod === "annual" ? "Annual" : "Monthly"} estimated comparison
              {result.isPartialComparison ? <> <SalaryLocationCoveragePopover locations={[result.locationA, result.locationB]} scope="charts" show={result.isPartialComparison} /> Partial coverage (excludes unavailable components)</> : null}
            </p>
          </div>
        </div>
        <div className="h-[240px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={overviewData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }} barGap={6}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2ecf7" />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 11, fill: "#456082", fontWeight: 600 }}
                axisLine={{ stroke: "#cbd5e1" }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={formatAxisDollar}
                tick={{ fontSize: 11, fill: "#587092" }}
                axisLine={false}
                tickLine={false}
                width={54}
              />
              <Tooltip
                cursor={{ fill: "rgba(14, 88, 181, 0.05)" }}
                content={
                  <ComparisonTooltip
                    locationALabel={locationALabel}
                    locationBLabel={locationBLabel}
                    period={displayPeriod}
                  />
                }
              />
              <Legend
                iconType="square"
                wrapperStyle={{ fontSize: "11px", paddingTop: "6px" }}
              />
              <Bar dataKey="locA" name={locationALabel} fill={COLOR_A} radius={[4, 4, 0, 0]} maxBarSize={36} />
              <Bar dataKey="locB" name={locationBLabel} fill={COLOR_B} radius={[4, 4, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Chart 2: Living Cost Category Breakdown (Free / Pro / Power) */}
      {expenseBreakdownData.length > 0 ? (
        <div className="rounded-xl border border-[#dbe7f6] bg-white p-4 shadow-[0_10px_28px_-24px_rgba(22,48,91,0.45)]">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold tracking-tight text-[#071638]">
                Housing &amp; Living Cost Breakdown
              </h3>
              <p className="text-[11px] text-[#587092]">
                {displayPeriod === "annual" ? "Annual" : "Monthly"} estimated household expenses by category
              </p>
            </div>
          </div>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={expenseBreakdownData}
                margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                barGap={6}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2ecf7" />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: "#456082", fontWeight: 600 }}
                  axisLine={{ stroke: "#cbd5e1" }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={formatAxisDollar}
                  tick={{ fontSize: 11, fill: "#587092" }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <Tooltip
                  cursor={{ fill: "rgba(13, 148, 136, 0.05)" }}
                  content={
                    <ComparisonTooltip
                      locationALabel={locationALabel}
                      locationBLabel={locationBLabel}
                      period={displayPeriod}
                    />
                  }
                />
                <Legend
                  iconType="square"
                  wrapperStyle={{ fontSize: "11px", paddingTop: "6px" }}
                />
                <Bar dataKey="locA" name={locationALabel} fill={COLOR_A} radius={[4, 4, 0, 0]} maxBarSize={32} />
                <Bar dataKey="locB" name={locationBLabel} fill={COLOR_B} radius={[4, 4, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : null}
    </div>
  );
}
