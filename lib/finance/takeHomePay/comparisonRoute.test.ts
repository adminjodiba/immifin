import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

const routePath = new URL("../../../app/api/finance/take-home-pay-savings/comparison/route.ts", import.meta.url);
const scenariosRoutePath = new URL("../../../app/api/finance/take-home-pay-savings/scenarios/route.ts", import.meta.url);
const scenarioRoutePath = new URL("../../../app/api/finance/take-home-pay-savings/scenarios/[scenarioId]/route.ts", import.meta.url);
const calculatorPath = new URL("../../../components/finance/TakeHomePaySavingsCalculator.tsx", import.meta.url);
const comparisonPath = new URL("../../../components/finance/TakeHomePayScenarioComparison.tsx", import.meta.url);
const comparisonStylesPath = new URL("../../../components/finance/TakeHomePayScenarioComparison.module.css", import.meta.url);
const savedScenariosPath = new URL("../../../components/finance/TakeHomePaySavedScenarios.tsx", import.meta.url);
const savedScenarioSelectionPath = new URL("./savedScenarioComparison.ts", import.meta.url);
const coveragePopoverPath = new URL("../../../components/finance/FinanceCoveragePopover.tsx", import.meta.url);
const calculatorStylesPath = new URL("../../../app/globals.css", import.meta.url);

