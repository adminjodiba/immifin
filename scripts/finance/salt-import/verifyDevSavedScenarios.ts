/**
 * FIN-CALC-02-007-D — Live DEV Save, Retrieve & Delete Verification for Calculator #2.
 * Strictly targets Supabase DEV (`vnhnagsuhisymougtoxs`). Cleans up its synthetic row.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { evaluateStateLocalTaxServer } from "@/lib/finance/stateLocalTax/datasetService";
import {
  createStateLocalTaxSavedScenario,
  deleteStateLocalTaxSavedScenario,
  listStateLocalTaxSavedScenarios,
} from "@/lib/finance/stateLocalTax/savedScenarios";

const DEV_PROJECT_REF = "vnhnagsuhisymougtoxs";

function loadEnvLocal(): void {
  const raw = readFileSync(join(process.cwd(), ".env.local"), "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[k]) process.env[k] = v;
  }
}

async function main() {
  loadEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  if (!url.includes(DEV_PROJECT_REF) || !serviceKey) {
    throw new Error(`Safety abort: expected Supabase DEV (${DEV_PROJECT_REF}).`);
  }

  const supabase = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: profiles, error: pErr } = await supabase
    .from("profiles")
    .select("id")
    .limit(1);
  if (pErr || !profiles || profiles.length === 0) {
    throw new Error("No DEV profile available for save/retrieve/delete verification.");
  }
  const profileId = (profiles[0] as { id: string }).id;

  // Baseline Calculator #1 saved count before test
  const { count: calc1Before } = await supabase
    .from("calculator_saved_scenarios")
    .select("id", { count: "exact", head: true })
    .eq("profile_id", profileId)
    .eq("calculator_key", "take-home-pay-savings");

  const result = await evaluateStateLocalTaxServer({
    taxYear: 2026,
    filingStatus: "single",
    tier: "pro",
    location: { stateCode: "TX", countyFips: "48201", countyName: "Harris County" },
  });

  const testName = `UAT Verify ${Date.now()}`;
  const created = await createStateLocalTaxSavedScenario({
    profileId,
    tier: "pro",
    name: testName,
    result,
  });
  if (!created.ok) {
    throw new Error(`Save failed (${created.status}): ${created.error}`);
  }

  const listed = await listStateLocalTaxSavedScenarios(profileId, "pro");
  const found = listed.scenarios.find((s) => s.id === created.scenarioId);
  if (!found || found.location.stateCode !== "TX" || found.location.countyFips !== "48201") {
    throw new Error("Saved location was not retrieved with expected state/county.");
  }

  const deleted = await deleteStateLocalTaxSavedScenario(profileId, created.scenarioId);
  if (!deleted) {
    throw new Error("Failed to delete synthetic test saved location.");
  }

  const listedAfter = await listStateLocalTaxSavedScenarios(profileId, "pro");
  const stillPresent = listedAfter.scenarios.some((s) => s.id === created.scenarioId);
  if (stillPresent) {
    throw new Error("Deleted saved location still appeared in list.");
  }

  // Confirm Calculator #1 count completely untouched
  const { count: calc1After } = await supabase
    .from("calculator_saved_scenarios")
    .select("id", { count: "exact", head: true })
    .eq("profile_id", profileId)
    .eq("calculator_key", "take-home-pay-savings");

  console.log(
    JSON.stringify({
      devSaveRetrieveDelete: "PASS",
      createdId: created.scenarioId,
      restoredState: found.location.stateCode,
      restoredCountyFips: found.location.countyFips,
      deletedCleanly: true,
      calc1Before,
      calc1After,
      calc1Untouched: calc1Before === calc1After,
    }),
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
