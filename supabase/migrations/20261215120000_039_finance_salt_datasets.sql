-- FIN-CALC-02-004 — Finance Calculator #2 (State & Local Tax) Dataset Foundation.
-- PREPARED MIGRATION ONLY. Do not execute in DEV or Production without separate
-- Founder migration authorization (AGENTS.md §9).
-- Strictly additive and non-destructive: preserves existing Finance, H-1B,
-- HUD-USPS crosswalk, profiles, and subscription tables untouched.

-- -----------------------------------------------------------------------------
-- 1. finance_salt_dataset_versions
-- Governed immutable dataset snapshots per SALT domain:
--   - property_tax_acs (US Census ACS 5-year county effective rates)
--   - sales_tax        (State base + SST + TX + State DOR sales tax rates)
--   - local_income_tax (Confirmed no-local states + consolidated DOR schedules)
-- At most ONE published row per dataset_domain at any time.
-- Historical ACS vintages remain queryable (status IN ('published', 'archived'))
-- with explicit period_label (e.g. '2019–2023 ACS 5-Year', '2027 Q1', '2026').
-- -----------------------------------------------------------------------------

create table public.finance_salt_dataset_versions (
  id uuid primary key default gen_random_uuid(),
  dataset_domain text not null,
  version_label text not null,
  period_label text not null,
  period_start_year integer not null,
  period_end_year integer not null,
  effective_start date,
  effective_end date,
  source_summary text not null,
  source_sha256 text not null,
  canonical_sha256 text not null,
  status text not null default 'imported',
  row_count integer not null default 0,
  validation_report jsonb not null default '{}'::jsonb,
  imported_by_clerk_user_id text not null,
  imported_at timestamptz not null default clock_timestamp(),
  published_by_clerk_user_id text,
  published_at timestamptz,
  archived_at timestamptz,
  constraint finance_salt_versions_domain_check check (
    dataset_domain in ('property_tax_acs', 'sales_tax', 'local_income_tax')
  ),
  constraint finance_salt_versions_status_check check (
    status in ('imported', 'published', 'archived')
  ),
  constraint finance_salt_versions_label_nonempty check (
    length(btrim(version_label)) > 0
  ),
  constraint finance_salt_versions_period_nonempty check (
    length(btrim(period_label)) > 0
  ),
  constraint finance_salt_versions_period_years_check check (
    period_start_year >= 2000
    and period_end_year >= period_start_year
    and period_end_year <= 2100
  ),
  constraint finance_salt_versions_effective_range_check check (
    effective_start is null
    or effective_end is null
    or effective_end >= effective_start
  ),
  constraint finance_salt_versions_source_sha256_check check (
    source_sha256 ~ '^[0-9a-f]{64}$'
  ),
  constraint finance_salt_versions_canonical_sha256_check check (
    canonical_sha256 ~ '^[0-9a-f]{64}$'
  ),
  constraint finance_salt_versions_row_count_check check (
    row_count >= 0
  ),
  constraint finance_salt_versions_imported_by_nonempty check (
    length(btrim(imported_by_clerk_user_id)) > 0
  ),
  constraint finance_salt_versions_domain_label_key unique (dataset_domain, version_label)
);

create unique index finance_salt_versions_one_published_per_domain_idx
  on public.finance_salt_dataset_versions (dataset_domain)
  where status = 'published';

create index finance_salt_versions_domain_period_idx
  on public.finance_salt_dataset_versions (dataset_domain, period_end_year desc, status);

-- Immutability guard: published/archived dataset versions cannot have content hashes,
-- period metadata, or domain mutated; published rows may only transition to archived.
create or replace function public.prevent_finance_salt_version_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status in ('published', 'archived') then
      raise exception using
        errcode = '22000',
        message = 'FINANCE_SALT_VERSION_IMMUTABLE';
    end if;
    return old;
  end if;

  if old.status = 'archived' then
    raise exception using
      errcode = '22000',
      message = 'FINANCE_SALT_VERSION_IMMUTABLE';
  end if;

  if old.status = 'published' then
    if new.status <> 'archived'
      or new.dataset_domain <> old.dataset_domain
      or new.version_label <> old.version_label
      or new.period_label <> old.period_label
      or new.period_start_year <> old.period_start_year
      or new.period_end_year <> old.period_end_year
      or new.source_sha256 <> old.source_sha256
      or new.canonical_sha256 <> old.canonical_sha256
      or new.row_count <> old.row_count then
      raise exception using
        errcode = '22000',
        message = 'FINANCE_SALT_VERSION_IMMUTABLE';
    end if;
  end if;

  return new;
