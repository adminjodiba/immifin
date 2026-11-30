export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import {
  isAdminTaxRulesError,
  listAdminTaxRulesets,
  parseAdminTaxRulesListInput,
} from "@/lib/finance/taxRules/adminTaxRules";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const result = await listAdminTaxRulesets(parseAdminTaxRulesListInput(new URL(request.url).searchParams));
    return NextResponse.json({ success: true, ...result });
  } catch (error: unknown) {
    if (isAdminTaxRulesError(error)) {
      return NextResponse.json({ success: false, errorCode: error.code, errorMessage: error.message }, { status: error.status });
    }
    if (isAuthError(error)) return authErrorResponse(error);
    console.error("[admin-tax-rules] list failed:", error);
    return NextResponse.json({ success: false, errorCode: "TAX_RULES_READ_FAILED", errorMessage: "Unable to load tax rulesets." }, { status: 500 });
  }
}