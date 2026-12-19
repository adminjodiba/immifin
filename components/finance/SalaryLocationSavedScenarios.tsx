"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import deleteDialogStyles from "./TakeHomePaySavedScenarioDeleteDialog.module.css";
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

export function SalaryLocationSavedScenarios({
  items,
  limit,
  totalRetainedCount,
  hiddenRetainedCount,
  isLoading,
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

  async function handleRenameSubmit(scenarioId: string) {
    const check = validateScenarioName(renameValue);
    if (!check.ok) {
      setRenameError(check.error ?? "Invalid name.");
      return;
    }
    setSubmittingRename(true);
    setRenameError(null);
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
      await onRefresh();
    } finally {
      setSubmittingRename(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/finance/salary-location-comparison/scenarios/${encodeURIComponent(pendingDelete.id)}`,
        { method: "DELETE" },
      );
      if (res.ok) {
        setPendingDelete(null);
        await onRefresh();
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section
      id="saved-scenarios-section"
      aria-label="Your Saved Scenarios"
      className="mt-6 w-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Your Saved Scenarios</h2>
          <p className="text-xs text-slate-500">
            Showing {ordered.length} of {limit} accessible saved comparisons ({totalRetainedCount} total retained).
          </p>
        </div>
      </div>

      {hiddenRetainedCount > 0 ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {hiddenRetainedCount} older saved scenario{hiddenRetainedCount > 1 ? "s are" : " is"}{" "}
          retained safely in your account outside your current plan quota. Upgrade or delete an
          accessible scenario to view them.
        </p>
      ) : null}

      {isLoading ? (
        <p className="mt-4 text-sm text-slate-500">Loading saved scenarios…</p>
      ) : ordered.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">
          No saved comparisons yet. Run a comparison and click <strong>Save Scenario</strong> to store it here.
        </p>
      ) : (
        <div className="mt-4 w-full overflow-x-auto">
          <table className="w-full table-fixed border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="w-[30%] py-2 pr-3">Scenario Name</th>
                <th className="w-[35%] py-2 pr-3">Comparison Summary</th>
                <th className="w-[10%] py-2 pr-3">Saved</th>
                <th className="w-[10%] py-2 pr-3">Updated</th>
                <th className="w-[15%] py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ordered.map((item) => {
                const isRenaming = renamingId === item.id;
                const locA = item.input.locationA;
                const locB = item.input.locationB;
                return (
                  <tr key={item.id} className="align-middle hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 font-medium text-slate-900">
                      {isRenaming ? (
                        <div className="flex flex-col gap-1">
                          <input
                            type="text"
                            value={renameValue}
                            maxLength={SAVED_SCENARIO_NAME_MAX_LENGTH}
                            onChange={(e) => setRenameValue(e.target.value)}
                            className="h-9 w-full rounded-md border border-slate-300 px-2.5 text-sm text-slate-900"
                            aria-label="New scenario name"
                          />
                          {renameError ? (
                            <span className="text-xs text-rose-600">{renameError}</span>
                          ) : null}
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={submittingRename}
                              onClick={() => void handleRenameSubmit(item.id)}
                              className="btn-primary !px-2.5 !py-1 !text-xs"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(null);
                                setRenameError(null);
                              }}
                              className="btn-secondary !px-2.5 !py-1 !text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <span className="break-words">{item.name}</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-slate-600">
                      {locA.stateCode} ({formatUsd(item.result?.locationA?.grossAnnualCents)}) vs{" "}
                      {locB.stateCode} ({formatUsd(item.result?.locationB?.grossAnnualCents)})
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-slate-500">
                      {formatDate(item.createdAt)}
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-slate-500">
                      {formatDate(getSavedScenarioActivityTimestamp(item))}
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onLoad(item)}
                          className="finance-scenario-action-load rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(item.id);
                            setRenameValue(item.name);
                            setRenameError(null);
                          }}
                          className="finance-scenario-action-rename rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete(item)}
                          className="finance-scenario-action-delete rounded-md border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pendingDelete && typeof document !== "undefined"
        ? createPortal(
            <div
              className={deleteDialogStyles.backdrop}
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-salary-location-scenario-title"
            >
              <div className={deleteDialogStyles.dialog}>
                <h3
                  id="delete-salary-location-scenario-title"
                  className={deleteDialogStyles.title}
                >
                  Delete saved scenario?
                </h3>
                <p className={deleteDialogStyles.body}>
                  Permanently delete <strong>{pendingDelete.name}</strong>? This action cannot be
                  undone.
                </p>
                <div className={deleteDialogStyles.actions}>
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
                    className={deleteDialogStyles.confirmButton}
                  >
                    {deleting ? "Deleting…" : "Delete"}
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
