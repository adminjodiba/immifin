"use client";

import styles from "./StateSpecificTaxInputs.module.css";
import {
  stateSpecificInputFieldErrorKey,
  type EarnerStateSpecificInputKey,
  type HouseholdStateSpecificInputKey,
  type ResolvedStateSpecificInputField,
  type StateSpecificInputDraft,
  type StateSpecificInputKey,
} from "@/lib/finance/taxInputs";
import { parseExplicitNonNegativeMoneyCentsInput } from "@/lib/finance/taxInputs/validation";

export type StateSpecificTaxInputsProps = Readonly<{
  fields: readonly ResolvedStateSpecificInputField[];
  draft: StateSpecificInputDraft;
  onChange: (nextDraft: StateSpecificInputDraft) => void;
  errorsByFieldKey?: Readonly<Record<string, string>>;
  reconfirmationRequiredKeys?: readonly StateSpecificInputKey[];
  disabled?: boolean;
  idPrefix?: string;
  showStateBadges?: boolean;
}>;

function formatMoneyOnBlur(raw: string): string {
  const parsed = parseExplicitNonNegativeMoneyCentsInput(raw);
  if (parsed.status !== "value") return raw;
  const dollars = Math.floor(parsed.value / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = String(parsed.value % 100).padStart(2, "0");
  return `${dollars}.${fraction}`;
}

/**
 * Reusable DS 2.0 conditional state-specific tax input renderer.
 * Driven strictly by `resolveApplicableStateInputs(...)` — contains zero
 * hardcoded state codes or annual tax parameters. Preserves explicit blank vs
 * zero and tri-state Yes / No / Unknown semantics.
 */
export function StateSpecificTaxInputs({
  fields,
  draft,
  onChange,
  errorsByFieldKey = {},
  reconfirmationRequiredKeys = [],
  disabled = false,
  idPrefix = "state-tax-input",
  showStateBadges = false,
}: StateSpecificTaxInputsProps) {
  if (fields.length === 0) return null;

  const reconfirmSet = new Set<StateSpecificInputKey>(reconfirmationRequiredKeys);
  const blockedFields = fields.filter((field) => field.blockedByEntitlement);
  const accessibleFields = fields.filter((field) => !field.blockedByEntitlement);
  const householdFields = accessibleFields.filter((field) => field.scope === "household");
  const earnerFields = accessibleFields.filter((field) => field.scope === "earner");
  const maxEarnerSlots = earnerFields.reduce(
    (max, field) => Math.max(max, field.earnerSlotCount),
    0,
  );

  function updateHousehold(key: HouseholdStateSpecificInputKey, value: string) {
    onChange({
      household: { ...draft.household, [key]: value },
      earners: draft.earners,
    });
  }

  function updateEarner(
    earnerIndex: number,
    key: EarnerStateSpecificInputKey,
    value: string,
  ) {
    const nextEarners = Array.from(
      { length: Math.max(earnerIndex + 1, draft.earners.length) },
      (_, idx) => ({ ...(draft.earners[idx] ?? {}) }),
    );
    nextEarners[earnerIndex][key] = value;
    onChange({
      household: draft.household,
      earners: nextEarners,
    });
  }

  return (
    <div className={styles.group} data-testid={`${idPrefix}-group`}>
      {blockedFields.length > 0 ? (
        <div
          className={styles.entitlementNotice}
          role="status"
          data-testid={`${idPrefix}-entitlement-notice`}
        >
          Additional state-specific tax details ({blockedFields.map((f) => f.catalog.shortLabel).join(", ")})
          require Pro to refine this state tax estimate. State tax remains incomplete until those required facts are provided.
        </div>
      ) : null}

      {householdFields.map((field) => {
        const key = field.key as HouseholdStateSpecificInputKey;
        const inputId = `${idPrefix}-${key}`;
        const errKey = stateSpecificInputFieldErrorKey(key);
        const error = errorsByFieldKey[errKey];
        const errorId = `${inputId}-error`;
        const needsReconfirm = reconfirmSet.has(key);
        const isRequired = field.requirementMode === "REQUIRED_FOR_CALCULATION";
        const rawValue = draft.household[key] ?? "";

        if (field.catalog.valueType === "boolean") {
          const selectValue = rawValue === "YES" || rawValue === "NO" ? rawValue : "UNKNOWN";
          const options = field.catalog.triStateOptions ?? {
            unknownLabel: "Unknown — do not assume",
            noLabel: "No",
            yesLabel: "Yes",
          };
          return (
            <label key={key} className={styles.field} htmlFor={inputId}>
              <span className={styles.labelRow}>
                <span>
                  {field.catalog.label}
                  {isRequired ? (
                    <sup className="finance-fidelity-required" aria-hidden="true">
                      *
                    </sup>
                  ) : null}
                </span>
                {showStateBadges && field.applicableStateCodes.length > 0 ? (
                  <span className={styles.stateBadge}>
                    {field.applicableStateCodes.join(" · ")}
                  </span>
                ) : null}
                {needsReconfirm ? (
                  <span className={styles.reconfirmBadge}>Reconfirm for new tax year</span>
                ) : null}
                <details className="finance-fidelity-help">
                  <summary aria-label={`Help: ${field.catalog.label}`}>i</summary>
                  <p>{field.catalog.helpText}</p>
                </details>
              </span>
              <select
                id={inputId}
                className={`${styles.select}${error ? ` ${styles.selectInvalid}` : ""}`}
                value={selectValue}
                disabled={disabled}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                data-testid={`${idPrefix}-field-${key}`}
                onChange={(event) => updateHousehold(key, event.target.value)}
              >
                <option value="UNKNOWN">{options.unknownLabel}</option>
                <option value="NO">{options.noLabel}</option>
                <option value="YES">{options.yesLabel}</option>
              </select>
              {error ? (
                <small id={errorId} className={styles.error} role="alert">
                  {error}
                </small>
              ) : (
                <small className={styles.hint}>
                  Leaving this as Unknown keeps dependent-filer state tax unassumed rather than defaulting to No.
                </small>
              )}
            </label>
          );
        }

        return (
          <label key={key} className={styles.field} htmlFor={inputId}>
            <span className={styles.labelRow}>
              <span>
                {field.catalog.label}
                {isRequired ? (
                  <sup className="finance-fidelity-required" aria-hidden="true">
                    *
                  </sup>
                ) : null}
              </span>
              {showStateBadges && field.applicableStateCodes.length > 0 ? (
                <span className={styles.stateBadge}>
                  {field.applicableStateCodes.join(" · ")}
                </span>
              ) : null}
              {needsReconfirm ? (
                <span className={styles.reconfirmBadge}>Reconfirm for new tax year</span>
              ) : null}
              <details className="finance-fidelity-help">
                <summary aria-label={`Help: ${field.catalog.label}`}>i</summary>
                <p>{field.catalog.helpText}</p>
              </details>
            </span>
            <div className={`${styles.inputWrap}${error ? ` ${styles.inputWrapInvalid}` : ""}`}>
              <input
                id={inputId}
                className={styles.input}
                inputMode="numeric"
                value={rawValue}
                placeholder={field.catalog.placeholder}
                disabled={disabled}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                data-testid={`${idPrefix}-field-${key}`}
                onChange={(event) =>
                  updateHousehold(key, event.target.value.replace(/[^0-9]/g, ""))
                }
              />
            </div>
            {error ? (
              <small id={errorId} className={styles.error} role="alert">
                {error}
              </small>
            ) : (
              <small className={styles.hint}>
                Enter 0 if none. Leaving this blank treats the count as unknown, not zero.
              </small>
            )}
          </label>
        );
      })}

      {earnerFields.length > 0 && maxEarnerSlots > 0
        ? Array.from({ length: maxEarnerSlots }, (_, earnerIdx) => {
            const applicableForSlot = earnerFields.filter(
              (field) => earnerIdx < field.earnerSlotCount,
            );
            if (applicableForSlot.length === 0) return null;
            return (
              <div
                key={`earner-${earnerIdx}`}
                className={styles.earnerCard}
                data-testid={`${idPrefix}-earner-${earnerIdx + 1}`}
              >
                <p className={styles.earnerHeading}>
                  {maxEarnerSlots > 1
                    ? `Earner ${earnerIdx + 1} state-specific compensation adjustments`
                    : "State-specific compensation adjustments"}
                </p>
                {applicableForSlot.map((field) => {
                  const key = field.key as EarnerStateSpecificInputKey;
                  const inputId = `${idPrefix}-${key}-earner-${earnerIdx + 1}`;
                  const errKey = stateSpecificInputFieldErrorKey(key, earnerIdx);
                  const error = errorsByFieldKey[errKey];
                  const errorId = `${inputId}-error`;
                  const needsReconfirm = reconfirmSet.has(key);
                  const rawValue = draft.earners[earnerIdx]?.[key] ?? "";

                  return (
                    <label key={key} className={styles.field} htmlFor={inputId}>
                      <span className={styles.labelRow}>
                        <span>{field.catalog.label}</span>
                        {showStateBadges && field.applicableStateCodes.length > 0 ? (
                          <span className={styles.stateBadge}>
                            {field.applicableStateCodes.join(" · ")}
                          </span>
                        ) : null}
                        {needsReconfirm ? (
                          <span className={styles.reconfirmBadge}>Reconfirm for new tax year</span>
                        ) : null}
                        <details className="finance-fidelity-help">
                          <summary aria-label={`Help: ${field.catalog.label}`}>i</summary>
                          <p>{field.catalog.helpText}</p>
                        </details>
                      </span>
                      <div
                        className={`${styles.inputWrap}${error ? ` ${styles.inputWrapInvalid}` : ""}`}
                      >
                        <b className={styles.prefix} aria-hidden="true">
                          $
                        </b>
                        <input
                          id={inputId}
                          className={styles.input}
                          inputMode="decimal"
                          value={rawValue}
                          placeholder={field.catalog.placeholder}
                          disabled={disabled}
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? errorId : undefined}
                          data-testid={`${idPrefix}-field-${key}-earner-${earnerIdx + 1}`}
                          onFocus={() => updateEarner(earnerIdx, key, rawValue.replace(/,/g, ""))}
                          onChange={(event) =>
                            updateEarner(earnerIdx, key, event.target.value.replace(/,/g, ""))
                          }
                          onBlur={() => updateEarner(earnerIdx, key, formatMoneyOnBlur(rawValue))}
                        />
                      </div>
                      {error ? (
                        <small id={errorId} className={styles.error} role="alert">
                          {error}
                        </small>
                      ) : (
                        <small className={styles.hint}>{field.catalog.helpText}</small>
                      )}
                    </label>
                  );
                })}
              </div>
            );
          })
        : null}
    </div>
  );
}
