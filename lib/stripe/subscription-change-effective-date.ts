import { StripeSubscriptionChangeError } from "@/lib/stripe/errors";

/**
 * Maximum tolerated timestamp drift (ms) between the customer-confirmed
 * effective date and the live Stripe period end (handles second/millisecond rounding
 * while rejecting any billing-cycle shift).
 */
export const EFFECTIVE_DATE_MATCH_TOLERANCE_MS = 60_000;

export const STALE_EFFECTIVE_DATE_ERROR_MESSAGE =
  "Unable to confirm an active future billing period end from Stripe. Please refresh Billing Center and try again.";

export const CHANGED_EFFECTIVE_DATE_ERROR_MESSAGE =
  "Your billing period end date has changed since this confirmation opened. Please refresh Billing Center to review the updated effective date.";

/**
 * Server-side validation for scheduled subscription mutations (cancel_at_period_end,
 * scheduled_downgrade, scheduled_interval_change):
 *
 * 1. Rejects missing, invalid, or expired/past live Stripe effective dates BEFORE any Stripe mutation.
 * 2. When the client supplies `expectedEffectiveAt` (the date the customer confirmed in the modal),
 *    rejects execution if Stripe's live effective date materially differs.
 */
export function assertValidScheduledEffectiveDate(input: {
  liveEffectiveAt: string | null | undefined;
  expectedEffectiveAt?: string | null;
  nowMs?: number;
}): string {
  const nowMs = input.nowMs ?? Date.now();
  const liveRaw = input.liveEffectiveAt?.trim() ?? "";

  if (!liveRaw) {
    throw new StripeSubscriptionChangeError(STALE_EFFECTIVE_DATE_ERROR_MESSAGE, 409);
  }

  const liveMs = Date.parse(liveRaw);
  if (!Number.isFinite(liveMs) || liveMs <= nowMs) {
    throw new StripeSubscriptionChangeError(STALE_EFFECTIVE_DATE_ERROR_MESSAGE, 409);
  }

  const expectedRaw = input.expectedEffectiveAt?.trim() ?? "";
  if (expectedRaw) {
    const expectedMs = Date.parse(expectedRaw);
    if (!Number.isFinite(expectedMs) || expectedMs <= nowMs) {
      throw new StripeSubscriptionChangeError(CHANGED_EFFECTIVE_DATE_ERROR_MESSAGE, 409);
    }

    if (Math.abs(liveMs - expectedMs) > EFFECTIVE_DATE_MATCH_TOLERANCE_MS) {
      throw new StripeSubscriptionChangeError(CHANGED_EFFECTIVE_DATE_ERROR_MESSAGE, 409);
    }
  }

  return liveRaw;
}
