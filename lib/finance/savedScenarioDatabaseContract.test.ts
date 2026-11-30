import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const migration = readFileSync(
  join(process.cwd(), "supabase", "migrations", "20261101090000_024_calculator_saved_scenarios.sql"),
  "utf8",
);

function position(fragment: string): number {
  const index = migration.indexOf(fragment);
  assert.notEqual(index, -1, `Expected migration fragment: ${fragment}`);
  return index;
}

describe("saved scenario database safety contract", () => {
  it("declares one atomic, advisory-lock-protected Pro fifth/sixth save boundary", () => {
    assert.match(migration, /p_allowed_limit not in \(5, 20\)/);
    assert.ok(position("perform pg_advisory_xact_lock(") < position("select count(*)"));
    assert.ok(position("select count(*)") < position("if v_existing_count >= p_allowed_limit then"));
    assert.ok(position("if v_existing_count >= p_allowed_limit then") < position("insert into public.calculator_saved_scenarios"));
  });

  it("declares one atomic, advisory-lock-protected Power twentieth/twenty-first save boundary", () => {
    assert.match(migration, /p_allowed_limit not in \(5, 20\)/);
    assert.match(migration, /hashtextextended\(p_profile_id::text \|\| ':' \|\| p_calculator_key, 0\)/);
    assert.match(migration, /message = 'SAVED_SCENARIO_LIMIT_REACHED'/);
  });

  it("makes case-insensitive and whitespace-normalized duplicate names database-authoritative for create and rename", () => {
    assert.match(migration, /canonicalize_calculator_saved_scenario_name\(p_name text\)/);
    assert.match(migration, /regexp_replace\(p_name, E'\^\[/);
    assert.match(migration, /E'\[ .*\\t.*\\n.*\\r.*\\f.*\\v.*\]\+'/);
    assert.match(migration, /normalized_name text generated always as \(public\.normalize_calculator_saved_scenario_name\(name\)\) stored/);
    assert.match(migration, /unique \(profile_id, calculator_key, normalized_name\)/);
    assert.match(migration, /before insert or update of name on public\.calculator_saved_scenarios/);
  });

  it("rejects duplicate-name rename through the database unique constraint while the service writes only name", () => {
    const service = readFileSync(join(process.cwd(), "lib", "finance", "savedScenarioService.ts"), "utf8");
    assert.match(service, /\.update\(\{ name: input\.name \}\)/);
    assert.doesNotMatch(service, /normalized_name:/);
    assert.match(service, /error\.code === "23505"/);
  });

  it("makes creation time immutable without preventing normal updated_at maintenance", () => {
    assert.match(migration, /new\.created_at is distinct from old\.created_at/);
    assert.match(migration, /CALCULATOR_SAVED_SCENARIO_CREATED_AT_IMMUTABLE/);
    assert.match(migration, /calculator_saved_scenarios_set_updated_at/);
  });

  it("restricts the create RPC to service_role and explicitly revokes client execution", () => {
    const signature = "public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer)";
    assert.match(migration, new RegExp(`revoke execute on function ${signature.replace(/[().]/g, "\\$&")} from public;`));
    assert.match(migration, new RegExp(`revoke execute on function ${signature.replace(/[().]/g, "\\$&")} from anon;`));
    assert.match(migration, new RegExp(`revoke execute on function ${signature.replace(/[().]/g, "\\$&")} from authenticated;`));
    assert.match(migration, new RegExp(`grant execute on function ${signature.replace(/[().]/g, "\\$&")} to service_role;`));
  });
});