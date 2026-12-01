import "server-only";

import { AuthError } from "@/lib/auth/errors";
import {
  TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY,
  savedScenarioLimit,
  verifySavedScenarioRulesetMatch,
  type BoundTaxRulesetForScenario,
  type SavedScenario,
  type TakeHomePaySavingsScenarioCalculation,
  type TakeHomePaySavingsScenarioInput,
} from "@/lib/finance/savedScenarios";
import { calculateTakeHomePay } from "@/lib/finance/takeHomePay/calculate";
import { getEmbeddedTakeHomePayRulesetByProvenance } from "@/lib/finance/takeHomePay/rulesets";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";
import {
  resolveHistoricalTaxRuleset,
  resolvePublishedTaxRuleset,
} from "@/lib/finance/taxRules/taxRulesetService";
import { toTakeHomePayTaxRuleset } from "@/lib/finance/taxRules/toTakeHomePayRuleset";
import { TAX_RULESET_KEY_US_W2_INCOME_PAYROLL } from "@/lib/finance/taxRules/types";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

type ScenarioRow = {
  id: string;
  name: string;
  input: unknown;
  calculation: unknown;
  created_at: string;
  tax_ruleset_id?: string | null;
};

function toSavedScenario(row: ScenarioRow): SavedScenario {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    taxRulesetId: typeof row.tax_ruleset_id === "string" ? row.tax_ruleset_id : null,
    input: row.input as TakeHomePaySavingsScenarioInput,
    calculation: row.calculation as TakeHomePaySavingsScenarioCalculation,
  };
}

function isMissingSchemaOrRpcError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /42883|42703|42P01|PGRST202|does not exist|Could not find the function/i.test(message);
}

/**
 * Resolves the active published immutable tax ruleset for a given tax year, if
 * migration 025/026 is deployed and a published ruleset exists. Fails safely
 * to null when migrations are not yet applied so existing embedded 2026 rules
 * remain operable during staged rollout.
 */
export async function resolveActivePublishedTaxRulesetForScenario(
  taxYear: number,
): Promise<BoundTaxRulesetForScenario | null> {
  if (!Number.isSafeInteger(taxYear)) return null;
  try {
    const published = await resolvePublishedTaxRuleset(TAX_RULESET_KEY_US_W2_INCOME_PAYROLL, taxYear);
    if (!published) return null;
    return {
      databaseId: published.databaseId,
      ruleset: toTakeHomePayTaxRuleset(published.canonicalPayload),
      canonicalSha256: published.canonicalSha256,
    };
  } catch (error) {
    if (isMissingSchemaOrRpcError(error)) return null;
    throw error;
  }
}

/**
 * Resolves the exact immutable historical tax ruleset bound to a saved scenario
 * via `tax_ruleset_id`, enforcing fail-closed tax-year, ruleset ID, version,
 * and canonical SHA-256 verification.
 *
 * Returns `null` ONLY for legacy unbound scenarios (`taxRulesetId === null`).
 * When `taxRulesetId` is present, any missing row, schema error, or provenance
 * mismatch throws an AuthError rather than silently recalculating against a
 * different ruleset.
 */
export async function resolveSavedScenarioBoundRuleset(
  scenario: Pick<SavedScenario, "name" | "taxRulesetId" | "input" | "calculation">,
): Promise<TakeHomeTaxRuleset | null> {
  if (!scenario.taxRulesetId) return null;

  let historical: Awaited<ReturnType<typeof resolveHistoricalTaxRuleset>>;
  try {
    historical = await resolveHistoricalTaxRuleset(scenario.taxRulesetId);
  } catch (error) {
    if (isMissingSchemaOrRpcError(error)) {
      throw new AuthError(
        `Unable to resolve bound historical tax ruleset for "${scenario.name}" because the tax-ruleset history RPC is unavailable.`,
        503,
      );
    }
    throw new AuthError(
      `Unable to verify the bound historical tax ruleset for "${scenario.name}".`,
      503,
    );
  }

  if (!historical) {
    throw new AuthError(
      `The bound historical tax ruleset for "${scenario.name}" could not be found. Refusing to recalculate under a different ruleset.`,
      409,
    );
  }

  if (historical.taxYear !== scenario.input.taxYear) {
    throw new AuthError(
      `Historical tax ruleset ${historical.databaseId} (${historical.taxYear}) does not match saved scenario "${scenario.name}" tax year ${scenario.input.taxYear}.`,
      409,
    );
  }

  if (
    historical.canonicalRulesetId !== scenario.calculation.rulesetId ||
    historical.version !== scenario.calculation.rulesetVersion
  ) {
    throw new AuthError(
      `Historical tax ruleset ${historical.canonicalRulesetId} (${historical.version}) does not match saved scenario "${scenario.name}" provenance (${scenario.calculation.rulesetId} ${scenario.calculation.rulesetVersion}).`,
      409,
    );
  }

  if (
    scenario.calculation.rulesetCanonicalSha256 &&
    historical.canonicalSha256 !== scenario.calculation.rulesetCanonicalSha256
  ) {
    throw new AuthError(
      `Historical tax ruleset integrity hash does not match saved scenario "${scenario.name}".`,
      409,
    );
  }

  return toTakeHomePayTaxRuleset(historical.canonicalPayload);
}

