import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import type { RulesetProvenanceSummary } from "@/lib/finance/rulesetVersioning";
import type { SavedScenario, TakeHomePaySavingsScenarioInput } from "@/lib/finance/savedScenarios";
import {
  areRulesetIdentitiesEqual,
  areSavedScenarioInputsEqual,
  canonicalizeScenarioInputForComparison,
  deriveActiveScenarioIndicator,
  extractActiveRulesetIdentity,
  extractSavedScenarioRulesetIdentity,
  type ActiveScenarioSnapshot,
} from "@/lib/finance/takeHomePay/activeScenarioIndicator";
import {
  TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
  TAX_YEAR_2026_RULESET,
} from "@/lib/finance/takeHomePay/rulesets/taxYear2026";

const RULESET_2026_V1: RulesetProvenanceSummary = extractActiveRulesetIdentity(
  TAX_YEAR_2026_RULESET,
)!;
const RULESET_2026_V2: RulesetProvenanceSummary = extractActiveRulesetIdentity(
  TAX_YEAR_2026_DEPENDENT_CREDITS_RULESET,
)!;

function makeScenarioInput(
  overrides: Partial<TakeHomePaySavingsScenarioInput> = {},
): TakeHomePaySavingsScenarioInput {
  return {
    taxYear: 2026,
    filingStatus: "marriedFilingJointly",
    stateCode: "TX",
    earner1AnnualW2IncomeCents: 14500000,
    earner2AnnualW2IncomeCents: 8500000,
    monthlyHousingCents: 280000,
    monthlyLivingExpensesCents: 185000,
    expenseBreakdownCents: {
      food: 70000,
      transportation: 35000,
      utilities: 25000,
      childcare: 0,
      healthcare: 30000,
      other: 25000,
    },
    qualifyingChildrenUnder17: 1,
    otherQualifyingDependents: 0,
    dependentCreditEligibility: "CONFIRMED_ELIGIBLE",
    residenceZipCode: "78701",
    residenceCounty: "Travis",
    residenceCity: "Austin",
    workStateCode: "TX",
    fullYearResidentConfirmed: true,
    earner1EmploymentClassification: "PRIVATE_SECTOR_W2",
    earner2EmploymentClassification: "PRIVATE_SECTOR_W2",
    ...overrides,
  };
}

function makeSavedScenario(
  overrides: Partial<SavedScenario> = {},
  inputOverrides: Partial<TakeHomePaySavingsScenarioInput> = {},
): SavedScenario {
  const input = makeScenarioInput(inputOverrides);
  return {
    id: "scenario-austin-1",
    name: "Austin baseline",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    taxRulesetId: "ruleset-2026-v2",
    input,
    calculation: {
      schemaVersion: 1,
      engineVersion: "finance-calc-v1",
      rulesetId: RULESET_2026_V2.rulesetId,
      rulesetVersion: RULESET_2026_V2.rulesetVersion,
      taxYear: input.taxYear,
    },
    ...overrides,
  };
}

function toSnapshot(scenario: SavedScenario): ActiveScenarioSnapshot {
  return {
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    savedInput: scenario.input,
    savedRuleset: extractSavedScenarioRulesetIdentity(scenario),
  };
}

