/**
 * Per-calculator Saved Scenarios for Calculator #2 (`state-local-tax`).
 *
 * Reuses `calculator_saved_scenarios` (`calculator_key = 'state-local-tax'`),
 * `SAVED_SCENARIO_LIMIT_BY_TIER` (0 / 5 / 20 per calculator), non-destructive
 * downgrade quota visibility, and the existing `create_calculator_saved_scenario`
 * RPC signature (`p_profile_id`, `p_calculator_key`, `p_name`, `p_input`,
 * `p_calculation`, `p_allowed_limit`, `p_tax_ruleset_id`) without altering
 * Calculator #1's existing `take-home-pay-savings` contracts.
 */

import { AuthError } from "@/lib/auth/errors";
import {
  compareTaxRulesetProvenance,
  type RulesetProvenanceSummary,
} from "@/lib/finance/rulesetVersioning";
import {
  SAVED_SCENARIO_NAME_MAX_LENGTH,
  savedScenarioLimit,
  sortSavedScenariosByActivity,
  validateScenarioName,
} from "@/lib/finance/savedScenarios";
import { resolveGovernedCalculatorBinding } from "@/lib/finance/savedScenarioService";
import { resolveHistoricalTaxRuleset } from "@/lib/finance/taxRules/taxRulesetService";
import {
  STATE_LOCAL_TAX_CALCULATOR_KEY,
  type StateLocalTaxAudienceTier,
  type StateLocalTaxFilingStatus,
  type StateLocalTaxLocationInput,
  type StateLocalTaxResult,
} from "@/lib/finance/stateLocalTax/types";
import type { SubscriptionTier } from "@/lib/subscription/tiers";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export type StateLocalTaxSavedScenario = Readonly<{
  id: string;
  name: string;
  calculatorKey: typeof STATE_LOCAL_TAX_CALCULATOR_KEY;
  taxYear: number;
  filingStatus: StateLocalTaxFilingStatus;
  location: StateLocalTaxLocationInput;
  result: StateLocalTaxResult;
  createdAt: string;
  updatedAt?: string;
  taxRulesetId?: string | null;
  rulesetId?: string | null;
  rulesetVersion?: string | null;
  rulesetCanonicalSha256?: string | null;
}>;

export type StateLocalTaxSavedScenarioQuota = Readonly<{
  scenarios: readonly StateLocalTaxSavedScenario[];
  limit: number;
  totalRetainedCount: number;
  hiddenRetainedCount: number;
  canSaveNew: boolean;
}>;

export type StateLocalTaxLoadInspection =
  | Readonly<{ status: "match" }>
  | Readonly<{
      status: "mismatch";
      reason: "tax_year_changed" | "ruleset_updated";
      originalTaxYear: number;
      originalVersion: string;
      latestTaxYear: number;
      latestVersion: string;
    }>;

export type StateLocalTaxHistoricalRulesetVerification =
  | Readonly<{ available: true }>
  | Readonly<{ available: false; unavailableReason: string }>;

const CUSTOMER_HISTORICAL_UNAVAILABLE_REASON =
  "The original tax ruleset for this saved location is unavailable or could not be verified, so it cannot be reopened under its original rules.";

const SCENARIO_OUTSIDE_QUOTA_ERROR =
  "This saved location is retained in your account but is outside your current plan quota. Upgrade your plan or delete an accessible saved location to access it.";

type DbScenarioCalculation = StateLocalTaxResult & {
  rulesetId?: string | null;
  rulesetVersion?: string | null;
  rulesetCanonicalSha256?: string | null;
};

type DbScenarioRow = {
  id: string;
  name: string;
  calculator_key: string;
  tax_ruleset_id?: string | null;
  input: {
    taxYear: number;
    filingStatus: StateLocalTaxFilingStatus;
    location: StateLocalTaxLocationInput;
  };
  calculation: DbScenarioCalculation;
  created_at: string;
  updated_at?: string | null;
};

