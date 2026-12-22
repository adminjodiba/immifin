import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/requireUser";
import {
  createSalaryLocationSavedScenario,
  listSalaryLocationSavedScenarios,
} from "@/lib/finance/salaryLocation/savedScenarios";
import { evaluateSalaryLocationComparisonServer } from "@/lib/finance/salaryLocation/serverService";
import { parseSalaryLocationComparisonInput } from "@/lib/finance/salaryLocation/validation";
import { createWriteFreezeResponse, isWriteFreezeEnabled } from "@/lib/platform/writeFreeze";
import {
  canAccessFinanceSalaryLocationDetails,
  canAccessFinanceSalaryLocationScenarios,
} from "@/lib/subscription/capabilities";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";

export async function GET() {
  try {
    const profileWithRelations = await requireUser();
    const { profile, subscription } = profileWithRelations;
    const { tier } = resolveSubscriptionEntitlement({
      profile,
      subscription,
      clerkUserId: profile.clerk_user_id,
      internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
    });

    if (!canAccessFinanceSalaryLocationScenarios(tier)) {
      return NextResponse.json(
        { error: "Saved comparison scenarios require Pro or Power." },
        { status: 403 },
      );
    }

    const quota = await listSalaryLocationSavedScenarios(profile.id, tier);
    return NextResponse.json(quota, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json({ error: "Unable to load saved scenarios." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    if (isWriteFreezeEnabled()) {
      return createWriteFreezeResponse();
    }

    const profileWithRelations = await requireUser();
    const { profile, subscription } = profileWithRelations;
    const { tier } = resolveSubscriptionEntitlement({
      profile,
      subscription,
      clerkUserId: profile.clerk_user_id,
      internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
    });

    if (!canAccessFinanceSalaryLocationScenarios(tier)) {
      return NextResponse.json(
        { error: "Saving comparison scenarios requires Pro or Power." },
        { status: 403 },
      );
    }

    const raw = await request.text();
    if (raw.length > 30_000) {
      throw new AuthError("Save scenario request is too large.", 400);
    }

    let body: { name?: unknown; input?: unknown };
    try {
      body = JSON.parse(raw) as { name?: unknown; input?: unknown };
    } catch {
      throw new AuthError("Save scenario request is invalid JSON.", 400);
    }

    if (typeof body?.name !== "string" || !body.input) {
      throw new AuthError("name and input are required.", 400);
    }

    // Never trust client-supplied calculation outputs: validate input & recompute server-side.
    const allowProFields = canAccessFinanceSalaryLocationDetails(tier);
    const validatedInput = parseSalaryLocationComparisonInput(body.input, allowProFields);
    const authoritativeResult = await evaluateSalaryLocationComparisonServer({
      input: validatedInput,
      tier,
    });

    const scenario = await createSalaryLocationSavedScenario({
      profileId: profile.id,
      tier,
      name: body.name,
      input: validatedInput,
      result: authoritativeResult,
    });

    return NextResponse.json(
      { scenario, result: authoritativeResult },
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json({ error: "Unable to save scenario." }, { status: 503 });
  }
}
