import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { listSavedScenarios, resolveGovernedCalculatorBinding, resolveSavedScenarioBoundRulesetContext } from "@/lib/finance/savedScenarioService";
import type { TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";
import { authErrorResponse } from "@/lib/auth/http";
import { parseTakeHomePaySavingsScenarioInputStructure, validateTakeHomePaySavingsScenarioInput } from "@/lib/finance/savedScenarios";
import type { TrustedTaxAuthorizationProvider } from "@/lib/finance/takeHomePay/trustedRuntimeTaxEngine";
import { calculateSavedScenarioComparison, calculateTakeHomePayComparison } from "@/lib/finance/takeHomePay/comparison";
import { requireCapability } from "@/lib/subscription/requireCapability";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";
const MAX_BODY_BYTES = 40_000;

function errorResponse(error: unknown) {
  if (isAuthError(error)) return authErrorResponse(error);
  return NextResponse.json({ error: "Unable to compare the selected scenarios." }, { status: 500 });
}

export async function POST(request: Request) {
  try {
    const profileWithRelations = await requireCapability("accessFinanceTakeHomePayScenarioPlanning");
    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) throw new AuthError("Comparison request is too large.", 400);
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) throw new AuthError("Comparison request is too large.", 400);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { throw new AuthError("Comparison request is invalid.", 400); }
    if (typeof body !== "object" || body === null || Array.isArray(body)) throw new AuthError("Comparison request is invalid.", 400);
    const record = body as Record<string, unknown>;
    if (Object.keys(record).length === 1 && Array.isArray(record.scenarioIds)) {
      if (record.scenarioIds.length < 2 || record.scenarioIds.length > 4 || record.scenarioIds.some((id) => typeof id !== "string" || !id)) throw new AuthError("Select between 2 and 4 saved scenarios to compare.", 400);
      if (new Set(record.scenarioIds).size !== record.scenarioIds.length) throw new AuthError("Each selected scenario must be unique.", 400);
      const savedById = new Map((await listSavedScenarios(profileWithRelations.profile.id)).map((scenario) => [scenario.id, scenario]));
      const scenarios = record.scenarioIds.map((id) => savedById.get(id));
      if (scenarios.some((scenario) => !scenario)) throw new AuthError("One or more selected scenarios are no longer available.", 409);
      const validScenarios = scenarios as NonNullable<typeof scenarios[number]>[];
      const rulesetsByScenarioId = new Map<string, TakeHomeTaxRuleset>();
      const providersByScenarioId = new Map<string, TrustedTaxAuthorizationProvider>();
      await Promise.all(
        validScenarios.map(async (scenario) => {
          const bound = await resolveSavedScenarioBoundRulesetContext(scenario);
          if (bound) rulesetsByScenarioId.set(scenario.id, bound.ruleset);
          if (bound?.authorizationProvider) providersByScenarioId.set(scenario.id, bound.authorizationProvider);
        }),
      );
      return NextResponse.json({ comparison: calculateSavedScenarioComparison(validScenarios, rulesetsByScenarioId, providersByScenarioId) }, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (Object.keys(record).some((key) => key !== "left" && key !== "right")) throw new AuthError("Comparison request is invalid.", 400);
    const entitlement = resolveSubscriptionEntitlement({
      profile: profileWithRelations.profile,
      subscription: profileWithRelations.subscription,
      clerkUserId: profileWithRelations.profile.clerk_user_id,
      internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
    });
    const leftInput = parseTakeHomePaySavingsScenarioInputStructure(record.left);
    const rightInput = parseTakeHomePaySavingsScenarioInputStructure(record.right);
    if (!leftInput.ok) throw new AuthError(leftInput.error, 400);
    if (!rightInput.ok) throw new AuthError(rightInput.error, 400);
    const leftBound = await resolveGovernedCalculatorBinding(leftInput.input.taxYear);
    const rightBound = leftInput.input.taxYear === rightInput.input.taxYear ? leftBound
      : await resolveGovernedCalculatorBinding(rightInput.input.taxYear);
    const left = validateTakeHomePaySavingsScenarioInput(leftInput.input, leftBound, { tier: entitlement.tier });
    const right = validateTakeHomePaySavingsScenarioInput(rightInput.input, rightBound, { tier: entitlement.tier });
    if (!left.ok) throw new AuthError(left.error, 400);
    if (!right.ok) throw new AuthError(right.error, 400);
    return NextResponse.json({ comparison: calculateTakeHomePayComparison(left.input, right.input, [leftBound, rightBound]) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
