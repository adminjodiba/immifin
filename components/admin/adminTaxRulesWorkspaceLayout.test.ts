import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  clampLeftPaneWidthPx,
  DEFAULT_LEFT_PANE_WIDTH_PX,
  getMaxLeftPaneWidthPx,
  isDefaultWorkspaceLayout,
  MAX_LEFT_PANE_WIDTH_FALLBACK_PX,
  MIN_LEFT_PANE_WIDTH_PX,
  MIN_RIGHT_PANE_WIDTH_PX,
  parseStoredWorkspaceLayout,
  SPLIT_DIVIDER_WIDTH_PX,
} from "./adminTaxRulesWorkspaceLayout";

describe("Admin Tax Rules Management workspace layout helpers & UI contracts", () => {
  it("clamps left pane width to enforce minimum left and right panel widths", () => {
    const containerWidth = 1200;
    const expectedMax = containerWidth - MIN_RIGHT_PANE_WIDTH_PX - SPLIT_DIVIDER_WIDTH_PX;

    assert.equal(getMaxLeftPaneWidthPx(containerWidth), expectedMax);
    assert.equal(clampLeftPaneWidthPx(100, containerWidth), MIN_LEFT_PANE_WIDTH_PX);
    assert.equal(clampLeftPaneWidthPx(999, containerWidth), expectedMax);
    assert.equal(clampLeftPaneWidthPx(420, containerWidth), 420);
    assert.equal(clampLeftPaneWidthPx(Number.NaN, containerWidth), DEFAULT_LEFT_PANE_WIDTH_PX);
  });

  it("handles narrow or unmeasured containers gracefully", () => {
    assert.equal(getMaxLeftPaneWidthPx(0), MAX_LEFT_PANE_WIDTH_FALLBACK_PX);
    assert.equal(clampLeftPaneWidthPx(380, 0), 380);
    assert.equal(clampLeftPaneWidthPx(900, 0), MAX_LEFT_PANE_WIDTH_FALLBACK_PX);
    assert.equal(clampLeftPaneWidthPx(400, 600), MIN_LEFT_PANE_WIDTH_PX);
  });

  it("parses stored localStorage layout preferences safely", () => {
    assert.deepEqual(parseStoredWorkspaceLayout(null, null), {
      leftPaneWidthPx: DEFAULT_LEFT_PANE_WIDTH_PX,
      leftPaneCollapsed: false,
    });
    assert.deepEqual(parseStoredWorkspaceLayout("440", "true"), {
      leftPaneWidthPx: 440,
      leftPaneCollapsed: true,
    });
    assert.deepEqual(parseStoredWorkspaceLayout("invalid", "false"), {
      leftPaneWidthPx: DEFAULT_LEFT_PANE_WIDTH_PX,
      leftPaneCollapsed: false,
    });
    assert.deepEqual(parseStoredWorkspaceLayout("50", "true"), {
      leftPaneWidthPx: MIN_LEFT_PANE_WIDTH_PX,
      leftPaneCollapsed: true,
    });
  });

  it("identifies default vs customized workspace layouts", () => {
    assert.equal(
      isDefaultWorkspaceLayout({
        leftPaneWidthPx: DEFAULT_LEFT_PANE_WIDTH_PX,
        leftPaneCollapsed: false,
      }),
      true,
    );
    assert.equal(
      isDefaultWorkspaceLayout({
        leftPaneWidthPx: DEFAULT_LEFT_PANE_WIDTH_PX + 40,
        leftPaneCollapsed: false,
      }),
      false,
    );
    assert.equal(
      isDefaultWorkspaceLayout({
        leftPaneWidthPx: DEFAULT_LEFT_PANE_WIDTH_PX,
        leftPaneCollapsed: true,
      }),
      false,
    );
  });

  it("preserves required resizable split, sticky Inspect, clickable jurisdiction name, and workspace-fit expanded details contracts", () => {
    const managementSource = readFileSync(
      "components/admin/AdminTaxRulesManagement.tsx",
      "utf8",
    );
    assert.ok(managementSource.includes('role="separator"'));
    assert.ok(managementSource.includes('aria-orientation="vertical"'));
    assert.ok(managementSource.includes('data-testid="tax-rules-toggle-left-pane"'));
    assert.ok(managementSource.includes('data-testid="tax-rules-reset-layout"'));
    assert.ok(managementSource.includes("flex flex-col gap-6 lg:flex-row"));

    const panelSource = readFileSync(
      "components/admin/AdminTaxRulesV2JurisdictionReviewPanel.tsx",
      "utf8",
    );
    assert.ok(panelSource.includes("v2-jurisdiction-toggle-${row.jurisdiction}"));
    assert.ok(panelSource.includes("sticky right-0 z-10"));
    assert.ok(panelSource.includes("sticky left-0 box-border px-4 py-4"));
    assert.ok(panelSource.includes("v2-jurisdiction-expanded-viewport-${row.jurisdiction}"));
  });
});
