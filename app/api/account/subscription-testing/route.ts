import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/requireUser";
import { createWriteFreezeResponse, isWriteFrozenError } from "@/lib/platform/writeFreeze";
import {
  isInternalSubscriptionTestingActive,
  isValidInternalSubscriptionTestTier,
} from "@/lib/subscription/internalSubscriptionTesting";
import {
  InternalSubscriptionTestingMigrationPendingError,
  testerSetInternalSubscriptionTestingTier,
} from "@/lib/subscription/internalSubscriptionTestingService";
import {
  resolveProfileSubscriptionEntitlement,
  resolveSubscriptionEntitlement,
} from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
};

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
  console.error("[account/subscription-testing] request failed:", error);
  return NextResponse.json(
    { error: "Unable to process subscription testing request." },
    { status: 500, headers: NO_STORE_HEADERS },
  );
}

export async function GET() {
  try {
    const profileWithRelations = await requireUser();

    if (!isInternalSubscriptionTestingActive(profileWithRelations)) {
      throw new AuthError("Internal subscription testing is not enabled for this account.", 403);
    }

    const entitlement = resolveProfileSubscriptionEntitlement(profileWithRelations);
    const account = profileWithRelations.internalSubscriptionTestAccount!;

    return NextResponse.json(
      {
        authorized: true,
        authorizationStatus: account.authorization_status,
        actualTier: entitlement.actualTier,
        actualPlan: entitlement.actualPlan,
        testingTier: entitlement.internalSubscriptionTestingTier,
        effectiveTier: entitlement.tier,
        effectivePlan: entitlement.plan,
        tierUpdatedAt: account.tier_updated_at,
        statusUpdatedAt: account.status_updated_at,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error: unknown) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const profileWithRelations = await requireUser();

    // Server-side enforcement: active testing authorization required on every tier switch.
    if (!isInternalSubscriptionTestingActive(profileWithRelations)) {
      throw new AuthError("Internal subscription testing is not enabled for this account.", 403);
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
    const keys = Object.keys(record);
    // Reject unexpected keys (e.g., userId / profileId / clerkUserId spoofing attempts).
    if (keys.length !== 1 || keys[0] !== "tier") {
      throw new AuthError("Invalid request body. Only tier is accepted.", 400);
    }

    const normalized =
      typeof record.tier === "string" ? record.tier.trim().toLowerCase() : "";
    if (!isValidInternalSubscriptionTestTier(normalized)) {
      throw new AuthError("Invalid testing tier. Use free, pro, or power.", 400);
    }

    // Always operates exclusively on the authenticated user's own immutable identity.
    const updatedAccount = await testerSetInternalSubscriptionTestingTier({
      profile: profileWithRelations.profile,
      testingTier: normalized,
    });

    const entitlement = resolveSubscriptionEntitlement({
      profile: profileWithRelations.profile,
      subscription: profileWithRelations.subscription,
      clerkUserId: profileWithRelations.profile.clerk_user_id,
      internalSubscriptionTestAccount: updatedAccount,
    });

    return NextResponse.json(
      {
        tier: entitlement.tier,
        plan: entitlement.plan,
        actualTier: entitlement.actualTier,
        actualPlan: entitlement.actualPlan,
        testingTier: entitlement.internalSubscriptionTestingTier,
        effectiveTier: entitlement.tier,
        tierUpdatedAt: updatedAccount.tier_updated_at,
        internalSubscriptionTesting: {
          active: entitlement.internalSubscriptionTestingActive,
          authorized: entitlement.internalSubscriptionTestingActive,
          testingTier: entitlement.internalSubscriptionTestingTier,
        },
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error: unknown) {
    return handleError(error);
  }
}
