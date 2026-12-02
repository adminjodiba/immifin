-- FIN-01-ARCH-001 — Version-Aware Saved Scenario Atomic Replacement & Revision Archive.
-- PREPARED MIGRATION ONLY. Do not execute in DEV or Production without explicit
-- Founder authorization and separate environment verification (AGENTS.md §9).
--
-- Preserves migration 029 (calculator_saved_scenarios_tax_ruleset_immutable trigger and
-- create_calculator_saved_scenario RPC) and all existing saved scenario rows untouched.

-- 1. Add stable logical identity and monotonic revision counter to active saved scenarios.
alter table public.calculator_saved_scenarios
  add column if not exists logical_scenario_id uuid;

alter table public.calculator_saved_scenarios
  add column if not exists revision_number integer not null default 1;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'calculator_saved_scenarios_revision_number_positive'
      and conrelid = 'public.calculator_saved_scenarios'::regclass
  ) then
    alter table public.calculator_saved_scenarios
      add constraint calculator_saved_scenarios_revision_number_positive
      check (revision_number >= 1);
  end if;
end;
$$;

-- Backfill existing rows so each existing scenario keeps its original UUID as its stable
-- logical_scenario_id without changing created_at or tax_ruleset_id.
update public.calculator_saved_scenarios
set logical_scenario_id = id
where logical_scenario_id is null;

alter table public.calculator_saved_scenarios
  alter column logical_scenario_id set not null;

create unique index if not exists calculator_saved_scenarios_owner_calc_logical_unique
  on public.calculator_saved_scenarios (profile_id, calculator_key, logical_scenario_id);

-- Default logical_scenario_id = id for newly created scenarios without modifying migration 029.
create or replace function public.set_calculator_saved_scenario_logical_id_default()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.logical_scenario_id is null then
    new.logical_scenario_id := new.id;
  end if;
  return new;
end;
$$;

create or replace trigger calculator_saved_scenarios_logical_id_default
before insert on public.calculator_saved_scenarios
for each row execute function public.set_calculator_saved_scenario_logical_id_default();

-- Protect logical_scenario_id and revision_number from in-place mutation.
create or replace function public.prevent_calculator_saved_scenario_identity_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.logical_scenario_id is not null
    and new.logical_scenario_id is distinct from old.logical_scenario_id then
    raise exception using
      errcode = '22000',
      message = 'CALCULATOR_SAVED_SCENARIO_LOGICAL_ID_IMMUTABLE';
  end if;

  if new.revision_number is distinct from old.revision_number then
    raise exception using
      errcode = '22000',
      message = 'CALCULATOR_SAVED_SCENARIO_REVISION_IMMUTABLE';
  end if;

  return new;
end;
$$;

create or replace trigger calculator_saved_scenarios_identity_immutable
before update on public.calculator_saved_scenarios
for each row execute function public.prevent_calculator_saved_scenario_identity_change();

-- 2. Internal append-only revision archive preserving superseded scenario snapshots and
-- historical ruleset provenance across repeated updates (including legacy unbound rows).
create table if not exists public.calculator_saved_scenario_revisions (
  id uuid primary key default gen_random_uuid(),
  logical_scenario_id uuid not null,
  revision_number integer not null check (revision_number >= 1),
  source_scenario_row_id uuid not null,
  replaced_by_scenario_row_id uuid not null,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  calculator_key text not null,
  name text not null,
  input jsonb not null,
  calculation jsonb not null,
  tax_ruleset_id uuid references public.finance_tax_rulesets (id) on delete restrict,
  original_created_at timestamptz not null,
  original_updated_at timestamptz not null,
  superseded_at timestamptz not null default now(),
  constraint calculator_saved_scenario_revisions_input_object check (jsonb_typeof(input) = 'object'),
  constraint calculator_saved_scenario_revisions_calculation_object check (jsonb_typeof(calculation) = 'object'),
  constraint calculator_saved_scenario_revisions_name_nonempty check (length(name) > 0),
  constraint calculator_saved_scenario_revisions_logical_rev_unique unique (logical_scenario_id, revision_number),
  constraint calculator_saved_scenario_revisions_source_row_unique unique (source_scenario_row_id)
);

