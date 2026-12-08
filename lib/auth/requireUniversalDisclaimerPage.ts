import "server-only";

import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { isAuthError, isLegalDisclaimerRequiredError } from "@/lib/auth/errors";
import {
  assertUniversalDisclaimerAccepted,
  requireLightweightSession,
} from "@/lib/auth/requireUser";
import { buildDisclaimerRedirectHref } from "@/lib/legal/universalDisclaimer";
import { getCachedUniversalDisclaimerAcceptance } from "@/lib/legal/universalDisclaimerCache";

/**
 * Server Component gate for protected pages and workspace layouts.
 *
 * Ensures every authenticated Clerk session has acknowledged the active
 * Universal Disclaimer before rendering any protected UI.
 *
 * Fast path: if Clerk `auth()` verifies an active session whose immutable
 * acceptance record is already cached in memory for this exact
 * `(clerkUserId, clerkSessionId, version, contentSha256)`, returns immediately
 * with zero redundant database or external Clerk API round-trips.
 */
export async function requireUniversalDisclaimerForPage(nextPath?: string): Promise<void> {
  const { userId, sessionId } = await auth();
  if (!userId || !sessionId) {
    redirect("/login");
  }

  if (
    getCachedUniversalDisclaimerAcceptance({
      clerkUserId: userId,
      clerkSessionId: sessionId,
    })
  ) {
    return;
  }

  try {
    const session = await requireLightweightSession();
    await assertUniversalDisclaimerAccepted(session);
  } catch (error: unknown) {
    if (isLegalDisclaimerRequiredError(error)) {
      redirect(buildDisclaimerRedirectHref(nextPath));
    }
    if (isAuthError(error) && error.status === 401) {
      redirect("/login");
    }
    throw error;
  }
}
