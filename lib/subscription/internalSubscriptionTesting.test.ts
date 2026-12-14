import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { AuthError } from "@/lib/auth/errors";
import {
  applySavedScenarioQuota,
  savedScenarioLimit,
  type SavedScenario,
} from "@/lib/finance/savedScenarios";
import { isMutatingSupabaseRpc } from "@/lib/platform/writeFreeze";
import { StripeCheckoutError, StripeSubscriptionChangeError } from "@/lib/stripe/errors";
import { assertCapability } from "@/lib/subscription/assertCapability";
import {
  assertStripeCheckoutAllowedForAccount,
  assertStripeSubscriptionMutationAllowedForAccount,
} from "@/lib/subscription/billingIsolation";
import { CAPABILITY } from "@/lib/subscription/capabilities";
import {
  isInternalSubscriptionTestingActive,
  resolveActiveInternalSubscriptionTestingTier,
} from "@/lib/subscription/internalSubscriptionTesting";
import {
  resolveProfileSubscriptionEntitlement,
  resolveSubscriptionEntitlement,
} from "@/lib/subscription/resolveSubscriptionEntitlement";
import type {
  AppPlan,
  InternalSubscriptionTestAccount,
  Profile,
  ProfileWithRelations,
  Subscription,
} from "@/lib/supabase/types";

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    clerk_user_id: "user_internal_tester_001",
    email: "tester@example.com",
    role: "user",
    plan: "free",
    display_name: "Internal Tester",
    avatar_url: null,
    phone_number: "+15550101234",
    status: "active",
    role_updated_at: null,
    role_updated_by_clerk_user_id: null,
    last_seen_at: null,
    last_login_at: null,
    clerk_synced_at: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeSubscription(plan: AppPlan, overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    profile_id: "11111111-1111-4111-8111-111111111111",
    plan,
    status: plan === "free" ? "inactive" : "active",
    stripe_customer_id: plan === "free" ? null : "cus_test_123",
    stripe_subscription_id: plan === "free" ? null : "sub_test_123",
    stripe_price_id: plan === "free" ? null : "price_test_123",
    billing_interval: plan === "free" ? null : "month",
    stripe_status: plan === "free" ? null : "active",
    cancel_at_period_end: false,
    canceled_at: null,
    current_period_start: "2026-12-01T00:00:00.000Z",
    current_period_end: "2027-01-01T00:00:00.000Z",
    last_synchronized_at: "2026-12-01T00:00:00.000Z",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeTestAccount(
  overrides: Partial<InternalSubscriptionTestAccount> = {},
): InternalSubscriptionTestAccount {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    profile_id: "11111111-1111-4111-8111-111111111111",
    clerk_user_id: "user_internal_tester_001",
    authorization_status: "enabled",
    testing_tier: "free",
    authorized_by_profile_id: "99999999-9999-4999-8999-999999999999",
    authorized_by_clerk_user_id: "user_admin_001",
    authorized_at: "2026-12-13T00:00:00.000Z",
    status_updated_by_profile_id: "99999999-9999-4999-8999-999999999999",
    status_updated_by_clerk_user_id: "user_admin_001",
    status_updated_at: "2026-12-13T00:00:00.000Z",
    tier_updated_by_profile_id: null,
    tier_updated_by_clerk_user_id: null,
    tier_updated_at: null,
    created_at: "2026-12-13T00:00:00.000Z",
    updated_at: "2026-12-13T00:00:00.000Z",
    ...overrides,
  };
}

function makeProfileWithRelations(input: {
  actualPlan: AppPlan;
  testAccount?: InternalSubscriptionTestAccount | null;
  profileOverrides?: Partial<Profile>;
}): ProfileWithRelations {
  const profile = makeProfile({ plan: input.actualPlan, ...input.profileOverrides });
  const subscription = makeSubscription(input.actualPlan, { profile_id: profile.id });
  return {
    profile,
    immigrationProfile: null,
    subscription,
    internalSubscriptionTestAccount: input.testAccount ?? null,
  };
}

