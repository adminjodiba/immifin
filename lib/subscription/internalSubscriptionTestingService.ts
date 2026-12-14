import "server-only";

import { getEffectivePlan } from "@/lib/account/plan";
import { AuthError } from "@/lib/auth/errors";
import { isWriteFreezeEnabled, WriteFrozenError } from "@/lib/platform/writeFreeze";
import {
  isMissingInternalSubscriptionTestingSchemaError,
  isValidInternalSubscriptionTestTier,
  resolveActiveInternalSubscriptionTestingTier,
} from "@/lib/subscription/internalSubscriptionTesting";
import { appPlanToSubscriptionTier } from "@/lib/subscription/plan";
import type { SubscriptionTier } from "@/lib/subscription/tiers";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import type {
  AppPlan,
  InternalSubscriptionTestAccount,
  InternalSubscriptionTestAuditLog,
  Profile,
  Subscription,
} from "@/lib/supabase/types";

export type AdminSubscriptionTestAction = "authorize" | "enable" | "disable" | "revoke";

export type AdminManagedTestAccountView = {
  id: string;
  profileId: string;
  clerkUserId: string;
  email: string;
  displayName: string | null;
  profileStatus: Profile["status"];
  actualPlan: AppPlan;
  actualTier: SubscriptionTier;
  testingTier: SubscriptionTier;
  effectiveTier: SubscriptionTier;
  authorizationStatus: InternalSubscriptionTestAccount["authorization_status"];
  authorizedAt: string;
  statusUpdatedAt: string;
  tierUpdatedAt: string | null;
  updatedAt: string;
};

export type AdminUserSearchCandidate = {
  profileId: string;
  clerkUserId: string;
  email: string;
  displayName: string | null;
  role: Profile["role"];
  profileStatus: Profile["status"];
  actualPlan: AppPlan;
  actualTier: SubscriptionTier;
  existingAuthorizationStatus:
    | InternalSubscriptionTestAccount["authorization_status"]
    | null;
};

export type AdminSubscriptionTestDashboardData = {
  accounts: AdminManagedTestAccountView[];
  auditLogs: InternalSubscriptionTestAuditLog[];
  searchResults: AdminUserSearchCandidate[];
  migrationPending: boolean;
};

export class InternalSubscriptionTestingMigrationPendingError extends Error {
  readonly code = "INTERNAL_SUBSCRIPTION_TESTING_MIGRATION_PENDING" as const;
  readonly status = 503;

  constructor(
    message = "Internal subscription testing database migration (038) has not been applied yet.",
  ) {
    super(message);
    this.name = "InternalSubscriptionTestingMigrationPendingError";
  }
}

function mapRpcMutationError(error: { message?: string; code?: string }): never {
  if (isMissingInternalSubscriptionTestingSchemaError(error)) {
    throw new InternalSubscriptionTestingMigrationPendingError();
  }

  const msg = error.message ?? "";

  if (msg.includes("INTERNAL_SUBSCRIPTION_TESTING_NOT_AUTHORIZED")) {
    throw new AuthError("Internal subscription testing is not enabled for this account.", 403);
  }
  if (msg.includes("INVALID_TESTING_TIER")) {
    throw new AuthError("Invalid testing tier. Use free, pro, or power.", 400);
  }
  if (msg.includes("INVALID_ADMIN_TEST_AUTH_ACTION")) {
    throw new AuthError("Invalid authorization action.", 400);
  }
  if (msg.includes("TARGET_PROFILE_NOT_FOUND") || msg.includes("TEST_ACCOUNT_NOT_FOUND")) {
    throw new AuthError("Target user account was not found.", 404);
  }
  if (msg.includes("TARGET_PROFILE_NOT_ACTIVE")) {
    throw new AuthError("Only active user accounts can be authorized for subscription testing.", 400);
  }

  throw new Error(`Internal subscription testing operation failed: ${msg || "unknown error"}`);
}

/**
 * Loads the internal subscription test authorization record by immutable Clerk user ID.
 * Gracefully returns null if migration 038 is pending so existing runtime stays unaffected.
 */
