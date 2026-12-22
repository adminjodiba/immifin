import { NextResponse } from "next/server";
import { isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/requireUser";
import {
  isSupportedFinanceStateCode,
  listFinanceCountiesByState,
  resolveFinanceGeographyByZip,
} from "@/lib/geo/financeGeography";
import { canAccessFinanceSalaryLocationDetails } from "@/lib/subscription/capabilities";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const state = url.searchParams.get("state");
    const zip = url.searchParams.get("zip");
    const countyFips = url.searchParams.get("countyFips") ?? undefined;

    if (zip !== null) {
      const profileWithRelations = await requireUser();
      const { profile, subscription } = profileWithRelations;
      const { tier } = resolveSubscriptionEntitlement({
        profile,
        subscription,
        clerkUserId: profile.clerk_user_id,
        internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
      });

      if (!canAccessFinanceSalaryLocationDetails(tier)) {
        return NextResponse.json(
          { error: "ZIP and county precision requires Pro or Power." },
          { status: 403 },
        );
      }

      const resolution = await resolveFinanceGeographyByZip(zip, countyFips);
      return NextResponse.json(
        { resolution },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }

    if (state !== null) {
      if (!isSupportedFinanceStateCode(state)) {
        return NextResponse.json({ error: "Unsupported state code." }, { status: 400 });
      }
      const countyList = await listFinanceCountiesByState(state);
      return NextResponse.json(countyList, {
        headers: { "Cache-Control": "public, max-age=3600" },
      });
    }

    return NextResponse.json(
      { error: "Provide either a `state` or `zip` query parameter." },
      { status: 400 },
    );
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json(
      { error: "Unable to resolve geographic information." },
      { status: 503 },
    );
  }
}
