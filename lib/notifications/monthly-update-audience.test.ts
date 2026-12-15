import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { NOTIFICATION_PREFERENCES_KEY } from "@/lib/account/notificationPreferences";
import { getStoredSubscriptionTier } from "@/lib/subscription/service";
import type {
  InternalSubscriptionTestAccount,
  NotificationCampaignRecipient,
  NotificationDeliveryAttempt,
  ProfileWithRelations,
} from "@/lib/supabase/types";

const require = createRequire(import.meta.url);
const serverOnlyModulePath = require.resolve("server-only");
require.cache[serverOnlyModulePath] = { exports: {} } as never;

const {
  classifyMonthlyUpdateAudience,
  evaluateMonthlyUpdateSummaryEligibility,
} = require(
  "@/lib/notifications/monthly-update-audience",
) as typeof import("@/lib/notifications/monthly-update-audience");
const { recoverFailedMonthlyUpdateRecipient } = require(
  "@/lib/notifications/monthly-update-failed-recipient-recovery",
) as typeof import("@/lib/notifications/monthly-update-failed-recipient-recovery");
const { sendOriginalMonthlyUpdateRecipient } = require(
  "@/lib/notifications/monthly-update-original-send",
) as typeof import("@/lib/notifications/monthly-update-original-send");
type OriginalMonthlySendDependencies =
  import("@/lib/notifications/monthly-update-original-send").OriginalMonthlySendDependencies;

function buildProfile(overrides: {
  profile?: Partial<ProfileWithRelations["profile"]>;
  subscription?: Partial<NonNullable<ProfileWithRelations["subscription"]>> | null;
  immigrationProfile?:
    | Partial<NonNullable<ProfileWithRelations["immigrationProfile"]>>
    | null;
  internalSubscriptionTestAccount?:
    | Partial<InternalSubscriptionTestAccount>
    | null;
} = {}): ProfileWithRelations {
  const baseProfile: ProfileWithRelations["profile"] = {
    id: "profile-1",
    clerk_user_id: "clerk_user_1",
    email: "member@example.com",
    role: "user",
    plan: "free",
    display_name: "Test Member",
    avatar_url: null,
    phone_number: null,
    status: "active",
    role_updated_at: null,
    role_updated_by_clerk_user_id: null,
    last_seen_at: null,
    last_login_at: null,
    clerk_synced_at: null,
    created_at: "2026-10-01T00:00:00.000Z",
    updated_at: "2026-10-01T00:00:00.000Z",
    ...overrides.profile,
  };

  const baseSubscription: NonNullable<ProfileWithRelations["subscription"]> = {
    id: "sub-1",
    profile_id: baseProfile.id,
    plan: baseProfile.plan,
    status: baseProfile.plan === "free" ? "inactive" : "active",
    stripe_customer_id: null,
    stripe_subscription_id: null,
    stripe_price_id: null,
    billing_interval: "month",
    stripe_status: baseProfile.plan === "free" ? "canceled" : "active",
    current_period_start: null,
    current_period_end: null,
    cancel_at_period_end: false,
    canceled_at: null,
    last_synchronized_at: "2026-12-01T00:00:00.000Z",
    created_at: "2026-10-01T00:00:00.000Z",
    updated_at: "2026-10-01T00:00:00.000Z",
  };

  const subscription =
    overrides.subscription === null
      ? null
      : { ...baseSubscription, ...overrides.subscription };

  const baseImmigration: NonNullable<ProfileWithRelations["immigrationProfile"]> = {
    id: "imm-1",
    profile_id: baseProfile.id,
    default_category: "EB2",
    default_country: "India",
    default_bulletin_type: "final_action",
    priority_date: "2020-01-01",
    green_card_issue_date: null,
    married_to_us_citizen: false,
    preferences: {},
    created_at: "2026-10-01T00:00:00.000Z",
    updated_at: "2026-10-01T00:00:00.000Z",
  };

  const immigrationProfile =
    overrides.immigrationProfile === null
      ? null
      : { ...baseImmigration, ...overrides.immigrationProfile };

  const internalSubscriptionTestAccount: InternalSubscriptionTestAccount | null =
    overrides.internalSubscriptionTestAccount
      ? {
          id: "test-acc-1",
          profile_id: baseProfile.id,
          clerk_user_id: baseProfile.clerk_user_id,
          authorization_status: "enabled",
          testing_tier: "free",
          authorized_by_profile_id: "admin-1",
          authorized_by_clerk_user_id: "clerk_admin_1",
          authorized_at: "2026-12-14T00:00:00.000Z",
          status_updated_by_profile_id: "admin-1",
          status_updated_by_clerk_user_id: "clerk_admin_1",
          status_updated_at: "2026-12-14T00:00:00.000Z",
          tier_updated_by_profile_id: null,
          tier_updated_by_clerk_user_id: null,
          tier_updated_at: "2026-12-14T00:00:00.000Z",
          created_at: "2026-12-14T00:00:00.000Z",
          updated_at: "2026-12-14T00:00:00.000Z",
          ...overrides.internalSubscriptionTestAccount,
        }
      : null;

  return {
    profile: baseProfile,
    subscription,
    immigrationProfile,
    internalSubscriptionTestAccount,
  };
}