export type HistoricalRulesetLoadResolution =
  | Readonly<{ available: true; ruleset: TakeHomeTaxRuleset }>
  | Readonly<{ available: false; unavailableReason: string }>;

const CUSTOMER_HISTORICAL_UNAVAILABLE_REASON =
  "The original tax ruleset for this saved scenario is unavailable or could not be verified, so it cannot be reopened under its original rules.";

function toCalculationInput(input: TakeHomePaySavingsScenarioInput) {
  return {
    taxYear: input.taxYear,
    filingStatus: input.filingStatus,
    stateCode: input.stateCode,
    earner1AnnualW2IncomeCents: input.earner1AnnualW2IncomeCents as MoneyCents,
    earner2AnnualW2IncomeCents:
      input.earner2AnnualW2IncomeCents === null ? undefined : (input.earner2AnnualW2IncomeCents as MoneyCents),
    monthlyHousingCents: input.monthlyHousingCents as MoneyCents,
    monthlyLivingExpensesCents: input.monthlyLivingExpensesCents as MoneyCents,
    qualifyingChildrenUnder17: input.qualifyingChildrenUnder17,
    otherQualifyingDependents: input.otherQualifyingDependents,
    dependentCreditEligibility: input.dependentCreditEligibility,
    residenceZipCode: input.residenceZipCode,
    residenceCounty: input.residenceCounty,
    residenceCity: input.residenceCity,
    workStateCode: input.workStateCode,
    fullYearResidentConfirmed: input.fullYearResidentConfirmed,
    earner1EmploymentClassification: input.earner1EmploymentClassification,
    earner2EmploymentClassification: input.earner2EmploymentClassification,
  };
}

/**
 * Resolves and verifies a saved scenario's exact historical tax ruleset for
 * read-only loading into the calculator. Supports both DB-bound (`taxRulesetId`)
 * and legacy unbound (`taxRulesetId === null`) scenarios, failing closed with a
 * customer-friendly reason (never exposing internal IDs or DB UUIDs) if the
 * historical ruleset is missing, tampered, or fails calculation verification.
 */
export async function resolveSavedScenarioHistoricalRulesetWithResolver(
  scenario: Pick<SavedScenario, "name" | "taxRulesetId" | "input" | "calculation">,
  resolveBoundRuleset: (
    target: Pick<SavedScenario, "name" | "taxRulesetId" | "input" | "calculation">,
  ) => Promise<TakeHomeTaxRuleset | null>,
): Promise<HistoricalRulesetLoadResolution> {
  if (
    scenario.calculation.taxYear !== undefined &&
    scenario.calculation.taxYear !== scenario.input.taxYear
  ) {
    return {
      available: false,
      unavailableReason:
        "This saved scenario's tax year metadata is inconsistent and could not be verified.",
    };
  }

  let resolved: TakeHomeTaxRuleset | null = null;
  if (scenario.taxRulesetId) {
    try {
      resolved = await resolveBoundRuleset(scenario);
    } catch {
      return { available: false, unavailableReason: CUSTOMER_HISTORICAL_UNAVAILABLE_REASON };
    }
  } else {
    resolved = getEmbeddedTakeHomePayRulesetByProvenance(
      scenario.input.taxYear,
      scenario.calculation.rulesetId,
      scenario.calculation.rulesetVersion,
    );
  }

  if (!resolved) {
    return { available: false, unavailableReason: CUSTOMER_HISTORICAL_UNAVAILABLE_REASON };
  }

  const provenanceMatch = verifySavedScenarioRulesetMatch(scenario, {
    rulesetId: resolved.provenance.rulesetId,
    rulesetVersion: resolved.provenance.version,
  });
  if (!provenanceMatch.ok) {
    return { available: false, unavailableReason: CUSTOMER_HISTORICAL_UNAVAILABLE_REASON };
  }

  const verificationCalc = calculateTakeHomePay(toCalculationInput(scenario.input), {
    rulesetOverride: resolved,
  });
  if (verificationCalc.status !== "ok") {
    return { available: false, unavailableReason: CUSTOMER_HISTORICAL_UNAVAILABLE_REASON };
  }

  return { available: true, ruleset: resolved };
}

