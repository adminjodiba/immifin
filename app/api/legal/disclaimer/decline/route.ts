import { clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireLightweightSession } from "@/lib/auth/requireUser";
import { invalidateCachedUniversalDisclaimerAcceptance } from "@/lib/legal/universalDisclaimerCache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isSessionAlreadyTerminatedError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const status = "status" in error ? Number((error as { status?: unknown }).status) : NaN;
  if (status === 404) return true;
  const message = error instanceof Error ? error.message : JSON.stringify(error);
  return /already.*revoked|already.*ended|session.*not found|resource_not_found/i.test(message);
}

/**
 * IMMIFIN-LEGAL-001C — Server-side Clerk session revocation for Decline & Logout.
 *
 * Irreversibly revokes the current Clerk session on Clerk's backend before
 * client cookie cleanup and hard navigation to `/`. Never writes to
 * `public.legal_session_acceptances`.
 */
export async function POST() {
  try {
    const session = await requireLightweightSession();
    const client = await clerkClient();

    try {
      await client.sessions.revokeSession(session.clerkSessionId);
    } catch (error: unknown) {
      if (!isSessionAlreadyTerminatedError(error)) {
        return NextResponse.json(
          {
            revoked: false,
            error:
              "Unable to revoke your active session. Protected access remains blocked. Please retry Decline & Logout.",
          },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        );
      }
    }

    invalidateCachedUniversalDisclaimerAcceptance(session.clerkUserId, session.clerkSessionId);

    return NextResponse.json(
      {
        revoked: true,
        sessionId: session.clerkSessionId,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    if (isAuthError(error)) {
      return authErrorResponse(error);
    }
    return NextResponse.json(
      {
        revoked: false,
        error: "Unable to complete logout. Protected access remains blocked.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
