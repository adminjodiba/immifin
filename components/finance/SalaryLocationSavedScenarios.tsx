"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import deleteDialogStyles from "./TakeHomePaySavedScenarioDeleteDialog.module.css";
import rulesetBannerStyles from "./TakeHomePayRulesetBanner.module.css";
import {
  SAVED_SCENARIO_NAME_MAX_LENGTH,
  getSavedScenarioActivityTimestamp,
  sortSavedScenariosByActivity,
  validateScenarioName,
} from "@/lib/finance/savedScenarios";
import type { SalaryLocationSavedScenario } from "@/lib/finance/salaryLocation/savedScenarios";

type Props = {
  readonly items: readonly SalaryLocationSavedScenario[];
  readonly limit: number;
  readonly totalRetainedCount: number;
  readonly hiddenRetainedCount: number;
  readonly isLoading: boolean;
  readonly resetSignal?: number;
  readonly onLoad: (scenario: SalaryLocationSavedScenario) => void;
  readonly onRefresh: () => Promise<void>;
};

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Saved recently"
    : new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }).format(date);
}

function formatUsd(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

const FILING_STATUS_LABELS: Readonly<Record<string, string>> = {
  single: "Single",
  marriedFilingJointly: "Married Filing Jointly",
  marriedFilingSeparately: "Married Filing Separately",
  headOfHousehold: "Head of Household",
};

export function SalaryLocationSavedScenarios({
  items,
  limit,
  totalRetainedCount,
  hiddenRetainedCount,
  isLoading,
  resetSignal = 0,
  onLoad,
  onRefresh,
}: Props) {
  const ordered = sortSavedScenariosByActivity(items);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [submittingRename, setSubmittingRename] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<SalaryLocationSavedScenario | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (resetSignal === 0) return;
    setRenamingId(null);
    setRenameValue("");
    setRenameError(null);
    setPendingDelete(null);
    setStatusMessage(null);
    setErrorMessage(null);
  }, [resetSignal]);

  async function handleRenameSubmit(scenarioId: string) {
    const check = validateScenarioName(renameValue);
    if (!check.ok) {
      setRenameError(check.error ?? "Invalid name.");
      return;
    }
    setSubmittingRename(true);
    setRenameError(null);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch(
        `/api/finance/salary-location-comparison/scenarios/${encodeURIComponent(scenarioId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: check.name }),
        },
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setRenameError(data.error ?? "Unable to rename scenario.");
        return;
      }
      setRenamingId(null);
      setStatusMessage(`Renamed to ${check.name}.`);
      await onRefresh();
    } catch {
      setRenameError("Network error while renaming scenario.");
    } finally {
      setSubmittingRename(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!pendingDelete) return;
    setDeleting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch(
        `/api/finance/salary-location-comparison/scenarios/${encodeURIComponent(pendingDelete.id)}`,
        { method: "DELETE" },
      );
      if (res.ok) {
        const removedName = pendingDelete.name;
        setPendingDelete(null);
        setStatusMessage(`Deleted ${removedName}.`);
        await onRefresh();
      } else {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMessage(data.error ?? "Unable to delete saved scenario.");
      }
    } catch {
      setErrorMessage("Network error while deleting saved scenario.");
    } finally {
      setDeleting(false);
    }
  }

  if (ordered.length === 0) {
    return null;
  }

  return (
    <section
      id="saved-scenarios-section"
      aria-label="Your Saved Scenarios"
      aria-busy={isLoading}
      className="finance-fidelity-scenarios w-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3.5">
        <div>
          <h2 className="text-base font-bold text-slate-900">Your Saved Scenarios</h2>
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
          data-testid="saved-scenarios-quota-retention-notice"
        >
          Showing your {ordered.length} most recently updated scenarios ({totalRetainedCount}{" "}
          retained in your account). Upgrade to Power for up to 20 saved scenarios, or delete an
          accessible scenario to surface the next one.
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
        <div className="w-full overflow-x-auto rounded-lg border border-slate-200">
          <table
            className="w-full min-w-[52rem] table-fixed border-collapse text-left text-sm"
            aria-label="Saved salary and location comparisons"
          >
              <colgroup>
                <col className="w-[23%]" />
                <col className="w-[24%]" />
                <col className="w-[19%]" />
                <col className="w-[12%]" />
                <col className="w-[22%]" />
              </colgroup>
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <th className="whitespace-nowrap px-3.5 py-2.5">Scenario Name</th>
                  <th className="whitespace-nowrap px-3.5 py-2.5">Comparison</th>
                  <th className="whitespace-nowrap px-3 py-2.5">Filing Status</th>
                  <th className="whitespace-nowrap px-3 py-2.5">Last Updated</th>
                  <th className="whitespace-nowrap px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {ordered.map((item) => {
                  const isRenaming = renamingId === item.id;
                  const locA = item.input.locationA;
                  const locB = item.input.locationB;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/60">
                      {isRenaming ? (
                        <td colSpan={5} className="px-4 py-3">
                          <form
                            className="flex flex-wrap items-center gap-2.5"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void handleRenameSubmit(item.id);
                            }}
                          >
                            <label htmlFor={`salary-location-rename-${item.id}`} className="sr-only">
                              Rename scenario
                            </label>
                            <input
                              id={`salary-location-rename-${item.id}`}
                              type="text"
                              value={renameValue}
                              maxLength={SAVED_SCENARIO_NAME_MAX_LENGTH}
                              autoFocus
                              onChange={(event) => setRenameValue(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === "Escape") {
                                  event.preventDefault();
                                  setRenamingId(null);
                                  setRenameError(null);
                                }
                              }}
                              className="h-9 min-w-[14rem] flex-1 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900"
                            />
                            <span className="whitespace-nowrap text-xs text-slate-500">
                              {SAVED_SCENARIO_NAME_MAX_LENGTH - renameValue.length} chars left
                            </span>
                            {renameError ? (
                              <span role="alert" className="text-xs font-medium text-rose-700">
                                {renameError}
                              </span>
                            ) : null}
                            <div className="flex items-center gap-2">
                              <button
                                type="submit"
                                disabled={submittingRename || !renameValue.trim()}
                                className="btn-primary !min-h-[36px] !px-3.5 !py-1.5 !text-xs"
                              >
                                {submittingRename ? "Saving…" : "Save"}
                              </button>
                              <button
                                type="button"
                                disabled={submittingRename}
                                onClick={() => {
                                  setRenamingId(null);
                                  setRenameError(null);
                                }}
                                className="btn-secondary !min-h-[36px] !px-3 !py-1.5 !text-xs"
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        </td>
                      ) : (
                        <>
                          <td className="break-words px-3.5 py-2.5 font-semibold text-slate-900">
                            {item.name}
                          </td>
                          <td className="break-words px-3.5 py-2.5 text-slate-700">
                            {locA.stateCode} ({formatUsd(item.result?.locationA?.grossAnnualCents)})
                            {" vs "}
                            {locB.stateCode} ({formatUsd(item.result?.locationB?.grossAnnualCents)})
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-slate-700">
                            {FILING_STATUS_LABELS[item.input.filingStatus] ??
                              item.input.filingStatus}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                            {formatDate(getSavedScenarioActivityTimestamp(item))}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-right">
                            <div className="finance-scenario-actions w-full justify-end">
                              <button
                                type="button"
                                className="finance-scenario-action-load"
                                onClick={() => onLoad(item)}
                              >
                                Load
                              </button>
                              <button
                                type="button"
                                className="finance-scenario-action-rename"
                                onClick={() => {
                                  setErrorMessage(null);
                                  setStatusMessage(null);
                                  setRenamingId(item.id);
                                  setRenameValue(item.name);
                                  setRenameError(null);
                                }}
                              >
                                Rename
                              </button>
                              <button
                                type="button"
                                className="finance-scenario-action-delete"
                                onClick={() => {
                                  setErrorMessage(null);
                                  setStatusMessage(null);
                                  setPendingDelete(item);
                                }}
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
      </div>

      {pendingDelete && typeof document !== "undefined"
        ? createPortal(
            <div
              className={`${deleteDialogStyles.overlay} finance-scenario-delete-overlay`}
              role="presentation"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget && !deleting) {
                  setPendingDelete(null);
                }
              }}
            >
              <div
                className={`${deleteDialogStyles.dialog} finance-scenario-delete-dialog`}
                role="dialog"
                aria-modal="true"
                aria-labelledby="delete-salary-location-scenario-title"
                aria-describedby="delete-salary-location-scenario-description"
              >
                <h2
                  id="delete-salary-location-scenario-title"
                  className={deleteDialogStyles.title}
                >
                  Delete saved scenario?
                </h2>
                <p className={`${deleteDialogStyles.name} finance-scenario-delete-name`}>
                  {pendingDelete.name}
                </p>
                <p
                  id="delete-salary-location-scenario-description"
                  className={deleteDialogStyles.body}
                >
                  This action cannot be undone.
                </p>
                <div className={`${deleteDialogStyles.actions} finance-scenario-delete-actions`}>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setPendingDelete(null)}
                    className="btn-secondary"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleDeleteConfirm()}
                    className="btn-danger-solid"
                  >
                    {deleting ? "Deleting…" : "Delete scenario"}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}