function buildCampaignRecipient(
  profileWithRelations: ProfileWithRelations,
  tier: "pro" | "power",
): NotificationCampaignRecipient {
  return {
    id: "recipient-1",
    campaign_id: "campaign-1",
    profile_id: profileWithRelations.profile.id,
    original_tier: tier,
    original_eligibility_state: "eligible",
    original_exclusion_reason: null,
    original_evaluated_at: "2026-12-14T00:00:00.000Z",
    latest_delivery_state: "eligible_pending",
    latest_attempt_id: null,
    accepted_at: null,
    last_failure_code: null,
    last_failure_at: null,
    created_at: "2026-12-14T00:00:00.000Z",
    updated_at: "2026-12-14T00:00:00.000Z",
  };
}

function buildAttempt(
  recipient: NotificationCampaignRecipient,
  tier: "pro" | "power",
  attemptType: "original" | "retry",
): NotificationDeliveryAttempt {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    campaign_recipient_id: recipient.id,
    recovery_run_id: attemptType === "retry" ? "run-1" : null,
    attempt_number: attemptType === "retry" ? 2 : 1,
    attempt_type: attemptType,
    provider: "resend",
    provider_submission_key: "immifin-notification-attempt:11111111-1111-4111-8111-111111111111",
    provider_message_id: null,
    tier_at_attempt: tier,
    outcome: "claimed",
    failure_stage: null,
    reason_code: null,
    reason_detail: null,
    attempted_at: "2026-12-14T00:00:00.000Z",
    completed_at: null,
    created_at: "2026-12-14T00:00:00.000Z",
  };
}

