"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import deleteDialogStyles from "./TakeHomePaySavedScenarioDeleteDialog.module.css";
import rulesetBannerStyles from "./TakeHomePayRulesetBanner.module.css";
import { FinanceRulesetUpdateLoadDialog } from "@/components/finance/FinanceRulesetUpdateLoadDialog";
import { FinanceSaveUpdatedScenarioDialog } from "@/components/finance/FinanceSaveUpdatedScenarioDialog";
import { TakeHomePayScenarioComparison } from "@/components/finance/TakeHomePayScenarioComparison";
import {
  formatTaxRulesetVersionLabel,
  type SavedScenarioLoadChoice,
} from "@/lib/finance/rulesetVersioning";
import {
  SAVED_SCENARIO_NAME_MAX_LENGTH,
  getSavedScenarioActivityTimestamp,
  inspectSavedScenarioForLoad,
  sortSavedScenariosByActivity,
  type SavedScenario,
  type SavedScenarioLoadInspection,
  type TakeHomePaySavingsScenarioInput,
} from "@/lib/finance/savedScenarios";
import {
  canCompareSavedScenarios,
  MAX_SAVED_SCENARIOS_TO_COMPARE,
  selectedSavedScenarios,
  toggleSavedScenarioComparisonSelection,
} from "@/lib/finance/takeHomePay/savedScenarioComparison";
import type { TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";
import type { StateSpecificInputKey } from "@/lib/finance/taxInputs";

export type LoadedSavedScenarioSelection =
  | Readonly<{
      mode: "active";
      scenario: SavedScenario;
      input: TakeHomePaySavingsScenarioInput;
      reconfirmationRequiredKeys?: readonly StateSpecificInputKey[];
    }>
  | Readonly<{
      mode: "historical";
      scenario: SavedScenario;
      input: TakeHomePaySavingsScenarioInput;
      ruleset: TakeHomeTaxRuleset;
    }>
  | Readonly<{
      mode: "latest";
      scenario: SavedScenario;
      input: TakeHomePaySavingsScenarioInput;
      originalTaxYear: number;
      originalVersion: string;
      reconfirmationRequiredKeys?: readonly StateSpecificInputKey[];
    }>;

export type LoadedScenarioUpdateTarget = Readonly<{
  scenarioId: string;
  scenarioName: string;
  updatedAt: string;
  previousTaxYear: number;
  previousVersion: string;
  updatedTaxYear: number;
  updatedVersion: string;
}>;

type Props = {
  input: TakeHomePaySavingsScenarioInput | null;
  activeRuleset?: TakeHomeTaxRuleset | null;
  isHistoricalView?: boolean;
  loadedScenarioUpdateTarget?: LoadedScenarioUpdateTarget | null;
  onSwitchToLatestRules?: () => void;
  onScenarioCreated?: (scenario: SavedScenario) => void;
  onScenarioUpdated?: (scenario: SavedScenario) => void;
  onScenarioSavedAsNew?: (scenario: SavedScenario) => void;
  onScenarioRenamed?: (scenario: SavedScenario) => void;
  onScenarioDeleted?: (scenarioId: string) => void;
  onLoad: (selection: LoadedSavedScenarioSelection) => void;
};

type ApiList = {
  scenarios: SavedScenario[];
  limit: number;
  totalRetainedCount?: number;
  hiddenRetainedCount?: number;
  canSaveNew?: boolean;
};
type HistoricalLoadResponse = {
  scenario: SavedScenario;
  historicalRuleset:
    | { available: true; ruleset: TakeHomeTaxRuleset }
    | { available: false; unavailableReason: string };
};

type PendingVersionLoad = {
  scenario: SavedScenario;
  inspection: Extract<SavedScenarioLoadInspection, { status: "mismatch" }>;
  isCheckingHistorical: boolean;
  isSubmitting: boolean;
  historicalRuleset: TakeHomeTaxRuleset | null;
  historicalUnavailableReason: string | null;
  errorMessage: string | null;
};

const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Saved recently"
    : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(date);
};

