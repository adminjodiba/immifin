"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import deleteDialogStyles from "./TakeHomePaySavedScenarioDeleteDialog.module.css";
import rulesetBannerStyles from "./TakeHomePayRulesetBanner.module.css";
import { FinanceRulesetUpdateLoadDialog } from "@/components/finance/FinanceRulesetUpdateLoadDialog";
import {
  formatTaxRulesetVersionLabel,
  type SavedScenarioLoadChoice,
} from "@/lib/finance/rulesetVersioning";
import {
  SAVED_SCENARIO_NAME_MAX_LENGTH,
  getSavedScenarioActivityTimestamp,
  sortSavedScenariosByActivity,
} from "@/lib/finance/savedScenarios";
import type {
  StateLocalTaxFilingStatus,
  StateLocalTaxResult,
} from "@/lib/finance/stateLocalTax/types";
import type { StateOrDistrictCode } from "@/lib/finance/taxEngine2026/contracts";

export type SavedLocationItem = {
  id: string;
  name: string;
  taxYear: number;
  filingStatus: StateLocalTaxFilingStatus;
  location: {
    stateCode: StateOrDistrictCode;
    countyFips?: string | null;
    countyName?: string | null;
    zipCode?: string | null;
  };
  result?: StateLocalTaxResult;
  createdAt: string;
  updatedAt?: string;
};

export type LoadedLocationPayload = {
  scenario: SavedLocationItem;
  result: StateLocalTaxResult;
  mode: "active" | "historical";
  versionLabel?: string;
};

type PendingRulesetLoad = {
  scenario: SavedLocationItem;
  originalTaxYear: number;
  originalVersion: string;
  latestTaxYear: number;
  latestVersion: string;
  historicalAvailable: boolean;
  historicalUnavailableReason: string | null;
  historicalResult: StateLocalTaxResult | null;
  latestAvailable: boolean;
  latestUnavailableReason: string | null;
  isSubmitting: boolean;
  errorMessage: string | null;
};

type Props = {
  items: readonly SavedLocationItem[];
  limit: number;
  totalRetainedCount: number;
  hiddenRetainedCount: number;
  isLoading: boolean;
  formatLocation: (loc: SavedLocationItem["location"]) => string;
  onLoaded: (payload: LoadedLocationPayload) => void;
  onRefresh: () => Promise<void>;
};

const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Saved recently"
    : new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }).format(date);
};

