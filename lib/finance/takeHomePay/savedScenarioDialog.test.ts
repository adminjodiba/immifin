import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const root = process.cwd();
const savedScenariosSource = readFileSync(
  resolve(root, "components/finance/TakeHomePaySavedScenarios.tsx"),
  "utf8",
);
const deleteDialogModuleCss = readFileSync(
  resolve(root, "components/finance/TakeHomePaySavedScenarioDeleteDialog.module.css"),
  "utf8",
);
const globalsCss = readFileSync(resolve(root, "app/globals.css"), "utf8");
const comparisonSource = readFileSync(
  resolve(root, "components/finance/TakeHomePayScenarioComparison.tsx"),
  "utf8",
);
const comparisonCss = readFileSync(
  resolve(root, "components/finance/TakeHomePayScenarioComparison.module.css"),
  "utf8",
);
const adminTaxRulesSource = readFileSync(
  resolve(root, "components/admin/AdminTaxRulesManagement.tsx"),
  "utf8",
);
const loadDialogSource = readFileSync(
  resolve(root, "components/finance/FinanceRulesetUpdateLoadDialog.tsx"),
  "utf8",
);
const loadDialogCss = readFileSync(
  resolve(root, "components/finance/FinanceRulesetUpdateLoadDialog.module.css"),
  "utf8",
);
const calculatorSource = readFileSync(
  resolve(root, "components/finance/TakeHomePaySavingsCalculator.tsx"),
  "utf8",
);
const scenarioIdRouteSource = readFileSync(
  resolve(root, "app/api/finance/take-home-pay-savings/scenarios/[scenarioId]/route.ts"),
  "utf8",
);

