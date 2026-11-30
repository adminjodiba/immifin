export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import {
  isAdminTaxRulesUploadError,
  previewAdminTaxRulesUpload,
} from "@/lib/finance/taxRules/adminTaxRulesUploadPreview";

export async function POST(request: Request) {
  try {
    await requireAdmin();
    const preview = await previewAdminTaxRulesUpload(request);
    return NextResponse.json({ success: true, preview });
  } catch (error: unknown) {
    if (isAdminTaxRulesUploadError(error)) {
      return NextResponse.json({ success: false, errorCode: error.code, errorMessage: error.message }, { status: error.status });
    }
    if (isAuthError(error)) return authErrorResponse(error);
    console.error("[admin-tax-rules] upload preview failed:", error);
    return NextResponse.json({ success: false, errorCode: "UPLOAD_PREVIEW_FAILED", errorMessage: "Unable to validate the uploaded tax rules file." }, { status: 500 });
  }
}