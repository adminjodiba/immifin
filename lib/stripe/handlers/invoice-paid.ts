import "server-only";

import type Stripe from "stripe";
import { extractStripeId } from "@/lib/stripe/stripe-ids";
import {
  retrieveStripeSubscription,
  synchronizeStripeSubscription,
} from "@/lib/stripe/subscription-sync";

type InvoiceSubscriptionCompat = Stripe.Invoice & {
  subscription?: string | { id: string } | null;
};

/**
 * Extracts the associated Stripe Subscription ID from an Invoice payload.
 *
 * Precedence (Stripe API 2026-06-24.dahlia and legacy compatibility):
 * 1. `invoice.parent.subscription_details.subscription` (authoritative in dahlia)
 * 2. Legacy top-level `invoice.subscription`
 * 3. First line item's `parent.subscription_item_details.subscription`
 *
 * Returns null for invoices unrelated to subscriptions.
 */
export function extractSubscriptionIdFromInvoice(invoice: Stripe.Invoice): string | null {
  const fromParent = extractStripeId(
    invoice.parent?.subscription_details?.subscription as
      | string
      | { id: string }
      | null
      | undefined,
  );
  if (fromParent) {
    return fromParent;
  }

  const legacySub = (invoice as InvoiceSubscriptionCompat).subscription;
  const fromLegacy = extractStripeId(legacySub);
  if (fromLegacy) {
    return fromLegacy;
  }

  const firstLine = invoice.lines?.data?.[0];
  const fromLineParent = extractStripeId(
    firstLine?.parent?.subscription_item_details?.subscription as
      | string
      | { id: string }
      | null
      | undefined,
  );
  if (fromLineParent) {
    return fromLineParent;
  }

  return null;
}

/**
 * Handles Stripe `invoice.paid` events by retrieving the canonical live subscription
 * and synchronizing billing period bounds and status into Supabase.
 *
 * Safely ignores one-off invoices unrelated to subscriptions.
 * Retrieving the live subscription prevents delayed invoice events from regressing
 * newer subscription state.
 */
export async function handleInvoicePaid(event: Stripe.Event): Promise<void> {
  const invoice = event.data.object as Stripe.Invoice;
  const subscriptionId = extractSubscriptionIdFromInvoice(invoice);

  if (!subscriptionId) {
    console.log("[stripe-webhook] invoice.paid ignored: not tied to a subscription");
    return;
  }

  const subscription = await retrieveStripeSubscription(subscriptionId);
  await synchronizeStripeSubscription(subscription);
}
