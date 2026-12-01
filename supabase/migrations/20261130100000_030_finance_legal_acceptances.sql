-- FIN-01-LEGAL-001 — Mandatory Finance Disclaimer & Terms of Use Acceptance.
-- PREPARED MIGRATION ONLY. Do not execute in DEV or Production without explicit
-- Founder legal-copy sign-off and separate migration authorization (AGENTS.md §9).

create table public.finance_legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  disclaimer_version text not null,
  content_sha256 text not null,
  terms_path text not null default '/terms',
  surface text not null,
  accepted_at timestamptz not null default now(),
  constraint finance_legal_acceptances_version_nonempty check (length(btrim(disclaimer_version)) > 0),
  constraint finance_legal_acceptances_sha256_format check (content_sha256 ~ '^[0-9a-f]{64}$'),
  constraint finance_legal_acceptances_terms_path_valid check (terms_path = '/terms' or terms_path like '/%'),
  constraint finance_legal_acceptances_surface_check check (surface in ('public_calculator', 'authenticated_finance')),
  constraint finance_legal_acceptances_profile_version_hash_unique unique (profile_id, disclaimer_version, content_sha256)
);

create index finance_legal_acceptances_profile_accepted_idx
  on public.finance_legal_acceptances (profile_id, accepted_at desc, id desc);

-- Append-only legal audit trail: accepted rows cannot be modified once recorded.
create or replace function public.prevent_finance_legal_acceptance_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception using
    errcode = '22000',
    message = 'FINANCE_LEGAL_ACCEPTANCE_IMMUTABLE';
end;
$$;

create trigger finance_legal_acceptances_immutable_update
before update on public.finance_legal_acceptances
for each row execute function public.prevent_finance_legal_acceptance_mutation();

-- Controlled idempotent write RPC restricted strictly to service_role.
create or replace function public.record_finance_legal_acceptance(
  p_profile_id uuid,
  p_disclaimer_version text,
  p_content_sha256 text,
  p_terms_path text default '/terms',
  p_surface text default 'authenticated_finance'
)
returns public.finance_legal_acceptances
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_record public.finance_legal_acceptances;
begin
  if p_profile_id is null then
    raise exception 'profile_id is required';
  end if;
  if p_disclaimer_version is null or btrim(p_disclaimer_version) = '' then
    raise exception 'disclaimer_version is required';
  end if;
  if p_content_sha256 is null or p_content_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'content_sha256 must be a valid 64-character lowercase SHA-256 hex digest';
  end if;
  if p_surface not in ('public_calculator', 'authenticated_finance') then
    raise exception 'invalid Finance legal acceptance surface';
  end if;

  insert into public.finance_legal_acceptances (
    profile_id,
    disclaimer_version,
    content_sha256,
    terms_path,
    surface
  )
  values (
    p_profile_id,
    btrim(p_disclaimer_version),
    p_content_sha256,
    coalesce(nullif(btrim(p_terms_path), ''), '/terms'),
    p_surface
  )
  on conflict (profile_id, disclaimer_version, content_sha256) do nothing
  returning * into v_record;

  if v_record.id is null then
    select *
    into v_record
    from public.finance_legal_acceptances
    where profile_id = p_profile_id
      and disclaimer_version = btrim(p_disclaimer_version)
      and content_sha256 = p_content_sha256;
  end if;

  return v_record;
end;
$$;

alter table public.finance_legal_acceptances enable row level security;

-- Fail-closed RLS: no direct anon/authenticated PostgREST policies.
revoke all on table public.finance_legal_acceptances from public, anon, authenticated;
revoke execute on function public.record_finance_legal_acceptance(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_finance_legal_acceptance(uuid, text, text, text, text) to service_role;
