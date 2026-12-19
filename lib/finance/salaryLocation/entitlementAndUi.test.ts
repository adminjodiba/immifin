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

    // AGENTS.md §15: Close X link to /calculators with exact aria-label
    assert.match(calcSource, /href="\/calculators"/);
    assert.match(calcSource, /aria-label="Close and return to calculators"/);
    assert.match(calcSource, /h-9 w-9/);

    // DS 2.0 canonical classes & Annual/Monthly toggle & Power Intelligence placement
    assert.match(workspacePage, /ds2-finance-calculator-page/);
    assert.match(calcSource, /className="btn-primary"/);
    assert.match(calcSource, /Annual/);
    assert.match(calcSource, /Monthly/);
    assert.match(calcSource, /Coming soon — IMMIFIN Intelligence\./);
    assert.match(calcSource, /0\.35%\/yr homeowners insurance/);

    // Sidebar link activation
    assert.match(sidebarSource, /href: "\/finance\/salary-location-comparison"/);
  });
});
