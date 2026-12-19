-- FIN-CALC-03 — Shared Location Cost Engine (COL & Household Expense Datasets).
-- PREPARED MIGRATION ONLY — DO NOT APPLY TO DEV OR PROD WITHOUT SEPARATE FOUNDER AUTHORIZATION.
-- Strictly additive and non-destructive: preserves all existing Calculator #1, Calculator #2 SALT,
-- Immigration, Billing, and Legal tables untouched.

-- 1. Governed version registry for Cost-of-Living & Household Expense datasets.
create table if not exists public.finance_col_dataset_versions (
  id uuid primary key default gen_random_uuid(),
  dataset_domain text not null,
  version_label text not null,
  vintage_year integer not null,
  effective_start date not null,
  source_summary text not null,
  source_sha256 text not null,
  canonical_sha256 text not null,
  status text not null default 'imported',
  validation_report jsonb not null default '{}'::jsonb,
  imported_at timestamptz not null default now(),
  published_at timestamptz,
  published_by_clerk_user_id text,
  constraint finance_col_versions_domain_check check (
    dataset_domain in ('bea_rpp', 'hud_fmr', 'bls_ce', 'dol_ndcp')
  ),
  constraint finance_col_versions_status_check check (
    status in ('imported', 'published', 'archived')
  ),
  constraint finance_col_versions_vintage_check check (
    vintage_year >= 2015 and vintage_year <= 2100
  ),
  constraint finance_col_versions_sha_check check (
    source_sha256 ~ '^[0-9a-f]{64}$' and canonical_sha256 ~ '^[0-9a-f]{64}$'
  ),
  constraint finance_col_versions_unique_label unique (dataset_domain, version_label)
);

-- At most one 'published' version per dataset_domain at a time.
create unique index if not exists finance_col_versions_one_published_per_domain_idx
  on public.finance_col_dataset_versions (dataset_domain)
  where status = 'published';

create index if not exists finance_col_versions_domain_status_idx
  on public.finance_col_dataset_versions (dataset_domain, status, vintage_year desc);

-- Immutability guard: once published or archived, version metadata & hashes cannot be mutated
-- (only status transition published -> archived is permitted during atomic publication).
create or replace function public.enforce_finance_col_version_immutability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status in ('published', 'archived') then
    if new.status = 'archived' and old.status = 'published'
       and new.dataset_domain = old.dataset_domain
       and new.version_label = old.version_label
       and new.vintage_year = old.vintage_year
       and new.effective_start = old.effective_start
       and new.source_sha256 = old.source_sha256
       and new.canonical_sha256 = old.canonical_sha256 then
      return new;
    end if;
    raise exception using
      errcode = '22000',
      message = 'FINANCE_COL_VERSION_IMMUTABLE';
  end if;
  return new;
end;
$$;

drop trigger if exists finance_col_versions_immutable on public.finance_col_dataset_versions;
create trigger finance_col_versions_immutable
  before update on public.finance_col_dataset_versions
  for each row
  execute function public.enforce_finance_col_version_immutability();

-- 2. BEA Regional Price Parities (SARPP state, MARPP metro, PARPP state non-metro).
--    Stored in integer basis points where 10000 = 100.00 (U.S. average).
create table if not exists public.finance_col_rpp_indices (
  dataset_version_id uuid not null
    references public.finance_col_dataset_versions (id)
    on delete cascade,
  geo_type text not null,
  geo_code text not null,
  geo_name text not null,
  all_items_bps integer not null,
  goods_bps integer not null,
  rents_bps integer not null,
  utilities_bps integer not null,
  other_services_bps integer not null,
  primary key (dataset_version_id, geo_type, geo_code),
  constraint finance_col_rpp_geo_type_check check (
    geo_type in ('state', 'msa', 'state_nonmetro')
  ),
  constraint finance_col_rpp_bounds_check check (
    all_items_bps between 5000 and 25000
    and goods_bps between 5000 and 25000
    and rents_bps between 3000 and 40000
    and utilities_bps between 3000 and 40000
    and other_services_bps between 5000 and 25000
  )
);

create index if not exists finance_col_rpp_lookup_idx
  on public.finance_col_rpp_indices (dataset_version_id, geo_type, geo_code);