export async function getInternalSubscriptionTestAccountByClerkId(
  clerkUserId: string,
): Promise<InternalSubscriptionTestAccount | null> {
  const normalized = clerkUserId.trim();
  if (!normalized) {
    return null;
  }

  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.rpc(
    "get_internal_subscription_test_account_by_clerk_id",
    {
      p_clerk_user_id: normalized,
    },
  );

  if (error) {
    if (isMissingInternalSubscriptionTestingSchemaError(error)) {
      return null;
    }
    throw new Error(`Failed to load internal subscription test account: ${error.message}`);
  }

  const rows = Array.isArray(data)
    ? (data as InternalSubscriptionTestAccount[])
    : data
      ? [data as InternalSubscriptionTestAccount]
      : [];

  return rows[0] ?? null;
}

export async function searchRegisteredUsersForSubscriptionTesting(
  query: string,
): Promise<AdminUserSearchCandidate[]> {
  const normalized = query.trim();
  if (normalized.length < 2) {
    return [];
  }

  const sanitized = normalized.replace(/[%_,()]/g, "").trim();
  if (sanitized.length < 2) {
    return [];
  }

  const supabase = getSupabaseAdminClient();
  const { data: profilesData, error: profilesError } = await supabase
    .from("profiles")
    .select("*")
    .eq("status", "active")
    .or(
      `email.ilike.%${sanitized}%,display_name.ilike.%${sanitized}%,clerk_user_id.ilike.%${sanitized}%`,
    )
    .order("created_at", { ascending: false })
    .limit(20);

  if (profilesError) {
    throw new Error(`Failed to search registered users: ${profilesError.message}`);
  }

  const profiles = (profilesData ?? []) as Profile[];
  if (profiles.length === 0) {
    return [];
  }

  const profileIds = profiles.map((p) => p.id);
  const { data: subsData, error: subsError } = await supabase
    .from("subscriptions")
    .select("*")
    .in("profile_id", profileIds);

  if (subsError) {
    throw new Error(`Failed to load subscriptions for search results: ${subsError.message}`);
  }

  const subByProfileId = new Map<string, Subscription>();
  for (const sub of (subsData ?? []) as Subscription[]) {
    subByProfileId.set(sub.profile_id, sub);
  }

  let existingByProfileId = new Map<string, InternalSubscriptionTestAccount>();
  const { data: accountsData, error: accountsError } = await supabase.rpc(
    "list_internal_subscription_test_accounts",
  );
  if (!accountsError && Array.isArray(accountsData)) {
    existingByProfileId = new Map(
      (accountsData as InternalSubscriptionTestAccount[]).map((acc) => [acc.profile_id, acc]),
    );
  }

  return profiles.map((profile) => {
    const subscription = subByProfileId.get(profile.id) ?? null;
    const actualPlan = getEffectivePlan(profile, subscription);
    const existing = existingByProfileId.get(profile.id) ?? null;

    return {
      profileId: profile.id,
      clerkUserId: profile.clerk_user_id,
      email: profile.email,
      displayName: profile.display_name,
      role: profile.role,
      profileStatus: profile.status,
      actualPlan,
      actualTier: appPlanToSubscriptionTier(actualPlan),
      existingAuthorizationStatus: existing?.authorization_status ?? null,
    };
  });
}

