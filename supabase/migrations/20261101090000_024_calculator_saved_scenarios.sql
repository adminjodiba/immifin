-- FIN-01-007B — reviewed local migration only. Do not execute without Product Owner approval.
-- Server routes use the Supabase service-role client after Clerk/profile authorization.
-- RLS is enabled with no direct client policies, failing closed for anon/authenticated PostgREST roles.

-- PostgreSQL is authoritative for whitespace canonicalization and normalized-name
-- derivation. The application performs the same presentation validation before
-- making a request, but callers cannot independently write normalized_name.
create or replace function public.canonicalize_calculator_saved_scenario_name(p_name text)
returns text
language sql
immutable
strict
set search_path = public
as $$
  select regexp_replace(
    regexp_replace(p_name, E'^[ \\t\\n\\r\\f\\v]+|[ \\t\\n\\r\\f\\v]+$', '', 'g'),
    E'[ \\t\\n\\r\\f\\v]+',
    ' ',
    'g'
  );
$$;

create or replace function public.normalize_calculator_saved_scenario_name(p_name text)
returns text
language sql
immutable
strict
set search_path = public
as $$
  select lower(public.canonicalize_calculator_saved_scenario_name(p_name));
$$;

create table public.calculator_saved_scenarios (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  calculator_key text not null,
  name text not null,
  normalized_name text generated always as (public.normalize_calculator_saved_scenario_name(name)) stored,
  input jsonb not null,
  calculation jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calculator_saved_scenarios_name_nonempty check (length(name) > 0),
  constraint calculator_saved_scenarios_normalized_name_nonempty check (length(normalized_name) > 0),
  constraint calculator_saved_scenarios_name_length check (char_length(name) <= 80),
  constraint calculator_saved_scenarios_input_object check (jsonb_typeof(input) = 'object'),
  constraint calculator_saved_scenarios_calculation_object check (jsonb_typeof(calculation) = 'object'),
  constraint calculator_saved_scenarios_owner_calculator_name_unique unique (profile_id, calculator_key, normalized_name)
);

create index calculator_saved_scenarios_owner_calculator_created_idx
  on public.calculator_saved_scenarios (profile_id, calculator_key, created_at desc, id desc);

create or replace function public.canonicalize_calculator_saved_scenario_name_on_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.name := public.canonicalize_calculator_saved_scenario_name(new.name);
  return new;
end;
$$;

create or replace function public.prevent_calculator_saved_scenario_created_at_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.created_at is distinct from old.created_at then
    raise exception using
      errcode = '22000',
      message = 'CALCULATOR_SAVED_SCENARIO_CREATED_AT_IMMUTABLE';
  end if;
  return new;
end;
$$;

create trigger calculator_saved_scenarios_canonicalize_name
before insert or update of name on public.calculator_saved_scenarios
for each row execute function public.canonicalize_calculator_saved_scenario_name_on_write();

create trigger calculator_saved_scenarios_created_at_immutable
before update on public.calculator_saved_scenarios
for each row execute function public.prevent_calculator_saved_scenario_created_at_change();

create trigger calculator_saved_scenarios_set_updated_at
before update on public.calculator_saved_scenarios
for each row execute function public.set_updated_at();

-- This function is the only scenario-create path. pg_advisory_xact_lock is held
-- until the RPC transaction ends, so concurrent requests for one profile and
-- calculator serialize their count-and-insert decision.
create or replace function public.create_calculator_saved_scenario(
  p_profile_id uuid,
  p_calculator_key text,
  p_name text,
  p_input jsonb,
  p_calculation jsonb,
  p_allowed_limit integer
)
returns public.calculator_saved_scenarios
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing_count integer;
  v_scenario public.calculator_saved_scenarios;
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
    calculation
  )
  values (
    p_profile_id,
    p_calculator_key,
    p_name,
    p_input,
    p_calculation
  )
  returning * into v_scenario;

  return v_scenario;
end;
$$;

alter table public.calculator_saved_scenarios enable row level security;

-- No client role receives table policies or RPC access. The server resolves the
-- Clerk-backed profile and authoritative entitlement, then invokes this RPC
-- through the service-role client only.
revoke execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer) from public;
revoke execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer) from anon;
revoke execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer) from authenticated;
grant execute on function public.create_calculator_saved_scenario(uuid, text, text, jsonb, jsonb, integer) to service_role;