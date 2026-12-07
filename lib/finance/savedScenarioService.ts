import "server-only";

import { AuthError } from "@/lib/auth/errors";
import {
  TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY,
  applySavedScenarioQuota,
  savedScenarioLimit,
  sortSavedScenariosByActivity,
  verifySavedScenarioRulesetMatch,
  type BoundTaxRulesetForScenario,
  type SavedScenario,
  type SavedScenarioQuotaSnapshot,
  type TakeHomePaySavingsScenarioCalculation,
  type TakeHomePaySavingsScenarioInput,
} from "@/lib/finance/savedScenarios";
import type { SubscriptionTier } from "@/lib/subscription/tiers";
import { calculateTakeHomePay } from "@/lib/finance/takeHomePay/calculate";
import { getEmbeddedTakeHomePayRulesetByProvenance } from "@/lib/finance/takeHomePay/rulesets";
import type { MoneyCents } from "@/lib/finance/calculationFoundation";
import type { TakeHomeTaxRuleset } from "@/lib/finance/takeHomePay/types";
import {
  resolveHistoricalTaxRuleset,
  resolvePublishedTaxRuleset,
  type FinanceTaxRulesetRecord,
} from "@/lib/finance/taxRules/taxRulesetService";
import { evaluateGovernedJurisdictionSnapshot, readGovernedJurisdictionSnapshot } from "@/lib/finance/taxRules/governedJurisdictionPublication";
import { toTakeHomePayTaxRuleset } from "@/lib/finance/taxRules/toTakeHomePayRuleset";
import { TAX_RULESET_KEY_US_W2_INCOME_PAYROLL } from "@/lib/finance/taxRules/types";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

type ScenarioRow = {
  id: string;
  logical_scenario_id?: string | null;
  revision_number?: number | null;
  name: string;
  input: unknown;
  calculation: unknown;
  created_at: string;
  updated_at?: string | null;
  tax_ruleset_id?: string | null;
};

const SCENARIO_SELECT_WITH_REVISIONS =
  "id,logical_scenario_id,revision_number,name,input,calculation,created_at,updated_at,tax_ruleset_id";
const SCENARIO_SELECT_LEGACY =
  "id,name,input,calculation,created_at,updated_at,tax_ruleset_id";

function toSavedScenario(row: ScenarioRow): SavedScenario {
  return {
    id: row.id,
    logicalScenarioId:
      typeof row.logical_scenario_id === "string" ? row.logical_scenario_id : row.id,
    revisionNumber:
      typeof row.revision_number === "number" && Number.isSafeInteger(row.revision_number)
        ? row.revision_number
        : 1,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : row.created_at,
    taxRulesetId: typeof row.tax_ruleset_id === "string" ? row.tax_ruleset_id : null,
    input: row.input as TakeHomePaySavingsScenarioInput,
    calculation: row.calculation as TakeHomePaySavingsScenarioCalculation,
  };
}

function isMissingSchemaOrRpcError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /42883|42703|42P01|PGRST202|does not exist|Could not find the function/i.test(message);
}

async function bindPublishedRuleset(record: FinanceTaxRulesetRecord): Promise<BoundTaxRulesetForScenario> {
  const ruleset = toTakeHomePayTaxRuleset(record.canonicalPayload);
  const bound = { databaseId: record.databaseId, ruleset, canonicalSha256: record.canonicalSha256 };
  if (record.canonicalPayload.schemaVersion !== 2) return bound;
  const snapshot = await readGovernedJurisdictionSnapshot(record.databaseId).catch(() => null);
  const { provider } = evaluateGovernedJurisdictionSnapshot({
    databaseId: record.databaseId, canonicalSha256: record.canonicalSha256, ruleset: record.canonicalPayload,
  }, snapshot);
  return { ...bound, authorizationProvider: provider };
}

export async function resolveGovernedCalculatorRuleset(taxYear: number): Promise<TakeHomeTaxRuleset | null> {
  const record = await resolvePublishedTaxRuleset(TAX_RULESET_KEY_US_W2_INCOME_PAYROLL, taxYear).catch(() => null);
  return record?.canonicalPayload.schemaVersion === 2 ? toTakeHomePayTaxRuleset(record.canonicalPayload) : null;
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
    return await bindPublishedRuleset(published);
  } catch (error) {
    if (isMissingSchemaOrRpcError(error)) return null;
    throw error;
  }
}