function mapDbScenarioRow(row: DbScenarioRow): StateLocalTaxSavedScenario {
  const calc = row.calculation;
  return {
    id: row.id,
    name: row.name,
    calculatorKey: STATE_LOCAL_TAX_CALCULATOR_KEY,
    taxYear: row.input.taxYear,
    filingStatus: row.input.filingStatus,
    location: row.input.location,
    result: calc,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? undefined,
    taxRulesetId: typeof row.tax_ruleset_id === "string" ? row.tax_ruleset_id : null,
    rulesetId: typeof calc?.rulesetId === "string" ? calc.rulesetId : null,
    rulesetVersion:
      typeof calc?.rulesetVersion === "string"
        ? calc.rulesetVersion
        : (calc?.provenance?.incomeRulesetVersion ?? null),
    rulesetCanonicalSha256:
      typeof calc?.rulesetCanonicalSha256 === "string"
        ? calc.rulesetCanonicalSha256
        : (calc?.provenance?.incomeRulesetSha256 ?? null),
  };
}

export function extractSavedScenarioRulesetProvenance(
  scenario: Pick<StateLocalTaxSavedScenario, "taxYear" | "rulesetId" | "rulesetVersion" | "result">,
): RulesetProvenanceSummary | null {
  const calc = scenario.result as DbScenarioCalculation | undefined;
  const rulesetId = scenario.rulesetId ?? calc?.rulesetId ?? null;
  const rulesetVersion =
    scenario.rulesetVersion ??
    calc?.rulesetVersion ??
    calc?.provenance?.incomeRulesetVersion ??
    null;
  if (!rulesetId || !rulesetVersion) return null;
  return {
    taxYear: scenario.taxYear,
    rulesetId,
    rulesetVersion,
  };
}

/**
 * Reuses Calculator #1's `compareTaxRulesetProvenance` to determine whether a
 * saved location matches the currently active published tax ruleset or requires
 * user reconfirmation via `FinanceRulesetUpdateLoadDialog`.
 */
export function inspectStateLocalTaxScenarioLoad(
  scenario: Pick<StateLocalTaxSavedScenario, "taxYear" | "rulesetId" | "rulesetVersion" | "result">,
  activeRuleset: RulesetProvenanceSummary | null,
): StateLocalTaxLoadInspection {
  if (!activeRuleset) return { status: "match" };
  const saved = extractSavedScenarioRulesetProvenance(scenario);
  if (!saved) {
    return {
      status: "mismatch",
      reason: "ruleset_updated",
      originalTaxYear: scenario.taxYear,
      originalVersion: "Unknown",
      latestTaxYear: activeRuleset.taxYear,
      latestVersion: activeRuleset.rulesetVersion,
    };
  }
  const comparison = compareTaxRulesetProvenance(saved, activeRuleset);
  if (comparison.matches) {
    return { status: "match" };
  }
  return {
    status: "mismatch",
    reason: comparison.reason,
    originalTaxYear: saved.taxYear,
    originalVersion: saved.rulesetVersion,
    latestTaxYear: activeRuleset.taxYear,
    latestVersion: activeRuleset.rulesetVersion,
  };
}

/**
 * Returns true when a saved calculation snapshot already contains complete
 * calculation sections and entitled historical property-tax data for the user's
 * current tier. If false, the load endpoint hydrates fresh results server-side
 * without requiring the user to click Calculate Taxes again.
 */
export function hasEntitledCompleteSnapshot(
  scenario: Pick<StateLocalTaxSavedScenario, "location" | "result">,
  tier: StateLocalTaxAudienceTier,
): boolean {
  const res = scenario.result;
  if (!res || !res.incomeBenchmark || !res.salesTax || !res.propertyTax || !res.provenance) {
    return false;
  }
  const entitledToHistory = tier === "pro" || tier === "power";
  if (entitledToHistory && scenario.location.countyFips) {
    const trend = res.propertyTax.historicalTrend;
    if (!Array.isArray(trend) || trend.length === 0) {
      return false;
    }
  }
  return true;
}

