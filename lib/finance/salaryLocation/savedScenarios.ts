import "server-only";
import { presentSalaryLocationSnapshot } from "@/lib/finance/salaryLocation/calculate";
import { AuthError } from "@/lib/auth/errors";
import {
  SAVED_SCENARIO_NAME_MAX_LENGTH,
  type BoundTaxRulesetForScenario,
  savedScenarioLimit,
  sortSavedScenariosByActivity,
  validateScenarioName,
} from "@/lib/finance/savedScenarios";
import { resolveGovernedCalculatorBinding } from "@/lib/finance/savedScenarioService";
import {
  SALARY_LOCATION_CALCULATOR_KEY,
  type SalaryLocationComparisonInput,
  type SalaryLocationComparisonResult,
} from "@/lib/finance/salaryLocation/types";
import type { SubscriptionTier } from "@/lib/subscription/tiers";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export type SalaryLocationSavedScenario = Readonly<{
  id: string;
  name: string;
  calculatorKey: typeof SALARY_LOCATION_CALCULATOR_KEY;
  input: SalaryLocationComparisonInput;
  result: SalaryLocationComparisonResult;
  createdAt: string;
  updatedAt?: string;
  taxRulesetId?: string | null;
  rulesetVersion?: string | null;
}>;

export type SalaryLocationSavedScenarioQuota = Readonly<{
  scenarios: readonly SalaryLocationSavedScenario[];
  limit: number;
  totalRetainedCount: number;
  hiddenRetainedCount: number;
  canSaveNew: boolean;
}>;

type DbScenarioRow = {
  id: string;
  name: string;
  calculator_key: string;
  tax_ruleset_id?: string | null;
  input: SalaryLocationComparisonInput;
  calculation: SalaryLocationComparisonResult;
  created_at: string;
  updated_at?: string | null;
};

function mapRow(row: DbScenarioRow): SalaryLocationSavedScenario {
  return {
    id: row.id,
    name: row.name,
    calculatorKey: SALARY_LOCATION_CALCULATOR_KEY,
    input: row.input,
    result: presentSalaryLocationSnapshot(row.calculation),
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? undefined,
    taxRulesetId: typeof row.tax_ruleset_id === "string" ? row.tax_ruleset_id : null,
    rulesetVersion: row.calculation?.provenance?.taxRulesetVersion ?? null,
  };
}

export async function listSalaryLocationSavedScenarios(
  profileId: string,
  tier: SubscriptionTier,
): Promise<SalaryLocationSavedScenarioQuota> {
  const limit = savedScenarioLimit(tier);
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("calculator_saved_scenarios")
    .select("id, name, calculator_key, tax_ruleset_id, input, calculation, created_at, updated_at")
    .eq("profile_id", profileId)
    .eq("calculator_key", SALARY_LOCATION_CALCULATOR_KEY);

  if (error) {
    throw new AuthError("Unable to load saved scenarios.", 503);
  }

  const mapped = sortSavedScenariosByActivity((data ?? []).map((r) => mapRow(r as DbScenarioRow)));
  const totalRetainedCount = mapped.length;
  const accessible = mapped.slice(0, limit);
  return {
    scenarios: accessible,
    limit,
    totalRetainedCount,
    hiddenRetainedCount: Math.max(0, totalRetainedCount - accessible.length),
    canSaveNew: totalRetainedCount < limit,
  };
}

/** Match the existing ruleset-bound save RPC contract used by Calculator #2. */
export function buildSalaryLocationSavedScenarioRpcPayload(params: {
  readonly profileId: string;
  readonly name: string;
  readonly input: SalaryLocationComparisonInput;
  readonly result: SalaryLocationComparisonResult;
  readonly limit: number;
  readonly binding: BoundTaxRulesetForScenario;
}) {
  const { result, binding } = params;
  if (
    result.taxYear !== params.input.taxYear ||
    result.taxYear !== binding.ruleset.year ||
    result.provenance.taxRulesetId !== binding.ruleset.id ||
    result.provenance.taxRulesetVersion !== binding.ruleset.version ||
    result.provenance.taxRulesetCanonicalSha256 !== binding.canonicalSha256
  ) {
    throw new AuthError("Tax rules changed during calculation. Compare again before saving.", 409);
  }
  return {
    p_profile_id: params.profileId,
    p_calculator_key: SALARY_LOCATION_CALCULATOR_KEY,
    p_name: params.name,
    p_input: params.input,
    p_calculation: {
      ...result,
      rulesetId: binding.ruleset.id,
      rulesetVersion: binding.ruleset.version,
      rulesetCanonicalSha256: binding.canonicalSha256,
    },
    p_allowed_limit: params.limit,
    p_tax_ruleset_id: binding.databaseId,
  };
}