async function readError(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
  return typeof body?.error === "string" ? body.error : "Unable to update saved scenarios.";
}

export function TakeHomePaySavedScenarios({
  input,
  activeRuleset = null,
  isHistoricalView = false,
  loadedScenarioUpdateTarget = null,
  onSwitchToLatestRules,
  onScenarioCreated,
  onScenarioUpdated,
  onScenarioSavedAsNew,
  onScenarioRenamed,
  onScenarioDeleted,
  onLoad,
}: Props) {
  const [scenarios, setScenarios] = useState<SavedScenario[]>([]);
  const [limit, setLimit] = useState(5);
  const [totalRetainedCount, setTotalRetainedCount] = useState(0);
  const [hiddenRetainedCount, setHiddenRetainedCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [name, setName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [scenarioPendingDeletion, setScenarioPendingDeletion] = useState<SavedScenario | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pendingVersionLoad, setPendingVersionLoad] = useState<PendingVersionLoad | null>(null);
  const [saveUpdatedDialogOpen, setSaveUpdatedDialogOpen] = useState(false);
  const [saveUpdatedError, setSaveUpdatedError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const deleteDialogRef = useRef<HTMLDivElement>(null);
  const cancelDeleteButtonRef = useRef<HTMLButtonElement>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement>(null);
  const loadTriggerRef = useRef<HTMLButtonElement>(null);
  const loadAbortRef = useRef<AbortController | null>(null);
  const activeUpdateTarget = useMemo(() => {
    if (!loadedScenarioUpdateTarget) return null;
    const live = scenarios.find((item) => item.id === loadedScenarioUpdateTarget.scenarioId);
    if (!live) return null;
    return {
      ...loadedScenarioUpdateTarget,
      scenarioName: live.name,
      updatedAt: live.updatedAt ?? loadedScenarioUpdateTarget.updatedAt,
    };
  }, [loadedScenarioUpdateTarget, scenarios]);
  const canUpdateExistingScenario = Boolean(activeUpdateTarget && input && !isHistoricalView);
  const canSaveNew = totalRetainedCount < limit;
  const isSaveDisabled =
    isSaving || !input || isHistoricalView || (!canUpdateExistingScenario && !canSaveNew);
  const remainingNameCharacters = SAVED_SCENARIO_NAME_MAX_LENGTH - name.length;
  const selected = useMemo(() => selectedSavedScenarios(scenarios, selectedIds), [scenarios, selectedIds]);
  const canCompare = canCompareSavedScenarios(selectedIds) && selected.length === selectedIds.length;
  const selectionAtLimit = selectedIds.length >= MAX_SAVED_SCENARIOS_TO_COMPARE;

  const refreshScenarios = useCallback(async (options?: { showLoading?: boolean }) => {
    const showLoading = options?.showLoading ?? false;
    if (showLoading) setIsLoading(true);
    try {
      const response = await fetch("/api/finance/take-home-pay-savings/scenarios", { cache: "no-store" });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as ApiList;
      const ordered = sortSavedScenariosByActivity(data.scenarios);
      const nextTotal =
        typeof data.totalRetainedCount === "number" ? data.totalRetainedCount : ordered.length;
      const nextHidden =
        typeof data.hiddenRetainedCount === "number"
          ? data.hiddenRetainedCount
          : Math.max(0, nextTotal - ordered.length);
      setScenarios(ordered);
      setLimit(data.limit);
      setTotalRetainedCount(nextTotal);
      setHiddenRetainedCount(nextHidden);
      setSelectedIds((current) => current.filter((id) => ordered.some((scenario) => scenario.id === id)));
    } catch (error) {
      if (showLoading) {
        setMessage(error instanceof Error ? error.message : "Unable to load saved scenarios.");
      }
    } finally {
      if (showLoading) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshScenarios({ showLoading: true });
    return () => {
      loadAbortRef.current?.abort();
    };
  }, [refreshScenarios]);

  useEffect(() => {
    if (!comparisonOpen) return;
    if (!canCompare) setComparisonOpen(false);
  }, [canCompare, comparisonOpen]);

  useEffect(() => {
    if (!scenarioPendingDeletion) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [scenarioPendingDeletion]);

  useEffect(() => {
    if (!scenarioPendingDeletion) return;
    const trigger = deleteTriggerRef.current;
    cancelDeleteButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!isDeleting) {
          setScenarioPendingDeletion(null);
          queueMicrotask(() => trigger?.focus());
        }
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = deleteDialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isDeleting, scenarioPendingDeletion]);

  async function createNewScenario(scenarioName: string): Promise<SavedScenario | null> {
    if (!input || isHistoricalView) return null;
    setIsSaving(true);
    setMessage(null);
    try {
      const response = await fetch("/api/finance/take-home-pay-savings/scenarios", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: scenarioName, input }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as {
        scenario: SavedScenario;
        limit: number;
        totalRetainedCount?: number;
        hiddenRetainedCount?: number;
      };
      setScenarios((current) => sortSavedScenariosByActivity([data.scenario, ...current]));
      setLimit(data.limit);
      setTotalRetainedCount((current) =>
        typeof data.totalRetainedCount === "number" ? data.totalRetainedCount : current + 1,
      );
      if (typeof data.hiddenRetainedCount === "number") {
        setHiddenRetainedCount(data.hiddenRetainedCount);
      }
      setName("");
      onScenarioCreated?.(data.scenario);
      setMessage(`Saved ${data.scenario.name}.`);
      nameInputRef.current?.focus();
      return data.scenario;
    } catch (error) {
      const errMessage = error instanceof Error ? error.message : "Unable to save scenario.";
      if (saveUpdatedDialogOpen) {
        setSaveUpdatedError(errMessage);
      } else {
        setMessage(errMessage);
      }
      return null;
    } finally {
      setIsSaving(false);
    }
  }

  async function save() {
    if (!input || isHistoricalView) return;
    if (activeUpdateTarget) {
      setSaveUpdatedError(null);
      setSaveUpdatedDialogOpen(true);
      return;
    }
    await createNewScenario(name);
  }

  const cancelSaveUpdatedDialog = useCallback(() => {
    if (isSaving) return;
    setSaveUpdatedDialogOpen(false);
    setSaveUpdatedError(null);
  }, [isSaving]);

  async function confirmSaveUpdated(
    decision: { choice: "update_existing" } | { choice: "save_as_new"; name: string },
  ) {
    if (!input || !activeUpdateTarget) return;
    if (decision.choice === "save_as_new") {
      setSaveUpdatedError(null);
      const saved = await createNewScenario(decision.name);
      if (saved) {
        setSaveUpdatedDialogOpen(false);
        setSaveUpdatedError(null);
        onScenarioSavedAsNew?.(saved);
      }
      return;
    }

    setIsSaving(true);
    setSaveUpdatedError(null);
    setMessage(null);
    try {
      const previousId = activeUpdateTarget.scenarioId;
      const response = await fetch(
        `/api/finance/take-home-pay-savings/scenarios/${encodeURIComponent(previousId)}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            input,
            expectedUpdatedAt: activeUpdateTarget.updatedAt,
          }),
        },
      );
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as {
        scenario: SavedScenario;
        limit: number;
        totalRetainedCount?: number;
        hiddenRetainedCount?: number;
      };
      setScenarios((current) =>
        sortSavedScenariosByActivity(
          current.map((item) => (item.id === previousId ? data.scenario : item)),
        ),
      );
      setSelectedIds((current) =>
        current.map((id) => (id === previousId ? data.scenario.id : id)),
      );
      setLimit(data.limit);
      if (typeof data.totalRetainedCount === "number") {
        setTotalRetainedCount(data.totalRetainedCount);
      }
      if (typeof data.hiddenRetainedCount === "number") {
        setHiddenRetainedCount(data.hiddenRetainedCount);
      }
      setName("");
      setSaveUpdatedDialogOpen(false);
      setSaveUpdatedError(null);
      onScenarioUpdated?.(data.scenario);
      setMessage(
        `Updated ${data.scenario.name} using ${formatTaxRulesetVersionLabel(activeUpdateTarget.updatedTaxYear, activeUpdateTarget.updatedVersion)}.`,
      );
      queueMicrotask(() => saveButtonRef.current?.focus());
    } catch (error) {
      setSaveUpdatedError(
        error instanceof Error ? error.message : "Unable to update saved scenario.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function rename(scenario: SavedScenario) {
    try {
      const response = await fetch(
        `/api/finance/take-home-pay-savings/scenarios/${encodeURIComponent(scenario.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: renameValue }),
        },
      );
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { scenario: SavedScenario };
      setScenarios((current) =>
        sortSavedScenariosByActivity(
          current.map((item) => (item.id === scenario.id ? data.scenario : item)),
        ),
      );
      onScenarioRenamed?.(data.scenario);
      setRenamingId(null);
      setMessage(`Renamed to ${data.scenario.name}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to rename scenario.");
    }
  }

  async function confirmDelete() {
    if (!scenarioPendingDeletion) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch(
        `/api/finance/take-home-pay-savings/scenarios/${encodeURIComponent(scenarioPendingDeletion.id)}`,
        { method: "DELETE" },
      );
      if (!response.ok) throw new Error(await readError(response));
      const removed = scenarioPendingDeletion;
      setScenarios((current) => current.filter((scenario) => scenario.id !== removed.id));
      setSelectedIds((current) => current.filter((id) => id !== removed.id));
      setTotalRetainedCount((current) => Math.max(0, current - 1));
      onScenarioDeleted?.(removed.id);
      setScenarioPendingDeletion(null);
      setMessage(`Deleted ${removed.name}.`);
      // Refresh from server so deleting an accessible scenario immediately exposes
      // the next eligible retained scenario under the active tier quota.
      await refreshScenarios();
      queueMicrotask(() => deleteTriggerRef.current?.focus());
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Unable to delete scenario.");
    } finally {
      setIsDeleting(false);
    }
  }

  function handleLoadClick(scenario: SavedScenario, trigger: HTMLButtonElement) {
    loadTriggerRef.current = trigger;
    setMessage(null);
    const inspected = inspectSavedScenarioForLoad(scenario, activeRuleset ?? undefined);
    if (inspected.status === "invalid") {
      setMessage(inspected.error);
      return;
    }
    if (inspected.status === "match") {
      onLoad({ mode: "active", scenario, input: inspected.input });
      setMessage(`Loaded ${scenario.name}.`);
      return;
    }

    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;

    setPendingVersionLoad({
      scenario,
      inspection: inspected,
      isCheckingHistorical: true,
      isSubmitting: false,
      historicalRuleset: null,
      historicalUnavailableReason: null,
      errorMessage: null,
    });

    void (async () => {
      try {
        const response = await fetch(
          `/api/finance/take-home-pay-savings/scenarios/${encodeURIComponent(scenario.id)}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (!response.ok) {
          throw new Error(await readError(response));
        }
        const data = (await response.json()) as HistoricalLoadResponse;
        if (controller.signal.aborted) return;
        setPendingVersionLoad((current) => {
          if (!current || current.scenario.id !== scenario.id) return current;
          if (data.historicalRuleset.available) {
            return {
              ...current,
              scenario: data.scenario,
              isCheckingHistorical: false,
              historicalRuleset: data.historicalRuleset.ruleset,
              historicalUnavailableReason: null,
            };
          }
          return {
            ...current,
            scenario: data.scenario,
            isCheckingHistorical: false,
            historicalRuleset: null,
            historicalUnavailableReason: data.historicalRuleset.unavailableReason,
          };
        });
      } catch {
        if (controller.signal.aborted) return;
        setPendingVersionLoad((current) => {
          if (!current || current.scenario.id !== scenario.id) return current;
          return {
            ...current,
            isCheckingHistorical: false,
            historicalRuleset: null,
            historicalUnavailableReason:
              "The original tax ruleset for this saved scenario is unavailable or could not be verified.",
          };
        });
      }
    })();
  }

  const cancelVersionLoad = useCallback(() => {
    if (pendingVersionLoad?.isSubmitting) return;
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    setPendingVersionLoad(null);
  }, [pendingVersionLoad?.isSubmitting]);

  const confirmVersionLoad = useCallback(
    async (choice: SavedScenarioLoadChoice) => {
      if (!pendingVersionLoad || pendingVersionLoad.isSubmitting) return;
      const { scenario, inspection, historicalRuleset } = pendingVersionLoad;
      if (choice === "original") {
        if (!historicalRuleset) return;
        onLoad({
          mode: "historical",
          scenario,
          input: inspection.originalInput,
          ruleset: historicalRuleset,
        });
        setMessage(
          `Loaded ${scenario.name} using original ${formatTaxRulesetVersionLabel(inspection.originalTaxYear, inspection.originalVersion)}.`,
        );
        setPendingVersionLoad(null);
        return;
      }

      if (!inspection.latestRecalculation.available) return;

      if (choice === "latest_and_save") {
        setPendingVersionLoad((current) =>
          current ? { ...current, isSubmitting: true, errorMessage: null } : current,
        );
        try {
          const previousId = scenario.id;
          const response = await fetch(
            `/api/finance/take-home-pay-savings/scenarios/${encodeURIComponent(previousId)}`,
            {
              method: "PUT",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                input: inspection.latestRecalculation.input,
                expectedUpdatedAt: scenario.updatedAt ?? scenario.createdAt,
              }),
            },
          );
          if (!response.ok) throw new Error(await readError(response));
          const data = (await response.json()) as {
            scenario?: SavedScenario;
            limit?: number;
            totalRetainedCount?: number;
            hiddenRetainedCount?: number;
          };
          if (
            !data?.scenario?.id ||
            typeof data.scenario.input?.taxYear !== "number" ||
            typeof data.scenario.calculation?.rulesetVersion !== "string" ||
            typeof data.limit !== "number"
          ) {
            throw new Error("Unable to confirm saved scenario update.");
          }
          const persistedScenario = data.scenario;
          const persistedLimit = data.limit;
          setScenarios((current) =>
            sortSavedScenariosByActivity(
              current.map((item) => (item.id === previousId ? persistedScenario : item)),
            ),
          );
          setSelectedIds((current) =>
            current.map((id) => (id === previousId ? persistedScenario.id : id)),
          );
          setLimit(persistedLimit);
          if (typeof data.totalRetainedCount === "number") {
            setTotalRetainedCount(data.totalRetainedCount);
          }
          if (typeof data.hiddenRetainedCount === "number") {
            setHiddenRetainedCount(data.hiddenRetainedCount);
          }
          setName("");
          onLoad({
            mode: "active",
            scenario: persistedScenario,
            input: persistedScenario.input,
            ...(inspection.latestRecalculation.reconfirmationRequiredKeys
              ? {
                  reconfirmationRequiredKeys:
                    inspection.latestRecalculation.reconfirmationRequiredKeys,
                }
              : {}),
          });
          setMessage(
            `Scenario successfully updated and saved using ${formatTaxRulesetVersionLabel(persistedScenario.input.taxYear, persistedScenario.calculation.rulesetVersion)}.`,
          );
          setPendingVersionLoad(null);
        } catch (error) {
          setPendingVersionLoad((current) =>
            current
              ? {
                  ...current,
                  isSubmitting: false,
                  errorMessage:
                    error instanceof Error ? error.message : "Unable to update saved scenario.",
                }
              : current,
          );
        }
        return;
      }

      if (choice === "latest") {
        onLoad({
          mode: "latest",
          scenario,
          input: inspection.latestRecalculation.input,
          originalTaxYear: inspection.originalTaxYear,
          originalVersion: inspection.originalVersion,
          ...(inspection.latestRecalculation.reconfirmationRequiredKeys
            ? {
                reconfirmationRequiredKeys:
                  inspection.latestRecalculation.reconfirmationRequiredKeys,
              }
            : {}),
        });
        setName(scenario.name);
        setMessage(
          `Loaded ${scenario.name} using latest ${formatTaxRulesetVersionLabel(inspection.latestTaxYear, inspection.latestVersion)}. Original saved scenario was not changed.`,
        );
        setPendingVersionLoad(null);
      }
    },
    [onLoad, pendingVersionLoad],
  );

  function toggleSelection(id: string) {
    if (!selectedIds.includes(id) && selectionAtLimit) {
      setMessage("You can compare up to four saved scenarios. Remove one to select another.");
      return;
    }
    setSelectedIds((current) => toggleSavedScenarioComparisonSelection(current, id));
    setMessage(null);
  }

  function cancelDelete() {
    if (isDeleting) return;
    setScenarioPendingDeletion(null);
    queueMicrotask(() => deleteTriggerRef.current?.focus());
  }

  const deleteDialog =
    scenarioPendingDeletion && typeof document !== "undefined"
      ? createPortal(
          <div
            className={`${deleteDialogStyles.overlay} finance-scenario-delete-overlay`}
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) cancelDelete();
            }}
          >
            <div
              ref={deleteDialogRef}
              className={`${deleteDialogStyles.dialog} finance-scenario-delete-dialog`}
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-saved-scenario-title"
              aria-describedby="delete-saved-scenario-description"
            >
              <h2 id="delete-saved-scenario-title" className={deleteDialogStyles.title}>
                Delete saved scenario?
              </h2>
              <p className={`${deleteDialogStyles.name} finance-scenario-delete-name`}>
                {scenarioPendingDeletion.name}
              </p>
              <p id="delete-saved-scenario-description" className={deleteDialogStyles.body}>
                This action cannot be undone.
              </p>
              {deleteError ? (
                <p className={`${deleteDialogStyles.error} finance-scenario-delete-error`} role="alert">
                  {deleteError}
                </p>
              ) : null}
              {isDeleting ? (
                <p className={`${deleteDialogStyles.progress} finance-scenario-delete-progress`} role="status">
                  Deleting scenario…
                </p>
              ) : null}
              <div className={`${deleteDialogStyles.actions} finance-scenario-delete-actions`}>
                <button
                  ref={cancelDeleteButtonRef}
                  type="button"
                  className="btn-secondary"
                  onClick={cancelDelete}
                  disabled={isDeleting}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-danger-solid"
                  onClick={() => void confirmDelete()}
                  disabled={isDeleting}
                >
                  {isDeleting ? "Deleting…" : "Delete scenario"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <section id="saved-scenarios" className="finance-fidelity-scenarios" aria-label="Your saved scenarios">
      <header className="finance-scenarios-header">
        <div className="finance-scenarios-header-copy">
          <h2>Your Saved Scenarios</h2>
          <small>
            {hiddenRetainedCount > 0
              ? `${scenarios.length} of ${limit} shown · ${totalRetainedCount} retained`
              : `${scenarios.length} of ${limit} saved`}
          </small>
        </div>
        <button
          ref={saveButtonRef}
          type="submit"
          form="saved-scenario-form"
          className="finance-calc-reset btn-secondary finance-scenarios-save-action"
          disabled={isSaveDisabled}
        >
          {isSaving ? "Saving…" : "Save"}
        </button>
      </header>
      <form
        id="saved-scenario-form"
        className="finance-scenarios-save"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label htmlFor="saved-scenario-name">Scenario name</label>
        <div className="finance-scenarios-save-controls">
          <input
            ref={nameInputRef}
            id="saved-scenario-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={SAVED_SCENARIO_NAME_MAX_LENGTH}
            placeholder="e.g., Austin baseline"
            aria-describedby="saved-scenario-name-count"
          />
          <small id="saved-scenario-name-count">{remainingNameCharacters} characters remaining</small>
        </div>
      </form>
      {isHistoricalView ? (
        <div className={rulesetBannerStyles.historicalSaveNotice} role="status">
          <span>Viewing historical tax rules. Switch to latest tax rules to save a new scenario.</span>
          {onSwitchToLatestRules ? (
            <button
              type="button"
              className={rulesetBannerStyles.historicalSaveSwitchLink}
              onClick={onSwitchToLatestRules}
            >
              Switch to Latest Tax Rules
            </button>
          ) : null}
        </div>
      ) : null}
      {hiddenRetainedCount > 0 ? (
        <p
          className={rulesetBannerStyles.historicalSaveNotice}
          role="status"
          data-testid="saved-scenarios-quota-retention-notice"
        >
          Showing your {scenarios.length} most recently updated scenarios ({totalRetainedCount} retained in your account). Upgrade to Power for up to 20 saved scenarios, or delete an accessible scenario to surface the next one.
        </p>
      ) : null}
      {message ? (
        <p className="finance-scenarios-message" role="status">
          {message}
        </p>
      ) : null}
      <div className="finance-scenarios-list" aria-live="polite">
        {isLoading ? (
          <p className="finance-scenarios-empty">Loading saved scenarios…</p>
        ) : scenarios.length === 0 ? (
          <div className="finance-scenarios-empty">
            <b>Save your first scenario</b>
            <span>Capture this estimate so you can revisit it later.</span>
          </div>
        ) : (
          <>
            <div className="finance-scenario-list-header" aria-hidden="true">
              <span />
              <span>Scenario Name</span>
              <span>Last Update Date</span>
            </div>
            {scenarios.map((scenario) => (
              <article key={scenario.id} className="finance-scenario-row">
                {renamingId === scenario.id ? (
                  <form
                    className="finance-scenario-rename"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void rename(scenario);
                    }}
                  >
                    <label htmlFor={`rename-scenario-${scenario.id}`}>Rename scenario</label>
                    <input
                      id={`rename-scenario-${scenario.id}`}
                      value={renameValue}
                      onChange={(event) => setRenameValue(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          event.preventDefault();
                          setRenamingId(null);
                        }
                      }}
                      maxLength={SAVED_SCENARIO_NAME_MAX_LENGTH}
                      autoFocus
                    />
                    <small>{SAVED_SCENARIO_NAME_MAX_LENGTH - renameValue.length} characters remaining</small>
                    <div>
                      <button type="submit">Save</button>
                      <button type="button" onClick={() => setRenamingId(null)}>
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <label className="finance-scenario-compare">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(scenario.id)}
                        onChange={() => toggleSelection(scenario.id)}
                        disabled={!selectedIds.includes(scenario.id) && selectionAtLimit}
                      />
                      <span className="sr-only">Select {scenario.name} for comparison</span>
                    </label>
                    <div className="finance-scenario-details">
                      <b title={scenario.name}>{scenario.name}</b>
                    </div>
                    <small className="finance-scenario-date">{formatDate(getSavedScenarioActivityTimestamp(scenario))}</small>
                    <div className="finance-scenario-actions">
                      <button
                        type="button"
                        className="finance-scenario-action-load"
                        onClick={(event) => handleLoadClick(scenario, event.currentTarget)}
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        className="finance-scenario-action-rename"
                        onClick={() => {
                          setRenamingId(scenario.id);
                          setRenameValue(scenario.name);
                        }}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        className="finance-scenario-action-delete"
                        onClick={(event) => {
                          deleteTriggerRef.current = event.currentTarget;
                          setDeleteError(null);
                          setMessage(null);
                          setScenarioPendingDeletion(scenario);
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </>
                )}
              </article>
            ))}
          </>
        )}
      </div>
      {selected.length > 0 ? (
        <section
          className="finance-scenario-comparison-tray"
          role="region"
          aria-label="Selected scenarios for comparison"
        >
          <header>
            <b>Selected for Comparison</b>
            <span>
              {selected.length} of {MAX_SAVED_SCENARIOS_TO_COMPARE} selected
            </span>
          </header>
          <div className="finance-scenario-comparison-table-header" aria-hidden="true">
            <span>Scenario Name</span>
            <span>Actions</span>
          </div>
          <ul className="finance-scenario-comparison-selection-list">
            {selected.map((scenario) => (
              <li key={scenario.id}>
                <span title={scenario.name}>{scenario.name}</span>
                <button
                  type="button"
                  className="finance-calc-reset btn-secondary finance-scenarios-save-action finance-scenario-comparison-action finance-scenario-comparison-remove"
                  onClick={() => toggleSelection(scenario.id)}
                  aria-label={`Remove ${scenario.name} from comparison`}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <footer>
            <div>
              <button
                type="button"
                className="finance-calc-reset btn-secondary finance-scenarios-save-action finance-scenario-comparison-action finance-scenario-comparison-remove-all"
                onClick={() => setSelectedIds([])}
              >
                Remove All
              </button>
              <button
                type="button"
                className="finance-calc-reset btn-secondary finance-scenarios-save-action finance-scenario-comparison-action finance-scenario-compare-submit"
                disabled={!canCompare}
                onClick={() => setComparisonOpen(true)}
              >
                Compare
              </button>
            </div>
          </footer>
        </section>
      ) : null}
      {deleteDialog}
      <FinanceRulesetUpdateLoadDialog
        open={Boolean(pendingVersionLoad)}
        scenarioName={pendingVersionLoad?.scenario.name ?? ""}
        originalTaxYear={pendingVersionLoad?.inspection.originalTaxYear ?? 2026}
        originalVersion={pendingVersionLoad?.inspection.originalVersion ?? ""}
        latestTaxYear={pendingVersionLoad?.inspection.latestTaxYear ?? 2026}
        latestVersion={pendingVersionLoad?.inspection.latestVersion ?? ""}
        isCheckingHistorical={pendingVersionLoad?.isCheckingHistorical ?? false}
        historicalAvailable={Boolean(pendingVersionLoad?.historicalRuleset)}
        historicalUnavailableReason={pendingVersionLoad?.historicalUnavailableReason ?? null}
        latestAvailable={pendingVersionLoad?.inspection.latestRecalculation.available ?? false}
        latestUnavailableReason={
          pendingVersionLoad && !pendingVersionLoad.inspection.latestRecalculation.available
            ? pendingVersionLoad.inspection.latestRecalculation.reason
            : null
        }
        isSubmitting={pendingVersionLoad?.isSubmitting ?? false}
        errorMessage={pendingVersionLoad?.errorMessage ?? null}
        onCancel={cancelVersionLoad}
        onConfirm={(choice) => void confirmVersionLoad(choice)}
        returnFocusToRef={loadTriggerRef}
      />
      <FinanceSaveUpdatedScenarioDialog
        open={Boolean(saveUpdatedDialogOpen && activeUpdateTarget)}
        existingScenarioName={activeUpdateTarget?.scenarioName ?? ""}
        previousTaxYear={activeUpdateTarget?.previousTaxYear ?? 2026}
        previousVersion={activeUpdateTarget?.previousVersion ?? ""}
        updatedTaxYear={activeUpdateTarget?.updatedTaxYear ?? 2026}
        updatedVersion={activeUpdateTarget?.updatedVersion ?? ""}
        savedCount={totalRetainedCount}
        limit={limit}
        initialNewName={name}
        isSubmitting={isSaving}
        errorMessage={saveUpdatedError}
        onCancel={cancelSaveUpdatedDialog}
        onConfirm={(decision) => void confirmSaveUpdated(decision)}
        returnFocusToRef={saveButtonRef}
      />
      <TakeHomePayScenarioComparison
        scenarios={selected}
        open={comparisonOpen}
        onClose={() => setComparisonOpen(false)}
      />
    </section>
  );
}
