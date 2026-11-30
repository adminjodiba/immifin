export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import {
  assertAdminTaxRulesetId,
  isAdminTaxRulesError,
  listAdminTaxRulesetVerifications,
  parseAdminTaxRulesVerificationListInput,
} from "@/lib/finance/taxRules/adminTaxRules";

type RouteContext = { params: Promise<{ rulesetId: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    await requireAdmin();
    const rulesetId = assertAdminTaxRulesetId((await context.params).rulesetId);
    const result = await listAdminTaxRulesetVerifications(
      rulesetId,
      parseAdminTaxRulesVerificationListInput(new URL(request.url).searchParams),
    );
    return NextResponse.json({ success: true, ...result });
  } catch (error: unknown) {
    if (isAdminTaxRulesError(error)) {
      return NextResponse.json({ success: false, errorCode: error.code, errorMessage: error.message }, { status: error.status });
    }
    if (isAuthError(error)) return authErrorResponse(error);
    console.error("[admin-tax-rules] verification history failed:", error);
    return NextResponse.json({ success: false, errorCode: "TAX_RULES_READ_FAILED", errorMessage: "Unable to load verification history." }, { status: 500 });
  }
}