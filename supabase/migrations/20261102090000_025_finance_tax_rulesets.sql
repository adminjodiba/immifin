-- FIN-01-008C — reviewed DEV migration only. Do not execute without Product Owner approval.
-- Canonical payloads are immutable. Only service_role may use the controlled RPCs below.

create table public.finance_tax_rulesets (
  id uuid primary key default gen_random_uuid(),
  ruleset_key text not null,
  canonical_ruleset_id text not null,
  tax_year integer not null,
  version text not null,
  schema_version integer not null,
  status text not null default 'imported',
  canonical_payload jsonb not null,
  canonical_sha256 text not null,
  source_references jsonb not null,
  source_filename text not null,
  source_sha256 text not null,
  validation_report jsonb not null,
  imported_at timestamptz not null default now(),
  imported_by_clerk_user_id text,
  published_at timestamptz,
  published_by_clerk_user_id text,
  archived_at timestamptz,
  archived_by_clerk_user_id text,
  superseded_by_ruleset_id uuid references public.finance_tax_rulesets (id) on delete restrict,
  constraint finance_tax_rulesets_identity_version_unique unique (ruleset_key, tax_year, version),
  constraint finance_tax_rulesets_tax_year_check check (tax_year between 1 and 9999),
  constraint finance_tax_rulesets_schema_version_check check (schema_version > 0),
  constraint finance_tax_rulesets_status_check check (status in ('imported', 'published', 'archived', 'failed')),
  constraint finance_tax_rulesets_canonical_payload_object_check check (jsonb_typeof(canonical_payload) = 'object'),
  constraint finance_tax_rulesets_source_references_array_check check (jsonb_typeof(source_references) = 'array'),
  constraint finance_tax_rulesets_validation_report_object_check check (jsonb_typeof(validation_report) = 'object'),
  constraint finance_tax_rulesets_canonical_sha256_format_check check (canonical_sha256 ~ '^[0-9a-f]{64}$'),
  constraint finance_tax_rulesets_source_sha256_format_check check (source_sha256 ~ '^[0-9a-f]{64}$'),
  constraint finance_tax_rulesets_lifecycle_metadata_check check (
    (status = 'imported' and published_at is null and published_by_clerk_user_id is null and archived_at is null and archived_by_clerk_user_id is null and superseded_by_ruleset_id is null)
    or (status = 'published' and published_at is not null and published_by_clerk_user_id is not null and archived_at is null and archived_by_clerk_user_id is null and superseded_by_ruleset_id is null)
    or (status = 'archived' and archived_at is not null and archived_by_clerk_user_id is not null and superseded_by_ruleset_id is not null)
    or (status = 'failed' and published_at is null and published_by_clerk_user_id is null and archived_at is null and archived_by_clerk_user_id is null and superseded_by_ruleset_id is null)
  )
);

create unique index finance_tax_rulesets_one_published_per_key_year_idx
  on public.finance_tax_rulesets (ruleset_key, tax_year)
  where status = 'published';

create index finance_tax_rulesets_historical_lookup_idx
  on public.finance_tax_rulesets (id, tax_year);

create or replace function public.prevent_finance_tax_ruleset_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id
    or new.ruleset_key is distinct from old.ruleset_key
    or new.canonical_ruleset_id is distinct from old.canonical_ruleset_id
    or new.tax_year is distinct from old.tax_year
    or new.version is distinct from old.version
    or new.schema_version is distinct from old.schema_version
    or new.canonical_payload is distinct from old.canonical_payload
    or new.canonical_sha256 is distinct from old.canonical_sha256
    or new.source_references is distinct from old.source_references
    or new.source_filename is distinct from old.source_filename
    or new.source_sha256 is distinct from old.source_sha256
    or new.validation_report is distinct from old.validation_report
    or new.imported_at is distinct from old.imported_at
    or new.imported_by_clerk_user_id is distinct from old.imported_by_clerk_user_id then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_IMMUTABLE';
  end if;

  if old.status = 'imported' and new.status not in ('imported', 'published', 'failed') then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_INVALID_LIFECYCLE_TRANSITION';
  end if;
  if old.status = 'published' and new.status not in ('published', 'archived') then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_INVALID_LIFECYCLE_TRANSITION';
  end if;
  if old.status in ('archived', 'failed') and new.status <> old.status then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_INVALID_LIFECYCLE_TRANSITION';
  end if;

  return new;
end;
$$;

create trigger finance_tax_rulesets_immutable
before update on public.finance_tax_rulesets
for each row execute function public.prevent_finance_tax_ruleset_mutation();

alter table public.calculator_saved_scenarios
  add column tax_ruleset_id uuid references public.finance_tax_rulesets (id) on delete restrict;