describe("SUB-01-001 — Internal Subscription Testing Resolution & Security", () => {
  it("overrides actual Power downward to Free and Pro while preserving actual billing tier", () => {
    const powerAsFree = makeProfileWithRelations({
      actualPlan: "power",
      testAccount: makeTestAccount({ authorization_status: "enabled", testing_tier: "free" }),
    });
    const resFree = resolveProfileSubscriptionEntitlement(powerAsFree);
    assert.equal(resFree.tier, "free");
    assert.equal(resFree.plan, "free");
    assert.equal(resFree.actualTier, "power");
    assert.equal(resFree.actualPlan, "power");
    assert.equal(resFree.internalSubscriptionTestingActive, true);
    assert.equal(resFree.internalSubscriptionTestingTier, "free");

    const powerAsPro = makeProfileWithRelations({
      actualPlan: "power",
      testAccount: makeTestAccount({ authorization_status: "enabled", testing_tier: "pro" }),
    });
    const resPro = resolveProfileSubscriptionEntitlement(powerAsPro);
    assert.equal(resPro.tier, "pro");
    assert.equal(resPro.plan, "pro");
    assert.equal(resPro.actualTier, "power");
    assert.equal(resPro.internalSubscriptionTestingActive, true);
    assert.equal(resPro.internalSubscriptionTestingTier, "pro");
  });

  it("overrides actual Free upward to Pro and Power while preserving actual billing tier", () => {
    const freeAsPro = makeProfileWithRelations({
      actualPlan: "free",
      testAccount: makeTestAccount({ authorization_status: "enabled", testing_tier: "pro" }),
    });
    const resPro = resolveProfileSubscriptionEntitlement(freeAsPro);
    assert.equal(resPro.tier, "pro");
    assert.equal(resPro.actualTier, "free");
    assert.equal(resPro.internalSubscriptionTestingActive, true);

    const freeAsPower = makeProfileWithRelations({
      actualPlan: "free",
      testAccount: makeTestAccount({ authorization_status: "enabled", testing_tier: "power" }),
    });
    const resPower = resolveProfileSubscriptionEntitlement(freeAsPower);
    assert.equal(resPower.tier, "power");
    assert.equal(resPower.actualTier, "free");
    assert.equal(resPower.internalSubscriptionTestingActive, true);
  });

  it("immediately reverts to actual subscription when authorization is disabled or revoked", () => {
    const disabledAccount = makeProfileWithRelations({
      actualPlan: "power",
      testAccount: makeTestAccount({ authorization_status: "disabled", testing_tier: "free" }),
    });
    const resDisabled = resolveProfileSubscriptionEntitlement(disabledAccount);
    assert.equal(resDisabled.tier, "power");
    assert.equal(resDisabled.actualTier, "power");
    assert.equal(resDisabled.internalSubscriptionTestingActive, false);
    assert.equal(resDisabled.internalSubscriptionTestingTier, null);

    const revokedAccount = makeProfileWithRelations({
      actualPlan: "free",
      testAccount: makeTestAccount({ authorization_status: "revoked", testing_tier: "power" }),
    });
    const resRevoked = resolveProfileSubscriptionEntitlement(revokedAccount);
    assert.equal(resRevoked.tier, "free");
    assert.equal(resRevoked.actualTier, "free");
    assert.equal(resRevoked.internalSubscriptionTestingActive, false);
  });

  it("fails closed when immutable clerk_user_id or profile_id does not match", () => {
    const profile = makeProfile({ plan: "free", clerk_user_id: "user_real_user" });
    const spoofedClerkAccount = makeTestAccount({
      profile_id: profile.id,
      clerk_user_id: "user_different_clerk_id",
      authorization_status: "enabled",
      testing_tier: "power",
    });

    assert.equal(
      resolveActiveInternalSubscriptionTestingTier({
        profile,
        internalSubscriptionTestAccount: spoofedClerkAccount,
      }),
      null,
    );

    const entitlement = resolveSubscriptionEntitlement({
      profile,
      subscription: makeSubscription("free", { profile_id: profile.id }),
      clerkUserId: profile.clerk_user_id,
      internalSubscriptionTestAccount: spoofedClerkAccount,
    });
    assert.equal(entitlement.tier, "free");
    assert.equal(entitlement.internalSubscriptionTestingActive, false);

    const spoofedProfileAccount = makeTestAccount({
      profile_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      clerk_user_id: profile.clerk_user_id,
      authorization_status: "enabled",
      testing_tier: "power",
    });
    assert.equal(
      isInternalSubscriptionTestingActive({
        profile,
        internalSubscriptionTestAccount: spoofedProfileAccount,
      }),
      false,
    );
  });

  it("leaves normal customer subscription resolution unchanged", () => {
    const normalPower = makeProfileWithRelations({ actualPlan: "power", testAccount: null });
    const res = resolveProfileSubscriptionEntitlement(normalPower);
    assert.equal(res.tier, "power");
    assert.equal(res.actualTier, "power");
    assert.equal(res.internalSubscriptionTestingActive, false);
  });
});

