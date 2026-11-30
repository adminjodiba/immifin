import type { SavedScenario } from "@/lib/finance/savedScenarios";

export const MIN_SAVED_SCENARIOS_TO_COMPARE = 2;
export const MAX_SAVED_SCENARIOS_TO_COMPARE = 4;

export function toggleSavedScenarioComparisonSelection(
  selectedIds: readonly string[],
  scenarioId: string,
): readonly string[] {
  if (selectedIds.includes(scenarioId)) {
    return selectedIds.filter((id) => id !== scenarioId);
  }
  if (selectedIds.length >= MAX_SAVED_SCENARIOS_TO_COMPARE) {
    return selectedIds;
  }
  return [...selectedIds, scenarioId];
}

export function selectedSavedScenarios(
  scenarios: readonly SavedScenario[],
  selectedIds: readonly string[],
): readonly SavedScenario[] {
  const byId = new Map(scenarios.map((scenario) => [scenario.id, scenario]));
  return selectedIds.flatMap((id) => {
    const scenario = byId.get(id);
    return scenario ? [scenario] : [];
  });
}

export function canCompareSavedScenarios(selectedIds: readonly string[]): boolean {
  return selectedIds.length >= MIN_SAVED_SCENARIOS_TO_COMPARE && selectedIds.length <= MAX_SAVED_SCENARIOS_TO_COMPARE;
}