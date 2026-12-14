"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSubscriptionTierContext } from "@/lib/hooks/SubscriptionTierProvider";
import { formatSubscriptionPlanLabel } from "@/lib/subscription/plan";
import type { SubscriptionTier } from "@/lib/subscription/tiers";

const TIER_OPTIONS: readonly {
  tier: SubscriptionTier;
  label: string;
  summary: string;
}[] = [
  {
    tier: "free",
    label: "Free",
    summary: "Core public and Free-tier entitlements (0 saved Finance scenarios).",
  },
  {
    tier: "pro",
    label: "Pro",
    summary: "Pro automation, History/Movement, and up to 5 saved Finance scenarios.",
  },
  {
    tier: "power",
    label: "Power",
    summary: "All Pro capabilities plus Power tools and up to 20 saved Finance scenarios.",
  },
];

type SubscriptionTestingPanelProps = {
  initialActualTier: SubscriptionTier;
  initialTestingTier: SubscriptionTier;
};

export function SubscriptionTestingPanel({
  initialActualTier,
  initialTestingTier,
}: SubscriptionTestingPanelProps) {
  const router = useRouter();
  const subscriptionContext = useSubscriptionTierContext();

  const [selectedTier, setSelectedTier] = useState<SubscriptionTier>(initialTestingTier);
  const [submittingTier, setSubmittingTier] = useState<SubscriptionTier | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const actualTier = subscriptionContext?.actualTier ?? initialActualTier;
  const effectiveTestingTier =
    subscriptionContext?.internalSubscriptionTesting.testingTier ?? selectedTier;

  async function handleSelectTier(nextTier: SubscriptionTier) {
    if (nextTier === effectiveTestingTier || submittingTier !== null) {
      return;
    }

    setSubmittingTier(nextTier);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      if (subscriptionContext) {
        await subscriptionContext.updateInternalTestingTier(nextTier);
      } else {
        const response = await fetch("/api/account/subscription-testing", {
          method: "PATCH",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tier: nextTier }),
        });
        if (!response.ok) {
          throw new Error("Failed to switch testing subscription tier.");
        }
      }

      setSelectedTier(nextTier);
      setStatusMessage(
        `Effective testing subscription switched to ${formatSubscriptionPlanLabel(nextTier)}.`,
      );
      router.refresh();
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to switch testing subscription tier.",
      );
    } finally {
      setSubmittingTier(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="ds2-card-static p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--immifin-ds2-text-muted)]">
              Internal Testing
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-[var(--immifin-ds2-navy)]">
              Subscription Testing
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-[var(--immifin-ds2-text-muted)]">
              Switch this authorized test account directly between Free, Pro, and Power
              entitlements across Immigration and Finance without triggering Stripe checkout or
              billing transactions.
            </p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
            <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
            Internal Testing Active · Billing Isolated
          </span>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-[var(--immifin-ds2-border)] bg-slate-50/70 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--immifin-ds2-text-muted)]">
              Actual Subscription Tier
            </p>
            <p className="mt-1 text-lg font-semibold text-slate-900">
              {formatSubscriptionPlanLabel(actualTier)}
            </p>
            <p className="mt-1 text-xs text-[var(--immifin-ds2-text-muted)]">
              Billing-managed subscription record (unchanged by testing).
            </p>
          </div>

          <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-800">
              Effective Testing Subscription Tier
            </p>
            <p className="mt-1 text-lg font-semibold text-[var(--immifin-ds2-navy)]">
              {formatSubscriptionPlanLabel(effectiveTestingTier)}
            </p>
            <p className="mt-1 text-xs text-sky-900/80">
              Active across Immigration, Finance, and server-side APIs.
            </p>
          </div>
        </div>

        <div className="mt-6">
          <p className="text-sm font-semibold text-[var(--immifin-ds2-navy)]">
            Select Testing Subscription Tier
          </p>
          <div
            role="radiogroup"
            aria-label="Testing subscription tier"
            className="mt-3 grid gap-3 sm:grid-cols-3"
          >
            {TIER_OPTIONS.map((option) => {
              const isActive = effectiveTestingTier === option.tier;
              const isBusy = submittingTier === option.tier;
              return (
                <button
                  key={option.tier}
                  type="button"
                  role="radio"
                  aria-checked={isActive}
                  disabled={submittingTier !== null}
                  onClick={() => handleSelectTier(option.tier)}
                  className={`rounded-xl border p-4 text-left transition ${
                    isActive
                      ? "border-[var(--immifin-ds2-navy)] bg-[var(--immifin-ds2-navy)]/5 ring-2 ring-[var(--immifin-ds2-navy)]/20"
                      : "border-[var(--immifin-ds2-border)] bg-white hover:border-slate-400"
                  } disabled:cursor-not-allowed disabled:opacity-70`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base font-semibold text-[var(--immifin-ds2-navy)]">
                      {option.label}
                    </span>
                    {isActive ? (
                      <span className="rounded-full bg-[var(--immifin-ds2-navy)] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                        Active
                      </span>
                    ) : isBusy ? (
                      <span className="text-xs font-medium text-slate-500">Switching…</span>
                    ) : null}
                  </div>
                  <p className="mt-2 text-xs text-[var(--immifin-ds2-text-muted)]">
                    {option.summary}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {statusMessage ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
          >
            {statusMessage}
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
      </div>
    </div>
  );
}
