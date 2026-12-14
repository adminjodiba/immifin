-- SUB-01-001 — Internal Production Subscription Testing.
-- PREPARED MIGRATION ONLY. Do not execute in DEV or Production without separate
-- Founder migration authorization (AGENTS.md §9).
-- Strictly additive and non-destructive: preserves existing profiles,
-- subscriptions, payment history, and Stripe webhook tables untouched.

create table public.internal_subscription_test_accounts (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles (id) on delete cascade,
  clerk_user_id text not null unique,
  authorization_status text not null default 'enabled',
  testing_tier text not null default 'free',
  authorized_by_profile_id uuid references public.profiles (id) on delete set null,
  authorized_by_clerk_user_id text not null,
  authorized_at timestamptz not null default clock_timestamp(),
  status_updated_by_profile_id uuid references public.profiles (id) on delete set null,
  status_updated_by_clerk_user_id text not null,
  status_updated_at timestamptz not null default clock_timestamp(),
  tier_updated_by_profile_id uuid references public.profiles (id) on delete set null,
  tier_updated_by_clerk_user_id text,
  tier_updated_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint internal_sub_test_accounts_clerk_user_nonempty check (length(btrim(clerk_user_id)) > 0),
  constraint internal_sub_test_accounts_auth_by_nonempty check (length(btrim(authorized_by_clerk_user_id)) > 0),
  constraint internal_sub_test_accounts_status_by_nonempty check (length(btrim(status_updated_by_clerk_user_id)) > 0),
  constraint internal_sub_test_accounts_status_check check (authorization_status in ('enabled', 'disabled', 'revoked')),
  constraint internal_sub_test_accounts_tier_check check (testing_tier in ('free', 'pro', 'power'))
);

create index internal_sub_test_accounts_clerk_status_idx
  on public.internal_subscription_test_accounts (clerk_user_id, authorization_status);

create index internal_sub_test_accounts_updated_idx
  on public.internal_subscription_test_accounts (updated_at desc, id desc);

create table public.internal_subscription_test_audit_logs (
  id uuid primary key default gen_random_uuid(),
  test_account_id uuid references public.internal_subscription_test_accounts (id) on delete set null,
  target_profile_id uuid not null references public.profiles (id) on delete cascade,
  target_clerk_user_id text not null,
  target_email text not null,
  action text not null,
  actor_type text not null,
  actor_profile_id uuid references public.profiles (id) on delete set null,
  actor_clerk_user_id text not null,
  actor_email text not null,
  previous_status text,
  new_status text,
  previous_testing_tier text,
  new_testing_tier text,
  actual_plan_at_event text,
  note text,
  created_at timestamptz not null default clock_timestamp(),
  constraint internal_sub_test_audit_target_clerk_nonempty check (length(btrim(target_clerk_user_id)) > 0),
  constraint internal_sub_test_audit_actor_clerk_nonempty check (length(btrim(actor_clerk_user_id)) > 0),
  constraint internal_sub_test_audit_action_check check (action in ('authorized', 'enabled', 'disabled', 'revoked', 'tier_changed')),
  constraint internal_sub_test_audit_actor_type_check check (actor_type in ('admin', 'tester')),
  constraint internal_sub_test_audit_prev_status_check check (previous_status is null or previous_status in ('enabled', 'disabled', 'revoked')),
  constraint internal_sub_test_audit_new_status_check check (new_status is null or new_status in ('enabled', 'disabled', 'revoked')),
  constraint internal_sub_test_audit_prev_tier_check check (previous_testing_tier is null or previous_testing_tier in ('free', 'pro', 'power')),
  constraint internal_sub_test_audit_new_tier_check check (new_testing_tier is null or new_testing_tier in ('free', 'pro', 'power'))
);

create index internal_sub_test_audit_created_idx
  on public.internal_subscription_test_audit_logs (created_at desc, id desc);

create index internal_sub_test_audit_target_idx
  on public.internal_subscription_test_audit_logs (target_profile_id, created_at desc);

-- Append-only audit immutability: audit rows cannot be modified, deleted, or truncated.
create or replace function public.prevent_internal_subscription_test_audit_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using
    errcode = '22000',
    message = 'INTERNAL_SUBSCRIPTION_TEST_AUDIT_IMMUTABLE';
