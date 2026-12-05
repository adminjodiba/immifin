"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./TakeHomePayScenarioComparison.module.css";
import type { SavedScenario } from "@/lib/finance/savedScenarios";
import type { SavedScenarioComparison } from "@/lib/finance/takeHomePay/comparison";
import { getJurisdictionLabel } from "@/lib/finance/takeHomePay/jurisdictions";
import {
  buildStateLocalTaxPresentation,
  prepareScenarioComparisonPresentation,
} from "@/lib/finance/takeHomePay/taxSummary";

type Props = { scenarios: readonly SavedScenario[]; open: boolean; onClose: () => void };
type ComparisonResponse = { comparison: SavedScenarioComparison; error?: unknown };
type Breakdown = SavedScenarioComparison["scenarios"][number]["result"];
const money = (value: number | null) =>
  value === null
    ? "Unavailable"
    : `$${(Math.abs(value) / 100).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;

function Metric({ value, rate = false }: { value: number | null; rate?: boolean }) {
  return <b>{rate ? (value === null ? "Unavailable" : `${Math.round(value / 100)}%`) : money(value)}</b>;
}

function TakeHomeDifference({
  value,
  highest,
  isHighest,
  showIndicators,
}: {
  value: number | null;
  highest: number | null;
  isHighest: boolean;
  showIndicators: boolean;
}) {
  if (!showIndicators || isHighest || value === null || highest === null) return null;
  const difference = value - highest;
  if (difference === 0) return null;
  return (
    <small className={difference < 0 ? styles.negativeDifference : styles.positiveDifference}>
      {difference > 0 ? "+" : "−"}
      {money(Math.abs(difference))}
    </small>
  );
}

function TakeHomeMetric({
  value,
  highest,
  isHighest,
  showIndicators,
}: {
  value: number | null;
  highest: number | null;
  isHighest: boolean;
  showIndicators: boolean;
}) {
  return (
    <>
      <b>{money(value)}</b>
      <TakeHomeDifference
        value={value}
        highest={highest}
        isHighest={isHighest}
        showIndicators={showIndicators}
      />
    </>
  );
}

export function TakeHomePayScenarioComparison({ scenarios, open, onClose }: Props) {
  const [comparison, setComparison] = useState<SavedScenarioComparison | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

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
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0],
        last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open]);

  useEffect(() => {
    if (!open) {
      setComparison(null);
      setMessage(null);
      return;
    }
    if (scenarios.length < 2 || scenarios.length > 4) {
      setMessage("Select between 2 and 4 saved scenarios to compare.");
      return;
    }
    let active = true;
    setIsLoading(true);
    setMessage(null);
    void fetch("/api/finance/take-home-pay-savings/comparison", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ scenarioIds: scenarios.map(({ id }) => id) }),
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as ComparisonResponse | null;
        if (!response.ok) {
          throw new Error(
            typeof data?.error === "string" ? data.error : "Unable to compare saved scenarios.",
          );
        }
        if (active) setComparison(data?.comparison ?? null);
      })
      .catch((error: unknown) => {
        if (active) {
          setMessage(error instanceof Error ? error.message : "Unable to compare saved scenarios.");
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, scenarios]);

  function close() {
    onClose();
    queueMicrotask(() => triggerRef.current?.focus());
  }
  if (!open || typeof document === "undefined") return null;

  const presentation = comparison ? prepareScenarioComparisonPresentation(comparison.scenarios) : null;
  const displayedScenarios = presentation?.orderedScenarios ?? [];
  const stateLocalByScenarioId = new Map(
    displayedScenarios.map((scenario) => [
      scenario.id,
      buildStateLocalTaxPresentation(scenario.result, "yearly", scenario.input.stateCode),
    ]),
  );

  const rows: readonly [string, (result: Breakdown) => number | null, boolean][] = comparison
    ? [
        ["Annual household income", (result) => result.annualHouseholdIncomeCents, false],
        ["Verified taxes", (result) => result.verifiedTaxSubtotalCents, false],
        ["Take Home", (result) => result.annualKnownTaxTakeHomeCents, false],
        ["Take Home — monthly", (result) => result.monthlyKnownTaxTakeHomeCents, false],
        ["Annual housing expenses", (result) => result.annualHousingCents, false],
        ["Annual living expenses", (result) => result.annualLivingExpensesCents, false],
        ["Known-tax savings — annual", (result) => result.annualKnownTaxSavingsCents, false],
        ["Known-tax savings — monthly", (result) => result.monthlyKnownTaxSavingsCents, false],
        ["Known-tax savings rate", (result) => result.knownTaxSavingsRateBasisPoints, true],
      ]
    : [];

  return createPortal(
    <div
      className={styles.backdrop}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        ref={dialogRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="saved-scenario-comparison-title"
        aria-describedby="saved-scenario-comparison-description"
      >
        <header>
          <div>
            <h2 id="saved-scenario-comparison-title">Saved scenario comparison</h2>
            <p id="saved-scenario-comparison-description">
              {presentation?.headerDescription ??
                "Compare saved scenarios side by side using verified tax components."}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="finance-calc-reset btn-secondary"
            onClick={close}
          >
            Close
          </button>
        </header>
        {presentation?.incompleteCoverageNotice ? (
          <p className={styles.notice} role="status" data-testid="comparison-incomplete-notice">
            {presentation.incompleteCoverageNotice}
          </p>
        ) : null}
        {isLoading ? (
          <p className={styles.status} role="status">
            Recalculating saved scenarios…
          </p>
        ) : null}
        {message ? (
          <p className={styles.status} role="alert">
            {message}
          </p>
        ) : null}
        {comparison && presentation ? (
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Metric</th>
                  {displayedScenarios.map((scenario) => (
                    <th key={scenario.id} scope="col">
                      <span title={scenario.name}>{scenario.name}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">State</th>
                  {displayedScenarios.map((scenario) => (
                    <td key={scenario.id}>
                      <b>{getJurisdictionLabel(scenario.input.stateCode)}</b>
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">City</th>
                  {displayedScenarios.map((scenario) => (
                    <td key={scenario.id}>
                      <b>Not specified</b>
                    </td>
                  ))}
                </tr>
                {rows.slice(0, 1).map(([label, read, rate]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {displayedScenarios.map((scenario) => (
                      <td key={scenario.id}>
                        <Metric value={read(scenario.result)} rate={rate} />
                      </td>
                    ))}
                  </tr>
                ))}
                <tr data-testid="comparison-state-local-row">
                  <th scope="row">State &amp; Local Taxes (est.)</th>
                  {displayedScenarios.map((scenario) => {
                    const sl = stateLocalByScenarioId.get(scenario.id)!;
                    return (
                      <td key={scenario.id} data-state-local-status={sl.status}>
                        <b>{sl.comparisonValueLabel}</b>
                        <small>{sl.comparisonSubLabel}</small>
                      </td>
                    );
                  })}
                </tr>
                {rows.slice(1, 3).map(([label, read, rate]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {displayedScenarios.map((scenario, index) => (
                      <td key={scenario.id}>
                        {label === "Take Home" ? (
                          <TakeHomeMetric
                            value={read(scenario.result)}
                            highest={presentation.highestTakeHomeCents}
                            isHighest={presentation.showFinancialWinnerIndicators && index === 0}
                            showIndicators={presentation.showFinancialWinnerIndicators}
                          />
                        ) : (
                          <Metric value={read(scenario.result)} rate={rate} />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
                {rows.slice(3).map(([label, read, rate]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {displayedScenarios.map((scenario) => (
                      <td key={scenario.id}>
                        <Metric value={read(scenario.result)} rate={rate} />
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <th scope="row">Tax year / ruleset</th>
                  {displayedScenarios.map((scenario) => (
                    <td key={scenario.id}>
                      <b>{scenario.input.taxYear}</b>
                      <small>{scenario.rulesetVersion}</small>
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">Tax coverage / unavailable components</th>
                  {displayedScenarios.map((scenario) => (
                    <td key={scenario.id}>
                      <p className={styles.coverage}>
                        {scenario.unavailableComponents.length ? (
                          <>Excluded: {scenario.unavailableComponents.join(", ")}.</>
                        ) : (
                          "All modeled tax components are available."
                        )}
                      </p>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
