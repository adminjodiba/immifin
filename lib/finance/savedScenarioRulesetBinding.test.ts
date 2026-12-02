import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  validateSavedScenarioForActiveLoad,
  validateTakeHomePaySavingsScenarioInput,
  type BoundTaxRulesetForScenario,
} from "@/lib/finance/savedScenarios";
import { calculateSavedScenarioComparison } from "@/lib/finance/takeHomePay/comparison";
import { calculateTakeHomePay } from "@/lib/finance/takeHomePay/calculate";
import { TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET, TAX_YEAR_2026_RULESET } from "@/lib/finance/takeHomePay/rulesets/taxYear2026";
import type { TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";

const migration029 = readFileSync(
  join(process.cwd(), "supabase", "migrations", "20261130090000_029_saved_scenario_tax_ruleset_binding.sql"),
  "utf8",
);
const serviceSource = readFileSync(
  join(process.cwd(), "lib", "finance", "savedScenarioService.ts"),
  "utf8",
);
const scenariosRouteSource = readFileSync(
  join(process.cwd(), "app", "api", "finance", "take-home-pay-savings", "scenarios", "route.ts"),
  "utf8",
);
const comparisonRouteSource = readFileSync(
  join(process.cwd(), "app", "api", "finance", "take-home-pay-savings", "comparison", "route.ts"),
  "utf8",
);
const savedScenariosComponentSource = readFileSync(
  join(process.cwd(), "components", "finance", "TakeHomePaySavedScenarios.tsx"),
  "utf8",
);

const sampleInput = {
  taxYear: 2026,
  filingStatus: "single" as const,
  stateCode: "TX",
  earner1AnnualW2IncomeCents: 12_000_000,
  earner2AnnualW2IncomeCents: null,
  monthlyHousingCents: 250_000,
  monthlyLivingExpensesCents: 100_000,
  expenseBreakdownCents: { food: 40_000, transportation: 20_000, utilities: 10_000, childcare: 0, healthcare: 20_000, other: 10_000 },
};

describe("FIN-01-ARCH-001 — Fail-Closed Saved Scenario Immutable Tax Ruleset Version Binding", () => {
  it("enforces immutable tax_ruleset_id, published status, SHA-256 check, and preserves existing rows in migration 029", () => {
    assert.match(migration029, /prevent_calculator_saved_scenario_tax_ruleset_change/);
    assert.match(migration029, /old\.tax_ruleset_id is not null and new\.tax_ruleset_id is distinct from old\.tax_ruleset_id/);
    assert.match(migration029, /CALCULATOR_SAVED_SCENARIO_TAX_RULESET_IMMUTABLE/);
    assert.match(migration029, /p_tax_ruleset_id uuid/);
    assert.match(migration029, /CALCULATOR_SAVED_SCENARIO_RULESET_NOT_FOUND/);
    assert.match(migration029, /CALCULATOR_SAVED_SCENARIO_RULESET_NOT_PUBLISHED/);
    assert.match(migration029, /CALCULATOR_SAVED_SCENARIO_RULESET_MISMATCH/);
    assert.match(migration029, /rulesetCanonicalSha256/);
    assert.match(migration029, /grant execute on function public\.create_calculator_saved_scenario\(uuid, text, text, jsonb, jsonb, integer, uuid\) to service_role;/);
    assert.match(migration029, /revoke execute on function public\.create_calculator_saved_scenario\(uuid, text, text, jsonb, jsonb, integer, uuid\) from authenticated;/);
    // Preserve existing legacy rows: migration 029 must never enforce NOT NULL or delete/mutate existing rows
    assert.equal(/set not null/i.test(migration029), false, "Migration 029 must preserve existing unbound rows");
    assert.equal(/delete from public\.calculator_saved_scenarios/i.test(migration029), false);
  });

  it("wires savedScenarioService, API routes, and Saved Scenarios UI fail-closed", () => {
    assert.match(serviceSource, /id,logical_scenario_id,revision_number,name,input,calculation,created_at,updated_at,tax_ruleset_id/);
    assert.match(serviceSource, /id,name,input,calculation,created_at,updated_at,tax_ruleset_id/);
    assert.match(serviceSource, /p_tax_ruleset_id: input\.taxRulesetId/);
    assert.match(serviceSource, /resolveActivePublishedTaxRulesetForScenario/);
    assert.match(serviceSource, /resolveSavedScenarioBoundRuleset/);
    assert.match(serviceSource, /Refusing to recalculate under a different ruleset/);
    assert.match(serviceSource, /historical\.canonicalRulesetId !== scenario\.calculation\.rulesetId/);
    assert.match(serviceSource, /historical\.canonicalSha256 !== scenario\.calculation\.rulesetCanonicalSha256/);
    assert.match(scenariosRouteSource, /resolveActivePublishedTaxRulesetForScenario/);
    assert.match(scenariosRouteSource, /taxRulesetId: scenario\.taxRulesetId/);
    assert.match(comparisonRouteSource, /resolveSavedScenarioBoundRuleset/);
    assert.match(savedScenariosComponentSource, /inspectSavedScenarioForLoad\(scenario/);
  });

  it("binds published ruleset database ID, version, and SHA-256 during scenario validation", () => {
    const custom2026Ruleset: TakeHomeTaxRuleset = {
      ...TAX_YEAR_2026_RULESET,
      id: "us-federal-w2-2026-published-v2",
      version: "2026.2.0",
      provenance: {
        rulesetId: "us-federal-w2-2026-published-v2",
        version: "2026.2.0",
        source: "Published canonical 2026 v2 ruleset",
      },
    };
    const bound: BoundTaxRulesetForScenario = {
      databaseId: "11111111-2222-3333-4444-555555555555",
      ruleset: custom2026Ruleset,
      canonicalSha256: "a".repeat(64),
    };

    const validated = validateTakeHomePaySavingsScenarioInput(sampleInput, bound);
    assert.equal(validated.ok, true);
    if (!validated.ok) return;
    assert.equal(validated.taxRulesetId, bound.databaseId);
    assert.equal(validated.calculation.rulesetId, "us-federal-w2-2026-published-v2");
    assert.equal(validated.calculation.rulesetVersion, "2026.2.0");
    assert.equal(validated.calculation.taxYear, 2026);
    assert.equal(validated.calculation.rulesetCanonicalSha256, "a".repeat(64));
  });

  it("fails closed when a bound ruleset tax year does not match the scenario tax year", () => {
    const ruleset2027: TakeHomeTaxRuleset = {
      ...TAX_YEAR_2026_RULESET,
      year: 2027,
      id: "us-federal-w2-2027-v1",
      version: "2027.1.0",
      provenance: { rulesetId: "us-federal-w2-2027-v1", version: "2027.1.0", source: "Synthetic 2027" },
    };
    const calc = calculateTakeHomePay(
      {
        taxYear: 2026,
        filingStatus: "single",
        stateCode: "TX",
        earner1AnnualW2IncomeCents: 12_000_000 as MoneyCents,
      },
      { rulesetOverride: ruleset2027 },
    );
    assert.equal(calc.status, "unsupported");
  });

  it("recalculates compared saved scenarios against their bound historical ruleset versions", () => {
    const historical2026: TakeHomeTaxRuleset = {
      ...TAX_YEAR_2026_RULESET,
      id: "us-federal-w2-2026-historical",
      version: "2026.0.9",
      provenance: { rulesetId: "us-federal-w2-2026-historical", version: "2026.0.9", source: "Historical 2026" },
      standardDeductionByStatus: {
        ...TAX_YEAR_2026_RULESET.standardDeductionByStatus,
        single: 2_000_000 as MoneyCents,
      },
    };
    const comparison = calculateSavedScenarioComparison(
      [
        {
          id: "s1",
          name: "Bound Historical",
          input: sampleInput,
          taxRulesetId: "11111111-2222-3333-4444-555555555555",
          calculation: { rulesetId: "us-federal-w2-2026-historical", rulesetVersion: "2026.0.9", taxYear: 2026 },
        },
        {
          id: "s2",
          name: "Existing Legacy Unbound",
          input: sampleInput,
          taxRulesetId: null,
          calculation: { rulesetId: TAX_YEAR_2026_RULESET.id, rulesetVersion: TAX_YEAR_2026_RULESET.version, taxYear: 2026 },
        },
      ],
      new Map([["s1", historical2026]]),
    );

    const [boundSide, currentSide] = comparison.scenarios;
    assert.equal(boundSide.taxRulesetId, "11111111-2222-3333-4444-555555555555");
    assert.equal(boundSide.rulesetVersion, "2026.0.9");
    assert.equal(currentSide.taxRulesetId, null);
    assert.equal(currentSide.rulesetVersion, TAX_YEAR_2026_RULESET.version);
    assert.notEqual(
      boundSide.result.federalIncomeTaxCents,
      currentSide.result.federalIncomeTaxCents,
      "Historical bound ruleset must produce its own pinned calculation rather than silently using the newer ruleset",
    );
  });

  it("fails closed when a bound scenario's historical ruleset is missing from comparison map", () => {
    assert.throws(
      () =>
        calculateSavedScenarioComparison(
          [
            {
              id: "s1",
              name: "Bound Historical Missing",
              input: sampleInput,
              taxRulesetId: "11111111-2222-3333-4444-555555555555",
              calculation: { rulesetId: "us-federal-w2-2026-historical", rulesetVersion: "2026.0.9" },
            },
            {
              id: "s2",
              name: "Existing Legacy",
              input: sampleInput,
              taxRulesetId: null,
              calculation: { rulesetId: TAX_YEAR_2026_RULESET.id, rulesetVersion: TAX_YEAR_2026_RULESET.version },
            },
          ],
          new Map(), // missing s1!
        ),
      /Refusing to recalculate under a different ruleset/,
    );
  });

  it("fails closed when an unbound legacy scenario was saved under a different ruleset version", () => {
    assert.throws(
      () =>
        calculateSavedScenarioComparison([
          {
            id: "s1",
            name: "Legacy Older Version",
            input: sampleInput,
            taxRulesetId: null,
            calculation: { rulesetId: TAX_YEAR_2026_RULESET.id, rulesetVersion: "2026.0-stale" },
          },
          {
            id: "s2",
            name: "Current",
            input: sampleInput,
            taxRulesetId: null,
            calculation: { rulesetId: TAX_YEAR_2026_RULESET.id, rulesetVersion: TAX_YEAR_2026_RULESET.version },
          },
        ]),
      /Refusing to silently recalculate under a different ruleset/,
    );
  });

  it("prevents loading a historical scenario from a different ruleset into the active calculator while preserving matching 2026 scenarios", () => {
    const matching = validateSavedScenarioForActiveLoad({
      name: "Current 2026",
      input: sampleInput,
      calculation: {
        schemaVersion: 1,
        engineVersion: "finance-calculation-engine-v1",
        rulesetId: TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET.id,
        rulesetVersion: TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET.version,
        taxYear: 2026,
      },
    });
    assert.equal(matching.ok, true);

    const mismatched = validateSavedScenarioForActiveLoad({
      name: "Historical Prior Ruleset",
      input: sampleInput,
      calculation: {
        schemaVersion: 1,
        engineVersion: "finance-calculation-engine-v1",
        rulesetId: TAX_YEAR_2026_RULESET.id,
        rulesetVersion: TAX_YEAR_2026_RULESET.version,
        taxYear: 2026,
      },
    });
    assert.equal(mismatched.ok, false);
    if (!mismatched.ok) {
      assert.match(mismatched.error, /cannot silently recalculate under/);
    }
  });
});
