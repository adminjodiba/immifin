import "server-only";

import { StripeCheckoutError, StripeSubscriptionChangeError } from "@/lib/stripe/errors";
import {
  INTERNAL_SUBSCRIPTION_TESTING_BILLING_BLOCK_MESSAGE,
  isInternalSubscriptionTestingActive,
} from "@/lib/subscription/internalSubscriptionTesting";
import type { ProfileWithRelations } from "@/lib/supabase/types";

/**
 * Enforces strict Stripe billing isolation for accounts with active internal
 * subscription testing authorization. Prevents checkout, subscription changes,
 * invoice previews, and billing portal mutations from executing against Stripe.
 */
export function assertStripeCheckoutAllowedForAccount(
  profileWithRelations: Pick<ProfileWithRelations, "profile" | "internalSubscriptionTestAccount">,
): void {
  if (isInternalSubscriptionTestingActive(profileWithRelations)) {
    throw new StripeCheckoutError(INTERNAL_SUBSCRIPTION_TESTING_BILLING_BLOCK_MESSAGE, 409);
  }
}

export function assertStripeSubscriptionMutationAllowedForAccount(
  profileWithRelations: Pick<ProfileWithRelations, "profile" | "internalSubscriptionTestAccount">,
): void {
  if (isInternalSubscriptionTestingActive(profileWithRelations)) {
    throw new StripeSubscriptionChangeError(
      INTERNAL_SUBSCRIPTION_TESTING_BILLING_BLOCK_MESSAGE,
      409,
    );
  }
}