export async function resolveSavedScenarioHistoricalRulesetForLoad(
  scenario: Pick<SavedScenario, "name" | "taxRulesetId" | "input" | "calculation">,
): Promise<HistoricalRulesetLoadResolution> {
  return resolveSavedScenarioHistoricalRulesetWithResolver(
    scenario,
    resolveSavedScenarioBoundRuleset,
  );
}

export async function getSavedScenarioById(
  profileId: string,
  scenarioId: string,
): Promise<SavedScenario | null> {
  const { data, error } = await getSupabaseAdminClient()
    .from("calculator_saved_scenarios")
    .select("id,name,input,calculation,created_at,tax_ruleset_id")
    .eq("id", scenarioId)
    .eq("profile_id", profileId)
    .eq("calculator_key", TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY)
    .maybeSingle();
  if (error) {
    if (error.code === "22P02") return null;
    throw new Error(`Unable to load saved scenario: ${error.message}`);
  }
  return data ? toSavedScenario(data as ScenarioRow) : null;
}

export async function listSavedScenarios(profileId: string): Promise<SavedScenario[]> {
  const { data, error } = await getSupabaseAdminClient()
    .from("calculator_saved_scenarios")
    .select("id,name,input,calculation,created_at,tax_ruleset_id")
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
  taxRulesetId?: string | null;
}): Promise<SavedScenario> {
  const supabase = getSupabaseAdminClient();
  const baseParams = {
    p_profile_id: input.profileId,
    p_calculator_key: TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY,
    p_name: input.name,
    p_input: input.scenarioInput,
    p_calculation: input.calculation,
    p_allowed_limit: savedScenarioLimit(input.tier),
  };
  const rpcParams = input.taxRulesetId
    ? { ...baseParams, p_tax_ruleset_id: input.taxRulesetId }
    : baseParams;

  const { data, error } = await supabase
    .rpc("create_calculator_saved_scenario", rpcParams)
    .single();
  if (error) {
    if (error.code === "P0001" && error.message === "SAVED_SCENARIO_LIMIT_REACHED") {
      throw new AuthError(`Your ${input.tier === "pro" ? "Pro" : "Power"} plan has reached its saved scenario limit.`, 409);
    }
    if (error.code === "23505") throw new AuthError("A saved scenario already uses that name.", 409);
    if (error.code === "22000" && error.message === "CALCULATOR_SAVED_SCENARIO_RULESET_NOT_FOUND") {
      throw new AuthError("The referenced tax ruleset could not be found.", 409);
    }
    if (error.code === "22000" && error.message === "CALCULATOR_SAVED_SCENARIO_RULESET_NOT_PUBLISHED") {
      throw new AuthError("Only published immutable tax rulesets can be bound to newly saved scenarios.", 409);
    }
    if (error.code === "22000" && error.message === "CALCULATOR_SAVED_SCENARIO_RULESET_MISMATCH") {
      throw new AuthError("Saved scenario tax ruleset metadata does not match the bound tax ruleset.", 409);
    }
    if (input.taxRulesetId && isMissingSchemaOrRpcError(error)) {
      throw new AuthError(
        "Unable to bind the published tax ruleset because saved-scenario binding migration 029 is not yet applied.",
        503,
      );
    }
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
    .select("id,name,input,calculation,created_at,tax_ruleset_id")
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
