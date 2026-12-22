-- Disposable PostgreSQL contract test for Migration 042 (FIN-CALC-03 COL datasets).
-- Run against a disposable local PostgreSQL instance with ON_ERROR_STOP=1 after applying Migration 042.
begin;

do $$
declare
  v_rpp_v1 uuid;
  v_rpp_v2 uuid;
  v_count integer;
  v_pub public.finance_col_dataset_versions;
  v_err text;
  v_tbl text;
  v_rls boolean;
  v_fn record;
begin
  -- 0. Verify RLS enabled & zero anon/authenticated grants on all 6 COL tables
  foreach v_tbl in array array[
    'finance_col_dataset_versions',
    'finance_col_rpp_indices',
    'finance_col_county_cbsa_map',
    'finance_col_hud_fmr_rates',
    'finance_col_bls_ce_baselines',
    'finance_col_childcare_rates'
  ] loop
    select c.relrowsecurity
    into v_rls
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = v_tbl;

    if v_rls is distinct from true then
      raise exception 'RLS not enabled on public.%', v_tbl;
    end if;

    if has_table_privilege('anon', format('public.%I', v_tbl), 'SELECT')
       or has_table_privilege('anon', format('public.%I', v_tbl), 'INSERT')
       or has_table_privilege('authenticated', format('public.%I', v_tbl), 'SELECT')
       or has_table_privilege('authenticated', format('public.%I', v_tbl), 'INSERT') then
      raise exception 'Unexpected anon/authenticated table grant on public.%', v_tbl;
    end if;

    if not has_table_privilege('service_role', format('public.%I', v_tbl), 'SELECT')
       or not has_table_privilege('service_role', format('public.%I', v_tbl), 'INSERT') then
      raise exception 'Missing service_role table grant on public.%', v_tbl;
    end if;
  end loop;

  -- 0b. Verify SECURITY DEFINER, empty search_path, and service_role-only EXECUTE on RPCs
  for v_fn in
    select p.oid, p.proname, p.prosecdef, p.proconfig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'enforce_finance_col_version_immutability',
        'import_finance_col_dataset',
        'import_finance_col_batch',
        'publish_finance_col_dataset'
      )
  loop
    if not v_fn.prosecdef then
      raise exception 'Function % is not SECURITY DEFINER', v_fn.proname;
    end if;
    if v_fn.proconfig is null or not ('search_path=' = any(v_fn.proconfig) or 'search_path=""' = any(v_fn.proconfig)) then
      raise exception 'Function % missing SET search_path = ''''', v_fn.proname;
    end if;
    if v_fn.proname <> 'enforce_finance_col_version_immutability' then
      if has_function_privilege('anon', v_fn.oid, 'EXECUTE')
         or has_function_privilege('authenticated', v_fn.oid, 'EXECUTE') then
        raise exception 'Unexpected anon/authenticated EXECUTE on %', v_fn.proname;
      end if;
      if not has_function_privilege('service_role', v_fn.oid, 'EXECUTE') then
        raise exception 'Missing service_role EXECUTE on %', v_fn.proname;
      end if;
    end if;
  end loop;

  -- 1. Import BEA RPP v1 & batch insert
  v_rpp_v1 := public.import_finance_col_dataset(
    'bea_rpp',
    'bea-rpp-2024-test',
    2024,
    '2024-01-01',
    'BEA SARPP/MARPP/PARPP 2024',
    repeat('a', 64),
    repeat('b', 64),
    '{"verified":true}'::jsonb
  );

  v_count := public.import_finance_col_batch(
    v_rpp_v1,
    'rpp_indices',
    '[{"geo_type":"state","geo_code":"TX","geo_name":"Texas","all_items_bps":9740,"goods_bps":9810,"rents_bps":9520,"utilities_bps":9940,"other_services_bps":9780}]'::jsonb
  );
  if v_count <> 1 then
    raise exception 'Expected 1 RPP row inserted, got %', v_count;
  end if;

  -- 2. Publish v1
  v_pub := public.publish_finance_col_dataset(v_rpp_v1, 'clerk_admin_test');
  if v_pub.status <> 'published' then
    raise exception 'Expected v1 published';
  end if;

  -- 3. Mutating published version (batch insert OR direct update) must fail closed
  begin
    perform public.import_finance_col_batch(
      v_rpp_v1,
      'rpp_indices',
      '[{"geo_type":"state","geo_code":"CA","geo_name":"California","all_items_bps":11250,"goods_bps":10500,"rents_bps":14800,"utilities_bps":12000,"other_services_bps":10800}]'::jsonb
    );
    raise exception 'Expected published version batch insert to fail';
  exception when others then
    v_err := sqlerrm;
    if position('FINANCE_COL_VERSION_IMMUTABLE' in v_err) = 0 then
      raise exception 'Unexpected error: %', v_err;
    end if;
  end;

  begin
    update public.finance_col_dataset_versions
    set source_summary = 'tampered'
    where id = v_rpp_v1;
    raise exception 'Expected published version metadata update to fail';
  exception when others then
    v_err := sqlerrm;
    if position('FINANCE_COL_VERSION_IMMUTABLE' in v_err) = 0 then
      raise exception 'Unexpected update error: %', v_err;
    end if;
  end;

  -- 4. Publish v2 atomically archives v1
  v_rpp_v2 := public.import_finance_col_dataset(
    'bea_rpp',
    'bea-rpp-2025-test',
    2025,
    '2025-01-01',
    'BEA SARPP/MARPP/PARPP 2025',
    repeat('c', 64),
    repeat('d', 64),
    '{"verified":true}'::jsonb
  );
  perform public.publish_finance_col_dataset(v_rpp_v2, 'clerk_admin_test');

  if (select status from public.finance_col_dataset_versions where id = v_rpp_v1) <> 'archived' then
    raise exception 'Expected v1 archived after v2 publish';
  end if;

  if (select count(*) from public.finance_col_dataset_versions where dataset_domain = 'bea_rpp' and status = 'published') <> 1 then
    raise exception 'Expected exactly 1 published bea_rpp version';
  end if;
end;
$$;

rollback;
