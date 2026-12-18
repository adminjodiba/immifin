import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/requireUser";
import { resolveGovernedCalculatorBinding } from "@/lib/finance/savedScenarioService";
import { evaluateStateLocalTaxServer } from "@/lib/finance/stateLocalTax/datasetService";
import {
  deleteStateLocalTaxSavedScenario,
  getAccessibleStateLocalTaxSavedScenario,
  hasEntitledCompleteSnapshot,
  inspectStateLocalTaxScenarioLoad,
  renameStateLocalTaxSavedScenario,
  updateStateLocalTaxSavedScenarioInPlace,
  verifyStateLocalTaxHistoricalRuleset,
} from "@/lib/finance/stateLocalTax/savedScenarios";
import { canAccessFinanceStateLocalTaxPrecision } from "@/lib/subscription/capabilities";
import { resolveSubscriptionEntitlement } from "@/lib/subscription/resolveSubscriptionEntitlement";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ scenarioId: string }> };

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
};

async function requireSavedLocationUser() {
  const profileWithRelations = await requireUser();
  const { profile, subscription } = profileWithRelations;
  const { tier } = resolveSubscriptionEntitlement({
    profile,
    subscription,
    clerkUserId: profile.clerk_user_id,
    internalSubscriptionTestAccount: profileWithRelations.internalSubscriptionTestAccount,
  });
  if (!canAccessFinanceStateLocalTaxPrecision(tier)) {
    throw new AuthError("Saved locations require a Pro or Power plan.", 403);
  }
  return { profileId: profile.id, tier };
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireSavedLocationUser();
    const { scenarioId } = await context.params;
    const trimmedId = scenarioId?.trim();
    if (!trimmedId) {
      throw new AuthError("Saved location identifier is required.", 400);
    }

    const scenario = await getAccessibleStateLocalTaxSavedScenario(
      user.profileId,
      trimmedId,
      user.tier,
    );
    if (!scenario) {
      throw new AuthError("Saved location was not found.", 404);
    }

    const activeBinding = await resolveGovernedCalculatorBinding(scenario.taxYear);
    const activeRuleset = activeBinding
      ? {
          taxYear: activeBinding.ruleset.year,
          rulesetId: activeBinding.ruleset.id,
          rulesetVersion: activeBinding.ruleset.version,
        }
      : null;

    const inspection = inspectStateLocalTaxScenarioLoad(scenario, activeRuleset);

    if (inspection.status === "mismatch") {
      const historicalVerification = await verifyStateLocalTaxHistoricalRuleset(scenario);
      return NextResponse.json(
        {
          scenario,
          rulesetStatus: "mismatch" as const,
          originalTaxYear: inspection.originalTaxYear,
          originalVersion: inspection.originalVersion,
          latestTaxYear: inspection.latestTaxYear,
          latestVersion: inspection.latestVersion,
          historicalAvailable: historicalVerification.available,
          historicalUnavailableReason: historicalVerification.available
            ? null
            : historicalVerification.unavailableReason,
          historicalResult: historicalVerification.available ? scenario.result : null,
          latestAvailable: Boolean(activeBinding),
          latestUnavailableReason: activeBinding
            ? null
            : "Latest tax rules are temporarily unavailable.",
          result: null,
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    // Active rulesets match: return the saved calculation snapshot if complete for the
    // user's current entitlement tier (including historical property-tax trend for Pro/Power);
    // otherwise hydrate server-side so complete results display immediately without re-clicking Calculate.
    const completeResult = hasEntitledCompleteSnapshot(scenario, user.tier)
      ? scenario.result
      : await evaluateStateLocalTaxServer({
          taxYear: scenario.taxYear,
          filingStatus: scenario.filingStatus,
          tier: user.tier,
          location: scenario.location,
        });

    return NextResponse.json(
      {
        scenario,
        rulesetStatus: "match" as const,
        result: completeResult,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json(
      { error: "Unable to load saved location right now. Please try again." },
      { status: 503 },
    );
  }
}

export async function PUT(_request: Request, context: RouteContext) {
  try {
    const user = await requireSavedLocationUser();
    const { scenarioId } = await context.params;
    const trimmedId = scenarioId?.trim();
    if (!trimmedId) {
      throw new AuthError("Saved location identifier is required.", 400);
    }

    const scenario = await getAccessibleStateLocalTaxSavedScenario(
      user.profileId,
      trimmedId,
      user.tier,
    );
    if (!scenario) {
      throw new AuthError("Saved location was not found.", 404);
    }

    // Recompute strictly server-side against the active published ruleset and datasets
    const freshResult = await evaluateStateLocalTaxServer({
      taxYear: scenario.taxYear,
      filingStatus: scenario.filingStatus,
      tier: user.tier,
      location: scenario.location,
    });

    const updated = await updateStateLocalTaxSavedScenarioInPlace({
      profileId: user.profileId,
      tier: user.tier,
      scenarioId: scenario.id,
      result: freshResult,
    });

    if (!updated.ok) {
      throw new AuthError(updated.error, updated.status);
    }

    return NextResponse.json(
      {
        scenario: updated.scenario,
        result: freshResult,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json(
      { error: "Unable to update saved location right now. Please try again." },
      { status: 503 },
    );
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const user = await requireSavedLocationUser();
    const { scenarioId } = await context.params;
    const trimmedId = scenarioId?.trim();
    if (!trimmedId) {
      throw new AuthError("Saved location identifier is required.", 400);
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AuthError("Rename request is invalid JSON.", 400);
    }

    if (
      typeof body !== "object" ||
      body === null ||
      Array.isArray(body) ||
      typeof (body as Record<string, unknown>).name !== "string"
    ) {
      throw new AuthError("Location name is required.", 400);
    }

    const renamed = await renameStateLocalTaxSavedScenario({
      profileId: user.profileId,
      tier: user.tier,
      scenarioId: trimmedId,
      name: (body as Record<string, unknown>).name as string,
    });

    if (!renamed.ok) {
      throw new AuthError(renamed.error, renamed.status);
    }

    return NextResponse.json({ scenario: renamed.scenario }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json(
      { error: "Unable to rename saved location right now. Please try again." },
      { status: 503 },
    );
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { profile } = await requireUser();
    const { scenarioId } = await context.params;
    if (!scenarioId || scenarioId.trim().length === 0) {
      return NextResponse.json({ error: "scenarioId is required." }, { status: 400 });
    }

    const ok = await deleteStateLocalTaxSavedScenario(profile.id, scenarioId.trim());
    if (!ok) {
      return NextResponse.json({ error: "Unable to delete saved location." }, { status: 500 });
    }

    return NextResponse.json({ deleted: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (isAuthError(error)) return authErrorResponse(error);
    return NextResponse.json({ error: "Unable to delete saved location." }, { status: 503 });
  }
}