create index calculator_saved_scenarios_tax_ruleset_id_idx
  on public.calculator_saved_scenarios (tax_ruleset_id)
  where tax_ruleset_id is not null;

create or replace function public.import_finance_tax_ruleset(
  p_ruleset_key text,
  p_canonical_ruleset_id text,
  p_tax_year integer,
  p_version text,
  p_schema_version integer,
  p_canonical_payload jsonb,
  p_canonical_sha256 text,
  p_source_references jsonb,
  p_source_filename text,
  p_source_sha256 text,
  p_validation_report jsonb,
  p_imported_by_clerk_user_id text
)
returns public.finance_tax_rulesets
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ruleset public.finance_tax_rulesets;
begin
  if p_ruleset_key is null or btrim(p_ruleset_key) = ''
    or p_canonical_ruleset_id is null or btrim(p_canonical_ruleset_id) = ''
    or p_version is null or btrim(p_version) = ''
    or p_source_filename is null or btrim(p_source_filename) = '' then
    raise exception 'ruleset identity and source filename are required';
  end if;
  if p_tax_year not between 1 and 9999 or p_schema_version <= 0 then
    raise exception 'invalid ruleset year or schema version';
  end if;
  if jsonb_typeof(p_canonical_payload) <> 'object'
    or jsonb_typeof(p_source_references) <> 'array'
    or jsonb_typeof(p_validation_report) <> 'object' then
    raise exception 'invalid ruleset JSON shape';
  end if;
  if p_canonical_sha256 !~ '^[0-9a-f]{64}$' or p_source_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid SHA-256';
  end if;
  if p_canonical_payload ->> 'rulesetKey' is distinct from p_ruleset_key
    or p_canonical_payload ->> 'id' is distinct from p_canonical_ruleset_id
    or p_canonical_payload ->> 'taxYear' is distinct from p_tax_year::text
    or p_canonical_payload ->> 'version' is distinct from p_version
    or p_canonical_payload ->> 'schemaVersion' is distinct from p_schema_version::text
    or p_canonical_payload -> 'sources' is distinct from p_source_references then
    raise exception 'ruleset columns must match canonical payload';
  end if;

  insert into public.finance_tax_rulesets (
    ruleset_key, canonical_ruleset_id, tax_year, version, schema_version,
    status, canonical_payload, canonical_sha256, source_references,
    source_filename, source_sha256, validation_report, imported_by_clerk_user_id
  ) values (
    p_ruleset_key, p_canonical_ruleset_id, p_tax_year, p_version, p_schema_version,
    'imported', p_canonical_payload, p_canonical_sha256, p_source_references,
    p_source_filename, p_source_sha256, p_validation_report, p_imported_by_clerk_user_id
  ) returning * into v_ruleset;

  return v_ruleset;
end;
$$;

create or replace function public.resolve_published_finance_tax_ruleset(
  p_ruleset_key text,
  p_tax_year integer
)
returns public.finance_tax_rulesets
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select r.*
  from public.finance_tax_rulesets r
  where r.ruleset_key = p_ruleset_key
    and r.tax_year = p_tax_year
    and r.status = 'published';
$$;

create or replace function public.resolve_finance_tax_ruleset_history(
  p_ruleset_id uuid
)
returns public.finance_tax_rulesets
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select r.* from public.finance_tax_rulesets r where r.id = p_ruleset_id;
$$;

create or replace function public.archive_finance_tax_ruleset(
  p_ruleset_id uuid,
  p_superseded_by_ruleset_id uuid,
  p_archived_by_clerk_user_id text
)
returns public.finance_tax_rulesets
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current public.finance_tax_rulesets;
  v_superseding public.finance_tax_rulesets;
begin
  select * into v_current from public.finance_tax_rulesets where id = p_ruleset_id for update;
  select * into v_superseding from public.finance_tax_rulesets where id = p_superseded_by_ruleset_id for update;
  if not found or v_current.id is null or v_superseding.id is null then
    raise exception 'ruleset not found';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_current.ruleset_key || ':' || v_current.tax_year::text, 0));
  if v_current.status <> 'published' or v_superseding.status not in ('imported', 'published')
    or v_current.ruleset_key <> v_superseding.ruleset_key
    or v_current.tax_year <> v_superseding.tax_year
    or p_archived_by_clerk_user_id is null or btrim(p_archived_by_clerk_user_id) = '' then
    raise exception 'invalid supersession';
  end if;

  update public.finance_tax_rulesets
  set status = 'archived', archived_at = now(), archived_by_clerk_user_id = p_archived_by_clerk_user_id,
      superseded_by_ruleset_id = v_superseding.id
  where id = v_current.id
  returning * into v_current;
  return v_current;
end;
$$;