create index if not exists calculator_saved_scenario_revisions_owner_logical_idx
  on public.calculator_saved_scenario_revisions (profile_id, calculator_key, logical_scenario_id, revision_number desc);

create index if not exists calculator_saved_scenario_revisions_tax_ruleset_id_idx
  on public.calculator_saved_scenario_revisions (tax_ruleset_id)
  where tax_ruleset_id is not null;

alter table public.calculator_saved_scenario_revisions enable row level security;

revoke all on table public.calculator_saved_scenario_revisions from public;
revoke all on table public.calculator_saved_scenario_revisions from anon;
revoke all on table public.calculator_saved_scenario_revisions from authenticated;

-- Forbid all in-place updates on archived revisions.
create or replace function public.prevent_calculator_saved_scenario_revision_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception using
    errcode = '22000',
    message = 'CALCULATOR_SAVED_SCENARIO_REVISION_IMMUTABLE';
end;
$$;

create or replace trigger calculator_saved_scenario_revisions_no_update
before update on public.calculator_saved_scenario_revisions
for each row execute function public.prevent_calculator_saved_scenario_revision_update();

-- Guard revision deletes so normal/accidental deletes fail closed, while authorized account
-- deletion (ON DELETE CASCADE from public.profiles) and explicit privacy-erasure RPC purges
-- succeed cleanly without conflict.
create or replace function public.guard_calculator_saved_scenario_revision_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_setting('app.allow_saved_scenario_revision_purge', true) = 'true' then
    return old;
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.id = old.profile_id
  ) then
    return old;
  end if;

  raise exception using
    errcode = '22000',
    message = 'CALCULATOR_SAVED_SCENARIO_REVISION_IMMUTABLE';
end;
$$;

create or replace trigger calculator_saved_scenario_revisions_guard_delete
before delete on public.calculator_saved_scenario_revisions
for each row execute function public.guard_calculator_saved_scenario_revision_delete();

