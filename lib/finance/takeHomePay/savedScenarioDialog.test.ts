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

describe("Calculator #1 Saved Scenario Delete & Rename dialog positioning", () => {
  it("portals the Delete confirmation dialog to document.body with dedicated CSS Module + global overlay classes and body scroll lock", () => {
    assert.ok(savedScenariosSource.includes('import deleteDialogStyles from "./TakeHomePaySavedScenarioDeleteDialog.module.css";'));
    assert.ok(savedScenariosSource.includes('createPortal(<div className={`${deleteDialogStyles.overlay} finance-scenario-delete-overlay`}'));
    assert.ok(savedScenariosSource.includes('className={`${deleteDialogStyles.dialog} finance-scenario-delete-dialog`}'));
    assert.ok(savedScenariosSource.includes('role="dialog" aria-modal="true"'));
    assert.ok(savedScenariosSource.includes('document.body.style.overflow = "hidden"'));
    assert.ok(savedScenariosSource.includes("document.body.style.overflow = previousOverflow"));
    assert.ok(savedScenariosSource.includes('if (event.key === "Escape") { event.preventDefault(); setRenamingId(null); }'));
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
});