end;
$$;

create trigger finance_salt_dataset_versions_immutable
before update or delete on public.finance_salt_dataset_versions
for each row execute function public.prevent_finance_salt_version_mutation();

-- -----------------------------------------------------------------------------
-- 2. finance_salt_property_tax_rates (US Census ACS 5-Year County Effective Rates)
-- effective_rate_ppm: parts per million (e.g. 11250 = 1.1250% = 0.011250).
-- Suppressed/missing Census counties MUST store availability = 'UNAVAILABLE'
-- and effective_rate_ppm IS NULL (never coerced to 0).
-- -----------------------------------------------------------------------------

create table public.finance_salt_property_tax_rates (
  dataset_version_id uuid not null
    references public.finance_salt_dataset_versions (id)
    on delete cascade,
  county_fips text not null,
  state_ab text not null,
  acs_start_year integer not null,
  acs_end_year integer not null,
  aggregate_taxes_paid_dollars bigint,
  aggregate_home_value_dollars bigint,
  effective_rate_ppm integer,
  availability text not null,
  unavailability_reason text,
  source_table text not null default 'ACS5_B25090_B25082',
  primary key (dataset_version_id, county_fips),
  constraint finance_salt_prop_county_fips_check check (
    county_fips ~ '^[0-9]{5}$'
  ),
  constraint finance_salt_prop_state_ab_check check (
    state_ab ~ '^[A-Z]{2}$'
  ),
  constraint finance_salt_prop_years_check check (
    acs_start_year >= 2005 and acs_end_year = acs_start_year + 4
  ),
  constraint finance_salt_prop_availability_check check (
    availability in ('VERIFIED', 'UNAVAILABLE')
  ),
  constraint finance_salt_prop_verified_invariant check (
    (availability = 'VERIFIED' and effective_rate_ppm is not null and effective_rate_ppm >= 0 and effective_rate_ppm <= 250000)
    or (availability = 'UNAVAILABLE' and effective_rate_ppm is null)
  )
);

create index finance_salt_prop_state_idx
  on public.finance_salt_property_tax_rates (dataset_version_id, state_ab);

-- -----------------------------------------------------------------------------
-- 3. finance_salt_sales_tax_rates
-- Normalized state, county, city, and pre-aggregated 5-digit ZIP min-max ranges.
-- All rates stored as integer parts per million (ppm): 82500 = 8.2500%.
-- -----------------------------------------------------------------------------

create table public.finance_salt_sales_tax_rates (
  id uuid primary key default gen_random_uuid(),
  dataset_version_id uuid not null
    references public.finance_salt_dataset_versions (id)
    on delete cascade,
  scope_type text not null,
  state_ab text not null,
  county_fips text,
  place_key text not null default '',
  place_name text,
  zip_code text,
  state_rate_ppm integer not null,
  local_rate_min_ppm integer,
  local_rate_max_ppm integer,
  combined_rate_min_ppm integer,
  combined_rate_max_ppm integer,
  jurisdiction_count integer not null default 1,
  availability text not null,
  source_code text not null,
  effective_date date not null,
  unavailability_reason text,
  constraint finance_salt_sales_scope_check check (
    scope_type in ('state', 'county', 'city', 'zip_summary')
  ),
  constraint finance_salt_sales_state_ab_check check (
    state_ab ~ '^[A-Z]{2}$'
  ),
  constraint finance_salt_sales_county_fips_check check (
    county_fips is null or county_fips ~ '^[0-9]{5}$'
  ),
  constraint finance_salt_sales_zip_check check (
    zip_code is null or zip_code ~ '^[0-9]{5}$'
  ),
  constraint finance_salt_sales_availability_check check (
    availability in ('VERIFIED', 'NOT_APPLICABLE', 'UNAVAILABLE')
  ),
  constraint finance_salt_sales_source_code_check check (
    source_code in ('SST', 'TX_COMPTROLLER', 'STATE_DOR', 'STATUTE_NO_LOCAL', 'STATUTE_NO_SALES_TAX')
  ),
  constraint finance_salt_sales_rate_bounds_check check (
    state_rate_ppm >= 0 and state_rate_ppm <= 250000
    and (local_rate_min_ppm is null or (local_rate_min_ppm >= 0 and local_rate_min_ppm <= 250000))
    and (local_rate_max_ppm is null or (local_rate_max_ppm >= 0 and local_rate_max_ppm <= 250000))
    and (local_rate_min_ppm is null or local_rate_max_ppm is null or local_rate_max_ppm >= local_rate_min_ppm)
    and (combined_rate_min_ppm is null or combined_rate_max_ppm is null or combined_rate_max_ppm >= combined_rate_min_ppm)
    and jurisdiction_count >= 0
  ),
  constraint finance_salt_sales_unavailable_invariant check (
    availability <> 'UNAVAILABLE'
    or (local_rate_min_ppm is null and local_rate_max_ppm is null and combined_rate_min_ppm is null and combined_rate_max_ppm is null)
  )
);

