import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/requireUser";
import { canUseDevSubscriptionTools } from "@/lib/subscription/devSubscriptionAccess";
import { subscriptionTierToAppPlan } from "@/lib/subscription/plan";
import {
  resolveProfileSubscriptionEntitlement,
  resolveSubscriptionEntitlement,
} from "@/lib/subscription/resolveSubscriptionEntitlement";
import { isSubscriptionTier, type SubscriptionTier } from "@/lib/subscription/tiers";
import {
  EMPTY_LIVE_SCHEDULED_BILLING_STATE,
  resolveLiveScheduledBillingStateFromStripe,
} from "@/lib/stripe/scheduled-plan-change-read";
import { updateSubscriptionPlan } from "@/lib/supabase/profiles";

export const runtime = "nodejs";

type PatchBody = {
  plan?: unknown;
};

export async function GET() {
  try {
    const profileWithRelations = await requireUser();
    const subscription = profileWithRelations.subscription;
    const clerkUserId = profileWithRelations.profile.clerk_user_id;

    const entitlement = resolveProfileSubscriptionEntitlement(profileWithRelations);

    const hasPaidStripeSubscription = entitlement.developmentSimulationActive
      ? false
      : Boolean(subscription?.stripe_subscription_id?.trim());

    // Skip live Stripe subscription retrieval while internal subscription testing is active
    // so testing refreshes never initiate Stripe API traffic; DB-synced billing fields remain accurate.
    // Never writes to Supabase on GET.
    const liveScheduled =
      hasPaidStripeSubscription && !entitlement.internalSubscriptionTestingActive
        ? await resolveLiveScheduledBillingStateFromStripe(subscription?.stripe_subscription_id)
        : { ...EMPTY_LIVE_SCHEDULED_BILLING_STATE };
    const scheduledPlanChange = liveScheduled.scheduledPlanChange;
    const cancelAtPeriodEnd =
      liveScheduled.stripeCancelAtPeriodEnd ?? subscription?.cancel_at_period_end ?? false;
    const billingStatus = liveScheduled.normalizedStatus ?? subscription?.status ?? "inactive";
    const stripeStatus = liveScheduled.stripeStatus ?? subscription?.stripe_status ?? null;
    const currentPeriodStart =
      liveScheduled.stripeCurrentPeriodStart ?? subscription?.current_period_start ?? null;
    const currentPeriodEnd =
      liveScheduled.stripeCurrentPeriodEnd ?? subscription?.current_period_end ?? null;
    const canceledAt = liveScheduled.liveStripeAvailable
      ? liveScheduled.stripeCanceledAt
      : (subscription?.canceled_at ?? null);

    // Prevent stale local DB records from retaining paid actual/effective entitlements
    // when live Stripe already reports a terminal canceled subscription (read-only; no DB writes).
    const liveStripeTerminalCanceled =
      liveScheduled.liveStripeAvailable &&
      liveScheduled.stripeStatus?.trim().toLowerCase() === "canceled";
    const resolvedActualPlan = liveStripeTerminalCanceled ? "free" : entitlement.actualPlan;
    const resolvedActualTier = liveStripeTerminalCanceled ? "free" : entitlement.actualTier;
    const resolvedEffectivePlan =
      liveStripeTerminalCanceled &&
      !entitlement.internalSubscriptionTestingActive &&
      !entitlement.developmentSimulationActive
        ? "free"
        : entitlement.plan;
    const resolvedEffectiveTier =
      liveStripeTerminalCanceled &&
      !entitlement.internalSubscriptionTestingActive &&
      !entitlement.developmentSimulationActive
        ? "free"
        : entitlement.tier;

    // S7-BILLING-UX-008A & SUB-01-001: entitlement must not be served from a stale HTTP cache.
    return NextResponse.json(
      {
        tier: resolvedEffectiveTier,
        plan: resolvedEffectivePlan,
        actualTier: resolvedActualTier,
        actualPlan: resolvedActualPlan,
        internalSubscriptionTesting: {
          active: entitlement.internalSubscriptionTestingActive,
          authorized: entitlement.internalSubscriptionTestingActive,
          testingTier: entitlement.internalSubscriptionTestingTier,
        },
        // Boolean eligibility only — never expose configured test-user ID or reason.
        devSubscriptionMode: canUseDevSubscriptionTools(clerkUserId),
        billing: {
          status: billingStatus,
          stripeStatus,
          billingInterval: subscription?.billing_interval ?? null,
          currentPeriodStart,
          currentPeriodEnd,
          cancelAtPeriodEnd,
          canceledAt,
          lastSynchronizedAt: subscription?.last_synchronized_at ?? null,
          hasPaidStripeSubscription,
          scheduledPlanChange,
        },
      },
      {
        headers: {
          "Cache-Control": "private, no-store, max-age=0, must-revalidate",
        },
      },
    );
  } catch (error: unknown) {
    return authErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const profileWithRelations = await requireUser();
    const clerkUserId = profileWithRelations.profile.clerk_user_id;

    // Server authority: authenticated Clerk ID only — never trust body/query identity.
    if (!canUseDevSubscriptionTools(clerkUserId)) {
      throw new AuthError("Development subscription mode is not enabled.", 403);
    }
    const body = (await request.json()) as PatchBody;

    if (typeof body.plan !== "string") {
      throw new AuthError("Invalid plan. Use free, pro, or power.", 400);
    }

    const normalized = body.plan.trim().toLowerCase();

    if (!isSubscriptionTier(normalized)) {
      throw new AuthError("Invalid plan. Use free, pro, or power.", 400);
    }

    const appPlan = subscriptionTierToAppPlan(normalized as SubscriptionTier);
    const { profile, subscription } = await updateSubscriptionPlan(
      profileWithRelations.profile.id,
      appPlan,
    );

    const entitlement = resolveSubscriptionEntitlement({
      profile,
      subscription,
      clerkUserId,
      internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
    });

    return NextResponse.json({
      tier: entitlement.tier,
      plan: entitlement.plan,
      actualTier: entitlement.actualTier,
      actualPlan: entitlement.actualPlan,
      internalSubscriptionTesting: {
        active: entitlement.internalSubscriptionTestingActive,
        authorized: entitlement.internalSubscriptionTestingActive,
        testingTier: entitlement.internalSubscriptionTestingTier,
      },
      profile,
      subscription,
      devSubscriptionMode: canUseDevSubscriptionTools(clerkUserId),
    });
  } catch (error: unknown) {
    return authErrorResponse(error);
  }
}