/** Fresh calculator sessions retain their embedded behavior until a V2 ruleset is published. */
export async function resolveGovernedCalculatorBinding(taxYear: number): Promise<BoundTaxRulesetForScenario | null> {
  const bound = await resolveActivePublishedTaxRulesetForScenario(taxYear);
  return bound?.ruleset.stateIncomeTaxRulesets ? bound : null;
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
export async function resolveSavedScenarioBoundRulesetContext(
  scenario: Pick<SavedScenario, "name" | "taxRulesetId" | "input" | "calculation">,
): Promise<BoundTaxRulesetForScenario | null> {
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

  return bindPublishedRuleset(historical);
}

export async function resolveSavedScenarioBoundRuleset(
  scenario: Pick<SavedScenario, "name" | "taxRulesetId" | "input" | "calculation">,
): Promise<TakeHomeTaxRuleset | null> {
  return (await resolveSavedScenarioBoundRulesetContext(scenario))?.ruleset ?? null;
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
    stateSpecificInputs: input.stateSpecificInputs,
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
  const supabase = getSupabaseAdminClient();
  const primary = await supabase
    .from("calculator_saved_scenarios")
    .select(SCENARIO_SELECT_WITH_REVISIONS)
    .eq("id", scenarioId)
    .eq("profile_id", profileId)
    .eq("calculator_key", TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY)
    .maybeSingle();
  let row: ScenarioRow | null = primary.data as ScenarioRow | null;
  let error = primary.error;
  if (error && isMissingSchemaOrRpcError(error)) {
    const fallback = await supabase
      .from("calculator_saved_scenarios")
      .select(SCENARIO_SELECT_LEGACY)
      .eq("id", scenarioId)
      .eq("profile_id", profileId)
      .eq("calculator_key", TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY)
      .maybeSingle();
    row = fallback.data as ScenarioRow | null;
    error = fallback.error;
  }
  if (error) {
    if (error.code === "22P02") return null;
    throw new Error(`Unable to load saved scenario: ${error.message}`);
  }
  return row ? toSavedScenario(row) : null;
}

const SCENARIO_OUTSIDE_QUOTA_ERROR =
  "This saved scenario is retained in your account but is outside your current plan quota. Upgrade your plan or delete an accessible scenario to access it.";

export async function listAllRetainedSavedScenarios(profileId: string): Promise<SavedScenario[]> {
  const supabase = getSupabaseAdminClient();
  const primary = await supabase
    .from("calculator_saved_scenarios")
    .select(SCENARIO_SELECT_WITH_REVISIONS)
    .eq("profile_id", profileId)
    .eq("calculator_key", TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY)
    .order("updated_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  let rows: ScenarioRow[] | null = primary.data as ScenarioRow[] | null;
  let error = primary.error;
  if (error && isMissingSchemaOrRpcError(error)) {
    const fallback = await supabase
      .from("calculator_saved_scenarios")
      .select(SCENARIO_SELECT_LEGACY)
      .eq("profile_id", profileId)
      .eq("calculator_key", TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY)
      .order("updated_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    rows = fallback.data as ScenarioRow[] | null;
    error = fallback.error;
  }
  if (error) throw new Error(`Unable to load saved scenarios: ${error.message}`);
  return sortSavedScenariosByActivity((rows ?? []).map(toSavedScenario));
}

export async function listSavedScenarios(profileId: string): Promise<SavedScenario[]> {
  return listAllRetainedSavedScenarios(profileId);
}

export async function listSavedScenariosForTier(
  profileId: string,
  tier: SubscriptionTier,
): Promise<SavedScenarioQuotaSnapshot> {
  const retained = await listAllRetainedSavedScenarios(profileId);
  return applySavedScenarioQuota(retained, tier);
}

/**
 * Resolves a saved scenario only if it belongs to the user AND falls within the
 * current subscription tier's accessible quota window (`COALESCE(updated_at, created_at) DESC, id DESC`).
 * Never mutates timestamps. Throws 403 if retained-but-hidden beyond quota; returns null if not found.
 */
export async function getAccessibleSavedScenarioById(
  profileId: string,
  scenarioId: string,
  tier: SubscriptionTier,
): Promise<SavedScenario | null> {
  const retained = await listAllRetainedSavedScenarios(profileId);
  const snapshot = applySavedScenarioQuota(retained, tier);
  const accessible = snapshot.scenarios.find((item) => item.id === scenarioId);
  if (accessible) return accessible;
  if (retained.some((item) => item.id === scenarioId)) {
    throw new AuthError(SCENARIO_OUTSIDE_QUOTA_ERROR, 403);
  }
  return null;
}

export async function replaceSavedScenario(input: {
  profileId: string;
  tier: "pro" | "power";
  expectedScenarioId: string;
  expectedUpdatedAt: string;
  scenarioInput: TakeHomePaySavingsScenarioInput;
  calculation: TakeHomePaySavingsScenarioCalculation;
  taxRulesetId: string | null;
}): Promise<SavedScenario> {
  const { data, error } = await getSupabaseAdminClient()
    .rpc("replace_calculator_saved_scenario", {
      p_profile_id: input.profileId,
      p_calculator_key: TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY,
      p_expected_scenario_id: input.expectedScenarioId,
      p_expected_updated_at: input.expectedUpdatedAt,
      p_input: input.scenarioInput,
      p_calculation: input.calculation,
      p_allowed_limit: savedScenarioLimit(input.tier),
      p_tax_ruleset_id: input.taxRulesetId,
    })
    .single();
  if (error) {
    if (error.code === "22P02") {
      throw new AuthError("Saved scenario was not found.", 404);
    }
    if (error.code === "P0001" && error.message === "SAVED_SCENARIO_NOT_FOUND") {
      throw new AuthError("Saved scenario was not found.", 404);
    }
    if (error.code === "P0001" && error.message === "SAVED_SCENARIO_CONCURRENT_MODIFICATION") {
      throw new AuthError(
        "This saved scenario was updated elsewhere. Reload your saved scenarios before saving changes.",
        409,
      );
    }
    if (error.code === "P0001" && error.message === "SAVED_SCENARIO_LIMIT_REACHED") {
      throw new AuthError(
        `Your ${input.tier === "pro" ? "Pro" : "Power"} plan has reached its saved scenario limit.`,
        409,
      );
    }
    if (error.code === "22000" && error.message === "CALCULATOR_SAVED_SCENARIO_RULESET_NOT_FOUND") {
      throw new AuthError("The referenced tax ruleset could not be found.", 409);
    }
    if (error.code === "22000" && error.message === "CALCULATOR_SAVED_SCENARIO_RULESET_NOT_PUBLISHED") {
      throw new AuthError("Only published immutable tax rulesets can be bound to updated scenarios.", 409);
    }
    if (error.code === "22000" && error.message === "CALCULATOR_SAVED_SCENARIO_RULESET_MISMATCH") {
      throw new AuthError("Updated scenario tax ruleset metadata does not match the bound tax ruleset.", 409);
    }
    if (isMissingSchemaOrRpcError(error)) {
      throw new AuthError(
        "Unable to update saved scenario because revision persistence migration 031 is not yet applied.",
        503,
      );
    }
    throw new Error(`Unable to update saved scenario: ${error.message}`);
  }
  return toSavedScenario(data as ScenarioRow);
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
  const supabase = getSupabaseAdminClient();
  const primary = await supabase
    .from("calculator_saved_scenarios")
    .update({ name: input.name })
    .eq("id", input.scenarioId)
    .eq("profile_id", input.profileId)
    .eq("calculator_key", TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY)
    .select(SCENARIO_SELECT_WITH_REVISIONS)
    .maybeSingle();
  let row: ScenarioRow | null = primary.data as ScenarioRow | null;
  let error = primary.error;
  if (error && isMissingSchemaOrRpcError(error)) {
    const fallback = await supabase
      .from("calculator_saved_scenarios")
      .update({ name: input.name })
      .eq("id", input.scenarioId)
      .eq("profile_id", input.profileId)
      .eq("calculator_key", TAKE_HOME_PAY_SAVINGS_CALCULATOR_KEY)
      .select(SCENARIO_SELECT_LEGACY)
      .maybeSingle();
    row = fallback.data as ScenarioRow | null;
    error = fallback.error;
  }
  if (error) {
    if (error.code === "23505") throw new AuthError("A saved scenario already uses that name.", 409);
    throw new Error(`Unable to rename scenario: ${error.message}`);
  }
  if (!row) throw new AuthError("Saved scenario not found.", 404);
  return toSavedScenario(row);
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