describe("FIN-01-UX-001 Active Saved Scenario Indicator lifecycle", () => {
  it("hides the indicator when no active scenario exists", () => {
    assert.equal(deriveActiveScenarioIndicator(null, makeScenarioInput(), RULESET_2026_V2), null);
    assert.equal(deriveActiveScenarioIndicator(null, null, null), null);
  });

  it("displays the loaded scenario name with green 'All changes saved' when inputs and ruleset match", () => {
    const scenario = makeSavedScenario();
    const indicator = deriveActiveScenarioIndicator(
      toSnapshot(scenario),
      makeScenarioInput(),
      RULESET_2026_V2,
    );

    assert.deepEqual(indicator, {
      scenarioId: "scenario-austin-1",
      scenarioName: "Austin baseline",
      status: "saved",
      statusLabel: "All changes saved",
    });
  });

  it("treats omitted legacy defaults, whitespace, state casing, and trailing empty earner entries as clean", () => {
    const legacySaved = makeScenarioInput({
      stateCode: "pa",
      earner2AnnualW2IncomeCents: null,
      qualifyingChildrenUnder17: undefined,
      otherQualifyingDependents: undefined,
      dependentCreditEligibility: undefined,
      residenceZipCode: undefined,
      residenceCounty: undefined,
      residenceCity: undefined,
      workStateCode: undefined,
      fullYearResidentConfirmed: undefined,
      earner1EmploymentClassification: undefined,
      earner2EmploymentClassification: undefined,
      stateSpecificInputs: {
        earners: [{ paW2Box16CompensationCents: 14000000 }],
      },
    });
    const currentFromUi = makeScenarioInput({
      stateCode: "PA",
      earner2AnnualW2IncomeCents: null,
      qualifyingChildrenUnder17: undefined,
      otherQualifyingDependents: undefined,
      dependentCreditEligibility: "UNKNOWN",
      residenceZipCode: "  ",
      residenceCounty: "",
      residenceCity: "",
      workStateCode: "",
      fullYearResidentConfirmed: undefined,
      earner1EmploymentClassification: "OTHER_OR_UNKNOWN",
      earner2EmploymentClassification: "PRIVATE_SECTOR_W2",
      stateSpecificInputs: {
        household: {},
        earners: [{ paW2Box16CompensationCents: 14000000 }, {}],
        confirmedForTaxYear: 2026,
      },
    });

    assert.equal(areSavedScenarioInputsEqual(legacySaved, currentFromUi), true);
    assert.deepEqual(
      canonicalizeScenarioInputForComparison(legacySaved),
      canonicalizeScenarioInputForComparison(currentFromUi),
    );
  });

  it("switches to amber 'Unsaved changes' when inputs are modified and returns to 'All changes saved' when restored", () => {
    const scenario = makeSavedScenario();
    const snapshot = toSnapshot(scenario);

    const modifiedIncome = makeScenarioInput({ earner1AnnualW2IncomeCents: 15500000 });
    assert.deepEqual(deriveActiveScenarioIndicator(snapshot, modifiedIncome, RULESET_2026_V2), {
      scenarioId: "scenario-austin-1",
      scenarioName: "Austin baseline",
      status: "unsaved",
      statusLabel: "Unsaved changes",
    });

    const modifiedExpenses = makeScenarioInput({
      monthlyLivingExpensesCents: 195000,
      expenseBreakdownCents: {
        ...scenario.input.expenseBreakdownCents,
        food: 80000,
      },
    });
    assert.equal(
      deriveActiveScenarioIndicator(snapshot, modifiedExpenses, RULESET_2026_V2)?.status,
      "unsaved",
    );

    const modifiedDependents = makeScenarioInput({ qualifyingChildrenUnder17: 2 });
    assert.equal(
      deriveActiveScenarioIndicator(snapshot, modifiedDependents, RULESET_2026_V2)?.status,
      "unsaved",
    );

    const modifiedStateSpecific = makeScenarioInput({
      stateCode: "AZ",
      stateSpecificInputs: {
        household: { dependentUnderSixCount: 1 },
        confirmedForTaxYear: 2026,
      },
    });
    assert.equal(
      deriveActiveScenarioIndicator(snapshot, modifiedStateSpecific, RULESET_2026_V2)?.status,
      "unsaved",
    );

    // Invalid / incomplete calculator input (null scenarioInput) is also unsaved
    assert.equal(deriveActiveScenarioIndicator(snapshot, null, RULESET_2026_V2)?.status, "unsaved");

    // Restoring original inputs returns to "All changes saved"
    const restored = makeScenarioInput();
    assert.deepEqual(deriveActiveScenarioIndicator(snapshot, restored, RULESET_2026_V2), {
      scenarioId: "scenario-austin-1",
      scenarioName: "Austin baseline",
      status: "saved",
      statusLabel: "All changes saved",
    });
  });

  it("distinguishes explicit zero dependents from unspecified dependents", () => {
    const unspecified = makeScenarioInput({ qualifyingChildrenUnder17: undefined });
    const explicitZero = makeScenarioInput({ qualifyingChildrenUnder17: 0 });
    assert.equal(areSavedScenarioInputsEqual(unspecified, explicitZero), false);
  });

  it("marks Alaska recalculated under latest 2026.2 ruleset as 'Unsaved changes' even with identical inputs, while original 2026.1 historical view stays 'All changes saved'", () => {
    const alaskaInput = makeScenarioInput({
      stateCode: "AK",
      residenceZipCode: "99501",
      residenceCounty: "Anchorage",
      residenceCity: "Anchorage",
      workStateCode: "AK",
    });
    const alaskaSavedV1 = makeSavedScenario(
      {
        id: "scenario-alaska-v1",
        name: "Alaska",
        taxRulesetId: null,
        calculation: {
          schemaVersion: 1,
          engineVersion: "finance-calc-v1",
          rulesetId: RULESET_2026_V1.rulesetId,
          rulesetVersion: RULESET_2026_V1.rulesetVersion,
          taxYear: 2026,
        },
      },
      alaskaInput,
    );
    const alaskaSnapshot = toSnapshot(alaskaSavedV1);

    // 1. Loaded with original historical ruleset (2026.1): All changes saved even though newer 2026.2 exists
    assert.deepEqual(deriveActiveScenarioIndicator(alaskaSnapshot, alaskaInput, RULESET_2026_V1), {
      scenarioId: "scenario-alaska-v1",
      scenarioName: "Alaska",
      status: "saved",
      statusLabel: "All changes saved",
    });

    // 2. Recalculated using latest ruleset (2026.2) with identical inputs: Unsaved changes
    assert.deepEqual(deriveActiveScenarioIndicator(alaskaSnapshot, alaskaInput, RULESET_2026_V2), {
      scenarioId: "scenario-alaska-v1",
      scenarioName: "Alaska",
      status: "unsaved",
      statusLabel: "Unsaved changes",
    });

    // 3. Failed save preserves original savedRuleset (2026.1) and retains Unsaved changes
    assert.equal(alaskaSnapshot.savedRuleset.rulesetVersion, RULESET_2026_V1.rulesetVersion);
    assert.equal(
      deriveActiveScenarioIndicator(alaskaSnapshot, alaskaInput, RULESET_2026_V2)?.status,
      "unsaved",
    );

    // 4. Successful Update Existing refreshes savedRuleset to 2026.2 -> All changes saved
    const alaskaUpdatedV2 = makeSavedScenario(
      {
        id: alaskaSavedV1.id,
        name: alaskaSavedV1.name,
        updatedAt: "2026-12-03T19:30:00.000Z",
        calculation: {
          schemaVersion: 1,
          engineVersion: "finance-calc-v1",
          rulesetId: RULESET_2026_V2.rulesetId,
          rulesetVersion: RULESET_2026_V2.rulesetVersion,
          taxYear: 2026,
        },
      },
      alaskaInput,
    );
    assert.deepEqual(
      deriveActiveScenarioIndicator(toSnapshot(alaskaUpdatedV2), alaskaInput, RULESET_2026_V2),
      {
        scenarioId: "scenario-alaska-v1",
        scenarioName: "Alaska",
        status: "saved",
        statusLabel: "All changes saved",
      },
    );

    // 5. Successful Save as New after recalculation displays new name and refreshes both baselines
    const alaskaSavedAsNew = makeSavedScenario(
      {
        id: "scenario-alaska-v2-copy",
        name: "Alaska 2026.2",
        createdAt: "2026-12-03T19:35:00.000Z",
        updatedAt: "2026-12-03T19:35:00.000Z",
        calculation: {
          schemaVersion: 1,
          engineVersion: "finance-calc-v1",
          rulesetId: RULESET_2026_V2.rulesetId,
          rulesetVersion: RULESET_2026_V2.rulesetVersion,
          taxYear: 2026,
        },
      },
      alaskaInput,
    );
    assert.deepEqual(
      deriveActiveScenarioIndicator(toSnapshot(alaskaSavedAsNew), alaskaInput, RULESET_2026_V2),
      {
        scenarioId: "scenario-alaska-v2-copy",
        scenarioName: "Alaska 2026.2",
        status: "saved",
        statusLabel: "All changes saved",
      },
    );
  });

  it("treats any tax year, rulesetId, or rulesetVersion difference as unsaved", () => {
    const base: RulesetProvenanceSummary = {
      taxYear: 2026,
      rulesetId: "us-federal-w2-2026-v2",
      rulesetVersion: "2026.2",
    };

    assert.equal(areRulesetIdentitiesEqual(base, { ...base }), true);
    assert.equal(areRulesetIdentitiesEqual(base, null), false);
    assert.equal(areRulesetIdentitiesEqual(base, { ...base, taxYear: 2027 }), false);
    assert.equal(
      areRulesetIdentitiesEqual(base, { ...base, rulesetId: "us-federal-w2-2026-v3" }),
      false,
    );
    assert.equal(areRulesetIdentitiesEqual(base, { ...base, rulesetVersion: "2026.3" }), false);
  });

  it("refreshes the saved snapshot on Update Existing and displays the new name on Save As New", () => {
    const original = makeSavedScenario();
    const editedInput = makeScenarioInput({
      earner1AnnualW2IncomeCents: 16200000,
      monthlyHousingCents: 320000,
    });

    // Before update: unsaved
    assert.equal(
      deriveActiveScenarioIndicator(toSnapshot(original), editedInput, RULESET_2026_V2)?.status,
      "unsaved",
    );

    // Update existing succeeds: saved snapshot refreshes
    const updated = makeSavedScenario(
      {
        id: original.id,
        name: original.name,
        updatedAt: "2026-12-03T18:00:00.000Z",
      },
      editedInput,
    );
    assert.deepEqual(
      deriveActiveScenarioIndicator(toSnapshot(updated), editedInput, RULESET_2026_V2),
      {
        scenarioId: "scenario-austin-1",
        scenarioName: "Austin baseline",
        status: "saved",
        statusLabel: "All changes saved",
      },
    );

    // Save as new succeeds: indicator displays new scenario name and clean status
    const savedAsNew = makeSavedScenario(
      {
        id: "scenario-austin-promotion-2",
        name: "Austin promotion plan",
        createdAt: "2026-12-03T18:10:00.000Z",
        updatedAt: "2026-12-03T18:10:00.000Z",
      },
      editedInput,
    );
    assert.deepEqual(
      deriveActiveScenarioIndicator(toSnapshot(savedAsNew), editedInput, RULESET_2026_V2),
      {
        scenarioId: "scenario-austin-promotion-2",
        scenarioName: "Austin promotion plan",
        status: "saved",
        statusLabel: "All changes saved",
      },
    );
  });

  it("updates displayed name on Rename while preserving clean or unsaved status across input and ruleset dirtiness", () => {
    const original = makeSavedScenario();
    const renamedSnapshot: ActiveScenarioSnapshot = {
      ...toSnapshot(original),
      scenarioName: "Austin Q4 baseline",
    };

    // Clean state preserved after rename
    assert.deepEqual(
      deriveActiveScenarioIndicator(renamedSnapshot, makeScenarioInput(), RULESET_2026_V2),
      {
        scenarioId: "scenario-austin-1",
        scenarioName: "Austin Q4 baseline",
        status: "saved",
        statusLabel: "All changes saved",
      },
    );

    // Input-dirty state preserved after rename
    const edited = makeScenarioInput({ monthlyHousingCents: 310000 });
    assert.deepEqual(deriveActiveScenarioIndicator(renamedSnapshot, edited, RULESET_2026_V2), {
      scenarioId: "scenario-austin-1",
      scenarioName: "Austin Q4 baseline",
      status: "unsaved",
      statusLabel: "Unsaved changes",
    });

    // Ruleset-dirty state preserved after rename
    assert.deepEqual(
      deriveActiveScenarioIndicator(renamedSnapshot, makeScenarioInput(), RULESET_2026_V1),
      {
        scenarioId: "scenario-austin-1",
        scenarioName: "Austin Q4 baseline",
        status: "unsaved",
        statusLabel: "Unsaved changes",
      },
    );
  });

  it("retains 'Unsaved changes' after a failed save and marks cross-year recalculation as unsaved until saved", () => {
    const ruleset2025: RulesetProvenanceSummary = {
      taxYear: 2025,
      rulesetId: "us-federal-w2-2025-v1",
      rulesetVersion: "2025.1",
    };
    const original = makeSavedScenario(
      {
        calculation: {
          schemaVersion: 1,
          engineVersion: "finance-calc-v1",
          rulesetId: ruleset2025.rulesetId,
          rulesetVersion: ruleset2025.rulesetVersion,
          taxYear: 2025,
        },
      },
      { taxYear: 2025 },
    );
    const snapshot = toSnapshot(original);

    // Failed save leaves snapshot unchanged while user edits remain
    const edited = makeScenarioInput({ taxYear: 2025, earner1AnnualW2IncomeCents: 16000000 });
    assert.deepEqual(deriveActiveScenarioIndicator(snapshot, edited, ruleset2025), {
      scenarioId: "scenario-austin-1",
      scenarioName: "Austin baseline",
      status: "unsaved",
      statusLabel: "Unsaved changes",
    });

    // Recalculated under newer tax year (2025 -> 2026) without saving shows unsaved
    const recalculatedFor2026 = makeScenarioInput({ taxYear: 2026 });
    assert.deepEqual(deriveActiveScenarioIndicator(snapshot, recalculatedFor2026, RULESET_2026_V2), {
      scenarioId: "scenario-austin-1",
      scenarioName: "Austin baseline",
      status: "unsaved",
      statusLabel: "Unsaved changes",
    });
  });

  it("hides the indicator when active scenario is deleted or Reset all clears binding", () => {
    let activeSnapshot: ActiveScenarioSnapshot | null = toSnapshot(makeSavedScenario());
    assert.ok(deriveActiveScenarioIndicator(activeSnapshot, makeScenarioInput(), RULESET_2026_V2));

    // Deleting a non-active scenario keeps active indicator
    const deletedOtherId = "scenario-other-99";
    if (activeSnapshot.scenarioId === deletedOtherId) {
      activeSnapshot = null;
    }
    assert.equal(
      deriveActiveScenarioIndicator(activeSnapshot, makeScenarioInput(), RULESET_2026_V2)
        ?.scenarioName,
      "Austin baseline",
    );

    // Deleting the active scenario hides indicator
    if (activeSnapshot?.scenarioId === "scenario-austin-1") {
      activeSnapshot = null;
    }
    assert.equal(
      deriveActiveScenarioIndicator(activeSnapshot, makeScenarioInput(), RULESET_2026_V2),
      null,
    );

    // Reset all hides indicator
    activeSnapshot = toSnapshot(makeSavedScenario());
    activeSnapshot = null;
    assert.equal(deriveActiveScenarioIndicator(activeSnapshot, null, RULESET_2026_V2), null);
  });
});

