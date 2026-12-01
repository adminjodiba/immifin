import { NextResponse } from "next/server";
import { AuthError, isAuthError } from "@/lib/auth/errors";
import { authErrorResponse } from "@/lib/auth/http";
import {
  deleteSavedScenario,
  getSavedScenarioById,
  renameSavedScenario,
  resolveSavedScenarioHistoricalRulesetForLoad,
} from "@/lib/finance/savedScenarioService";
import { validateScenarioName } from "@/lib/finance/savedScenarios";
import { requireCapability } from "@/lib/subscription/requireCapability";

export const runtime = "nodejs";
type Context = { params: Promise<Record<string, string>> };

async function profileId() {
  return (await requireCapability("accessFinanceTakeHomePayScenarioPlanning")).profile.id;
}
function errorResponse(error: unknown) {
  if (isAuthError(error)) return authErrorResponse(error);
  return NextResponse.json({ error: "Unable to complete the saved scenario request." }, { status: 500 });
}

export async function GET(_request: Request, context: Context) {
  try {
    const ownerProfileId = await profileId();
    const { scenarioId } = await context.params;
    const scenario = await getSavedScenarioById(ownerProfileId, scenarioId);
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

export async function PATCH(request: Request, context: Context) {
  try {
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null || Array.isArray(body) || Object.keys(body).some((key) => key !== "name")) throw new AuthError("Scenario request is invalid.", 400);
    const name = validateScenarioName((body as Record<string, unknown>).name);
    if (!name.ok) throw new AuthError(name.error, 400);
    const { scenarioId } = await context.params;
    const scenario = await renameSavedScenario({ profileId: await profileId(), scenarioId, name: name.name });
    return NextResponse.json({ scenario });
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    const { scenarioId } = await context.params;
    await deleteSavedScenario(await profileId(), scenarioId);
    return new NextResponse(null, { status: 204 });
  } catch (error) { return errorResponse(error); }
}