describe("IMM-VB-TEST-001 Monthly Update audience eligibility", () => {
  it("excludes ordinary Free users without internal testing", () => {
    const p = buildProfile({ profile: { plan: "free" } });
    assert.deepEqual(evaluateMonthlyUpdateSummaryEligibility(p), {
      kind: "skip",
      reason: "free_plan",
    });
  });

  it("includes actual Pro and Power subscribers", () => {
    const pro = buildProfile({ profile: { plan: "pro" } });
    const power = buildProfile({ profile: { plan: "power" } });
    assert.deepEqual(evaluateMonthlyUpdateSummaryEligibility(pro), {
      kind: "eligible",
      tier: "pro",
      source: "actual",
    });
    assert.deepEqual(evaluateMonthlyUpdateSummaryEligibility(power), {
      kind: "eligible",
      tier: "power",
      source: "actual",
    });
  });

  it("includes authorized internal Pro and Power test users without a paid Stripe subscription as internal_test", () => {
    const internalPro = buildProfile({
      profile: { plan: "free" },
      subscription: { plan: "free", status: "inactive", stripe_status: "canceled", stripe_subscription_id: null },
      internalSubscriptionTestAccount: { authorization_status: "enabled", testing_tier: "pro" },
    });
    const internalPower = buildProfile({
      profile: { plan: "free" },
      subscription: null,
      internalSubscriptionTestAccount: { authorization_status: "enabled", testing_tier: "power" },
    });

    assert.deepEqual(evaluateMonthlyUpdateSummaryEligibility(internalPro), {
      kind: "eligible",
      tier: "pro",
      source: "internal_test",
    });
    assert.deepEqual(evaluateMonthlyUpdateSummaryEligibility(internalPower), {
      kind: "eligible",
      tier: "power",
      source: "internal_test",
    });
    // Actual billing subscription remains Free (never classified as paid Stripe subscription)
    assert.equal(
      getStoredSubscriptionTier({ profile: internalPro.profile, subscription: internalPro.subscription }),
      "free",
    );
    assert.equal(
      getStoredSubscriptionTier({ profile: internalPower.profile, subscription: internalPower.subscription }),
      "free",
    );
  });

  it("excludes authorized internal Free test users", () => {
    const internalFree = buildProfile({
      profile: { plan: "free" },
      internalSubscriptionTestAccount: { authorization_status: "enabled", testing_tier: "free" },
    });
    assert.deepEqual(evaluateMonthlyUpdateSummaryEligibility(internalFree), {
      kind: "skip",
      reason: "free_plan",
    });
  });

  it("excludes disabled, revoked, or identity-mismatched internal Pro/Power test users", () => {
    const disabled = buildProfile({
      profile: { plan: "free" },
      internalSubscriptionTestAccount: { authorization_status: "disabled", testing_tier: "power" },
    });
    const revoked = buildProfile({
      profile: { plan: "free" },
      internalSubscriptionTestAccount: { authorization_status: "revoked", testing_tier: "pro" },
    });
    const wrongClerkId = buildProfile({
      profile: { plan: "free" },
      internalSubscriptionTestAccount: {
        authorization_status: "enabled",
        testing_tier: "power",
        clerk_user_id: "clerk_other_user",
      },
    });
    const wrongProfileId = buildProfile({
      profile: { plan: "free" },
      internalSubscriptionTestAccount: {
        authorization_status: "enabled",
        testing_tier: "power",
        profile_id: "profile-other",
      },
    });

    for (const candidate of [disabled, revoked, wrongClerkId, wrongProfileId]) {
      assert.deepEqual(evaluateMonthlyUpdateSummaryEligibility(candidate), {
        kind: "skip",
        reason: "free_plan",
      });
    }
  });

  it("keeps actual Pro/Power subscribers eligible when internal testing is set to Free", () => {
    const actualProInternalFree = buildProfile({
      profile: { plan: "pro" },
      internalSubscriptionTestAccount: { authorization_status: "enabled", testing_tier: "free" },
    });
    const actualPowerInternalFree = buildProfile({
      profile: { plan: "power" },
      internalSubscriptionTestAccount: { authorization_status: "enabled", testing_tier: "free" },
    });

    assert.deepEqual(evaluateMonthlyUpdateSummaryEligibility(actualProInternalFree), {
      kind: "eligible",
      tier: "pro",
      source: "actual",
    });
    assert.deepEqual(evaluateMonthlyUpdateSummaryEligibility(actualPowerInternalFree), {
      kind: "eligible",
      tier: "power",
      source: "actual",
    });
  });

  it("evaluates users qualifying via both actual billing and internal testing once under their actual tier", () => {
    const both = buildProfile({
      profile: { plan: "pro" },
      internalSubscriptionTestAccount: { authorization_status: "enabled", testing_tier: "power" },
    });
    assert.deepEqual(evaluateMonthlyUpdateSummaryEligibility(both), {
      kind: "eligible",
      tier: "pro",
      source: "actual",
    });
  });

  it("keeps Actual Pro, Actual Power, and Internal Test counts separate with Total = Actual Pro + Actual Power + Internal Test", () => {
    const audience = classifyMonthlyUpdateAudience([
      buildProfile({ profile: { id: "p-actual-pro", clerk_user_id: "c1", plan: "pro" } }),
      buildProfile({ profile: { id: "p-actual-power", clerk_user_id: "c2", plan: "power" } }),
      buildProfile({
        profile: { id: "p-dual", clerk_user_id: "c3", plan: "pro" },
        internalSubscriptionTestAccount: {
          profile_id: "p-dual",
          clerk_user_id: "c3",
          authorization_status: "enabled",
          testing_tier: "power",
        },
      }),
      buildProfile({
        profile: { id: "p-internal-pro", clerk_user_id: "c4", plan: "free" },
        internalSubscriptionTestAccount: {
          profile_id: "p-internal-pro",
          clerk_user_id: "c4",
          authorization_status: "enabled",
          testing_tier: "pro",
        },
      }),
      buildProfile({
        profile: { id: "p-internal-power", clerk_user_id: "c5", plan: "free" },
        internalSubscriptionTestAccount: {
          profile_id: "p-internal-power",
          clerk_user_id: "c5",
          authorization_status: "enabled",
          testing_tier: "power",
        },
      }),
      buildProfile({ profile: { id: "p-free", clerk_user_id: "c6", plan: "free" } }),
    ]);

    assert.equal(audience.activeUserCount, 6);
    assert.equal(audience.proCount, 2); // p-actual-pro + p-dual (actual precedence)
    assert.equal(audience.powerCount, 1); // p-actual-power only
    assert.equal(audience.internalTestCount, 2); // p-internal-pro + p-internal-power (never inflate Pro/Power)
    assert.equal(audience.totalRecipients, 5);
    assert.equal(audience.totalRecipients, audience.proCount + audience.powerCount + audience.internalTestCount);
    assert.equal(audience.skippedCount, 1);
  });

  it("still respects notification opt-out and missing immigration data for internal test users", () => {
    const optedOutEmail = buildProfile({
      profile: { plan: "free" },
      immigrationProfile: {
        preferences: { [NOTIFICATION_PREFERENCES_KEY]: { emailAlerts: false, visaBulletinUpdates: true } },
      },
      internalSubscriptionTestAccount: { authorization_status: "enabled", testing_tier: "power" },
    });
    const optedOutBulletin = buildProfile({
      profile: { plan: "free" },
      immigrationProfile: {
        preferences: { [NOTIFICATION_PREFERENCES_KEY]: { emailAlerts: true, visaBulletinUpdates: false } },
      },
      internalSubscriptionTestAccount: { authorization_status: "enabled", testing_tier: "power" },
    });
    const missingData = buildProfile({
      profile: { plan: "free" },
      immigrationProfile: { priority_date: null },
      internalSubscriptionTestAccount: { authorization_status: "enabled", testing_tier: "pro" },
    });

    assert.deepEqual(evaluateMonthlyUpdateSummaryEligibility(optedOutEmail), {
      kind: "skip",
      reason: "email_alerts_disabled",
    });
    assert.deepEqual(evaluateMonthlyUpdateSummaryEligibility(optedOutBulletin), {
      kind: "skip",
      reason: "visa_bulletin_updates_disabled",
    });
    assert.deepEqual(evaluateMonthlyUpdateSummaryEligibility(missingData), {
      kind: "skip",
      reason: "missing_required_data",
    });
  });

  it("uses the same internal testing eligibility policy during original send-time revalidation (mocked, no real email)", async () => {
    const internalPower = buildProfile({
      profile: { plan: "free" },
      internalSubscriptionTestAccount: { authorization_status: "enabled", testing_tier: "power" },
    });
    const recipient = buildCampaignRecipient(internalPower, "power");
    let sendCalls = 0;

    const deps: OriginalMonthlySendDependencies = {
      loadProfileWithRelations: async () => internalPower,
      claimAttempt: async () => ({ outcome: "claimed", attempt: buildAttempt(recipient, "power", "original") }),
      finalizeAttempt: async () => {},
      prepare: async () => ({} as never),
      render: async () => ({ subject: "s", html: "<p>h</p>", text: "t" }),
      send: async () => {
        sendCalls += 1;
        return { success: true, provider: "resend", providerMessageId: "mock-id" };
      },
    };

    const outcome = await sendOriginalMonthlyUpdateRecipient({
      campaignRecipient: recipient,
      candidate: { profileWithRelations: internalPower, tier: "power", source: "internal_test" },
      dependencies: deps,
    });

    assert.equal(outcome, "provider_accepted");
    assert.equal(sendCalls, 1);

    // If testing authorization is revoked before send-time revalidation, recipient is skipped without calling provider
    const revokedNow = buildProfile({
      profile: { plan: "free" },
      internalSubscriptionTestAccount: { authorization_status: "revoked", testing_tier: "free" },
    });
    let revokedSendCalls = 0;
    const revokedOutcome = await sendOriginalMonthlyUpdateRecipient({
      campaignRecipient: recipient,
      candidate: { profileWithRelations: internalPower, tier: "power", source: "internal_test" },
      dependencies: {
        ...deps,
        loadProfileWithRelations: async () => revokedNow,
        send: async () => {
          revokedSendCalls += 1;
          return { success: true, provider: "resend", providerMessageId: "mock-id" };
        },
      },
    });

    assert.equal(revokedOutcome, "skipped_ineligible");
    assert.equal(revokedSendCalls, 0);
  });

  it("uses the same internal testing eligibility policy during failed-recipient recovery (mocked, no real email)", async () => {
    const internalPro = buildProfile({
      profile: { plan: "free" },
      internalSubscriptionTestAccount: { authorization_status: "enabled", testing_tier: "pro" },
    });
    const recipient = buildCampaignRecipient(internalPro, "pro");
    let recoverySendCalls = 0;

    const outcome = await recoverFailedMonthlyUpdateRecipient({
      recoveryRunId: "run-1",
      campaignRecipient: recipient,
      dependencies: {
        claimAttempt: async () => ({ outcome: "claimed", attempt: buildAttempt(recipient, "pro", "retry") }),
        loadProfileWithRelations: async () => internalPro,
        finalizeAttempt: async () => {},
        prepare: async () => ({} as never),
        render: async () => ({ subject: "s", html: "<p>h</p>", text: "t" }),
        send: async () => {
          recoverySendCalls += 1;
          return { success: true, provider: "resend", providerMessageId: "mock-recovery-id" };
        },
      },
    });

    assert.equal(outcome, "provider_accepted");
    assert.equal(recoverySendCalls, 1);
  });

  it("preserves single source of truth via list_internal_subscription_test_accounts RPC and campaign duplicate guards", () => {
    const audienceSrc = readFileSync("lib/notifications/monthly-update-audience.ts", "utf8");
    const controlSrc = readFileSync("lib/notifications/monthly-update-control-center.ts", "utf8");
    assert.match(audienceSrc, /list_internal_subscription_test_accounts/);
    assert.match(audienceSrc, /resolveActiveInternalSubscriptionTestingTier/);
    assert.doesNotMatch(audienceSrc, /@gmail\.com|immifin\.free\.test/i);
    assert.match(controlSrc, /getCompletedMonthlyUpdateCampaign/);
    assert.match(controlSrc, /getSendingMonthlyUpdateCampaign/);
  });
});
