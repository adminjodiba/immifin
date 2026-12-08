import { auth, currentUser } from "@clerk/nextjs/server";
import { AuthError, LegalDisclaimerRequiredError } from "@/lib/auth/errors";
import { isActiveProfileStatus, isAdminRole } from "@/lib/auth/roles";
import {
  isUniversalDisclaimerAcceptanceCurrent,
  UNIVERSAL_DISCLAIMER_VERSION,
} from "@/lib/legal/universalDisclaimer";
import {
  getCachedActiveProfileId,
  setCachedActiveProfileId,
} from "@/lib/legal/universalDisclaimerCache";
import { getUniversalDisclaimerSessionAcceptance } from "@/lib/legal/universalDisclaimerService";
import {
  getProfileByClerkId,
  getProfileWithRelationsByClerkId,
  touchProfileActivity,
  upsertProfileFromClerk,
} from "@/lib/supabase/profiles";
import type { ProfileWithRelations } from "@/lib/supabase/types";

export type AuthenticatedSessionContext = Readonly<{
  profileWithRelations: ProfileWithRelations;
  clerkUserId: string;
  clerkSessionId: string;
}>;

export type LightweightSessionContext = Readonly<{
  profileId: string;
  clerkUserId: string;
  clerkSessionId: string;
}>;

function getPrimaryEmail(user: NonNullable<Awaited<ReturnType<typeof currentUser>>>): string {
  const primaryEmail = user.emailAddresses.find(
    (email) => email.id === user.primaryEmailAddressId,
  )?.emailAddress;

  const fallbackEmail = user.emailAddresses[0]?.emailAddress;

  if (!primaryEmail && !fallbackEmail) {
    throw new AuthError("Authenticated user is missing an email address.", 401);
  }

  return (primaryEmail ?? fallbackEmail!).toLowerCase();
}

/**
 * Verifies an active Clerk session and loads/syncs the IMMIFIN profile WITHOUT
 * enforcing Universal Disclaimer session acknowledgement.
 *
 * Restricted strictly to authentication bootstrap, disclaimer acknowledgement,
 * and logout/session-status routes so they never deadlock or loop.
 */
export async function requireAuthenticatedSession(
  options?: Readonly<{ skipClerkUserFetch?: boolean }>,
): Promise<AuthenticatedSessionContext> {
  const { userId, sessionId } = await auth();

  if (!userId || !sessionId) {
    throw new AuthError("Authentication required.", 401);
  }

  let profileWithRelations = await getProfileWithRelationsByClerkId(userId);
  let clerkLastSignInAt: number | null = null;

  if (!profileWithRelations || !options?.skipClerkUserFetch) {
    const user = await currentUser();

    if (!user) {
      throw new AuthError("Authentication required.", 401);
    }

    clerkLastSignInAt = user.lastSignInAt;

    if (!profileWithRelations) {
      const profile = await upsertProfileFromClerk({
        clerkUserId: userId,
        email: getPrimaryEmail(user),
        displayName: user.fullName,
        avatarUrl: user.imageUrl,
      });

      profileWithRelations = await getProfileWithRelationsByClerkId(profile.clerk_user_id);
    }
  }

  if (!profileWithRelations) {
    throw new AuthError("Unable to load user profile.", 500);
  }

  if (!isActiveProfileStatus(profileWithRelations.profile.status)) {
    throw new AuthError("This account is not active.", 403);
  }

  setCachedActiveProfileId(userId, profileWithRelations.profile.id);

  void touchProfileActivity({
    profileId: profileWithRelations.profile.id,
    clerkLastSignInAt,
    storedLastLoginAt: profileWithRelations.profile.last_login_at,
  }).catch((error: unknown) => {
    console.error("[auth] failed to update profile activity timestamps:", error);
  });

  return {
    profileWithRelations,
    clerkUserId: userId,
    clerkSessionId: sessionId,
  };
}

/**
 * Low-latency authenticated session lookup for disclaimer routes and server
 * layout guards. Avoids external Clerk `currentUser()` calls, `immigration_profiles`/
 * `subscriptions` relation queries, and `touchProfileActivity` writes on the
 * acknowledgement critical path, falling back to full profile bootstrap only
 * for first-time users whose profile row does not yet exist.
 */
export async function requireLightweightSession(): Promise<LightweightSessionContext> {
  const { userId, sessionId } = await auth();

  if (!userId || !sessionId) {
    throw new AuthError("Authentication required.", 401);
  }

  const cachedProfileId = getCachedActiveProfileId(userId);
  if (cachedProfileId) {
    return {
      profileId: cachedProfileId,
      clerkUserId: userId,
      clerkSessionId: sessionId,
    };
  }

  const profile = await getProfileByClerkId(userId);
  if (!profile) {
    const bootstrapped = await requireAuthenticatedSession();
    return {
      profileId: bootstrapped.profileWithRelations.profile.id,
      clerkUserId: bootstrapped.clerkUserId,
      clerkSessionId: bootstrapped.clerkSessionId,
    };
  }

  if (!isActiveProfileStatus(profile.status)) {
    throw new AuthError("This account is not active.", 403);
  }

  setCachedActiveProfileId(userId, profile.id);

  return {
    profileId: profile.id,
    clerkUserId: userId,
    clerkSessionId: sessionId,
  };
}

/**
 * Verifies that the authenticated Clerk session has persisted an acceptance
 * record for the active Universal Disclaimer version and canonical SHA-256.
 *
 * Fails closed in production and whenever migration 034 is deployed. In
 * non-production environments where migration 034 is still pending Founder
 * authorization, allows existing DEV flows to remain operational while the
 * isolated preview validates the full gate.
 */
export async function assertUniversalDisclaimerAccepted(
  session: AuthenticatedSessionContext | LightweightSessionContext,
): Promise<void> {
  const profileId =
    "profileId" in session ? session.profileId : session.profileWithRelations.profile.id;
  const { acceptance, migrationPending } = await getUniversalDisclaimerSessionAcceptance({
    profileId,
    clerkUserId: session.clerkUserId,
    clerkSessionId: session.clerkSessionId,
  });

  if (migrationPending && process.env.NODE_ENV !== "production") {
    return;
  }

  if (!isUniversalDisclaimerAcceptanceCurrent(acceptance, session.clerkSessionId)) {
    throw new LegalDisclaimerRequiredError(
      `Platform disclaimer acknowledgement (${UNIVERSAL_DISCLAIMER_VERSION}) is required for this session.`,
    );
  }
}

export async function requireUser(): Promise<ProfileWithRelations> {
  const session = await requireAuthenticatedSession();
  await assertUniversalDisclaimerAccepted(session);
  return session.profileWithRelations;
}

/**
 * Authoritative admin gate for `/admin` and admin APIs.
 * Same check Personalization uses: `isAdminRole(profiles.role)`.
 */
export async function requireAdmin(): Promise<ProfileWithRelations> {
  const profileWithRelations = await requireUser();

  if (!isAdminRole(profileWithRelations.profile.role)) {
    throw new AuthError("Admin access required.", 403);
  }

  return profileWithRelations;
}
