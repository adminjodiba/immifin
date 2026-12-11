export const ADMIN_TAX_RULES_LAYOUT_STORAGE_KEY_WIDTH =
  "immifin.admin.taxRules.leftPaneWidthPx";
export const ADMIN_TAX_RULES_LAYOUT_STORAGE_KEY_COLLAPSED =
  "immifin.admin.taxRules.leftPaneCollapsed";

export const DEFAULT_LEFT_PANE_WIDTH_PX = 360;
export const MIN_LEFT_PANE_WIDTH_PX = 260;
export const MAX_LEFT_PANE_WIDTH_FALLBACK_PX = 640;
export const MIN_RIGHT_PANE_WIDTH_PX = 520;
export const SPLIT_DIVIDER_WIDTH_PX = 12;
export const KEYBOARD_RESIZE_STEP_PX = 24;

export type AdminTaxRulesWorkspaceLayoutPreferences = Readonly<{
  leftPaneWidthPx: number;
  leftPaneCollapsed: boolean;
}>;

export function getMaxLeftPaneWidthPx(containerWidthPx: number): number {
  if (!Number.isFinite(containerWidthPx) || containerWidthPx <= 0) {
    return MAX_LEFT_PANE_WIDTH_FALLBACK_PX;
  }
  return Math.max(
    MIN_LEFT_PANE_WIDTH_PX,
    Math.floor(containerWidthPx - MIN_RIGHT_PANE_WIDTH_PX - SPLIT_DIVIDER_WIDTH_PX),
  );
}

export function clampLeftPaneWidthPx(
  requestedWidthPx: number,
  containerWidthPx: number,
): number {
  const safeRequested = Number.isFinite(requestedWidthPx)
    ? requestedWidthPx
    : DEFAULT_LEFT_PANE_WIDTH_PX;
  const maxLeft = getMaxLeftPaneWidthPx(containerWidthPx);
  return Math.round(Math.min(Math.max(safeRequested, MIN_LEFT_PANE_WIDTH_PX), maxLeft));
}

export function isDefaultWorkspaceLayout(
  prefs: AdminTaxRulesWorkspaceLayoutPreferences,
): boolean {
  return (
    !prefs.leftPaneCollapsed &&
    Math.round(prefs.leftPaneWidthPx) === DEFAULT_LEFT_PANE_WIDTH_PX
  );
}

export function parseStoredWorkspaceLayout(
  rawWidth: string | null,
  rawCollapsed: string | null,
): AdminTaxRulesWorkspaceLayoutPreferences {
  const parsedWidth = rawWidth !== null ? Number(rawWidth) : Number.NaN;
  const leftPaneWidthPx =
    Number.isFinite(parsedWidth) && parsedWidth > 0
      ? clampLeftPaneWidthPx(parsedWidth, 0)
      : DEFAULT_LEFT_PANE_WIDTH_PX;
  const leftPaneCollapsed = rawCollapsed === "true";
  return { leftPaneWidthPx, leftPaneCollapsed };
}