describe("SUB-01-001 — Immigration & Finance Capability Enforcement", () => {
  it("enforces Free restrictions when actual Power account tests Free", () => {
    const powerAsFree = makeProfileWithRelations({
      actualPlan: "power",
      testAccount: makeTestAccount({ authorization_status: "enabled", testing_tier: "free" }),
    });

    for (const cap of [
      CAPABILITY.personalDashboard,
      CAPABILITY.visaHistory,
      CAPABILITY.movementTracker,
      CAPABILITY.financeTakeHomePayDetails,
      CAPABILITY.financeTakeHomePayScenarioPlanning,
      CAPABILITY.ai,
    ]) {
      assert.throws(
        () => assertCapability(powerAsFree, cap),
        (err: unknown) => err instanceof AuthError && err.status === 403,
        `Expected 403 for capability ${cap} when testing Free`,
      );
    }
  });

  it("enforces Pro entitlements (and blocks Power) when actual Free account tests Pro", () => {
    const freeAsPro = makeProfileWithRelations({
      actualPlan: "free",
      testAccount: makeTestAccount({ authorization_status: "enabled", testing_tier: "pro" }),
    });

    assert.doesNotThrow(() => assertCapability(freeAsPro, CAPABILITY.personalDashboard));
    assert.doesNotThrow(() => assertCapability(freeAsPro, CAPABILITY.visaHistory));
    assert.doesNotThrow(() => assertCapability(freeAsPro, CAPABILITY.movementTracker));
    assert.doesNotThrow(() => assertCapability(freeAsPro, CAPABILITY.financeTakeHomePayDetails));
    assert.doesNotThrow(() =>
      assertCapability(freeAsPro, CAPABILITY.financeTakeHomePayScenarioPlanning),
    );
    assert.throws(
      () => assertCapability(freeAsPro, CAPABILITY.ai),
      (err: unknown) => err instanceof AuthError && err.status === 403,
    );
  });

  it("grants Power entitlements when actual Free account tests Power and restores Free on disable", () => {
    const freeAsPower = makeProfileWithRelations({
      actualPlan: "free",
      testAccount: makeTestAccount({ authorization_status: "enabled", testing_tier: "power" }),
    });
    assert.doesNotThrow(() => assertCapability(freeAsPower, CAPABILITY.ai));

    const disabledFree = makeProfileWithRelations({
      actualPlan: "free",
      testAccount: makeTestAccount({ authorization_status: "disabled", testing_tier: "power" }),
    });
    assert.throws(
      () => assertCapability(disabledFree, CAPABILITY.ai),
      (err: unknown) => err instanceof AuthError && err.status === 403,
    );
  });
});

describe("SUB-01-001 — Finance Saved Scenario Quotas & Downgrade Retention", () => {
  it("preserves retained scenarios and deterministic quotas across Power -> Pro -> Free -> Power transitions", () => {
    assert.equal(savedScenarioLimit("free"), 0);
    assert.equal(savedScenarioLimit("pro"), 5);
    assert.equal(savedScenarioLimit("power"), 20);

    const retained = Array.from({ length: 8 }, (_, idx) => ({
      id: `scenario-${idx + 1}`,
      name: `Scenario ${idx + 1}`,
      updatedAt: `2026-12-${String(10 - idx).padStart(2, "0")}T12:00:00.000Z`,
      createdAt: "2026-12-01T00:00:00.000Z",
    })) as unknown as SavedScenario[];

    const powerView = applySavedScenarioQuota(retained, "power");
    assert.equal(powerView.scenarios.length, 8);
    assert.equal(powerView.totalRetainedCount, 8);
    assert.equal(powerView.hiddenRetainedCount, 0);
    assert.equal(powerView.canSaveNew, true);

    const proView = applySavedScenarioQuota(retained, "pro");
    assert.equal(proView.scenarios.length, 5);
    assert.equal(proView.totalRetainedCount, 8);
    assert.equal(proView.hiddenRetainedCount, 3);
    assert.equal(proView.canSaveNew, false);
    assert.deepEqual(
      proView.scenarios.map((s) => s.id),
      ["scenario-1", "scenario-2", "scenario-3", "scenario-4", "scenario-5"],
    );

    const freeView = applySavedScenarioQuota(retained, "free");
    assert.equal(freeView.scenarios.length, 0);
    assert.equal(freeView.totalRetainedCount, 8);
    assert.equal(freeView.hiddenRetainedCount, 8);
    assert.equal(freeView.canSaveNew, false);

    // Restored on upgrade back to Power
    const restoredPowerView = applySavedScenarioQuota(retained, "power");
    assert.equal(restoredPowerView.scenarios.length, 8);
    assert.equal(restoredPowerView.hiddenRetainedCount, 0);
    assert.equal(restoredPowerView.canSaveNew, true);
  });
});

