import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { validateReplaceSavedScenarioEnvelope } from "@/lib/finance/savedScenarios";
import { isMutatingSupabaseRpc } from "@/lib/platform/writeFreeze";

const root = process.cwd();
const migration031 = readFileSync(
  resolve(root, "supabase/migrations/20261201090000_031_saved_scenario_version_updates.sql"),
  "utf8",
);
const routeSource = readFileSync(
  resolve(root, "app/api/finance/take-home-pay-savings/scenarios/[scenarioId]/route.ts"),
  "utf8",
);
const serviceSource = readFileSync(
  resolve(root, "lib/finance/savedScenarioService.ts"),
  "utf8",
);
const saveDialogSource = readFileSync(
  resolve(root, "components/finance/FinanceSaveUpdatedScenarioDialog.tsx"),
  "utf8",
);
const saveDialogCss = readFileSync(
  resolve(root, "components/finance/FinanceSaveUpdatedScenarioDialog.module.css"),
  "utf8",
);
const savedScenariosSource = readFileSync(
  resolve(root, "components/finance/TakeHomePaySavedScenarios.tsx"),
  "utf8",
);
const calculatorSource = readFileSync(
  resolve(root, "components/finance/TakeHomePaySavingsCalculator.tsx"),
  "utf8",
);

