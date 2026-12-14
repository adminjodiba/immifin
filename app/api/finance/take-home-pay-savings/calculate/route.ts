import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/requireUser";
import { getAccessibleSavedScenarioById, resolveGovernedCalculatorBinding, resolveSavedScenarioBoundRulesetContext } from "@/lib/finance/savedScenarioService";
import { parseTakeHomePaySavingsScenarioInputStructure, validateTakeHomePaySavingsScenarioInput } from "@/lib/finance/savedScenarios";
import { canAccessFinanceTakeHomePayDetails } from "@/lib/subscription/capabilities";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";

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
    const maxBodyLength = 20_000;
    if (Number(request.headers.get("content-length")) > maxBodyLength) throw new AuthError("Calculation request is too large.", 400);
    const raw = await request.text();
    if (raw.length > maxBodyLength) throw new AuthError("Calculation request is too large.", 400);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { throw new AuthError("Calculation request is invalid.", 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new AuthError("Calculation request is invalid.", 400);
    const value = body as Record<string, unknown>;
    if (Object.keys(value).some((key) => key !== "input" && key !== "rulesetSha256" && key !== "scenarioId") ||
        typeof value.rulesetSha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.rulesetSha256) ||
        (value.scenarioId !== undefined && (typeof value.scenarioId !== "string" || !value.scenarioId))) {
      throw new AuthError("Calculation request is invalid.", 400);
    }
    const parsed = parseTakeHomePaySavingsScenarioInputStructure(value.input);
    if (!parsed.ok) throw new AuthError(parsed.error, 400);
    if (!canAccessFinanceTakeHomePayDetails(tier) && parsed.input.earner2AnnualW2IncomeCents !== null) {
      throw new AuthError("A second earner requires Pro.", 403);
    }

    let bound;
    if (typeof value.scenarioId === "string") {
      const scenario = await getAccessibleSavedScenarioById(profile.id, value.scenarioId, tier);
      if (!scenario) throw new AuthError("Saved scenario was not found.", 404);
      bound = await resolveSavedScenarioBoundRulesetContext(scenario);
    } else {
      bound = await resolveGovernedCalculatorBinding(parsed.input.taxYear);
    }
    if (!bound?.ruleset.stateIncomeTaxRulesets || bound.canonicalSha256 !== value.rulesetSha256 ||
        bound.ruleset.year !== parsed.input.taxYear) {
      throw new AuthError("The selected tax rules are unavailable. Reload before recalculating.", 409);
    }
    const calculated = validateTakeHomePaySavingsScenarioInput(parsed.input, bound, { tier });
    if (!calculated.ok) throw new AuthError(calculated.error, 400);
    return NextResponse.json({ result: calculated.result }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json({ error: "Unable to evaluate the selected tax rules." }, { status: 503 });
  }
}
