import type { SubscriptionTier } from "@/lib/subscription/tiers";
import type {
  InternalSubscriptionTestAccount,
  Profile,
} from "@/lib/supabase/types";

export const INTERNAL_SUBSCRIPTION_TEST_TIERS = ["free", "pro", "power"] as const;

export const INTERNAL_SUBSCRIPTION_TESTING_BILLING_BLOCK_MESSAGE =
  "Billing transactions are disabled while internal subscription testing is active for this account. Use Subscription Testing to switch tiers without Stripe billing, or disable testing authorization in Admin first.";

export function isValidInternalSubscriptionTestTier(
  value: unknown,
): value is SubscriptionTier {
  return value === "free" || value === "pro" || value === "power";
}

/**
 * Resolves the active internal testing tier ONLY when:
 * - An authorization record exists
 * - Its authorization_status is strictly "enabled"
 * - Its immutable clerk_user_id matches the authenticated profile's clerk_user_id
 * - Its profile_id matches the authenticated profile's id
 * - Its persisted testing_tier is one of "free" | "pro" | "power"
 *
 * Email is NEVER used for security authorization.
 */
export function resolveActiveInternalSubscriptionTestingTier(input: {
  profile: Pick<Profile, "id" | "clerk_user_id">;
  internalSubscriptionTestAccount?: InternalSubscriptionTestAccount | null;
}): SubscriptionTier | null {
  const account = input.internalSubscriptionTestAccount;
  if (!account) {
    return null;
  }

  if (account.authorization_status !== "enabled") {
    return null;
  }

  const profileClerkId = input.profile.clerk_user_id?.trim() ?? "";
  const accountClerkId = account.clerk_user_id?.trim() ?? "";
  if (!profileClerkId || profileClerkId !== accountClerkId) {
    return null;
  }

  if (account.profile_id !== input.profile.id) {
    return null;
  }

  if (!isValidInternalSubscriptionTestTier(account.testing_tier)) {
    return null;
  }

  return account.testing_tier;
}

export function isInternalSubscriptionTestingActive(input: {
  profile: Pick<Profile, "id" | "clerk_user_id">;
  internalSubscriptionTestAccount?: InternalSubscriptionTestAccount | null;
}): boolean {
  return resolveActiveInternalSubscriptionTestingTier(input) !== null;
}

export function isMissingInternalSubscriptionTestingSchemaError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? `${String((error as { code?: unknown }).code ?? "")} ${String((error as { message?: unknown }).message ?? "")}`
        : String(error ?? "");

  return /42P01|42883|PGRST202|PGRST205|does not exist|Could not find the (table|function)/i.test(
    message,
  );
}
