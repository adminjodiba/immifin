import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import {
  createSavedScenario,
  listSavedScenariosForTier,
  resolveActivePublishedTaxRulesetForScenario,
} from "@/lib/finance/savedScenarioService";
import {
  savedScenarioLimit,
  validateScenarioName,
  validateTakeHomePaySavingsScenarioInput,
} from "@/lib/finance/savedScenarios";
import { validateStateSpecificInputsForTier } from "@/lib/finance/taxInputs";
import { requireCapability } from "@/lib/subscription/requireCapability";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";
const MAX_BODY_BYTES = 20_000;

async function requireScenarioUser() {
  const profileWithRelations = await requireCapability("accessFinanceTakeHomePayScenarioPlanning");
  const entitlement = resolveSubscriptionEntitlement({
    profile: profileWithRelations.profile,
    subscription: profileWithRelations.subscription,
    clerkUserId: profileWithRelations.profile.clerk_user_id,
    internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
  });
  if (entitlement.tier !== "pro" && entitlement.tier !== "power") {
    throw new AuthError("Saved scenarios require Pro.", 403);
  }
  return { profileId: profileWithRelations.profile.id, tier: entitlement.tier };
}

function errorResponse(error: unknown) {
  if (isAuthError(error)) return authErrorResponse(error);
  return NextResponse.json({ error: "Unable to complete the saved scenario request." }, { status: 500 });
}

export async function GET() {
  try {
    const user = await requireScenarioUser();
    const snapshot = await listSavedScenariosForTier(user.profileId, user.tier);
    return NextResponse.json(snapshot, {
      headers: {
        "Cache-Control": "private, no-store, max-age=0, must-revalidate",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) throw new AuthError("Scenario request is too large.", 400);
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) throw new AuthError("Scenario request is too large.", 400);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { throw new AuthError("Scenario request is invalid.", 400); }
    if (typeof body !== "object" || body === null || Array.isArray(body)) throw new AuthError("Scenario request is invalid.", 400);
    const record = body as Record<string, unknown>;
    if (Object.keys(record).some((key) => key !== "name" && key !== "input")) throw new AuthError("Scenario request is invalid.", 400);
    const name = validateScenarioName(record.name);
    if (!name.ok) throw new AuthError(name.error, 400);
    const requestedTaxYear =
      typeof record.input === "object" && record.input !== null && !Array.isArray(record.input)
        ? (record.input as Record<string, unknown>).taxYear
        : null;
    const boundRuleset =
      typeof requestedTaxYear === "number" && Number.isSafeInteger(requestedTaxYear)
        ? await resolveActivePublishedTaxRulesetForScenario(requestedTaxYear)
        : null;
    const scenario = validateTakeHomePaySavingsScenarioInput(record.input, boundRuleset);
    if (!scenario.ok) throw new AuthError(scenario.error, 400);
    const user = await requireScenarioUser();
    const tierCheck = validateStateSpecificInputsForTier(scenario.input.stateSpecificInputs, user.tier);
    if (!tierCheck.ok) throw new AuthError(tierCheck.error, 403);
    const saved = await createSavedScenario({
      profileId: user.profileId,
      tier: user.tier,
      name: name.name,
      scenarioInput: scenario.input,
      calculation: scenario.calculation,
      taxRulesetId: scenario.taxRulesetId,
    });
    const snapshot = await listSavedScenariosForTier(user.profileId, user.tier);
    return NextResponse.json(
      {
        scenario: saved,
        limit: savedScenarioLimit(user.tier),
        totalRetainedCount: snapshot.totalRetainedCount,
        hiddenRetainedCount: snapshot.hiddenRetainedCount,
        canSaveNew: snapshot.canSaveNew,
      },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}