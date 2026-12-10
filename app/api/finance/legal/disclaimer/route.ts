import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/requireUser";
import {
  FINANCE_DISCLAIMER_CANONICAL_SHA256,
  FINANCE_DISCLAIMER_DOCUMENT,
  FINANCE_DISCLAIMER_RELEASE_GATE,
  isFinanceDisclaimerActive,
} from "@/lib/finance/legal/financeDisclaimer";
import {
  FinanceDisclaimerMigrationPendingError,
  getLatestFinanceDisclaimerAcceptance,
} from "@/lib/finance/legal/financeDisclaimerService";
import {
  createWriteFreezeResponse,
  isWriteFreezeEnabled,
  isWriteFrozenError,
} from "@/lib/platform/writeFreeze";

export const runtime = "nodejs";

function errorResponse(error: unknown) {
  if (isWriteFrozenError(error)) return createWriteFreezeResponse();
  if (error instanceof FinanceDisclaimerMigrationPendingError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  if (isAuthError(error)) return authErrorResponse(error);
  return NextResponse.json({ error: "Unable to process Finance disclaimer request." }, { status: 500 });
}

/**
 * IMMIFIN-LEGAL-002 — Read-only historical Finance disclaimer status.
 * The separate Finance disclaimer acceptance gate is retired and superseded by
 * the Universal Disclaimer (V1.2, including Terms of Use consent). Historical
 * acceptance records in `finance_legal_acceptances` remain preserved intact.
 */
export async function GET() {
  try {
    const profileWithRelations = await requireUser();
    const { acceptance, migrationPending } = await getLatestFinanceDisclaimerAcceptance(
      profileWithRelations.profile.id,
    );
    return NextResponse.json(
      {
        active: isFinanceDisclaimerActive(),
        retired: true,
        supersededBy: "UNIVERSAL_DISCLAIMER",
        releaseGate: FINANCE_DISCLAIMER_RELEASE_GATE,
        document: FINANCE_DISCLAIMER_DOCUMENT,
        contentSha256: FINANCE_DISCLAIMER_CANONICAL_SHA256,
        acceptance,
        migrationPending,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * IMMIFIN-LEGAL-002 — Separate Finance disclaimer acceptance submission is retired.
 * All mandatory legal and Terms of Use acceptance is handled exclusively by the
 * Universal Disclaimer (`/disclaimer` & `/api/legal/disclaimer`).
 */
export async function POST() {
  try {
    await requireUser();
    if (isWriteFreezeEnabled()) {
      return createWriteFreezeResponse();
    }
    return NextResponse.json(
      {
        error:
          "Separate Finance disclaimer acceptance has been retired. Legal and Terms of Use consent is enforced by the Universal Disclaimer.",
        code: "FINANCE_DISCLAIMER_GATE_RETIRED",
        supersededBy: "UNIVERSAL_DISCLAIMER",
      },
      { status: 410, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
