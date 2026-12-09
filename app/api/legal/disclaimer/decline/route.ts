import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import {
  invalidateCachedActiveProfileId,
  invalidateCachedUniversalDisclaimerAcceptance,
} from "@/lib/legal/universalDisclaimerCache";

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
 * IMMIFIN-LEGAL-001C / 001H — Fast, server-side Clerk session revocation for
 * Decline & Logout.
 *
 * Uses Clerk `auth()` directly (zero Supabase or profile lookups) to keep the
 * logout critical path lean and immune to database latency, irreversibly revokes
 * the active Clerk session via `clerkClient().sessions.revokeSession`, clears
 * server-side disclaimer/profile caches, and expires the `__session` cookie.
 * Never writes to `public.legal_session_acceptances`.
 */
export async function POST() {
  try {
    const { userId, sessionId } = await auth();

    if (!userId || !sessionId) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

    const client = await clerkClient();

    try {
      await client.sessions.revokeSession(sessionId);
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

    invalidateCachedUniversalDisclaimerAcceptance(userId, sessionId);
    invalidateCachedActiveProfileId(userId);

    const response = NextResponse.json(
      {
        revoked: true,
        sessionId,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );

    response.cookies.set("__session", "", {
      maxAge: 0,
      path: "/",
      sameSite: "lax",
    });

    return response;
  } catch {
    return NextResponse.json(
      {
        revoked: false,
        error: "Unable to complete logout. Protected access remains blocked.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
