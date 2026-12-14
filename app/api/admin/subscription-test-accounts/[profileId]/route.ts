import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { createWriteFreezeResponse, isWriteFrozenError } from "@/lib/platform/writeFreeze";
import {
  adminSetInternalSubscriptionTestAuthorization,
  InternalSubscriptionTestingMigrationPendingError,
  type AdminSubscriptionTestAction,
} from "@/lib/subscription/internalSubscriptionTestingService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_PATCH_ACTIONS = new Set<AdminSubscriptionTestAction>([
  "enable",
  "disable",
  "revoke",
]);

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
  console.error("[admin/subscription-test-accounts/[profileId]] request failed:", error);
  return NextResponse.json(
    { error: "Unable to update subscription test account." },
    { status: 500, headers: NO_STORE_HEADERS },
  );
}

type RouteContext = {
  params: Promise<{ profileId: string }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const adminProfile = await requireAdmin();
    const { profileId } = await context.params;

    const normalizedProfileId = profileId?.trim() ?? "";
    if (!UUID_PATTERN.test(normalizedProfileId)) {
      throw new AuthError("Invalid target profile ID.", 400);
    }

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
    const allowedKeys = new Set(["action", "note"]);
    if (Object.keys(record).some((key) => !allowedKeys.has(key))) {
      throw new AuthError("Unexpected field in request body.", 400);
    }

    const actionRaw =
      typeof record.action === "string" ? record.action.trim().toLowerCase() : "";
    if (!VALID_PATCH_ACTIONS.has(actionRaw as AdminSubscriptionTestAction)) {
      throw new AuthError("Invalid action. Use enable, disable, or revoke.", 400);
    }

    const note =
      typeof record.note === "string" ? record.note.trim().slice(0, 300) : null;

    const account = await adminSetInternalSubscriptionTestAuthorization({
      targetProfileId: normalizedProfileId,
      action: actionRaw as AdminSubscriptionTestAction,
      actorProfile: adminProfile.profile,
      note,
    });

    return NextResponse.json({ account }, { headers: NO_STORE_HEADERS });
  } catch (error: unknown) {
    return handleError(error);
  }
}