-- 3. Atomic, version-preserving replacement RPC.
-- Archives the prior immutable row into calculator_saved_scenario_revisions and replaces
-- the active row under the same name, preserving logical_scenario_id and original created_at,
-- without mutating tax_ruleset_id in place or consuming an additional subscription slot.
create or replace function public.replace_calculator_saved_scenario(
  p_profile_id uuid,
  p_calculator_key text,
  p_expected_scenario_id uuid,
  p_expected_updated_at timestamptz,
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
  v_existing public.calculator_saved_scenarios;
  v_replacement public.calculator_saved_scenarios;
  v_ruleset public.finance_tax_rulesets;
  v_existing_count integer;
  v_new_id uuid;
  v_now timestamptz;
  v_superseded_exists boolean;
begin
  if p_profile_id is null then
    raise exception 'profile_id is required';
  end if;
  if p_calculator_key <> 'take-home-pay-savings' then
    raise exception 'unsupported calculator key';
  end if;
  if p_expected_scenario_id is null then
    raise exception 'expected_scenario_id is required';
  end if;
  if p_expected_updated_at is null then
    raise exception 'expected_updated_at is required';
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

  select *
  into v_existing
  from public.calculator_saved_scenarios
  where id = p_expected_scenario_id
    and profile_id = p_profile_id
    and calculator_key = p_calculator_key
  for update;

  if not found then
    select exists (
      select 1
      from public.calculator_saved_scenario_revisions r
      where r.source_scenario_row_id = p_expected_scenario_id
        and r.profile_id = p_profile_id
        and r.calculator_key = p_calculator_key
    )
    into v_superseded_exists;

    if v_superseded_exists then
      raise exception using
        errcode = 'P0001',
        message = 'SAVED_SCENARIO_CONCURRENT_MODIFICATION';
    end if;

    raise exception using
      errcode = 'P0001',
      message = 'SAVED_SCENARIO_NOT_FOUND';
  end if;

  if v_existing.updated_at is distinct from p_expected_updated_at then
    raise exception using
      errcode = 'P0001',
      message = 'SAVED_SCENARIO_CONCURRENT_MODIFICATION';
  end if;

  select count(*)
  into v_existing_count
  from public.calculator_saved_scenarios
  where profile_id = p_profile_id
    and calculator_key = p_calculator_key;

  if v_existing_count > p_allowed_limit then
    raise exception using
      errcode = 'P0001',
      message = 'SAVED_SCENARIO_LIMIT_REACHED';
  end if;

  v_new_id := gen_random_uuid();
  v_now := now();

  insert into public.calculator_saved_scenario_revisions (
    logical_scenario_id,
    revision_number,
    source_scenario_row_id,
    replaced_by_scenario_row_id,
    profile_id,
    calculator_key,
    name,
    input,
    calculation,
    tax_ruleset_id,
    original_created_at,
    original_updated_at,
    superseded_at
  )
  values (
    v_existing.logical_scenario_id,
    v_existing.revision_number,
    v_existing.id,
    v_new_id,
    v_existing.profile_id,
    v_existing.calculator_key,
    v_existing.name,
    v_existing.input,
    v_existing.calculation,
    v_existing.tax_ruleset_id,
    v_existing.created_at,
    v_existing.updated_at,
    v_now
  );

  delete from public.calculator_saved_scenarios
  where id = v_existing.id
    and profile_id = p_profile_id
    and calculator_key = p_calculator_key;

  insert into public.calculator_saved_scenarios (
    id,
    logical_scenario_id,
    revision_number,
    profile_id,
    calculator_key,
    name,
    input,
    calculation,
    tax_ruleset_id,
    created_at,
    updated_at
  )
  values (
    v_new_id,
    v_existing.logical_scenario_id,
    v_existing.revision_number + 1,
    v_existing.profile_id,
    v_existing.calculator_key,
    v_existing.name,
    p_input,
    p_calculation,
    p_tax_ruleset_id,
    v_existing.created_at,
    v_now
  )
  returning * into v_replacement;

  return v_replacement;
end;
$$;

revoke execute on function public.replace_calculator_saved_scenario(uuid, text, uuid, timestamptz, jsonb, jsonb, integer, uuid) from public;
revoke execute on function public.replace_calculator_saved_scenario(uuid, text, uuid, timestamptz, jsonb, jsonb, integer, uuid) from anon;
revoke execute on function public.replace_calculator_saved_scenario(uuid, text, uuid, timestamptz, jsonb, jsonb, integer, uuid) from authenticated;
grant execute on function public.replace_calculator_saved_scenario(uuid, text, uuid, timestamptz, jsonb, jsonb, integer, uuid) to service_role;

-- 4. Authorized service-role-only privacy/account erasure helper for archived revisions.
create or replace function public.purge_calculator_saved_scenario_revisions_for_profile(
  p_profile_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted integer;
begin
  if p_profile_id is null then
    raise exception 'profile_id is required';
  end if;

  perform set_config('app.allow_saved_scenario_revision_purge', 'true', true);

  delete from public.calculator_saved_scenario_revisions
  where profile_id = p_profile_id;

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke execute on function public.purge_calculator_saved_scenario_revisions_for_profile(uuid) from public;
revoke execute on function public.purge_calculator_saved_scenario_revisions_for_profile(uuid) from anon;
revoke execute on function public.purge_calculator_saved_scenario_revisions_for_profile(uuid) from authenticated;
grant execute on function public.purge_calculator_saved_scenario_revisions_for_profile(uuid) to service_role;
