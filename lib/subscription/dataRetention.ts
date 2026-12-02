import { savedScenarioLimit } from "@/lib/finance/savedScenarios";
import type { SubscriptionTier } from "@/lib/subscription/tiers";

/**
 * Subscription downgrade / cancellation data policy.
 *
 * When a user moves to a lower plan (Power -> Pro or Paid -> Free), capability
 * and quota gates update at the server level, while persisted user data is
 * retained in the database (never deleted or archived) so it automatically
 * becomes accessible again upon upgrade.
 *
 * Never delete or archive on downgrade:
 * - Saved Finance scenarios (calculator_saved_scenarios)
 * - Favorites (immigration_profiles.preferences.favorites)
 * - Notification preferences
 * - Immigration profile fields (category, country, priority date, etc.)
 * - Contact phone number
 */

export const SUBSCRIPTION_DATA_RETENTION_NOTE =
  "Profile data, favorites, and saved scenarios are preserved when a plan changes. Only feature access and accessible scenario quotas are gated by tier.";

const TIER_LABELS: Readonly<Record<SubscriptionTier, string>> = {
  free: "Free",
  pro: "Pro",
  power: "Power",
};

/**
 * Returns the customer-facing saved-scenario downgrade disclaimer whenever a plan
 * change reduces the accessible saved-scenario quota (Power 20 -> Pro 5, Power 20 -> Free 0,
 * or Pro 5 -> Free 0). Returns null for upgrades or same-tier interval changes.
 */
export function getSavedScenarioDowngradeDisclaimer(
  currentTier: SubscriptionTier,
  targetTier: SubscriptionTier,
): string | null {
  const currentLimit = savedScenarioLimit(currentTier);
  const targetLimit = savedScenarioLimit(targetTier);
  if (targetLimit >= currentLimit) {
    return null;
  }

  const currentLabel = TIER_LABELS[currentTier];
  const targetLabel = TIER_LABELS[targetTier];

  if (targetLimit === 0) {
    return `Saved scenarios: Downgrading from ${currentLabel} to ${targetLabel} reduces accessible saved scenarios from ${currentLimit} to 0. All saved scenarios remain retained in your account (none are deleted or archived) and automatically become accessible again if you upgrade. Scenarios are ordered by most recently updated, so you can update your preferred scenarios before downgrading.`;
  }

  return `Saved scenarios: Downgrading from ${currentLabel} to ${targetLabel} reduces accessible saved scenarios from ${currentLimit} to ${targetLimit}. All saved scenarios remain retained in your account (none are deleted or archived). Your ${targetLimit} most recently updated scenarios will remain accessible, and upgrading again automatically restores access to retained scenarios. Before downgrading, you can update your preferred scenarios so they stay at the top of your list.`;
}