-- 3. OMB/Census County-to-CBSA/MSA delineation map (paired with BEA RPP version).
create table if not exists public.finance_col_county_cbsa_map (
  dataset_version_id uuid not null
    references public.finance_col_dataset_versions (id)
    on delete cascade,
  county_fips text not null,
  state_ab text not null,
  cbsa_code text,
  cbsa_title text,
  is_metro boolean not null default false,
  primary key (dataset_version_id, county_fips),
  constraint finance_col_cbsa_county_check check (county_fips ~ '^[0-9]{5}$'),
  constraint finance_col_cbsa_state_check check (state_ab ~ '^[A-Z]{2}$'),
  constraint finance_col_cbsa_metro_invariant check (
    (is_metro = true and cbsa_code is not null and cbsa_code ~ '^[0-9]{5}$')
    or (is_metro = false)
  )
);

create index if not exists finance_col_cbsa_lookup_idx
  on public.finance_col_county_cbsa_map (dataset_version_id, county_fips);

-- 4. HUD Fair Market Rents (county FMR, metro ZIP SAFMR, and state-level fallback).
--    Stored in monthly integer US cents (Gross Rent = shelter + basic tenant-paid utilities).
create table if not exists public.finance_col_hud_fmr_rates (
  dataset_version_id uuid not null
    references public.finance_col_dataset_versions (id)
    on delete cascade,
  scope_type text not null,
  geo_code text not null,
  state_ab text not null,
  br0_cents integer not null,
  br1_cents integer not null,
  br2_cents integer not null,
  br3_cents integer not null,
  br4_cents integer not null,
  primary key (dataset_version_id, scope_type, geo_code),
  constraint finance_col_hud_scope_check check (
    scope_type in ('state', 'county', 'zcta')
  ),
  constraint finance_col_hud_state_check check (state_ab ~ '^[A-Z]{2}$'),
  constraint finance_col_hud_cents_check check (
    br0_cents > 0 and br1_cents > 0 and br2_cents > 0 and br3_cents > 0 and br4_cents > 0
  )
);

create index if not exists finance_col_hud_lookup_idx
  on public.finance_col_hud_fmr_rates (dataset_version_id, scope_type, geo_code);

-- 5. BLS Consumer Expenditure Survey (CE) annual baselines by household size (1..5+).
--    Strictly excludes shelter, personal taxes, property taxes, childcare, and pensions/savings.
create table if not exists public.finance_col_bls_ce_baselines (
  dataset_version_id uuid not null
    references public.finance_col_dataset_versions (id)
    on delete cascade,
  household_size integer not null,
  food_home_cents integer not null,
  food_away_cents integer not null,
  transportation_cents integer not null,
  utilities_cents integer not null,
  healthcare_cents integer not null,
  other_non_tax_cents integer not null,
  primary key (dataset_version_id, household_size),
  constraint finance_col_bls_size_check check (household_size between 1 and 5),
  constraint finance_col_bls_cents_check check (
    food_home_cents >= 0
    and food_away_cents >= 0
    and transportation_cents >= 0
    and utilities_cents >= 0
    and healthcare_cents >= 0
    and other_non_tax_cents >= 0
  )
);

-- 6. DOL Women's Bureau National Database of Childcare Prices (NDCP).
--    County medians + pre-computed state medians; missing/suppressed rows fail closed UNAVAILABLE.
create table if not exists public.finance_col_childcare_rates (
  dataset_version_id uuid not null
    references public.finance_col_dataset_versions (id)
    on delete cascade,
  scope_type text not null,
  geo_code text not null,
  state_ab text not null,
  infant_monthly_cents integer,
  toddler_monthly_cents integer,
  preschool_monthly_cents integer,
  school_age_monthly_cents integer,
  availability text not null,
  unavailability_reason text,
  primary key (dataset_version_id, scope_type, geo_code),
  constraint finance_col_childcare_scope_check check (
    scope_type in ('county', 'state_median')
  ),
  constraint finance_col_childcare_state_check check (state_ab ~ '^[A-Z]{2}$'),
  constraint finance_col_childcare_availability_check check (
    availability in ('VERIFIED', 'UNAVAILABLE')
  ),
  constraint finance_col_childcare_verified_invariant check (
    (availability = 'VERIFIED' and preschool_monthly_cents is not null and preschool_monthly_cents > 0)
    or (availability = 'UNAVAILABLE' and preschool_monthly_cents is null)
  )
);

create index if not exists finance_col_childcare_lookup_idx
  on public.finance_col_childcare_rates (dataset_version_id, scope_type, geo_code);