create or replace function public.publish_finance_tax_ruleset(
  p_ruleset_id uuid,
  p_published_by_clerk_user_id text
)
returns public.finance_tax_rulesets
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_candidate public.finance_tax_rulesets;
  v_previous public.finance_tax_rulesets;
begin
  select * into v_candidate from public.finance_tax_rulesets where id = p_ruleset_id for update;
  if not found then raise exception 'ruleset not found'; end if;
  if v_candidate.status <> 'imported' then raise exception 'only imported rulesets may be published'; end if;
  if p_published_by_clerk_user_id is null or btrim(p_published_by_clerk_user_id) = '' then
    raise exception 'publishing actor is required';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_candidate.ruleset_key || ':' || v_candidate.tax_year::text, 0));

  select * into v_previous
  from public.finance_tax_rulesets
  where ruleset_key = v_candidate.ruleset_key and tax_year = v_candidate.tax_year and status = 'published'
  for update;

  if v_previous.id is not null then
    update public.finance_tax_rulesets
    set status = 'archived', archived_at = now(), archived_by_clerk_user_id = p_published_by_clerk_user_id,
        superseded_by_ruleset_id = v_candidate.id
    where id = v_previous.id;
  end if;

  update public.finance_tax_rulesets
  set status = 'published', published_at = now(), published_by_clerk_user_id = p_published_by_clerk_user_id
  where id = v_candidate.id
  returning * into v_candidate;
  return v_candidate;
end;
$$;

create or replace function public.backfill_take_home_pay_saved_scenario_tax_ruleset(
  p_ruleset_id uuid
)
returns table (matched_count integer, unmatched_count integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ruleset public.finance_tax_rulesets;
begin
  select * into v_ruleset from public.finance_tax_rulesets where id = p_ruleset_id;
  if not found then raise exception 'ruleset not found'; end if;

  -- Exact legacy provenance match only. Unmatched rows remain null for review;
  -- this migration intentionally does not enforce NOT NULL.
  update public.calculator_saved_scenarios s
  set tax_ruleset_id = v_ruleset.id
  where s.tax_ruleset_id is null
    and s.calculator_key = 'take-home-pay-savings'
    and s.input ->> 'taxYear' = v_ruleset.tax_year::text
    and s.calculation ->> 'rulesetId' = v_ruleset.canonical_ruleset_id
    and s.calculation ->> 'rulesetVersion' = v_ruleset.version;

  get diagnostics matched_count = row_count;
  select count(*)::integer into unmatched_count
  from public.calculator_saved_scenarios s
  where s.calculator_key = 'take-home-pay-savings'
    and s.tax_ruleset_id is null;
  return next;
end;
$$;

create or replace function public.report_unmatched_take_home_pay_saved_scenarios()
returns table (scenario_id uuid, scenario_tax_year integer, ruleset_id text, ruleset_version text)
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select s.id,
    nullif(s.input ->> 'taxYear', '')::integer,
    s.calculation ->> 'rulesetId',
    s.calculation ->> 'rulesetVersion'
  from public.calculator_saved_scenarios s
  where s.calculator_key = 'take-home-pay-savings'
    and s.tax_ruleset_id is null
  order by s.created_at asc, s.id asc;
$$;

alter table public.finance_tax_rulesets enable row level security;

revoke all on table public.finance_tax_rulesets from public, anon, authenticated, service_role;

revoke execute on function public.import_finance_tax_ruleset(text, text, integer, text, integer, jsonb, text, jsonb, text, text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.resolve_published_finance_tax_ruleset(text, integer) from public, anon, authenticated;
revoke execute on function public.resolve_finance_tax_ruleset_history(uuid) from public, anon, authenticated;
revoke execute on function public.publish_finance_tax_ruleset(uuid, text) from public, anon, authenticated;
revoke execute on function public.archive_finance_tax_ruleset(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.backfill_take_home_pay_saved_scenario_tax_ruleset(uuid) from public, anon, authenticated;
revoke execute on function public.report_unmatched_take_home_pay_saved_scenarios() from public, anon, authenticated;

grant execute on function public.import_finance_tax_ruleset(text, text, integer, text, integer, jsonb, text, jsonb, text, text, jsonb, text) to service_role;
grant execute on function public.resolve_published_finance_tax_ruleset(text, integer) to service_role;
grant execute on function public.resolve_finance_tax_ruleset_history(uuid) to service_role;
grant execute on function public.publish_finance_tax_ruleset(uuid, text) to service_role;
grant execute on function public.archive_finance_tax_ruleset(uuid, uuid, text) to service_role;
grant execute on function public.backfill_take_home_pay_saved_scenario_tax_ruleset(uuid) to service_role;
grant execute on function public.report_unmatched_take_home_pay_saved_scenarios() to service_role;