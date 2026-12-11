"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AdminAnnualTaxRulesOperatingGuide } from "@/components/admin/AdminAnnualTaxRulesOperatingGuide";
import { AdminTaxRulesV2JurisdictionReviewPanel } from "@/components/admin/AdminTaxRulesV2JurisdictionReviewPanel";
import {
  ADMIN_TAX_RULES_LAYOUT_STORAGE_KEY_COLLAPSED,
  ADMIN_TAX_RULES_LAYOUT_STORAGE_KEY_WIDTH,
  clampLeftPaneWidthPx,
  DEFAULT_LEFT_PANE_WIDTH_PX,
  getMaxLeftPaneWidthPx,
  isDefaultWorkspaceLayout,
  KEYBOARD_RESIZE_STEP_PX,
  MIN_LEFT_PANE_WIDTH_PX,
  parseStoredWorkspaceLayout,
} from "@/components/admin/adminTaxRulesWorkspaceLayout";
import { ADMIN_DASHBOARD_NAV_LABEL } from "@/lib/admin/admin-dashboard-nav";
import type { AdminV2JurisdictionReadinessReport } from "@/lib/finance/taxRules/adminV2JurisdictionReadiness";
import {
  summarizeV2Jurisdictions,
  type AdminTaxRulesetDetail,
  type AdminTaxRulesetListItem,
  type AdminTaxRulesetVerification,
  type AdminTaxRulesetVerificationSummary,
  type AdminTaxRulesUploadPreview,
} from "@/lib/finance/taxRules/adminTaxRulesTypes";

type LoadState = "loading" | "ready" | "empty" | "unavailable" | "error";

type ListPayload = {
  success?: boolean;
  items?: AdminTaxRulesetListItem[];
  errorCode?: string;
  errorMessage?: string;
};

type DetailPayload = {
  success?: boolean;
  ruleset?: AdminTaxRulesetDetail;
  errorCode?: string;
  errorMessage?: string;
};

type VerificationPayload = {
  success?: boolean;
  items?: AdminTaxRulesetVerification[];
  current?: AdminTaxRulesetVerificationSummary | null;
  errorCode?: string;
  errorMessage?: string;
};

type UploadPreviewPayload = {
  success?: boolean;
  preview?: AdminTaxRulesUploadPreview;
  errorCode?: string;
  errorMessage?: string;
};

type ImportCandidatePayload = {
  success?: boolean;
  candidate?: { candidateId: string; status: "imported"; taxYear: number; version: string };
  errorCode?: string;
  errorMessage?: string;
};

type RecordVerificationPayload = {
  success?: boolean;
  verification?: { verificationId: string; verificationStatus: "passed" | "failed"; evidenceSha256: string; verifiedAt: string };
  errorCode?: string;
  errorMessage?: string;
};

type PublishRulesetPayload = {
  success?: boolean;
  publication?: { rulesetId: string; status: "published"; rulesetKey: string; canonicalRulesetId: string; taxYear: number; version: string; publishedAt: string };
  errorCode?: string;
  errorMessage?: string;
};

const MAX_UPLOAD_BYTES = 1024 * 1024;

function formatCents(value: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value / 100);
}

function formatBasisPoints(value: number): string {
  return `${(value / 100).toFixed(value % 100 === 0 ? 0 : 2)}%`;
}

