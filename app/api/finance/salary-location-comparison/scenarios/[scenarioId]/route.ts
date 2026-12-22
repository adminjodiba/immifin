import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/requireUser";
import {
  deleteSalaryLocationSavedScenario,
  renameSalaryLocationSavedScenario,
} from "@/lib/finance/salaryLocation/savedScenarios";
import { createWriteFreezeResponse, isWriteFreezeEnabled } from "@/lib/platform/writeFreeze";
import { canAccessFinanceSalaryLocationScenarios } from "@/lib/subscription/capabilities";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ scenarioId: string }> },
) {
  try {
    if (isWriteFreezeEnabled()) {
      return createWriteFreezeResponse();
    }
    const { scenarioId } = await context.params;
    const profileWithRelations = await requireUser();
    const { profile, subscription } = profileWithRelations;
    const { tier } = resolveSubscriptionEntitlement({
      profile,
      subscription,
      clerkUserId: profile.clerk_user_id,
      internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
    });

    if (!canAccessFinanceSalaryLocationScenarios(tier)) {
      return NextResponse.json({ error: "Pro or Power required." }, { status: 403 });
    }

    const body = (await request.json()) as { name?: string };
    if (!body?.name) {
      throw new AuthError("name is required.", 400);
    }

    const scenario = await renameSalaryLocationSavedScenario({
      profileId: profile.id,
      tier,
      scenarioId,
      name: body.name,
    });

    return NextResponse.json({ scenario }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json({ error: "Unable to rename scenario." }, { status: 503 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ scenarioId: string }> },
) {
  try {
    if (isWriteFreezeEnabled()) {
      return createWriteFreezeResponse();
    }
    const { scenarioId } = await context.params;
    const profileWithRelations = await requireUser();
    const { profile, subscription } = profileWithRelations;
    const { tier } = resolveSubscriptionEntitlement({
      profile,
      subscription,
      clerkUserId: profile.clerk_user_id,
      internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
    });

    if (!canAccessFinanceSalaryLocationScenarios(tier)) {
      return NextResponse.json({ error: "Pro or Power required." }, { status: 403 });
    }

    await deleteSalaryLocationSavedScenario({
      profileId: profile.id,
      tier,
      scenarioId,
    });

    return NextResponse.json({ deleted: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json({ error: "Unable to delete scenario." }, { status: 503 });
  }
}
