"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import styles from "./FinanceSaveUpdatedScenarioDialog.module.css";
import { formatTaxRulesetVersionLabel } from "@/lib/finance/rulesetVersioning";
import {
  SAVED_SCENARIO_NAME_MAX_LENGTH,
  normalizeScenarioName,
  validateScenarioName,
} from "@/lib/finance/savedScenarios";

export type SaveUpdatedScenarioChoice = "update_existing" | "save_as_new";

export type FinanceSaveUpdatedScenarioDialogProps = {
  open: boolean;
  existingScenarioName: string;
  previousTaxYear: number;
  previousVersion: string;
  updatedTaxYear: number;
  updatedVersion: string;
  savedCount: number;
  limit: number;
  initialNewName?: string;
  isSubmitting: boolean;
  errorMessage?: string | null;
  onCancel: () => void;
  onConfirm: (decision: { choice: "update_existing" } | { choice: "save_as_new"; name: string }) => void;
  returnFocusToRef?: RefObject<HTMLElement | null>;
};

export function FinanceSaveUpdatedScenarioDialog({
  open,
  existingScenarioName,
  previousTaxYear,
  previousVersion,
  updatedTaxYear,
  updatedVersion,
  savedCount,
  limit,
  initialNewName = "",
  isSubmitting,
  errorMessage = null,
  onCancel,
  onConfirm,
  returnFocusToRef,
}: FinanceSaveUpdatedScenarioDialogProps) {
  const [selectedChoice, setSelectedChoice] = useState<SaveUpdatedScenarioChoice | null>(null);
  const [newName, setNewName] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const radioGroupName = useId();
  const newNameInputId = useId();

  const atMaxLimit = savedCount >= limit;

  useEffect(() => {
    if (open) {
      setSelectedChoice(null);
      const trimmedInitial = initialNewName.trim();
      const sameAsExisting =
        trimmedInitial.length > 0 &&
        normalizeScenarioName(trimmedInitial) === normalizeScenarioName(existingScenarioName);
      setNewName(sameAsExisting ? "" : initialNewName);
    }
  }, [open, existingScenarioName, previousTaxYear, previousVersion, initialNewName]);

  useEffect(() => {
    if (selectedChoice === "save_as_new" && atMaxLimit) {
      setSelectedChoice(null);
    }
  }, [selectedChoice, atMaxLimit]);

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

  const previousLabel = formatTaxRulesetVersionLabel(previousTaxYear, previousVersion);
  const updatedLabel = formatTaxRulesetVersionLabel(updatedTaxYear, updatedVersion);

  const validatedNewName = validateScenarioName(newName);
  const duplicatesExisting =
    validatedNewName.ok &&
    normalizeScenarioName(validatedNewName.name) === normalizeScenarioName(existingScenarioName);
  const newNameValidationError =
    selectedChoice === "save_as_new" && newName.length > 0
      ? !validatedNewName.ok
        ? validatedNewName.error
        : duplicatesExisting
          ? "Enter a unique name different from the existing scenario."
          : null
      : null;

  const canSubmit =
    !isSubmitting &&
    (selectedChoice === "update_existing" ||
      (selectedChoice === "save_as_new" &&
        !atMaxLimit &&
        validatedNewName.ok &&
        !duplicatesExisting));

  function handleCancel() {
    if (isSubmitting) return;
    const trigger = returnFocusToRef?.current ?? null;
    onCancel();
    queueMicrotask(() => trigger?.focus());
  }

  function handleConfirm() {
    if (!canSubmit || !selectedChoice) return;
    if (selectedChoice === "update_existing") {
      onConfirm({ choice: "update_existing" });
      return;
    }
    if (validatedNewName.ok && !duplicatesExisting) {
      onConfirm({ choice: "save_as_new", name: validatedNewName.name });
    }
  }

  return createPortal(
    <div
      className={`${styles.overlay} finance-scenario-save-updated-overlay`}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleCancel();
      }}
    >
      <div
        ref={dialogRef}
        className={`${styles.dialog} finance-scenario-save-updated-dialog`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <h2 id={titleId} className={styles.title}>
          Save Updated Scenario
        </h2>

        <dl id={descriptionId} className={styles.summary}>
          <div className={styles.summaryRow}>
            <dt>Existing scenario</dt>
            <dd>{existingScenarioName}</dd>
          </div>
          <div className={styles.summaryRow}>
            <dt>Previously saved tax rules</dt>
            <dd>{previousLabel}</dd>
          </div>
          <div className={styles.summaryRow}>
            <dt>Updated tax rules</dt>
            <dd>{updatedLabel}</dd>
          </div>
        </dl>

        <fieldset className={styles.options} disabled={isSubmitting}>
          <legend className={styles.legend}>Choose how to save your updated calculation</legend>

          <label
            className={`${styles.optionCard}${selectedChoice === "update_existing" ? ` ${styles.optionCardSelected}` : ""}`}
          >
            <input
              type="radio"
              className={styles.radio}
              name={radioGroupName}
              value="update_existing"
              checked={selectedChoice === "update_existing"}
              disabled={isSubmitting}
              onChange={() => setSelectedChoice("update_existing")}
            />
            <span className={styles.optionCopy}>
              <span className={styles.optionTitle}>Update Existing Scenario</span>
              <span className={styles.optionDescription}>
                Save the updated inputs and calculation under the existing scenario name using the latest tax rules. Does not use an additional saved scenario slot.
              </span>
            </span>
          </label>

          <label
            className={`${styles.optionCard}${selectedChoice === "save_as_new" ? ` ${styles.optionCardSelected}` : ""}${atMaxLimit ? ` ${styles.optionCardDisabled}` : ""}`}
          >
            <input
              type="radio"
              className={styles.radio}
              name={radioGroupName}
              value="save_as_new"
              checked={selectedChoice === "save_as_new"}
              disabled={isSubmitting || atMaxLimit}
              onChange={() => setSelectedChoice("save_as_new")}
            />
            <span className={styles.optionCopy}>
              <span className={styles.optionTitle}>Save as New Scenario</span>
              <span className={styles.optionDescription}>
                Preserve the existing saved scenario and create a separate scenario with a unique name.
              </span>
              {atMaxLimit ? (
                <span className={styles.optionUnavailable} role="status">
                  You have reached your plan limit of {limit} saved scenarios. Choose Update Existing Scenario or remove a saved scenario to create a new one.
                </span>
              ) : null}
            </span>
          </label>
        </fieldset>

        {selectedChoice === "save_as_new" && !atMaxLimit ? (
          <div className={styles.newNameField}>
            <label htmlFor={newNameInputId} className={styles.newNameLabel}>
              New scenario name
            </label>
            <input
              id={newNameInputId}
              type="text"
              className={styles.newNameInput}
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              maxLength={SAVED_SCENARIO_NAME_MAX_LENGTH}
              placeholder={`e.g., ${existingScenarioName.slice(0, 28)} (${updatedTaxYear})`}
              disabled={isSubmitting}
            />
            <span className={styles.newNameMeta}>
              {SAVED_SCENARIO_NAME_MAX_LENGTH - newName.length} characters remaining
            </span>
            {newNameValidationError ? (
              <span className={styles.newNameHintError} role="alert">
                {newNameValidationError}
              </span>
            ) : null}
          </div>
        ) : null}

        {errorMessage ? (
          <p className={styles.error} role="alert">
            {errorMessage}
          </p>
        ) : null}

        {isSubmitting ? (
          <p className={styles.progress} role="status">
            Saving scenario…
          </p>
        ) : null}

        <div className={styles.actions}>
          <button
            ref={cancelButtonRef}
            type="button"
            className="btn-secondary"
            onClick={handleCancel}
            disabled={isSubmitting}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!canSubmit}
            onClick={handleConfirm}
          >
            {isSubmitting ? "Saving…" : "Save Scenario"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