function formatTimestamp(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function statusClass(status: string): string {
  if (status === "published" || status === "passed") return "bg-emerald-50 text-emerald-800 ring-emerald-200";
  if (status === "archived") return "bg-slate-100 text-slate-700 ring-slate-200";
  if (status === "failed") return "bg-red-50 text-red-800 ring-red-200";
  return "bg-amber-50 text-amber-800 ring-amber-200";
}

function StatusBadge({ status }: { status: string }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ring-1 ring-inset ${statusClass(status)}`}>{status}</span>;
}

function HashValue({ value }: { value: string }) {
  return <code className="block break-all rounded bg-slate-100 px-2 py-1 font-mono text-xs text-slate-800">{value}</code>;
}

function ReadOnlyValue({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 text-sm text-slate-800">{children}</dd>
    </div>
  );
}

function effectiveDateFromCanonicalPayload(payload: unknown): string {
  if (typeof payload !== "object" || payload === null || !("effectiveStart" in payload)) return "Unavailable from canonical packet";
  const effectiveStart = (payload as { effectiveStart?: unknown }).effectiveStart;
  return typeof effectiveStart === "string" && effectiveStart.trim() ? effectiveStart : "Unavailable from canonical packet";
}

export function AdminTaxRulesManagement() {
  const [state, setState] = useState<LoadState>("loading");
  const [message, setMessage] = useState<string | null>(null);
  const [items, setItems] = useState<AdminTaxRulesetListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminTaxRulesetDetail | null>(null);
  const [history, setHistory] = useState<AdminTaxRulesetVerification[]>([]);
  const [currentVerification, setCurrentVerification] = useState<AdminTaxRulesetVerificationSummary | null>(null);
  const [detailState, setDetailState] = useState<"idle" | "loading" | "error" | "unavailable">("idle");
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [selectedUpload, setSelectedUpload] = useState<File | null>(null);
  const [uploadState, setUploadState] = useState<"idle" | "previewing" | "error">("idle");
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const [uploadPreview, setUploadPreview] = useState<AdminTaxRulesUploadPreview | null>(null);
  const [importConfirmationOpen, setImportConfirmationOpen] = useState(false);
  const [importState, setImportState] = useState<"idle" | "importing" | "error" | "success">("idle");
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [verificationSummary, setVerificationSummary] = useState("");
  const [verificationMethodology, setVerificationMethodology] = useState("");
  const [reviewedSourcesJson, setReviewedSourcesJson] = useState("[]");
  const [findingsJson, setFindingsJson] = useState("[]");
  const [verificationConfirmationOpen, setVerificationConfirmationOpen] = useState(false);
  const [verificationState, setVerificationState] = useState<"idle" | "recording" | "error" | "success">("idle");
  const [verificationMessage, setVerificationMessage] = useState<string | null>(null);
  const [reviewerAttested, setReviewerAttested] = useState(false);
  const [publicationConfirmationOpen, setPublicationConfirmationOpen] = useState(false);
  const [publicationState, setPublicationState] = useState<"idle" | "publishing" | "error" | "success">("idle");
  const [publicationMessage, setPublicationMessage] = useState<string | null>(null);
  const [v2Readiness, setV2Readiness] = useState<AdminV2JurisdictionReadinessReport | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const [isDesktopSplit, setIsDesktopSplit] = useState(false);
  const [splitContainerWidth, setSplitContainerWidth] = useState(0);
  const [leftPaneWidthPx, setLeftPaneWidthPx] = useState(DEFAULT_LEFT_PANE_WIDTH_PX);
  const [leftPaneCollapsed, setLeftPaneCollapsed] = useState(false);
  const [layoutHydrated, setLayoutHydrated] = useState(false);
  const [isDraggingDivider, setIsDraggingDivider] = useState(false);
  const dragStateRef = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    try {
      const stored = parseStoredWorkspaceLayout(
        window.localStorage.getItem(ADMIN_TAX_RULES_LAYOUT_STORAGE_KEY_WIDTH),
        window.localStorage.getItem(ADMIN_TAX_RULES_LAYOUT_STORAGE_KEY_COLLAPSED),
      );
      setLeftPaneWidthPx(stored.leftPaneWidthPx);
      setLeftPaneCollapsed(stored.leftPaneCollapsed);
    } catch {
      // Ignore storage access errors in restricted browser contexts.
    } finally {
      setLayoutHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!layoutHydrated) return;
    try {
      window.localStorage.setItem(
        ADMIN_TAX_RULES_LAYOUT_STORAGE_KEY_WIDTH,
        String(Math.round(leftPaneWidthPx)),
      );
      window.localStorage.setItem(
        ADMIN_TAX_RULES_LAYOUT_STORAGE_KEY_COLLAPSED,
        String(leftPaneCollapsed),
      );
    } catch {
      // Ignore storage write errors in restricted browser contexts.
    }
  }, [layoutHydrated, leftPaneCollapsed, leftPaneWidthPx]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    const updateMatches = () => setIsDesktopSplit(mediaQuery.matches);
    updateMatches();
    mediaQuery.addEventListener("change", updateMatches);
    return () => mediaQuery.removeEventListener("change", updateMatches);
  }, []);

  useEffect(() => {
    const node = splitContainerRef.current;
    if (!node) return;
    const measure = () => {
      setSplitContainerWidth(node.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [state]);

  const effectiveLeftPaneWidthPx = clampLeftPaneWidthPx(leftPaneWidthPx, splitContainerWidth);
  const maxLeftPaneWidthPx = getMaxLeftPaneWidthPx(splitContainerWidth);
  const isLayoutDefault = isDefaultWorkspaceLayout({
    leftPaneWidthPx: effectiveLeftPaneWidthPx,
    leftPaneCollapsed,
  });

  useEffect(() => {
    if (!isDraggingDivider) return;
    const handlePointerMove = (event: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      const containerWidth = splitContainerRef.current?.clientWidth ?? splitContainerWidth;
      const nextWidth = clampLeftPaneWidthPx(
        drag.startWidth + (event.clientX - drag.startX),
        containerWidth,
      );
      setLeftPaneWidthPx(nextWidth);
    };
    const stopDragging = () => {
      dragStateRef.current = null;
      setIsDraggingDivider(false);
    };
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopDragging);
    window.addEventListener("pointercancel", stopDragging);
    return () => {
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopDragging);
      window.removeEventListener("pointercancel", stopDragging);
    };
  }, [isDraggingDivider, splitContainerWidth]);

  const startDividerDrag = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!isDesktopSplit || leftPaneCollapsed) return;
      event.preventDefault();
      dragStateRef.current = {
        startX: event.clientX,
        startWidth: effectiveLeftPaneWidthPx,
      };
      setIsDraggingDivider(true);
    },
    [effectiveLeftPaneWidthPx, isDesktopSplit, leftPaneCollapsed],
  );

  const handleDividerKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (!isDesktopSplit || leftPaneCollapsed) return;
      const containerWidth = splitContainerRef.current?.clientWidth ?? splitContainerWidth;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setLeftPaneWidthPx(
          clampLeftPaneWidthPx(effectiveLeftPaneWidthPx - KEYBOARD_RESIZE_STEP_PX, containerWidth),
        );
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        setLeftPaneWidthPx(
          clampLeftPaneWidthPx(effectiveLeftPaneWidthPx + KEYBOARD_RESIZE_STEP_PX, containerWidth),
        );
      } else if (event.key === "Home") {
        event.preventDefault();
        setLeftPaneWidthPx(MIN_LEFT_PANE_WIDTH_PX);
      } else if (event.key === "End") {
        event.preventDefault();
        setLeftPaneWidthPx(getMaxLeftPaneWidthPx(containerWidth));
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setLeftPaneWidthPx(clampLeftPaneWidthPx(DEFAULT_LEFT_PANE_WIDTH_PX, containerWidth));
      }
    },
    [effectiveLeftPaneWidthPx, isDesktopSplit, leftPaneCollapsed, splitContainerWidth],
  );

  const resetWorkspaceLayout = useCallback(() => {
    setLeftPaneCollapsed(false);
    setLeftPaneWidthPx(DEFAULT_LEFT_PANE_WIDTH_PX);
  }, []);

  const loadList = useCallback(async () => {
    setState("loading");
    setMessage(null);
    try {
      const response = await fetch("/api/admin/tax-rules?limit=25", { method: "GET" });
      const payload = (await response.json().catch(() => ({}))) as ListPayload;
      if (!response.ok || !payload.success) {
        if (payload.errorCode === "DATABASE_READ_CONTRACT_NOT_DEPLOYED") {
          setState("unavailable");
          setMessage(payload.errorMessage ?? "Database read contract not deployed.");
          return;
        }
        throw new Error(payload.errorMessage ?? "Unable to load tax rulesets.");
      }
      const nextItems = payload.items ?? [];
      setItems(nextItems);
      setState(nextItems.length === 0 ? "empty" : "ready");
      if (nextItems.length > 0) setSelectedId((value) => value ?? nextItems[0].id);
    } catch (error: unknown) {
      setState("error");
      setMessage(error instanceof Error ? error.message : "Unable to load tax rulesets.");
    }
  }, []);

  useEffect(() => { void loadList(); }, [loadList]);

  useEffect(() => {
    if (!selectedId || state !== "ready") return;
    let cancelled = false;
    async function loadDetail() {
      setDetailState("loading");
      try {
        const [detailResponse, verificationResponse] = await Promise.all([
          fetch(`/api/admin/tax-rules/${selectedId}`),
          fetch(`/api/admin/tax-rules/${selectedId}/verifications?limit=25`),
        ]);
        const detailPayload = (await detailResponse.json().catch(() => ({}))) as DetailPayload;
        const verificationPayload = (await verificationResponse.json().catch(() => ({}))) as VerificationPayload;
        if (!detailResponse.ok || !detailPayload.success || !detailPayload.ruleset) {
          if (detailPayload.errorCode === "DATABASE_READ_CONTRACT_NOT_DEPLOYED") {
            if (!cancelled) setDetailState("unavailable");
            return;
          }
          throw new Error(detailPayload.errorMessage ?? "Unable to load tax ruleset details.");
        }
        if (!verificationResponse.ok || !verificationPayload.success) {
          if (verificationPayload.errorCode === "DATABASE_READ_CONTRACT_NOT_DEPLOYED") {
            if (!cancelled) setDetailState("unavailable");
            return;
          }
          throw new Error(verificationPayload.errorMessage ?? "Unable to load verification history.");
        }
        if (!cancelled) {
          setDetail(detailPayload.ruleset);
          setHistory(verificationPayload.items ?? []);
          setCurrentVerification(verificationPayload.current ?? null);
          if (detailPayload.ruleset.schemaVersion !== 2) setV2Readiness(null);
          setDetailState("idle");
        }
      } catch {
        if (!cancelled) setDetailState("error");
      }
    }
    void loadDetail();
    return () => { cancelled = true; };
  }, [selectedId, state]);

  const previewUpload = useCallback(async () => {
    if (!selectedUpload) {
      setUploadState("error");
      setUploadMessage("Choose one JSON file to validate.");
      return;
    }
    if (!selectedUpload.name.toLowerCase().endsWith(".json") || (selectedUpload.type && selectedUpload.type !== "application/json" && selectedUpload.type !== "text/json")) {
      setUploadState("error");
      setUploadMessage("Choose a .json file with a JSON content type.");
      return;
    }
    if (selectedUpload.size === 0 || selectedUpload.size > MAX_UPLOAD_BYTES) {
      setUploadState("error");
      setUploadMessage(selectedUpload.size === 0 ? "The selected JSON file is empty." : "The selected JSON file exceeds the 1 MiB limit.");
      return;
    }
    setUploadState("previewing");
    setUploadMessage(null);
    setUploadPreview(null);
    try {
      const formData = new FormData();
      formData.set("file", selectedUpload);
      const response = await fetch("/api/admin/tax-rules/preview", { method: "POST", body: formData });
      const payload = (await response.json().catch(() => ({}))) as UploadPreviewPayload;
      if (!response.ok || !payload.success || !payload.preview) {
        throw new Error(payload.errorMessage ?? "Unable to validate the selected tax rules file.");
      }
      setUploadPreview(payload.preview);
      setUploadState("idle");
      setImportState("idle");
      setImportMessage(null);
    } catch (error: unknown) {
      setUploadState("error");
      setUploadMessage(error instanceof Error ? error.message : "Unable to validate the selected tax rules file.");
    }
  }, [selectedUpload]);

  const importCandidate = useCallback(async () => {
    if (!selectedUpload || !uploadPreview?.valid || !uploadPreview.canonicalSha256) {
      setImportConfirmationOpen(false);
      setImportState("error");
      setImportMessage("A current, structurally valid preview of the selected file is required before import.");
      return;
    }
    setImportState("importing");
    setImportMessage(null);
    try {
      const formData = new FormData();
      formData.set("file", selectedUpload);
      formData.set("approvedCanonicalSha256", uploadPreview.canonicalSha256);
      const response = await fetch("/api/admin/tax-rules/import", { method: "POST", body: formData });
      const payload = (await response.json().catch(() => ({}))) as ImportCandidatePayload;
      if (!response.ok || !payload.success || !payload.candidate) {
        if (payload.errorCode === "IMPORT_DUPLICATE") {
          setImportConfirmationOpen(false);
          setImportState("error");
          setImportMessage("An immutable candidate with this ruleset key, tax year, and version already exists. The ruleset list has been refreshed; select the existing candidate to review it.");
          await loadList();
          return;
        }
        throw new Error(payload.errorMessage ?? "Unable to import the tax-rules candidate.");
      }
      setImportConfirmationOpen(false);
      setImportState("success");
      setImportMessage(`Imported immutable candidate ${payload.candidate.candidateId}. It remains unpublished and is not active for calculators.`);
      await loadList();
    } catch (error: unknown) {
      setImportState("error");
      setImportMessage(error instanceof Error ? error.message : "Unable to import the tax-rules candidate.");
    }
  }, [loadList, selectedUpload, uploadPreview]);

  const buildEvidenceReport = useCallback(() => {
    let reviewedSources: unknown;
    let findings: unknown;
    try {
      reviewedSources = JSON.parse(reviewedSourcesJson);
      findings = JSON.parse(findingsJson);
    } catch {
      throw new Error("Reviewed sources and findings must be valid JSON arrays.");
    }
    return { summary: verificationSummary, methodology: verificationMethodology, reviewedSources, findings };
  }, [findingsJson, reviewedSourcesJson, verificationMethodology, verificationSummary]);

  const openVerificationConfirmation = useCallback(() => {
    try {
      buildEvidenceReport();
      if (!reviewerAttested) throw new Error("Reviewer attestation is required before recording verification evidence.");
      setVerificationMessage(null);
      setVerificationConfirmationOpen(true);
    } catch (error: unknown) {
      setVerificationState("error");
      setVerificationMessage(error instanceof Error ? error.message : "Review the evidence form before recording verification.");
    }
  }, [buildEvidenceReport, reviewerAttested]);

  const recordSourceVerification = useCallback(async () => {
    if (!detail || detail.status !== "imported") return;
    setVerificationState("recording");
    setVerificationMessage(null);
    try {
      const evidenceReport = buildEvidenceReport();
      const response = await fetch(`/api/admin/tax-rules/${detail.id}/verifications/record`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ evidenceReport, reviewerAttested }),
      });
      const payload = (await response.json().catch(() => ({}))) as RecordVerificationPayload;
      if (!response.ok || !payload.success || !payload.verification) {
        throw new Error(payload.errorMessage ?? "Unable to record official-source verification evidence.");
      }
      setVerificationConfirmationOpen(false);
      setVerificationState("success");
      setVerificationMessage(`Recorded ${payload.verification.verificationStatus} official-source verification ${payload.verification.verificationId}. The candidate remains unpublished and inactive for calculators.`);
      await loadList();
      setSelectedId(detail.id);
    } catch (error: unknown) {
      setVerificationState("error");
      setVerificationMessage(error instanceof Error ? error.message : "Unable to record official-source verification evidence.");
    }
  }, [buildEvidenceReport, detail, loadList, reviewerAttested]);

  const publishRuleset = useCallback(async () => {
    if (!detail) return;
    setPublicationState("publishing");
    setPublicationMessage(null);
    try {
      const response = await fetch(`/api/admin/tax-rules/${detail.id}/publish`, { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as PublishRulesetPayload;
      if (!response.ok || !payload.success || !payload.publication) throw new Error(payload.errorMessage ?? "Unable to publish the tax ruleset.");
      setPublicationConfirmationOpen(false);
      setPublicationState("success");
      setPublicationMessage(`Published ${payload.publication.rulesetKey} for tax year ${payload.publication.taxYear}. Finance calculators now resolve this published ruleset for that year; any previously published ruleset for the same key and year is archived by the controlled database contract.`);
      await loadList();
      setSelectedId(detail.id);
    } catch (error: unknown) {
      setPublicationState("error");
      setPublicationMessage(error instanceof Error ? error.message : "Unable to publish the tax ruleset.");
    }
  }, [detail, loadList]);

  return (
    <div className="ds2-admin-overview space-y-6">
      <nav className="ds2-admin-overview-breadcrumb" aria-label="Breadcrumb">
        <ol>
          <li>My Immifin</li>
          <li><span aria-hidden="true">/</span>{ADMIN_DASHBOARD_NAV_LABEL}</li>
          <li><span aria-hidden="true">/</span><span aria-current="page">Tax Rules Management</span></li>
        </ol>
      </nav>

      <header className="ds2-admin-overview-header">
        <div>
          <h1 className="ds2-admin-overview-title">Tax Rules Management</h1>
          <p className="ds2-admin-overview-description">Review immutable annual tax rulesets, record official-source evidence, and keep publication separate.</p>
        </div>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700" aria-label="Read-only notice">
        Structural validation imports an immutable unpublished candidate. Official-source verification is a separate append-only evidence record. Publication is a separate future action and is never automatic.
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5" aria-labelledby="tax-rules-upload-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="tax-rules-upload-heading" className="text-lg font-semibold text-slate-950">Validate annual tax-rules JSON</h2>
            <p className="mt-1 text-sm text-slate-600">Preview one untrusted JSON packet without saving or changing database records.</p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">Read-only preview</span>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            ref={uploadInputRef}
            id="tax-rules-json-upload"
            type="file"
            accept="application/json,.json"
            className="block max-w-full text-sm text-slate-700 file:mr-4 file:rounded-lg file:border-0 file:bg-brand-700 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-white hover:file:bg-brand-800"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0] ?? null;
              setSelectedUpload(file);
              setUploadPreview(null);
              setUploadMessage(null);
              setUploadState("idle");
              setImportState("idle");
              setImportMessage(null);
            }}
          />
          <button type="button" className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60" onClick={() => void previewUpload()} disabled={!selectedUpload || uploadState === "previewing"}>
            {uploadState === "previewing" ? "Validating…" : "Validate & Preview"}
          </button>
          <button type="button" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700" onClick={() => { setSelectedUpload(null); setUploadPreview(null); setUploadMessage(null); setUploadState("idle"); setImportState("idle"); setImportMessage(null); if (uploadInputRef.current) uploadInputRef.current.value = ""; }} disabled={uploadState === "previewing" || importState === "importing"}>Clear</button>
        </div>
        <p className="mt-3 text-xs text-slate-500">JSON only · maximum 1 MiB · validation is structural only and does not establish official-source verification.</p>
        {uploadState === "error" ? <p className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{uploadMessage}</p> : null}

        {uploadPreview ? (
          <div className="mt-5 space-y-5 border-t border-slate-200 pt-5">
            <div className={`rounded-xl border p-4 ${uploadPreview.valid ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50"}`}>
              <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className={`font-semibold ${uploadPreview.valid ? "text-emerald-950" : "text-red-950"}`}>{uploadPreview.valid ? "Structural validation passed" : "Structural validation failed"}</h3><p className={`mt-1 text-sm ${uploadPreview.valid ? "text-emerald-900" : "text-red-900"}`}>{uploadPreview.officialSourceVerification.message}</p></div><StatusBadge status={uploadPreview.valid ? "passed" : "failed"} /></div>
            </div>
            <dl className="grid gap-4 sm:grid-cols-2"><ReadOnlyValue label="Uploaded filename">{uploadPreview.filename}</ReadOnlyValue><ReadOnlyValue label="Uploaded file SHA-256"><HashValue value={uploadPreview.sourceSha256} /></ReadOnlyValue>{uploadPreview.canonicalSha256 ? <ReadOnlyValue label="Canonical SHA-256"><HashValue value={uploadPreview.canonicalSha256} /></ReadOnlyValue> : null}</dl>
            {!uploadPreview.valid ? <section><h3 className="text-sm font-semibold text-slate-900">Field-specific validation errors</h3><ul className="mt-2 space-y-2">{uploadPreview.errors.map((error, index) => <li key={`${error.path}-${index}`} className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"><code className="font-mono text-xs">{error.path}</code><span className="mx-2" aria-hidden="true">—</span>{error.message}</li>)}</ul></section> : null}
            {uploadPreview.valid && uploadPreview.ruleset ? (
              <div className="space-y-6">
                <section><h3 className="text-sm font-semibold text-slate-900">Identity</h3><dl className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><ReadOnlyValue label="Tax year">{uploadPreview.ruleset.taxYear}</ReadOnlyValue><ReadOnlyValue label="Ruleset key">{uploadPreview.ruleset.rulesetKey}</ReadOnlyValue><ReadOnlyValue label="Canonical ID">{uploadPreview.ruleset.id}</ReadOnlyValue><ReadOnlyValue label="Version">{uploadPreview.ruleset.version}</ReadOnlyValue><ReadOnlyValue label="Effective dates">{uploadPreview.ruleset.effectiveStart} to {uploadPreview.ruleset.effectiveEnd}</ReadOnlyValue><ReadOnlyValue label="Schema version">{uploadPreview.ruleset.schemaVersion}</ReadOnlyValue></dl></section>
                <section><h3 className="text-sm font-semibold text-slate-900">Standard deductions</h3><div className="mt-2 grid gap-2 sm:grid-cols-2">{Object.entries(uploadPreview.ruleset.federalIncomeTax.standardDeductionByStatus).map(([status, cents]) => <div key={status} className="rounded-lg border border-slate-200 p-3 text-sm"><span className="capitalize text-slate-600">{status.replace(/([A-Z])/g, " $1")}</span><strong className="float-right text-slate-900">{formatCents(cents)}</strong></div>)}</div></section>
                <section><h3 className="text-sm font-semibold text-slate-900">Federal income-tax brackets</h3><div className="mt-2 space-y-3">{Object.entries(uploadPreview.ruleset.federalIncomeTax.bracketsByStatus).map(([status, brackets]) => <div key={status} className="rounded-lg border border-slate-200 p-3"><h4 className="text-sm font-semibold capitalize text-slate-800">{status.replace(/([A-Z])/g, " $1")}</h4><ol className="mt-2 flex flex-wrap gap-2">{brackets.map((bracket, index) => <li key={index} className="rounded bg-slate-100 px-2 py-1 text-xs text-slate-700">{formatBasisPoints(bracket.rateBasisPoints)} through {bracket.upToCents === null ? "top bracket" : formatCents(bracket.upToCents)}</li>)}</ol></div>)}</div></section>
                <section><h3 className="text-sm font-semibold text-slate-900">Payroll tax parameters</h3><dl className="mt-2 grid gap-3 sm:grid-cols-2"><ReadOnlyValue label="Social Security rate">{formatBasisPoints(uploadPreview.ruleset.payrollTax.socialSecurityRateBasisPoints)}</ReadOnlyValue><ReadOnlyValue label="Social Security wage base">{formatCents(uploadPreview.ruleset.payrollTax.socialSecurityWageBaseCents)}</ReadOnlyValue><ReadOnlyValue label="Medicare rate">{formatBasisPoints(uploadPreview.ruleset.payrollTax.medicareRateBasisPoints)}</ReadOnlyValue><ReadOnlyValue label="Additional Medicare rate">{formatBasisPoints(uploadPreview.ruleset.payrollTax.additionalMedicareRateBasisPoints)}</ReadOnlyValue></dl></section>
                <section><h3 className="text-sm font-semibold text-slate-900">{uploadPreview.ruleset.schemaVersion === 2 ? "Supported state coverage (V1 legacy wage-tax treatments)" : "Supported state coverage"}</h3><p className="mt-2 text-sm text-slate-700">{uploadPreview.ruleset.supportedStateWageTaxTreatments.length} jurisdictions: {uploadPreview.ruleset.supportedStateWageTaxTreatments.map((item) => item.stateCode).join(", ") || "None"}</p></section>
                {(() => {
                  const v2Summary = summarizeV2Jurisdictions(uploadPreview.ruleset);
                  if (!v2Summary) return null;
                  return (
                    <section className="rounded-xl border border-slate-200 bg-slate-50 p-4" data-testid="v2-jurisdiction-summary">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">V2 nationwide jurisdiction summary</h3>
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-inset ring-slate-200">Schema v2 · Separate from V1 treatments</span>
                      </div>
                      <dl className="mt-3 grid gap-3 sm:grid-cols-3">
                        <ReadOnlyValue label="Structurally validated jurisdictions"><strong>{v2Summary.structurallyValidatedCount}</strong></ReadOnlyValue>
                        <ReadOnlyValue label="Reviewer-attested jurisdictions"><strong>{v2Summary.reviewerAttestedCount} of {v2Summary.structurallyValidatedCount}</strong></ReadOnlyValue>
                        <ReadOnlyValue label="Runtime-authorized jurisdictions"><strong>{v2Summary.runtimeAuthorizedCount} of {v2Summary.structurallyValidatedCount}</strong></ReadOnlyValue>
                      </dl>
                      <p className="mt-3 text-xs leading-relaxed text-slate-600">
                        Structural validation confirms V2 packet JSON schema integrity only and is separate from the V1 legacy state treatments above. It does not establish official-source verification, external reviewer attestation, or runtime calculator authorization.
                      </p>
                    </section>
                  );
                })()}
                <section><h3 className="text-sm font-semibold text-slate-900">Year-over-year comparison</h3>{uploadPreview.comparison?.available && uploadPreview.comparison.priorRuleset ? <div className="mt-2 rounded-xl border border-slate-200 p-3 text-sm text-slate-700"><p>Compared with published {uploadPreview.comparison.priorRuleset.taxYear} version {uploadPreview.comparison.priorRuleset.version}.</p><p className="mt-2">Standard deduction changes: {uploadPreview.comparison.standardDeductionChanges.length}; bracket changes: {uploadPreview.comparison.bracketChanges.length}; payroll parameter changes: {uploadPreview.comparison.payrollParameterChanges.length}.</p><p className="mt-1">State coverage: +{uploadPreview.comparison.stateCoverage.added.join(", ") || "none"}; −{uploadPreview.comparison.stateCoverage.removed.join(", ") || "none"}.</p></div> : <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{uploadPreview.comparison?.message ?? "Comparison is unavailable."}</p>}</section>
                <section className="rounded-xl border border-slate-200 bg-slate-50 p-4"><h3 className="text-sm font-semibold text-slate-900">Immutable candidate import</h3><p className="mt-2 text-sm text-slate-700">Import stores this exact validated packet as an immutable <code>imported</code> candidate. It does not record official-source verification, publish the ruleset, archive another ruleset, or make anything active for calculators.</p><button type="button" className="mt-3 rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60" disabled={!selectedUpload || importState === "importing"} onClick={() => setImportConfirmationOpen(true)}>Import Candidate</button>{importState === "error" ? <p className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{importMessage}</p> : null}{importState === "success" ? <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{importMessage}</p> : null}</section>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {state === "loading" ? <section className="ds2-admin-overview-card"><p className="ds2-admin-overview-empty">Loading tax rulesets…</p></section> : null}
      {state === "unavailable" ? (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5" role="status">
          <h2 className="text-base font-semibold text-amber-950">Database read contract not deployed</h2>
          <p className="mt-2 text-sm leading-relaxed text-amber-900">{message}</p>
          <p className="mt-3 text-sm text-amber-900">No ruleset data is shown because the application does not fall back to direct table access or fabricated data.</p>
        </section>
      ) : null}
      {state === "error" ? (
        <section className="rounded-2xl border border-red-200 bg-red-50 p-5" role="alert">
          <h2 className="text-base font-semibold text-red-950">Tax rules could not be loaded</h2>
          <p className="mt-2 text-sm text-red-900">{message}</p>
          <button type="button" className="mt-4 rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-semibold text-red-800" onClick={() => void loadList()}>Try again</button>
        </section>
      ) : null}
      {state === "empty" ? <section className="ds2-admin-overview-card"><p className="ds2-admin-overview-empty">No tax rulesets are available for the selected filters.</p></section> : null}

      {state === "ready" ? (
        <div className="space-y-3">
          {/* Desktop Workspace Layout Controls */}
          <div
            className="hidden items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600 lg:flex"
            data-testid="tax-rules-workspace-layout-bar"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-800">Workspace layout</span>
              <span aria-hidden="true">·</span>
              <span>
                {leftPaneCollapsed
                  ? "Ruleset list collapsed (details panel expanded to full width)"
                  : `Ruleset list ${effectiveLeftPaneWidthPx}px — drag divider or use ← / → keys to resize`}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                aria-expanded={!leftPaneCollapsed}
                data-testid="tax-rules-toggle-left-pane"
                onClick={() => setLeftPaneCollapsed((current) => !current)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {leftPaneCollapsed ? "Restore Ruleset List" : "Collapse Ruleset List"}
              </button>
              <button
                type="button"
                disabled={isLayoutDefault}
                data-testid="tax-rules-reset-layout"
                onClick={resetWorkspaceLayout}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Reset Default Layout
              </button>
            </div>
          </div>

          <div
            ref={splitContainerRef}
            className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-0"
          >
            {!isDesktopSplit || !leftPaneCollapsed ? (
              <div
                className="min-w-0 space-y-6"
                style={
                  isDesktopSplit
                    ? { width: `${effectiveLeftPaneWidthPx}px`, flexShrink: 0 }
                    : undefined
                }
                data-testid="tax-rules-left-pane"
              >
                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
                    <h2 className="font-semibold text-slate-950">Tax years and rulesets</h2>
                    <button
                      type="button"
                      onClick={() => setLeftPaneCollapsed(true)}
                      aria-label="Collapse ruleset list panel"
                      className="hidden rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 lg:inline-flex"
                    >
                      Collapse
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Year</th><th className="px-4 py-3">Ruleset</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Verification</th></tr></thead>
                      <tbody className="divide-y divide-slate-100">
                        {items.map((item) => (
                          <tr key={item.id} className={selectedId === item.id ? "bg-brand-50/40" : "hover:bg-slate-50"}>
                            <td className="px-4 py-3 font-semibold text-slate-900">{item.taxYear}</td>
                            <td className="px-4 py-3"><button type="button" className="text-left font-medium text-brand-800 hover:underline" onClick={() => setSelectedId(item.id)}>{item.rulesetKey}<span className="block text-xs font-normal text-slate-500">v{item.version}</span></button></td>
                            <td className="px-4 py-3"><StatusBadge status={item.status} /></td>
                            <td className="px-4 py-3">{item.currentVerification ? <StatusBadge status={item.currentVerification.verificationStatus} /> : <span className="text-xs text-slate-500">No current evidence</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
                <AdminAnnualTaxRulesOperatingGuide />
              </div>
            ) : null}

            {isDesktopSplit && !leftPaneCollapsed ? (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize ruleset list and ruleset details panels"
                aria-valuemin={MIN_LEFT_PANE_WIDTH_PX}
                aria-valuemax={maxLeftPaneWidthPx}
                aria-valuenow={effectiveLeftPaneWidthPx}
                tabIndex={0}
                title="Drag to resize panels (double-click to reset default width)"
                data-testid="tax-rules-split-divider"
                onPointerDown={startDividerDrag}
                onKeyDown={handleDividerKeyDown}
                onDoubleClick={resetWorkspaceLayout}
                className="group hidden w-3 shrink-0 cursor-col-resize select-none items-center justify-center self-stretch focus:outline-none lg:flex"
              >
                <div
                  className={`h-full min-h-[240px] w-1 rounded-full transition-colors ${
                    isDraggingDivider
                      ? "bg-brand-600"
                      : "bg-slate-200 group-hover:bg-brand-400 group-focus-visible:bg-brand-600"
                  }`}
                />
              </div>
            ) : null}

            <section
              className="min-w-0 flex-1 rounded-2xl border border-slate-200 bg-white p-5"
              data-testid="tax-rules-right-pane"
            >
              {isDesktopSplit && leftPaneCollapsed ? (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50/40 px-3 py-2 text-xs text-slate-700">
                  <span>Ruleset list panel is collapsed for full-width review.</span>
                  <button
                    type="button"
                    onClick={() => setLeftPaneCollapsed(false)}
                    className="rounded-lg border border-brand-300 bg-white px-2.5 py-1 font-semibold text-brand-800 hover:bg-brand-50"
                  >
                    Show Ruleset List
                  </button>
                </div>
              ) : null}
              {detailState === "loading" ? <p className="text-sm text-slate-600">Loading immutable ruleset detail…</p> : null}
              {detailState === "unavailable" ? <p className="text-sm text-amber-800">Database read contract not deployed.</p> : null}
              {detailState === "error" ? <p className="text-sm text-red-800">Unable to load the selected immutable ruleset.</p> : null}
              {detail && detailState === "idle" ? (
                <div className="min-w-0 space-y-6">
                  <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold text-slate-950">{detail.rulesetKey} · {detail.taxYear}</h2><p className="mt-1 text-sm text-slate-600">Immutable ruleset {detail.canonicalRulesetId} · version {detail.version}</p></div><StatusBadge status={detail.status} /></header>
                  <dl className="grid gap-4 sm:grid-cols-2">
                    <ReadOnlyValue label="Schema version">{detail.schemaVersion}</ReadOnlyValue>
                    <ReadOnlyValue label="Source filename">{detail.sourceFilename}</ReadOnlyValue>
                    <ReadOnlyValue label="Imported">{formatTimestamp(detail.importedAt)}</ReadOnlyValue>
                    <ReadOnlyValue label="Published">{formatTimestamp(detail.publishedAt)}</ReadOnlyValue>
                    <ReadOnlyValue label="Archived">{formatTimestamp(detail.archivedAt)}</ReadOnlyValue>
                    <ReadOnlyValue label="Superseded by">{detail.supersededByRulesetId ?? "—"}</ReadOnlyValue>
                  </dl>
                  <div className="space-y-3"><div><h3 className="text-sm font-semibold text-slate-900">Canonical SHA-256</h3><HashValue value={detail.canonicalSha256} /></div><div><h3 className="text-sm font-semibold text-slate-900">Source SHA-256</h3><HashValue value={detail.sourceSha256} /></div></div>
                  <section><h3 className="text-sm font-semibold text-slate-900">Official-source references</h3><pre className="mt-2 max-h-64 overflow-auto rounded-xl bg-slate-950 p-3 text-xs text-slate-100">{JSON.stringify(detail.sourceReferences, null, 2)}</pre></section>
                  <section><h3 className="text-sm font-semibold text-slate-900">Structural validation</h3><p className="mt-1 text-sm text-slate-600">This immutable candidate passed structural validation when imported. That does not establish official-source verification or publication eligibility.</p><pre className="mt-2 max-h-48 overflow-auto rounded-xl bg-slate-50 p-3 text-xs text-slate-700">{JSON.stringify(detail.validationReport, null, 2)}</pre></section>
                  <section><h3 className="text-sm font-semibold text-slate-900">Current official-source verification</h3>{currentVerification ? <div className="mt-2 rounded-xl border border-slate-200 p-3 text-sm"><div className="flex items-center justify-between gap-3"><StatusBadge status={currentVerification.verificationStatus} /><span className="text-slate-600">{formatTimestamp(currentVerification.verifiedAt)}</span></div><p className="mt-2 text-slate-700">Evidence SHA-256</p><HashValue value={currentVerification.evidenceSha256} /></div> : <p className="mt-2 text-sm text-slate-600">No current official-source verification is recorded.</p>}</section>
                  <section><h3 className="text-sm font-semibold text-slate-900">Verification history</h3>{history.length === 0 ? <p className="mt-2 text-sm text-slate-600">No verification history is available. If the migration-028 Admin read contract is not deployed, history is unavailable rather than inferred.</p> : <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">{history.map((verification) => <li key={verification.id} className="p-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><StatusBadge status={verification.verificationStatus} /><span className="text-slate-600">{formatTimestamp(verification.verifiedAt)}</span></div><p className="mt-2 text-slate-700">Scope: {verification.verificationScope}{verification.isCurrent ? " · Current" : ""}</p><p className="mt-1 text-xs text-slate-500">Evidence SHA-256</p><HashValue value={verification.evidenceSha256} /><details className="mt-3"><summary className="cursor-pointer font-semibold text-slate-700">Evidence report</summary><pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{JSON.stringify(verification.evidenceReport, null, 2)}</pre></details></li>)}</ul>}</section>
                  <section className="rounded-xl border border-brand-200 bg-brand-50/30 p-4"><h3 className="text-sm font-semibold text-slate-900">Record official-source verification</h3><p className="mt-1 text-sm text-slate-700">The server derives passed or failed from findings: no findings records passed; one or more adverse/blocking findings records failed. Recording evidence never publishes or archives this candidate.</p>{detail.status !== "imported" ? <p className="mt-3 text-sm font-medium text-amber-800">Only an imported, unpublished candidate is eligible for a new verification record.</p> : <div className="mt-4 space-y-3"><label className="block text-sm font-medium text-slate-800">Summary<textarea value={verificationSummary} onChange={(event) => setVerificationSummary(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" rows={3} /></label><label className="block text-sm font-medium text-slate-800">Review methodology<textarea value={verificationMethodology} onChange={(event) => setVerificationMethodology(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" rows={3} /></label><label className="block text-sm font-medium text-slate-800">Reviewed sources JSON<textarea value={reviewedSourcesJson} onChange={(event) => setReviewedSourcesJson(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 p-2 font-mono text-xs" rows={7} aria-describedby="reviewed-sources-help" /></label><p id="reviewed-sources-help" className="text-xs text-slate-600">Array entries must contain exactly authority, title, citation, url, and publishedDate. URL and publishedDate may be null.</p><label className="block text-sm font-medium text-slate-800">Findings JSON<textarea value={findingsJson} onChange={(event) => setFindingsJson(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 p-2 font-mono text-xs" rows={6} aria-describedby="findings-help" /></label><p id="findings-help" className="text-xs text-slate-600">Use [] only when there are no findings. Each finding must contain exactly code, severity (adverse or blocking), and summary.</p><label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-800"><input type="checkbox" checked={reviewerAttested} onChange={(event) => setReviewerAttested(event.target.checked)} className="mt-1 h-4 w-4" /><span>I confirm that I reviewed the cited official government sources, checked the tax-rule values against those sources, and documented all identified discrepancies.</span></label>{verificationMessage ? <p className={`rounded-lg p-3 text-sm ${verificationState === "error" ? "border border-red-200 bg-red-50 text-red-800" : "border border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{verificationMessage}</p> : null}<button type="button" className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60" disabled={!reviewerAttested} onClick={openVerificationConfirmation}>Review & Record Evidence</button></div>}</section>
                  {detail.schemaVersion === 2 ? (
                    <AdminTaxRulesV2JurisdictionReviewPanel
                      detail={detail}
                      currentVerification={currentVerification}
                      onReadinessChange={setV2Readiness}
                    />
                  ) : null}
                  <section className="rounded-xl border border-amber-300 bg-amber-50 p-4"><h3 className="text-sm font-semibold text-slate-900">Publish ruleset</h3><p className="mt-1 text-sm text-slate-700">Publication is a controlled operation. It changes the active Finance calculator rules for this ruleset key and tax year. The database contract archives any existing published ruleset for the same key and year while preserving its historical ID and Saved Scenario provenance.</p><dl className="mt-3 grid gap-3 sm:grid-cols-2"><ReadOnlyValue label="Effective date">{effectiveDateFromCanonicalPayload(detail.canonicalPayload)}</ReadOnlyValue><ReadOnlyValue label="Official-source verification">{currentVerification ? <StatusBadge status={currentVerification.verificationStatus} /> : "No current verification"}</ReadOnlyValue>{detail.schemaVersion === 2 ? <ReadOnlyValue label="Jurisdiction authorization">{v2Readiness ? v2Readiness.independentReviewerApproval.label : "Checking V2 readiness…"}</ReadOnlyValue> : null}</dl>{detail.schemaVersion === 2 && v2Readiness && !v2Readiness.publicationReadiness.eligible ? (<div className="mt-3 rounded-lg border border-amber-300 bg-white/80 p-3 text-xs text-amber-950"><p className="font-semibold">V2 publication is blocked:</p><ul className="mt-1 list-disc space-y-1 pl-4">{v2Readiness.publicationReadiness.blockers.map((blocker, idx) => <li key={idx}>{blocker}</li>)}</ul></div>) : detail.status === "imported" && currentVerification?.verificationStatus === "passed" && (detail.schemaVersion !== 2 || v2Readiness?.publicationReadiness.eligible) ? <button type="button" className="mt-4 rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800" onClick={() => { setPublicationMessage(null); setPublicationConfirmationOpen(true); }}>Publish Ruleset</button> : <p className="mt-3 text-sm font-medium text-amber-900">Publication is unavailable until this remains an imported candidate with a current passed official-source verification{detail.schemaVersion === 2 ? " and satisfied V2 jurisdiction review readiness" : ""}. The server rechecks current verification, exact hashes, findings, and lifecycle state before publication.</p>}{publicationMessage ? <p className={`mt-3 rounded-lg p-3 text-sm ${publicationState === "error" ? "border border-red-200 bg-red-50 text-red-800" : "border border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{publicationMessage}</p> : null}</section>
                </div>
              ) : null}
            </section>
          </div>
        </div>
      ) : null}

      {importConfirmationOpen && uploadPreview?.ruleset ? (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="tax-rules-import-title">
          <button type="button" className="absolute inset-0 bg-slate-950/45" aria-label="Close import confirmation" disabled={importState === "importing"} onClick={() => setImportConfirmationOpen(false)} />
          <div className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <h2 id="tax-rules-import-title" className="text-lg font-semibold text-slate-950">Import immutable candidate?</h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-700">This will create an immutable database record for {uploadPreview.ruleset.rulesetKey}, tax year {uploadPreview.ruleset.taxYear}, version {uploadPreview.ruleset.version}. The exact original uploaded file will be validated again on the server.</p>
            <p className="mt-3 text-sm font-medium text-slate-900">This does not publish the ruleset, activate it for calculators, archive another ruleset, or record official-source verification.</p>
            <div className="mt-5 flex justify-end gap-3"><button type="button" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700" disabled={importState === "importing"} onClick={() => setImportConfirmationOpen(false)}>Cancel</button><button type="button" className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={importState === "importing"} onClick={() => void importCandidate()}>{importState === "importing" ? "Importing…" : "Confirm Import Candidate"}</button></div>
          </div>
        </div>
      ) : null}

      {verificationConfirmationOpen && detail ? (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="tax-rules-verification-title">
          <button type="button" className="absolute inset-0 bg-slate-950/45" aria-label="Close verification confirmation" disabled={verificationState === "recording"} onClick={() => setVerificationConfirmationOpen(false)} />
          <div className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <h2 id="tax-rules-verification-title" className="text-lg font-semibold text-slate-950">Record official-source evidence?</h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-700">This will append one immutable official-source verification record to {detail.rulesetKey}, tax year {detail.taxYear}, bound to canonical SHA-256 <span className="font-mono text-xs">{detail.canonicalSha256}</span>.</p>
            <p className="mt-3 text-sm text-slate-700">The server will validate the exact evidence structure, derive the result from findings, and bind the record to the candidate hashes. It will record <strong>{findingsJson.trim() === "[]" ? "passed only if the submitted findings array is valid and empty" : "failed if the submitted findings array is valid and non-empty"}</strong>.</p>
            <p className="mt-3 text-sm font-medium text-slate-900">This does not publish the ruleset, activate it for calculators, archive another ruleset, or change the immutable packet.</p>
            <div className="mt-5 flex justify-end gap-3"><button type="button" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700" disabled={verificationState === "recording"} onClick={() => setVerificationConfirmationOpen(false)}>Cancel</button><button type="button" className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={verificationState === "recording"} onClick={() => void recordSourceVerification()}>{verificationState === "recording" ? "Recording…" : "Confirm Record Evidence"}</button></div>
          </div>
        </div>
      ) : null}

      {publicationConfirmationOpen && detail ? (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="tax-rules-publication-title">
          <button type="button" className="absolute inset-0 bg-slate-950/45" aria-label="Close publication confirmation" disabled={publicationState === "publishing"} onClick={() => setPublicationConfirmationOpen(false)} />
          <div className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <h2 id="tax-rules-publication-title" className="text-lg font-semibold text-slate-950">Publish tax ruleset?</h2>
            <dl className="mt-4 grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2"><ReadOnlyValue label="Ruleset">{detail.rulesetKey}</ReadOnlyValue><ReadOnlyValue label="Tax year">{detail.taxYear}</ReadOnlyValue><ReadOnlyValue label="Effective date">{effectiveDateFromCanonicalPayload(detail.canonicalPayload)}</ReadOnlyValue><ReadOnlyValue label="Verification">{currentVerification ? <StatusBadge status={currentVerification.verificationStatus} /> : "Unavailable"}</ReadOnlyValue></dl>
            <p className="mt-4 text-sm text-slate-700">Canonical SHA-256</p><HashValue value={detail.canonicalSha256} />
            <p className="mt-4 text-sm leading-relaxed text-slate-700">Publication changes the active Finance calculator rules for this ruleset key and tax year. If another ruleset is currently published for the same key and year, the controlled migration-027 database contract archives it and preserves historical IDs and Saved Scenario provenance.</p>
            <p className="mt-3 text-sm font-medium text-slate-900">The server will recheck imported state, current passed official-source verification, exact canonical/source hash binding, and the absence of findings immediately before publication. This action does not import a candidate or create verification evidence.</p>
            <div className="mt-5 flex justify-end gap-3"><button type="button" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700" disabled={publicationState === "publishing"} onClick={() => setPublicationConfirmationOpen(false)}>Cancel</button><button type="button" className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={publicationState === "publishing"} onClick={() => void publishRuleset()}>{publicationState === "publishing" ? "Publishing…" : "Confirm Publish Ruleset"}</button></div>
          </div>
        </div>
      ) : null}
    </div>
  );
}