import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { isAdminTaxRulesError } from "@/lib/finance/taxRules/adminTaxRules";
import {
  AdminTaxRulesJurisdictionReviewError,
  adminTaxRulesJurisdictionReviews,
} from "@/lib/finance/taxRules/adminTaxRulesJurisdictionReviews";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ rulesetId: string }> };

function errorResponse(error: unknown) {
  if (isAuthError(error)) return authErrorResponse(error);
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
      errorMessage: "Unable to preflight technical verification bundle.",
    },
    { status: 500 },
  );
}

/**
 * Read-only server-side preflight validation for a Technical Verification Bundle.
 * Recomputes canonical SHA-256 over the submitted payload and verifies exact
 * ruleset and retained evidence lineage bindings without writing to the database.
 */
export async function POST(request: Request, context: RouteContext) {
  try {
    const preflight = await adminTaxRulesJurisdictionReviews.preflightTechnicalVerificationBundle(
      (await context.params).rulesetId,
      () => request.json().catch(() => null),
    );
    return NextResponse.json(
      { success: true, preflight },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
