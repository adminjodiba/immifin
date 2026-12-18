-- FIN-CALC-02-008 — Nationwide ACS 5-Year ZCTA (ZIP-Area) Property Tax Enhancement.
-- PREPARED MIGRATION FOR PROD; authorized for DEV apply under FIN-CALC-02-008.
-- Strictly additive and non-destructive: preserves existing county property-tax
-- tables, immutable dataset versions, and Calculator #1 tables untouched.

-- 1. Extend finance_salt_dataset_versions domain check to include 'property_tax_acs_zcta'.
alter table public.finance_salt_dataset_versions
  drop constraint if exists finance_salt_versions_domain_check;

alter table public.finance_salt_dataset_versions
  add constraint finance_salt_versions_domain_check check (
    dataset_domain in (
      'property_tax_acs',
      'property_tax_acs_zcta',
      'sales_tax',
      'local_income_tax'
    )
  );

-- 2. Create finance_salt_zcta_property_tax_rates (US Census ACS 5-Year ZCTA B25090/B25082).
create table if not exists public.finance_salt_zcta_property_tax_rates (
  dataset_version_id uuid not null
    references public.finance_salt_dataset_versions (id)
    on delete cascade,
  zcta5 text not null,
  acs_start_year integer not null,
  acs_end_year integer not null,
  aggregate_taxes_paid_dollars bigint,
  aggregate_taxes_moe_dollars bigint,
  aggregate_home_value_dollars bigint,
  aggregate_home_value_moe_dollars bigint,
  effective_rate_ppm integer,
  availability text not null,
  unavailability_reason text,
  source_table text not null default 'ACS5_ZCTA_B25090_B25082',
  primary key (dataset_version_id, zcta5),
  constraint finance_salt_zcta_prop_zcta5_check check (
    zcta5 ~ '^[0-9]{5}$'
  ),
  constraint finance_salt_zcta_prop_years_check check (
    acs_start_year >= 2005 and acs_end_year = acs_start_year + 4
  ),
  constraint finance_salt_zcta_prop_availability_check check (
    availability in ('VERIFIED', 'UNAVAILABLE')
  ),
  constraint finance_salt_zcta_prop_verified_invariant check (
    (availability = 'VERIFIED' and effective_rate_ppm is not null and effective_rate_ppm >= 0 and effective_rate_ppm <= 250000)
    or (availability = 'UNAVAILABLE' and effective_rate_ppm is null)
  )
);

create index if not exists finance_salt_zcta_prop_lookup_idx
  on public.finance_salt_zcta_property_tax_rates (zcta5, acs_end_year desc);

alter table public.finance_salt_zcta_property_tax_rates enable row level security;

revoke all on table public.finance_salt_zcta_property_tax_rates from public, anon, authenticated;
grant select, insert, update, delete on table public.finance_salt_zcta_property_tax_rates to service_role;

-- 3. Batch-friendly governed RPC for importing ZCTA rows into an 'imported' (staging)
--    version of domain 'property_tax_acs_zcta'. Refuses to mutate published/archived versions.
create or replace function public.import_finance_salt_zcta_batch(
  p_dataset_version_id uuid,
  p_rows jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.finance_salt_dataset_versions;
  v_inserted integer := 0;
begin
  if p_dataset_version_id is null then
    raise exception 'dataset_version_id is required';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'rows must be a JSON array';
  end if;

  select *
  into v_version
  from public.finance_salt_dataset_versions
  where id = p_dataset_version_id;

  if not found then
    raise exception 'FINANCE_SALT_VERSION_NOT_FOUND';
  end if;

  if v_version.dataset_domain <> 'property_tax_acs_zcta' then
    raise exception 'FINANCE_SALT_WRONG_DOMAIN';
  end if;

  if v_version.status <> 'imported' then
    raise exception using
      errcode = '22000',
      message = 'FINANCE_SALT_VERSION_IMMUTABLE';
  end if;

  insert into public.finance_salt_zcta_property_tax_rates (
    dataset_version_id,
    zcta5,
    acs_start_year,
    acs_end_year,
    aggregate_taxes_paid_dollars,
    aggregate_taxes_moe_dollars,
    aggregate_home_value_dollars,
    aggregate_home_value_moe_dollars,
    effective_rate_ppm,
    availability,
    unavailability_reason,
    source_table
  )
  select
    p_dataset_version_id,
    (elem ->> 'zcta5'),
    (elem ->> 'acs_start_year')::integer,
    (elem ->> 'acs_end_year')::integer,
    nullif(elem ->> 'aggregate_taxes_paid_dollars', '')::bigint,
    nullif(elem ->> 'aggregate_taxes_moe_dollars', '')::bigint,
    nullif(elem ->> 'aggregate_home_value_dollars', '')::bigint,
    nullif(elem ->> 'aggregate_home_value_moe_dollars', '')::bigint,
    nullif(elem ->> 'effective_rate_ppm', '')::integer,
    (elem ->> 'availability'),
    nullif(elem ->> 'unavailability_reason', ''),
    coalesce(nullif(elem ->> 'source_table', ''), 'ACS5_ZCTA_B25090_B25082')
  from jsonb_array_elements(p_rows) as elem
  on conflict (dataset_version_id, zcta5) do update set
    aggregate_taxes_paid_dollars = excluded.aggregate_taxes_paid_dollars,
    aggregate_taxes_moe_dollars = excluded.aggregate_taxes_moe_dollars,
    aggregate_home_value_dollars = excluded.aggregate_home_value_dollars,
    aggregate_home_value_moe_dollars = excluded.aggregate_home_value_moe_dollars,
    effective_rate_ppm = excluded.effective_rate_ppm,
    availability = excluded.availability,
    unavailability_reason = excluded.unavailability_reason;

  get diagnostics v_inserted = row_count;

  update public.finance_salt_dataset_versions
  set row_count = (
    select count(*)
    from public.finance_salt_zcta_property_tax_rates
    where dataset_version_id = p_dataset_version_id
  )
  where id = p_dataset_version_id;

  return v_inserted;
end;
$$;

revoke all on function public.import_finance_salt_zcta_batch(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.import_finance_salt_zcta_batch(uuid, jsonb) to service_role;
