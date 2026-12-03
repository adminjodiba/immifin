"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import styles from "./DevStateTaxInputsPreviewClient.module.css";
import { StateSpecificTaxInputs } from "@/components/finance/StateSpecificTaxInputs";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import { FILING_STATUSES, type FilingStatus } from "@/lib/finance/takeHomePay/types";
import {
  draftToStateSpecificInputBundle,
  EMPTY_STATE_SPECIFIC_INPUT_DRAFT,
  resolveApplicableStateInputs,
  stateSpecificInputBundleToDraft,
  stripTimeSensitiveInputsOnTaxYearChange,
  type EarnerStateSpecificInputKey,
  type HouseholdStateSpecificInputKey,
  type StateSpecificInputDraft,
  type StateSpecificInputKey,
} from "@/lib/finance/taxInputs";
import type { AnnualStateIncomeTaxParameterPacket } from "@/lib/finance/taxRules/types";
import type { SubscriptionTier } from "@/lib/subscription/tiers";

type Props = Readonly<{
  provisionalPackets: readonly AnnualStateIncomeTaxParameterPacket[];
}>;

const SAMPLE_STATES = ["TX", "SC", "IN", "PA", "NY", "WI", "CA", "IL"] as const;

type PresetId = "tx" | "sc" | "in" | "pa" | "ny" | "multi";

const PRESETS: readonly Readonly<{
  id: PresetId;
  label: string;
  states: readonly string[];
  filingStatus: FilingStatus;
  children: string;
  otherDependents: string;
  dualEarner: boolean;
  tier: SubscriptionTier;
}>[] = [
  {
    id: "tx",
    label: "TX (No State Tax)",
    states: ["TX"],
    filingStatus: "single",
    children: "1",
    otherDependents: "0",
    dualEarner: false,
    tier: "pro",
  },
  {
    id: "sc",
    label: "SC (2 Dependents — Inline Under-6)",
    states: ["SC"],
    filingStatus: "marriedFilingJointly",
    children: "2",
    otherDependents: "0",
    dualEarner: false,
    tier: "pro",
  },
  {
    id: "in",
    label: "IN (2 Children — Inline First-Time)",
    states: ["IN"],
    filingStatus: "marriedFilingJointly",
    children: "2",
    otherDependents: "0",
    dualEarner: false,
    tier: "pro",
  },
  {
    id: "pa",
    label: "PA (Dual Earner — Per-Earner Overrides)",
    states: ["PA"],
    filingStatus: "marriedFilingJointly",
    children: "0",
    otherDependents: "0",
    dualEarner: true,
    tier: "pro",
  },
  {
    id: "ny",
    label: "NY (Single — Auto-Expand Advanced)",
    states: ["NY"],
    filingStatus: "single",
    children: "0",
    otherDependents: "0",
    dualEarner: false,
    tier: "pro",
  },
  {
    id: "multi",
    label: "Multi-State (SC + IN + PA + NY + WI + TX)",
    states: ["SC", "IN", "PA", "NY", "WI", "TX"],
    filingStatus: "single",
    children: "2",
    otherDependents: "1",
    dualEarner: true,
    tier: "pro",
  },
];

const FILING_LABELS: Record<FilingStatus, string> = {
  single: "Single",
  marriedFilingJointly: "Married filing jointly",
  marriedFilingSeparately: "Married filing separately",
  headOfHousehold: "Head of household",
};

/**
 * Isolated DEV-only interactive harness for inspecting conditional UI
 * applicability, Product Option 1 layout, blank-vs-zero & tri-state semantics,
 * entitlement gating, and cross-year rollover reconfirmation.
 *
 * Strictly non-calculating: never computes or displays unauthorized state tax
 * dollar results and never bypasses runtime authorization.
 */