describe("SUB-01-001 — Stripe Billing Isolation", () => {
  it("blocks Stripe checkout and subscription mutations whenever internal testing is active", () => {
    const activePowerAsFree = makeProfileWithRelations({
      actualPlan: "power",
      testAccount: makeTestAccount({ authorization_status: "enabled", testing_tier: "free" }),
    });

    assert.throws(
      () => assertStripeCheckoutAllowedForAccount(activePowerAsFree),
      (err: unknown) => err instanceof StripeCheckoutError && err.status === 409,
    );
    assert.throws(
      () => assertStripeSubscriptionMutationAllowedForAccount(activePowerAsFree),
      (err: unknown) => err instanceof StripeSubscriptionChangeError && err.status === 409,
    );
  });

  it("allows normal Stripe billing operations for non-test or disabled/revoked accounts", () => {
    const normalCustomer = makeProfileWithRelations({ actualPlan: "free", testAccount: null });
    assert.doesNotThrow(() => assertStripeCheckoutAllowedForAccount(normalCustomer));
    assert.doesNotThrow(() => assertStripeSubscriptionMutationAllowedForAccount(normalCustomer));

    const disabledTester = makeProfileWithRelations({
      actualPlan: "power",
      testAccount: makeTestAccount({ authorization_status: "disabled", testing_tier: "free" }),
    });
    assert.doesNotThrow(() => assertStripeCheckoutAllowedForAccount(disabledTester));
    assert.doesNotThrow(() => assertStripeSubscriptionMutationAllowedForAccount(disabledTester));
  });
});

describe("SUB-01-001 — Migration, Route, Write-Freeze & UI Security Contracts", () => {
  it("registers new mutating RPCs in write-freeze protection", () => {
    assert.equal(isMutatingSupabaseRpc("admin_set_internal_subscription_test_authorization"), true);
    assert.equal(isMutatingSupabaseRpc("tester_set_internal_subscription_testing_tier"), true);
  });

  it("enforces fail-closed RLS, append-only audit, and zero hardcoded emails in migration 038", () => {
    const sql = readFileSync(
      join(process.cwd(), "supabase/migrations/20261214090000_038_internal_subscription_testing.sql"),
      "utf8",
    );

    assert.match(sql, /create table public\.internal_subscription_test_accounts/i);
    assert.match(sql, /create table public\.internal_subscription_test_audit_logs/i);
    assert.match(sql, /before update or delete or truncate on public\.internal_subscription_test_audit_logs/i);
    assert.match(sql, /enable row level security/i);
    assert.match(sql, /revoke all on table public\.internal_subscription_test_accounts from public, anon, authenticated, service_role/i);
    assert.match(sql, /grant execute on function public\.tester_set_internal_subscription_testing_tier/i);
    assert.doesNotMatch(sql, /immifin\.free\.test\+prod@gmail\.com/i);
  });

  it("enforces billing isolation across all 4 Stripe API routes", () => {
    const checkoutRoute = readFileSync(join(process.cwd(), "app/api/stripe/checkout/route.ts"), "utf8");
    const changeRoute = readFileSync(join(process.cwd(), "app/api/stripe/subscription/change/route.ts"), "utf8");
    const previewRoute = readFileSync(join(process.cwd(), "app/api/stripe/subscription/preview/route.ts"), "utf8");
    const portalRoute = readFileSync(
      join(process.cwd(), "app/api/stripe/billing-portal/payment-method/route.ts"),
      "utf8",
    );

    assert.match(checkoutRoute, /assertStripeCheckoutAllowedForAccount/);
    assert.match(changeRoute, /assertStripeSubscriptionMutationAllowedForAccount/);
    assert.match(previewRoute, /assertStripeSubscriptionMutationAllowedForAccount/);
    assert.match(portalRoute, /assertStripeSubscriptionMutationAllowedForAccount/);
  });

  it("excludes forbidden tester controls from SubscriptionTestingPanel", () => {
    const panel = readFileSync(
      join(process.cwd(), "components/subscription/SubscriptionTestingPanel.tsx"),
      "utf8",
    );
    assert.doesNotMatch(panel, /Reset to Actual Subscription/i);
    assert.doesNotMatch(panel, /Exit Testing Mode/i);
  });

  it("uses application-native confirmation modals instead of browser dialogs in AdminSubscriptionTestAccounts", () => {
    const adminUi = readFileSync(
      join(process.cwd(), "components/admin/AdminSubscriptionTestAccounts.tsx"),
      "utf8",
    );
    const modalUi = readFileSync(
      join(process.cwd(), "components/admin/AdminSubscriptionTestConfirmModal.tsx"),
      "utf8",
    );
    assert.doesNotMatch(adminUi, /window\.(confirm|alert|prompt)/);
    assert.match(adminUi, /AdminSubscriptionTestConfirmModal/);
    assert.match(modalUi, /Revoke Subscription Testing/);
    assert.match(modalUi, /Revoke Authorization/);
    assert.match(modalUi, /Disable Subscription Testing/);
    assert.match(modalUi, /role="dialog"/);
    assert.match(modalUi, /aria-modal="true"/);
  });
});
