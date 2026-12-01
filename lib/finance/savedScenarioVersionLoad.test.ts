import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import {
  compareTaxRulesetProvenance,
  formatTaxRulesetVersionLabel,
} from "@/lib/finance/rulesetVersioning";
import {
  inspectSavedScenarioForLoad,
  type SavedScenario,
  type TakeHomePaySavingsScenarioInput,
} from "@/lib/finance/savedScenarios";
import { resolveSavedScenarioHistoricalRulesetWithResolver } from "@/lib/finance/savedScenarioService";
import { calculateTakeHomePay } from "@/lib/finance/takeHomePay/calculate";
import {
  TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
  TAX_YEAR_2026_RULESET,
} from "@/lib/finance/takeHomePay/rulesets/taxYear2026";
import type { TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";

const alaskaInput: TakeHomePaySavingsScenarioInput = {
  taxYear: 2026,
  filingStatus: "single",
  stateCode: "AK",
  earner1AnnualW2IncomeCents: 12_000_000,
  earner2AnnualW2IncomeCents: null,
  monthlyHousingCents: 220_000,
  monthlyLivingExpensesCents: 110_000,
  expenseBreakdownCents: {
    food: 45_000,
    transportation: 20_000,
    utilities: 15_000,
    childcare: 0,
    healthcare: 20_000,
    other: 10_000,
  },
};

const alaskaLegacy2026v1: SavedScenario = {
  id: "a746ca9c-65e5-4cc5-ba34-b43ac85d332b",
  name: "Alaska",
  createdAt: "2026-11-28T12:00:00.000Z",
  taxRulesetId: null,
  input: alaskaInput,
  calculation: {
    schemaVersion: 1,
    engineVersion: "finance-calculation-engine-v1",
    rulesetId: TAX_YEAR_2026_RULESET.id,
    rulesetVersion: TAX_YEAR_2026_RULESET.version,
    taxYear: 2026,
  },
};

describe("Version-Aware Saved Scenario Load — Customer Labels, Inspection, Historical Verification & Reproducibility", () => {
  it("formats customer-friendly tax year and version labels without exposing technical ruleset IDs or UUIDs", () => {
    const v1Label = formatTaxRulesetVersionLabel(2026, "2026.1");
    const v2Label = formatTaxRulesetVersionLabel(2026, "2026.2");
    assert.equal(v1Label, "Tax Year 2026 · Version 2026.1");
    assert.equal(v2Label, "Tax Year 2026 · Version 2026.2");
    assert.equal(formatTaxRulesetVersionLabel(2027, "v2027.1"), "Tax Year 2027 · Version 2027.1");
    assert.equal(v1Label.includes("us-federal-w2"), false);
    assert.equal(v2Label.includes("dependent-credits"), false);
  });

  it("loads directly without a popup when saved tax year and ruleset version match the active ruleset", () => {
    const matchingScenario: SavedScenario = {
      ...alaskaLegacy2026v1,
      name: "Alaska Current",
      calculation: {
        schemaVersion: 1,
        engineVersion: "finance-calculation-engine-v1",
        rulesetId: TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET.id,
        rulesetVersion: TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET.version,
        taxYear: 2026,
      },
    };
    const inspected = inspectSavedScenarioForLoad(
      matchingScenario,
      TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
    );
    assert.equal(inspected.status, "match");
    if (inspected.status !== "match") return;
    assert.equal(inspected.activeTaxYear, 2026);
    assert.equal(inspected.activeVersion, "2026.2");
    assert.equal(inspected.input.stateCode, "AK");
  });

  it("detects within-year ruleset revision (Alaska 2026.1 vs active 2026.2) without mutating the original scenario", () => {
    const snapshot = structuredClone(alaskaLegacy2026v1);
    const inspected = inspectSavedScenarioForLoad(
      alaskaLegacy2026v1,
      TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
    );
    assert.equal(inspected.status, "mismatch");
    if (inspected.status !== "mismatch") return;
    assert.equal(inspected.mismatchReason, "ruleset_updated");
    assert.equal(inspected.originalTaxYear, 2026);
    assert.equal(inspected.originalVersion, "2026.1");
    assert.equal(inspected.latestTaxYear, 2026);
    assert.equal(inspected.latestVersion, "2026.2");
    assert.equal(inspected.latestRecalculation.available, true);
    assert.deepEqual(alaskaLegacy2026v1, snapshot);
  });

  it("detects cross-year tax-year changes (2025.1 vs active 2026.2) without silently altering originalInput.taxYear", () => {
    const scenario2025: SavedScenario = {
      ...alaskaLegacy2026v1,
      name: "Prior Year Alaska",
      input: { ...alaskaInput, taxYear: 2025 },
      calculation: {
        schemaVersion: 1,
        engineVersion: "finance-calculation-engine-v1",
        rulesetId: "us-federal-w2-2025-v1",
        rulesetVersion: "2025.1",
        taxYear: 2025,
      },
    };
    const comparison = compareTaxRulesetProvenance(
      { taxYear: 2025, rulesetId: "us-federal-w2-2025-v1", rulesetVersion: "2025.1" },
      {
        taxYear: 2026,
        rulesetId: TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET.id,
        rulesetVersion: TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET.version,
      },
    );
    assert.equal(comparison.matches, false);
    if (!comparison.matches) assert.equal(comparison.reason, "tax_year_changed");

    const inspected = inspectSavedScenarioForLoad(
      scenario2025,
      TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
    );
    assert.equal(inspected.status, "mismatch");
    if (inspected.status !== "mismatch") return;
    assert.equal(inspected.mismatchReason, "tax_year_changed");
    assert.equal(inspected.originalInput.taxYear, 2025);
    assert.equal(inspected.originalTaxYear, 2025);
    assert.equal(inspected.latestTaxYear, 2026);
    assert.equal(inspected.latestRecalculation.available, true);
    if (inspected.latestRecalculation.available) {
      assert.equal(inspected.latestRecalculation.input.taxYear, 2026);
    }
  });

  it("verifies and resolves exact historical 2026.1 ruleset for legacy unbound Alaska scenario", async () => {
    const resolved = await resolveSavedScenarioHistoricalRulesetWithResolver(
      alaskaLegacy2026v1,
      async () => {
        throw new Error("DB bound resolver must not be called for legacy unbound scenarios");
      },
    );
    assert.equal(resolved.available, true);
    if (!resolved.available) return;
    assert.equal(resolved.ruleset.id, "us-federal-w2-2026-v1");
    assert.equal(resolved.ruleset.version, "2026.1");
  });

  it("verifies and resolves exact historical ruleset for database-bound scenarios via bound resolver", async () => {
    const boundScenario: SavedScenario = {
      ...alaskaLegacy2026v1,
      id: "ec4a59c3-c2b7-4efc-83a3-aa80056a9699",
      name: "Baseline 2026",
      taxRulesetId: "11111111-2222-3333-4444-555555555555",
      input: { ...alaskaInput, stateCode: "TX" },
    };
    let resolverCalled = false;
    const resolved = await resolveSavedScenarioHistoricalRulesetWithResolver(
      boundScenario,
      async () => {
        resolverCalled = true;
        return TAX_YEAR_2026_RULESET;
      },
    );
    assert.equal(resolverCalled, true);
    assert.equal(resolved.available, true);
    if (!resolved.available) return;
    assert.equal(resolved.ruleset.version, "2026.1");
  });

  it("fails closed with a customer-friendly explanation (no internal IDs or UUIDs) when historical ruleset is unavailable or unverified", async () => {
    const boundMissing: SavedScenario = {
      ...alaskaLegacy2026v1,
      taxRulesetId: "99999999-8888-7777-6666-555555555555",
    };
    const dbFailure = await resolveSavedScenarioHistoricalRulesetWithResolver(
      boundMissing,
      async () => {
        throw new Error("SHA-256 mismatch on 99999999-8888-7777-6666-555555555555");
      },
    );
    assert.equal(dbFailure.available, false);
    if (!dbFailure.available) {
      assert.match(dbFailure.unavailableReason, /unavailable or could not be verified/i);
      assert.equal(dbFailure.unavailableReason.includes("99999999-8888"), false);
      assert.equal(dbFailure.unavailableReason.includes("us-federal-w2"), false);
    }

    const legacyUnknown: SavedScenario = {
      ...alaskaLegacy2026v1,
      taxRulesetId: null,
      calculation: {
        ...alaskaLegacy2026v1.calculation,
        rulesetId: "us-federal-w2-2025-v1",
        rulesetVersion: "2025.1",
        taxYear: 2025,
      },
      input: { ...alaskaInput, taxYear: 2025 },
    };
    const legacyMissing = await resolveSavedScenarioHistoricalRulesetWithResolver(
      legacyUnknown,
      async () => null,
    );
    assert.equal(legacyMissing.available, false);
    if (!legacyMissing.available) {
      assert.equal(legacyMissing.unavailableReason.includes("us-federal-w2-2025-v1"), false);
    }

    const inconsistentYear: SavedScenario = {
      ...alaskaLegacy2026v1,
      calculation: { ...alaskaLegacy2026v1.calculation, taxYear: 2025 },
    };
    const inconsistent = await resolveSavedScenarioHistoricalRulesetWithResolver(
      inconsistentYear,
      async () => TAX_YEAR_2026_RULESET,
    );
    assert.equal(inconsistent.available, false);
    if (!inconsistent.available) {
      assert.match(inconsistent.unavailableReason, /tax year metadata is inconsistent/i);
    }
  });

  it("never mixes 2026.2 dependent-credit parameters into 2026.1 historical calculations and reproduces historical results deterministically", () => {
    const familyInput = {
      taxYear: 2026,
      filingStatus: "marriedFilingJointly" as const,
      stateCode: "AK",
      earner1AnnualW2IncomeCents: 18_000_000 as MoneyCents,
      earner2AnnualW2IncomeCents: 18_000_000 as MoneyCents,
      monthlyHousingCents: 400_000 as MoneyCents,
      qualifyingChildrenUnder17: 2,
      otherQualifyingDependents: 0,
      dependentCreditEligibility: "CONFIRMED_ELIGIBLE" as const,
    };

    const historicalCalc = calculateTakeHomePay(familyInput, {
      rulesetOverride: TAX_YEAR_2026_RULESET,
    });
    const latestCalc = calculateTakeHomePay(familyInput, {
      rulesetOverride: TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
    });

    assert.equal(historicalCalc.status, "ok");
    assert.equal(latestCalc.status, "ok");
    if (historicalCalc.status !== "ok" || latestCalc.status !== "ok") return;

    // 2026.1 predated dependent-credit parameters and must NOT silently apply 2026.2's $4,400 credit
    assert.equal(historicalCalc.metadata.ruleset.version, "2026.1");
    assert.equal(historicalCalc.value.appliedFederalTaxCreditsCents, 0);
    assert.equal(historicalCalc.value.federalDependentCreditsAvailability, "UNAVAILABLE");
    assert.equal(
      historicalCalc.value.federalIncomeTaxCents,
      historicalCalc.value.federalIncomeTaxBeforeCreditsCents,
    );

    // 2026.2 applies its explicit $2,200 x 2 = $4,400 child tax credit
    assert.equal(latestCalc.metadata.ruleset.version, "2026.2");
    assert.equal(latestCalc.value.appliedFederalTaxCreditsCents, 440_000);
    assert.equal(latestCalc.value.federalDependentCreditsAvailability, "CALCULATED");
    assert.equal(
      latestCalc.value.federalIncomeTaxCents,
      latestCalc.value.federalIncomeTaxBeforeCreditsCents - 440_000,
    );

    // Historical ruleset reproducibility: repeated evaluation produces bit-identical output
    const historicalRepeat = calculateTakeHomePay(familyInput, {
      rulesetOverride: TAX_YEAR_2026_RULESET,
    });
    assert.deepEqual(historicalRepeat, historicalCalc);

    // Custom historical ruleset with distinct standard deduction never leaks current 2026.2 deduction
    const customHistorical: TakeHomeTaxRuleset = {
      ...TAX_YEAR_2026_RULESET,
      id: "us-federal-w2-2026-historical-test",
      version: "2026.0.5",
      provenance: {
        rulesetId: "us-federal-w2-2026-historical-test",
        version: "2026.0.5",
        source: "Synthetic historical test ruleset",
      },
      standardDeductionByStatus: {
        ...TAX_YEAR_2026_RULESET.standardDeductionByStatus,
        single: 2_000_000 as MoneyCents,
      },
    };
    const customRes = calculateTakeHomePay(
      {
        taxYear: 2026,
        filingStatus: "single",
        stateCode: "AK",
        earner1AnnualW2IncomeCents: 12_000_000 as MoneyCents,
      },
      { rulesetOverride: customHistorical },
    );
    assert.equal(customRes.status, "ok");
    if (customRes.status === "ok") {
      assert.equal(customRes.value.taxableIncomeCents, 10_000_000);
      assert.equal(customRes.metadata.ruleset.version, "2026.0.5");
    }
  });
});
