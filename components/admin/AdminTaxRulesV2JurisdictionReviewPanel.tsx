"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import type {
  AdminTaxRulesetDetail,
  AdminTaxRulesetVerificationSummary,
} from "@/lib/finance/taxRules/adminTaxRulesTypes";
import type {
  AdminV2JurisdictionReadinessReport,
  AdminV2JurisdictionRow,
  GovernedReviewEventRecord,
} from "@/lib/finance/taxRules/adminV2JurisdictionReadiness";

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

export type AdminTaxRulesV2JurisdictionReviewPanelProps = Readonly<{
  detail: AdminTaxRulesetDetail;
  currentVerification: AdminTaxRulesetVerificationSummary | null;
  onReadinessChange?: (readiness: AdminV2JurisdictionReadinessReport | null) => void;
  /** Isolated DEV-only synthetic preview mode. Never writes to DB or authorizes runtime. */
  previewMode?: Readonly<{
    readiness: AdminV2JurisdictionReadinessReport;
    historyByJurisdiction: Readonly<Record<string, readonly GovernedReviewEventRecord[]>>;
    resetToken?: number;
    onSimulatedIntake?: (input: {
      jurisdiction: string;
      decision: IntakeDecision;
      supersedesId: string | null;
      reason: string;
    }) => void;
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
  if (status === "APPROVED" || status === "passed" || status === "ready" || status === "MATCHED") {
    return "bg-emerald-50 text-emerald-800 ring-emerald-200";
  }
  if (status === "REJECTED" || status === "REVOKED" || status === "failed" || status === "MISMATCHED") {
    return "bg-red-50 text-red-800 ring-red-200";
  }
  if (status === "PENDING" || status === "blocked" || status === "unavailable" || status === "missing") {
    return "bg-amber-50 text-amber-800 ring-amber-200";
  }
  return "bg-slate-100 text-slate-700 ring-slate-200";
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

  const readiness = previewMode ? previewMode.readiness : liveReadiness;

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

  useEffect(() => {
    if (isPreviewMode) {
      setLoadState("ready");
      setActionNotice(null);
      setActiveIntake(null);
      return;
    }
    setExpandedJurisdiction(null);
    setHistoryByJurisdiction({});
    setActiveIntake(null);
    setActionNotice(null);
    void fetchReadiness();
  }, [detail.id, currentVerification?.id, currentVerification?.verificationStatus, fetchReadiness, isPreviewMode, previewResetToken]);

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
            Per-jurisdiction independent reviewer governance for immutable V2 candidate{" "}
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
            <Pill
              status={readiness.verifierReady ? "ready" : "blocked"}
              label={
                readiness.verifierReady
                  ? "Verifier: Ready (Synthetic)"
                  : "Independent Verifier: Disabled"
              }
            />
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
              <p className="font-semibold">Jurisdiction review database migrations (032/033) are not applied</p>
              <p className="mt-1 text-xs leading-relaxed text-amber-900">
                Existing Admin V2 upload, preview, validation, import, and official-source verification remain operational. Append-only reviewer history, intake actions, and governed V2 publication are disabled until migrations 032 and 033 are separately authorized and applied.
              </p>
            </div>
          ) : null}

          {/* Dual-gate distinction: Official-Source Verification vs Independent Reviewer Approval */}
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
                  Gate 2 · Independent Reviewer Approval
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
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Jurisdiction</th>
                  <th className="px-3 py-2.5">Evidence Lineage</th>
                  <th className="px-3 py-2.5">Reviewer Decision</th>
                  <th className="px-3 py-2.5">Reviewer Provenance</th>
                  <th className="px-3 py-2.5">Auth Requested</th>
                  <th className="px-3 py-2.5">Actual Runtime</th>
                  <th className="px-3 py-2.5">Blockers</th>
                  <th className="px-3 py-2.5 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredJurisdictions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-4 text-center text-slate-500">
                      No jurisdictions match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredJurisdictions.map((row) => {
                    const isExpanded = expandedJurisdiction === row.jurisdiction;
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
                          className={isExpanded ? "bg-brand-50/30" : "hover:bg-slate-50"}
                          data-testid={`v2-jurisdiction-row-${row.jurisdiction}`}
                        >
                          <td className="px-3 py-2.5 font-semibold text-slate-900">
                            {row.jurisdiction}
                            <span className="block font-normal text-slate-500">{row.stateName}</span>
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
                            {row.reviewerProvenance?.independentReviewerId ? (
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
                          <td className="px-3 py-2.5 text-right">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => toggleExpand(row.jurisdiction)}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-slate-50"
                            >
                              {isExpanded ? "Hide" : "Inspect"}
                            </button>
                          </td>
                        </tr>

                        {isExpanded ? (
                          <tr className="bg-slate-50/70">
                            <td colSpan={8} className="px-4 py-4">
                              <JurisdictionExpandedDetails
                                row={row}
                                contractStatus={readiness.contractStatus}
                                historyState={historyState}
                                activeIntake={
                                  activeIntake?.jurisdiction === row.jurisdiction
                                    ? activeIntake
                                    : null
                                }
                                onStartIntake={(decision) =>
                                  setActiveIntake({
                                    jurisdiction: row.jurisdiction,
                                    decision,
                                    supersedesId: row.currentEventId,
                                    reason: "",
                                    submitting: false,
                                    error: null,
                                  })
                                }
                                onReasonChange={(reason) =>
                                  setActiveIntake((current) =>
                                    current ? { ...current, reason, error: null } : null,
                                  )
                                }
                                onCancelIntake={() => setActiveIntake(null)}
                                onSubmitIntake={() => void submitIntake()}
                              />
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
  contractStatus,
  historyState,
  activeIntake,
  onStartIntake,
  onReasonChange,
  onCancelIntake,
  onSubmitIntake,
}: Readonly<{
  row: AdminV2JurisdictionRow;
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
  onStartIntake: (decision: IntakeDecision) => void;
  onReasonChange: (reason: string) => void;
  onCancelIntake: () => void;
  onSubmitIntake: () => void;
}>) {
  return (
    <div className="space-y-4" data-testid={`v2-jurisdiction-expanded-${row.jurisdiction}`}>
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

      {/* Evidence Lineage & Reviewer Provenance */}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-3">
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

        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <h5 className="text-xs font-semibold text-slate-900">Current Reviewer Provenance</h5>
          {row.reviewerProvenance ? (
            <dl className="mt-2 space-y-1.5 text-xs">
              <div>
                <dt className="text-slate-500">Independent Reviewer ID</dt>
                <dd className="font-mono text-slate-800">
                  {row.reviewerProvenance.independentReviewerId ?? "None (administrative event)"}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Reviewer Decided At</dt>
                <dd className="text-slate-800">
                  {formatTimestamp(row.reviewerProvenance.reviewerDecidedAt)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Proof Reference / SHA-256</dt>
                <dd className="break-all font-mono text-[11px] text-slate-700">
                  {row.reviewerProvenance.reviewerProofReference ?? "—"}
                  {row.reviewerProvenance.reviewerProofSha256
                    ? ` (${row.reviewerProvenance.reviewerProofSha256})`
                    : ""}
                </dd>
              </div>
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

      {/* Secure Intake & Revocation Controls */}
      <div className="rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="text-xs font-semibold text-slate-900">
            Secure Reviewer Intake &amp; Revocation
          </h5>
          <span className="text-[11px] text-slate-500">
            Append-only · Recorder derived from authenticated Admin session
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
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

        <p className="mt-2 text-[11px] text-slate-500">
          {row.allowedActions.approveDisabledReason}
        </p>

        {contractStatus !== "available" ? (
          <p className="mt-1.5 text-[11px] font-medium text-amber-800">
            Intake and revocation controls are disabled while migrations 032/033 are unavailable.
          </p>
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
            <div className="flex items-center gap-2">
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
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-slate-700">
                      #{event.event_number}
                    </span>
                    <Pill status={event.decision} />
                  </div>
                  <span className="text-[11px] text-slate-500">
                    {formatTimestamp(event.recorded_at)}
                  </span>
                </div>
                <p className="mt-1 text-slate-700">{event.reason}</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Recorded by {event.recorded_by_clerk_user_id}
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