export async function createSalaryLocationSavedScenario(params: {
  readonly profileId: string;
  readonly tier: SubscriptionTier;
  readonly name: string;
  readonly input: SalaryLocationComparisonInput;
  readonly result: SalaryLocationComparisonResult;
}): Promise<SalaryLocationSavedScenario> {
  const nameValidation = validateScenarioName(params.name);
  if (!nameValidation.ok) {
    throw new AuthError(
      nameValidation.error ?? `Scenario name must be 1–${SAVED_SCENARIO_NAME_MAX_LENGTH} characters.`,
      400,
    );
  }

  const limit = savedScenarioLimit(params.tier);
  if (limit <= 0) {
    throw new AuthError("Saving comparison scenarios requires Pro or Power.", 403);
  }

  const binding = await resolveGovernedCalculatorBinding(params.input.taxYear);
  if (!binding) {
    throw new AuthError("Tax rules are temporarily unavailable. Please try again shortly.", 503);
  }
  const payload = buildSalaryLocationSavedScenarioRpcPayload({
    ...params,
    name: nameValidation.name,
    limit,
    binding,
  });
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.rpc("create_calculator_saved_scenario", payload).single();

  if (error || !data) {
    if (error?.code === "P0001" && error.message === "SAVED_SCENARIO_LIMIT_REACHED") {
      throw new AuthError(`You have reached your plan's limit of ${limit} saved scenarios for this calculator.`, 409);
    }
    if (error?.code === "23505") {
      throw new AuthError("A saved scenario already uses that name. Choose a different name.", 409);
    }
    throw new AuthError("Unable to save scenario.", 503);
  }

  return mapRow(data as DbScenarioRow);
}

export async function renameSalaryLocationSavedScenario(params: {
  readonly profileId: string;
  readonly tier: SubscriptionTier;
  readonly scenarioId: string;
  readonly name: string;
}): Promise<SalaryLocationSavedScenario> {
  const nameValidation = validateScenarioName(params.name);
  if (!nameValidation.ok) {
    throw new AuthError(nameValidation.error ?? "Invalid scenario name.", 400);
  }

  const quota = await listSalaryLocationSavedScenarios(params.profileId, params.tier);
  if (!quota.scenarios.some((s) => s.id === params.scenarioId)) {
    throw new AuthError("Saved scenario not found or outside your current plan quota.", 404);
  }

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("calculator_saved_scenarios")
    .update({ name: nameValidation.name, updated_at: new Date().toISOString() })
    .eq("id", params.scenarioId)
    .eq("profile_id", params.profileId)
    .eq("calculator_key", SALARY_LOCATION_CALCULATOR_KEY)
    .select("id, name, calculator_key, tax_ruleset_id, input, calculation, created_at, updated_at")
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
      throw new AuthError("A saved scenario already uses that name. Choose a different name.", 409);
    }
    throw new AuthError("Unable to rename saved scenario.", 503);
  }
  return mapRow(data as DbScenarioRow);
}

export async function deleteSalaryLocationSavedScenario(params: {
  readonly profileId: string;
  readonly tier: SubscriptionTier;
  readonly scenarioId: string;
}): Promise<void> {
  const quota = await listSalaryLocationSavedScenarios(params.profileId, params.tier);
  if (!quota.scenarios.some((s) => s.id === params.scenarioId)) {
    throw new AuthError("Saved scenario not found or outside your current plan quota.", 404);
  }

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase
    .from("calculator_saved_scenarios")
    .delete()
    .eq("id", params.scenarioId)
    .eq("profile_id", params.profileId)
    .eq("calculator_key", SALARY_LOCATION_CALCULATOR_KEY);

  if (error) {
    throw new AuthError("Unable to delete saved scenario.", 503);
  }
}