export function applyStateLocalTaxScenarioQuota(
  retained: readonly StateLocalTaxSavedScenario[],
  tier: SubscriptionTier,
): StateLocalTaxSavedScenarioQuota {
  const sorted = sortSavedScenariosByActivity(retained);
  const limit = savedScenarioLimit(tier);
  const scenarios = limit > 0 ? sorted.slice(0, limit) : [];
  const totalRetainedCount = sorted.length;
  const hiddenRetainedCount = Math.max(0, totalRetainedCount - scenarios.length);
  return {
    scenarios,
    limit,
    totalRetainedCount,
    hiddenRetainedCount,
    canSaveNew: totalRetainedCount < limit,
  };
}

export async function listStateLocalTaxSavedScenarios(
  profileId: string,
  tier: SubscriptionTier,
): Promise<StateLocalTaxSavedScenarioQuota> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("calculator_saved_scenarios")
    .select("id, name, calculator_key, tax_ruleset_id, input, calculation, created_at, updated_at")
    .eq("profile_id", profileId)
    .eq("calculator_key", STATE_LOCAL_TAX_CALCULATOR_KEY);

  if (error || !data) {
    return applyStateLocalTaxScenarioQuota([], tier);
  }

  const mapped: StateLocalTaxSavedScenario[] = (data as DbScenarioRow[])
    .filter((row) => row.input && row.input.location && row.input.location.stateCode)
    .map(mapDbScenarioRow);

  return applyStateLocalTaxScenarioQuota(mapped, tier);
}

/**
 * Resolves a single Calculator #2 saved scenario strictly within the user's
 * active subscription tier quota (`0/5/20`), preserving non-destructive downgrade
 * isolation identical to Calculator #1.
 */
export async function getAccessibleStateLocalTaxSavedScenario(
  profileId: string,
  scenarioId: string,
  tier: SubscriptionTier,
): Promise<StateLocalTaxSavedScenario | null> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("calculator_saved_scenarios")
    .select("id, name, calculator_key, tax_ruleset_id, input, calculation, created_at, updated_at")
    .eq("profile_id", profileId)
    .eq("calculator_key", STATE_LOCAL_TAX_CALCULATOR_KEY);

  if (error || !data) {
    return null;
  }

  const retained = (data as DbScenarioRow[])
    .filter((row) => row.input && row.input.location && row.input.location.stateCode)
    .map(mapDbScenarioRow);
  const quota = applyStateLocalTaxScenarioQuota(retained, tier);
  const accessible = quota.scenarios.find((item) => item.id === scenarioId);
  if (accessible) return accessible;
  if (retained.some((item) => item.id === scenarioId)) {
    throw new AuthError(SCENARIO_OUTSIDE_QUOTA_ERROR, 403);
  }
  return null;
}

/**
 * Verifies fail-closed that a saved location's bound historical tax ruleset
 * still exists and matches its saved taxYear, rulesetId, version, and SHA-256.
 * Never exposes internal database UUIDs or raw errors to customers.
 */
