import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/requireUser";
import { evaluateSalaryLocationComparisonServer } from "@/lib/finance/salaryLocation/serverService";
import type { SalaryLocationAudienceTier } from "@/lib/finance/salaryLocation/types";
import { parseSalaryLocationComparisonInput } from "@/lib/finance/salaryLocation/validation";
import { canAccessFinanceSalaryLocationDetails } from "@/lib/subscription/capabilities";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";

async function resolveOptionalAudienceTier(): Promise<SalaryLocationAudienceTier> {
  try {
    const profileWithRelations = await requireUser();
    const { profile, subscription } = profileWithRelations;
    const { tier } = resolveSubscriptionEntitlement({
      profile,
      subscription,
      clerkUserId: profile.clerk_user_id,
      internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
    });
    return tier;
  } catch (error) {
    if (isAuthError(error) && error.status === 401) {
      return "public";
    }
    throw error;
  }
}

export async function POST(request: Request) {
  try {
    const tier = await resolveOptionalAudienceTier();
    const allowProFields =
      tier !== "public" && tier !== "free" && canAccessFinanceSalaryLocationDetails(tier);

    const raw = await request.text();
    if (raw.length > 25_000) {
      throw new AuthError("Calculation request is too large.", 400);
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new AuthError("Calculation request is invalid JSON.", 400);
    }

    const input = parseSalaryLocationComparisonInput(body, allowProFields);
    const result = await evaluateSalaryLocationComparisonServer({ input, tier });

    return NextResponse.json({ result }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json(
      { error: "Unable to evaluate Salary & Location Comparison." },
      { status: 503 },
    );
  }
}