create index finance_salt_sales_lookup_state_idx
  on public.finance_salt_sales_tax_rates (dataset_version_id, scope_type, state_ab);

create index finance_salt_sales_lookup_county_idx
  on public.finance_salt_sales_tax_rates (dataset_version_id, county_fips)
  where county_fips is not null;

create index finance_salt_sales_lookup_zip_idx
  on public.finance_salt_sales_tax_rates (dataset_version_id, zip_code)
  where zip_code is not null;

-- -----------------------------------------------------------------------------
-- 4. finance_salt_local_income_tax_rates
-- Distinguishes confirmed absence ('NOT_APPLICABLE'), verified schedules
-- ('VERIFIED'), and unmodeled/ambiguous jurisdictions ('UNAVAILABLE').
-- -----------------------------------------------------------------------------

create table public.finance_salt_local_income_tax_rates (
  id uuid primary key default gen_random_uuid(),
  dataset_version_id uuid not null
    references public.finance_salt_dataset_versions (id)
    on delete cascade,
  scope_type text not null,
  state_ab text not null,
  county_fips text,
  place_key text not null default '',
  place_name text,
  tax_model text not null,
  rate_ppm integer,
  model_params jsonb not null default '{}'::jsonb,
  availability text not null,
  source_reference text not null,
  unavailability_reason text,
  constraint finance_salt_local_inc_scope_check check (
    scope_type in ('state_none', 'county', 'city', 'school_district', 'regional')
  ),
  constraint finance_salt_local_inc_state_ab_check check (
    state_ab ~ '^[A-Z]{2}$'
  ),
  constraint finance_salt_local_inc_county_fips_check check (
    county_fips is null or county_fips ~ '^[0-9]{5}$'
  ),
  constraint finance_salt_local_inc_model_check check (
    tax_model in (
      'none',
      'flat_gross',
      'flat_state_taxable',
      'pct_of_state_tax',
      'progressive_brackets',
      'flat_dollar_fee',
      'threshold_surtax'
    )
  ),
  constraint finance_salt_local_inc_availability_check check (
    availability in ('VERIFIED', 'NOT_APPLICABLE', 'UNAVAILABLE')
  ),
  constraint finance_salt_local_inc_rate_check check (
    rate_ppm is null or (rate_ppm >= 0 and rate_ppm <= 250000)
  ),
  constraint finance_salt_local_inc_unavailable_invariant check (
    availability <> 'UNAVAILABLE' or rate_ppm is null
  ),
  constraint finance_salt_local_inc_none_invariant check (
    availability <> 'NOT_APPLICABLE' or (tax_model = 'none' and coalesce(rate_ppm, 0) = 0)
  )
);

create index finance_salt_local_inc_state_idx
  on public.finance_salt_local_income_tax_rates (dataset_version_id, scope_type, state_ab);

create index finance_salt_local_inc_county_idx
  on public.finance_salt_local_income_tax_rates (dataset_version_id, county_fips)
  where county_fips is not null;

-- -----------------------------------------------------------------------------
-- 5. RLS & Direct Privilege Revocation (service_role only)
-- -----------------------------------------------------------------------------

alter table public.finance_salt_dataset_versions enable row level security;
alter table public.finance_salt_property_tax_rates enable row level security;
alter table public.finance_salt_sales_tax_rates enable row level security;
alter table public.finance_salt_local_income_tax_rates enable row level security;

