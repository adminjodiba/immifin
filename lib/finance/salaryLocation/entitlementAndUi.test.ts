import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseSalaryLocationComparisonInput } from "@/lib/finance/salaryLocation/validation";
import {
  canAccessFinanceSalaryLocationDetails,
  canAccessFinanceSalaryLocationScenarios,
} from "@/lib/subscription/capabilities";
import { isMutatingSupabaseRpc } from "@/lib/platform/writeFreeze";

describe("Calculator #3 — Entitlements, Write-Freeze & DS 2.0 UI Contracts (FIN-CALC-03)", () => {
  it("enforces Pro/Power capabilities for Salary & Location details and saved scenarios", () => {
    assert.equal(canAccessFinanceSalaryLocationDetails("free"), false);
    assert.equal(canAccessFinanceSalaryLocationDetails("pro"), true);
    assert.equal(canAccessFinanceSalaryLocationDetails("power"), true);

    assert.equal(canAccessFinanceSalaryLocationScenarios("free"), false);
    assert.equal(canAccessFinanceSalaryLocationScenarios("pro"), true);
    assert.equal(canAccessFinanceSalaryLocationScenarios("power"), true);
  });

  it("rejects Pro-only fields (spouse income, county/ZIP, housing modes, expense overrides) when allowProFields=false", () => {
    const base = {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      locationA: { stateCode: "TX", primaryAnnualW2Cents: 12_000_000 },
      locationB: { stateCode: "CA", primaryAnnualW2Cents: 15_000_000 },
    };

    // Valid Free/Public request passes
    const parsed = parseSalaryLocationComparisonInput(base, false);
    assert.equal(parsed.locationA.stateCode, "TX");
    assert.equal(parsed.paidChildcareApplicable, false);

    // Spouse income rejected with 403
    assert.throws(
      () =>
        parseSalaryLocationComparisonInput(
          {
            ...base,
            locationA: { ...base.locationA, spouseAnnualW2Cents: 5_000_000 },
          },
          false,
        ),
      /Spouse income requires Pro or Power/i,
    );

    // County/ZIP rejected with 403
    assert.throws(
      () =>
        parseSalaryLocationComparisonInput(
          {
            ...base,
            locationA: { ...base.locationA, countyFips: "48201" },
          },
          false,
        ),
      /County, city, and ZIP location precision requires Pro or Power/i,
    );

    // Custom housing mode rejected with 403
    assert.throws(
      () =>
        parseSalaryLocationComparisonInput(
          {
            ...base,
            locationB: { ...base.locationB, housing: { mode: "owning_with_mortgage" } },
          },
          false,
        ),
      /Custom housing modes require Pro or Power/i,
    );

    // Custom expense overrides rejected with 403
    assert.throws(
      () =>
        parseSalaryLocationComparisonInput(
          {
            ...base,
            locationB: {
              ...base.locationB,
              expenseOverrides: { food: { mode: "ACTUAL", actualMonthlyCents: 80_000 } },
            },
          },
          false,
        ),
      /Custom expense overrides require Pro or Power/i,
    );
  });

  it("requires MFJ for spouse wages, two MFJ adults, and children for paid childcare", () => {
    const base = {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly",
      adults: 2,
      children: 1,
      locationA: { stateCode: "TX", primaryAnnualW2Cents: 18_000_000, spouseAnnualW2Cents: 5_000_000 },
      locationB: { stateCode: "CA", primaryAnnualW2Cents: 25_000_000 },
      paidChildcareApplicable: true,
    };
    assert.equal(parseSalaryLocationComparisonInput(base, true).adults, 2);
    assert.throws(() => parseSalaryLocationComparisonInput({ ...base, filingStatus: "single" }, true), /Spouse income requires Married Filing Jointly/);
    assert.throws(() => parseSalaryLocationComparisonInput({ ...base, adults: 1 }, true), /Household adults/);
    assert.throws(() => parseSalaryLocationComparisonInput({ ...base, adults: 2.5 }, true), /Household adults/);
    assert.throws(() => parseSalaryLocationComparisonInput({ ...base, children: 13 }, true), /Household children/);
    assert.throws(() => parseSalaryLocationComparisonInput({ ...base, children: 0 }, true), /Paid childcare requires at least one child/);
    assert.throws(() => parseSalaryLocationComparisonInput({ ...base, paidChildcareApplicable: "true" }, true), /must be a boolean/);
  });

  it("registers all 3 new COL mutating RPCs in write-freeze protection", () => {
    assert.equal(isMutatingSupabaseRpc("import_finance_col_dataset"), true);
    assert.equal(isMutatingSupabaseRpc("import_finance_col_batch"), true);
    assert.equal(isMutatingSupabaseRpc("publish_finance_col_dataset"), true);
  });

  it("verifies DS 2.0 UI and calculator navigation contracts on Calculator #3", () => {
    const calcSource = fs.readFileSync(
      path.join(process.cwd(), "components/finance/SalaryLocationComparisonCalculator.tsx"),
      "utf8",
    );
    const workspacePage = fs.readFileSync(
      path.join(process.cwd(), "app/finance/salary-location-comparison/page.tsx"),
      "utf8",
    );
    const sidebarSource = fs.readFileSync(
      path.join(process.cwd(), "components/finance/FinanceSidebar.tsx"),
      "utf8",
    );
    const savedScenariosSource = fs.readFileSync(
      path.join(process.cwd(), "components/finance/SalaryLocationSavedScenarios.tsx"),
      "utf8",
    );
    const globalStyles = fs.readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");

    // Founder UAT decision: top-right close X button removed on Calculator #3; Reset All permanently beside Compare
    assert.doesNotMatch(calcSource, /aria-label="Close and return to calculators"/);
    assert.match(calcSource, /Reset All/);
    assert.match(calcSource, /function handleResetAll\(\)/);

    // DS 2.0 canonical classes & Annual/Monthly toggle & Power Intelligence placement
    assert.match(workspacePage, /ds2-finance-calculator-page/);
    assert.match(calcSource, /className="btn-primary"/);
    assert.match(calcSource, /disabled=\{filingStatus !== "marriedFilingJointly"\}/);
    assert.match(calcSource, /<SalaryLocationSavedScenarios/);
    assert.doesNotMatch(calcSource, /savedModalOpen/);
    assert.match(calcSource, /saveModalOpen && typeof document/);
    assert.match(savedScenariosSource, /className="finance-fidelity-scenarios w-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm"/);
    assert.match(savedScenariosSource, /<table[\s\S]*table-fixed border-collapse/);
    assert.match(savedScenariosSource, /<colgroup>/);
    for (const heading of ["Scenario Name", "Comparison", "Filing Status", "Last Updated", "Actions"]) {
      assert.ok(savedScenariosSource.includes(`>${heading}</th>`), `missing saved scenario column ${heading}`);
    }
    assert.match(savedScenariosSource, /if \(ordered\.length === 0\) \{\s*return null;\s*\}/);
    assert.match(savedScenariosSource, /\$\{ordered\.length\} of \$\{limit\} saved/);
    assert.match(savedScenariosSource, /finance-scenario-action-load/);
    assert.match(savedScenariosSource, /finance-scenario-action-rename/);
    assert.match(savedScenariosSource, /finance-scenario-action-delete/);
    assert.match(calcSource, /className=\{deleteDialogStyles.overlay\}/);
    assert.match(calcSource, /finance-calc-reset btn-secondary/);
    assert.match(calcSource, /SalaryLocationCoveragePopover/);
    assert.doesNotMatch(calcSource, /aria-label="Missing components"/);
    assert.match(calcSource, /Annual/);
    assert.match(calcSource, /Monthly/);
    assert.match(calcSource, /Coming soon — IMMIFIN Intelligence\./);
    assert.match(calcSource, /0\.35%\/yr homeowners insurance/);

    // Sidebar link activation
    assert.match(sidebarSource, /href: "\/finance\/salary-location-comparison"/);
  });
});
