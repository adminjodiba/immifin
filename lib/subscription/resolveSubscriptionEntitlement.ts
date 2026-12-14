import "server-only";

import {
  getEffectivePlan,
  resolveEntitlementPlan,
} from "@/lib/account/plan";
import { canUseDevSubscriptionTools } from "@/lib/subscription/devSubscriptionAccess";
import { resolveActiveInternalSubscriptionTestingTier } from "@/lib/subscription/internalSubscriptionTesting";
import {
  appPlanToSubscriptionTier,
  subscriptionTierToAppPlan,
} from "@/lib/subscription/plan";
import type { SubscriptionTier } from "@/lib/subscription/tiers";
import type {
  AppPlan,
  InternalSubscriptionTestAccount,
  Profile,
  ProfileWithRelations,
  Subscription,
} from "@/lib/supabase/types";

export type SubscriptionEntitlement = {
  /** Effective application plan used for entitlement enforcement. */
  plan: AppPlan;
  /** Effective application tier used for entitlement enforcement. */
  tier: SubscriptionTier;
  /** Actual billing-managed plan from Stripe/subscription records. */
  actualPlan: AppPlan;
  /** Actual billing-managed tier from Stripe/subscription records. */
  actualTier: SubscriptionTier;
  /** True when authorized Dev Subscription Mode uses stored simulated plan. */
  developmentSimulationActive: boolean;
  /** True when an authorized, enabled internal subscription test override is active. */
  internalSubscriptionTestingActive: boolean;
  /** Persisted testing tier when internal subscription testing is active; otherwise null. */
  internalSubscriptionTestingTier: SubscriptionTier | null;
};

/**
 * Authenticated entitlement authority.
 *
 * Resolution priority:
 * 1. Valid, active, and authorized internal subscription testing tier (overrides
 *    actual billing-managed subscription in both directions without touching Stripe).
 * 2. Authorized Dev Subscription Mode test user (non-production only).
 * 3. Existing actual billing-managed subscription resolution (`getEffectivePlan`).
 *
 * Keep `lib/account/plan.ts` free of Clerk/env checks.
 */
export function resolveSubscriptionEntitlement(input: {
  profile: Profile;
  subscription: Subscription | null;
  clerkUserId: string | null | undefined;
  internalSubscriptionTestAccount?: InternalSubscriptionTestAccount | null;
}): SubscriptionEntitlement {
  const actualPlan = getEffectivePlan(input.profile, input.subscription);
  const actualTier = appPlanToSubscriptionTier(actualPlan);

  const activeTestingTier = resolveActiveInternalSubscriptionTestingTier({
    profile: input.profile,
    internalSubscriptionTestAccount: input.internalSubscriptionTestAccount,
  });

  if (activeTestingTier !== null) {
    return {
      plan: subscriptionTierToAppPlan(activeTestingTier),
      tier: activeTestingTier,
      actualPlan,
      actualTier,
      developmentSimulationActive: false,
      internalSubscriptionTestingActive: true,
      internalSubscriptionTestingTier: activeTestingTier,
    };
  }

  const developmentSimulationActive = canUseDevSubscriptionTools(input.clerkUserId);
  const plan = resolveEntitlementPlan({
    profile: input.profile,
    subscription: input.subscription,
    developmentSimulationActive,
  });

  return {
    plan,
    tier: appPlanToSubscriptionTier(plan),
    actualPlan,
    actualTier,
    developmentSimulationActive,
    internalSubscriptionTestingActive: false,
    internalSubscriptionTestingTier: null,
  };
}

/**
 * Preferred helper for server callers holding `ProfileWithRelations` so the
 * loaded `internalSubscriptionTestAccount` is always included.
 */
export function resolveProfileSubscriptionEntitlement(
  profileWithRelations: ProfileWithRelations,
): SubscriptionEntitlement {
  return resolveSubscriptionEntitlement({
    profile: profileWithRelations.profile,
    subscription: profileWithRelations.subscription,
    clerkUserId: profileWithRelations.profile.clerk_user_id,
    internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
  });
}

/** Re-export for callers that only need the production-safe actual billing path. */
export { getEffectivePlan };
