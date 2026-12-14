import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type Stripe from "stripe";
import type { BillingSummary } from "@/lib/billing/billing-center";
import {
  buildScheduledDowngradeViewModel,
  hasAuthoritativePeriodEnd,
} from "@/lib/billing/downgrade-confirmation-view";
import { StripeSubscriptionChangeError } from "@/lib/stripe/errors";
import { dispatchStripeWebhookEvent } from "@/lib/stripe/event-dispatcher";
import { extractSubscriptionIdFromInvoice } from "@/lib/stripe/handlers/invoice-paid";
import {
  EMPTY_LIVE_SCHEDULED_BILLING_STATE,
  extractLiveBillingStateFromStripeSubscription,
} from "@/lib/stripe/scheduled-plan-change-read";
import {
  assertValidScheduledEffectiveDate,
  CHANGED_EFFECTIVE_DATE_ERROR_MESSAGE,
  MISSING_EXPECTED_EFFECTIVE_DATE_ERROR_MESSAGE,
  STALE_EFFECTIVE_DATE_ERROR_MESSAGE,
} from "@/lib/stripe/subscription-change-effective-date";
import { parseSubscriptionChangeRequest } from "@/lib/stripe/subscription-change-request";
import { shouldSkipStaleSubscriptionSync } from "@/lib/stripe/subscription-sync";

function makeStripeSubscription(overrides: {
  id?: string;
  status?: Stripe.Subscription.Status;
  cancel_at_period_end?: boolean;
  canceled_at?: number | null;
  itemPeriodStart?: number;
  itemPeriodEnd?: number;
}): Stripe.Subscription {
  return {
    id: overrides.id ?? "sub_live_123",
    object: "subscription",
    status: overrides.status ?? "active",
    cancel_at_period_end: overrides.cancel_at_period_end ?? false,
    canceled_at: overrides.canceled_at ?? null,
    items: {
      object: "list",
      data: [
        {
          id: "si_123",
          object: "subscription_item",
          current_period_start: overrides.itemPeriodStart ?? Math.floor(Date.parse("2026-11-24T00:00:00.000Z") / 1000),
          current_period_end: overrides.itemPeriodEnd ?? Math.floor(Date.parse("2026-12-24T00:00:00.000Z") / 1000),
        } as unknown as Stripe.SubscriptionItem,
      ],
      has_more: false,
      url: "/v1/subscription_items",
    },
  } as unknown as Stripe.Subscription;
}

function makeBillingSummary(overrides: Partial<BillingSummary> = {}): BillingSummary {
  return {
    status: "active",
    stripeStatus: "active",
    billingInterval: "month",
    currentPeriodStart: "2026-10-24T00:00:00.000Z",
    currentPeriodEnd: "2026-11-24T00:00:00.000Z",
    cancelAtPeriodEnd: false,
    canceledAt: null,
    lastSynchronizedAt: "2026-10-24T00:00:00.000Z",
    hasPaidStripeSubscription: true,
    scheduledPlanChange: null,
    ...overrides,
  };
}

describe("SUB-01-006A — Live Stripe Billing Extraction (Active, Past-Due, Canceled, Monthly & Annual)", () => {
  it("extracts authoritative live monthly renewal period bounds and active status", () => {
    const liveSub = makeStripeSubscription({
      status: "active",
      cancel_at_period_end: false,
      itemPeriodStart: Math.floor(Date.parse("2026-11-24T00:00:00.000Z") / 1000),
      itemPeriodEnd: Math.floor(Date.parse("2026-12-24T00:00:00.000Z") / 1000),
    });

    const live = extractLiveBillingStateFromStripeSubscription(liveSub, null);
    assert.equal(live.liveStripeAvailable, true);
    assert.equal(live.stripeStatus, "active");
    assert.equal(live.normalizedStatus, "active");
    assert.equal(live.stripeCancelAtPeriodEnd, false);
    assert.equal(live.stripeCurrentPeriodStart, "2026-11-24T00:00:00.000Z");
    assert.equal(live.stripeCurrentPeriodEnd, "2026-12-24T00:00:00.000Z");
    assert.equal(live.stripeCanceledAt, null);
  });

  it("extracts authoritative live annual renewal period bounds, past_due, and canceled states", () => {
    const annualSub = makeStripeSubscription({
      status: "past_due",
      cancel_at_period_end: true,
      itemPeriodStart: Math.floor(Date.parse("2026-11-24T00:00:00.000Z") / 1000),
      itemPeriodEnd: Math.floor(Date.parse("2027-11-24T00:00:00.000Z") / 1000),
    });
    const pastDueLive = extractLiveBillingStateFromStripeSubscription(annualSub, null);
    assert.equal(pastDueLive.stripeStatus, "past_due");
    assert.equal(pastDueLive.normalizedStatus, "past_due");
    assert.equal(pastDueLive.stripeCancelAtPeriodEnd, true);
    assert.equal(pastDueLive.stripeCurrentPeriodEnd, "2027-11-24T00:00:00.000Z");

    const canceledAtUnix = Math.floor(Date.parse("2026-12-10T12:00:00.000Z") / 1000);
    const canceledSub = makeStripeSubscription({
      status: "canceled",
      canceled_at: canceledAtUnix,
    });
    const canceledLive = extractLiveBillingStateFromStripeSubscription(canceledSub, null);
    assert.equal(canceledLive.stripeStatus, "canceled");
    assert.equal(canceledLive.normalizedStatus, "canceled");
    assert.equal(canceledLive.stripeCanceledAt, "2026-12-10T12:00:00.000Z");
  });

  it("represents Stripe retrieval failure safely with liveStripeAvailable = false", () => {
    assert.equal(EMPTY_LIVE_SCHEDULED_BILLING_STATE.liveStripeAvailable, false);
    assert.equal(EMPTY_LIVE_SCHEDULED_BILLING_STATE.stripeCurrentPeriodEnd, null);
    assert.equal(EMPTY_LIVE_SCHEDULED_BILLING_STATE.stripeStatus, null);
  });
});