export async function verifyStateLocalTaxHistoricalRuleset(
  scenario: StateLocalTaxSavedScenario,
): Promise<StateLocalTaxHistoricalRulesetVerification> {
  if (!scenario.result || !scenario.result.incomeBenchmark || !scenario.result.propertyTax) {
    return { available: false, unavailableReason: CUSTOMER_HISTORICAL_UNAVAILABLE_REASON };
  }
  if (!scenario.taxRulesetId) {
    return { available: false, unavailableReason: CUSTOMER_HISTORICAL_UNAVAILABLE_REASON };
  }
  try {
    const historical = await resolveHistoricalTaxRuleset(scenario.taxRulesetId);
    if (!historical) {
      return { available: false, unavailableReason: CUSTOMER_HISTORICAL_UNAVAILABLE_REASON };
    }
    const saved = extractSavedScenarioRulesetProvenance(scenario);
    if (
      !saved ||
      historical.taxYear !== saved.taxYear ||
      historical.canonicalRulesetId !== saved.rulesetId ||
      historical.version !== saved.rulesetVersion
    ) {
      return { available: false, unavailableReason: CUSTOMER_HISTORICAL_UNAVAILABLE_REASON };
    }
    if (
      scenario.rulesetCanonicalSha256 &&
      historical.canonicalSha256 !== scenario.rulesetCanonicalSha256
    ) {
      return { available: false, unavailableReason: CUSTOMER_HISTORICAL_UNAVAILABLE_REASON };
    }
    return { available: true };
  } catch {
    return { available: false, unavailableReason: CUSTOMER_HISTORICAL_UNAVAILABLE_REASON };
  }
}

/**
 * Updates an existing saved location in place with a freshly server-recomputed
 * calculation bound to the active published tax ruleset. Does not consume an
 * additional saved-location quota slot.
 */
export async function updateStateLocalTaxSavedScenarioInPlace(input: Readonly<{
  profileId: string;
  tier: SubscriptionTier;
  scenarioId: string;
  result: StateLocalTaxResult;
}>): Promise<
  { ok: true; scenario: StateLocalTaxSavedScenario } | { ok: false; error: string; status: number }
> {
  const limit = savedScenarioLimit(input.tier);
  if (limit <= 0) {
    return {
      ok: false,
      error: "Updating saved locations requires a Pro or Power plan.",
      status: 403,
    };
  }

  const bound = await resolveGovernedCalculatorBinding(input.result.taxYear);
  if (!bound) {
    return {
      ok: false,
      error: "Tax rules are temporarily unavailable. Please try again shortly.",
      status: 503,
    };
  }

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("calculator_saved_scenarios")
    .update({
      input: {
        taxYear: input.result.taxYear,
        filingStatus: input.result.filingStatus,
        location: input.result.location,
        saltDatasetVersionIds: {
          propertyTax: input.result.provenance.propertyTaxVersion?.id ?? null,
          propertyTaxZcta: input.result.provenance.propertyTaxZctaVersion?.id ?? null,
          salesTax: input.result.provenance.salesTaxVersion?.id ?? null,
          localIncomeTax: input.result.provenance.localIncomeTaxVersion?.id ?? null,
        },
      },
      calculation: {
        ...input.result,
        rulesetId: bound.ruleset.id,
        rulesetVersion: bound.ruleset.version,
        rulesetCanonicalSha256: bound.canonicalSha256,
      },
      tax_ruleset_id: bound.databaseId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.scenarioId)
    .eq("profile_id", input.profileId)
    .eq("calculator_key", STATE_LOCAL_TAX_CALCULATOR_KEY)
    .select("id, name, calculator_key, tax_ruleset_id, input, calculation, created_at, updated_at")
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: "Unable to update this saved location right now. Please try again.",
      status: 503,
    };
  }

  return { ok: true, scenario: mapDbScenarioRow(data as DbScenarioRow) };
}

