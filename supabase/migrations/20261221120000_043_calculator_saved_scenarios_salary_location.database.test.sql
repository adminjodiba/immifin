-- Run ONLY against a fresh disposable local PostgreSQL database using psql -v ON_ERROR_STOP=1.
-- Uses the actual historical migrations and verifies the original failure, fixed lifecycle and quotas.
begin;
create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.profiles (id uuid primary key);
create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end; $$;
\ir 20261101090000_024_calculator_saved_scenarios.sql
\ir 20261102090000_025_finance_tax_rulesets.sql
\ir 20261130090000_029_saved_scenario_tax_ruleset_binding.sql
\ir 20261217120000_040_calculator_saved_scenarios_state_local_tax.sql

insert into public.profiles values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
insert into public.finance_tax_rulesets (
  id, ruleset_key, canonical_ruleset_id, tax_year, version, schema_version, status,
  canonical_payload, canonical_sha256, source_references, source_filename, source_sha256,
  validation_report, published_at, published_by_clerk_user_id
) values (
  '33333333-3333-4333-8333-333333333333', 'fixture', 'fixture-2026', 2026, '2026.6', 2, 'published',
  '{}', repeat('a',64), '[]', 'fixture.json', repeat('b',64), '{}', now(), 'fixture'
);

do $$ begin
  begin
    perform public.create_calculator_saved_scenario('11111111-1111-4111-8111-111111111111', 'salary-location-comparison', 'Before migration', '{"taxYear":2026}', '{}', 5, null);
    raise exception 'Expected unsupported calculator key';
  exception when others then
    if sqlerrm <> 'unsupported calculator key' then raise; end if;
  end;
end $$;
\ir 20261221120000_043_calculator_saved_scenarios_salary_location.sql

do $$
declare
  pro uuid := '11111111-1111-4111-8111-111111111111';
  power uuid := '22222222-2222-4222-8222-222222222222';
  binding uuid := '33333333-3333-4333-8333-333333333333';
  payload jsonb := jsonb_build_object('rulesetId','fixture-2026','rulesetVersion','2026.6','rulesetCanonicalSha256',repeat('a',64),
    'isPartialComparison',true,'winnerStatus','INCONCLUSIVE_PARTIAL_DATA',
    'locationB',jsonb_build_object('annualNetSavingsCents',123456,'missingComponents',jsonb_build_array('Local Employee Payroll Tax (CA)')));
  inputs jsonb := '{"taxYear":2026,"locationA":{"stateCode":"TX"},"locationB":{"stateCode":"CA"}}';
  saved public.calculator_saved_scenarios;
  restored public.calculator_saved_scenarios;
  i integer;
begin
  if has_function_privilege('anon','public.create_calculator_saved_scenario(uuid,text,text,jsonb,jsonb,integer,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.create_calculator_saved_scenario(uuid,text,text,jsonb,jsonb,integer,uuid)','EXECUTE')
    or not has_function_privilege('service_role','public.create_calculator_saved_scenario(uuid,text,text,jsonb,jsonb,integer,uuid)','EXECUTE') then
    raise exception 'RPC grants changed';
  end if;
  -- Existing calculators retain their own names and quotas.
  perform public.create_calculator_saved_scenario(pro,'take-home-pay-savings','Existing 1',inputs,payload,5,binding);
  perform public.create_calculator_saved_scenario(pro,'state-local-tax','Existing 2',inputs,payload,5,binding);
  saved := public.create_calculator_saved_scenario(pro,'salary-location-comparison','Partial scenario',inputs,payload,5,binding);
  select * into restored from public.calculator_saved_scenarios where id = saved.id and profile_id = pro and calculator_key = 'salary-location-comparison';
  if restored.input <> inputs or restored.calculation <> payload or restored.tax_ruleset_id <> binding then
    raise exception 'Partial saved scenario did not round-trip';
  end if;
  begin
    perform public.create_calculator_saved_scenario(pro,'salary-location-comparison','Bad binding',inputs,payload - 'rulesetVersion',5,binding);
    raise exception 'Expected mismatched provenance rejection';
  exception when data_exception then
    if sqlerrm <> 'CALCULATOR_SAVED_SCENARIO_RULESET_MISMATCH' then raise; end if;
  end;
  begin
    perform public.create_calculator_saved_scenario(pro,'salary-location-comparison','Unbound',inputs,payload,5,null);
    raise exception 'Expected missing binding rejection';
  exception when data_exception then
    if sqlerrm <> 'CALCULATOR_SAVED_SCENARIO_RULESET_NOT_FOUND' then raise; end if;
  end;
  begin
    perform public.create_calculator_saved_scenario(pro,'salary-location-comparison',' partial scenario ',inputs,payload,5,binding);
    raise exception 'Expected duplicate rejection';
  exception when unique_violation then null;
  end;
  for i in 2..5 loop
    perform public.create_calculator_saved_scenario(pro,'salary-location-comparison','Pro ' || i,inputs,payload,5,binding);
  end loop;
  begin
    perform public.create_calculator_saved_scenario(pro,'salary-location-comparison','Pro 6',inputs,payload,5,binding);
    raise exception 'Expected Pro quota rejection';
  exception when raise_exception then
    if sqlerrm <> 'SAVED_SCENARIO_LIMIT_REACHED' then raise; end if;
  end;
  delete from public.calculator_saved_scenarios where id = saved.id and profile_id = pro and calculator_key = 'salary-location-comparison';
  if exists(select 1 from public.calculator_saved_scenarios where id = saved.id) then raise exception 'Delete failed'; end if;
  perform public.create_calculator_saved_scenario(pro,'salary-location-comparison','Replacement',inputs,payload,5,binding);
  for i in 1..20 loop
    perform public.create_calculator_saved_scenario(power,'salary-location-comparison','Power ' || i,inputs,payload,20,binding);
  end loop;
  begin
    perform public.create_calculator_saved_scenario(power,'salary-location-comparison','Power 21',inputs,payload,20,binding);
    raise exception 'Expected Power quota rejection';
  exception when raise_exception then
    if sqlerrm <> 'SAVED_SCENARIO_LIMIT_REACHED' then raise; end if;
  end;
  if (select count(*) from public.calculator_saved_scenarios where profile_id=pro and calculator_key='salary-location-comparison') <> 5
    or (select count(*) from public.calculator_saved_scenarios where profile_id=power and calculator_key='salary-location-comparison') <> 20 then
    raise exception 'Quota counts incorrect';
  end if;
  raise notice 'PASS: historical failure, Save/Load/Delete, partial snapshot, ruleset binding, duplicate, isolation, Pro 5/6 and Power 20/21 quotas, service-only grants';
end $$;
rollback;