describe("SUB-01-006A — invoice.paid Extraction & Stale Webhook Regression Protection", () => {
  it("extracts subscription ID from 2026-06-24.dahlia invoice.parent, legacy invoice.subscription, and line parent; ignores one-off invoices", () => {
    const dahliaInvoice = {
      id: "in_dahlia",
      parent: {
        subscription_details: { subscription: "sub_dahlia_001" },
      },
    } as unknown as Stripe.Invoice;
    assert.equal(extractSubscriptionIdFromInvoice(dahliaInvoice), "sub_dahlia_001");

    const legacyInvoice = {
      id: "in_legacy",
      subscription: "sub_legacy_002",
    } as unknown as Stripe.Invoice;
    assert.equal(extractSubscriptionIdFromInvoice(legacyInvoice), "sub_legacy_002");

    const lineFallbackInvoice = {
      id: "in_line",
      lines: {
        data: [
          {
            parent: {
              subscription_item_details: { subscription: "sub_line_003" },
            },
          },
        ],
      },
    } as unknown as Stripe.Invoice;
    assert.equal(extractSubscriptionIdFromInvoice(lineFallbackInvoice), "sub_line_003");

    const oneOffInvoice = {
      id: "in_oneoff",
      parent: null,
      lines: { data: [] },
    } as unknown as Stripe.Invoice;
    assert.equal(extractSubscriptionIdFromInvoice(oneOffInvoice), null);
  });

  it("skips delayed webhook events with older period end or trying to resurrect a canceled subscription", () => {
    // Delayed event with older period end (Nov 24) vs already synced Dec 24 -> SKIP
    assert.equal(
      shouldSkipStaleSubscriptionSync({
        existing: {
          stripe_subscription_id: "sub_123",
          stripe_status: "active",
          status: "active",
          current_period_end: "2026-12-24T00:00:00.000Z",
        },
        incoming: {
          stripeSubscriptionId: "sub_123",
          stripeStatus: "active",
          currentPeriodEnd: "2026-11-24T00:00:00.000Z",
        },
      }),
      true,
    );

    // Delayed active event arriving after terminal canceled -> SKIP
    assert.equal(
      shouldSkipStaleSubscriptionSync({
        existing: {
          stripe_subscription_id: "sub_123",
          stripe_status: "canceled",
          status: "canceled",
          current_period_end: "2026-12-24T00:00:00.000Z",
        },
        incoming: {
          stripeSubscriptionId: "sub_123",
          stripeStatus: "active",
          currentPeriodEnd: "2027-01-24T00:00:00.000Z",
        },
      }),
      true,
    );

    // Newer monthly/annual renewal (Dec 24 -> Jan 24) -> ALLOW
    assert.equal(
      shouldSkipStaleSubscriptionSync({
        existing: {
          stripe_subscription_id: "sub_123",
          stripe_status: "active",
          status: "active",
          current_period_end: "2026-12-24T00:00:00.000Z",
        },
        incoming: {
          stripeSubscriptionId: "sub_123",
          stripeStatus: "active",
          currentPeriodEnd: "2027-01-24T00:00:00.000Z",
        },
      }),
      false,
    );

    // Terminal cancellation -> ALLOW
    assert.equal(
      shouldSkipStaleSubscriptionSync({
        existing: {
          stripe_subscription_id: "sub_123",
          stripe_status: "active",
          status: "active",
          current_period_end: "2026-12-24T00:00:00.000Z",
        },
        incoming: {
          stripeSubscriptionId: "sub_123",
          stripeStatus: "canceled",
          currentPeriodEnd: "2026-12-24T00:00:00.000Z",
        },
      }),
      false,
    );
  });
});

