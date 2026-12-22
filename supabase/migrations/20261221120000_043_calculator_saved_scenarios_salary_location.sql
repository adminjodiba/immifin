-- FIN-CALC-03 UAT: extend existing atomic saved-scenario RPC for Salary & Location Comparison.
-- PREPARED ONLY. DEV and PROD require separate Founder authorization and environment verification.
-- Preserve existing Calculator #1/#2 behavior, grants, advisory locks, and immutable binding.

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
set search_path = 'public', 'pg_temp'
as $$
declare
  v_existing_count integer;
  v_scenario public.calculator_saved_scenarios;
  v_ruleset public.finance_tax_rulesets;
begin
  if p_profile_id is null then
    raise exception 'profile_id is required';
  end if;
  if p_calculator_key not in ('take-home-pay-savings', 'state-local-tax', 'salary-location-comparison') then
    raise exception 'unsupported calculator key';
  end if;
  if p_allowed_limit not in (5, 20) then
    raise exception 'invalid saved scenario limit';
  end if;

  if p_calculator_key = 'salary-location-comparison' and p_tax_ruleset_id is null then
    raise exception using errcode = '22000', message = 'CALCULATOR_SAVED_SCENARIO_RULESET_NOT_FOUND';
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

revoke execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer, uuid) from public;
revoke execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer, uuid) from anon;
revoke execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer, uuid) from authenticated;
grant execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer, uuid) to service_role;