revoke all on table public.finance_salt_dataset_versions from public, anon, authenticated;
revoke all on table public.finance_salt_property_tax_rates from public, anon, authenticated;
revoke all on table public.finance_salt_sales_tax_rates from public, anon, authenticated;
revoke all on table public.finance_salt_local_income_tax_rates from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 6. SECURITY DEFINER Mutating RPCs (registered in lib/platform/writeFreeze.ts)
-- -----------------------------------------------------------------------------

create or replace function public.import_finance_salt_dataset(
  p_dataset_domain text,
  p_version_label text,
  p_period_label text,
  p_period_start_year integer,
  p_period_end_year integer,
  p_effective_start date,
  p_effective_end date,
  p_source_summary text,
  p_source_sha256 text,
  p_canonical_sha256 text,
  p_validation_report jsonb,
  p_imported_by_clerk_user_id text,
  p_rows jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version_id uuid;
  v_row_count integer;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception using errcode = '22023', message = 'FINANCE_SALT_ROWS_ARRAY_REQUIRED';
  end if;

  v_row_count := jsonb_array_length(p_rows);

  insert into public.finance_salt_dataset_versions (
    dataset_domain,
    version_label,
    period_label,
    period_start_year,
    period_end_year,
    effective_start,
    effective_end,
    source_summary,
    source_sha256,
    canonical_sha256,
    status,
    row_count,
    validation_report,
    imported_by_clerk_user_id
  )
  values (
    p_dataset_domain,
    btrim(p_version_label),
    btrim(p_period_label),
    p_period_start_year,
    p_period_end_year,
    p_effective_start,
    p_effective_end,
    btrim(p_source_summary),
    lower(btrim(p_source_sha256)),
    lower(btrim(p_canonical_sha256)),
    'imported',
    v_row_count,
    coalesce(p_validation_report, '{}'::jsonb),
    btrim(p_imported_by_clerk_user_id)
  )
  returning id into v_version_id;

  if p_dataset_domain = 'property_tax_acs' then
    insert into public.finance_salt_property_tax_rates (
      dataset_version_id,
      county_fips,
      state_ab,
      acs_start_year,
      acs_end_year,
      aggregate_taxes_paid_dollars,
      aggregate_home_value_dollars,
      effective_rate_ppm,
      availability,
      unavailability_reason,
      source_table
    )
    select
      v_version_id,
      r.county_fips,
      upper(r.state_ab),
      r.acs_start_year,
      r.acs_end_year,
      r.aggregate_taxes_paid_dollars,
      r.aggregate_home_value_dollars,
      r.effective_rate_ppm,
      r.availability,
      r.unavailability_reason,
      coalesce(nullif(btrim(r.source_table), ''), 'ACS5_B25090_B25082')
    from jsonb_to_recordset(p_rows) as r(
      county_fips text,
      state_ab text,
      acs_start_year integer,
      acs_end_year integer,
      aggregate_taxes_paid_dollars bigint,
      aggregate_home_value_dollars bigint,
      effective_rate_ppm integer,
      availability text,
      unavailability_reason text,
      source_table text
    );
  elsif p_dataset_domain = 'sales_tax' then
    insert into public.finance_salt_sales_tax_rates (
      dataset_version_id,
      scope_type,
      state_ab,
      county_fips,
      place_key,
      place_name,
      zip_code,
      state_rate_ppm,
      local_rate_min_ppm,
      local_rate_max_ppm,
      combined_rate_min_ppm,
      combined_rate_max_ppm,
      jurisdiction_count,
      availability,
      source_code,
      effective_date,
      unavailability_reason
    )
    select
      v_version_id,
      r.scope_type,
      upper(r.state_ab),
      r.county_fips,
      coalesce(r.place_key, ''),
      r.place_name,
      r.zip_code,
      r.state_rate_ppm,
      r.local_rate_min_ppm,
      r.local_rate_max_ppm,
      r.combined_rate_min_ppm,
      r.combined_rate_max_ppm,
      coalesce(r.jurisdiction_count, 1),
      r.availability,
      r.source_code,
      r.effective_date,
      r.unavailability_reason
    from jsonb_to_recordset(p_rows) as r(
      scope_type text,
      state_ab text,
      county_fips text,
      place_key text,
      place_name text,
      zip_code text,
      state_rate_ppm integer,
      local_rate_min_ppm integer,
      local_rate_max_ppm integer,
      combined_rate_min_ppm integer,
      combined_rate_max_ppm integer,
      jurisdiction_count integer,
      availability text,
      source_code text,
      effective_date date,
      unavailability_reason text
    );
  elsif p_dataset_domain = 'local_income_tax' then
    insert into public.finance_salt_local_income_tax_rates (
      dataset_version_id,
      scope_type,
      state_ab,
      county_fips,
      place_key,
      place_name,
      tax_model,
      rate_ppm,
      model_params,
      availability,
      source_reference,
      unavailability_reason
    )
    select
      v_version_id,
      r.scope_type,
      upper(r.state_ab),
      r.county_fips,
      coalesce(r.place_key, ''),
      r.place_name,
      r.tax_model,
      r.rate_ppm,
      coalesce(r.model_params, '{}'::jsonb),
      r.availability,
      r.source_reference,
      r.unavailability_reason
    from jsonb_to_recordset(p_rows) as r(
      scope_type text,
      state_ab text,
      county_fips text,
      place_key text,
      place_name text,
      tax_model text,
      rate_ppm integer,
      model_params jsonb,
      availability text,
      source_reference text,
      unavailability_reason text
    );
  else
    raise exception using errcode = '22023', message = 'FINANCE_SALT_UNKNOWN_DOMAIN';
  end if;

  return v_version_id;
end;
$$;

create or replace function public.publish_finance_salt_dataset(
  p_dataset_version_id uuid,
  p_published_by_clerk_user_id text
)
returns public.finance_salt_dataset_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target public.finance_salt_dataset_versions;
begin
  if length(btrim(coalesce(p_published_by_clerk_user_id, ''))) = 0 then
    raise exception using errcode = '22023', message = 'FINANCE_SALT_PUBLISHER_REQUIRED';
  end if;

  select * into v_target
  from public.finance_salt_dataset_versions
  where id = p_dataset_version_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'FINANCE_SALT_VERSION_NOT_FOUND';
  end if;

  if v_target.status <> 'imported' then
    raise exception using errcode = '22000', message = 'FINANCE_SALT_VERSION_NOT_IMPORTED';
  end if;

  -- Atomically archive any currently published version in the same domain.
  update public.finance_salt_dataset_versions
  set status = 'archived',
      archived_at = clock_timestamp()
  where dataset_domain = v_target.dataset_domain
    and status = 'published';

  update public.finance_salt_dataset_versions
  set status = 'published',
      published_by_clerk_user_id = btrim(p_published_by_clerk_user_id),
      published_at = clock_timestamp()
  where id = p_dataset_version_id
  returning * into v_target;

  return v_target;
end;
$$;

create or replace function public.import_census_gazetteer_counties(
  p_gazetteer_vintage text,
  p_counties jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vintage text := btrim(coalesce(p_gazetteer_vintage, ''));
  v_inserted integer := 0;
begin
  if length(v_vintage) = 0 then
    raise exception using errcode = '22023', message = 'GAZETTEER_VINTAGE_REQUIRED';
  end if;

  if p_counties is null or jsonb_typeof(p_counties) <> 'array' then
    raise exception using errcode = '22023', message = 'GAZETTEER_COUNTIES_ARRAY_REQUIRED';
  end if;

  insert into public.county_fips_names (
    gazetteer_vintage,
    county_fips,
    state_ab,
    name
  )
  select
    v_vintage,
    r.county_fips,
    upper(btrim(r.state_ab)),
    btrim(r.name)
  from jsonb_to_recordset(p_counties) as r(
    county_fips text,
    state_ab text,
    name text
  )
  on conflict (gazetteer_vintage, county_fips)
  do update set
    state_ab = excluded.state_ab,
    name = excluded.name;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public.import_finance_salt_dataset(text, text, text, integer, integer, date, date, text, text, text, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.import_finance_salt_dataset(text, text, text, integer, integer, date, date, text, text, text, jsonb, text, jsonb) to service_role;

revoke all on function public.publish_finance_salt_dataset(uuid, text) from public, anon, authenticated;
grant execute on function public.publish_finance_salt_dataset(uuid, text) to service_role;

revoke all on function public.import_census_gazetteer_counties(text, jsonb) from public, anon, authenticated;
grant execute on function public.import_census_gazetteer_counties(text, jsonb) to service_role;