export async function createStateLocalTaxSavedScenario(input: Readonly<{
  profileId: string;
  tier: SubscriptionTier;
  name: string;
  result: StateLocalTaxResult;
}>): Promise<{ ok: true; scenarioId: string } | { ok: false; error: string; status: number }> {
  const validatedName = validateScenarioName(input.name);
  if (!validatedName.ok) {
    return {
      ok: false,
      error: validatedName.error,
      status: 400,
    };
  }
  const trimmedName = validatedName.name;

  const limit = savedScenarioLimit(input.tier);
  if (limit <= 0) {
    return {
      ok: false,
      error: "Saving locations requires a Pro or Power plan.",
      status: 403,
    };
  }

  const bound = await resolveGovernedCalculatorBinding(input.result.taxYear);
  if (!bound) {
    return {
      ok: false,
      error: "Tax rules are temporarily unavailable. Please try again shortly.",
      status: 503,
    };
  }

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .rpc("create_calculator_saved_scenario", {
      p_profile_id: input.profileId,
      p_calculator_key: STATE_LOCAL_TAX_CALCULATOR_KEY,
      p_name: trimmedName,
      p_input: {
        taxYear: input.result.taxYear,
        filingStatus: input.result.filingStatus,
        location: input.result.location,
        saltDatasetVersionIds: {
          propertyTax: input.result.provenance.propertyTaxVersion?.id ?? null,
          propertyTaxZcta: input.result.provenance.propertyTaxZctaVersion?.id ?? null,
          salesTax: input.result.provenance.salesTaxVersion?.id ?? null,
          localIncomeTax: input.result.provenance.localIncomeTaxVersion?.id ?? null,
        },
      },
      p_calculation: {
        ...input.result,
        rulesetId: bound.ruleset.id,
        rulesetVersion: bound.ruleset.version,
        rulesetCanonicalSha256: bound.canonicalSha256,
      },
      p_allowed_limit: limit,
      p_tax_ruleset_id: bound.databaseId,
    })
    .single();

  if (error || !data) {
    // Sanitize all database errors — never leak raw PostgREST/Postgres internals to customers
    if (error?.code === "P0001" && error.message === "SAVED_SCENARIO_LIMIT_REACHED") {
      return {
        ok: false,
        error: `You have reached your saved locations limit (${limit} for your current plan).`,
        status: 409,
      };
    }
    if (error?.code === "23505") {
      return {
        ok: false,
        error: "A saved location already uses that name. Choose a different name.",
        status: 409,
      };
    }
    return {
      ok: false,
      error: "Unable to save this location right now. Please try again.",
      status: 503,
    };
  }

  const scenarioId =
    typeof data === "string" ? data : ((data as { id?: string }).id ?? String(data));
  return { ok: true, scenarioId };
}

export async function renameStateLocalTaxSavedScenario(input: Readonly<{
  profileId: string;
  tier: SubscriptionTier;
  scenarioId: string;
  name: string;
}>): Promise<
  { ok: true; scenario: StateLocalTaxSavedScenario } | { ok: false; error: string; status: number }
> {
  const validated = validateScenarioName(input.name);
  if (!validated.ok) {
    return { ok: false, error: validated.error, status: 400 };
  }

  const accessible = await getAccessibleStateLocalTaxSavedScenario(
    input.profileId,
    input.scenarioId,
    input.tier,
  );
  if (!accessible) {
    return { ok: false, error: "Saved location was not found.", status: 404 };
  }

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("calculator_saved_scenarios")
    .update({
      name: validated.name,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.scenarioId)
    .eq("profile_id", input.profileId)
    .eq("calculator_key", STATE_LOCAL_TAX_CALCULATOR_KEY)
    .select("id, name, calculator_key, tax_ruleset_id, input, calculation, created_at, updated_at")
    .maybeSingle();

  if (error) {
    if (error.code === "23505") {
      return {
        ok: false,
        error: "A saved location already uses that name. Choose a different name.",
        status: 409,
      };
    }
    return {
      ok: false,
      error: "Unable to rename this saved location right now. Please try again.",
      status: 503,
    };
  }
  if (!data) {
    return { ok: false, error: "Saved location was not found.", status: 404 };
  }

  return { ok: true, scenario: mapDbScenarioRow(data as DbScenarioRow) };
}

export async function deleteStateLocalTaxSavedScenario(
  profileId: string,
  scenarioId: string,
): Promise<boolean> {
  const supabase = createSupabaseAdminClient();
  const { error } = await supabase
    .from("calculator_saved_scenarios")
    .delete()
    .eq("profile_id", profileId)
    .eq("calculator_key", STATE_LOCAL_TAX_CALCULATOR_KEY)
    .eq("id", scenarioId);

  return !error;
}