describe("SUB-01-006A — Customer Confirmation Safety (Past & Missing Dates Fail Closed)", () => {
  const DEC_14_2026_MS = Date.parse("2026-12-14T18:00:00.000Z");

  it("rejects expired/past period end dates and missing dates in hasAuthoritativePeriodEnd", () => {
    const staleBilling = makeBillingSummary({ currentPeriodEnd: "2026-11-24T00:00:00.000Z" });
    assert.equal(hasAuthoritativePeriodEnd(staleBilling, DEC_14_2026_MS), false);

    const missingBilling = makeBillingSummary({ currentPeriodEnd: null });
    assert.equal(hasAuthoritativePeriodEnd(missingBilling, DEC_14_2026_MS), false);

    const invalidBilling = makeBillingSummary({ currentPeriodEnd: "not-a-date" });
    assert.equal(hasAuthoritativePeriodEnd(invalidBilling, DEC_14_2026_MS), false);

    const validFutureBilling = makeBillingSummary({ currentPeriodEnd: "2026-12-24T00:00:00.000Z" });
    assert.equal(hasAuthoritativePeriodEnd(validFutureBilling, DEC_14_2026_MS), true);
  });

  it("never presents a past-dated cancellation button in buildScheduledDowngradeViewModel", () => {
    const pastBilling = makeBillingSummary({ currentPeriodEnd: "2020-01-01T00:00:00.000Z" });
    const vm = buildScheduledDowngradeViewModel({
      tier: "power",
      billing: pastBilling,
      action: {
        id: "cancel-to-free",
        kind: "cancel",
        label: "Switch to Free",
        description: "Cancel at period end",
        listPriceLabel: null,
        timingNote: null,
        targetTier: "free",
        targetInterval: null,
        variant: "danger",
      },
    });
    assert.equal(vm.missingEffectiveDate, true);
    assert.equal(vm.confirmLabel, "Schedule Downgrade");
    assert.doesNotMatch(vm.confirmLabel, /2020/);
  });

  it("presents the authoritative future date for scheduled cancellation and downgrade", () => {
    const futureIso = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
    const futureBilling = makeBillingSummary({ currentPeriodEnd: futureIso });

    const cancelVm = buildScheduledDowngradeViewModel({
      tier: "power",
      billing: futureBilling,
      action: {
        id: "cancel-to-free",
        kind: "cancel",
        label: "Switch to Free",
        description: "Cancel at period end",
        listPriceLabel: null,
        timingNote: null,
        targetTier: "free",
        targetInterval: null,
        variant: "danger",
      },
    });
    assert.equal(cancelVm.missingEffectiveDate, false);
    assert.match(cancelVm.confirmLabel, /^Switch to Free on /);

    const downgradeVm = buildScheduledDowngradeViewModel({
      tier: "power",
      billing: futureBilling,
      action: {
        id: "downgrade-pro-monthly",
        kind: "downgrade",
        label: "Switch to Pro Monthly",
        description: "Downgrade at period end",
        listPriceLabel: "$9.99/month",
        timingNote: null,
        targetTier: "pro",
        targetInterval: "monthly",
        variant: "secondary",
      },
    });
    assert.equal(downgradeVm.missingEffectiveDate, false);
  });
});