export function StateLocalTaxSavedLocations({
  items,
  limit,
  totalRetainedCount,
  hiddenRetainedCount,
  isLoading,
  formatLocation,
  onLoaded,
  onRefresh,
}: Props) {
  const ordered = sortSavedScenariosByActivity(items);

  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState<string>("");
  const [renamingSubmitting, setRenamingSubmitting] = useState<boolean>(false);
  const [pendingDeletion, setPendingDeletion] = useState<SavedLocationItem | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingRulesetLoad, setPendingRulesetLoad] = useState<PendingRulesetLoad | null>(null);

  const deleteDialogRef = useRef<HTMLDivElement>(null);
  const cancelDeleteButtonRef = useRef<HTMLButtonElement>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement>(null);
  const loadTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!pendingDeletion) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [pendingDeletion]);

  useEffect(() => {
    if (!pendingDeletion) return;
    const trigger = deleteTriggerRef.current;
    cancelDeleteButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!isDeleting) {
          setPendingDeletion(null);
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
  }, [isDeleting, pendingDeletion]);

  async function handleLoadClick(item: SavedLocationItem, trigger: HTMLButtonElement) {
    if (loadingId) return;
    loadTriggerRef.current = trigger;
    setLoadingId(item.id);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const resp = await fetch(
        `/api/finance/state-local-tax/scenarios/${encodeURIComponent(item.id)}`,
        { cache: "no-store" },
      );
      const data = (await resp.json()) as {
        scenario?: SavedLocationItem;
        rulesetStatus?: "match" | "mismatch";
        result?: StateLocalTaxResult | null;
        originalTaxYear?: number;
        originalVersion?: string;
        latestTaxYear?: number;
        latestVersion?: string;
        historicalAvailable?: boolean;
        historicalUnavailableReason?: string | null;
        historicalResult?: StateLocalTaxResult | null;
        latestAvailable?: boolean;
        latestUnavailableReason?: string | null;
        error?: string;
      };

      if (!resp.ok) {
        setErrorMessage(data.error ?? "Unable to load this saved location right now.");
        return;
      }

      const targetScenario = data.scenario ?? item;

      if (data.rulesetStatus === "mismatch") {
        setPendingRulesetLoad({
          scenario: targetScenario,
          originalTaxYear: data.originalTaxYear ?? targetScenario.taxYear,
          originalVersion: data.originalVersion ?? "Unknown",
          latestTaxYear: data.latestTaxYear ?? targetScenario.taxYear,
          latestVersion: data.latestVersion ?? "Latest",
          historicalAvailable: Boolean(data.historicalAvailable && data.historicalResult),
          historicalUnavailableReason: data.historicalUnavailableReason ?? null,
          historicalResult: data.historicalResult ?? null,
          latestAvailable: data.latestAvailable ?? true,
          latestUnavailableReason: data.latestUnavailableReason ?? null,
          isSubmitting: false,
          errorMessage: null,
        });
        return;
      }

      if (!data.result) {
        setErrorMessage("Unable to load complete calculation results for this saved location.");
        return;
      }

      onLoaded({
        scenario: targetScenario,
        result: data.result,
        mode: "active",
      });
      setStatusMessage(`Loaded ${targetScenario.name}.`);
    } catch {
      setErrorMessage("Network error while loading saved location.");
    } finally {
      setLoadingId(null);
    }
  }

  async function handleConfirmRulesetLoad(choice: SavedScenarioLoadChoice) {
    if (!pendingRulesetLoad || pendingRulesetLoad.isSubmitting) return;
    const {
      scenario,
      originalTaxYear,
      originalVersion,
      latestTaxYear,
      latestVersion,
      historicalResult,
    } = pendingRulesetLoad;

    if (choice === "original") {
      if (!historicalResult) return;
      const versionLabel = formatTaxRulesetVersionLabel(originalTaxYear, originalVersion);
      onLoaded({
        scenario,
        result: historicalResult,
        mode: "historical",
        versionLabel,
      });
      setStatusMessage(`Loaded ${scenario.name} using original ${versionLabel}.`);
      setPendingRulesetLoad(null);
      return;
    }

    setPendingRulesetLoad((current) =>
      current ? { ...current, isSubmitting: true, errorMessage: null } : current,
    );

    try {
      if (choice === "latest") {
        const resp = await fetch("/api/finance/state-local-tax/calculate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            taxYear: scenario.taxYear,
            filingStatus: scenario.filingStatus,
            location: {
              stateCode: scenario.location.stateCode,
              countyFips: scenario.location.countyFips ?? null,
              countyName: scenario.location.countyName ?? null,
              zipCode: scenario.location.zipCode ?? null,
            },
          }),
        });
        const data = (await resp.json()) as { result?: StateLocalTaxResult; error?: string };
        if (!resp.ok || !data.result) {
          throw new Error(data.error ?? "Unable to recalculate using the latest tax rules.");
        }
        const versionLabel = formatTaxRulesetVersionLabel(latestTaxYear, latestVersion);
        onLoaded({
          scenario,
          result: data.result,
          mode: "active",
          versionLabel,
        });
        setStatusMessage(
          `Loaded ${scenario.name} using latest ${versionLabel}. Original saved location was not changed.`,
        );
        setPendingRulesetLoad(null);
        return;
      }

      // choice === "latest_and_save"
      const resp = await fetch(
        `/api/finance/state-local-tax/scenarios/${encodeURIComponent(scenario.id)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
        },
      );
      const data = (await resp.json()) as {
        scenario?: SavedLocationItem;
        result?: StateLocalTaxResult;
        error?: string;
      };
      if (!resp.ok || !data.result) {
        throw new Error(data.error ?? "Unable to update and save using the latest tax rules.");
      }
      const updatedScenario = data.scenario ?? scenario;
      const versionLabel = formatTaxRulesetVersionLabel(latestTaxYear, latestVersion);
      onLoaded({
        scenario: updatedScenario,
        result: data.result,
        mode: "active",
        versionLabel,
      });
      setStatusMessage(
        `Updated and saved ${updatedScenario.name} using ${versionLabel}.`,
      );
      setPendingRulesetLoad(null);
      await onRefresh();
    } catch (err) {
      setPendingRulesetLoad((current) =>
        current
          ? {
              ...current,
              isSubmitting: false,
              errorMessage:
                err instanceof Error
                  ? err.message
                  : "Unable to complete saved location load.",
            }
          : current,
      );
    }
  }

  async function handleRenameSubmit(item: SavedLocationItem) {
    if (renamingSubmitting) return;
    setRenamingSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const resp = await fetch(
        `/api/finance/state-local-tax/scenarios/${encodeURIComponent(item.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: renameValue }),
        },
      );
      const data = (await resp.json()) as { scenario?: SavedLocationItem; error?: string };
      if (!resp.ok || !data.scenario) {
        setErrorMessage(data.error ?? "Unable to rename saved location.");
        return;
      }
      setRenamingId(null);
      setStatusMessage(`Renamed to ${data.scenario.name}.`);
      await onRefresh();
    } catch {
      setErrorMessage("Network error while renaming saved location.");
    } finally {
      setRenamingSubmitting(false);
    }
  }

  function cancelDelete() {
    if (isDeleting) return;
    setPendingDeletion(null);
    queueMicrotask(() => deleteTriggerRef.current?.focus());
  }

  async function confirmDelete() {
    if (!pendingDeletion || isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    setStatusMessage(null);
    try {
      const resp = await fetch(
        `/api/finance/state-local-tax/scenarios/${encodeURIComponent(pendingDeletion.id)}`,
        { method: "DELETE" },
      );
      if (!resp.ok) {
        const body = (await resp.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "Unable to delete saved location.");
      }
      const removedName = pendingDeletion.name;
      setPendingDeletion(null);
      setStatusMessage(`Deleted ${removedName}.`);
      await onRefresh();
      queueMicrotask(() => deleteTriggerRef.current?.focus());
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Unable to delete saved location.");
    } finally {
      setIsDeleting(false);
    }
  }

  const deleteDialog =
    pendingDeletion && typeof document !== "undefined"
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
              aria-labelledby="delete-saved-location-title"
              aria-describedby="delete-saved-location-description"
            >
              <h2 id="delete-saved-location-title" className={deleteDialogStyles.title}>
                Delete saved location?
              </h2>
              <p className={`${deleteDialogStyles.name} finance-scenario-delete-name`}>
                {pendingDeletion.name}
              </p>
              <p id="delete-saved-location-description" className={deleteDialogStyles.body}>
                This action cannot be undone.
              </p>
              {deleteError ? (
                <p
                  className={`${deleteDialogStyles.error} finance-scenario-delete-error`}
                  role="alert"
                >
                  {deleteError}
                </p>
              ) : null}
              {isDeleting ? (
                <p
                  className={`${deleteDialogStyles.progress} finance-scenario-delete-progress`}
                  role="status"
                >
                  Deleting location…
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
                  {isDeleting ? "Deleting…" : "Delete location"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <section
      id="saved-locations"
      aria-label="Your saved locations"
      className="finance-fidelity-scenarios w-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3.5">
        <div>
          <h2 className="text-base font-bold text-slate-900">Your Saved Locations</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            {hiddenRetainedCount > 0
              ? `${ordered.length} of ${limit} shown · ${totalRetainedCount} retained`
              : `${ordered.length} of ${limit} saved`}
          </p>
        </div>
      </div>

      {hiddenRetainedCount > 0 ? (
        <p
          className={`mt-3 ${rulesetBannerStyles.historicalSaveNotice}`}
          role="status"
          data-testid="saved-locations-quota-retention-notice"
        >
          Showing your {ordered.length} most recently updated locations ({totalRetainedCount} retained in your account). Upgrade to Power for up to 20 saved locations, or delete an accessible location to surface the next one.
        </p>
      ) : null}

      {errorMessage ? (
        <p
          role="alert"
          className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          {errorMessage}
        </p>
      ) : null}

      {statusMessage ? (
        <p
          role="status"
          className="mt-3 rounded-md border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs text-sky-900"
        >
          {statusMessage}
        </p>
      ) : null}

      <div className="mt-3" aria-live="polite">
        {isLoading ? (
          <p className="py-4 text-sm text-slate-600">Loading saved locations…</p>
        ) : ordered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/60 px-4 py-6 text-center">
            <p className="text-sm font-semibold text-slate-800">Save your first location</p>
            <p className="mt-1 text-xs text-slate-600">
              Select a location above and click Save Location to store it here for quick loading and comparison.
            </p>
          </div>
        ) : (
          <div className="w-full overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[52rem] table-fixed border-collapse text-left text-sm">
              <colgroup>
                <col className="w-[30%]" />
                <col className="w-[35%]" />
                <col className="w-[10%]" />
                <col className="w-[10%]" />
                <col className="w-[15%]" />
              </colgroup>
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <th className="whitespace-nowrap px-4 py-2.5">Location Name</th>
                  <th className="whitespace-nowrap px-4 py-2.5">Geography</th>
                  <th className="whitespace-nowrap px-4 py-2.5">Filing Status</th>
                  <th className="whitespace-nowrap px-4 py-2.5">Last Updated</th>
                  <th className="whitespace-nowrap px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {ordered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/60">
                    {renamingId === item.id ? (
                      <td colSpan={5} className="px-4 py-3">
                        <form
                          className="flex flex-wrap items-center gap-2.5"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void handleRenameSubmit(item);
                          }}
                        >
                          <label htmlFor={`rename-location-${item.id}`} className="sr-only">
                            Rename saved location
                          </label>
                          <input
                            id={`rename-location-${item.id}`}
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
                            className="h-9 min-w-[14rem] flex-1 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900"
                          />
                          <span className="text-xs text-slate-500 whitespace-nowrap">
                            {SAVED_SCENARIO_NAME_MAX_LENGTH - renameValue.length} chars left
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="submit"
                              disabled={renamingSubmitting || !renameValue.trim()}
                              className="btn-primary !min-h-[36px] !px-3.5 !py-1.5 !text-xs"
                            >
                              {renamingSubmitting ? "Saving…" : "Save"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingId(null)}
                              disabled={renamingSubmitting}
                              className="btn-secondary !min-h-[36px] !px-3 !py-1.5 !text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      </td>
                    ) : (
                      <>
                        <td className="break-words px-4 py-2.5 font-semibold text-slate-900">
                          {item.name}
                        </td>
                        <td className="break-words px-4 py-2.5 text-slate-700">
                          {formatLocation(item.location)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">
                          {item.filingStatus === "single" ? "Single" : "Married Filing Jointly"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                          {formatDate(getSavedScenarioActivityTimestamp(item))}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          <div className="finance-scenario-actions w-full justify-end">
                            <button
                              type="button"
                              onClick={(event) =>
                                void handleLoadClick(item, event.currentTarget)
                              }
                              disabled={loadingId !== null}
                              className="finance-scenario-action-load"
                            >
                              {loadingId === item.id ? "Loading…" : "Load"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setErrorMessage(null);
                                setStatusMessage(null);
                                setRenamingId(item.id);
                                setRenameValue(item.name);
                              }}
                              disabled={loadingId !== null}
                              className="finance-scenario-action-rename"
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              onClick={(event) => {
                                deleteTriggerRef.current = event.currentTarget;
                                setDeleteError(null);
                                setErrorMessage(null);
                                setStatusMessage(null);
                                setPendingDeletion(item);
                              }}
                              disabled={loadingId !== null}
                              className="finance-scenario-action-delete"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {deleteDialog}

      <FinanceRulesetUpdateLoadDialog
        open={Boolean(pendingRulesetLoad)}
        scenarioName={pendingRulesetLoad?.scenario.name ?? ""}
        originalTaxYear={pendingRulesetLoad?.originalTaxYear ?? 2026}
        originalVersion={pendingRulesetLoad?.originalVersion ?? ""}
        latestTaxYear={pendingRulesetLoad?.latestTaxYear ?? 2026}
        latestVersion={pendingRulesetLoad?.latestVersion ?? ""}
        isCheckingHistorical={false}
        historicalAvailable={pendingRulesetLoad?.historicalAvailable ?? false}
        historicalUnavailableReason={pendingRulesetLoad?.historicalUnavailableReason ?? null}
        latestAvailable={pendingRulesetLoad?.latestAvailable ?? true}
        latestUnavailableReason={pendingRulesetLoad?.latestUnavailableReason ?? null}
        isSubmitting={pendingRulesetLoad?.isSubmitting ?? false}
        errorMessage={pendingRulesetLoad?.errorMessage ?? null}
        onCancel={() => {
          if (!pendingRulesetLoad?.isSubmitting) {
            setPendingRulesetLoad(null);
          }
        }}
        onConfirm={(choice) => void handleConfirmRulesetLoad(choice)}
        returnFocusToRef={loadTriggerRef}
      />
    </section>
  );
}