end;
$$;

create trigger internal_subscription_test_audit_logs_append_only
before update or delete or truncate on public.internal_subscription_test_audit_logs
for each statement execute function public.prevent_internal_subscription_test_audit_mutation();

-- Controlled read RPC: lookup by immutable authenticated Clerk user ID.
create or replace function public.get_internal_subscription_test_account_by_clerk_id(
  p_clerk_user_id text
)
returns setof public.internal_subscription_test_accounts
language sql
stable
security definer
set search_path = ''
as $$
  select *
  from public.internal_subscription_test_accounts
  where clerk_user_id = btrim(coalesce(p_clerk_user_id, ''))
  limit 1;
$$;

-- Controlled read RPC: list all managed test accounts for Admin Portal.
create or replace function public.list_internal_subscription_test_accounts()
returns setof public.internal_subscription_test_accounts
language sql
stable
security definer
set search_path = ''
as $$
  select *
  from public.internal_subscription_test_accounts
  order by updated_at desc, id desc;
$$;

-- Controlled read RPC: list recent audit history for Admin Portal.
create or replace function public.list_internal_subscription_test_audit_logs(
  p_limit integer default 100
)
returns setof public.internal_subscription_test_audit_logs
language sql
stable
security definer
set search_path = ''
as $$
  select *
  from public.internal_subscription_test_audit_logs
  order by created_at desc, id desc
  limit greatest(1, least(coalesce(p_limit, 100), 250));
$$;

