import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { createWriteFreezeResponse, isWriteFrozenError } from "@/lib/platform/writeFreeze";
import {
  adminSetInternalSubscriptionTestAuthorization,
  getAdminSubscriptionTestDashboardData,
  InternalSubscriptionTestingMigrationPendingError,
} from "@/lib/subscription/internalSubscriptionTestingService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function handleError(error: unknown): NextResponse {
  if (isWriteFrozenError(error)) {
    return createWriteFreezeResponse();
  }
  if (error instanceof InternalSubscriptionTestingMigrationPendingError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status, headers: NO_STORE_HEADERS },
    );
  }
  if (isAuthError(error)) {
    return authErrorResponse(error);
  }
  console.error("[admin/subscription-test-accounts] request failed:", error);
  return NextResponse.json(
    { error: "Unable to process subscription test account request." },
    { status: 500, headers: NO_STORE_HEADERS },
  );
}

export async function GET(request: Request) {
  try {
    await requireAdmin();

    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q")?.trim() ?? "";

    const data = await getAdminSubscriptionTestDashboardData(query || undefined);
    return NextResponse.json(data, { headers: NO_STORE_HEADERS });
  } catch (error: unknown) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    const adminProfile = await requireAdmin();

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AuthError("Invalid JSON request body.", 400);
    }

    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new AuthError("Invalid request body.", 400);
    }

    const record = body as Record<string, unknown>;
    const allowedKeys = new Set(["profileId", "note"]);
    if (Object.keys(record).some((key) => !allowedKeys.has(key))) {
      throw new AuthError("Unexpected field in request body.", 400);
    }

    const profileId = typeof record.profileId === "string" ? record.profileId.trim() : "";
    if (!UUID_PATTERN.test(profileId)) {
      throw new AuthError("A valid registered user profile ID is required.", 400);
    }

    const note =
      typeof record.note === "string" ? record.note.trim().slice(0, 300) : null;

    const account = await adminSetInternalSubscriptionTestAuthorization({
      targetProfileId: profileId,
      action: "authorize",
      actorProfile: adminProfile.profile,
      note,
    });

    return NextResponse.json({ account }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error: unknown) {
    return handleError(error);
  }
}
