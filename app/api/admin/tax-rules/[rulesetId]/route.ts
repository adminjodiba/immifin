export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { assertAdminTaxRulesetId, getAdminTaxRuleset, isAdminTaxRulesError } from "@/lib/finance/taxRules/adminTaxRules";

type RouteContext = { params: Promise<{ rulesetId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    await requireAdmin();
    const ruleset = await getAdminTaxRuleset(assertAdminTaxRulesetId((await context.params).rulesetId));
    if (!ruleset) {
      return NextResponse.json({ success: false, errorCode: "NOT_FOUND", errorMessage: "Tax ruleset not found." }, { status: 404 });
    }
    return NextResponse.json({ success: true, ruleset });
  } catch (error: unknown) {
    if (isAdminTaxRulesError(error)) {
      return NextResponse.json({ success: false, errorCode: error.code, errorMessage: error.message }, { status: error.status });
    }
    if (isAuthError(error)) return authErrorResponse(error);
    console.error("[admin-tax-rules] detail failed:", error);
    return NextResponse.json({ success: false, errorCode: "TAX_RULES_READ_FAILED", errorMessage: "Unable to load tax ruleset details." }, { status: 500 });
  }
}