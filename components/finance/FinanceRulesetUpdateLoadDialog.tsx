"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import styles from "./FinanceRulesetUpdateLoadDialog.module.css";
import {
  formatTaxRulesetVersionLabel,
  type SavedScenarioLoadChoice,
} from "@/lib/finance/rulesetVersioning";

export type FinanceRulesetUpdateLoadDialogProps = {
  open: boolean;
  scenarioName: string;
  originalTaxYear: number;
  originalVersion: string;
  latestTaxYear: number;
  latestVersion: string;
  isCheckingHistorical: boolean;
  historicalAvailable: boolean;
  historicalUnavailableReason: string | null;
  latestAvailable: boolean;
  latestUnavailableReason: string | null;
  isSubmitting?: boolean;
  errorMessage?: string | null;
  onCancel: () => void;
  onConfirm: (choice: SavedScenarioLoadChoice) => void;
  returnFocusToRef?: RefObject<HTMLElement | null>;
};

export function FinanceRulesetUpdateLoadDialog({
  open,
  scenarioName,
  originalTaxYear,
  originalVersion,
  latestTaxYear,
  latestVersion,
  isCheckingHistorical,
  historicalAvailable,
  historicalUnavailableReason,
  latestAvailable,
  latestUnavailableReason,
  isSubmitting = false,
  errorMessage = null,
  onCancel,
  onConfirm,
  returnFocusToRef,
}: FinanceRulesetUpdateLoadDialogProps) {
  const [selectedChoice, setSelectedChoice] = useState<SavedScenarioLoadChoice | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const radioGroupName = useId();

  useEffect(() => {
    if (open) {
      setSelectedChoice(null);
    }
  }, [open, scenarioName, originalTaxYear, originalVersion]);

  useEffect(() => {
    if (selectedChoice === "original" && (isCheckingHistorical || !historicalAvailable)) {
      setSelectedChoice(null);
    } else if ((selectedChoice === "latest" || selectedChoice === "latest_and_save") && !latestAvailable) {
      setSelectedChoice(null);
    }
  }, [selectedChoice, isCheckingHistorical, historicalAvailable, latestAvailable]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trigger = returnFocusToRef?.current ?? null;
    cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!isSubmitting) {
          onCancel();
          queueMicrotask(() => trigger?.focus());
        }
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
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
  }, [open, isSubmitting, onCancel, returnFocusToRef]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const originalOptionDisabled = isSubmitting || isCheckingHistorical || !historicalAvailable;
  const latestOptionDisabled = isSubmitting || !latestAvailable;
  const canSubmit =
    !isSubmitting &&
    ((selectedChoice === "original" && !originalOptionDisabled) ||
      ((selectedChoice === "latest" || selectedChoice === "latest_and_save") &&
        !latestOptionDisabled));

  const originalLabel = formatTaxRulesetVersionLabel(originalTaxYear, originalVersion);
  const latestLabel = formatTaxRulesetVersionLabel(latestTaxYear, latestVersion);

  function handleCancel() {
    if (isSubmitting) return;
    const trigger = returnFocusToRef?.current ?? null;
    onCancel();
    queueMicrotask(() => trigger?.focus());
  }

  function handleConfirm() {
    if (!canSubmit || !selectedChoice) return;
    onConfirm(selectedChoice);
  }

  return createPortal(
    <div
      className={`${styles.overlay} finance-scenario-load-overlay`}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleCancel();
      }}
    >
      <div
        ref={dialogRef}
        className={`${styles.dialog} finance-scenario-load-dialog`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <h2 id={titleId} className={styles.title}>
          Tax Rules Have Been Updated
        </h2>

        <dl className={styles.summary}>
          <div className={styles.summaryRow}>
            <dt>Saved scenario</dt>
            <dd>{scenarioName}</dd>
          </div>
          <div className={styles.summaryRow}>
            <dt>Original tax rules</dt>
            <dd>{originalLabel}</dd>
          </div>
          <div className={styles.summaryRow}>
            <dt>Latest tax rules</dt>
            <dd>{latestLabel}</dd>
          </div>
        </dl>

        <fieldset className={styles.options}>
          <legend className={styles.legend}>Choose how to load this scenario</legend>

          <label
            className={`${styles.optionCard}${selectedChoice === "original" ? ` ${styles.optionCardSelected}` : ""}${originalOptionDisabled ? ` ${styles.optionCardDisabled}` : ""}`}
          >
            <input
              type="radio"
              className={styles.radio}
              name={radioGroupName}
              value="original"
              checked={selectedChoice === "original"}
              disabled={originalOptionDisabled}
              onChange={() => setSelectedChoice("original")}
            />
            <span className={styles.optionCopy}>
              <span className={styles.optionTitle}>Use Original Tax Rules</span>
              <span className={styles.optionDescription}>
                Load the saved scenario using its exact verified historical tax ruleset ({originalLabel}).
              </span>
              {isCheckingHistorical ? (
                <span className={styles.optionStatus} role="status">
                  Verifying historical tax ruleset availability…
                </span>
              ) : !historicalAvailable && historicalUnavailableReason ? (
                <span className={styles.optionUnavailable} role="status">
                  {historicalUnavailableReason}
                </span>
              ) : null}
            </span>
          </label>

          <label
            className={`${styles.optionCard}${selectedChoice === "latest" ? ` ${styles.optionCardSelected}` : ""}${latestOptionDisabled ? ` ${styles.optionCardDisabled}` : ""}`}
          >
            <input
              type="radio"
              className={styles.radio}
              name={radioGroupName}
              value="latest"
              checked={selectedChoice === "latest"}
              disabled={latestOptionDisabled}
              onChange={() => setSelectedChoice("latest")}
            />
            <span className={styles.optionCopy}>
              <span className={styles.optionTitle}>Recalculate Using Latest Tax Rules</span>
              <span className={styles.optionDescription}>
                Load the saved inputs and recalculate using the latest applicable tax ruleset ({latestLabel}) without modifying your saved scenario.
              </span>
              {!latestAvailable && latestUnavailableReason ? (
                <span className={styles.optionUnavailable} role="status">
                  {latestUnavailableReason}
                </span>
              ) : null}
            </span>
          </label>

          <label
            className={`${styles.optionCard}${selectedChoice === "latest_and_save" ? ` ${styles.optionCardSelected}` : ""}${latestOptionDisabled ? ` ${styles.optionCardDisabled}` : ""}`}
          >
            <input
              type="radio"
              className={styles.radio}
              name={radioGroupName}
              value="latest_and_save"
              checked={selectedChoice === "latest_and_save"}
              disabled={latestOptionDisabled}
              onChange={() => setSelectedChoice("latest_and_save")}
            />
            <span className={styles.optionCopy}>
              <span className={styles.optionTitle}>Recalculate &amp; Save Using Latest Tax Rules</span>
              <span className={styles.optionDescription}>
                Recalculate using {latestLabel}, update this saved scenario in place, and load the updated results immediately. Does not use an additional saved scenario slot.
              </span>
              {!latestAvailable && latestUnavailableReason ? (
                <span className={styles.optionUnavailable} role="status">
                  {latestUnavailableReason}
                </span>
              ) : null}
            </span>
          </label>
        </fieldset>

        <p id={descriptionId} className={styles.notice}>
          Your original saved scenario will remain unchanged until you explicitly save your changes, unless you choose Recalculate &amp; Save Using Latest Tax Rules.
        </p>

        {errorMessage ? (
          <p className={styles.error} role="alert">
            {errorMessage}
          </p>
        ) : null}

        <div className={styles.actions}>
          <button
            ref={cancelButtonRef}
            type="button"
            className="btn-secondary"
            disabled={isSubmitting}
            onClick={handleCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!canSubmit}
            onClick={handleConfirm}
          >
            {isSubmitting
              ? "Updating & Loading…"
              : selectedChoice === "latest_and_save"
                ? "Recalculate & Save"
                : "Load Scenario"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