-- 7. Strict RLS and zero anon/authenticated mutation grants on all 6 tables.
alter table public.finance_col_dataset_versions enable row level security;
alter table public.finance_col_rpp_indices enable row level security;
alter table public.finance_col_county_cbsa_map enable row level security;
alter table public.finance_col_hud_fmr_rates enable row level security;
alter table public.finance_col_bls_ce_baselines enable row level security;
alter table public.finance_col_childcare_rates enable row level security;

revoke all on table
  public.finance_col_dataset_versions,
  public.finance_col_rpp_indices,
  public.finance_col_county_cbsa_map,
  public.finance_col_hud_fmr_rates,
  public.finance_col_bls_ce_baselines,
  public.finance_col_childcare_rates
from public, anon, authenticated;

grant select, insert, update, delete on table
  public.finance_col_dataset_versions,
  public.finance_col_rpp_indices,
  public.finance_col_county_cbsa_map,
  public.finance_col_hud_fmr_rates,
  public.finance_col_bls_ce_baselines,
  public.finance_col_childcare_rates
to service_role;

-- 8. Governed SECURITY DEFINER RPCs (service_role only; registered in lib/platform/writeFreeze.ts).

create or replace function public.import_finance_col_dataset(
  p_dataset_domain text,
  p_version_label text,
  p_vintage_year integer,
  p_effective_start date,
  p_source_summary text,
  p_source_sha256 text,
  p_canonical_sha256 text,
  p_validation_report jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.finance_col_dataset_versions (
    dataset_domain,
    version_label,
    vintage_year,
    effective_start,
    source_summary,
    source_sha256,
    canonical_sha256,
    status,
    validation_report
  )
  values (
    p_dataset_domain,
    p_version_label,
    p_vintage_year,
    p_effective_start,
    p_source_summary,
    p_source_sha256,
    p_canonical_sha256,
    'imported',
    coalesce(p_validation_report, '{}'::jsonb)
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.import_finance_col_batch(
  p_dataset_version_id uuid,
  p_target_table text,
  p_rows jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.finance_col_dataset_versions;
  v_count integer := 0;
begin
  if p_dataset_version_id is null then
    raise exception 'dataset_version_id is required';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'rows must be a JSON array';
  end if;

  select *
  into v_version
  from public.finance_col_dataset_versions
  where id = p_dataset_version_id;

  if not found then
    raise exception 'FINANCE_COL_VERSION_NOT_FOUND';
  end if;

  if v_version.status <> 'imported' then
    raise exception using
      errcode = '22000',
      message = 'FINANCE_COL_VERSION_IMMUTABLE';
  end if;

  if p_target_table = 'rpp_indices' and v_version.dataset_domain = 'bea_rpp' then
    insert into public.finance_col_rpp_indices (
      dataset_version_id, geo_type, geo_code, geo_name,
      all_items_bps, goods_bps, rents_bps, utilities_bps, other_services_bps
    )
    select
      p_dataset_version_id,
      (elem ->> 'geo_type'),
      (elem ->> 'geo_code'),
      (elem ->> 'geo_name'),
      (elem ->> 'all_items_bps')::integer,
      (elem ->> 'goods_bps')::integer,
      (elem ->> 'rents_bps')::integer,
      (elem ->> 'utilities_bps')::integer,
      (elem ->> 'other_services_bps')::integer
    from jsonb_array_elements(p_rows) as elem
    on conflict (dataset_version_id, geo_type, geo_code) do nothing;
    get diagnostics v_count = row_count;

  elsif p_target_table = 'county_cbsa_map' and v_version.dataset_domain = 'bea_rpp' then
    insert into public.finance_col_county_cbsa_map (
      dataset_version_id, county_fips, state_ab, cbsa_code, cbsa_title, is_metro
    )
    select
      p_dataset_version_id,
      (elem ->> 'county_fips'),
      (elem ->> 'state_ab'),
      nullif(elem ->> 'cbsa_code', ''),
      nullif(elem ->> 'cbsa_title', ''),
      coalesce((elem ->> 'is_metro')::boolean, false)
    from jsonb_array_elements(p_rows) as elem
    on conflict (dataset_version_id, county_fips) do nothing;
    get diagnostics v_count = row_count;

  elsif p_target_table = 'hud_fmr_rates' and v_version.dataset_domain = 'hud_fmr' then
    insert into public.finance_col_hud_fmr_rates (
      dataset_version_id, scope_type, geo_code, state_ab,
      br0_cents, br1_cents, br2_cents, br3_cents, br4_cents
    )
    select
      p_dataset_version_id,
      (elem ->> 'scope_type'),
      (elem ->> 'geo_code'),
      (elem ->> 'state_ab'),
      (elem ->> 'br0_cents')::integer,
      (elem ->> 'br1_cents')::integer,
      (elem ->> 'br2_cents')::integer,
      (elem ->> 'br3_cents')::integer,
      (elem ->> 'br4_cents')::integer
    from jsonb_array_elements(p_rows) as elem
    on conflict (dataset_version_id, scope_type, geo_code) do nothing;
    get diagnostics v_count = row_count;

  elsif p_target_table = 'bls_ce_baselines' and v_version.dataset_domain = 'bls_ce' then
    insert into public.finance_col_bls_ce_baselines (
      dataset_version_id, household_size,
      food_home_cents, food_away_cents, transportation_cents,
      utilities_cents, healthcare_cents, other_non_tax_cents
    )
    select
      p_dataset_version_id,
      (elem ->> 'household_size')::integer,
      (elem ->> 'food_home_cents')::integer,
      (elem ->> 'food_away_cents')::integer,
      (elem ->> 'transportation_cents')::integer,
      (elem ->> 'utilities_cents')::integer,
      (elem ->> 'healthcare_cents')::integer,
      (elem ->> 'other_non_tax_cents')::integer
    from jsonb_array_elements(p_rows) as elem
    on conflict (dataset_version_id, household_size) do nothing;
    get diagnostics v_count = row_count;

  elsif p_target_table = 'childcare_rates' and v_version.dataset_domain = 'dol_ndcp' then
    insert into public.finance_col_childcare_rates (
      dataset_version_id, scope_type, geo_code, state_ab,
      infant_monthly_cents, toddler_monthly_cents,
      preschool_monthly_cents, school_age_monthly_cents,
      availability, unavailability_reason
    )
    select
      p_dataset_version_id,
      (elem ->> 'scope_type'),
      (elem ->> 'geo_code'),
      (elem ->> 'state_ab'),
      nullif(elem ->> 'infant_monthly_cents', '')::integer,
      nullif(elem ->> 'toddler_monthly_cents', '')::integer,
      nullif(elem ->> 'preschool_monthly_cents', '')::integer,
      nullif(elem ->> 'school_age_monthly_cents', '')::integer,
      (elem ->> 'availability'),
      nullif(elem ->> 'unavailability_reason', '')
    from jsonb_array_elements(p_rows) as elem
    on conflict (dataset_version_id, scope_type, geo_code) do nothing;
    get diagnostics v_count = row_count;

  else
    raise exception 'FINANCE_COL_TARGET_DOMAIN_MISMATCH: % / %', p_target_table, v_version.dataset_domain;
  end if;

  return v_count;
end;
$$;

create or replace function public.publish_finance_col_dataset(
  p_dataset_version_id uuid,
  p_published_by_clerk_user_id text
)
returns public.finance_col_dataset_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target public.finance_col_dataset_versions;
  v_updated public.finance_col_dataset_versions;
begin
  select *
  into v_target
  from public.finance_col_dataset_versions
  where id = p_dataset_version_id
  for update;

  if not found then
    raise exception 'FINANCE_COL_VERSION_NOT_FOUND';
  end if;

  if v_target.status <> 'imported' then
    raise exception using
      errcode = '22000',
      message = 'FINANCE_COL_ONLY_IMPORTED_CAN_PUBLISH';
  end if;

  -- Atomically archive any currently published version for the same dataset_domain.
  update public.finance_col_dataset_versions
  set status = 'archived'
  where dataset_domain = v_target.dataset_domain
    and status = 'published';

  update public.finance_col_dataset_versions
  set status = 'published',
      published_at = now(),
      published_by_clerk_user_id = p_published_by_clerk_user_id
  where id = p_dataset_version_id
  returning * into v_updated;

  return v_updated;
end;
$$;

revoke all on function
  public.import_finance_col_dataset(text, text, integer, date, text, text, text, jsonb),
  public.import_finance_col_batch(uuid, text, jsonb),
  public.publish_finance_col_dataset(uuid, text)
from public, anon, authenticated;

grant execute on function
  public.import_finance_col_dataset(text, text, integer, date, text, text, text, jsonb),
  public.import_finance_col_batch(uuid, text, jsonb),
  public.publish_finance_col_dataset(uuid, text)
to service_role;
