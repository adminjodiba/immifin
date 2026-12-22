"use client";

import { FinanceCoveragePopover } from "@/components/finance/FinanceCoveragePopover";
import type { SalaryLocationSideResult } from "@/lib/finance/salaryLocation/types";

type Scope = "take-home" | "expenses" | "savings" | "savings-rate" | "advantage" | "col" | "charts";

const IMPACT: Record<Scope, string> = {
  "take-home": "The amount subtracts verified taxes only. Actual take-home may be lower if an unavailable tax applies.",
  expenses: "The amount includes available expenses only. Actual living costs may be higher.",
  savings: "Savings subtracts available expenses from known-tax take-home. Actual savings may be lower.",
  "savings-rate": "The rate uses estimated savings divided by known-tax take-home. Missing taxes or expenses may change the actual rate.",
  advantage: "The difference uses available taxes and expenses for both locations. Missing amounts may change the financial advantage, so no definitive winner is declared.",
  col: "The equivalent gross salary requires valid BEA price indices for both locations.",
  charts: "The charts use available figures only. Missing components may change the displayed estimates and comparisons.",
};

function componentsFor(location: SalaryLocationSideResult, scope: Scope): readonly string[] {
  if (scope === "col") return location.rppAllItemsBps === null || location.rppAllItemsBps <= 0 ? ["BEA cost-of-living index"] : [];
  if (scope === "expenses") return location.locationCost?.unavailableCategories ?? [];
  if (scope === "take-home") {
    return location.missingComponents.filter((component) =>
      component.startsWith("State Income Tax (") ||
      component.startsWith("State Employee Payroll Tax (") ||
      component.startsWith("Local Income Tax (") ||
      component.startsWith("Local Employee Payroll Tax ("),
    );
  }
  return location.missingComponents;
}

export function SalaryLocationCoveragePopover({ locations, scope, show }: {
  readonly locations: readonly SalaryLocationSideResult[];
  readonly scope: Scope;
  readonly show: boolean;
}) {
  if (!show) return null;
  const groups = locations.map((location) => ({
    label: `Location ${location.side} (${location.stateCode})`,
    components: componentsFor(location, scope),
  })).filter((group) => group.components.length > 0);

  return (
    <FinanceCoveragePopover compact aria-label={`Partial estimate: ${scope.replace("-", " ")} coverage`} title="Partial estimate - missing components">
      <p>{IMPACT[scope]}</p>
      {groups.map((group) => (
        <div key={group.label}>
          <strong>{group.label}</strong>
          <ul>{group.components.map((component) => <li key={component}>{component}</li>)}</ul>
        </div>
      ))}
    </FinanceCoveragePopover>
  );
}
