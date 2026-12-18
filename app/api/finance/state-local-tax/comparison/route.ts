import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/requireUser";
import { isSupportedFinanceStateCode } from "@/lib/geo/financeGeography";
import { evaluateStateLocalTaxComparisonServer } from "@/lib/finance/stateLocalTax/datasetService";
import type {
  StateLocalTaxFilingStatus,
  StateLocalTaxLocationInput,
} from "@/lib/finance/stateLocalTax/types";
import { canAccessFinanceStateLocalTaxComparison } from "@/lib/subscription/capabilities";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";

function parseLocation(raw: unknown, label: string): StateLocalTaxLocationInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new AuthError(`${label} is required.`, 400);
  }
  const obj = raw as Record<string, unknown>;
  const stateCode = typeof obj.stateCode === "string" ? obj.stateCode.trim().toUpperCase() : "";
  if (!isSupportedFinanceStateCode(stateCode)) {
    throw new AuthError(`${label} requires a valid U.S. state or DC code.`, 400);
  }
  const countyFips =
    typeof obj.countyFips === "string" && /^[0-9]{5}$/.test(obj.countyFips.trim())
      ? obj.countyFips.trim()
      : null;
  const countyName =
    typeof obj.countyName === "string" && obj.countyName.trim().length > 0
      ? obj.countyName.trim().slice(0, 100)
      : null;
  const zipCode =
    typeof obj.zipCode === "string" && /^[0-9]{5}$/.test(obj.zipCode.trim())
      ? obj.zipCode.trim()
      : null;

  return { stateCode, countyFips, countyName, zipCode };
}

export async function POST(request: Request) {
  try {
    const profileWithRelations = await requireUser();
    const { profile, subscription } = profileWithRelations;
    const { tier } = resolveSubscriptionEntitlement({
      profile,
      subscription,
      clerkUserId: profile.clerk_user_id,
      internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
    });

    if (!canAccessFinanceStateLocalTaxComparison(tier) || (tier !== "pro" && tier !== "power")) {
      throw new AuthError("Two-location tax comparison requires Pro or Power.", 403);
    }

    const raw = await request.text();
    if (raw.length > 12_000) {
      throw new AuthError("Comparison request is too large.", 400);
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new AuthError("Comparison request is invalid JSON.", 400);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AuthError("Comparison request must be an object.", 400);
    }

    const payload = body as Record<string, unknown>;
    if ("locationC" in payload || (Array.isArray(payload.locations) && payload.locations.length !== 2)) {
      throw new AuthError("Calculator #2 supports comparing strictly TWO locations.", 400);
    }

    const taxYear = typeof payload.taxYear === "number" ? payload.taxYear : 2026;
    if (taxYear !== 2026) {
      throw new AuthError("Only taxYear 2026 is currently supported.", 400);
    }

    const filingStatusRaw = payload.filingStatus ?? "single";
    if (filingStatusRaw !== "single" && filingStatusRaw !== "marriedFilingJointly") {
      throw new AuthError("Filing status must be 'single' or 'marriedFilingJointly'.", 400);
    }
    const filingStatus: StateLocalTaxFilingStatus = filingStatusRaw;

    const locationA = parseLocation(payload.locationA, "locationA");
    const locationB = parseLocation(payload.locationB, "locationB");

    const comparison = await evaluateStateLocalTaxComparisonServer({
      taxYear,
      filingStatus,
      tier,
      locationA,
      locationB,
    });

    return NextResponse.json({ comparison }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json(
      { error: "Unable to compare the selected locations." },
      { status: 503 },
    );
  }
}
