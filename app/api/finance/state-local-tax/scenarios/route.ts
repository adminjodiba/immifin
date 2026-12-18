import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/requireUser";
import { isSupportedFinanceStateCode } from "@/lib/geo/financeGeography";
import { evaluateStateLocalTaxServer } from "@/lib/finance/stateLocalTax/datasetService";
import {
  createStateLocalTaxSavedScenario,
  listStateLocalTaxSavedScenarios,
} from "@/lib/finance/stateLocalTax/savedScenarios";
import type { StateLocalTaxFilingStatus } from "@/lib/finance/stateLocalTax/types";
import { canAccessFinanceStateLocalTaxPrecision } from "@/lib/subscription/capabilities";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";

export async function GET() {
  try {
    const profileWithRelations = await requireUser();
    const { profile, subscription } = profileWithRelations;
    const { tier } = resolveSubscriptionEntitlement({
      profile,
      subscription,
      clerkUserId: profile.clerk_user_id,
      internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
    });

    const quota = await listStateLocalTaxSavedScenarios(profile.id, tier);
    return NextResponse.json(quota, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json({ error: "Unable to load saved locations." }, { status: 503 });
  }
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

    if (!canAccessFinanceStateLocalTaxPrecision(tier)) {
      throw new AuthError("Saving locations requires Pro or Power.", 403);
    }

    const raw = await request.text();
    if (raw.length > 12_000) {
      throw new AuthError("Save request is too large.", 400);
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new AuthError("Save request is invalid JSON.", 400);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AuthError("Save request must be an object.", 400);
    }

    const payload = body as Record<string, unknown>;
    const name = typeof payload.name === "string" ? payload.name : "";
    const taxYear = typeof payload.taxYear === "number" ? payload.taxYear : 2026;
    const filingStatusRaw = payload.filingStatus ?? "single";
    if (filingStatusRaw !== "single" && filingStatusRaw !== "marriedFilingJointly") {
      throw new AuthError("Invalid filing status.", 400);
    }
    const filingStatus: StateLocalTaxFilingStatus = filingStatusRaw;

    const loc = payload.location;
    if (!loc || typeof loc !== "object" || Array.isArray(loc)) {
      throw new AuthError("location is required.", 400);
    }
    const locObj = loc as Record<string, unknown>;
    const stateCode = typeof locObj.stateCode === "string" ? locObj.stateCode.trim().toUpperCase() : "";
    if (!isSupportedFinanceStateCode(stateCode)) {
      throw new AuthError("A valid U.S. state or DC code is required.", 400);
    }

    const result = await evaluateStateLocalTaxServer({
      taxYear,
      filingStatus,
      tier,
      location: {
        stateCode,
        countyFips:
          typeof locObj.countyFips === "string" && /^[0-9]{5}$/.test(locObj.countyFips.trim())
            ? locObj.countyFips.trim()
            : null,
        countyName: typeof locObj.countyName === "string" ? locObj.countyName.trim().slice(0, 100) : null,
        zipCode:
          typeof locObj.zipCode === "string" && /^[0-9]{5}$/.test(locObj.zipCode.trim())
            ? locObj.zipCode.trim()
            : null,
      },
    });

    const created = await createStateLocalTaxSavedScenario({
      profileId: profile.id,
      tier,
      name,
      result,
    });
    if (!created.ok) {
      throw new AuthError(created.error, created.status);
    }

    return NextResponse.json(
      { id: created.scenarioId, result },
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json({ error: "Unable to save location lookup." }, { status: 503 });
  }
}