describe("Take-Home Pay comparison capability and responsive contracts", () => {
  it("requires the existing Pro scenario-planning capability before comparison request processing", async () => {
    const source = await readFile(routePath, "utf8");
    const authorization = source.indexOf('await requireCapability("accessFinanceTakeHomePayScenarioPlanning")');
    const readRequest = source.indexOf("await request.text()");
    const compare = source.lastIndexOf("calculateTakeHomePayComparison");
    assert.ok(authorization >= 0);
    assert.ok(readRequest > authorization);
    assert.ok(compare > readRequest);
  });

  it("keeps saved-scenario operations behind the same server-side scenario-planning capability", async () => {
    const [scenarios, scenario] = await Promise.all([
      readFile(scenariosRoutePath, "utf8"),
      readFile(scenarioRoutePath, "utf8"),
    ]);

    assert.ok(scenarios.includes('requireCapability("accessFinanceTakeHomePayScenarioPlanning")'));
    assert.ok(scenario.includes('requireCapability("accessFinanceTakeHomePayScenarioPlanning")'));
    assert.ok(scenarios.includes("authErrorResponse(error)"));
    assert.ok(scenario.includes("authErrorResponse(error)"));
    const comparison = await readFile(routePath, "utf8");
    assert.ok(comparison.includes("listSavedScenarios(profileWithRelations.profile.id)"));
    assert.ok(comparison.includes("One or more selected scenarios are no longer available."));
  });

  it("keeps the saved-scenario comparison workflow inside the existing Pro branch", async () => {
    const source = await readFile(calculatorPath, "utf8");
    assert.match(source, /<TakeHomePaySavedScenarios\s+input=\{scenarioInput\}[\s\S]*?onLoad=\{loadScenario\}\s*\/>/);
    assert.equal(source.includes("TakeHomePayScenarioComparison input={scenarioInput}"), false);
    assert.equal(source.includes("{visitor?<TakeHomePaySavedScenarios"), false);
  });

  it("uses an accessible saved-scenario modal with independent exclusions and narrow-screen horizontal scrolling", async () => {
    const [component, styles, scenarios, selection] = await Promise.all([
      readFile(comparisonPath, "utf8"),
      readFile(comparisonStylesPath, "utf8"),
      readFile(savedScenariosPath, "utf8"),
      readFile(savedScenarioSelectionPath, "utf8"),
    ]);
    assert.ok(component.includes('role="dialog"'));
    assert.ok(component.includes('aria-modal="true"'));
    assert.ok(component.includes('event.key === "Escape"'));
    assert.ok(component.includes("prepareScenarioComparisonPresentation"));
    assert.ok(component.includes("buildStateLocalTaxPresentation"));
    assert.ok(component.includes("showFinancialWinnerIndicators"));
    assert.ok(component.includes("TakeHomeDifference"));
    assert.ok(component.includes("TakeHomeMetric"));
    assert.ok(component.includes('["Take Home"'));
    assert.ok(component.includes('data-testid="comparison-state-local-row"'));
    assert.ok(component.includes("State &amp; Local Taxes (est.)"));
    assert.equal(component.includes("Difference from highest"), false);
    assert.ok(component.includes("Take Home — monthly"));
    assert.ok(component.includes("Known-tax savings — monthly"));
    assert.ok(component.includes("Not specified"));
    assert.ok(component.includes("getJurisdictionLabel"));
    assert.equal(component.includes("Intl.DisplayNames"), false);
    assert.ok(component.includes('data-testid="comparison-incomplete-notice"'));
    assert.equal(component.includes("vs. first"), false);
    assert.equal(component.includes("Best overall"), false);
    assert.equal(component.includes("Lowest total taxes"), false);
    assert.ok(styles.includes(".tableWrap td>.negativeDifference{color:#b42336!important}"));
    assert.ok(styles.includes("margin-top:.14rem;font-size:.68rem"));
    assert.ok(styles.includes(".notice{"));
    assert.ok(component.includes("Excluded: {scenario.unavailableComponents.join"));
    assert.ok(component.includes("Recalculating saved scenarios"));
    assert.ok(component.includes("scenarioIds: scenarios.map(({ id }) => id)"));
    assert.ok(styles.includes("overflow:auto"));
    assert.ok(styles.includes("min-width:43rem"));
    assert.ok(scenarios.includes("You can compare up to four saved scenarios."));
    assert.ok(scenarios.includes("Selected for Comparison"));
    assert.ok(scenarios.includes("of {MAX_SAVED_SCENARIOS_TO_COMPARE} selected"));    assert.ok(scenarios.includes("finance-scenario-comparison-table-header"));
    assert.ok(scenarios.includes("Scenario Name"));
    assert.ok(scenarios.includes("Actions"));
    assert.ok(scenarios.includes("finance-scenario-comparison-selection-list"));
    assert.ok(scenarios.includes("Remove ${scenario.name} from comparison"));
    assert.ok(scenarios.includes("finance-scenarios-save-action finance-scenario-comparison-action"));
    assert.match(scenarios, />\s*Remove All\s*<\/button>/);
    assert.equal(scenarios.includes("Compare uses the latest tax engine and saved inputs."), false);
    assert.ok(scenarios.includes("onClick={() => toggleSelection(scenario.id)}"));
    assert.equal(scenarios.includes('className="finance-scenario-table-header"'), false);
    assert.ok(scenarios.includes('className="finance-scenario-list-header"'));
    assert.ok(scenarios.includes("Last Update Date"));
    assert.ok(scenarios.includes("formatDate(getSavedScenarioActivityTimestamp(scenario))"));
    assert.ok(scenarios.includes('className="finance-scenario-row"'));
    assert.ok(scenarios.includes('className="finance-scenario-details"'));
    assert.ok(scenarios.includes('className="finance-scenario-date"'));
    assert.ok(scenarios.includes('className="finance-scenario-actions"'));
    assert.ok(scenarios.includes('className="finance-scenario-rename"'));
    assert.match(scenarios, /maxLength=\{SAVED_SCENARIO_NAME_MAX_LENGTH\}[\s\S]*?autoFocus/);
    assert.ok(scenarios.includes('title={scenario.name}'));
    assert.ok(scenarios.includes("Select {scenario.name} for comparison"));
    assert.equal(scenarios.includes("Created {formatDate(scenario.createdAt)}"), false);
    assert.ok(selection.includes("MAX_SAVED_SCENARIOS_TO_COMPARE = 4"));
  });

  it("keeps incomplete tax coverage in an accessible State & Local Taxes card popover without hiding exclusions or sources", async () => {
    const [calculator, styles] = await Promise.all([
      readFile(calculatorPath, "utf8"),
      readFile(calculatorStylesPath, "utf8"),
    ]);

    assert.ok(calculator.includes("buildStateLocalTaxPresentation"));
    assert.ok(calculator.includes("<StateLocalCoveragePopover presentation={stateLocalPresentation}/>"));
    assert.equal(calculator.includes("Known-tax insights exclude unresolved taxes."), false);
    assert.ok(calculator.includes("Included / known ({presentation.includedComponents.length})"));
    assert.ok(calculator.includes("Unavailable ({presentation.unavailableComponents.length})"));
    assert.ok(calculator.includes("Tax component sources:"));
    assert.ok(calculator.includes('aria-label="More information about state and local tax coverage"'));
    const coveragePopover = await readFile(coveragePopoverPath, "utf8");
    assert.ok(calculator.includes("FinanceCoveragePopover"));
    assert.ok(coveragePopover.includes('role="dialog" aria-label={title}'));
    assert.ok(calculator.includes('data-state-local-status={stateLocalPresentation?.status??"UNSELECTED"}'));
    assert.equal(calculator.includes('className="finance-fidelity-tax-notice"'), false);
    assert.equal(calculator.includes('className="finance-fidelity-error" role="status"'), false);
    assert.ok(styles.includes(".finance-fidelity-partial-tax{"));
    assert.ok(styles.includes("color:#b42336"));
    assert.ok(calculator.includes('className="finance-fidelity-tax-row--explained"'));
    assert.ok(calculator.includes('<dd className="finance-fidelity-tax-note">{item.explanation}</dd>'));
    assert.ok(styles.includes(".finance-fidelity-tax>dl>div{display:grid;grid-template-columns:minmax(0,1fr) auto"));
    assert.ok(styles.includes(".finance-fidelity-tax>dl>div>dd.finance-fidelity-tax-note{grid-column:1 / -1"));
  });

  it("shows provisional savings for Free, Pro, and Power from known taxes and entered expenses without mutating blank inputs", async () => {
    const calculator = await readFile(calculatorPath, "utf8");
    assert.ok(calculator.includes("monthlyHousingCents:home"));
    assert.ok(calculator.includes("monthlyLivingExpensesCents:pro?enteredLiving:basic"));
    assert.ok(calculator.includes("dashboardKnownSavings=expensesEnabled&&value&&value.annualKnownTaxSavingsCents!==null"));
    assert.ok(calculator.includes("Based on known taxes and entered expenses only."));
    assert.ok(calculator.includes("No expenses entered."));
    assert.equal(calculator.includes("Enter monthly expenses to calculate savings."), false);
    assert.ok(calculator.includes("<b>{cash(item.value)}</b>"));
    assert.ok(calculator.includes(':"#edf2f8"'));
    assert.ok(calculator.includes("setExpensesComplete(false);"));
  });
});