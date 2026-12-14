import "server-only";

import type Stripe from "stripe";
import type { ScheduledPlanChange } from "@/lib/billing/scheduled-plan-change";
import {
  mapScheduleToCustomerSafePlanChange,
  type SubscriptionScheduleSnapshot,
} from "@/lib/billing/scheduled-plan-change";
import { assertApprovedStripePriceId } from "@/lib/stripe/catalog";
import { getStripeClient } from "@/lib/stripe/server";
import { extractStripeId, stripeTimestampToIso } from "@/lib/stripe/stripe-ids";
import { getSubscriptionPeriodBounds } from "@/lib/stripe/subscription-period";
import { normalizeStripeSubscriptionStatus } from "@/lib/stripe/subscription-status";
import type { SubscriptionStatus } from "@/lib/supabase/types";

function extractPhasePriceId(phase: Stripe.SubscriptionSchedule.Phase): string | null {
  const item = phase.items?.[0];
  if (!item) {
    return null;
  }

  return extractStripeId(item.price as string | { id: string } | null | undefined);
}

function toScheduleSnapshot(
  schedule: Stripe.SubscriptionSchedule,
): SubscriptionScheduleSnapshot {
  return {
    status: schedule.status,
    currentPhase: schedule.current_phase
      ? {
          startDateUnix: schedule.current_phase.start_date ?? null,
          endDateUnix: schedule.current_phase.end_date ?? null,
        }
      : null,
    phases: (schedule.phases ?? []).map((phase) => ({
      startDateUnix: phase.start_date ?? null,
      priceId: extractPhasePriceId(phase),
    })),
  };
}

function lookupApprovedCatalogPrice(priceId: string) {
  try {
    const entry = assertApprovedStripePriceId(priceId);
    return { tier: entry.tier, interval: entry.interval };
  } catch {
    return null;
  }
}

function extractCurrentPriceId(subscription: Stripe.Subscription): string | null {
  const price = subscription.items?.data?.[0]?.price;
  return extractStripeId(price as string | { id: string } | null | undefined);
}

export type LiveScheduledBillingState = {
  scheduledPlanChange: ScheduledPlanChange | null;
  /** Live Stripe `cancel_at_period_end`; null when retrieve failed (use DB). */
  stripeCancelAtPeriodEnd: boolean | null;
  /** Live Stripe billing period start ISO; null when retrieve failed or unavailable. */
  stripeCurrentPeriodStart: string | null;
  /** Live Stripe billing period end ISO; null when retrieve failed or unavailable. */
  stripeCurrentPeriodEnd: string | null;
  /** Live raw Stripe subscription status; null when retrieve failed. */
  stripeStatus: string | null;
  /** Normalized IMMIFIN status derived from live Stripe status; null when retrieve failed. */
  normalizedStatus: SubscriptionStatus | null;
  /** Live Stripe `canceled_at` ISO; null when not canceled or retrieve failed. */
  stripeCanceledAt: string | null;
  /** True when the live Stripe subscription retrieve succeeded. */
  liveStripeAvailable: boolean;
};

export const EMPTY_LIVE_SCHEDULED_BILLING_STATE: LiveScheduledBillingState = {
  scheduledPlanChange: null,
  stripeCancelAtPeriodEnd: null,
  stripeCurrentPeriodStart: null,
  stripeCurrentPeriodEnd: null,
  stripeStatus: null,
  normalizedStatus: null,
  stripeCanceledAt: null,
  liveStripeAvailable: false,
};

/**
 * Pure mapper from a retrieved Stripe Subscription (+ optional resolved schedule)
 * into read-only live billing fields for Billing Center GET.
 */
export function extractLiveBillingStateFromStripeSubscription(
  subscription: Stripe.Subscription,
  scheduledPlanChange: ScheduledPlanChange | null = null,
): LiveScheduledBillingState {
  const { currentPeriodStart, currentPeriodEnd } = getSubscriptionPeriodBounds(subscription);
  const rawStatus = subscription.status ?? null;

  return {
    scheduledPlanChange,
    stripeCancelAtPeriodEnd: subscription.cancel_at_period_end ?? false,
    stripeCurrentPeriodStart: currentPeriodStart,
    stripeCurrentPeriodEnd: currentPeriodEnd,
    stripeStatus: rawStatus,
    normalizedStatus: rawStatus ? normalizeStripeSubscriptionStatus(rawStatus) : null,
    stripeCanceledAt: stripeTimestampToIso(subscription.canceled_at),
    liveStripeAvailable: true,
  };
}

/**
 * Read-only: resolve a customer-safe scheduled paid-plan change from Stripe.
 * Never creates, updates, cancels, or releases schedules.
 * Retrieve/list failures and unapproved prices return null (do not fail Billing GET).
 */
export async function resolveScheduledPlanChangeFromStripe(
  stripeSubscriptionId: string | null | undefined,
): Promise<ScheduledPlanChange | null> {
  const live = await resolveLiveScheduledBillingStateFromStripe(stripeSubscriptionId);
  return live.scheduledPlanChange;
}

/**
 * Read-only live Stripe billing fields for Billing Center GET.
 * One subscription retrieve; schedule retrieve only when attached.
 * Never writes to Supabase or mutates Stripe.
 */
export async function resolveLiveScheduledBillingStateFromStripe(
  stripeSubscriptionId: string | null | undefined,
): Promise<LiveScheduledBillingState> {
  const subscriptionId = stripeSubscriptionId?.trim() || "";
  if (!subscriptionId) {
    return { ...EMPTY_LIVE_SCHEDULED_BILLING_STATE };
  }

  try {
    const stripe = getStripeClient();
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    const scheduleId = extractStripeId(subscription.schedule);

    if (!scheduleId) {
      return extractLiveBillingStateFromStripeSubscription(subscription, null);
    }

    const schedule = await stripe.subscriptionSchedules.retrieve(scheduleId);
    const scheduledPlanChange = mapScheduleToCustomerSafePlanChange({
      schedule: toScheduleSnapshot(schedule),
      currentPriceId: extractCurrentPriceId(subscription),
      lookupCatalogPrice: lookupApprovedCatalogPrice,
    });

    return extractLiveBillingStateFromStripeSubscription(subscription, scheduledPlanChange);
  } catch (error: unknown) {
    console.error(
      "[stripe-schedule-read] unable to resolve live billing state:",
      error instanceof Error ? error.message : "unknown error",
    );
    return { ...EMPTY_LIVE_SCHEDULED_BILLING_STATE };
  }
}
