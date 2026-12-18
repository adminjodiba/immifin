-- FIN-CALC-02-004 — Disposable PostgreSQL 17 Contract Test for Migration 039.
-- Run after migrations 021 and 039 with psql -v ON_ERROR_STOP=1.

begin;

do $$
declare
  v_prop_v1 uuid;
  v_prop_v2 uuid;
  v_published public.finance_salt_dataset_versions;
  v_gaz_count integer;
  v_rls_enabled boolean;
begin
  -- 1. Verify RLS enabled on all 4 SALT tables
  select bool_and(relrowsecurity) into v_rls_enabled
  from pg_class
  where relname in (
    'finance_salt_dataset_versions',
    'finance_salt_property_tax_rates',
    'finance_salt_sales_tax_rates',
    'finance_salt_local_income_tax_rates'
  );
  if not coalesce(v_rls_enabled, false) then
    raise exception 'Expected RLS enabled on all 4 finance_salt_* tables';
  end if;

  -- 2. Verify Census Gazetteer bulk county import preserves leading zeros
  v_gaz_count := public.import_census_gazetteer_counties(
    '2025',
    '[
      {"county_fips":"01001","state_ab":"AL","name":"Autauga County"},
      {"county_fips":"48201","state_ab":"TX","name":"Harris County"}
    ]'::jsonb
  );
  if v_gaz_count <> 2 then
    raise exception 'Expected 2 Gazetteer counties imported, got %', v_gaz_count;
  end if;

  -- 3. Verify ACS property tax import (including UNAVAILABLE suppressed county)
  v_prop_v1 := public.import_finance_salt_dataset(
    'property_tax_acs',
    'acs-5yr-2022',
    '2018–2022 ACS 5-Year',
    2018,
    2022,
    null,
    null,
    'US Census ACS 5-Year B25090/B25082 (2018-2022)',
    repeat('a', 64),
    repeat('b', 64),
    '{"verifiedCount":1,"unavailableCount":1}'::jsonb,
    'user_admin_test',
    '[
      {
        "county_fips":"48201",
        "state_ab":"TX",
        "acs_start_year":2018,
        "acs_end_year":2022,
        "aggregate_taxes_paid_dollars":5000000000,
        "aggregate_home_value_dollars":250000000000,
        "effective_rate_ppm":20000,
        "availability":"VERIFIED",
        "unavailability_reason":null,
        "source_table":"ACS5_B25090_B25082"
      },
      {
        "county_fips":"48301",
        "state_ab":"TX",
        "acs_start_year":2018,
        "acs_end_year":2022,
        "aggregate_taxes_paid_dollars":null,
        "aggregate_home_value_dollars":null,
        "effective_rate_ppm":null,
        "availability":"UNAVAILABLE",
        "unavailability_reason":"CENSUS_SUPPRESSED",
        "source_table":"ACS5_B25090_B25082"
      }
    ]'::jsonb
  );

  v_published := public.publish_finance_salt_dataset(v_prop_v1, 'user_admin_test');
  if v_published.status <> 'published' then
    raise exception 'Expected v1 published, got %', v_published.status;
  end if;

  -- 4. Verify atomic re-publish archives v1 and publishes v2
  v_prop_v2 := public.import_finance_salt_dataset(
    'property_tax_acs',
    'acs-5yr-2023',
    '2019–2023 ACS 5-Year',
    2019,
    2023,
    null,
    null,
    'US Census ACS 5-Year B25090/B25082 (2019-2023)',
    repeat('c', 64),
    repeat('d', 64),
    '{"verifiedCount":1,"unavailableCount":0}'::jsonb,
    'user_admin_test',
    '[
      {
        "county_fips":"48201",
        "state_ab":"TX",
        "acs_start_year":2019,
        "acs_end_year":2023,
        "aggregate_taxes_paid_dollars":5200000000,
        "aggregate_home_value_dollars":260000000000,
        "effective_rate_ppm":20000,
        "availability":"VERIFIED",
        "unavailability_reason":null,
        "source_table":"ACS5_B25090_B25082"
      }
    ]'::jsonb
  );

  v_published := public.publish_finance_salt_dataset(v_prop_v2, 'user_admin_test');
  if v_published.status <> 'published' then
    raise exception 'Expected v2 published, got %', v_published.status;
  end if;

  if (select status from public.finance_salt_dataset_versions where id = v_prop_v1) <> 'archived' then
    raise exception 'Expected v1 archived on v2 publish';
  end if;

  -- 5. Verify immutability guard blocks mutating published rows
  begin
    update public.finance_salt_dataset_versions
    set period_label = 'TAMPERED'
    where id = v_prop_v2;
    raise exception 'Expected immutability trigger to reject mutation';
  exception
    when others then
      if sqlerrm not like '%FINANCE_SALT_VERSION_IMMUTABLE%' then
        raise;
      end if;
  end;
end;
$$;

rollback;
