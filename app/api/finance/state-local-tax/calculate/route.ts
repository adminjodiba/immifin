import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/requireUser";
import { isSupportedFinanceStateCode } from "@/lib/geo/financeGeography";
import { evaluateStateLocalTaxServer } from "@/lib/finance/stateLocalTax/datasetService";
import type {
  StateLocalTaxAudienceTier,
  StateLocalTaxFilingStatus,
} from "@/lib/finance/stateLocalTax/types";
import { canAccessFinanceStateLocalTaxPrecision } from "@/lib/subscription/capabilities";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";

async function resolveOptionalAudienceTier(): Promise<StateLocalTaxAudienceTier> {
  try {
    const profileWithRelations = await requireUser();
    const { profile, subscription } = profileWithRelations;
    const { tier } = resolveSubscriptionEntitlement({
      profile,
      subscription,
      clerkUserId: profile.clerk_user_id,
      internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
    });
    return tier;
  } catch (error) {
    if (isAuthError(error) && error.status === 401) {
      return "public";
    }
    throw error;
  }
}

export async function POST(request: Request) {
  try {
    const tier = await resolveOptionalAudienceTier();
    const raw = await request.text();
    if (raw.length > 10_000) {
      throw new AuthError("Calculation request is too large.", 400);
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new AuthError("Calculation request is invalid JSON.", 400);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AuthError("Calculation request must be an object.", 400);
    }

    const payload = body as Record<string, unknown>;
    const taxYear = typeof payload.taxYear === "number" ? payload.taxYear : 2026;
    if (taxYear !== 2026) {
      throw new AuthError("Only taxYear 2026 is currently supported.", 400);
    }

    const filingStatusRaw = payload.filingStatus ?? "single";
    if (filingStatusRaw !== "single" && filingStatusRaw !== "marriedFilingJointly") {
      throw new AuthError("Filing status must be 'single' or 'marriedFilingJointly'.", 400);
    }
    const filingStatus: StateLocalTaxFilingStatus = filingStatusRaw;

    if (tier === "public" && filingStatus === "marriedFilingJointly") {
      throw new AuthError("Married Filing Jointly requires a Free, Pro, or Power account.", 403);
    }

    const loc = payload.location;
    if (!loc || typeof loc !== "object" || Array.isArray(loc)) {
      throw new AuthError("location is required.", 400);
    }
    const locObj = loc as Record<string, unknown>;
    const stateCodeRaw = typeof locObj.stateCode === "string" ? locObj.stateCode.trim().toUpperCase() : "";
    if (!isSupportedFinanceStateCode(stateCodeRaw)) {
      throw new AuthError("A valid U.S. state or DC code is required.", 400);
    }

    const countyFips =
      typeof locObj.countyFips === "string" && /^[0-9]{5}$/.test(locObj.countyFips.trim())
        ? locObj.countyFips.trim()
        : null;
    const countyName =
      typeof locObj.countyName === "string" && locObj.countyName.trim().length > 0
        ? locObj.countyName.trim().slice(0, 100)
        : null;
    const zipCode =
      typeof locObj.zipCode === "string" && /^[0-9]{5}$/.test(locObj.zipCode.trim())
        ? locObj.zipCode.trim()
        : null;

    if (tier === "public" && (countyFips || zipCode)) {
      throw new AuthError("County and ZIP lookups require signing in.", 403);
    }
    if (zipCode && (tier === "public" || tier === "free" || !canAccessFinanceStateLocalTaxPrecision(tier))) {
      throw new AuthError("ZIP-level lookup requires Pro or Power.", 403);
    }

    const result = await evaluateStateLocalTaxServer({
      taxYear,
      filingStatus,
      tier,
      location: {
        stateCode: stateCodeRaw,
        countyFips,
        countyName,
        zipCode,
      },
    });

    return NextResponse.json({ result }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json(
      { error: "Unable to evaluate State & Local Tax estimate." },
      { status: 503 },
    );
  }
}
