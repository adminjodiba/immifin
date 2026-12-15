/**
 * Monthly Immigration Update audience resolution.
 *
 * Summary uses cheap local eligibility only — never full email assembly or
 * per-user Visa Bulletin / Google Sheets movement reads.
 * Send remains authoritative: full personalized assembly per recipient before Resend.
 */

import { readNotificationPreferences } from "@/lib/account/notificationPreferences";
import { isActiveProfileStatus } from "@/lib/auth/roles";
import { hasCompleteImmigrationProfile } from "@/lib/dashboard/getPersonalDashboardData";
import { buildGreenCardJourneyData } from "@/lib/dashboard/journeyDates";
import {
  hasValidGreenCardDate,
  resolveJourneyStage,
} from "@/lib/dashboard/journeyStage";
import {
  isMonthlyUpdateAssemblyError,
  MONTHLY_UPDATE_ASSEMBLY_ERROR,
} from "@/lib/notifications/build-monthly-immigration-report-dashboard-source";
import { canAccessEmailAlerts } from "@/lib/subscription/capabilities";
import {
  isMissingInternalSubscriptionTestingSchemaError,
  resolveActiveInternalSubscriptionTestingTier,
} from "@/lib/subscription/internalSubscriptionTesting";
import { getStoredSubscriptionTier } from "@/lib/subscription/service";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import type {
  ImmigrationProfile,
  InternalSubscriptionTestAccount,
  Profile,
  ProfileWithRelations,
  Subscription,
} from "@/lib/supabase/types";

export type MonthlyUpdateSkipReason =
  | "missing_email"
  | "free_plan"
  | "email_alerts_disabled"
  | "visa_bulletin_updates_disabled"
  | "missing_immigration_profile"
  | "missing_required_data"
  | "unsupported_profile"
  | "assembly_failed";

/** Admin-facing exclusion buckets (counts only — no PII). */
export type MonthlyUpdateExclusionBreakdown = {
  freePlan: number;
  missingImmigrationProfile: number;
  missingRequiredData: number;
  notificationOptOut: number;
  invalidEmail: number;
  unsupportedProfile: number;
};

export type MonthlyUpdateEligibilitySource = "actual" | "internal_test";

export type MonthlyUpdateAudienceCandidate = {
  profileWithRelations: ProfileWithRelations;
  tier: "pro" | "power";
  source?: MonthlyUpdateEligibilitySource;
};

export type MonthlyUpdateAudienceEvaluation = {
  profileWithRelations: ProfileWithRelations;
  eligibility: MonthlyUpdateSummaryEligibility;
};

export type MonthlyUpdateAudienceResolution = {
  sendable: MonthlyUpdateAudienceCandidate[];
  /** Every active profile evaluated for this original campaign. */
  evaluated: MonthlyUpdateAudienceEvaluation[];
  /** Active profiles considered for this campaign (eligible + excluded). */
  activeUserCount: number;
  /** Eligible recipients qualifying via actual paid Pro subscription. */
  proCount: number;
  /** Eligible recipients qualifying via actual paid Power subscription. */
  powerCount: number;
  /** Eligible recipients qualifying via active internal Pro/Power subscription testing only. */
  internalTestCount: number;
  totalRecipients: number;
  skippedCount: number;
  skippedByReason: Partial<Record<MonthlyUpdateSkipReason, number>>;
  exclusionBreakdown: MonthlyUpdateExclusionBreakdown;
};

function mapProfile(row: Record<string, unknown>): Profile {
  return row as Profile;
}

function mapImmigrationProfile(row: Record<string, unknown>): ImmigrationProfile {
  return row as ImmigrationProfile;
}