describe("FIN-01-UX-001 Calculator #1 UI placement, styling, and state-binding contracts", () => {
  const root = process.cwd();
  const calculatorSource = readFileSync(
    resolve(root, "components/finance/TakeHomePaySavingsCalculator.tsx"),
    "utf8",
  );
  const savedScenariosSource = readFileSync(
    resolve(root, "components/finance/TakeHomePaySavedScenarios.tsx"),
    "utf8",
  );
  const rulesetCss = readFileSync(
    resolve(root, "components/finance/TakeHomePayRulesetBanner.module.css"),
    "utf8",
  );

  it("renders the indicator directly below Reset all in the left-hand input panel with required copy, bold name, folder icon, and status variants", () => {
    const resetAndIndicatorPattern =
      /<button type="button" className="finance-calc-reset btn-secondary" onClick=\{reset\}><span>Reset all<\/span><\/button>\{activeScenarioIndicator\?<div className=\{rulesetBannerStyles\.activeScenarioIndicator\} role="status" data-testid="active-scenario-indicator" data-scenario-status=\{activeScenarioIndicator\.status\}>/;
    assert.match(
      calculatorSource,
      resetAndIndicatorPattern,
      "Active scenario indicator must be positioned directly below the Reset all button inside the left-hand input panel",
    );

    assert.ok(calculatorSource.includes("rulesetBannerStyles.activeScenarioIcon"));
    assert.ok(calculatorSource.includes("Currently loaded scenario"));
    assert.ok(
      calculatorSource.includes(
        '<strong className={rulesetBannerStyles.activeScenarioName} data-testid="active-scenario-indicator-name">{activeScenarioIndicator.scenarioName}</strong>',
      ),
    );
    assert.ok(calculatorSource.includes('data-testid="active-scenario-indicator-status"'));
    assert.ok(calculatorSource.includes("rulesetBannerStyles.activeScenarioStatusSaved"));
    assert.ok(calculatorSource.includes("rulesetBannerStyles.activeScenarioStatusUnsaved"));
    assert.ok(calculatorSource.includes("{activeScenarioIndicator.statusLabel}"));
  });

  it("reuses existing loadedRulesetState, scenarioInput, and activeRuleset without duplicating scenario state or coupling to displayPeriod/sections", () => {
    assert.ok(
      calculatorSource.includes(
        "deriveActiveScenarioIndicator(activeScenarioSnapshot,scenarioInput,extractActiveRulesetIdentity(activeRuleset))",
      ),
    );
    assert.equal(
      calculatorSource.includes("extractActiveRulesetIdentity(latestRuleset)"),
      false,
      "Indicator must compare against the currently evaluated activeRuleset, never blindly against latestRuleset",
    );
    assert.ok(calculatorSource.includes("savedInput: scenario.input"));
    assert.ok(calculatorSource.includes("savedRuleset,"));
    assert.ok(calculatorSource.includes("savedInput:selection.scenario.input"));
    assert.ok(calculatorSource.includes("savedInput:current.savedInput,savedRuleset:current.savedRuleset"));

    // Must not introduce separate activeScenario / isDirty useState hooks
    assert.equal(calculatorSource.includes("setActiveScenarioIndicator"), false);
    assert.equal(calculatorSource.includes("setHasUnsavedChanges"), false);

    // scenarioInput must not depend on displayPeriod, sections, or advancedOpen
    const scenarioInputLine = calculatorSource
      .split(/\r?\n/)
      .find((line) => line.includes("const scenarioInput:TakeHomePaySavingsScenarioInput|null="));
    assert.ok(scenarioInputLine, "Expected scenarioInput definition in TakeHomePaySavingsCalculator.tsx");
    assert.equal(scenarioInputLine.includes("displayPeriod"), false);
    assert.equal(scenarioInputLine.includes("sections"), false);
    assert.equal(scenarioInputLine.includes("advancedOpen"), false);
  });

  it("wires load, create, update, save-as-new, rename, delete, and reset lifecycle handlers and guards failed saves", () => {
    assert.ok(calculatorSource.includes("onScenarioCreated={setActiveSavedScenario}"));
    assert.ok(calculatorSource.includes("onScenarioUpdated={setActiveSavedScenario}"));
    assert.ok(calculatorSource.includes("onScenarioSavedAsNew={setActiveSavedScenario}"));
    assert.ok(calculatorSource.includes("onScenarioRenamed="));
    assert.ok(calculatorSource.includes("onScenarioDeleted="));
    assert.ok(calculatorSource.includes('setLoadedRulesetState({kind:"active"})'));

    // Failed saves throw before calling success callbacks in TakeHomePaySavedScenarios.tsx
    assert.match(
      savedScenariosSource,
      /if \(!response\.ok\) throw new Error\(await readError\(response\)\);[\s\S]*?onScenarioCreated\?\.\(data\.scenario\);/,
    );
    assert.match(
      savedScenariosSource,
      /if \(!response\.ok\) throw new Error\(await readError\(response\)\);[\s\S]*?onScenarioUpdated\?\.\(data\.scenario\);/,
    );
    assert.match(
      savedScenariosSource,
      /const saved = await createNewScenario\(decision\.name\);\s*if \(saved\) \{[\s\S]*?onScenarioSavedAsNew\?\.\(saved\);/,
    );
  });

  it("defines compact, responsive IMMIFIN design-system styles for green saved and amber unsaved states", () => {
    assert.match(rulesetCss, /\.activeScenarioIndicator\s*\{[\s\S]*?border:\s*1px solid #d5e3f4/);
    assert.match(rulesetCss, /\.activeScenarioName\s*\{[\s\S]*?font-weight:\s*800[\s\S]*?overflow-wrap:\s*anywhere/);
    assert.match(rulesetCss, /\.activeScenarioStatusSaved\s*\{[\s\S]*?background:\s*#ecfdf3[\s\S]*?color:\s*#087443/);
    assert.match(rulesetCss, /\.activeScenarioStatusUnsaved\s*\{[\s\S]*?background:\s*#fffbeb[\s\S]*?color:\s*#92400e/);
  });
});
