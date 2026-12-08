-- IMMIFIN-LEGAL-001 — Universal Disclaimer & Mandatory Session Acknowledgement.
-- PREPARED MIGRATION ONLY. Do not execute in DEV or Production without separate
-- Founder migration authorization (AGENTS.md §9).
-- Preserves existing public.finance_legal_acceptances (migration 030) untouched.

create table public.legal_session_acceptances (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  clerk_user_id text not null,
  clerk_session_id text not null,
  disclaimer_version text not null,
  content_sha256 text not null,
  acceptance_status text not null default 'ACCEPTED',
  accepted_at timestamptz not null default clock_timestamp(),
  constraint legal_session_acceptances_clerk_user_nonempty check (length(btrim(clerk_user_id)) > 0),
  constraint legal_session_acceptances_clerk_session_nonempty check (length(btrim(clerk_session_id)) > 0),
  constraint legal_session_acceptances_version_nonempty check (length(btrim(disclaimer_version)) > 0),
  constraint legal_session_acceptances_sha256_format check (content_sha256 ~ '^[0-9a-f]{64}$'),
  constraint legal_session_acceptances_status_check check (acceptance_status in ('ACCEPTED')),
  constraint legal_session_acceptances_session_version_hash_unique
    unique (profile_id, clerk_session_id, disclaimer_version, content_sha256)
);

create index legal_session_acceptances_profile_accepted_idx
  on public.legal_session_acceptances (profile_id, accepted_at desc, id desc);

create index legal_session_acceptances_session_lookup_idx
  on public.legal_session_acceptances (clerk_session_id, disclaimer_version, content_sha256);

-- Append-only legal audit trail: accepted rows cannot be modified, deleted, or truncated.
create or replace function public.prevent_legal_session_acceptance_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using
    errcode = '22000',
    message = 'LEGAL_SESSION_ACCEPTANCE_IMMUTABLE';
end;
$$;

create trigger legal_session_acceptances_append_only
before update or delete or truncate on public.legal_session_acceptances
for each statement execute function public.prevent_legal_session_acceptance_mutation();

-- Controlled idempotent write RPC restricted strictly to service_role.
create or replace function public.record_universal_legal_session_acceptance(
  p_profile_id uuid,
  p_clerk_user_id text,
  p_clerk_session_id text,
  p_disclaimer_version text,
  p_content_sha256 text
)
returns public.legal_session_acceptances
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_record public.legal_session_acceptances;
  v_clerk_user_id text := btrim(coalesce(p_clerk_user_id, ''));
  v_clerk_session_id text := btrim(coalesce(p_clerk_session_id, ''));
  v_disclaimer_version text := btrim(coalesce(p_disclaimer_version, ''));
begin
  if p_profile_id is null then
    raise exception 'profile_id is required';
  end if;
  if v_clerk_user_id = '' then
    raise exception 'clerk_user_id is required';
  end if;
  if v_clerk_session_id = '' then
    raise exception 'clerk_session_id is required';
  end if;
  if v_disclaimer_version = '' then
    raise exception 'disclaimer_version is required';
  end if;
  if p_content_sha256 is null or p_content_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'content_sha256 must be a valid 64-character lowercase SHA-256 hex digest';
  end if;

  insert into public.legal_session_acceptances (
    profile_id,
    clerk_user_id,
    clerk_session_id,
    disclaimer_version,
    content_sha256,
    acceptance_status
  )
  values (
    p_profile_id,
    v_clerk_user_id,
    v_clerk_session_id,
    v_disclaimer_version,
    p_content_sha256,
    'ACCEPTED'
  )
  on conflict (profile_id, clerk_session_id, disclaimer_version, content_sha256) do nothing
  returning * into v_record;

  if v_record.id is null then
    select *
    into v_record
    from public.legal_session_acceptances
    where profile_id = p_profile_id
      and clerk_session_id = v_clerk_session_id
      and disclaimer_version = v_disclaimer_version
      and content_sha256 = p_content_sha256;
  end if;

  return v_record;
end;
$$;

-- Controlled read RPC restricted strictly to service_role.
create or replace function public.get_universal_legal_session_acceptance(
  p_profile_id uuid,
  p_clerk_session_id text,
  p_disclaimer_version text,
  p_content_sha256 text
)
returns setof public.legal_session_acceptances
language sql
stable
security definer
set search_path = ''
as $$
  select *
  from public.legal_session_acceptances
  where profile_id = p_profile_id
    and clerk_session_id = btrim(coalesce(p_clerk_session_id, ''))
    and disclaimer_version = btrim(coalesce(p_disclaimer_version, ''))
    and content_sha256 = p_content_sha256
  limit 1;
$$;

alter table public.legal_session_acceptances enable row level security;

-- Fail-closed RLS: no direct table access for any role; access solely via restricted RPCs.
revoke all on table public.legal_session_acceptances from public, anon, authenticated, service_role;
revoke all on function public.prevent_legal_session_acceptance_mutation() from public, anon, authenticated, service_role;
revoke all on function public.record_universal_legal_session_acceptance(uuid, text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.get_universal_legal_session_acceptance(uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.record_universal_legal_session_acceptance(uuid, text, text, text, text) to service_role;
grant execute on function public.get_universal_legal_session_acceptance(uuid, text, text, text) to service_role;
