import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { isAdminTaxRulesError } from "@/lib/finance/taxRules/adminTaxRules";
import { AdminTaxRulesJurisdictionReviewError, adminTaxRulesJurisdictionReviews } from "@/lib/finance/taxRules/adminTaxRulesJurisdictionReviews";
import { createWriteFreezeResponse, isWriteFrozenError } from "@/lib/platform/writeFreeze";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ rulesetId: string }> };

function errorResponse(error: unknown) {
  if (isAuthError(error)) return authErrorResponse(error);
  if (isWriteFrozenError(error)) return createWriteFreezeResponse();
  if (error instanceof AdminTaxRulesJurisdictionReviewError || isAdminTaxRulesError(error)) {
    return NextResponse.json({ success: false, errorCode: error.code, errorMessage: error.message }, { status: error.status });
  }
  return NextResponse.json({ success: false, errorCode: "REVIEW_OPERATION_FAILED" }, { status: 500 });
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const histories = await adminTaxRulesJurisdictionReviews.list(
      (await context.params).rulesetId, new URL(request.url).searchParams,
    );
    return NextResponse.json({ success: true, items: histories }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const event = await adminTaxRulesJurisdictionReviews.append(
      (await context.params).rulesetId, () => request.json().catch(() => null),
    );
    return NextResponse.json({ success: true, event }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