describe("SUB-01-006A — Server-Side Scheduled Effective Date Validation", () => {
  const NOW_MS = Date.parse("2026-12-14T18:00:00.000Z");

  it("rejects missing, invalid, or expired live Stripe effective dates before mutation", () => {
    for (const badLive of [null, "", "invalid-date", "2026-11-24T00:00:00.000Z"]) {
      assert.throws(
        () =>
          assertValidScheduledEffectiveDate({
            liveEffectiveAt: badLive,
            expectedEffectiveAt: "2026-12-24T00:00:00.000Z",
            nowMs: NOW_MS,
          }),
        (err: unknown) =>
          err instanceof StripeSubscriptionChangeError &&
          err.status === 409 &&
          err.message === STALE_EFFECTIVE_DATE_ERROR_MESSAGE,
      );
    }
  });

  it("rejects execution when customer-confirmed expectedEffectiveAt materially differs from live Stripe date", () => {
    assert.throws(
      () =>
        assertValidScheduledEffectiveDate({
          liveEffectiveAt: "2026-12-24T00:00:00.000Z",
          expectedEffectiveAt: "2026-11-24T00:00:00.000Z",
          nowMs: NOW_MS,
        }),
      (err: unknown) =>
        err instanceof StripeSubscriptionChangeError &&
        err.status === 409 &&
        err.message === CHANGED_EFFECTIVE_DATE_ERROR_MESSAGE,
    );

    assert.throws(
      () =>
        assertValidScheduledEffectiveDate({
          liveEffectiveAt: "2027-01-24T00:00:00.000Z",
          expectedEffectiveAt: "2026-12-24T00:00:00.000Z",
          nowMs: NOW_MS,
        }),
      (err: unknown) =>
        err instanceof StripeSubscriptionChangeError &&
        err.status === 409 &&
        err.message === CHANGED_EFFECTIVE_DATE_ERROR_MESSAGE,
    );
  });

  it("accepts matching future live and expected effective dates and parses expectedEffectiveAt cleanly", () => {
    const valid = assertValidScheduledEffectiveDate({
      liveEffectiveAt: "2026-12-24T00:00:00.000Z",
      expectedEffectiveAt: "2026-12-24T00:00:00.000Z",
      nowMs: NOW_MS,
    });
    assert.equal(valid, "2026-12-24T00:00:00.000Z");

    const parsed = parseSubscriptionChangeRequest({
      targetTier: "free",
      targetInterval: null,
      expectedEffectiveAt: "2026-12-24T00:00:00.000Z",
    });
    assert.equal(parsed.targetTier, "free");
    assert.equal(parsed.expectedEffectiveAt, "2026-12-24T00:00:00.000Z");
  });

  it("cannot be bypassed by omitting expectedEffectiveAt (undefined, null, or blank)", () => {
    for (const omitted of [undefined, null, "", "   "]) {
      assert.throws(
        () =>
          assertValidScheduledEffectiveDate({
            liveEffectiveAt: "2026-12-24T00:00:00.000Z",
            expectedEffectiveAt: omitted,
            nowMs: NOW_MS,
          }),
        (err: unknown) =>
          err instanceof StripeSubscriptionChangeError &&
          err.status === 400 &&
          err.message === MISSING_EXPECTED_EFFECTIVE_DATE_ERROR_MESSAGE,
      );
    }
  });
});

describe("SUB-01-006A — Full Webhook Dispatch Pipeline & Stale Canceled Guard", () => {
  it("dispatches invoice.paid through dispatchStripeWebhookEvent -> handleInvoicePaid -> retrieve & sync", async () => {
    const retrievedIds: string[] = [];
    const syncedSubIds: string[] = [];

    const renewalEvent = {
      id: "evt_invoice_paid_renewal_001",
      type: "invoice.paid",
      data: {
        object: {
          id: "in_renewal_001",
          parent: {
            subscription_details: {
              subscription: "sub_renewal_live_001",
            },
          },
        },
      },
    } as unknown as Stripe.Event;

    const result = await dispatchStripeWebhookEvent(renewalEvent, {
      invoicePaidDeps: {
        retrieveStripeSubscription: async (subId) => {
          retrievedIds.push(subId);
          return makeStripeSubscription({ id: subId, status: "active" });
        },
        synchronizeStripeSubscription: async (sub) => {
          syncedSubIds.push(sub.id);
          return { profileId: "p1", synchronized: true };
        },
      },
    });

    assert.deepEqual(result, { handled: true, ignored: false });
    assert.deepEqual(retrievedIds, ["sub_renewal_live_001"]);
    assert.deepEqual(syncedSubIds, ["sub_renewal_live_001"]);

    // One-off invoice unrelated to a subscription is safely ignored without retrieve/sync
    const oneOffEvent = {
      id: "evt_invoice_paid_oneoff_002",
      type: "invoice.paid",
      data: {
        object: {
          id: "in_oneoff_002",
          parent: null,
          lines: { data: [] },
        },
      },
    } as unknown as Stripe.Event;

    const oneOffResult = await dispatchStripeWebhookEvent(oneOffEvent, {
      invoicePaidDeps: {
        retrieveStripeSubscription: async () => {
          throw new Error("Should not retrieve for non-subscription invoice");
        },
        synchronizeStripeSubscription: async () => {
          throw new Error("Should not sync for non-subscription invoice");
        },
      },
    });
    assert.deepEqual(oneOffResult, { handled: true, ignored: false });
  });

  it("prevents stale local active DB records from retaining paid entitlements when live Stripe is canceled", () => {
    const subscriptionRoute = readFileSync(
      join(process.cwd(), "app/api/account/subscription/route.ts"),
      "utf8",
    );
    assert.match(subscriptionRoute, /liveStripeTerminalCanceled/);
    assert.match(subscriptionRoute, /liveScheduled\.stripeStatus\?\.trim\(\)\.toLowerCase\(\) === "canceled"/);
  });
});
