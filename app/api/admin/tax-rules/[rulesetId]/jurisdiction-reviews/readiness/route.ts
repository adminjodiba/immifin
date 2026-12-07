export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import {
  assertAdminTaxRulesetId,
  getAdminTaxRuleset,
  isAdminTaxRulesError,
  listAdminTaxRulesetVerifications,
} from "@/lib/finance/taxRules/adminTaxRules";
import { buildAdminV2JurisdictionReadiness } from "@/lib/finance/taxRules/adminV2JurisdictionReadiness";
import { readGovernedJurisdictionSnapshotWithStatus } from "@/lib/finance/taxRules/governedJurisdictionPublication";

type RouteContext = { params: Promise<{ rulesetId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    await requireAdmin();
    const id = assertAdminTaxRulesetId((await context.params).rulesetId);
    const ruleset = await getAdminTaxRuleset(id);
    if (!ruleset) {
      return NextResponse.json(
        { success: false, errorCode: "NOT_FOUND", errorMessage: "Tax ruleset not found." },
        { status: 404 },
      );
    }
    if (ruleset.schemaVersion !== 2) {
      return NextResponse.json(
        { success: true, readiness: null },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const [verificationResult, snapshotResult] = await Promise.all([
      listAdminTaxRulesetVerifications(id, { limit: 1, offset: 0 }).catch(() => null),
      readGovernedJurisdictionSnapshotWithStatus(id),
    ]);

    const readiness = buildAdminV2JurisdictionReadiness({
      detail: ruleset,
      currentVerification: verificationResult?.current ?? null,
      contractStatus: snapshotResult.status,
      snapshot: snapshotResult.snapshot,
    });

    return NextResponse.json(
      { success: true, readiness },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    if (isAuthError(error)) return authErrorResponse(error);
    if (isAdminTaxRulesError(error)) {
      return NextResponse.json(
        { success: false, errorCode: error.code, errorMessage: error.message },
        { status: error.status },
      );
    }
    console.error("[admin-tax-rules] V2 jurisdiction readiness failed:", error);
    return NextResponse.json(
      {
        success: false,
        errorCode: "JURISDICTION_READINESS_FAILED",
        errorMessage: "Unable to load V2 jurisdiction review readiness.",
      },
      { status: 500 },
    );
  }
}
