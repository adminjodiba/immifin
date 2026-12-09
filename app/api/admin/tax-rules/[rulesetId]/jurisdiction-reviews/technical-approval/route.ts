import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { isAdminTaxRulesError } from "@/lib/finance/taxRules/adminTaxRules";
import {
  AdminTaxRulesJurisdictionReviewError,
  adminTaxRulesJurisdictionReviews,
} from "@/lib/finance/taxRules/adminTaxRulesJurisdictionReviews";
import { createWriteFreezeResponse, isWriteFrozenError } from "@/lib/platform/writeFreeze";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ rulesetId: string }> };

function errorResponse(error: unknown) {
  if (isAuthError(error)) return authErrorResponse(error);
  if (isWriteFrozenError(error)) return createWriteFreezeResponse();
  if (error instanceof AdminTaxRulesJurisdictionReviewError || isAdminTaxRulesError(error)) {
    return NextResponse.json(
      { success: false, errorCode: error.code, errorMessage: error.message },
      { status: error.status },
    );
  }
  return NextResponse.json(
    {
      success: false,
      errorCode: "REVIEW_OPERATION_FAILED",
      errorMessage: "Unable to record technical verification approval.",
    },
    { status: 500 },
  );
}

/**
 * Records TECHNICAL_FOUNDER_VERIFIED approval(s) through the restricted
 * `record_technical_finance_jurisdiction_approval` RPC after full server-side
 * bundle content & lineage validation. Fails closed whenever migration 035 is
 * unapplied, technical authorization is disabled, write-freeze is active, or
 * bundle validation fails.
 */
export async function POST(request: Request, context: RouteContext) {
  try {
    const result = await adminTaxRulesJurisdictionReviews.recordTechnicalApprovalFromRequest(
      (await context.params).rulesetId,
      () => request.json().catch(() => null),
    );
    return NextResponse.json(
      {
        success: true,
        event: result.events[0] ?? null,
        events: result.events,
        approvedCount: result.approvedCount,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