function mapSubscription(row: Record<string, unknown>): Subscription {
  return row as Subscription;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function incrementSkip(
  skippedByReason: Partial<Record<MonthlyUpdateSkipReason, number>>,
  reason: MonthlyUpdateSkipReason
): void {
  skippedByReason[reason] = (skippedByReason[reason] ?? 0) + 1;
}

function countReason(
  skippedByReason: Partial<Record<MonthlyUpdateSkipReason, number>>,
  reason: MonthlyUpdateSkipReason
): number {
  return skippedByReason[reason] ?? 0;
}

/** Map internal skip reasons → admin exclusion breakdown (always includes all keys). */
export function buildMonthlyUpdateExclusionBreakdown(
  skippedByReason: Partial<Record<MonthlyUpdateSkipReason, number>>
): MonthlyUpdateExclusionBreakdown {
  return {
    freePlan: countReason(skippedByReason, "free_plan"),
    missingImmigrationProfile: countReason(
      skippedByReason,
      "missing_immigration_profile"
    ),
    missingRequiredData: countReason(skippedByReason, "missing_required_data"),
    notificationOptOut:
      countReason(skippedByReason, "email_alerts_disabled") +
      countReason(skippedByReason, "visa_bulletin_updates_disabled"),
    invalidEmail: countReason(skippedByReason, "missing_email"),
    unsupportedProfile:
      countReason(skippedByReason, "unsupported_profile") +
      countReason(skippedByReason, "assembly_failed"),
  };
}

export type MonthlyUpdateSummaryEligibility =
  | { kind: "eligible"; tier: "pro" | "power"; source: MonthlyUpdateEligibilitySource }
  | { kind: "skip"; reason: MonthlyUpdateSkipReason };

/** Map send-time assembly errors onto the same skip buckets Summary uses. */
export function skipReasonFromAssemblyError(
  error: unknown
): MonthlyUpdateSkipReason {
  if (!isMonthlyUpdateAssemblyError(error)) {
    return "assembly_failed";
  }

  switch (error.code) {
    case MONTHLY_UPDATE_ASSEMBLY_ERROR.IMMIGRATION_PROFILE_MISSING:
      return "missing_immigration_profile";
    case MONTHLY_UPDATE_ASSEMBLY_ERROR.IMMIGRATION_PROFILE_INCOMPLETE:
      return "missing_required_data";
    case MONTHLY_UPDATE_ASSEMBLY_ERROR.UNSUPPORTED_JOURNEY:
    case MONTHLY_UPDATE_ASSEMBLY_ERROR.PROFILE_INACTIVE:
      return "unsupported_profile";
    case MONTHLY_UPDATE_ASSEMBLY_ERROR.BULLETIN_MONTH_UNAVAILABLE:
      return "assembly_failed";
    default:
      return "unsupported_profile";
  }
}

type ProfileListRow = Profile & {
  subscriptions: Subscription | Subscription[] | null;
  immigration_profiles: ImmigrationProfile | ImmigrationProfile[] | null;
};

function unwrapOne<T>(value: T | T[] | null | undefined): T | null {
  if (!value) {
    return null;
  }
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

/**
 * Load active profiles with subscription, immigration, and internal subscription
 * testing relations (admin/service role).
 */
export async function listActiveProfilesWithRelations(): Promise<
  ProfileWithRelations[]
> {
  const supabase = getSupabaseAdminClient();
  const [
    { data, error },
    { data: internalTestAccountsData, error: internalTestAccountsError },
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("*, subscriptions(*), immigration_profiles(*)")
      .eq("status", "active"),
    supabase.rpc("list_internal_subscription_test_accounts"),
  ]);

  if (error) {
    throw new Error(`Failed to list active profiles: ${error.message}`);
  }

  if (
    internalTestAccountsError &&
    !isMissingInternalSubscriptionTestingSchemaError(internalTestAccountsError)
  ) {
    throw new Error(
      `Failed to list internal subscription test accounts: ${internalTestAccountsError.message}`
    );
  }

  const internalTestAccountByProfileId = new Map<
    string,
    InternalSubscriptionTestAccount
  >();
  if (Array.isArray(internalTestAccountsData)) {
    for (const account of internalTestAccountsData as InternalSubscriptionTestAccount[]) {
      internalTestAccountByProfileId.set(account.profile_id, account);
    }
  }

  return ((data ?? []) as ProfileListRow[]).map((row) => {
    const subscription = unwrapOne(row.subscriptions);
    const immigrationProfile = unwrapOne(row.immigration_profiles);
    const {
      subscriptions: _subscriptions,
      immigration_profiles: _immigrationProfiles,
      ...profileFields
    } = row;
    const profile = mapProfile(profileFields as unknown as Record<string, unknown>);

    return {
      profile,
      subscription: subscription
        ? mapSubscription(subscription as unknown as Record<string, unknown>)
        : null,
      immigrationProfile: immigrationProfile
        ? mapImmigrationProfile(
            immigrationProfile as unknown as Record<string, unknown>
          )
        : null,
      internalSubscriptionTestAccount:
        internalTestAccountByProfileId.get(profile.id) ?? null,
    };
  });
}

function resolvePaidAlertEligibility(
  profileWithRelations: ProfileWithRelations
): { tier: "pro" | "power"; source: MonthlyUpdateEligibilitySource } | null {
  const actualTier = getStoredSubscriptionTier({
    profile: profileWithRelations.profile,
    subscription: profileWithRelations.subscription,
  });

  if (canAccessEmailAlerts(actualTier) && (actualTier === "pro" || actualTier === "power")) {
    return { tier: actualTier, source: "actual" };
  }

  const internalTestingTier = resolveActiveInternalSubscriptionTestingTier({
    profile: profileWithRelations.profile,
    internalSubscriptionTestAccount:
      profileWithRelations.internalSubscriptionTestAccount ?? null,
  });

  if (
    internalTestingTier &&
    canAccessEmailAlerts(internalTestingTier) &&
    (internalTestingTier === "pro" || internalTestingTier === "power")
  ) {
    return { tier: internalTestingTier, source: "internal_test" };
  }

  return null;
}

/**
 * Cheap Summary / preflight eligibility — local profile, plan, prefs, and journey
 * completeness only. Does not assemble Monthly Update emails or read Visa Bulletin
 * movement / Google Sheets.
 */
export function evaluateMonthlyUpdateSummaryEligibility(
  profileWithRelations: ProfileWithRelations
): MonthlyUpdateSummaryEligibility {
  const email = profileWithRelations.profile.email?.trim() ?? "";
  if (!email || !isValidEmail(email)) {
    return { kind: "skip", reason: "missing_email" };
  }

  if (!isActiveProfileStatus(profileWithRelations.profile.status)) {
    return { kind: "skip", reason: "unsupported_profile" };
  }

  const paidEligibility = resolvePaidAlertEligibility(profileWithRelations);
  if (!paidEligibility) {
    return { kind: "skip", reason: "free_plan" };
  }

  const prefs = readNotificationPreferences(
    profileWithRelations.immigrationProfile?.preferences
  );
  if (!prefs.emailAlerts) {
    return { kind: "skip", reason: "email_alerts_disabled" };
  }
  if (!prefs.visaBulletinUpdates) {
    return { kind: "skip", reason: "visa_bulletin_updates_disabled" };
  }

  const immigrationProfile = profileWithRelations.immigrationProfile;
  if (!immigrationProfile) {
    return { kind: "skip", reason: "missing_immigration_profile" };
  }

  const journeyStage = resolveJourneyStage(immigrationProfile);
  if (journeyStage === "green_card_holder") {
    if (!hasValidGreenCardDate(immigrationProfile.green_card_issue_date)) {
      return { kind: "skip", reason: "missing_required_data" };
    }
    const journey = buildGreenCardJourneyData(
      immigrationProfile.green_card_issue_date!,
      immigrationProfile.married_to_us_citizen ?? false
    );
    if (!journey) {
      return { kind: "skip", reason: "missing_required_data" };
    }
  } else if (journeyStage === "employment_gc_waiting") {
    if (!hasCompleteImmigrationProfile(immigrationProfile)) {
      return { kind: "skip", reason: "missing_required_data" };
    }
  } else {
    return { kind: "skip", reason: "unsupported_profile" };
  }

  return { kind: "eligible", tier: paidEligibility.tier, source: paidEligibility.source };
}

/**
 * Preflight Pro/Power audience for Summary (and send candidate list).
 * Does not assemble Monthly Update emails. Send must still run full personalized
 * assembly per candidate before Resend.
 */
export function classifyMonthlyUpdateAudience(
  profiles: ProfileWithRelations[]
): MonthlyUpdateAudienceResolution {
  const sendable: MonthlyUpdateAudienceCandidate[] = [];
  const evaluated: MonthlyUpdateAudienceEvaluation[] = [];
  const skippedByReason: Partial<Record<MonthlyUpdateSkipReason, number>> = {};
  let skippedCount = 0;

  for (const profileWithRelations of profiles) {
    const eligibility = evaluateMonthlyUpdateSummaryEligibility(profileWithRelations);
    evaluated.push({ profileWithRelations, eligibility });
    if (eligibility.kind === "skip") {
      skippedCount += 1;
      incrementSkip(skippedByReason, eligibility.reason);
      continue;
    }

    sendable.push({
      profileWithRelations,
      tier: eligibility.tier,
      source: eligibility.source,
    });
  }

  const proCount = sendable.filter(
    (item) => item.source === "actual" && item.tier === "pro"
  ).length;
  const powerCount = sendable.filter(
    (item) => item.source === "actual" && item.tier === "power"
  ).length;
  const internalTestCount = sendable.filter(
    (item) => item.source === "internal_test"
  ).length;
  const exclusionBreakdown = buildMonthlyUpdateExclusionBreakdown(skippedByReason);

  return {
    sendable,
    evaluated,
    activeUserCount: profiles.length,
    proCount,
    powerCount,
    internalTestCount,
    totalRecipients: sendable.length,
    skippedCount,
    skippedByReason,
    exclusionBreakdown,
  };
}

export async function resolveMonthlyUpdateAudience(): Promise<MonthlyUpdateAudienceResolution> {
  const profiles = await listActiveProfilesWithRelations();
  return classifyMonthlyUpdateAudience(profiles);
}
