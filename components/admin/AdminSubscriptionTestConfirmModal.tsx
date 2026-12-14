"use client";

import { useEffect, useId, useRef } from "react";
import { formatSubscriptionPlanLabel } from "@/lib/subscription/plan";
import type { AdminManagedTestAccountView } from "@/lib/subscription/internalSubscriptionTestingService";

export type AdminSubscriptionTestConfirmAction = "disable" | "revoke";

type AdminSubscriptionTestConfirmModalProps = {
  isOpen: boolean;
  action: AdminSubscriptionTestConfirmAction;
  account: AdminManagedTestAccountView | null;
  isSubmitting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

/**
 * In-app confirmation modal for Admin Subscription Test Account Disable/Revoke actions.
 * Follows IMMIFIN AdminMonthlyUpdateConfirmModal accessibility & DS 2.0 standards
 * (viewport-centered, backdrop overlay, Escape handling, focus management, body scroll lock).
 */
export function AdminSubscriptionTestConfirmModal({
  isOpen,
  action,
  account,
  isSubmitting,
  onCancel,
  onConfirm,
}: AdminSubscriptionTestConfirmModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const previouslyFocused = document.activeElement as HTMLElement | null;
    cancelButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSubmitting) {
        onCancel();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [isOpen, isSubmitting, onCancel]);

  if (!isOpen || !account) {
    return null;
  }

  const isRevoke = action === "revoke";
  const actualTierLabel = formatSubscriptionPlanLabel(account.actualTier);
  const testingTierLabel = formatSubscriptionPlanLabel(account.testingTier);

  const title = isRevoke
    ? "Revoke Subscription Testing"
    : "Disable Subscription Testing";

  const confirmLabel = isRevoke
    ? isSubmitting
      ? "Revoking…"
      : "Revoke Authorization"
    : isSubmitting
      ? "Disabling…"
      : "Disable Testing";

  const confirmButtonClass = isRevoke
    ? "inline-flex items-center justify-center rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
    : "inline-flex items-center justify-center rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <button
        type="button"
        className="absolute inset-0 bg-slate-900/50 backdrop-blur-[1px]"
        aria-label="Close dialog"
        onClick={onCancel}
        disabled={isSubmitting}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-900/10"
      >
        <h2 id={titleId} className="text-lg font-semibold text-slate-900">
          {title}
        </h2>

        <div id={descriptionId} className="mt-3 space-y-4 text-sm leading-relaxed text-slate-600">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Target Account
            </p>
            <p className="mt-1 font-semibold text-slate-900">{account.email}</p>
            <code className="mt-0.5 inline-block text-xs text-slate-500">
              {account.clerkUserId}
            </code>
          </div>

          {isRevoke ? (
            <ul className="list-disc space-y-1.5 pl-5 text-slate-700">
              <li>Internal subscription testing authorization will be revoked.</li>
              <li>
                Effective access will immediately revert to the actual billing-managed subscription
                tier (<span className="font-semibold text-slate-900">{actualTierLabel}</span>).
              </li>
              <li>
                The stored testing tier will reset to{" "}
                <span className="font-semibold text-slate-900">Free</span>.
              </li>
            </ul>
          ) : (
            <ul className="list-disc space-y-1.5 pl-5 text-slate-700">
              <li>Internal subscription testing authorization will be disabled.</li>
              <li>
                Effective access will immediately revert to the actual billing-managed subscription
                tier (<span className="font-semibold text-slate-900">{actualTierLabel}</span>).
              </li>
              <li>
                The stored testing tier (
                <span className="font-semibold text-slate-900">{testingTierLabel}</span>) will be
                retained if testing is re-enabled later.
              </li>
            </ul>
          )}
        </div>

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            ref={cancelButtonRef}
            type="button"
            className="btn-secondary disabled:cursor-not-allowed disabled:opacity-60"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            Cancel
          </button>
          <button
            type="button"
            className={confirmButtonClass}
            onClick={onConfirm}
            disabled={isSubmitting}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
