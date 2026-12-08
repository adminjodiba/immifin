-- IMMIFIN-LEGAL-001 — Disposable PostgreSQL 17.6 Integration Regression Test
-- Tests migration 034 (`legal_session_acceptances`) on an isolated disposable database.
\set ON_ERROR_STOP on

begin;

-- 1. Verify RLS enabled and zero direct policies
do $$
declare
  v_rls boolean;
  v_policy_count integer;
begin
  select relrowsecurity into v_rls
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'legal_session_acceptances';
  if v_rls is distinct from true then
    raise exception 'Expected relrowsecurity = true on legal_session_acceptances';
  end if;

  select count(*) into v_policy_count
  from pg_policies
  where schemaname = 'public' and tablename = 'legal_session_acceptances';
  if v_policy_count <> 0 then
    raise exception 'Expected 0 direct policies on legal_session_acceptances, found %', v_policy_count;
  end if;
end $$;

-- 2. Verify anon and authenticated roles cannot execute RPCs or read table
do $$
begin
  if has_function_privilege('anon', 'public.record_universal_legal_session_acceptance(uuid, text, text, text, text)', 'EXECUTE') then
    raise exception 'anon must not have EXECUTE on record_universal_legal_session_acceptance';
  end if;
  if has_function_privilege('authenticated', 'public.record_universal_legal_session_acceptance(uuid, text, text, text, text)', 'EXECUTE') then
    raise exception 'authenticated must not have EXECUTE on record_universal_legal_session_acceptance';
  end if;
  if not has_function_privilege('service_role', 'public.record_universal_legal_session_acceptance(uuid, text, text, text, text)', 'EXECUTE') then
    raise exception 'service_role must have EXECUTE on record_universal_legal_session_acceptance';
  end if;
  if has_table_privilege('service_role', 'public.legal_session_acceptances', 'SELECT') then
    raise exception 'service_role must not have direct table SELECT (RPC-only)';
  end if;
end $$;

-- 3. Seed a disposable test profile
insert into public.profiles (id, clerk_user_id, email, role, status)
values (
  '00000000-0000-0000-0000-000000000099',
  'user_test_legal_034',
  'legal034@example.com',
  'user',
  'active'
)
on conflict (id) do nothing;

-- 4. Record acceptance for Session 1 (V1.0), verify idempotency, verify new row for Session 2, verify new row for Version V1.1
do $$
declare
  v_hash_v1 text := 'd71238b6f575ebd75f2c850e6d8e90340c46c9127722474e2e9d55cd9e3f210c';
  v_hash_v11 text := repeat('a', 64);
  v_row1 public.legal_session_acceptances;
  v_row1_dup public.legal_session_acceptances;
  v_row2 public.legal_session_acceptances;
  v_row_v11 public.legal_session_acceptances;
  v_found public.legal_session_acceptances;
  v_total integer;
begin
  v_row1 := public.record_universal_legal_session_acceptance(
    '00000000-0000-0000-0000-000000000099',
    'user_test_legal_034',
    'sess_001',
    'V1.0',
    v_hash_v1
  );
  if v_row1.acceptance_status <> 'ACCEPTED' or v_row1.clerk_session_id <> 'sess_001' then
    raise exception 'Unexpected first acceptance row';
  end if;

  -- Idempotent repeat in same session + version + hash returns exact same row id
  v_row1_dup := public.record_universal_legal_session_acceptance(
    '00000000-0000-0000-0000-000000000099',
    'user_test_legal_034',
    'sess_001',
    'V1.0',
    v_hash_v1
  );
  if v_row1_dup.id <> v_row1.id then
    raise exception 'Expected idempotent repeat to return original row id';
  end if;

  -- New login session creates a new historical record
  v_row2 := public.record_universal_legal_session_acceptance(
    '00000000-0000-0000-0000-000000000099',
    'user_test_legal_034',
    'sess_002',
    'V1.0',
    v_hash_v1
  );
  if v_row2.id = v_row1.id then
    raise exception 'Expected new login session to create a new historical record';
  end if;

  -- Version change in same session creates a new historical record
  v_row_v11 := public.record_universal_legal_session_acceptance(
    '00000000-0000-0000-0000-000000000099',
    'user_test_legal_034',
    'sess_002',
    'V1.1',
    v_hash_v11
  );
  if v_row_v11.id = v_row2.id then
    raise exception 'Expected version bump to create a new historical record';
  end if;

  -- Lookup RPC finds exact session+version+hash and returns empty for unaccepted session
  select * into v_found
  from public.get_universal_legal_session_acceptance(
    '00000000-0000-0000-0000-000000000099',
    'sess_001',
    'V1.0',
    v_hash_v1
  );
  if v_found.id <> v_row1.id then
    raise exception 'Lookup RPC failed to return expected session acceptance';
  end if;

  select * into v_found
  from public.get_universal_legal_session_acceptance(
    '00000000-0000-0000-0000-000000000099',
    'sess_unaccepted',
    'V1.0',
    v_hash_v1
  );
  if v_found.id is not null then
    raise exception 'Lookup RPC unexpectedly matched unaccepted session';
  end if;

  select count(*) into v_total
  from public.legal_session_acceptances
  where profile_id = '00000000-0000-0000-0000-000000000099';
  if v_total <> 3 then
    raise exception 'Expected 3 immutable historical rows, found %', v_total;
  end if;
end $$;

-- 5. Verify append-only immutability trigger blocks UPDATE, DELETE, and TRUNCATE
do $$
begin
  begin
    update public.legal_session_acceptances set disclaimer_version = 'V9.9';
    raise exception 'UPDATE should have been rejected';
  exception when others then
    if sqlerrm not like '%LEGAL_SESSION_ACCEPTANCE_IMMUTABLE%' then
      raise;
    end if;
  end;

  begin
    delete from public.legal_session_acceptances;
    raise exception 'DELETE should have been rejected';
  exception when others then
    if sqlerrm not like '%LEGAL_SESSION_ACCEPTANCE_IMMUTABLE%' then
      raise;
    end if;
  end;

  begin
    truncate table public.legal_session_acceptances;
    raise exception 'TRUNCATE should have been rejected';
  exception when others then
    if sqlerrm not like '%LEGAL_SESSION_ACCEPTANCE_IMMUTABLE%' then
      raise;
    end if;
  end;
end $$;

rollback;
