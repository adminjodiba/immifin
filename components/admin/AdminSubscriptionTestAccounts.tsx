"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AdminSubscriptionTestConfirmModal,
  type AdminSubscriptionTestConfirmAction,
} from "@/components/admin/AdminSubscriptionTestConfirmModal";
import { readJsonResponseBody } from "@/lib/http/readJsonResponse";
import { formatSubscriptionPlanLabel } from "@/lib/subscription/plan";
import type {
  AdminManagedTestAccountView,
  AdminSubscriptionTestAction,
  AdminSubscriptionTestDashboardData,
  AdminUserSearchCandidate,
} from "@/lib/subscription/internalSubscriptionTestingService";
import type { InternalSubscriptionTestAuditLog } from "@/lib/supabase/types";

function formatTimestamp(iso: string | null): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function statusBadgeClass(
  status: AdminManagedTestAccountView["authorizationStatus"],
): string {
  if (status === "enabled") {
    return "border-emerald-200 bg-emerald-50 text-emerald-800";
  }
  if (status === "disabled") {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  return "border-slate-200 bg-slate-100 text-slate-600";
}

function statusLabel(
  status: AdminManagedTestAccountView["authorizationStatus"],
): string {
  if (status === "enabled") return "Enabled";
  if (status === "disabled") return "Disabled";
  return "Revoked";
}

function auditActionLabel(action: InternalSubscriptionTestAuditLog["action"]): string {
  switch (action) {
    case "authorized":
      return "Authorized";
    case "enabled":
      return "Enabled";
    case "disabled":
      return "Disabled";
    case "revoked":
      return "Revoked";
    case "tier_changed":
      return "Tier switched";
    default:
      return action;
  }
}

export function AdminSubscriptionTestAccounts() {
  const [accounts, setAccounts] = useState<AdminManagedTestAccountView[]>([]);
  const [auditLogs, setAuditLogs] = useState<InternalSubscriptionTestAuditLog[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<AdminUserSearchCandidate[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedCandidate, setSelectedCandidate] =
    useState<AdminUserSearchCandidate | null>(null);
  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    account: AdminManagedTestAccountView;
    action: AdminSubscriptionTestConfirmAction;
  } | null>(null);

  const loadDashboard = useCallback(async (query?: string) => {
    setErrorMessage(null);
    const url = query
      ? `/api/admin/subscription-test-accounts?q=${encodeURIComponent(query)}`
      : "/api/admin/subscription-test-accounts";

    const response = await fetch(url, {
      method: "GET",
      cache: "no-store",
    });

    const parsed = await readJsonResponseBody<
      AdminSubscriptionTestDashboardData & { error?: string }
    >(response);

    if (!response.ok || !parsed.ok) {
      const msg =
        parsed.ok && typeof parsed.data.error === "string"
          ? parsed.data.error
          : !parsed.ok
            ? parsed.error
            : "Failed to load subscription test accounts.";
      throw new Error(msg);
    }

    setAccounts(parsed.data.accounts);
    setAuditLogs(parsed.data.auditLogs);
    setMigrationPending(Boolean(parsed.data.migrationPending));
    if (query !== undefined) {
      setSearchResults(parsed.data.searchResults);
    }
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadDashboard()
      .catch((error: unknown) => {
        if (active) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Failed to load subscription test accounts.",
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [loadDashboard]);

  async function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setErrorMessage("Enter at least 2 characters of an email, name, or Clerk user ID.");
      return;
    }

    setSearching(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    setSelectedCandidate(null);

    try {
      await loadDashboard(trimmed);
      setHasSearched(true);
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error ? error.message : "Failed to search registered users.",
      );
    } finally {
      setSearching(false);
    }
  }

  async function handleAuthorizeSelected() {
    if (!selectedCandidate) {
      return;
    }

    setActionBusyKey(`authorize:${selectedCandidate.profileId}`);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const response = await fetch("/api/admin/subscription-test-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId: selectedCandidate.profileId }),
      });

      const parsed = await readJsonResponseBody<{ error?: string }>(response);
      if (!response.ok) {
        const msg =
          parsed.ok && typeof parsed.data.error === "string"
            ? parsed.data.error
            : !parsed.ok
              ? parsed.error
              : "Failed to authorize test account.";
        throw new Error(msg);
      }

      setSuccessMessage(
        `Authorized ${selectedCandidate.email} (${selectedCandidate.clerkUserId}) for internal subscription testing.`,
      );
      setSelectedCandidate(null);
      await loadDashboard(hasSearched ? searchQuery.trim() : undefined);
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error ? error.message : "Failed to authorize test account.",
      );
    } finally {
      setActionBusyKey(null);
    }
  }

  async function executeAccountAction(
    account: AdminManagedTestAccountView,
    action: Exclude<AdminSubscriptionTestAction, "authorize">,
  ) {
    if (actionBusyKey !== null) {
      return;
    }

    setActionBusyKey(`${action}:${account.profileId}`);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const response = await fetch(
        `/api/admin/subscription-test-accounts/${encodeURIComponent(account.profileId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        },
      );

      const parsed = await readJsonResponseBody<{ error?: string }>(response);
      if (!response.ok) {
        const msg =
          parsed.ok && typeof parsed.data.error === "string"
            ? parsed.data.error
            : !parsed.ok
              ? parsed.error
              : `Failed to ${action} test account.`;
        throw new Error(msg);
      }

      const verb =
        action === "enable"
          ? "Enabled"
          : action === "disable"
            ? "Disabled"
            : "Revoked";
      setSuccessMessage(`${verb} internal subscription testing for ${account.email}.`);
      setPendingConfirm(null);
      await loadDashboard(hasSearched ? searchQuery.trim() : undefined);
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error ? error.message : `Failed to ${action} test account.`,
      );
      setPendingConfirm(null);
    } finally {
      setActionBusyKey(null);
    }
  }

  function handleAccountAction(
    account: AdminManagedTestAccountView,
    action: Exclude<AdminSubscriptionTestAction, "authorize">,
  ) {
    if (action === "disable" || action === "revoke") {
      setPendingConfirm({ account, action });
      return;
    }

    void executeAccountAction(account, action);
  }

  const handleCancelConfirm = useCallback(() => {
    if (actionBusyKey !== null) {
      return;
    }
    setPendingConfirm(null);
  }, [actionBusyKey]);

  return (
    <div className="space-y-6">
      <div className="ds2-card-static p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--immifin-ds2-text-muted)]">
              Subscription Management
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-[var(--immifin-ds2-navy)]">
              Subscription Test Accounts
            </h1>
            <p className="mt-2 max-w-3xl text-sm text-[var(--immifin-ds2-text-muted)]">
              Authorize a dedicated registered account to switch between Free, Pro, and Power
              entitlements without Stripe billing or payment transactions. Authorization is bound
              strictly to the immutable Clerk user identifier; email is shown for identification only.
            </p>
          </div>
          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700">
            Billing Isolated · Audit Logged
          </span>
        </div>

        {migrationPending ? (
          <div
            role="status"
            className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          >
            <p className="font-semibold">Database Migration 038 Pending</p>
            <p className="mt-1">
              The internal subscription testing schema (migration{" "}
              <code className="rounded bg-amber-100 px-1 py-0.5 text-xs">
                20261214090000_038_internal_subscription_testing.sql
              </code>
              ) has not been applied to this environment yet. Apply migration 038 after Founder
              authorization to enable persisting test account authorizations.
            </p>
          </div>
        ) : null}

        {errorMessage ? (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            {errorMessage}
          </div>
        ) : null}

        {successMessage ? (
          <div
            role="status"
            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          >
            {successMessage}
          </div>
        ) : null}
      </div>

      {/* Authorize Registered User */}
      <section className="ds2-card-static p-6" aria-labelledby="authorize-test-user-heading">
        <h2
          id="authorize-test-user-heading"
          className="text-lg font-semibold text-[var(--immifin-ds2-navy)]"
        >
          Authorize Registered User
        </h2>
        <p className="mt-1 text-sm text-[var(--immifin-ds2-text-muted)]">
          Search existing active IMMIFIN accounts by email, display name, or immutable Clerk user
          ID, then select a user to authorize. Newly authorized accounts default to Free until the
          tester selects another tier.
        </p>

        <form onSubmit={handleSearchSubmit} className="mt-4 flex flex-wrap gap-3">
          <label htmlFor="sub-test-user-search" className="sr-only">
            Search registered users
          </label>
          <input
            id="sub-test-user-search"
            type="text"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search by email, name, or Clerk user ID (user_...)"
            className="min-w-[260px] flex-1 rounded-xl border border-[var(--immifin-ds2-border)] bg-white px-3.5 py-2 text-sm text-[var(--immifin-ds2-text-primary)] focus:border-[var(--immifin-ds2-navy)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={searching}
            className="btn-secondary px-4 py-2 text-sm"
          >
            {searching ? "Searching…" : "Search Users"}
          </button>
        </form>

        {hasSearched ? (
          <div className="mt-4">
            {searchResults.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                No active registered users matched your search.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[var(--immifin-ds2-border)]">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Select</th>
                      <th className="px-4 py-3">Email &amp; Name</th>
                      <th className="px-4 py-3">Immutable User ID</th>
                      <th className="px-4 py-3">Actual Tier</th>
                      <th className="px-4 py-3">Testing Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {searchResults.map((candidate) => {
                      const isSelected =
                        selectedCandidate?.profileId === candidate.profileId;
                      return (
                        <tr
                          key={candidate.profileId}
                          className={isSelected ? "bg-sky-50/60" : undefined}
                        >
                          <td className="px-4 py-3">
                            <input
                              type="radio"
                              name="selected-test-user"
                              aria-label={`Select ${candidate.email}`}
                              checked={isSelected}
                              onChange={() => setSelectedCandidate(candidate)}
                              className="h-4 w-4 accent-[var(--immifin-ds2-navy)]"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900">{candidate.email}</p>
                            {candidate.displayName ? (
                              <p className="text-xs text-slate-500">{candidate.displayName}</p>
                            ) : null}
                          </td>
                          <td className="px-4 py-3">
                            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">
                              {candidate.clerkUserId}
                            </code>
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-800">
                            {formatSubscriptionPlanLabel(candidate.actualTier)}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {candidate.existingAuthorizationStatus
                              ? statusLabel(candidate.existingAuthorizationStatus)
                              : "Not authorized"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {selectedCandidate ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/60 px-4 py-3">
                <div className="text-sm text-slate-800">
                  Selected:{" "}
                  <span className="font-semibold">{selectedCandidate.email}</span>{" "}
                  <code className="ml-1 rounded bg-white px-1.5 py-0.5 text-xs text-slate-700">
                    {selectedCandidate.clerkUserId}
                  </code>
                </div>
                <button
                  type="button"
                  disabled={
                    migrationPending ||
                    actionBusyKey === `authorize:${selectedCandidate.profileId}`
                  }
                  onClick={handleAuthorizeSelected}
                  className="btn-primary px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {actionBusyKey === `authorize:${selectedCandidate.profileId}`
                    ? "Authorizing…"
                    : "Authorize for Subscription Testing"}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Managed Test Accounts */}
      <section className="ds2-card-static p-6" aria-labelledby="managed-test-accounts-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="managed-test-accounts-heading"
            className="text-lg font-semibold text-[var(--immifin-ds2-navy)]"
          >
            Authorized &amp; Managed Test Accounts
          </h2>
          <span className="text-xs text-[var(--immifin-ds2-text-muted)]">
            {accounts.length} record{accounts.length === 1 ? "" : "s"}
          </span>
        </div>

        {loading ? (
          <p className="mt-4 text-sm text-[var(--immifin-ds2-text-muted)]">
            Loading subscription test accounts…
          </p>
        ) : accounts.length === 0 ? (
          <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-600">
            No internal subscription test accounts are configured yet.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--immifin-ds2-border)]">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3">Account &amp; User ID</th>
                  <th className="px-4 py-3">Actual Billing Tier</th>
                  <th className="px-4 py-3">Effective Testing Tier</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {accounts.map((account) => {
                  const busy = actionBusyKey?.endsWith(`:${account.profileId}`) ?? false;
                  return (
                    <tr key={account.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{account.email}</p>
                        <code className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">
                          {account.clerkUserId}
                        </code>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-medium text-slate-800">
                          {formatSubscriptionPlanLabel(account.actualTier)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {account.authorizationStatus === "enabled" ? (
                          <span className="font-semibold text-[var(--immifin-ds2-navy)]">
                            {formatSubscriptionPlanLabel(account.effectiveTier)}
                          </span>
                        ) : (
                          <div>
                            <span className="text-slate-600">
                              {formatSubscriptionPlanLabel(account.effectiveTier)} (Actual)
                            </span>
                            {account.authorizationStatus === "disabled" ? (
                              <p className="text-xs text-slate-500">
                                Retained testing tier:{" "}
                                {formatSubscriptionPlanLabel(account.testingTier)}
                              </p>
                            ) : null}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(account.authorizationStatus)}`}
                        >
                          {statusLabel(account.authorizationStatus)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {formatTimestamp(account.updatedAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-2">
                          {account.authorizationStatus === "enabled" ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAccountAction(account, "disable")}
                              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                            >
                              Disable
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAccountAction(account, "enable")}
                              className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60"
                            >
                              Enable
                            </button>
                          )}
                          {account.authorizationStatus !== "revoked" ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAccountAction(account, "revoke")}
                              className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-60"
                            >
                              Revoke
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Audit History */}
      <section className="ds2-card-static p-6" aria-labelledby="test-accounts-audit-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="test-accounts-audit-heading"
            className="text-lg font-semibold text-[var(--immifin-ds2-navy)]"
          >
            Audit History
          </h2>
          <span className="text-xs text-[var(--immifin-ds2-text-muted)]">
            Append-only log (latest {auditLogs.length})
          </span>
        </div>

        {auditLogs.length === 0 ? (
          <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-600">
            No audit events recorded yet.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--immifin-ds2-border)]">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Timestamp</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Target Account</th>
                  <th className="px-4 py-2.5">Actor</th>
                  <th className="px-4 py-2.5">Status Change</th>
                  <th className="px-4 py-2.5">Testing Tier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white text-slate-700">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      {formatTimestamp(log.created_at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-slate-900">
                      {auditActionLabel(log.action)}
                    </td>
                    <td className="px-4 py-2.5">
                      <div>{log.target_email}</div>
                      <code className="text-[11px] text-slate-500">
                        {log.target_clerk_user_id}
                      </code>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="capitalize">{log.actor_type}</span> · {log.actor_email}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      {log.previous_status ?? "none"} → {log.new_status ?? "none"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      {log.previous_testing_tier ?? "none"} → {log.new_testing_tier ?? "none"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <AdminSubscriptionTestConfirmModal
        isOpen={pendingConfirm !== null}
        action={pendingConfirm?.action ?? "revoke"}
        account={pendingConfirm?.account ?? null}
        isSubmitting={actionBusyKey !== null}
        onCancel={handleCancelConfirm}
        onConfirm={() => {
          if (pendingConfirm) {
            void executeAccountAction(pendingConfirm.account, pendingConfirm.action);
          }
        }}
      />
    </div>
  );
}
