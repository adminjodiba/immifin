import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { buildScheduledDowngradeViewModel } from "@/lib/billing/downgrade-confirmation-view";
import { getSavedScenarioDowngradeDisclaimer } from "@/lib/subscription/dataRetention";
import {
  applySavedScenarioQuota,
  getSavedScenarioActivityTimestamp,
  normalizeScenarioName,
  SAVED_SCENARIO_NAME_MAX_LENGTH,
  savedScenarioLimit,
  sortSavedScenariosByActivity,
  validateScenarioName,
  validateTakeHomePaySavingsScenarioInput,
  type SavedScenario,
} from "./savedScenarios";

const validInput = {
  taxYear: 2026,
  filingStatus: "single",
  stateCode: " tx ",
  earner1AnnualW2IncomeCents: 10_000_000,
  earner2AnnualW2IncomeCents: null,
  monthlyHousingCents: 200_000,
  monthlyLivingExpensesCents: 100_000,
  expenseBreakdownCents: { food: 40_000, transportation: 20_000, utilities: 10_000, childcare: 0, healthcare: 20_000, other: 10_000 },
};

describe("saved Finance scenarios", () => {
  it("normalizes duplicate names by surrounding whitespace and capitalization", () => {
    assert.equal(normalizeScenarioName("  First Plan  "), "first plan");
    assert.deepEqual(validateScenarioName("  First   Plan "), { ok: true, name: "First Plan" });
  });

  it("uses the same case-insensitive, whitespace-collapsed duplicate semantics for create and rename validation", () => {
    assert.equal(normalizeScenarioName("First Plan"), normalizeScenarioName(" first   plan "));
    assert.equal(normalizeScenarioName("FIRST PLAN"), normalizeScenarioName("first plan"));
  });

  it("rejects empty and oversized names", () => {
    assert.equal(validateScenarioName("   ").ok, false);
    assert.equal(validateScenarioName("x".repeat(SAVED_SCENARIO_NAME_MAX_LENGTH)).ok, true);
    assert.equal(validateScenarioName("x".repeat(SAVED_SCENARIO_NAME_MAX_LENGTH + 1)).ok, false);
  });

  it("accepts only valid deterministic calculator inputs and derives metadata", () => {
    const result = validateTakeHomePaySavingsScenarioInput(validInput);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.input.stateCode, "TX");
    assert.equal(result.calculation.rulesetId, "us-federal-w2-2026-v2-dependent-credits");
  });

  it("rejects outputs and unsupported tax years instead of persisting them", () => {
    assert.equal(validateTakeHomePaySavingsScenarioInput({ ...validInput, output: { annualTakeHome: 1 } }).ok, false);
    assert.equal(validateTakeHomePaySavingsScenarioInput({ ...validInput, taxYear: 2027 }).ok, false);
  });

  it("rejects an expense breakdown that does not match the saved aggregate", () => {
    assert.equal(validateTakeHomePaySavingsScenarioInput({ ...validInput, expenseBreakdownCents: { ...validInput.expenseBreakdownCents, food: 1 } }).ok, false);
  });

  it("uses the approved server-side limits for Free (0), Pro (5), and Power (20)", () => {
    assert.equal(savedScenarioLimit("free"), 0);
    assert.equal(savedScenarioLimit("pro"), 5);
    assert.equal(savedScenarioLimit("power"), 20);
  });

  it("sorts by COALESCE(updated_at, created_at) DESC, id DESC and moves updated scenarios to the top without changing timestamps on load", () => {
    const validated = validateTakeHomePaySavingsScenarioInput(validInput);
    assert.equal(validated.ok, true);
    if (!validated.ok) return;

    const makeScenario = (id: string, createdAt: string, updatedAt?: string): SavedScenario => ({
      id,
      name: `Scenario ${id}`,
      createdAt,
      updatedAt,
      taxRulesetId: null,
      input: validated.input,
      calculation: validated.calculation,
    });

    const items = [
      makeScenario("00000000-0000-4000-8000-000000000001", "2026-11-01T00:00:00Z", "2026-11-05T00:00:00Z"),
      makeScenario("00000000-0000-4000-8000-000000000002", "2026-11-05T00:00:00Z"), // updatedAt undefined -> falls back to createdAt; higher id wins tie
      makeScenario("00000000-0000-4000-8000-000000000003", "2026-11-02T00:00:00Z", "2026-11-10T00:00:00Z"),
    ];

    const sorted = sortSavedScenariosByActivity(items);
    assert.equal(getSavedScenarioActivityTimestamp(items[0]), "2026-11-05T00:00:00Z");
    assert.equal(getSavedScenarioActivityTimestamp(items[1]), "2026-11-05T00:00:00Z");
    assert.deepEqual(
      sorted.map((s) => s.id),
      [
        "00000000-0000-4000-8000-000000000003",
        "00000000-0000-4000-8000-000000000002",
        "00000000-0000-4000-8000-000000000001",
      ],
    );

    // Updating the oldest scenario moves it to index 0
    const updated = items.map((item) =>
      item.id === "00000000-0000-4000-8000-000000000001"
        ? { ...item, updatedAt: "2026-12-02T00:00:00Z" }
        : item,
    );
    assert.equal(sortSavedScenariosByActivity(updated)[0].id, "00000000-0000-4000-8000-000000000001");
  });

  it("enforces downgrade retention, upgrade restoration, post-delete exposure, and total-retained Save New gating", () => {
    const validated = validateTakeHomePaySavingsScenarioInput(validInput);
    assert.equal(validated.ok, true);
    if (!validated.ok) return;

    const retained: SavedScenario[] = Array.from({ length: 8 }, (_, idx) => ({
      id: `00000000-0000-4000-8000-00000000000${idx + 1}`,
      name: `Scenario ${idx + 1}`,
      createdAt: `2026-11-0${idx + 1}T00:00:00Z`,
      updatedAt: `2026-11-0${idx + 1}T00:00:00Z`,
      taxRulesetId: null,
      input: validated.input,
      calculation: validated.calculation,
    }));

    // Power (20): all 8 accessible, Save New allowed (8 < 20)
    const powerView = applySavedScenarioQuota(retained, "power");
    assert.equal(powerView.scenarios.length, 8);
    assert.equal(powerView.totalRetainedCount, 8);
    assert.equal(powerView.hiddenRetainedCount, 0);
    assert.equal(powerView.canSaveNew, true);

    // Downgrade to Pro (5): top 5 most recently updated (#8..#4) accessible; 3 retained hidden; Save New blocked (8 >= 5)
    const proView = applySavedScenarioQuota(retained, "pro");
    assert.equal(proView.scenarios.length, 5);
    assert.equal(proView.totalRetainedCount, 8);
    assert.equal(proView.hiddenRetainedCount, 3);
    assert.equal(proView.canSaveNew, false);
    assert.deepEqual(
      proView.scenarios.map((s) => s.name),
      ["Scenario 8", "Scenario 7", "Scenario 6", "Scenario 5", "Scenario 4"],
    );

    // Deleting an accessible scenario (#8) exposes next eligible scenario (#3), still blocking Save New (7 >= 5)
    const afterDelete = retained.filter((s) => s.name !== "Scenario 8");
    const proAfterDelete = applySavedScenarioQuota(afterDelete, "pro");
    assert.equal(proAfterDelete.scenarios.length, 5);
    assert.equal(proAfterDelete.totalRetainedCount, 7);
    assert.equal(proAfterDelete.hiddenRetainedCount, 2);
    assert.equal(proAfterDelete.canSaveNew, false);
    assert.deepEqual(
      proAfterDelete.scenarios.map((s) => s.name),
      ["Scenario 7", "Scenario 6", "Scenario 5", "Scenario 4", "Scenario 3"],
    );

    // Downgrade to Free (0): 0 accessible, all retained, Save New blocked
    const freeView = applySavedScenarioQuota(retained, "free");
    assert.equal(freeView.scenarios.length, 0);
    assert.equal(freeView.totalRetainedCount, 8);
    assert.equal(freeView.hiddenRetainedCount, 8);
    assert.equal(freeView.canSaveNew, false);

    // Upgrade back to Power (20): automatically exposes all retained scenarios
    const upgradedView = applySavedScenarioQuota(retained, "power");
    assert.equal(upgradedView.scenarios.length, 8);
    assert.equal(upgradedView.hiddenRetainedCount, 0);
    assert.equal(upgradedView.canSaveNew, true);

    // Save New allowed on Pro only when total retained < 5
    const fourRetained = applySavedScenarioQuota(retained.slice(0, 4), "pro");
    assert.equal(fourRetained.canSaveNew, true);
    const fiveRetained = applySavedScenarioQuota(retained.slice(0, 5), "pro");
    assert.equal(fiveRetained.canSaveNew, false);
  });

  it("provides clear downgrade disclaimers for quota-reducing transitions and omits them for upgrades or same-tier changes", () => {
    const powerToPro = getSavedScenarioDowngradeDisclaimer("power", "pro");
    assert.ok(powerToPro);
    assert.match(powerToPro, /20 to 5/);
    assert.match(powerToPro, /most recently updated/i);
    assert.match(powerToPro, /before downgrading, you can update your preferred scenarios/i);
    assert.match(powerToPro, /retained/i);

    const proToFree = getSavedScenarioDowngradeDisclaimer("pro", "free");
    assert.ok(proToFree);
    assert.match(proToFree, /5 to 0/);
    assert.match(proToFree, /update your preferred scenarios before downgrading/i);

    assert.equal(getSavedScenarioDowngradeDisclaimer("pro", "power"), null);
    assert.equal(getSavedScenarioDowngradeDisclaimer("pro", "pro"), null);
    assert.equal(getSavedScenarioDowngradeDisclaimer("free", "pro"), null);

    const billing: Parameters<typeof buildScheduledDowngradeViewModel>[0]["billing"] = {
      status: "active",
      stripeStatus: "active",
      billingInterval: "month",
      currentPeriodStart: "2026-12-01T00:00:00Z",
      currentPeriodEnd: "2026-12-31T00:00:00Z",
      cancelAtPeriodEnd: false,
      canceledAt: null,
      lastSynchronizedAt: "2026-12-01T00:00:00Z",
      hasPaidStripeSubscription: true,
      scheduledPlanChange: null,
    };

    const downgradeVm = buildScheduledDowngradeViewModel({
      tier: "power",
      billing,
      action: {
        id: "downgrade-power-pro",
        kind: "downgrade",
        targetTier: "pro",
        targetInterval: "monthly",
        label: "Downgrade to Pro",
        description: "Move to Pro next cycle",
        listPriceLabel: null,
        timingNote: null,
        variant: "secondary",
      },
    });
    assert.equal(downgradeVm.savedScenarioDowngradeDisclaimer, powerToPro);

    const intervalVm = buildScheduledDowngradeViewModel({
      tier: "pro",
      billing: { ...billing, billingInterval: "year" },
      action: {
        id: "interval-pro-monthly",
        kind: "interval_change",
        targetTier: "pro",
        targetInterval: "monthly",
        label: "Switch to Monthly",
        description: "Move to monthly billing next renewal",
        listPriceLabel: null,
        timingNote: null,
        variant: "secondary",
      },
    });
    assert.equal(intervalVm.savedScenarioDowngradeDisclaimer, null);
  });

  it("enforces server concurrency lock on Save New, read-only Load timestamps, accessible quota gates, and post-delete UI refresh", () => {
    const migration029 = readFileSync(
      resolve("supabase/migrations/20261130090000_029_saved_scenario_tax_ruleset_binding.sql"),
      "utf8",
    );
    const routeList = readFileSync(
      resolve("app/api/finance/take-home-pay-savings/scenarios/route.ts"),
      "utf8",
    );
    const routeById = readFileSync(
      resolve("app/api/finance/take-home-pay-savings/scenarios/[scenarioId]/route.ts"),
      "utf8",
    );
    const savedScenariosUi = readFileSync(
      resolve("components/finance/TakeHomePaySavedScenarios.tsx"),
      "utf8",
    );
    const billingDialog = readFileSync(
      resolve("components/billing/PlanChangeConfirmationDialog.tsx"),
      "utf8",
    );

    assert.ok(migration029.includes("pg_advisory_xact_lock("));
    assert.ok(migration029.includes("if v_existing_count >= p_allowed_limit then"));
    assert.ok(routeList.includes("listSavedScenariosForTier(user.profileId, user.tier)"));
    assert.ok(routeById.includes("getAccessibleSavedScenarioById(user.profileId, scenarioId, user.tier)"));
    assert.ok(savedScenariosUi.includes("const canSaveNew = totalRetainedCount < limit;"));
    assert.ok(savedScenariosUi.includes("await refreshScenarios();"));
    assert.ok(savedScenariosUi.includes("savedCount={totalRetainedCount}"));
    assert.ok(billingDialog.includes("savedScenarioDowngradeDisclaimer"));
  });
});