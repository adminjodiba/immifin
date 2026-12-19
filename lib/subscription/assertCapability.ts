import { AuthError } from "@/lib/auth/errors";
import { hasCapability, type SubscriptionCapability } from "@/lib/subscription/capabilities";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";
import type { ProfileWithRelations } from "@/lib/supabase/types";

const CAPABILITY_DENIED_MESSAGES: Record<SubscriptionCapability, string> = {
  accessPersonalDashboard: "Immigration Dashboard requires Pro.",
  accessSaveImmigrationProfile: "Saving your immigration profile requires Pro.",
  accessPriorityDateTracking: "Priority date tracking requires Pro.",
  accessAI: "AI features require Power.",
  accessMultipleProfiles: "Multiple profiles require Power.",
  accessEmailAlerts: "Email alerts require Pro.",
  accessNotifications: "Notification preferences require Pro.",
  accessVisaHistory: "Visa Bulletin History requires Pro.",
  accessMovementTracker: "Movement Tracker requires Pro.",
  accessAutoCalculatorPopulation: "Calculator autofill requires Pro.",
  accessFavorites: "Favorites are available in Pro.",
  accessFinanceTakeHomePayDetails: "Detailed Take-Home Pay inputs require Pro.",
  accessFinanceTakeHomePayScenarioPlanning: "Take-Home Pay scenario planning requires Pro.",
  accessFinanceStateLocalTaxPrecision: "ZIP-level lookup, historical trends, and saved locations require Pro.",
  accessFinanceStateLocalTaxComparison: "Two-location State & Local Tax comparison requires Pro.",
  accessFinanceSalaryLocationDetails:
    "Spouse income, household customization, county/ZIP precision, housing modes, and detailed expenses require Pro.",
  accessFinanceSalaryLocationScenarios: "Saved Salary & Location comparison scenarios require Pro.",
};

/**
 * Asserts the user has a capability.
 * Uses authenticated Dev-aware entitlement when Development Subscription Mode applies.
 */
export function assertCapability(
  profileWithRelations: ProfileWithRelations,
  capability: SubscriptionCapability,
): void {
  const { tier } = resolveSubscriptionEntitlement({
    profile: profileWithRelations.profile,
    subscription: profileWithRelations.subscription,
    clerkUserId: profileWithRelations.profile.clerk_user_id,
    internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
  });

  if (!hasCapability(tier, capability)) {
    throw new AuthError(CAPABILITY_DENIED_MESSAGES[capability], 403);
  }
}
