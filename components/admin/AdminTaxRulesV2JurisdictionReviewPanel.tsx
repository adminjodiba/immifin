"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AdminTaxRulesetDetail,
  AdminTaxRulesetVerificationSummary,
} from "@/lib/finance/taxRules/adminTaxRulesTypes";
import type {
  AdminV2JurisdictionReadinessReport,
  AdminV2JurisdictionRow,
  GovernedReviewEventRecord,
} from "@/lib/finance/taxRules/adminV2JurisdictionReadiness";
import {
  LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL,
  TECHNICAL_APPROVAL_MODE,
  type JurisdictionBundlePreflightEntry,
  type TechnicalVerificationBundle,
  type TechnicalVerificationBundlePreflightSummary,
} from "@/lib/finance/taxRules/technicalVerificationBundleTypes";

type FilterMode =
  | "all"
  | "blockers"
  | "requested"
  | "APPROVED"
  | "PENDING"
  | "REJECTED"
  | "REVOKED"
  | "NONE";

type IntakeDecision = "PENDING" | "REJECTED" | "REVOKED";

type ReadinessApiPayload = {
  success?: boolean;
  readiness?: AdminV2JurisdictionReadinessReport | null;
  errorCode?: string;
  errorMessage?: string;
};

type HistoryApiPayload = {
  success?: boolean;
  items?: GovernedReviewEventRecord[];
  errorCode?: string;
  errorMessage?: string;
};

type AppendApiPayload = {
  success?: boolean;
  event?: GovernedReviewEventRecord;
  errorCode?: string;
  errorMessage?: string;
};

type PreflightApiPayload = {
  success?: boolean;
  preflight?: TechnicalVerificationBundlePreflightSummary;
  errorCode?: string;
  errorMessage?: string;
};

type TechnicalApproveApiPayload = {
  success?: boolean;
  event?: GovernedReviewEventRecord;
  events?: GovernedReviewEventRecord[];
  approvedCount?: number;
  errorCode?: string;
  errorMessage?: string;
};

export type AdminTaxRulesV2JurisdictionReviewPanelProps = Readonly<{
  detail: AdminTaxRulesetDetail;
  currentVerification: AdminTaxRulesetVerificationSummary | null;
  onReadinessChange?: (readiness: AdminV2JurisdictionReadinessReport | null) => void;
  /** Isolated DEV-only synthetic preview mode. Never writes to DB or authorizes runtime. */
  previewMode?: Readonly<{
    readiness: AdminV2JurisdictionReadinessReport;
    historyByJurisdiction: Readonly<Record<string, readonly GovernedReviewEventRecord[]>>;
    resetToken?: number;
    initialPreflight?: TechnicalVerificationBundlePreflightSummary | null;
    sampleBundleReference?: string | null;
    sampleBundleSha256?: string | null;
    sampleBundlePayload?: TechnicalVerificationBundle | null;
    onSimulatedPreflight?: (input: {
      verificationBundleReference: string;
      verificationBundleSha256: string;
      verificationBundlePayload: unknown;
    }) => TechnicalVerificationBundlePreflightSummary;
    onSimulatedIntake?: (input: {
      jurisdiction: string;
      decision: IntakeDecision;
      supersedesId: string | null;
      reason: string;
    }) => void;
    onSimulatedTechnicalApprove?: (input: {
      items: ReadonlyArray<{ jurisdiction: string; supersedesId: string }>;
      reason: string;
      verificationBundleReference: string;
      verificationBundleSha256: string;
      verificationBundlePayload: unknown;
    }) => { ok: boolean; error?: string; approvedCount?: number };
  }>;
}>;

