export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { isAdminTaxRulesPublicationError, publishAdminTaxRuleset } from "@/lib/finance/taxRules/adminTaxRulesPublication";

type RouteContext = { params: Promise<{ rulesetId: string }> };

export async function POST(_request: Request, context: RouteContext) {
  try {
    const actor = await requireAdmin();
    const publication = await publishAdminTaxRuleset({
      rulesetId: (await context.params).rulesetId,
      publishedByClerkUserId: actor.profile.clerk_user_id,
    });
    return NextResponse.json({ success: true, publication }, { status: 200 });
  } catch (error: unknown) {
    if (isAdminTaxRulesPublicationError(error)) return NextResponse.json({ success: false, errorCode: error.code, errorMessage: error.message }, { status: error.status });
    if (isAuthError(error)) return authErrorResponse(error);
    console.error("[admin-tax-rules] publication failed:", error);
    return NextResponse.json({ success: false, errorCode: "PUBLICATION_FAILED", errorMessage: "Unable to publish the tax ruleset." }, { status: 500 });
  }
}