describe("Calculator #1 Saved Scenario Delete & Rename dialog positioning", () => {
  it("portals the Delete confirmation dialog to document.body with dedicated CSS Module + global overlay classes and body scroll lock", () => {
    assert.ok(savedScenariosSource.includes('import deleteDialogStyles from "./TakeHomePaySavedScenarioDeleteDialog.module.css";'));
    assert.match(savedScenariosSource, /createPortal\(\s*<div[\s\S]*?className=\{`\$\{deleteDialogStyles\.overlay\} finance-scenario-delete-overlay`\}/);
    assert.ok(savedScenariosSource.includes('className={`${deleteDialogStyles.dialog} finance-scenario-delete-dialog`}'));
    assert.ok(savedScenariosSource.includes('role="dialog"'));
    assert.ok(savedScenariosSource.includes('aria-modal="true"'));
    assert.ok(savedScenariosSource.includes('document.body.style.overflow = "hidden"'));
    assert.ok(savedScenariosSource.includes("document.body.style.overflow = previousOverflow"));
    assert.match(savedScenariosSource, /if \(event\.key === "Escape"\) \{\s*event\.preventDefault\(\);\s*setRenamingId\(null\);\s*\}/);
  });

  it("centers the Delete overlay in the visible viewport above the header with backdrop styling in both component CSS Module and globals.css", () => {
    const moduleOverlayMatch = deleteDialogModuleCss.match(/\.overlay\s*\{([^}]+)\}/);
    assert.ok(moduleOverlayMatch, "Expected .overlay CSS rule in TakeHomePaySavedScenarioDeleteDialog.module.css");
    const moduleOverlay = moduleOverlayMatch[1];
    assert.match(moduleOverlay, /position:\s*fixed/);
    assert.match(moduleOverlay, /inset:\s*0/);
    assert.match(moduleOverlay, /display:\s*grid/);
    assert.match(moduleOverlay, /place-items:\s*center/);
    assert.match(moduleOverlay, /z-index:\s*1000/);
    assert.match(moduleOverlay, /width:\s*100vw/);
    assert.match(moduleOverlay, /min-height:\s*100dvh/);
    assert.match(moduleOverlay, /background:\s*rgb\(8 24 61 \/ 0\.48\)/);
    assert.match(moduleOverlay, /backdrop-filter:\s*blur\(2px\)/);

    const overlayRuleMatch = globalsCss.match(/\.finance-scenario-delete-overlay[^{]*\{([^}]+)\}/);
    assert.ok(overlayRuleMatch, "Expected .finance-scenario-delete-overlay CSS rule in app/globals.css");
    const overlayBody = overlayRuleMatch[1];
    assert.match(overlayBody, /position:\s*fixed/);
    assert.match(overlayBody, /inset:\s*0/);
    assert.match(overlayBody, /display:\s*grid/);
    assert.match(overlayBody, /place-items:\s*center/);
    assert.match(overlayBody, /z-index:\s*1000/);
    assert.match(overlayBody, /background:\s*rgb\(8 24 61 \/ \.48\)/);

    const headingRuleMatch = globalsCss.match(/\.finance-scenario-delete-dialog\s+h2[^{]*\{([^}]+)\}/);
    assert.ok(headingRuleMatch, "Expected .finance-scenario-delete-dialog h2 CSS rule in app/globals.css");
  });

  it("spans the inline Rename scenario form across all columns on both desktop and mobile viewports", () => {
    const fin009Line = globalsCss
      .split(/\r?\n/)
      .find((line) => line.includes(".finance-fidelity-scenarios .finance-scenario-table-header"));
    assert.ok(fin009Line, "Expected FIN-01-009B.51 row grid rule in app/globals.css");
    const beforeMobileMedia = fin009Line.split("@media")[0];
    assert.ok(
      beforeMobileMedia.includes(".finance-fidelity-scenarios .finance-scenario-rename{grid-column:1 / -1}"),
      "Inline Rename form must span grid-column: 1 / -1 on desktop as well as mobile",
    );
  });

  it("centers Scenario Comparison and Admin Tax Rules modals above the z-80 header with scroll lock", () => {
    assert.match(comparisonCss, /\.backdrop\{[^}]*position:fixed[^}]*z-index:1000[^}]*inset:0/);
    assert.ok(comparisonSource.includes('document.body.style.overflow = "hidden"'));
    assert.ok(comparisonSource.includes("document.body.style.overflow = previousOverflow"));
    assert.equal(adminTaxRulesSource.includes('className="fixed inset-0 z-50 flex items-center justify-center'), false);
    const adminHighZCount = (adminTaxRulesSource.match(/className="fixed inset-0 z-\[1000\] flex items-center justify-center/g) ?? []).length;
    assert.equal(adminHighZCount, 3, "All 3 Admin Tax Rules confirmation modals must render above the z-80 header");
  });

  it("renders the version-aware Tax Rules Have Been Updated load dialog centered with three radio options, no default choice, required notice, and accessible controls", () => {
    assert.ok(loadDialogSource.includes("Tax Rules Have Been Updated"));
    assert.ok(loadDialogSource.includes("Use Original Tax Rules"));
    assert.ok(loadDialogSource.includes("Recalculate Using Latest Tax Rules"));
    assert.ok(loadDialogSource.includes("Recalculate &amp; Save Using Latest Tax Rules"));
    assert.ok(loadDialogSource.includes('selectedChoice === "latest_and_save"'));
    assert.ok(loadDialogSource.includes('"Recalculate & Save"'));
    assert.ok(loadDialogSource.includes("Your original saved scenario will remain unchanged until you explicitly save your changes"));
    assert.ok(loadDialogSource.includes("Load Scenario"));
    assert.ok(loadDialogSource.includes("Cancel"));
    assert.ok(loadDialogSource.includes("useState<SavedScenarioLoadChoice | null>(null)"));
    assert.ok(loadDialogSource.includes("disabled={!canSubmit}"));
    assert.ok(loadDialogSource.includes("createPortal("));
    assert.ok(loadDialogSource.includes('role="dialog"'));
    assert.ok(loadDialogSource.includes('aria-modal="true"'));
    assert.ok(loadDialogSource.includes('document.body.style.overflow = "hidden"'));
    assert.ok(loadDialogSource.includes('event.key === "Escape"'));
    assert.ok(loadDialogSource.includes("formatTaxRulesetVersionLabel("));

    const overlayMatch = loadDialogCss.match(/\.overlay\s*\{([^}]+)\}/);
    assert.ok(overlayMatch, "Expected .overlay CSS rule in FinanceRulesetUpdateLoadDialog.module.css");
    assert.match(overlayMatch[1], /position:\s*fixed/);
    assert.match(overlayMatch[1], /inset:\s*0/);
    assert.match(overlayMatch[1], /display:\s*grid/);
    assert.match(overlayMatch[1], /place-items:\s*center/);
    assert.match(overlayMatch[1], /z-index:\s*1000/);
    assert.match(overlayMatch[1], /background:\s*rgb\(8 24 61 \/ 0\.48\)/);

    // Technical ruleset mismatch error must no longer be shown in saved scenarios panel
    assert.equal(savedScenariosSource.includes("validateSavedScenarioForActiveLoad"), false);
    assert.ok(savedScenariosSource.includes("FinanceRulesetUpdateLoadDialog"));
    // Option 3 updates in place via PUT, verifies server response, and displays confirmed-save message; Option 2 is an explicit branch
    assert.ok(savedScenariosSource.includes('choice === "latest_and_save"'));
    assert.ok(savedScenariosSource.includes('choice === "latest"'));
    assert.ok(savedScenariosSource.includes("Scenario successfully updated and saved using"));
    assert.ok(savedScenariosSource.includes("Unable to confirm saved scenario update."));
    assert.ok(savedScenariosSource.includes('mode: "active"'));
  });

  it("displays active tax ruleset version as muted subtitle below Estimated Take Home & in Sources & Assumptions, renders high-contrast white Power badge with white lightning icon, shows historical banner with Switch to Latest, resets to active on Reset All, and enforces read-only ownership-scoped GET route", () => {
    assert.ok(calculatorSource.includes('data-testid="active-tax-ruleset-label"'));
    assert.ok(calculatorSource.includes("rulesetBannerStyles.takeHomeHeading"));
    assert.ok(calculatorSource.includes("rulesetBannerStyles.rulesetSubtitle"));
    assert.ok(calculatorSource.includes("rulesetBannerStyles.powerLightningIcon"));
    assert.equal(calculatorSource.includes("rulesetBannerStyles.rulesetPill"), false);
    assert.equal(calculatorSource.includes("rulesetBannerStyles.recalculatedBanner"), false);
    assert.match(globalsCss, /\.finance-fidelity-tier-badge\.power\{background:linear-gradient\(115deg,#5b36c9,#39138e\);color:#fff\}/);
    assert.ok(calculatorSource.includes('data-testid="historical-ruleset-banner"'));
    assert.ok(calculatorSource.includes("Switch to Latest Tax Rules"));
    assert.ok(calculatorSource.includes("{activeRulesetLabel} · Sources &amp; assumptions"));
    assert.ok(calculatorSource.includes('setLoadedRulesetState({kind:"active"})'));
    assert.ok(calculatorSource.includes("activeRuleset?{rulesetOverride:activeRuleset}:undefined"));

    assert.ok(scenarioIdRouteSource.includes("export async function GET("));
    assert.ok(scenarioIdRouteSource.includes('requireCapability("accessFinanceTakeHomePayScenarioPlanning")'));
    assert.ok(scenarioIdRouteSource.includes("getAccessibleSavedScenarioById(user.profileId, scenarioId, user.tier)"));
    assert.ok(scenarioIdRouteSource.includes("resolveSavedScenarioHistoricalRulesetForLoad(scenario)"));
    assert.ok(scenarioIdRouteSource.includes("private, no-store, max-age=0, must-revalidate"));
  });
});