function formatTimestamp(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function decisionBadgeClass(status: string): string {
  if (status === "APPROVED" || status === "passed" || status === "ready" || status === "MATCHED" || status === "valid") {
    return "bg-emerald-50 text-emerald-800 ring-emerald-200";
  }
  if (status === "REJECTED" || status === "REVOKED" || status === "failed" || status === "MISMATCHED" || status === "invalid") {
    return "bg-red-50 text-red-800 ring-red-200";
  }
  if (status === "PENDING" || status === "blocked" || status === "unavailable" || status === "missing" || status === "disabled") {
    return "bg-amber-50 text-amber-800 ring-amber-200";
  }
  return "bg-slate-100 text-slate-700 ring-slate-200";
}

function getTechnicalApprovalEligibility(
  row: AdminV2JurisdictionRow,
  preflight: TechnicalVerificationBundlePreflightSummary | null,
): Readonly<{
  eligible: boolean;
  disabledReason: string | null;
  bundleEntry: JurisdictionBundlePreflightEntry | null;
}> {
  const bundleEntry = preflight?.byJurisdiction[row.jurisdiction] ?? null;
  if (!row.allowedActions.canApproveTechnicalBase) {
    return {
      eligible: false,
      disabledReason:
        row.allowedActions.technicalApproveBaseDisabledReason ??
        "Mandatory technical verification gates are not satisfied.",
      bundleEntry,
    };
  }
  if (!preflight) {
    return {
      eligible: false,
      disabledReason:
        "Load and validate an actual Technical Verification Bundle payload before approving (a hash alone is never sufficient).",
      bundleEntry: null,
    };
  }
  if (!bundleEntry || !bundleEntry.valid) {
    return {
      eligible: false,
      disabledReason:
        bundleEntry?.errorMessage ??
        preflight.errorMessage ??
        `Technical Verification Bundle validation failed for ${row.jurisdiction}.`,
      bundleEntry,
    };
  }
  return { eligible: true, disabledReason: null, bundleEntry };
}

function Pill({ status, label }: { status: string; label?: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${decisionBadgeClass(status)}`}
    >
      {label ?? status}
    </span>
  );
}

function ShortHash({ value }: { value: string | null }) {
  if (!value) return <span className="text-xs text-slate-400">—</span>;
  return (
    <code
      className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700"
      title={value}
    >
      {value.length > 16 ? `${value.slice(0, 12)}…${value.slice(-4)}` : value}
    </code>
  );
}

export function AdminTaxRulesV2JurisdictionReviewPanel({
  detail,
  currentVerification,
  onReadinessChange,
  previewMode,
}: AdminTaxRulesV2JurisdictionReviewPanelProps) {
  const [liveReadiness, setLiveReadiness] = useState<AdminV2JurisdictionReadinessReport | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterMode>("all");
  const [search, setSearch] = useState("");
  const [expandedJurisdiction, setExpandedJurisdiction] = useState<string | null>(null);
  const [historyByJurisdiction, setHistoryByJurisdiction] = useState<
    Record<string, { state: "loading" | "ready" | "unavailable" | "error"; items: readonly GovernedReviewEventRecord[]; message?: string }>
  >({});
  const [activeIntake, setActiveIntake] = useState<{
    jurisdiction: string;
    decision: IntakeDecision;
    supersedesId: string | null;
    reason: string;
    submitting: boolean;
    error: string | null;
  } | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [bundleReference, setBundleReference] = useState<string>(
    previewMode?.sampleBundleReference ?? "",
  );
  const [bundleSha256, setBundleSha256] = useState<string>(previewMode?.sampleBundleSha256 ?? "");
  const [bundleJsonText, setBundleJsonText] = useState<string>(() =>
    previewMode?.sampleBundlePayload
      ? JSON.stringify(previewMode.sampleBundlePayload, null, 2)
      : "",
  );
  const [bundlePreflight, setBundlePreflight] =
    useState<TechnicalVerificationBundlePreflightSummary | null>(
      previewMode?.initialPreflight ?? null,
    );
  const [preflightBusy, setPreflightBusy] = useState(false);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [selectedBulkJurisdictions, setSelectedBulkJurisdictions] = useState<string[]>([]);
  const [activeTechnicalApproval, setActiveTechnicalApproval] = useState<{
    items: ReadonlyArray<{ jurisdiction: string; supersedesId: string }>;
    reason: string;
    submitting: boolean;
    error: string | null;
  } | null>(null);
  const tableScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [tableViewportWidth, setTableViewportWidth] = useState<number | null>(null);

  const readiness = previewMode ? previewMode.readiness : liveReadiness;

  useEffect(() => {
    const node = tableScrollContainerRef.current;
    if (!node) return;
    const measure = () => {
      const nextWidth = node.clientWidth;
      setTableViewportWidth(nextWidth > 0 ? nextWidth : null);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadState, readiness]);

  const fetchReadiness = useCallback(async () => {
    if (previewMode || detail.schemaVersion !== 2) return;
    setLoadState("loading");
    setLoadError(null);
    try {
      const response = await fetch(
        `/api/admin/tax-rules/${detail.id}/jurisdiction-reviews/readiness`,
        { method: "GET", cache: "no-store" },
      );
      const payload = (await response.json().catch(() => ({}))) as ReadinessApiPayload;
      if (!response.ok || !payload.success) {
        throw new Error(payload.errorMessage ?? "Unable to load V2 jurisdiction review readiness.");
      }
      setLiveReadiness(payload.readiness ?? null);
      setLoadState("ready");
    } catch (error: unknown) {
      setLoadState("error");
      setLoadError(
        error instanceof Error ? error.message : "Unable to load V2 jurisdiction review readiness.",
      );
      setLiveReadiness(null);
    }
  }, [detail.id, detail.schemaVersion, previewMode]);

  const isPreviewMode = Boolean(previewMode);
  const previewResetToken = previewMode?.resetToken;
  const previewInitialPreflight = previewMode?.initialPreflight ?? null;
  const previewSampleRef = previewMode?.sampleBundleReference ?? "";
  const previewSampleSha = previewMode?.sampleBundleSha256 ?? "";
  const previewSamplePayload = previewMode?.sampleBundlePayload ?? null;

  useEffect(() => {
    if (isPreviewMode) {
      setLoadState("ready");
      setActionNotice(null);
      setActiveIntake(null);
      setActiveTechnicalApproval(null);
      setSelectedBulkJurisdictions([]);
      setPreflightError(null);
      setBundleReference(previewSampleRef);
      setBundleSha256(previewSampleSha);
      setBundleJsonText(
        previewSamplePayload ? JSON.stringify(previewSamplePayload, null, 2) : "",
      );
      setBundlePreflight(previewInitialPreflight);
      return;
    }
    setExpandedJurisdiction(null);
    setHistoryByJurisdiction({});
    setActiveIntake(null);
    setActiveTechnicalApproval(null);
    setSelectedBulkJurisdictions([]);
    setBundlePreflight(null);
    setPreflightError(null);
    setActionNotice(null);
    void fetchReadiness();
  }, [
    detail.id,
    currentVerification?.id,
    currentVerification?.verificationStatus,
    fetchReadiness,
    isPreviewMode,
    previewResetToken,
    previewInitialPreflight,
    previewSampleRef,
    previewSampleSha,
    previewSamplePayload,
  ]);

  useEffect(() => {
    onReadinessChange?.(readiness);
  }, [onReadinessChange, readiness]);

  const loadHistory = useCallback(
    async (jurisdiction: string) => {
      if (previewMode) return;
      setHistoryByJurisdiction((current) => ({
        ...current,
        [jurisdiction]: { state: "loading", items: current[jurisdiction]?.items ?? [] },
      }));
      try {
        const response = await fetch(
          `/api/admin/tax-rules/${detail.id}/jurisdiction-reviews?jurisdiction=${encodeURIComponent(jurisdiction)}`,
          { method: "GET", cache: "no-store" },
        );
        const payload = (await response.json().catch(() => ({}))) as HistoryApiPayload;
        if (!response.ok || !payload.success) {
          if (payload.errorCode === "REVIEW_RPC_NOT_DEPLOYED") {
            setHistoryByJurisdiction((current) => ({
              ...current,
              [jurisdiction]: {
                state: "unavailable",
                items: [],
                message: "Decision history unavailable — jurisdiction review database migrations are not applied.",
              },
            }));
            return;
          }
          throw new Error(payload.errorMessage ?? "Unable to load jurisdiction decision history.");
        }
        setHistoryByJurisdiction((current) => ({
          ...current,
          [jurisdiction]: { state: "ready", items: payload.items ?? [] },
        }));
      } catch (error: unknown) {
        setHistoryByJurisdiction((current) => ({
          ...current,
          [jurisdiction]: {
            state: "error",
            items: [],
            message:
              error instanceof Error
                ? error.message
                : "Unable to load jurisdiction decision history.",
          },
        }));
      }
    },
    [detail.id, previewMode],
  );

  const toggleExpand = useCallback(
    (jurisdiction: string) => {
      setActiveIntake(null);
      setExpandedJurisdiction((current) => {
        const next = current === jurisdiction ? null : jurisdiction;
        if (next && !previewMode) {
          void loadHistory(next);
        }
        return next;
      });
    },
    [loadHistory, previewMode],
  );

  const submitIntake = useCallback(async () => {
    if (!activeIntake || !readiness) return;
    const trimmedReason = activeIntake.reason.trim();
    if (!trimmedReason) {
      setActiveIntake((current) =>
        current ? { ...current, error: "A review reason is required." } : null,
      );
      return;
    }

    if (previewMode?.onSimulatedIntake) {
      previewMode.onSimulatedIntake({
        jurisdiction: activeIntake.jurisdiction,
        decision: activeIntake.decision,
        supersedesId: activeIntake.supersedesId,
        reason: trimmedReason,
      });
      setActionNotice(
        `Simulated ${activeIntake.decision} event for ${activeIntake.jurisdiction} in isolated DEV preview memory (no database write).`,
      );
      setActiveIntake(null);
      return;
    }

    setActiveIntake((current) => (current ? { ...current, submitting: true, error: null } : null));
    try {
      const response = await fetch(`/api/admin/tax-rules/${detail.id}/jurisdiction-reviews`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jurisdiction: activeIntake.jurisdiction,
          decision: activeIntake.decision,
          canonicalSha256: readiness.canonicalSha256,
          supersedesId: activeIntake.supersedesId,
          reason: trimmedReason,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as AppendApiPayload;
      if (!response.ok || !payload.success) {
        throw new Error(payload.errorMessage ?? "Unable to record jurisdiction review event.");
      }
      setActionNotice(
        `Recorded ${activeIntake.decision} event for ${activeIntake.jurisdiction}. This does not publish the ruleset or authorize runtime calculation.`,
      );
      setActiveIntake(null);
      await fetchReadiness();
      await loadHistory(activeIntake.jurisdiction);
    } catch (error: unknown) {
      setActiveIntake((current) =>
        current
          ? {
              ...current,
              submitting: false,
              error:
                error instanceof Error
                  ? error.message
                  : "Unable to record jurisdiction review event.",
            }
          : null,
      );
    }
  }, [activeIntake, detail.id, fetchReadiness, loadHistory, previewMode, readiness]);

  const handleBundleFileUpload = useCallback(async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    setBundleJsonText(text);
    if (!bundleReference.trim()) {
      setBundleReference(file.name);
    }
    setBundlePreflight(null);
    setPreflightError(null);
    setSelectedBulkJurisdictions([]);
  }, [bundleReference]);

  const runBundlePreflight = useCallback(async () => {
    setPreflightError(null);
    setSelectedBulkJurisdictions([]);
    setActiveTechnicalApproval(null);

    const trimmedRef = bundleReference.trim();
    const trimmedSha = bundleSha256.trim().toLowerCase();
    const trimmedJson = bundleJsonText.trim();

    if (!trimmedRef) {
      setPreflightError("A bundle reference path or identifier is required.");
      setBundlePreflight(null);
      return;
    }
    if (!/^[a-f0-9]{64}$/.test(trimmedSha)) {
      setPreflightError("Expected bundle SHA-256 must be a valid 64-character lowercase hex digest.");
      setBundlePreflight(null);
      return;
    }
    if (!trimmedJson) {
      setPreflightError(
        "Actual Technical Verification Bundle JSON content is required. A manually entered SHA-256 hash alone can never authorize approval.",
      );
      setBundlePreflight(null);
      return;
    }

    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(trimmedJson);
    } catch {
      setPreflightError("Technical Verification Bundle JSON is not valid JSON.");
      setBundlePreflight(null);
      return;
    }

    if (previewMode?.onSimulatedPreflight) {
      const result = previewMode.onSimulatedPreflight({
        verificationBundleReference: trimmedRef,
        verificationBundleSha256: trimmedSha,
        verificationBundlePayload: parsedPayload,
      });
      setBundlePreflight(result);
      return;
    }

    setPreflightBusy(true);
    try {
      const response = await fetch(
        `/api/admin/tax-rules/${detail.id}/jurisdiction-reviews/technical-approval/preflight`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            verificationBundleReference: trimmedRef,
            verificationBundleSha256: trimmedSha,
            verificationBundlePayload: parsedPayload,
          }),
        },
      );
      const payload = (await response.json().catch(() => ({}))) as PreflightApiPayload;
      if (!response.ok || !payload.success || !payload.preflight) {
        throw new Error(payload.errorMessage ?? "Unable to validate Technical Verification Bundle.");
      }
      setBundlePreflight(payload.preflight);
    } catch (error: unknown) {
      setBundlePreflight(null);
      setPreflightError(
        error instanceof Error ? error.message : "Unable to validate Technical Verification Bundle.",
      );
    } finally {
      setPreflightBusy(false);
    }
  }, [bundleJsonText, bundleReference, bundleSha256, detail.id, previewMode]);

  const submitTechnicalApproval = useCallback(async () => {
    if (!activeTechnicalApproval || !readiness || !bundlePreflight) return;
    const trimmedReason = activeTechnicalApproval.reason.trim();
    if (!trimmedReason) {
      setActiveTechnicalApproval((current) =>
        current ? { ...current, error: "An audit reason is required." } : null,
      );
      return;
    }
    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(bundleJsonText);
    } catch {
      setActiveTechnicalApproval((current) =>
        current ? { ...current, error: "Loaded bundle JSON is invalid. Re-run preflight." } : null,
      );
      return;
    }

    if (previewMode?.onSimulatedTechnicalApprove) {
      const result = previewMode.onSimulatedTechnicalApprove({
        items: activeTechnicalApproval.items,
        reason: trimmedReason,
        verificationBundleReference: bundlePreflight.bundleReference,
        verificationBundleSha256: bundlePreflight.expectedBundleSha256,
        verificationBundlePayload: parsedPayload,
      });
      if (!result.ok) {
        setActiveTechnicalApproval((current) =>
          current
            ? {
                ...current,
                error: result.error ?? "Simulated technical approval rejected.",
              }
            : null,
        );
        return;
      }
      const codes = activeTechnicalApproval.items.map((item) => item.jurisdiction).join(", ");
      setActionNotice(
        `Simulated ${LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL} approval for ${codes} in isolated DEV preview memory (no database write).`,
      );
      setActiveTechnicalApproval(null);
      setSelectedBulkJurisdictions([]);
      return;
    }

    setActiveTechnicalApproval((current) =>
      current ? { ...current, submitting: true, error: null } : null,
    );
    try {
      const isBulk = activeTechnicalApproval.items.length > 1;
      const body = isBulk
        ? {
            items: activeTechnicalApproval.items,
            canonicalSha256: readiness.canonicalSha256,
            reason: trimmedReason,
            verificationBundleReference: bundlePreflight.bundleReference,
            verificationBundleSha256: bundlePreflight.expectedBundleSha256,
            verificationBundlePayload: parsedPayload,
          }
        : {
            jurisdiction: activeTechnicalApproval.items[0].jurisdiction,
            supersedesId: activeTechnicalApproval.items[0].supersedesId,
            canonicalSha256: readiness.canonicalSha256,
            reason: trimmedReason,
            verificationBundleReference: bundlePreflight.bundleReference,
            verificationBundleSha256: bundlePreflight.expectedBundleSha256,
            verificationBundlePayload: parsedPayload,
          };

      const response = await fetch(
        `/api/admin/tax-rules/${detail.id}/jurisdiction-reviews/technical-approval`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const payload = (await response.json().catch(() => ({}))) as TechnicalApproveApiPayload;
      if (!response.ok || !payload.success) {
        throw new Error(
          payload.errorMessage ?? "Unable to record technical verification approval.",
        );
      }
      const codes = activeTechnicalApproval.items.map((item) => item.jurisdiction).join(", ");
      setActionNotice(
        `Recorded ${LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL} approval for ${codes}. This does not publish the ruleset on its own.`,
      );
      setActiveTechnicalApproval(null);
      setSelectedBulkJurisdictions([]);
      await fetchReadiness();
      if (activeTechnicalApproval.items.length === 1) {
        await loadHistory(activeTechnicalApproval.items[0].jurisdiction);
      }
    } catch (error: unknown) {
      setActiveTechnicalApproval((current) =>
        current
          ? {
              ...current,
              submitting: false,
              error:
                error instanceof Error
                  ? error.message
                  : "Unable to record technical verification approval.",
            }
          : null,
      );
    }
  }, [
    activeTechnicalApproval,
    bundleJsonText,
    bundlePreflight,
    detail.id,
    fetchReadiness,
    loadHistory,
    previewMode,
    readiness,
  ]);

  const eligibleTechnicalRows = useMemo(() => {
    if (!readiness) return [];
    return readiness.jurisdictions.filter(
      (row) => getTechnicalApprovalEligibility(row, bundlePreflight).eligible,
    );
  }, [bundlePreflight, readiness]);

  const filteredJurisdictions = useMemo(() => {
    if (!readiness) return [];
    const term = search.trim().toLowerCase();
    return readiness.jurisdictions.filter((row) => {
      if (filter === "blockers" && row.blockers.length === 0) return false;
      if (filter === "requested" && !row.runtimeAuthorizationRequested) return false;
      if (
        (filter === "APPROVED" ||
          filter === "PENDING" ||
          filter === "REJECTED" ||
          filter === "REVOKED" ||
          filter === "NONE") &&
        row.reviewerDecisionStatus !== filter
      ) {
        return false;
      }
      if (!term) return true;
      return (
        row.jurisdiction.toLowerCase().includes(term) ||
        row.stateName.toLowerCase().includes(term)
      );
    });
  }, [filter, readiness, search]);

  if (detail.schemaVersion !== 2) return null;

  return (
    <section
      className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
      aria-labelledby="v2-jurisdiction-review-heading"
      data-testid="admin-v2-jurisdiction-review-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="v2-jurisdiction-review-heading" className="text-base font-semibold text-slate-950">
            V2 Jurisdiction Review &amp; Publication Readiness
          </h3>
          <p className="mt-1 text-xs text-slate-600">
            Two-tier per-jurisdiction authorization governance ({LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL} or Independent Professional Attested) for immutable V2 candidate{" "}
            <span className="font-mono">{detail.canonicalRulesetId}</span> (v{detail.version}).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {previewMode ? (
            <span className="rounded-full bg-purple-100 px-2.5 py-1 text-xs font-semibold text-purple-900 ring-1 ring-inset ring-purple-300">
              Synthetic DEV Preview · No DB Writes
            </span>
          ) : null}
          {readiness ? (
            <>
              <Pill
                status={readiness.technicalVerificationReadiness.status}
                label={`Technical Founder Verification: ${
                  readiness.technicalVerificationReadiness.status === "ready"
                    ? previewMode
                      ? "Enabled (Synthetic)"
                      : "Enabled"
                    : readiness.technicalVerificationReadiness.status === "unavailable"
                      ? "Unavailable"
                      : "Disabled"
                }`}
              />
              <Pill
                status={readiness.professionalAttestationReadiness.status}
                label={`Independent Professional Attestation: ${
                  readiness.professionalAttestationReadiness.status === "ready"
                    ? previewMode
                      ? "Enabled (Synthetic)"
                      : "Enabled"
                    : readiness.professionalAttestationReadiness.status === "unavailable"
                      ? "Unavailable"
                      : "Disabled"
                }`}
              />
            </>
          ) : null}
        </div>
      </div>

      {loadState === "loading" ? (
        <p className="text-sm text-slate-600">Loading V2 jurisdiction review readiness…</p>
      ) : null}

      {loadState === "error" ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
          <p>{loadError ?? "Unable to load V2 jurisdiction review readiness."}</p>
          {!previewMode ? (
            <button
              type="button"
              className="mt-2 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800"
              onClick={() => void fetchReadiness()}
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {readiness ? (
        <div className="space-y-4">
          {readiness.contractStatus === "migrations_unavailable" ? (
            <div
              className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950"
              role="status"
              data-testid="v2-migrations-unavailable-banner"
            >
              <p className="font-semibold">Jurisdiction review database migrations (032/033/035) are not applied</p>
              <p className="mt-1 text-xs leading-relaxed text-amber-900">
                Existing Admin V2 upload, preview, validation, import, and official-source verification remain operational. Append-only reviewer history, intake actions, technical approval controls, and governed V2 publication are disabled until required migrations are separately authorized and applied.
              </p>
            </div>
          ) : !readiness.tieredGovernanceMigrationAvailable ? (
            <div
              className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950"
              role="status"
              data-testid="v2-migration-035-unavailable-banner"
            >
              <p className="font-semibold">Two-tier governance migration (035) is not yet applied</p>
              <p className="mt-1 text-xs leading-relaxed text-amber-900">
                Migrations 032/033 are operational, so existing PENDING, REJECTED, REVOKED, and history controls remain available. Technical Founder verification approval controls remain disabled until migration 035 is separately authorized and applied and technical authorization is enabled.
              </p>
            </div>
          ) : null}

          {/* Dual-gate distinction: Official-Source Verification vs Per-Jurisdiction Authorization */}
          <div
            className="grid gap-3 md:grid-cols-2"
            data-testid="v2-dual-gate-comparison"
          >
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Gate 1 · Official-Source Verification
                </h4>
                <Pill
                  status={readiness.officialSourceVerification.status}
                  label={readiness.officialSourceVerification.label}
                />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                {readiness.officialSourceVerification.explanation}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Gate 2 · Per-Jurisdiction Authorization
                </h4>
                <Pill
                  status={readiness.independentReviewerApproval.status}
                  label={readiness.independentReviewerApproval.label}
                />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                {readiness.independentReviewerApproval.explanation}
              </p>
            </div>
          </div>

          {/* Separate Readiness States: Technical Founder Verification vs Independent Professional Attestation */}
          <div
            className="grid gap-3 md:grid-cols-2"
            data-testid="v2-two-tier-readiness"
          >
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                  Tier 1 · {readiness.technicalVerificationReadiness.provenanceLabel}
                </h4>
                <Pill
                  status={readiness.technicalVerificationReadiness.status}
                  label={readiness.technicalVerificationReadiness.label}
                />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                {readiness.technicalVerificationReadiness.explanation}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                  Tier 2 · {readiness.professionalAttestationReadiness.provenanceLabel}
                </h4>
                <Pill
                  status={readiness.professionalAttestationReadiness.status}
                  label={readiness.professionalAttestationReadiness.label}
                />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                {readiness.professionalAttestationReadiness.explanation}
              </p>
            </div>
          </div>

          {/* Publication Readiness & Exact Blockers */}
          <div
            className={`rounded-xl border p-3.5 text-sm ${
              readiness.publicationReadiness.eligible
                ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                : "border-amber-200 bg-amber-50/70 text-amber-950"
            }`}
            data-testid="v2-publication-readiness-summary"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                {readiness.publicationReadiness.eligible
                  ? "Governed V2 publication readiness: Eligible (pre-publication check passed)"
                  : "Governed V2 publication readiness: Blocked"}
              </span>
              <Pill
                status={readiness.publicationReadiness.eligible ? "ready" : "blocked"}
                label={readiness.publicationReadiness.eligible ? "Ready" : `${readiness.publicationReadiness.blockers.length} Blocker(s)`}
              />
            </div>
            {readiness.publicationReadiness.blockers.length > 0 ? (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-900">
                {readiness.publicationReadiness.blockers.map((blocker, index) => (
                  <li key={`${index}-${blocker}`}>{blocker}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-emerald-900">
                Official-source verification and exact per-jurisdiction approval checks are satisfied for this candidate.
              </p>
            )}
          </div>

          {/* Summary Counts */}
          <dl
            className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7"
            data-testid="v2-jurisdiction-counts"
          >
            <SummaryTile label="Applicable" value={readiness.applicableCount} />
            <SummaryTile label="Requested Auth" value={readiness.summary.requestedAuthorizationCount} />
            <SummaryTile label="Actual Runtime Auth" value={readiness.summary.actualRuntimeAuthorizedCount} />
            <SummaryTile label="Approved" value={readiness.summary.approvedCount} />
            <SummaryTile label="Pending" value={readiness.summary.pendingCount} />
            <SummaryTile label="Rejected / Revoked" value={readiness.summary.rejectedCount + readiness.summary.revokedCount} />
            <SummaryTile label="No Decision" value={readiness.summary.noDecisionCount} />
          </dl>

          {actionNotice ? (
            <p
              className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900"
              role="status"
            >
              {actionNotice}
            </p>
          ) : null}

          {/* Technical Verification Bundle Loader & Content Validation Preflight */}
          <div
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
            data-testid="v2-technical-bundle-preflight"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                  Technical Verification Bundle Validation ({LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL})
                </h4>
                <p className="mt-1 text-xs text-slate-600">
                  Load the actual Technical Verification Bundle JSON and expected SHA-256 to validate canonical hash, ruleset binding, evidence lineage, benchmarks, regression suite, and second-pass cross-check. A manually entered hash or self-declared passing status is never sufficient.
                </p>
              </div>
              {bundlePreflight ? (
                <Pill
                  status={
                    bundlePreflight.bundleFormatValid &&
                    bundlePreflight.bundleHashMatches &&
                    bundlePreflight.rulesetBindingMatches &&
                    !bundlePreflight.errorCode
                      ? "valid"
                      : "invalid"
                  }
                  label={
                    bundlePreflight.bundleFormatValid &&
                    bundlePreflight.bundleHashMatches &&
                    bundlePreflight.rulesetBindingMatches &&
                    !bundlePreflight.errorCode
                      ? `Bundle Validated (${
                          Object.values(bundlePreflight.byJurisdiction).filter((entry) => entry.valid)
                            .length
                        } covered)`
                      : `Bundle Invalid (${bundlePreflight.errorCode ?? "FAILED"})`
                  }
                />
              ) : (
                <Pill status="missing" label="No Bundle Validated" />
              )}
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <label className="block text-xs font-medium text-slate-700">
                Bundle Reference (path / artifact ID)
                <input
                  type="text"
                  value={bundleReference}
                  onChange={(event) => {
                    setBundleReference(event.target.value);
                    setBundlePreflight(null);
                  }}
                  placeholder="artifacts/finance/2026/technical-verification-bundle.json"
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block text-xs font-medium text-slate-700">
                Expected Bundle SHA-256 (64-char hex)
                <input
                  type="text"
                  value={bundleSha256}
                  onChange={(event) => {
                    setBundleSha256(event.target.value);
                    setBundlePreflight(null);
                  }}
                  placeholder="64-character lowercase SHA-256 digest"
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-700" htmlFor="v2-bundle-json-textarea">
                  Actual Technical Verification Bundle JSON Payload
                </label>
                <label className="cursor-pointer rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100">
                  Load JSON File…
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null;
                      void handleBundleFileUpload(file);
                      event.target.value = "";
                    }}
                  />
                </label>
              </div>
              <textarea
                id="v2-bundle-json-textarea"
                rows={4}
                value={bundleJsonText}
                onChange={(event) => {
                  setBundleJsonText(event.target.value);
                  setBundlePreflight(null);
                }}
                placeholder='Paste or load the generated Technical Verification Bundle JSON (schemaVersion: "immifin.finance.technical-verification-bundle.v1")…'
                className="block w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-[11px] text-slate-900"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={preflightBusy}
                onClick={() => void runBundlePreflight()}
                data-testid="v2-validate-bundle-btn"
                className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
              >
                {preflightBusy ? "Validating Bundle Contents…" : "Validate Bundle Contents (Preflight)"}
              </button>
              {bundlePreflight ? (
                <button
                  type="button"
                  onClick={() => {
                    setBundlePreflight(null);
                    setPreflightError(null);
                    setSelectedBulkJurisdictions([]);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Clear Validation
                </button>
              ) : null}
            </div>

            {preflightError ? (
              <p className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs font-medium text-red-800" role="alert">
                {preflightError}
              </p>
            ) : null}

            {bundlePreflight ? (
              <div
                className={`rounded-lg border p-3 text-xs ${
                  bundlePreflight.errorCode
                    ? "border-red-200 bg-red-50 text-red-900"
                    : "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                }`}
                data-testid="v2-bundle-preflight-result"
              >
                {bundlePreflight.errorMessage ? (
                  <p className="font-semibold text-red-800">
                    Validation failed ({bundlePreflight.errorCode}): {bundlePreflight.errorMessage}
                  </p>
                ) : (
                  <p className="font-semibold text-emerald-900">
                    Bundle content SHA-256 and ruleset binding verified ({bundlePreflight.bundleReference}).
                  </p>
                )}
                <dl className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="text-[11px] text-slate-500">Computed SHA-256</dt>
                    <dd className="mt-0.5">
                      <ShortHash value={bundlePreflight.computedBundleSha256} />
                      <span className="ml-1.5 text-[11px] font-semibold">
                        {bundlePreflight.bundleHashMatches ? "Match" : "Mismatch"}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500">Regression Suite</dt>
                    <dd className="mt-0.5 font-medium">
                      {bundlePreflight.regressionSuite?.passed
                        ? `Passed (${bundlePreflight.regressionSuite.totalCount}/${bundlePreflight.regressionSuite.totalCount}, 0 failed)`
                        : "Not validated / failed"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500">Second-Pass Verification</dt>
                    <dd className="mt-0.5 font-medium">
                      {bundlePreflight.secondPassVerification?.completed
                        ? `Completed (${bundlePreflight.secondPassVerification.actorType})`
                        : "Not validated / incomplete"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500">Engine Commit / Verified At</dt>
                    <dd className="mt-0.5 font-mono text-[11px]">
                      {bundlePreflight.gitCommitSha ?? "—"} · {formatTimestamp(bundlePreflight.verifiedAt)}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : null}
          </div>

          {/* Bulk Technical Approval Toolbar (Evidence-Ready Eligible Subset Only) */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs"
            data-testid="v2-bulk-technical-approval-bar"
          >
            <div className="space-y-0.5">
              <p className="font-semibold text-slate-900">
                Bulk Technical Approval (Evidence-Ready Subset Only)
              </p>
              <p className="text-[11px] text-slate-600">
                Eligible now: <span className="font-semibold text-slate-900">{eligibleTechnicalRows.length}</span>{" "}
                · Selected: <span className="font-semibold text-slate-900">{selectedBulkJurisdictions.length}</span>. Unverified, non-PENDING, or bundle-invalid jurisdictions can never be selected or bulk-approved.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={eligibleTechnicalRows.length === 0}
                onClick={() =>
                  setSelectedBulkJurisdictions(eligibleTechnicalRows.map((row) => row.jurisdiction))
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Select Eligible Subset ({eligibleTechnicalRows.length})
              </button>
              {selectedBulkJurisdictions.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setSelectedBulkJurisdictions([])}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Clear
                </button>
              ) : null}
              <button
                type="button"
                disabled={selectedBulkJurisdictions.length === 0}
                data-testid="v2-bulk-technical-approve-btn"
                onClick={() => {
                  const items = selectedBulkJurisdictions
                    .map((code) => readiness.jurisdictions.find((row) => row.jurisdiction === code))
                    .filter(
                      (row): row is AdminV2JurisdictionRow =>
                        Boolean(row) &&
                        Boolean(row?.currentEventId) &&
                        getTechnicalApprovalEligibility(row!, bundlePreflight).eligible,
                    )
                    .map((row) => ({
                      jurisdiction: row.jurisdiction,
                      supersedesId: row.currentEventId!,
                    }));
                  if (items.length === 0) return;
                  setActiveIntake(null);
                  setActiveTechnicalApproval({
                    items,
                    reason: "",
                    submitting: false,
                    error: null,
                  });
                }}
                className="rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
              >
                Approve Selected ({selectedBulkJurisdictions.length}) — {LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL}
              </button>
            </div>
          </div>

          {activeTechnicalApproval && activeTechnicalApproval.items.length > 1 ? (
            <div
              className="space-y-2 rounded-xl border border-emerald-300 bg-emerald-50/60 p-3.5 text-xs"
              data-testid="v2-bulk-technical-approval-confirm"
            >
              <p className="font-semibold text-emerald-950">
                Confirm Bulk {LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL} Approval (
                {activeTechnicalApproval.items.map((item) => item.jurisdiction).join(", ")})
              </p>
              <p className="text-[11px] text-emerald-900">
                Each jurisdiction will be individually re-validated server-side against the Technical Verification Bundle and retained official evidence before appending an immutable APPROVED event with <code className="font-mono">independent_reviewer_id = NULL</code>.
              </p>
              <label className="block font-medium text-slate-700">
                Audit Reason (required)
                <textarea
                  rows={2}
                  value={activeTechnicalApproval.reason}
                  onChange={(event) =>
                    setActiveTechnicalApproval((current) =>
                      current ? { ...current, reason: event.target.value, error: null } : null,
                    )
                  }
                  placeholder="Record the technical verification authorization rationale…"
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-xs text-slate-900"
                />
              </label>
              {activeTechnicalApproval.error ? (
                <p className="font-medium text-red-700" role="alert">
                  {activeTechnicalApproval.error}
                </p>
              ) : null}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={activeTechnicalApproval.submitting}
                  onClick={() => void submitTechnicalApproval()}
                  className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {activeTechnicalApproval.submitting
                    ? "Recording Bulk Approvals…"
                    : `Confirm Bulk Approval (${activeTechnicalApproval.items.length})`}
                </button>
                <button
                  type="button"
                  disabled={activeTechnicalApproval.submitting}
                  onClick={() => setActiveTechnicalApproval(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter jurisdictions by review status">
              {(
                [
                  ["all", `All (${readiness.applicableCount})`],
                  ["blockers", `Blockers (${readiness.jurisdictions.filter((j) => j.blockers.length > 0).length})`],
                  ["requested", `Requested (${readiness.summary.requestedAuthorizationCount})`],
                  ["APPROVED", `Approved (${readiness.summary.approvedCount})`],
                  ["PENDING", `Pending (${readiness.summary.pendingCount})`],
                  ["REJECTED", `Rejected (${readiness.summary.rejectedCount})`],
                  ["REVOKED", `Revoked (${readiness.summary.revokedCount})`],
                  ["NONE", `None (${readiness.summary.noDecisionCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    filter === key
                      ? "bg-brand-700 text-white"
                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Filter state (e.g. CA, Georgia)…"
              aria-label="Filter jurisdictions by code or name"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 sm:w-56"
            />
          </div>

          {/* Jurisdiction Table */}
          <div
            ref={tableScrollContainerRef}
            className="overflow-x-auto rounded-xl border border-slate-200 bg-white"
            data-testid="v2-jurisdiction-table-scroll"
          >
            <table className="min-w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-8 px-2 py-2.5 text-center">
                    <span className="sr-only">Bulk Select</span>
                  </th>
                  <th className="px-3 py-2.5">Jurisdiction</th>
                  <th className="px-3 py-2.5">Evidence Lineage</th>
                  <th className="px-3 py-2.5">Reviewer Decision</th>
                  <th className="px-3 py-2.5">Authorization Provenance</th>
                  <th className="px-3 py-2.5">Auth Requested</th>
                  <th className="px-3 py-2.5">Actual Runtime</th>
                  <th className="px-3 py-2.5">Blockers</th>
                  <th className="sticky right-0 z-10 border-l border-slate-200 bg-slate-50 px-3 py-2.5 text-right shadow-[-4px_0_8px_-4px_rgba(15,23,42,0.12)]">
                    Details
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredJurisdictions.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-3 py-4 text-center text-slate-500">
                      No jurisdictions match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredJurisdictions.map((row) => {
                    const isExpanded = expandedJurisdiction === row.jurisdiction;
                    const techEligibility = getTechnicalApprovalEligibility(row, bundlePreflight);
                    const isBulkChecked =
                      techEligibility.eligible && selectedBulkJurisdictions.includes(row.jurisdiction);
                    const historyState = previewMode
                      ? readiness.contractStatus === "migrations_unavailable"
                        ? {
                            state: "unavailable" as const,
                            items: [] as readonly GovernedReviewEventRecord[],
                            message:
                              "Decision history unavailable — jurisdiction review database migrations are not applied.",
                          }
                        : {
                            state: "ready" as const,
                            items: previewMode.historyByJurisdiction[row.jurisdiction] ?? [],
                            message: undefined,
                          }
                      : historyByJurisdiction[row.jurisdiction];

                    return (
                      <Fragment key={row.jurisdiction}>
                        <tr
                          className={
                            isExpanded
                              ? "group bg-brand-50/40"
                              : "group hover:bg-slate-50"
                          }
                          data-testid={`v2-jurisdiction-row-${row.jurisdiction}`}
                        >
                          <td className="px-2 py-2.5 text-center">
                            <input
                              type="checkbox"
                              aria-label={`Select ${row.jurisdiction} for bulk technical approval`}
                              disabled={!techEligibility.eligible}
                              checked={isBulkChecked}
                              title={
                                techEligibility.eligible
                                  ? `Eligible for ${LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL} bulk approval`
                                  : techEligibility.disabledReason ?? "Not eligible for bulk technical approval"
                              }
                              onChange={(event) => {
                                if (!techEligibility.eligible) return;
                                setSelectedBulkJurisdictions((current) =>
                                  event.target.checked
                                    ? Array.from(new Set([...current, row.jurisdiction]))
                                    : current.filter((code) => code !== row.jurisdiction),
                                );
                              }}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                            />
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-slate-900">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => toggleExpand(row.jurisdiction)}
                              data-testid={`v2-jurisdiction-toggle-${row.jurisdiction}`}
                              className="group/name flex w-full items-start gap-1.5 rounded-md text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-1"
                            >
                              <svg
                                viewBox="0 0 16 16"
                                fill="currentColor"
                                aria-hidden="true"
                                className={`mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover/name:text-brand-700 ${
                                  isExpanded ? "rotate-90 text-brand-700" : ""
                                }`}
                              >
                                <path
                                  fillRule="evenodd"
                                  d="M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06-1.06L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z"
                                  clipRule="evenodd"
                                />
                              </svg>
                              <span className="min-w-0">
                                <span className="block font-semibold text-brand-900 group-hover/name:underline">
                                  {row.jurisdiction}
                                </span>
                                <span className="block font-normal text-slate-600 group-hover/name:text-brand-800">
                                  {row.stateName}
                                </span>
                              </span>
                            </button>
                          </td>
                          <td className="px-3 py-2.5">
                            <Pill status={row.evidenceStatus} />
                            <div className="mt-1">
                              <ShortHash value={row.evidencePacketSha256} />
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <Pill status={row.reviewerDecisionStatus} />
                            {row.currentEventNumber !== null ? (
                              <span className="mt-1 block text-[11px] text-slate-500">
                                Event #{row.currentEventNumber}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">
                            {row.reviewerProvenance?.approvalMode === TECHNICAL_APPROVAL_MODE ? (
                              <>
                                <span
                                  className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-900 ring-1 ring-inset ring-indigo-200"
                                  data-testid={`v2-technical-provenance-badge-${row.jurisdiction}`}
                                >
                                  {LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL}
                                </span>
                                <span className="mt-1 block text-[11px] text-slate-500">
                                  Recorded by {row.reviewerProvenance.recordedByClerkUserId}
                                </span>
                              </>
                            ) : row.reviewerProvenance?.independentReviewerId ? (
                              <>
                                <span className="font-medium text-slate-900">
                                  {row.reviewerProvenance.independentReviewerId}
                                </span>
                                <span className="block text-[11px] text-slate-500">
                                  {formatTimestamp(row.reviewerProvenance.reviewerDecidedAt)}
                                </span>
                              </>
                            ) : row.reviewerProvenance ? (
                              <span className="text-[11px] text-slate-500">
                                Recorded by {row.reviewerProvenance.recordedByClerkUserId}
                              </span>
                            ) : readiness.contractStatus === "migrations_unavailable" ? (
                              <span className="text-[11px] text-amber-800">
                                Unavailable (migrations not applied)
                              </span>
                            ) : (
                              <span className="text-slate-400">None</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={
                                row.runtimeAuthorizationRequested
                                  ? "font-semibold text-brand-800"
                                  : "text-slate-500"
                              }
                            >
                              {row.runtimeAuthorizationRequested ? "Requested" : "Not requested"}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <Pill
                              status={row.actualRuntimeAuthorized ? "APPROVED" : "NONE"}
                              label={row.actualRuntimeAuthorized ? "Authorized" : "Not authorized"}
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            {row.blockers.length === 0 ? (
                              <span className="text-emerald-700">None</span>
                            ) : (
                              <span className="font-medium text-amber-800">
                                {row.blockers.length} blocker{row.blockers.length === 1 ? "" : "s"}
                              </span>
                            )}
                          </td>
                          <td
                            className={`sticky right-0 z-10 border-l border-slate-200 px-3 py-2.5 text-right shadow-[-4px_0_8px_-4px_rgba(15,23,42,0.12)] ${
                              isExpanded
                                ? "bg-brand-50"
                                : "bg-white group-hover:bg-slate-50"
                            }`}
                          >
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => toggleExpand(row.jurisdiction)}
                              data-testid={`v2-jurisdiction-inspect-${row.jurisdiction}`}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-slate-50"
                            >
                              {isExpanded ? "Hide" : "Inspect"}
                            </button>
                          </td>
                        </tr>

                        {isExpanded ? (
                          <tr className="bg-slate-50/70">
                            <td colSpan={9} className="p-0">
                              <div
                                className="sticky left-0 box-border px-4 py-4"
                                style={
                                  tableViewportWidth !== null
                                    ? { width: `${tableViewportWidth}px`, maxWidth: "100%" }
                                    : { maxWidth: "100%" }
                                }
                                data-testid={`v2-jurisdiction-expanded-viewport-${row.jurisdiction}`}
                              >
                                <JurisdictionExpandedDetails
                                  row={row}
                                  readiness={readiness}
                                  bundlePreflight={bundlePreflight}
                                  techEligibility={techEligibility}
                                  contractStatus={readiness.contractStatus}
                                  historyState={historyState}
                                  activeIntake={
                                    activeIntake?.jurisdiction === row.jurisdiction
                                      ? activeIntake
                                      : null
                                  }
                                  activeSingleTechnicalApproval={
                                    activeTechnicalApproval &&
                                    activeTechnicalApproval.items.length === 1 &&
                                    activeTechnicalApproval.items[0].jurisdiction === row.jurisdiction
                                      ? activeTechnicalApproval
                                      : null
                                  }
                                  onStartIntake={(decision) => {
                                    setActiveTechnicalApproval(null);
                                    setActiveIntake({
                                      jurisdiction: row.jurisdiction,
                                      decision,
                                      supersedesId: row.currentEventId,
                                      reason: "",
                                      submitting: false,
                                      error: null,
                                    });
                                  }}
                                  onStartTechnicalApproval={() => {
                                    if (!techEligibility.eligible || !row.currentEventId) return;
                                    setActiveIntake(null);
                                    setActiveTechnicalApproval({
                                      items: [
                                        {
                                          jurisdiction: row.jurisdiction,
                                          supersedesId: row.currentEventId,
                                        },
                                      ],
                                      reason: "",
                                      submitting: false,
                                      error: null,
                                    });
                                  }}
                                  onTechnicalReasonChange={(reason) =>
                                    setActiveTechnicalApproval((current) =>
                                      current ? { ...current, reason, error: null } : null,
                                    )
                                  }
                                  onCancelTechnicalApproval={() => setActiveTechnicalApproval(null)}
                                  onSubmitTechnicalApproval={() => void submitTechnicalApproval()}
                                  onReasonChange={(reason) =>
                                    setActiveIntake((current) =>
                                      current ? { ...current, reason, error: null } : null,
                                    )
                                  }
                                  onCancelIntake={() => setActiveIntake(null)}
                                  onSubmitIntake={() => void submitIntake()}
                                />
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function SummaryTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 text-lg font-bold text-slate-950">{value}</dd>
    </div>
  );
}

function JurisdictionExpandedDetails({
  row,
  readiness,
  bundlePreflight,
  techEligibility,
  contractStatus,
  historyState,
  activeIntake,
  activeSingleTechnicalApproval,
  onStartIntake,
  onStartTechnicalApproval,
  onTechnicalReasonChange,
  onCancelTechnicalApproval,
  onSubmitTechnicalApproval,
  onReasonChange,
  onCancelIntake,
  onSubmitIntake,
}: Readonly<{
  row: AdminV2JurisdictionRow;
  readiness: AdminV2JurisdictionReadinessReport;
  bundlePreflight: TechnicalVerificationBundlePreflightSummary | null;
  techEligibility: ReturnType<typeof getTechnicalApprovalEligibility>;
  contractStatus: AdminV2JurisdictionReadinessReport["contractStatus"];
  historyState?: {
    state: "loading" | "ready" | "unavailable" | "error";
    items: readonly GovernedReviewEventRecord[];
    message?: string;
  };
  activeIntake: {
    jurisdiction: string;
    decision: IntakeDecision;
    supersedesId: string | null;
    reason: string;
    submitting: boolean;
    error: string | null;
  } | null;
  activeSingleTechnicalApproval: {
    items: ReadonlyArray<{ jurisdiction: string; supersedesId: string }>;
    reason: string;
    submitting: boolean;
    error: string | null;
  } | null;
  onStartIntake: (decision: IntakeDecision) => void;
  onStartTechnicalApproval: () => void;
  onTechnicalReasonChange: (reason: string) => void;
  onCancelTechnicalApproval: () => void;
  onSubmitTechnicalApproval: () => void;
  onReasonChange: (reason: string) => void;
  onCancelIntake: () => void;
  onSubmitIntake: () => void;
}>) {
  const bundleEntry = techEligibility.bundleEntry;
  const effectiveBundleRef =
    row.reviewerProvenance?.verificationBundleReference ?? bundleEntry?.bundleReference ?? null;
  const effectiveBundleSha =
    row.reviewerProvenance?.verificationBundleSha256 ?? bundleEntry?.bundleSha256 ?? null;
  const unsupportedComponents =
    bundleEntry && bundleEntry.unsupportedComponents.length > 0
      ? bundleEntry.unsupportedComponents
      : row.unsupportedComponents;
  const limitations =
    bundleEntry && bundleEntry.limitations.length > 0
      ? bundleEntry.limitations
      : row.limitations;

  return (
    <div className="min-w-0 space-y-4" data-testid={`v2-jurisdiction-expanded-${row.jurisdiction}`}>
      {/* Blockers */}
      {row.blockers.length > 0 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <h5 className="text-xs font-semibold text-amber-950">Outstanding publication blockers</h5>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-amber-900">
            {row.blockers.map((blocker, idx) => (
              <li key={idx}>{blocker}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Jurisdiction-Level Technical Verification Details */}
      <div
        className="rounded-lg border border-slate-200 bg-white p-3"
        data-testid={`v2-technical-details-${row.jurisdiction}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="text-xs font-semibold text-slate-900">
            Technical Verification &amp; Bundle Details ({row.jurisdiction})
          </h5>
          <Pill
            status={bundleEntry ? (bundleEntry.valid ? "valid" : "invalid") : "missing"}
            label={
              bundleEntry
                ? bundleEntry.valid
                  ? "Bundle Validated"
                  : `Bundle Invalid (${bundleEntry.errorCode ?? "FAILED"})`
                : effectiveBundleSha
                  ? "Approved with Bundle"
                  : "Bundle Not Loaded"
            }
          />
        </div>
        <dl className="mt-2.5 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-slate-500">Official-Source Verification (Gate 1)</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {readiness.officialSourceVerification.label}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Evidence Lineage Status</dt>
            <dd className="mt-0.5">
              <Pill status={row.evidenceStatus} />
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Technical Verification Bundle Ref &amp; SHA-256</dt>
            <dd className="mt-0.5 break-all font-mono text-[11px] text-slate-700">
              {effectiveBundleRef ?? "Not loaded"}
              {effectiveBundleSha ? (
                <div className="mt-0.5">
                  <ShortHash value={effectiveBundleSha} />
                </div>
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Benchmark Validation</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {bundleEntry?.benchmarkPassed
                ? `Passed (${bundleEntry.benchmarkCaseCount} case${bundleEntry.benchmarkCaseCount === 1 ? "" : "s"})`
                : bundleEntry
                  ? "Failed / Incomplete"
                  : "Not validated"}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Regression Validation</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {bundleEntry?.regressionPassed && bundleEntry.regressionTotalCount !== null
                ? `Passed (${bundleEntry.regressionTotalCount}/${bundleEntry.regressionTotalCount}, ${bundleEntry.regressionFailedCount ?? 0} failed)`
                : bundlePreflight?.regressionSuite?.passed
                  ? `Passed (${bundlePreflight.regressionSuite.totalCount}/${bundlePreflight.regressionSuite.totalCount}, 0 failed)`
                  : "Not validated"}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Second-Pass Technical Verification</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {bundleEntry?.secondPassVerified
                ? "Completed (INTERNAL_TECHNICAL_CROSS_CHECK)"
                : "Not validated"}
            </dd>
          </div>
        </dl>

        <div className="mt-3 grid gap-3 border-t border-slate-100 pt-2.5 text-xs md:grid-cols-2">
          <div>
            <p className="font-semibold text-slate-700">Unsupported Components</p>
            {unsupportedComponents.length > 0 ? (
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-slate-600">
                {unsupportedComponents.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[11px] text-slate-500">None specified.</p>
            )}
          </div>
          <div>
            <p className="font-semibold text-slate-700">Known Limitations</p>
            {limitations.length > 0 ? (
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-slate-600">
                {limitations.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[11px] text-slate-500">None specified.</p>
            )}
          </div>
        </div>
      </div>

      {/* Evidence Lineage & Reviewer Provenance */}
      <div className="grid min-w-0 gap-3 md:grid-cols-2">
        <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-3">
          <h5 className="text-xs font-semibold text-slate-900">Evidence Lineage</h5>
          <dl className="mt-2 space-y-1.5 text-xs">
            <div>
              <dt className="text-slate-500">Artifact ID</dt>
              <dd className="font-mono text-slate-800">{row.evidenceArtifactId ?? "Unavailable"}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Artifact path</dt>
              <dd className="break-all font-mono text-[11px] text-slate-700">
                {row.evidenceArtifactPath ?? "Unavailable"}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Packet SHA-256</dt>
              <dd className="break-all font-mono text-[11px] text-slate-700">
                {row.evidencePacketSha256 ?? "Unavailable"}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Retained Registry SHA-256</dt>
              <dd className="break-all font-mono text-[11px] text-slate-700">
                {row.registryEvidenceSha256 ?? "Unavailable"}
              </dd>
            </div>
          </dl>
        </div>

        <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-3">
          <h5 className="text-xs font-semibold text-slate-900">Current Authorization Provenance</h5>
          {row.reviewerProvenance ? (
            <dl className="mt-2 space-y-1.5 text-xs">
              <div>
                <dt className="text-slate-500">Approval Mode / Provenance</dt>
                <dd className="font-semibold text-slate-900">
                  {row.reviewerProvenance.approvalModeLabel ?? "Administrative event (no approval mode)"}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Independent Reviewer ID</dt>
                <dd className="font-mono text-slate-800">
                  {row.reviewerProvenance.independentReviewerId ?? "None (NULL — not an external CPA/EA attestation)"}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Verified / Decided At</dt>
                <dd className="text-slate-800">
                  {formatTimestamp(row.reviewerProvenance.reviewerDecidedAt)}
                </dd>
              </div>
              {row.reviewerProvenance.approvalMode === TECHNICAL_APPROVAL_MODE ? (
                <div>
                  <dt className="text-slate-500">Verification Bundle Reference / SHA-256</dt>
                  <dd className="break-all font-mono text-[11px] text-slate-700">
                    {row.reviewerProvenance.verificationBundleReference ?? "—"}
                    {row.reviewerProvenance.verificationBundleSha256
                      ? ` (${row.reviewerProvenance.verificationBundleSha256})`
                      : ""}
                  </dd>
                </div>
              ) : (
                <div>
                  <dt className="text-slate-500">Proof Reference / SHA-256</dt>
                  <dd className="break-all font-mono text-[11px] text-slate-700">
                    {row.reviewerProvenance.reviewerProofReference ?? "—"}
                    {row.reviewerProvenance.reviewerProofSha256
                      ? ` (${row.reviewerProvenance.reviewerProofSha256})`
                      : ""}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-slate-500">Recorded By / At</dt>
                <dd className="text-slate-800">
                  {row.reviewerProvenance.recordedByClerkUserId} ·{" "}
                  {formatTimestamp(row.reviewerProvenance.recordedAt)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Reason</dt>
                <dd className="text-slate-800">{row.reviewerProvenance.reason}</dd>
              </div>
            </dl>
          ) : contractStatus === "migrations_unavailable" ? (
            <p
              className="mt-2 text-xs text-amber-800"
              data-testid="v2-provenance-migrations-unavailable"
            >
              Reviewer provenance unavailable — jurisdiction review database migrations are not applied.
            </p>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              No reviewer decision event has been recorded for {row.jurisdiction}.
            </p>
          )}
        </div>
      </div>

      {/* Secure Approval, Intake & Revocation Controls */}
      <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="text-xs font-semibold text-slate-900">
            Secure Approval, Intake &amp; Revocation
          </h5>
          <span className="text-[11px] text-slate-500">
            Append-only · Recorder derived from authenticated Admin session (requireAdmin)
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!techEligibility.eligible}
            aria-disabled={!techEligibility.eligible}
            title={
              techEligibility.eligible
                ? `Approve ${row.jurisdiction} under ${LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL}`
                : techEligibility.disabledReason ?? "Technical approval disabled"
            }
            data-testid={`v2-technical-approve-${row.jurisdiction}`}
            onClick={onStartTechnicalApproval}
            className={
              techEligibility.eligible
                ? "rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                : "cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-400"
            }
          >
            Approve ({LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL})
          </button>

          <button
            type="button"
            disabled
            aria-disabled="true"
            title={row.allowedActions.approveDisabledReason}
            data-testid={`v2-approve-disabled-${row.jurisdiction}`}
            className="cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-400"
          >
            Submit Independent Approval (Disabled)
          </button>

          {row.allowedActions.canRequestPending ? (
            <button
              type="button"
              onClick={() => onStartIntake("PENDING")}
              className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
            >
              Request Review (PENDING)
            </button>
          ) : null}

          {row.allowedActions.canReject ? (
            <button
              type="button"
              onClick={() => onStartIntake("REJECTED")}
              className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100"
            >
              Record Rejection (REJECTED)
            </button>
          ) : null}

          {row.allowedActions.canRevoke ? (
            <button
              type="button"
              onClick={() => onStartIntake("REVOKED")}
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              Revoke Approval (REVOKED)
            </button>
          ) : null}
        </div>

        {!techEligibility.eligible && techEligibility.disabledReason ? (
          <p className="mt-2 text-[11px] font-medium text-amber-800" data-testid={`v2-technical-disabled-reason-${row.jurisdiction}`}>
            Technical approval blocked: {techEligibility.disabledReason}
          </p>
        ) : null}

        <p className="mt-1.5 text-[11px] text-slate-500">
          {row.allowedActions.approveDisabledReason}
        </p>

        {contractStatus !== "available" ? (
          <p className="mt-1.5 text-[11px] font-medium text-amber-800">
            Intake and revocation controls are disabled while migrations 032/033 are unavailable.
          </p>
        ) : null}

        {activeSingleTechnicalApproval ? (
          <div
            className="mt-3 space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3"
            data-testid={`v2-technical-approve-confirm-${row.jurisdiction}`}
          >
            <p className="text-xs font-semibold text-emerald-950">
              Confirm {LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL} Approval for {row.jurisdiction}
            </p>
            <p className="text-[11px] text-emerald-900">
              Records an immutable <code className="font-mono">TECHNICAL_FOUNDER_VERIFIED</code> approval bound to the validated Technical Verification Bundle with <code className="font-mono">independent_reviewer_id = NULL</code>.
            </p>
            <label className="block text-xs font-medium text-slate-700">
              Audit Reason (required)
              <textarea
                rows={2}
                value={activeSingleTechnicalApproval.reason}
                onChange={(event) => onTechnicalReasonChange(event.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-xs text-slate-900"
                placeholder={`Explain technical verification approval for ${row.jurisdiction}…`}
              />
            </label>
            {activeSingleTechnicalApproval.error ? (
              <p className="text-xs font-medium text-red-700" role="alert">
                {activeSingleTechnicalApproval.error}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={activeSingleTechnicalApproval.submitting}
                onClick={onSubmitTechnicalApproval}
                className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {activeSingleTechnicalApproval.submitting
                  ? "Recording Approval…"
                  : `Confirm ${LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL}`}
              </button>
              <button
                type="button"
                disabled={activeSingleTechnicalApproval.submitting}
                onClick={onCancelTechnicalApproval}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        {activeIntake ? (
          <div className="mt-3 space-y-2 rounded-lg border border-brand-200 bg-brand-50/40 p-3">
            <p className="text-xs font-semibold text-slate-900">
              Append {activeIntake.decision} event for {row.jurisdiction}
            </p>
            <label className="block text-xs font-medium text-slate-700">
              Reason (required, append-only audit record)
              <textarea
                rows={2}
                value={activeIntake.reason}
                onChange={(event) => onReasonChange(event.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-xs text-slate-900"
                placeholder={`Explain why ${row.jurisdiction} is being marked ${activeIntake.decision}…`}
              />
            </label>
            {activeIntake.error ? (
              <p className="text-xs font-medium text-red-700" role="alert">
                {activeIntake.error}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={activeIntake.submitting}
                onClick={onSubmitIntake}
                className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
              >
                {activeIntake.submitting ? "Recording…" : `Confirm ${activeIntake.decision}`}
              </button>
              <button
                type="button"
                disabled={activeIntake.submitting}
                onClick={onCancelIntake}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Append-Only Reviewer Decision History */}
      <div className="rounded-lg border border-slate-200 bg-white p-3">
        <h5 className="text-xs font-semibold text-slate-900">
          Append-Only Reviewer Decision History ({row.jurisdiction})
        </h5>
        {contractStatus === "migrations_unavailable" ? (
          <p
            className="mt-2 text-xs text-amber-800"
            data-testid="v2-history-migrations-unavailable"
          >
            Decision history unavailable — jurisdiction review database migrations are not applied.
          </p>
        ) : !historyState || historyState.state === "loading" ? (
          <p className="mt-2 text-xs text-slate-500">Loading append-only decision history…</p>
        ) : historyState.state === "unavailable" ? (
          <p className="mt-2 text-xs text-amber-800">{historyState.message}</p>
        ) : historyState.state === "error" ? (
          <p className="mt-2 text-xs text-red-700">{historyState.message}</p>
        ) : historyState.items.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">No historical decision events recorded.</p>
        ) : (
          <ol className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-100">
            {historyState.items.map((event) => (
              <li key={event.id} className="p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-slate-700">
                      #{event.event_number}
                    </span>
                    <Pill status={event.decision} />
                    {event.approval_mode === TECHNICAL_APPROVAL_MODE ? (
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-900 ring-1 ring-inset ring-indigo-200">
                        {LOCKED_TECHNICAL_ADMIN_PROVENANCE_LABEL}
                      </span>
                    ) : null}
                  </div>
                  <span className="text-[11px] text-slate-500">
                    {formatTimestamp(event.recorded_at)}
                  </span>
                </div>
                <p className="mt-1 text-slate-700">{event.reason}</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Recorded by {event.recorded_by_clerk_user_id}
                  {event.approval_mode === TECHNICAL_APPROVAL_MODE && event.verification_bundle_reference
                    ? ` · Bundle: ${event.verification_bundle_reference}`
                    : ""}
                  {event.independent_reviewer_id
                    ? ` · Independent reviewer: ${event.independent_reviewer_id}`
                    : ""}
                  {event.supersedes_id ? ` · Supersedes ${event.supersedes_id.slice(0, 8)}…` : " · Root event"}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
