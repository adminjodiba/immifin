import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import {
  deleteSavedScenario,
  getAccessibleSavedScenarioById,
  listSavedScenariosForTier,
  renameSavedScenario,
  replaceSavedScenario,
  resolveActivePublishedTaxRulesetForScenario,
  resolveSavedScenarioHistoricalRulesetForLoad,
} from "@/lib/finance/savedScenarioService";
import {
  savedScenarioLimit,
  validateReplaceSavedScenarioEnvelope,
  validateScenarioName,
  validateTakeHomePaySavingsScenarioInput,
} from "@/lib/finance/savedScenarios";
import { validateStateSpecificInputsForTier } from "@/lib/finance/taxInputs";
import { requireCapability } from "@/lib/subscription/requireCapability";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";
const MAX_BODY_BYTES = 20_000;
type Context = { params: Promise<Record<string, string>> };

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

export async function GET(_request: Request, context: Context) {
  try {
    const user = await requireScenarioUser();
    const { scenarioId } = await context.params;
    const scenario = await getAccessibleSavedScenarioById(user.profileId, scenarioId, user.tier);
    if (!scenario) {
      throw new AuthError("Saved scenario was not found.", 404);
    }
    const historicalRuleset = await resolveSavedScenarioHistoricalRulesetForLoad(scenario);
    return NextResponse.json(
      { scenario, historicalRuleset },
      {
        headers: {
          "Cache-Control": "private, no-store, max-age=0, must-revalidate",
        },
      },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request, context: Context) {
  try {
    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      throw new AuthError("Scenario update request is too large.", 400);
    }
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      throw new AuthError("Scenario update request is too large.", 400);
    }
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new AuthError("Scenario update request is invalid.", 400);
    }

    const envelope = validateReplaceSavedScenarioEnvelope(body);
    if (!envelope.ok) {
      throw new AuthError(envelope.error, 400);
    }

    // Recompute calculation and ruleset provenance strictly server-side; never trust
    // client-supplied calculations or ruleset identifiers.
    const requestedTaxYear = (envelope.input as Record<string, unknown>).taxYear;
    const boundRuleset =
      typeof requestedTaxYear === "number" && Number.isSafeInteger(requestedTaxYear)
        ? await resolveActivePublishedTaxRulesetForScenario(requestedTaxYear)
        : null;
    const recomputed = validateTakeHomePaySavingsScenarioInput(envelope.input, boundRuleset);
    if (!recomputed.ok) {
      throw new AuthError(recomputed.error, 400);
    }

    const user = await requireScenarioUser();
    const tierCheck = validateStateSpecificInputsForTier(recomputed.input.stateSpecificInputs, user.tier);
    if (!tierCheck.ok) {
      throw new AuthError(tierCheck.error, 403);
    }
    const { scenarioId } = await context.params;
    const accessible = await getAccessibleSavedScenarioById(user.profileId, scenarioId, user.tier);
    if (!accessible) {
      throw new AuthError("Saved scenario was not found.", 404);
    }
    const replaced = await replaceSavedScenario({
      profileId: user.profileId,
      tier: user.tier,
      expectedScenarioId: scenarioId,
      expectedUpdatedAt: envelope.expectedUpdatedAt,
      scenarioInput: recomputed.input,
      calculation: recomputed.calculation,
      taxRulesetId: recomputed.taxRulesetId,
    });
    const snapshot = await listSavedScenariosForTier(user.profileId, user.tier);

    return NextResponse.json({
      scenario: replaced,
      limit: savedScenarioLimit(user.tier),
      totalRetainedCount: snapshot.totalRetainedCount,
      hiddenRetainedCount: snapshot.hiddenRetainedCount,
      canSaveNew: snapshot.canSaveNew,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null || Array.isArray(body) || Object.keys(body).some((key) => key !== "name")) throw new AuthError("Scenario request is invalid.", 400);
    const name = validateScenarioName((body as Record<string, unknown>).name);
    if (!name.ok) throw new AuthError(name.error, 400);
    const user = await requireScenarioUser();
    const { scenarioId } = await context.params;
    const accessible = await getAccessibleSavedScenarioById(user.profileId, scenarioId, user.tier);
    if (!accessible) throw new AuthError("Saved scenario not found.", 404);
    const scenario = await renameSavedScenario({ profileId: user.profileId, scenarioId, name: name.name });
    return NextResponse.json({ scenario });
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    const user = await requireScenarioUser();
    const { scenarioId } = await context.params;
    const accessible = await getAccessibleSavedScenarioById(user.profileId, scenarioId, user.tier);
    if (!accessible) throw new AuthError("Saved scenario not found.", 404);
    await deleteSavedScenario(user.profileId, scenarioId);
    return new NextResponse(null, { status: 204 });
  } catch (error) { return errorResponse(error); }
}