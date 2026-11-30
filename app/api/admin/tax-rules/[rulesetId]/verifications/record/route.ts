export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import {
  isAdminTaxRulesSourceVerificationError,
  recordAdminTaxRulesetSourceVerification,
} from "@/lib/finance/taxRules/adminTaxRulesSourceVerification";

type RouteContext = { params: Promise<{ rulesetId: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await requireAdmin();
    const body: unknown = await request.json();
    const evidenceReport = typeof body === "object" && body !== null && "evidenceReport" in body
      ? (body as { evidenceReport?: unknown }).evidenceReport
      : undefined;
    const reviewerAttested = typeof body === "object" && body !== null && "reviewerAttested" in body
      ? (body as { reviewerAttested?: unknown }).reviewerAttested
      : false;
    const verification = await recordAdminTaxRulesetSourceVerification({
      rulesetId: (await context.params).rulesetId,
      evidenceReport,
      reviewerAttested,
      verifiedByClerkUserId: actor.profile.clerk_user_id,
    });
    return NextResponse.json({ success: true, verification }, { status: 201 });
  } catch (error: unknown) {
    if (isAdminTaxRulesSourceVerificationError(error)) return NextResponse.json({ success: false, errorCode: error.code, errorMessage: error.message }, { status: error.status });
    if (isAuthError(error)) return authErrorResponse(error);
    console.error("[admin-tax-rules] source verification recording failed:", error);
    return NextResponse.json({ success: false, errorCode: "VERIFICATION_FAILED", errorMessage: "Unable to record official-source verification evidence." }, { status: 500 });
  }
}