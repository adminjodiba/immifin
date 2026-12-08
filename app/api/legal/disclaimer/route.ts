import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireAuthenticatedSession } from "@/lib/auth/requireUser";
import {
  UNIVERSAL_DISCLAIMER_CANONICAL_SHA256,
  UNIVERSAL_DISCLAIMER_DOCUMENT,
  UNIVERSAL_DISCLAIMER_VERSION,
  resolveUniversalDisclaimerGateState,
} from "@/lib/legal/universalDisclaimer";
import {
  UniversalDisclaimerMigrationPendingError,
  getUniversalDisclaimerSessionAcceptance,
  recordUniversalDisclaimerSessionAcceptance,
} from "@/lib/legal/universalDisclaimerService";
import {
  createWriteFreezeResponse,
  isWriteFreezeEnabled,
  isWriteFrozenError,
} from "@/lib/platform/writeFreeze";

export const runtime = "nodejs";
const MAX_BODY_BYTES = 4_096;

function errorResponse(error: unknown) {
  if (isWriteFrozenError(error)) return createWriteFreezeResponse();
  if (error instanceof UniversalDisclaimerMigrationPendingError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (isAuthError(error)) return authErrorResponse(error);
  return NextResponse.json(
    { error: "Unable to process platform disclaimer acknowledgement." },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET() {
  try {
    const session = await requireAuthenticatedSession({ skipClerkUserFetch: true });
    const { acceptance, migrationPending } = await getUniversalDisclaimerSessionAcceptance({
      profileId: session.profileWithRelations.profile.id,
      clerkSessionId: session.clerkSessionId,
    });
    const gate = resolveUniversalDisclaimerGateState({
      clerkSessionId: session.clerkSessionId,
      acceptance,
      writeFreezeActive: isWriteFreezeEnabled(),
    });

    return NextResponse.json(
      {
        version: UNIVERSAL_DISCLAIMER_VERSION,
        contentSha256: UNIVERSAL_DISCLAIMER_CANONICAL_SHA256,
        document: UNIVERSAL_DISCLAIMER_DOCUMENT,
        sessionId: session.clerkSessionId,
        accepted: gate.status === "ACCEPTED",
        acceptance,
        gate,
        migrationPending,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireAuthenticatedSession({ skipClerkUserFetch: true });

    if (isWriteFreezeEnabled()) {
      return createWriteFreezeResponse();
    }

    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      throw new AuthError("Disclaimer acknowledgement request is too large.", 400);
    }
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      throw new AuthError("Disclaimer acknowledgement request is too large.", 400);
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new AuthError("Disclaimer acknowledgement request is invalid.", 400);
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new AuthError("Disclaimer acknowledgement request is invalid.", 400);
    }

    const record = body as Record<string, unknown>;
    if (record.acknowledged !== true) {
      throw new AuthError("Explicit acknowledgement confirmation is required.", 400);
    }
    if (record.version !== UNIVERSAL_DISCLAIMER_VERSION) {
      throw new AuthError(
        "Disclaimer version is outdated. Reload and review the current disclaimer.",
        409,
      );
    }
    if (record.contentSha256 !== UNIVERSAL_DISCLAIMER_CANONICAL_SHA256) {
      throw new AuthError(
        "Disclaimer content hash does not match the current legal disclosure.",
        409,
      );
    }

    const acceptance = await recordUniversalDisclaimerSessionAcceptance({
      profileId: session.profileWithRelations.profile.id,
      clerkUserId: session.clerkUserId,
      clerkSessionId: session.clerkSessionId,
    });

    const gate = resolveUniversalDisclaimerGateState({
      clerkSessionId: session.clerkSessionId,
      acceptance,
      writeFreezeActive: false,
    });

    return NextResponse.json(
      {
        accepted: gate.status === "ACCEPTED",
        sessionId: session.clerkSessionId,
        acceptance,
        gate,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
