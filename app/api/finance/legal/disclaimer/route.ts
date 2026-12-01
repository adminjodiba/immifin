import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/requireUser";
import {
  FINANCE_DISCLAIMER_CANONICAL_SHA256,
  FINANCE_DISCLAIMER_DOCUMENT,
  FINANCE_DISCLAIMER_RELEASE_GATE,
  FINANCE_DISCLAIMER_VERSION,
  isFinanceDisclaimerActive,
  resolveFinanceDisclaimerGateState,
} from "@/lib/finance/legal/financeDisclaimer";
import {
  FinanceDisclaimerMigrationPendingError,
  getLatestFinanceDisclaimerAcceptance,
  recordFinanceDisclaimerAcceptance,
} from "@/lib/finance/legal/financeDisclaimerService";
import {
  createWriteFreezeResponse,
  isWriteFreezeEnabled,
  isWriteFrozenError,
} from "@/lib/platform/writeFreeze";

export const runtime = "nodejs";
const MAX_BODY_BYTES = 4_096;

function errorResponse(error: unknown) {
  if (isWriteFrozenError(error)) return createWriteFreezeResponse();
  if (error instanceof FinanceDisclaimerMigrationPendingError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  if (isAuthError(error)) return authErrorResponse(error);
  return NextResponse.json({ error: "Unable to process Finance disclaimer acceptance." }, { status: 500 });
}

export async function GET() {
  try {
    const profileWithRelations = await requireUser();
    const { acceptance, migrationPending } = await getLatestFinanceDisclaimerAcceptance(
      profileWithRelations.profile.id,
    );
    const gate = resolveFinanceDisclaimerGateState({
      surface: "authenticated_finance",
      acceptance,
      writeFreezeActive: isWriteFreezeEnabled(),
    });
    return NextResponse.json(
      {
        active: isFinanceDisclaimerActive(),
        releaseGate: FINANCE_DISCLAIMER_RELEASE_GATE,
        document: FINANCE_DISCLAIMER_DOCUMENT,
        contentSha256: FINANCE_DISCLAIMER_CANONICAL_SHA256,
        acceptance,
        gate,
        migrationPending,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const profileWithRelations = await requireUser();
    if (!isFinanceDisclaimerActive()) {
      return NextResponse.json(
        {
          error: "Finance disclaimer is currently a draft pending Founder approval and is not yet active.",
          code: "FINANCE_DISCLAIMER_NOT_ACTIVE",
        },
        { status: 503 },
      );
    }
    if (isWriteFreezeEnabled()) {
      return createWriteFreezeResponse();
    }

    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      throw new AuthError("Disclaimer acceptance request is too large.", 400);
    }
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      throw new AuthError("Disclaimer acceptance request is too large.", 400);
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new AuthError("Disclaimer acceptance request is invalid.", 400);
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new AuthError("Disclaimer acceptance request is invalid.", 400);
    }
    const record = body as Record<string, unknown>;
    if (record.accepted !== true) {
      throw new AuthError("Explicit acceptance confirmation is required.", 400);
    }
    if (record.version !== FINANCE_DISCLAIMER_VERSION) {
      throw new AuthError("Disclaimer version is outdated. Reload and review the current disclaimer.", 409);
    }
    if (record.contentSha256 !== FINANCE_DISCLAIMER_CANONICAL_SHA256) {
      throw new AuthError("Disclaimer content hash does not match the current legal disclosure.", 409);
    }

    const acceptance = await recordFinanceDisclaimerAcceptance({
      profileId: profileWithRelations.profile.id,
      surface: "authenticated_finance",
    });
    const gate = resolveFinanceDisclaimerGateState({
      surface: "authenticated_finance",
      acceptance,
      writeFreezeActive: false,
    });
    return NextResponse.json({ acceptance, gate }, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}
