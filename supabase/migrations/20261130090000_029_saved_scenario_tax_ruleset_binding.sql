-- FIN-01-ARCH-001 — Saved Scenario Immutable Tax Ruleset Version Binding.
-- PREPARED MIGRATION ONLY. Do not execute in DEV or Production without explicit
-- Founder authorization and separate environment verification (AGENTS.md §9).

-- 1. Enforce immutability of calculator_saved_scenarios.tax_ruleset_id once bound.
-- Allows one-time NULL -> UUID backfill (migration 025 backfill_take_home_pay_saved_scenario_tax_ruleset),
-- while prohibiting any later change or clearing of the bound tax ruleset reference.
create or replace function public.prevent_calculator_saved_scenario_tax_ruleset_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.tax_ruleset_id is not null and new.tax_ruleset_id is distinct from old.tax_ruleset_id then
    raise exception using
      errcode = '22000',
      message = 'CALCULATOR_SAVED_SCENARIO_TAX_RULESET_IMMUTABLE';
  end if;
  return new;
end;
$$;

create or replace trigger calculator_saved_scenarios_tax_ruleset_immutable
before update on public.calculator_saved_scenarios
for each row execute function public.prevent_calculator_saved_scenario_tax_ruleset_change();

-- 2. Extend create_calculator_saved_scenario with a non-destructive 7-argument overload
-- accepting p_tax_ruleset_id (preserving the 6-argument overload as a delegating wrapper
-- so zero DROP statements are needed and PostgREST resolves both signatures unambiguously).
-- When p_tax_ruleset_id is supplied, verifies that the referenced finance_tax_rulesets row
-- exists, is published, and matches the scenario's taxYear, canonical_ruleset_id, version,
-- and canonical_sha256 before persisting.
create or replace function public.create_calculator_saved_scenario(
  p_profile_id uuid,
  p_calculator_key text,
  p_name text,
  p_input jsonb,
  p_calculation jsonb,
  p_allowed_limit integer,
  p_tax_ruleset_id uuid
)
returns public.calculator_saved_scenarios
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing_count integer;
  v_scenario public.calculator_saved_scenarios;
  v_ruleset public.finance_tax_rulesets;
begin
  if p_profile_id is null then
    raise exception 'profile_id is required';
  end if;
  if p_calculator_key <> 'take-home-pay-savings' then
    raise exception 'unsupported calculator key';
  end if;
  if p_allowed_limit not in (5, 20) then
    raise exception 'invalid saved scenario limit';
  end if;

  if p_tax_ruleset_id is not null then
    select *
    into v_ruleset
    from public.finance_tax_rulesets
    where id = p_tax_ruleset_id;

    if not found then
      raise exception using
        errcode = '22000',
        message = 'CALCULATOR_SAVED_SCENARIO_RULESET_NOT_FOUND';
    end if;

    if v_ruleset.status <> 'published' then
      raise exception using
        errcode = '22000',
        message = 'CALCULATOR_SAVED_SCENARIO_RULESET_NOT_PUBLISHED';
    end if;

    if (p_input ->> 'taxYear') is distinct from v_ruleset.tax_year::text
      or (p_calculation ->> 'rulesetId') is distinct from v_ruleset.canonical_ruleset_id
      or (p_calculation ->> 'rulesetVersion') is distinct from v_ruleset.version
      or (
        (p_calculation ->> 'rulesetCanonicalSha256') is not null
        and (p_calculation ->> 'rulesetCanonicalSha256') is distinct from v_ruleset.canonical_sha256
      ) then
      raise exception using
        errcode = '22000',
        message = 'CALCULATOR_SAVED_SCENARIO_RULESET_MISMATCH';
    end if;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_profile_id::text || ':' || p_calculator_key, 0)
  );

  select count(*)
  into v_existing_count
  from public.calculator_saved_scenarios
  where profile_id = p_profile_id
    and calculator_key = p_calculator_key;

  if v_existing_count >= p_allowed_limit then
    raise exception using
      errcode = 'P0001',
      message = 'SAVED_SCENARIO_LIMIT_REACHED';
  end if;

  insert into public.calculator_saved_scenarios (
    profile_id,
    calculator_key,
    name,
    input,
    calculation,
    tax_ruleset_id
  )
  values (
    p_profile_id,
    p_calculator_key,
    p_name,
    p_input,
    p_calculation,
    p_tax_ruleset_id
  )
  returning * into v_scenario;

  return v_scenario;
end;
$$;

-- Preserve the 6-argument overload as a thin backward-compatible wrapper delegating
-- to the 7-argument implementation with NULL tax_ruleset_id.
create or replace function public.create_calculator_saved_scenario(
  p_profile_id uuid,
  p_calculator_key text,
  p_name text,
  p_input jsonb,
  p_calculation jsonb,
  p_allowed_limit integer
)
returns public.calculator_saved_scenarios
language sql
security definer
set search_path = public, pg_temp
as $$
  select public.create_calculator_saved_scenario(
    p_profile_id,
    p_calculator_key,
    p_name,
    p_input,
    p_calculation,
    p_allowed_limit,
    null::uuid
  );
$$;

revoke execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer) from public;
revoke execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer) from anon;
revoke execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer) from authenticated;
grant execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer) to service_role;

revoke execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer, uuid) from public;
revoke execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer, uuid) from anon;
revoke execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer, uuid) from authenticated;
grant execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer, uuid) to service_role;
