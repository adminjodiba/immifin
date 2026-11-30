import "server-only";

import { AuthError } from "@/lib/auth/errors";
import {
  TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY,
  savedScenarioLimit,
  type SavedScenario,
  type TakeHomePaySavingsScenarioCalculation,
  type TakeHomePaySavingsScenarioInput,
} from "@/lib/finance/savedScenarios";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

type ScenarioRow = {
  id: string;
  name: string;
  input: unknown;
  calculation: unknown;
  created_at: string;
};

function toSavedScenario(row: ScenarioRow): SavedScenario {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    input: row.input as TakeHomePaySavingsScenarioInput,
    calculation: row.calculation as TakeHomePaySavingsScenarioCalculation,
  };
}

export async function listSavedScenarios(profileId: string): Promise<SavedScenario[]> {
  const { data, error } = await getSupabaseAdminClient()
    .from("calculator_saved_scenarios")
    .select("id,name,input,calculation,created_at")
    .eq("profile_id", profileId)
    .eq("calculator_key", TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw new Error(`Unable to load saved scenarios: ${error.message}`);
  return (data as ScenarioRow[]).map(toSavedScenario);
}

export async function createSavedScenario(input: {
  profileId: string;
  tier: "pro" | "power";
  name: string;
  scenarioInput: TakeHomePaySavingsScenarioInput;
  calculation: TakeHomePaySavingsScenarioCalculation;
}): Promise<SavedScenario> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .rpc("create_calculator_saved_scenario", {
      p_profile_id: input.profileId,
      p_calculator_key: TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY,
      p_name: input.name,
      p_input: input.scenarioInput,
      p_calculation: input.calculation,
      p_allowed_limit: savedScenarioLimit(input.tier),
    })
    .single();
  if (error) {
    if (error.code === "P0001" && error.message === "SAVED_SCENARIO_LIMIT_REACHED") {
      throw new AuthError(`Your ${input.tier === "pro" ? "Pro" : "Power"} plan has reached its saved scenario limit.`, 409);
    }
    if (error.code === "23505") throw new AuthError("A saved scenario already uses that name.", 409);
    throw new Error(`Unable to save scenario: ${error.message}`);
  }
  return toSavedScenario(data as ScenarioRow);
}

export async function renameSavedScenario(input: { profileId: string; scenarioId: string; name: string }): Promise<SavedScenario> {
  const { data, error } = await getSupabaseAdminClient()
    .from("calculator_saved_scenarios")
    .update({ name: input.name })
    .eq("id", input.scenarioId)
    .eq("profile_id", input.profileId)
    .eq("calculator_key", TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY)
    .select("id,name,input,calculation,created_at")
    .maybeSingle();
  if (error) {
    if (error.code === "23505") throw new AuthError("A saved scenario already uses that name.", 409);
    throw new Error(`Unable to rename scenario: ${error.message}`);
  }
  if (!data) throw new AuthError("Saved scenario not found.", 404);
  return toSavedScenario(data as ScenarioRow);
}

export async function deleteSavedScenario(profileId: string, scenarioId: string): Promise<void> {
  const { data, error } = await getSupabaseAdminClient()
    .from("calculator_saved_scenarios")
    .delete()
    .eq("id", scenarioId)
    .eq("profile_id", profileId)
    .eq("calculator_key", TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(`Unable to delete scenario: ${error.message}`);
  if (!data) throw new AuthError("Saved scenario not found.", 404);
}