-- Controlled admin write RPC: authorize / enable / disable / revoke with atomic audit logging.
create or replace function public.admin_set_internal_subscription_test_authorization(
  p_target_profile_id uuid,
  p_action text,
  p_actor_profile_id uuid,
  p_actor_clerk_user_id text,
  p_actor_email text,
  p_note text default null
)
returns public.internal_subscription_test_accounts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_actor_clerk_id text := btrim(coalesce(p_actor_clerk_user_id, ''));
  v_actor_email text := lower(btrim(coalesce(p_actor_email, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_target_profile public.profiles;
  v_target_sub_plan text;
  v_existing public.internal_subscription_test_accounts;
  v_result public.internal_subscription_test_accounts;
  v_audit_action text;
  v_next_tier text;
  v_now timestamptz := clock_timestamp();
begin
  if p_target_profile_id is null then
    raise exception 'TARGET_PROFILE_REQUIRED';
  end if;

  if v_actor_clerk_id = '' then
    raise exception 'ACTOR_CLERK_USER_ID_REQUIRED';
  end if;

  if v_action not in ('authorize', 'enable', 'disable', 'revoke') then
    raise exception 'INVALID_ADMIN_TEST_AUTH_ACTION';
  end if;

  select *
  into v_target_profile
  from public.profiles
  where id = p_target_profile_id;

  if v_target_profile.id is null then
    raise exception 'TARGET_PROFILE_NOT_FOUND';
  end if;

  if v_target_profile.status <> 'active' then
    raise exception 'TARGET_PROFILE_NOT_ACTIVE';
  end if;

  if length(btrim(coalesce(v_target_profile.clerk_user_id, ''))) = 0 then
    raise exception 'TARGET_CLERK_USER_ID_MISSING';
  end if;

  select s.plan::text
  into v_target_sub_plan
  from public.subscriptions s
  where s.profile_id = v_target_profile.id
  limit 1;

  select *
  into v_existing
  from public.internal_subscription_test_accounts
  where profile_id = v_target_profile.id
  for update;

  if v_action = 'authorize' then
    if v_existing.id is null then
      v_next_tier := 'free';
      v_audit_action := 'authorized';

      insert into public.internal_subscription_test_accounts (
        profile_id,
        clerk_user_id,
        authorization_status,
        testing_tier,
        authorized_by_profile_id,
        authorized_by_clerk_user_id,
        authorized_at,
        status_updated_by_profile_id,
        status_updated_by_clerk_user_id,
        status_updated_at,
        created_at,
        updated_at
      )
      values (
        v_target_profile.id,
        v_target_profile.clerk_user_id,
        'enabled',
        v_next_tier,
        p_actor_profile_id,
        v_actor_clerk_id,
        v_now,
        p_actor_profile_id,
        v_actor_clerk_id,
        v_now,
        v_now,
        v_now
      )
      returning * into v_result;
    else
      if v_existing.authorization_status = 'revoked' then
        v_next_tier := 'free';
      elsif v_existing.testing_tier in ('free', 'pro', 'power') then
        v_next_tier := v_existing.testing_tier;
      else
        v_next_tier := 'free';
      end if;

      v_audit_action := case
        when v_existing.authorization_status = 'disabled' then 'enabled'
        else 'authorized'
      end;

      update public.internal_subscription_test_accounts
      set clerk_user_id = v_target_profile.clerk_user_id,
          authorization_status = 'enabled',
          testing_tier = v_next_tier,
          authorized_by_profile_id = p_actor_profile_id,
          authorized_by_clerk_user_id = v_actor_clerk_id,
          authorized_at = v_now,
          status_updated_by_profile_id = p_actor_profile_id,
          status_updated_by_clerk_user_id = v_actor_clerk_id,
          status_updated_at = v_now,
          updated_at = v_now
      where id = v_existing.id
      returning * into v_result;
    end if;
  elsif v_action = 'enable' then
    if v_existing.id is null then
      raise exception 'TEST_ACCOUNT_NOT_FOUND';
    end if;

    if v_existing.authorization_status = 'revoked' then
      v_next_tier := 'free';
    elsif v_existing.testing_tier in ('free', 'pro', 'power') then
      v_next_tier := v_existing.testing_tier;
    else
      v_next_tier := 'free';
    end if;

    v_audit_action := 'enabled';

    update public.internal_subscription_test_accounts
    set clerk_user_id = v_target_profile.clerk_user_id,
        authorization_status = 'enabled',
        testing_tier = v_next_tier,
        status_updated_by_profile_id = p_actor_profile_id,
        status_updated_by_clerk_user_id = v_actor_clerk_id,
        status_updated_at = v_now,
        updated_at = v_now
    where id = v_existing.id
    returning * into v_result;
  elsif v_action = 'disable' then
    if v_existing.id is null then
      raise exception 'TEST_ACCOUNT_NOT_FOUND';
    end if;

    v_audit_action := 'disabled';

    update public.internal_subscription_test_accounts
    set authorization_status = 'disabled',
        status_updated_by_profile_id = p_actor_profile_id,
        status_updated_by_clerk_user_id = v_actor_clerk_id,
        status_updated_at = v_now,
        updated_at = v_now
    where id = v_existing.id
    returning * into v_result;
  elsif v_action = 'revoke' then
    if v_existing.id is null then
      raise exception 'TEST_ACCOUNT_NOT_FOUND';
    end if;

    v_audit_action := 'revoked';

    update public.internal_subscription_test_accounts
    set authorization_status = 'revoked',
        testing_tier = 'free',
        status_updated_by_profile_id = p_actor_profile_id,
        status_updated_by_clerk_user_id = v_actor_clerk_id,
        status_updated_at = v_now,
        updated_at = v_now
    where id = v_existing.id
    returning * into v_result;
  end if;

  insert into public.internal_subscription_test_audit_logs (
    test_account_id,
    target_profile_id,
    target_clerk_user_id,
    target_email,
    action,
    actor_type,
    actor_profile_id,
    actor_clerk_user_id,
    actor_email,
    previous_status,
    new_status,
    previous_testing_tier,
    new_testing_tier,
    actual_plan_at_event,
    note,
    created_at
  )
  values (
    v_result.id,
    v_target_profile.id,
    v_target_profile.clerk_user_id,
    lower(coalesce(v_target_profile.email, '')),
    v_audit_action,
    'admin',
    p_actor_profile_id,
    v_actor_clerk_id,
    v_actor_email,
    v_existing.authorization_status,
    v_result.authorization_status,
    v_existing.testing_tier,
    v_result.testing_tier,
    coalesce(v_target_sub_plan, v_target_profile.plan::text),
    v_note,
    v_now
  );

  return v_result;
end;
$$;

-- Controlled tester write RPC: switches testing_tier ONLY for an actively enabled
-- test account matching BOTH immutable clerk_user_id and profile_id.
create or replace function public.tester_set_internal_subscription_testing_tier(
  p_clerk_user_id text,
  p_profile_id uuid,
  p_testing_tier text,
  p_actor_email text
)
returns public.internal_subscription_test_accounts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clerk_user_id text := btrim(coalesce(p_clerk_user_id, ''));
  v_tier text := lower(btrim(coalesce(p_testing_tier, '')));
  v_actor_email text := lower(btrim(coalesce(p_actor_email, '')));
  v_existing public.internal_subscription_test_accounts;
  v_result public.internal_subscription_test_accounts;
  v_actual_plan text;
  v_now timestamptz := clock_timestamp();
begin
  if v_clerk_user_id = '' or p_profile_id is null then
    raise exception 'TESTER_IDENTITY_REQUIRED';
  end if;

  if v_tier not in ('free', 'pro', 'power') then
    raise exception 'INVALID_TESTING_TIER';
  end if;

  select *
  into v_existing
  from public.internal_subscription_test_accounts
  where clerk_user_id = v_clerk_user_id
    and profile_id = p_profile_id
  for update;

  if v_existing.id is null or v_existing.authorization_status <> 'enabled' then
    raise exception 'INTERNAL_SUBSCRIPTION_TESTING_NOT_AUTHORIZED';
  end if;

  select coalesce(s.plan::text, p.plan::text)
  into v_actual_plan
  from public.profiles p
  left join public.subscriptions s on s.profile_id = p.id
  where p.id = p_profile_id
  limit 1;

  update public.internal_subscription_test_accounts
  set testing_tier = v_tier,
      tier_updated_by_profile_id = p_profile_id,
      tier_updated_by_clerk_user_id = v_clerk_user_id,
      tier_updated_at = v_now,
      updated_at = v_now
  where id = v_existing.id
  returning * into v_result;

  insert into public.internal_subscription_test_audit_logs (
    test_account_id,
    target_profile_id,
    target_clerk_user_id,
    target_email,
    action,
    actor_type,
    actor_profile_id,
    actor_clerk_user_id,
    actor_email,
    previous_status,
    new_status,
    previous_testing_tier,
    new_testing_tier,
    actual_plan_at_event,
    note,
    created_at
  )
  values (
    v_result.id,
    p_profile_id,
    v_clerk_user_id,
    v_actor_email,
    'tier_changed',
    'tester',
    p_profile_id,
    v_clerk_user_id,
    v_actor_email,
    v_existing.authorization_status,
    v_result.authorization_status,
    v_existing.testing_tier,
    v_result.testing_tier,
    v_actual_plan,
    null,
    v_now
  );

  return v_result;
end;
$$;

alter table public.internal_subscription_test_accounts enable row level security;
alter table public.internal_subscription_test_audit_logs enable row level security;

-- Fail-closed RLS: no direct table access for any role; access solely via restricted RPCs.
revoke all on table public.internal_subscription_test_accounts from public, anon, authenticated, service_role;
revoke all on table public.internal_subscription_test_audit_logs from public, anon, authenticated, service_role;
revoke all on function public.prevent_internal_subscription_test_audit_mutation() from public, anon, authenticated, service_role;
revoke all on function public.get_internal_subscription_test_account_by_clerk_id(text) from public, anon, authenticated, service_role;
revoke all on function public.list_internal_subscription_test_accounts() from public, anon, authenticated, service_role;
revoke all on function public.list_internal_subscription_test_audit_logs(integer) from public, anon, authenticated, service_role;
revoke all on function public.admin_set_internal_subscription_test_authorization(uuid, text, uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.tester_set_internal_subscription_testing_tier(text, uuid, text, text) from public, anon, authenticated, service_role;

grant execute on function public.get_internal_subscription_test_account_by_clerk_id(text) to service_role;
grant execute on function public.list_internal_subscription_test_accounts() to service_role;
grant execute on function public.list_internal_subscription_test_audit_logs(integer) to service_role;
grant execute on function public.admin_set_internal_subscription_test_authorization(uuid, text, uuid, text, text, text) to service_role;
grant execute on function public.tester_set_internal_subscription_testing_tier(text, uuid, text, text) to service_role;
