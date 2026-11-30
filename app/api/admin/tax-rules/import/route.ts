export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import {
  importAdminTaxRulesCandidateUpload,
  isAdminTaxRulesCandidateImportError,
} from "@/lib/finance/taxRules/adminTaxRulesCandidateImport";

export async function POST(request: Request) {
  try {
    const actor = await requireAdmin();
    const candidate = await importAdminTaxRulesCandidateUpload(request, actor.profile.clerk_user_id);
    return NextResponse.json({ success: true, candidate }, { status: 201 });
  } catch (error: unknown) {
    if (isAdminTaxRulesCandidateImportError(error)) {
      return NextResponse.json({ success: false, errorCode: error.code, errorMessage: error.message }, { status: error.status });
    }
    if (isAuthError(error)) return authErrorResponse(error);
    console.error("[admin-tax-rules] candidate import failed:", error);
    return NextResponse.json({ success: false, errorCode: "IMPORT_FAILED", errorMessage: "Unable to import the tax-rules candidate." }, { status: 500 });
  }
}