export function DevStateTaxInputsPreviewClient({ provisionalPackets }: Props) {
  const [activePreset, setActivePreset] = useState<PresetId | "custom">("sc");
  const [selectedStates, setSelectedStates] = useState<readonly string[]>(["SC"]);
  const [taxYear, setTaxYear] = useState<number>(2026);
  const [filingStatus, setFilingStatus] = useState<FilingStatus>("marriedFilingJointly");
  const [children, setChildren] = useState<string>("2");
  const [otherDependents, setOtherDependents] = useState<string>("0");
  const [dualEarner, setDualEarner] = useState<boolean>(false);
  const [tier, setTier] = useState<SubscriptionTier>("pro");
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);
  const [draft, setDraft] = useState<StateSpecificInputDraft>(EMPTY_STATE_SPECIFIC_INPUT_DRAFT);
  const [reconfirmationRequiredKeys, setReconfirmationRequiredKeys] = useState<
    readonly StateSpecificInputKey[]
  >([]);

  const packetsForYear = useMemo(
    () =>
      taxYear === 2026
        ? provisionalPackets
        : provisionalPackets.map((packet) => ({ ...packet, taxYear })),
    [provisionalPackets, taxYear],
  );

  const safeChildren = useMemo(() => {
    const n = children.trim() === "" ? 0 : Number(children);
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  }, [children]);

  const safeOtherDeps = useMemo(() => {
    const n = otherDependents.trim() === "" ? 0 : Number(otherDependents);
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  }, [otherDependents]);

  const totalDependents = safeChildren + safeOtherDeps;

  const resolved = useMemo(
    () =>
      resolveApplicableStateInputs({
        packets: packetsForYear,
        stateCodes: selectedStates,
        taxYear,
        filingStatus,
        qualifyingDependentCount: totalDependents,
        qualifyingChildCount: safeChildren,
        earnerCount: dualEarner ? 2 : 1,
        userEntitlementTier: tier,
        includeUnauthorizedPackets: true,
      }),
    [packetsForYear, selectedStates, taxYear, filingStatus, totalDependents, safeChildren, dualEarner, tier],
  );

  const parsed = useMemo(
    () =>
      draftToStateSpecificInputBundle(draft, resolved.fields, {
        taxYear,
        qualifyingDependentCount: totalDependents,
        qualifyingChildCount: safeChildren,
        earnerWagesCents: dualEarner
          ? ([10_000_000 as MoneyCents, 6_000_000 as MoneyCents] as const)
          : ([10_000_000 as MoneyCents] as const),
      }),
    [draft, resolved.fields, taxYear, totalDependents, safeChildren, dualEarner],
  );

  useEffect(() => {
    if (
      parsed.hasMissingAdvancedRequired ||
      reconfirmationRequiredKeys.some((key) =>
        resolved.advancedTaxDetailsFields.some((field) => field.key === key),
      )
    ) {
      setAdvancedOpen(true);
    }
  }, [parsed.hasMissingAdvancedRequired, reconfirmationRequiredKeys, resolved.advancedTaxDetailsFields]);

  function applyPreset(presetId: PresetId) {
    const preset = PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    setActivePreset(preset.id);
    setSelectedStates(preset.states);
    setTaxYear(2026);
    setFilingStatus(preset.filingStatus);
    setChildren(preset.children);
    setOtherDependents(preset.otherDependents);
    setDualEarner(preset.dualEarner);
    setTier(preset.tier);
    setDraft(EMPTY_STATE_SPECIFIC_INPUT_DRAFT);
    setReconfirmationRequiredKeys([]);
    setAdvancedOpen(false);
  }

  function toggleState(code: string) {
    setActivePreset("custom");
    setSelectedStates((current) =>
      current.includes(code)
        ? current.filter((item) => item !== code)
        : [...current, code],
    );
  }

  function handleDraftChange(nextDraft: StateSpecificInputDraft) {
    setDraft(nextDraft);
    setReconfirmationRequiredKeys((current) => {
      if (current.length === 0) return current;
      return current.filter((key) => {
        const householdVal = nextDraft.household[key as HouseholdStateSpecificInputKey];
        if (
          householdVal !== undefined &&
          householdVal.trim() !== "" &&
          householdVal.trim().toUpperCase() !== "UNKNOWN"
        ) {
          return false;
        }
        const earnerEntered = nextDraft.earners.some((earner) => {
          const val = earner[key as EarnerStateSpecificInputKey];
          return val !== undefined && val.trim() !== "";
        });
        return !earnerEntered;
      });
    });
  }

  function simulateTaxYearRollover() {
    const nextYear = taxYear + 1;
    const nextPackets = provisionalPackets.map((packet) => ({ ...packet, taxYear: nextYear }));
    const rolled = stripTimeSensitiveInputsOnTaxYearChange(
      nextPackets,
      nextYear,
      parsed.ok ? parsed.bundle : undefined,
    );
    setTaxYear(nextYear);
    setDraft(stateSpecificInputBundleToDraft(rolled.bundle));
    setReconfirmationRequiredKeys(rolled.clearedKeys);
  }

  const scPublicationBlockerApplies =
    selectedStates.includes("SC") && totalDependents > 0;

  return (
    <main className={styles.page} data-testid="dev-state-tax-inputs-preview">
      <div className={styles.devBanner} role="status">
        <strong>
          DEV-ONLY UI PREVIEW HARNESS — FIN-01-TAX-014C (Inaccessible in Production)
        </strong>
        Uses provisional ruleset input declarations (`includeUnauthorizedPackets: true`) purely to
        inspect dynamic UI rendering, validation, entitlement gating, and rollover reconfirmation.
        Zero state tax results are calculated or displayed; all 51 jurisdictions remain{" "}
        <code>runtimeAuthorization: &quot;NOT_AUTHORIZED&quot;</code> and{" "}
        <code>reviewerAttested: false</code>.
      </div>

      <header className={styles.header}>
        <div>
          <h1>State-Specific Tax Inputs — Founder Acceptance Harness</h1>
          <p>
            Verify Product Option 1 placement, blank vs. zero vs. Yes/No semantics, auto-expansion,
            multi-state deduplication, and tax-year rollover reconfirmation.
          </p>
        </div>
        <Link href="/finance/take-home-pay-savings" className={styles.backLink}>
          Open live Calculator #1 →
        </Link>
      </header>

      <div className={styles.presets} role="group" aria-label="Acceptance presets">
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`${styles.presetButton}${activePreset === preset.id ? ` ${styles.presetButtonActive}` : ""}`}
            onClick={() => applyPreset(preset.id)}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className={styles.grid}>
        <section className={styles.card} aria-label="Interactive conditional input preview">
          <h2>1. Scenario Context &amp; Conditional Inputs (Tax Year {taxYear})</h2>

          <div className={styles.chipRow} role="group" aria-label="Toggle jurisdictions">
            {SAMPLE_STATES.map((code) => {
              const active = selectedStates.includes(code);
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={active}
                  className={`${styles.chip}${active ? ` ${styles.chipActive}` : ""}`}
                  onClick={() => toggleState(code)}
                >
                  {code}
                </button>
              );
            })}
          </div>

          <div className={styles.controlsGrid}>
            <label className={styles.controlField}>
              <span>Filing status</span>
              <select
                value={filingStatus}
                onChange={(event) => setFilingStatus(event.target.value as FilingStatus)}
              >
                {FILING_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {FILING_LABELS[status]}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.controlField}>
              <span>Subscription tier simulation</span>
              <select
                value={tier}
                onChange={(event) => setTier(event.target.value as SubscriptionTier)}
              >
                <option value="free">Free (Pro inputs gated)</option>
                <option value="pro">Pro</option>
                <option value="power">Power</option>
              </select>
            </label>
            <label className={styles.controlField}>
              <span>Children under 17</span>
              <input
                inputMode="numeric"
                value={children}
                onChange={(event) => setChildren(event.target.value.replace(/[^0-9]/g, ""))}
              />
            </label>
            <label className={styles.controlField}>
              <span>Other dependents</span>
              <input
                inputMode="numeric"
                value={otherDependents}
                onChange={(event) => setOtherDependents(event.target.value.replace(/[^0-9]/g, ""))}
              />
            </label>
          </div>

          <label className="finance-fidelity-checkbox">
            <input
              type="checkbox"
              checked={dualEarner}
              onChange={(event) => setDualEarner(event.target.checked)}
            />
            <span>Dual-earner household (Earner 1: $100,000 · Earner 2: $60,000)</span>
          </label>

          <div className={styles.sectionDivider}>
            <h3 style={{ margin: "0 0 0.35rem", fontSize: "0.86rem" }}>
              Inline Household Dependents Slot (Product Option 1)
            </h3>
            {reconfirmationRequiredKeys.length > 0 ? (
              <p className="finance-fidelity-eligibility-action" role="status">
                Tax year changed to {taxYear} — time-sensitive state tax inputs were cleared and
                must be reconfirmed.
              </p>
            ) : null}
            {resolved.inlineHouseholdDependentFields.length > 0 ? (
              <StateSpecificTaxInputs
                fields={resolved.inlineHouseholdDependentFields}
                draft={draft}
                onChange={handleDraftChange}
                errorsByFieldKey={parsed.errorsByFieldKey}
                reconfirmationRequiredKeys={reconfirmationRequiredKeys}
                idPrefix="dev-preview-inline"
                showStateBadges={selectedStates.length > 1}
              />
            ) : (
              <p className={styles.emptyState}>
                No inline dependent state-specific inputs apply for the current jurisdiction(s) and
                dependent count.
              </p>
            )}

            {scPublicationBlockerApplies ? (
              <div className={styles.scBlockerNotice} role="status">
                <strong>South Carolina Statutory Publication Blocker Preserved:</strong> Collecting{" "}
                <code>dependentUnderSixCount</code> satisfies only the user-input requirement (
                <code>S.C. Code § 12-6-1160</code>). Dependent-household SC tax remains fail-closed
                pending SCDOR&apos;s Dec 15 published 2026 C-CPI-U dependent exemption (
                <code>SC-2026-publishedDependentExemption</code>).
              </div>
            ) : null}
          </div>

          <div className={styles.sectionDivider}>
            <details
              className="finance-fidelity-advanced"
              open={advancedOpen}
              onToggle={(event) => setAdvancedOpen((event.currentTarget as HTMLDetailsElement).open)}
            >
              <summary>
                <span>
                  Advanced tax details{" "}
                  {parsed.hasMissingAdvancedRequired ? "(Auto-expanded: required input missing)" : ""}
                </span>
                <b aria-hidden="true">{advancedOpen ? "−" : "+"}</b>
              </summary>
              <div>
                {resolved.advancedTaxDetailsFields.length > 0 ? (
                  <StateSpecificTaxInputs
                    fields={resolved.advancedTaxDetailsFields}
                    draft={draft}
                    onChange={handleDraftChange}
                    errorsByFieldKey={parsed.errorsByFieldKey}
                    reconfirmationRequiredKeys={reconfirmationRequiredKeys}
                    idPrefix="dev-preview-advanced"
                    showStateBadges={selectedStates.length > 1}
                  />
                ) : (
                  <p className={styles.emptyState}>
                    No Advanced Tax Details state-specific inputs apply for the current selection.
                  </p>
                )}
              </div>
            </details>
          </div>

          <div className={styles.actionsRow}>
            <button
              type="button"
              className={styles.actionButton}
              onClick={simulateTaxYearRollover}
            >
              Simulate {taxYear} → {taxYear + 1} Tax-Year Rollover
            </button>
            <button
              type="button"
              className={styles.actionButton}
              onClick={() => {
                setDraft(EMPTY_STATE_SPECIFIC_INPUT_DRAFT);
                setReconfirmationRequiredKeys([]);
              }}
            >
              Clear Entered State Inputs
            </button>
          </div>
        </section>

        <aside className={styles.card} aria-label="Read-only contract inspector">
          <h2>2. Contract &amp; Safeguard Inspector</h2>
          <div className={styles.statusBadge}>
            Runtime State Tax Calculation: BLOCKED (NOT_AUTHORIZED · Preview Only)
          </div>

          <dl className={styles.metaList}>
            <div>
              <dt>Selected jurisdictions</dt>
              <dd>{selectedStates.length ? selectedStates.join(", ") : "None"}</dd>
            </div>
            <div>
              <dt>Resolved inline fields</dt>
              <dd>{resolved.inlineHouseholdDependentFields.length}</dd>
            </div>
            <div>
              <dt>Resolved advanced fields</dt>
              <dd>{resolved.advancedTaxDetailsFields.length}</dd>
            </div>
            <div>
              <dt>Auto-expand Advanced triggered</dt>
              <dd>{parsed.hasMissingAdvancedRequired ? "Yes" : "No"}</dd>
            </div>
            <div>
              <dt>Entitlement-gated required inputs</dt>
              <dd>{resolved.hasEntitlementGatedRequiredInputs ? "Yes (Incomplete)" : "No"}</dd>
            </div>
            <div>
              <dt>Missing required keys</dt>
              <dd>{parsed.missingRequiredKeys.length ? parsed.missingRequiredKeys.join(", ") : "None"}</dd>
            </div>
            <div>
              <dt>Validation status</dt>
              <dd>{parsed.ok ? "Valid" : `Invalid: ${parsed.firstError}`}</dd>
            </div>
          </dl>

          <strong style={{ fontSize: "0.76rem" }}>
            Normalized StateSpecificInputBundle (blank/UNKNOWN omitted — never 0 or false):
          </strong>
          <pre className={styles.jsonPre}>
            {JSON.stringify(parsed.ok ? (parsed.bundle ?? null) : { validationErrors: parsed.errorsByFieldKey }, null, 2)}
          </pre>
        </aside>
      </div>
    </main>
  );
}