const sampleInput = {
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

describe("Version-Aware Save Updated Scenario — Migration 031, Server Authority, Concurrency & Dialog Contract", () => {
  it("enforces all 6 Founder refinements in migration 031 without weakening migration 029", () => {
    const executableSql = migration031.replace(/--.*$/gm, "");
    // Zero DROP statements; preserves migration 029 trigger and create RPC untouched
    assert.equal(/\bdrop\s+(?:table|trigger|function|index|constraint)\b/i.test(executableSql), false);
    assert.equal(executableSql.includes("calculator_saved_scenarios_tax_ruleset_immutable"), false);
    assert.equal(executableSql.includes("create_calculator_saved_scenario"), false);

    // Refinement 1: stable logical_scenario_id + monotonic revision_number + identity immutability
    assert.match(migration031, /add column if not exists logical_scenario_id uuid/);
    assert.match(migration031, /add column if not exists revision_number integer not null default 1/);
    assert.match(migration031, /set logical_scenario_id = id\s+where logical_scenario_id is null/i);
    assert.match(migration031, /calculator_saved_scenarios_owner_calc_logical_unique/);
    assert.match(migration031, /calculator_saved_scenarios_logical_id_default/);
    assert.match(migration031, /CALCULATOR_SAVED_SCENARIO_LOGICAL_ID_IMMUTABLE/);
    assert.match(migration031, /CALCULATOR_SAVED_SCENARIO_REVISION_IMMUTABLE/);

    // Refinement 2: preserves original created_at and maintains distinct updated_at
    assert.match(migration031, /original_created_at timestamptz not null/);
    assert.match(migration031, /original_updated_at timestamptz not null/);
    assert.match(migration031, /v_existing\.created_at,\s*v_now/);

    // Refinement 3: append-only revisions compatible with ON DELETE CASCADE and authorized privacy purge
    assert.match(migration031, /profile_id uuid not null references public\.profiles \(id\) on delete cascade/);
    assert.match(migration031, /calculator_saved_scenario_revisions_no_update/);
    assert.match(migration031, /calculator_saved_scenario_revisions_guard_delete/);
    assert.match(migration031, /not exists \(\s*select 1\s+from public\.profiles p\s+where p\.id = old\.profile_id\s*\)/);
    assert.match(migration031, /current_setting\('app\.allow_saved_scenario_revision_purge', true\) = 'true'/);
    assert.match(migration031, /purge_calculator_saved_scenario_revisions_for_profile/);

    // Refinement 4 & 5: atomic replacement with ownership, optimistic concurrency, ruleset integrity,
    // max-limit support (v_existing_count > p_allowed_limit allows 5/5 Pro and 20/20 Power), and revision chain
    assert.match(migration031, /pg_advisory_xact_lock/);
    assert.match(migration031, /where id = p_expected_scenario_id\s+and profile_id = p_profile_id\s+and calculator_key = p_calculator_key\s+for update/);
    assert.match(migration031, /SAVED_SCENARIO_CONCURRENT_MODIFICATION/);
    assert.match(migration031, /SAVED_SCENARIO_NOT_FOUND/);
    assert.match(migration031, /if v_existing_count > p_allowed_limit then/);
    assert.match(migration031, /CALCULATOR_SAVED_SCENARIO_RULESET_NOT_FOUND/);
    assert.match(migration031, /CALCULATOR_SAVED_SCENARIO_RULESET_NOT_PUBLISHED/);
    assert.match(migration031, /CALCULATOR_SAVED_SCENARIO_RULESET_MISMATCH/);
    assert.match(migration031, /v_existing\.revision_number \+ 1/);
    assert.match(migration031, /unique \(logical_scenario_id, revision_number\)/);
    assert.match(migration031, /unique \(source_scenario_row_id\)/);

    // Refinement 6: internal-only revisions (RLS enabled, revoked from public/anon/authenticated, service_role only)
    assert.match(migration031, /alter table public\.calculator_saved_scenario_revisions enable row level security/);
    assert.match(migration031, /revoke all on table public\.calculator_saved_scenario_revisions from authenticated/);
    assert.match(migration031, /grant execute on function public\.replace_calculator_saved_scenario\(.*\) to service_role/);
    assert.match(migration031, /revoke execute on function public\.replace_calculator_saved_scenario\(.*\) from authenticated/);
    assert.match(migration031, /grant execute on function public\.purge_calculator_saved_scenario_revisions_for_profile\(uuid\) to service_role/);
  });

  it("rejects client-supplied calculation, rulesetId, name, or invalid timestamp in replace request envelope", () => {
    const valid = validateReplaceSavedScenarioEnvelope({
      input: sampleInput,
      expectedUpdatedAt: "2026-11-30T19:03:00.785296+00:00",
    });
    assert.equal(valid.ok, true);

    const withClientCalculation = validateReplaceSavedScenarioEnvelope({
      input: sampleInput,
      expectedUpdatedAt: "2026-11-30T19:03:00.785296+00:00",
      calculation: { rulesetVersion: "2026.2" },
    });
    assert.equal(withClientCalculation.ok, false);

    const withClientRulesetId = validateReplaceSavedScenarioEnvelope({
      input: sampleInput,
      expectedUpdatedAt: "2026-11-30T19:03:00.785296+00:00",
      taxRulesetId: "11111111-2222-3333-4444-555555555555",
    });
    assert.equal(withClientRulesetId.ok, false);

    const missingTimestamp = validateReplaceSavedScenarioEnvelope({
      input: sampleInput,
    });
    assert.equal(missingTimestamp.ok, false);

    const invalidTimestamp = validateReplaceSavedScenarioEnvelope({
      input: sampleInput,
      expectedUpdatedAt: "not-a-timestamp",
    });
    assert.equal(invalidTimestamp.ok, false);
  });

  it("registers new mutating RPCs in write-freeze protection and enforces server-side recomputation in PUT route", () => {
    assert.equal(isMutatingSupabaseRpc("replace_calculator_saved_scenario"), true);
    assert.equal(isMutatingSupabaseRpc("purge_calculator_saved_scenario_revisions_for_profile"), true);

    assert.ok(routeSource.includes("export async function PUT("));
    assert.ok(routeSource.includes("validateReplaceSavedScenarioEnvelope(body)"));
    assert.ok(routeSource.includes("resolveActivePublishedTaxRulesetForScenario(requestedTaxYear)"));
    assert.ok(routeSource.includes("validateTakeHomePaySavingsScenarioInput(envelope.input, boundRuleset)"));
    assert.ok(routeSource.includes("requireScenarioUser()"));
    assert.ok(routeSource.includes("replaceSavedScenario({"));

    assert.ok(serviceSource.includes('rpc("replace_calculator_saved_scenario"'));
    assert.ok(serviceSource.includes("SAVED_SCENARIO_CONCURRENT_MODIFICATION"));
    assert.ok(serviceSource.includes("migration 031 is not yet applied"));
  });

  it("renders centered Save Updated Scenario dialog with no default radio, max-limit Update Existing support, Save as New disablement, and comparison selection remapping", () => {
    assert.ok(saveDialogSource.includes("Save Updated Scenario"));
    assert.ok(saveDialogSource.includes("Update Existing Scenario"));
    assert.ok(saveDialogSource.includes("Save as New Scenario"));
    assert.ok(saveDialogSource.includes("Save Scenario"));
    assert.ok(saveDialogSource.includes("Cancel"));
    assert.ok(saveDialogSource.includes("useState<SaveUpdatedScenarioChoice | null>(null)"));
    assert.ok(saveDialogSource.includes("disabled={!canSubmit}"));
    assert.ok(saveDialogSource.includes("const atMaxLimit = savedCount >= limit;"));
    assert.ok(saveDialogSource.includes("disabled={isSubmitting || atMaxLimit}"));
    assert.ok(saveDialogSource.includes("formatTaxRulesetVersionLabel("));
    assert.ok(saveDialogSource.includes("createPortal("));
    assert.ok(saveDialogSource.includes('role="dialog"'));
    assert.ok(saveDialogSource.includes('aria-modal="true"'));
    assert.ok(saveDialogSource.includes('document.body.style.overflow = "hidden"'));
    assert.ok(saveDialogSource.includes('event.key === "Escape"'));

    const overlayMatch = saveDialogCss.match(/\.overlay\s*\{([^}]+)\}/);
    assert.ok(overlayMatch, "Expected .overlay CSS rule in FinanceSaveUpdatedScenarioDialog.module.css");
    assert.match(overlayMatch[1], /position:\s*fixed/);
    assert.match(overlayMatch[1], /inset:\s*0/);
    assert.match(overlayMatch[1], /display:\s*grid/);
    assert.match(overlayMatch[1], /place-items:\s*center/);
    assert.match(overlayMatch[1], /z-index:\s*1000/);

    // At max limit (e.g. 5/5 Pro), Save remains enabled when updating a loaded scenario
    assert.ok(savedScenariosSource.includes("const canSaveNew = totalRetainedCount < limit;"));
    assert.ok(savedScenariosSource.includes("(!canUpdateExistingScenario && !canSaveNew)"));
    assert.ok(savedScenariosSource.includes("FinanceSaveUpdatedScenarioDialog"));
    // Comparison tray preserves selection across physical row UUID replacement
    assert.ok(savedScenariosSource.includes("id === previousId ? data.scenario.id : id"));
    assert.ok(calculatorSource.includes("loadedScenarioUpdateTarget"));
  });

  it("establishes newly created, direct-loaded, updated, and saved-as-new scenarios as active so subsequent Save offers Update Existing or Save as New", () => {
    assert.ok(savedScenariosSource.includes("onScenarioCreated?.(data.scenario)"));
    assert.ok(savedScenariosSource.includes("onScenarioSavedAsNew?.(saved)"));
    assert.ok(savedScenariosSource.includes("onScenarioUpdated?.(data.scenario)"));
    assert.ok(calculatorSource.includes("onScenarioCreated={setActiveSavedScenario}"));
    assert.ok(calculatorSource.includes("onScenarioUpdated={setActiveSavedScenario}"));
    assert.ok(calculatorSource.includes("onScenarioSavedAsNew={setActiveSavedScenario}"));
    assert.ok(calculatorSource.includes("activeScenario:toActiveScenarioBinding(selection.scenario)"));
    assert.ok(calculatorSource.includes('loadedRulesetState.kind==="active"&&loadedRulesetState.activeScenario&&latestRuleset'));
    assert.ok(calculatorSource.includes('current.kind==="active"&&current.activeScenario?.scenarioId===updated.id'));
    assert.ok(calculatorSource.includes('current.kind==="active"&&current.activeScenario?.scenarioId===deletedId'));
    assert.ok(calculatorSource.includes('setLoadedRulesetState({kind:"active"})'));
  });
});