export async function getAdminSubscriptionTestDashboardData(
  searchQuery?: string,
): Promise<AdminSubscriptionTestDashboardData> {
  const supabase = getSupabaseAdminClient();

  const [accountsRes, auditRes, searchResults] = await Promise.all([
    supabase.rpc("list_internal_subscription_test_accounts"),
    supabase.rpc("list_internal_subscription_test_audit_logs", { p_limit: 100 }),
    searchQuery ? searchRegisteredUsersForSubscriptionTesting(searchQuery) : Promise.resolve([]),
  ]);

  if (
    (accountsRes.error && isMissingInternalSubscriptionTestingSchemaError(accountsRes.error)) ||
    (auditRes.error && isMissingInternalSubscriptionTestingSchemaError(auditRes.error))
  ) {
    return {
      accounts: [],
      auditLogs: [],
      searchResults,
      migrationPending: true,
    };
  }

  if (accountsRes.error) {
    throw new Error(`Failed to load subscription test accounts: ${accountsRes.error.message}`);
  }
  if (auditRes.error) {
    throw new Error(`Failed to load subscription test audit logs: ${auditRes.error.message}`);
  }

  const rawAccounts = (accountsRes.data ?? []) as InternalSubscriptionTestAccount[];
  const auditLogs = (auditRes.data ?? []) as InternalSubscriptionTestAuditLog[];

  if (rawAccounts.length === 0) {
    return {
      accounts: [],
      auditLogs,
      searchResults,
      migrationPending: false,
    };
  }

  const profileIds = rawAccounts.map((acc) => acc.profile_id);
  const [{ data: profilesData, error: profilesError }, { data: subsData, error: subsError }] =
    await Promise.all([
      supabase.from("profiles").select("*").in("id", profileIds),
      supabase.from("subscriptions").select("*").in("profile_id", profileIds),
    ]);

  if (profilesError) {
    throw new Error(`Failed to load profiles for test accounts: ${profilesError.message}`);
  }
  if (subsError) {
    throw new Error(`Failed to load subscriptions for test accounts: ${subsError.message}`);
  }

  const profileById = new Map<string, Profile>();
  for (const p of (profilesData ?? []) as Profile[]) {
    profileById.set(p.id, p);
  }
  const subByProfileId = new Map<string, Subscription>();
  for (const s of (subsData ?? []) as Subscription[]) {
    subByProfileId.set(s.profile_id, s);
  }

  const accounts: AdminManagedTestAccountView[] = [];
  for (const acc of rawAccounts) {
    const profile = profileById.get(acc.profile_id);
    if (!profile) {
      continue;
    }
    const subscription = subByProfileId.get(profile.id) ?? null;
    const actualPlan = getEffectivePlan(profile, subscription);
    const actualTier = appPlanToSubscriptionTier(actualPlan);
    const activeTestingTier = resolveActiveInternalSubscriptionTestingTier({
      profile,
      internalSubscriptionTestAccount: acc,
    });

    accounts.push({
      id: acc.id,
      profileId: acc.profile_id,
      clerkUserId: acc.clerk_user_id,
      email: profile.email,
      displayName: profile.display_name,
      profileStatus: profile.status,
      actualPlan,
      actualTier,
      testingTier: acc.testing_tier,
      effectiveTier: activeTestingTier ?? actualTier,
      authorizationStatus: acc.authorization_status,
      authorizedAt: acc.authorized_at,
      statusUpdatedAt: acc.status_updated_at,
      tierUpdatedAt: acc.tier_updated_at,
      updatedAt: acc.updated_at,
    });
  }

  return {
    accounts,
    auditLogs,
    searchResults,
    migrationPending: false,
  };
}

export async function adminSetInternalSubscriptionTestAuthorization(input: {
  targetProfileId: string;
  action: AdminSubscriptionTestAction;
  actorProfile: Profile;
  note?: string | null;
}): Promise<InternalSubscriptionTestAccount> {
  if (isWriteFreezeEnabled()) {
    throw new WriteFrozenError();
  }

  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.rpc(
    "admin_set_internal_subscription_test_authorization",
    {
      p_target_profile_id: input.targetProfileId,
      p_action: input.action,
      p_actor_profile_id: input.actorProfile.id,
      p_actor_clerk_user_id: input.actorProfile.clerk_user_id,
      p_actor_email: input.actorProfile.email,
      p_note: input.note?.trim() || null,
    },
  );

  if (error) {
    mapRpcMutationError(error);
  }

  return data as InternalSubscriptionTestAccount;
}

export async function testerSetInternalSubscriptionTestingTier(input: {
  profile: Profile;
  testingTier: SubscriptionTier;
}): Promise<InternalSubscriptionTestAccount> {
  if (isWriteFreezeEnabled()) {
    throw new WriteFrozenError();
  }

  if (!isValidInternalSubscriptionTestTier(input.testingTier)) {
    throw new AuthError("Invalid testing tier. Use free, pro, or power.", 400);
  }

  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.rpc(
    "tester_set_internal_subscription_testing_tier",
    {
      p_clerk_user_id: input.profile.clerk_user_id,
      p_profile_id: input.profile.id,
      p_testing_tier: input.testingTier,
      p_actor_email: input.profile.email,
    },
  );

  if (error) {
    mapRpcMutationError(error);
  }

  return data as InternalSubscriptionTestAccount;
}
