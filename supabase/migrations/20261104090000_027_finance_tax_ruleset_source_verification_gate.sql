-- FIN-01-008F — reviewed DEV migration only. Do not execute without explicit Product Owner approval.
-- Official-source verification is separate from immutable import-time structural validation.
-- Evidence is append-only and bound to the exact immutable ruleset hashes.

create or replace function public.is_valid_finance_tax_ruleset_source_verification_evidence(
  p_verification_status text,
  p_evidence_report jsonb
)
returns boolean
language sql
immutable
strict
set search_path = public
as $$
  select jsonb_typeof(p_evidence_report) = 'object'
    and p_evidence_report ?& array['summary', 'methodology', 'reviewedSources', 'findings']
    and (select count(*) from jsonb_object_keys(p_evidence_report)) = 4
    and jsonb_typeof(p_evidence_report -> 'summary') = 'string'
    and btrim(p_evidence_report ->> 'summary') <> ''
    and jsonb_typeof(p_evidence_report -> 'methodology') = 'string'
    and btrim(p_evidence_report ->> 'methodology') <> ''
    and jsonb_typeof(p_evidence_report -> 'reviewedSources') = 'array'
    and jsonb_array_length(p_evidence_report -> 'reviewedSources') > 0
    and not exists (
      select 1
      from jsonb_array_elements(p_evidence_report -> 'reviewedSources') source_item
      where jsonb_typeof(source_item) <> 'object'
        or not (source_item ?& array['authority', 'title', 'citation', 'url', 'publishedDate'])
        or (select count(*) from jsonb_object_keys(source_item)) <> 5
        or jsonb_typeof(source_item -> 'authority') <> 'string'
        or btrim(source_item ->> 'authority') = ''
        or jsonb_typeof(source_item -> 'title') <> 'string'
        or btrim(source_item ->> 'title') = ''
        or jsonb_typeof(source_item -> 'citation') <> 'string'
        or btrim(source_item ->> 'citation') = ''
        or jsonb_typeof(source_item -> 'url') not in ('string', 'null')
        or jsonb_typeof(source_item -> 'publishedDate') not in ('string', 'null')
    )
    and jsonb_typeof(p_evidence_report -> 'findings') = 'array'
    and not exists (
      select 1
      from jsonb_array_elements(p_evidence_report -> 'findings') finding
      where jsonb_typeof(finding) <> 'object'
        or not (finding ?& array['code', 'severity', 'summary'])
        or (select count(*) from jsonb_object_keys(finding)) <> 3
        or jsonb_typeof(finding -> 'code') <> 'string'
        or btrim(finding ->> 'code') = ''
        or jsonb_typeof(finding -> 'severity') <> 'string'
        or finding ->> 'severity' not in ('adverse', 'blocking')
        or jsonb_typeof(finding -> 'summary') <> 'string'
        or btrim(finding ->> 'summary') = ''
    )
    and (
      (p_verification_status = 'passed' and jsonb_array_length(p_evidence_report -> 'findings') = 0)
      or (p_verification_status = 'failed' and jsonb_array_length(p_evidence_report -> 'findings') > 0)
    );
$$;

create table public.finance_tax_ruleset_source_verifications (
  id uuid primary key default gen_random_uuid(),
  tax_ruleset_id uuid not null references public.finance_tax_rulesets (id) on delete restrict,
  canonical_sha256 text not null,
  source_sha256 text not null,
  verification_status text not null,
  verification_scope text not null,
  evidence_report jsonb not null,
  evidence_sha256 text not null,
  supersedes_verification_id uuid references public.finance_tax_ruleset_source_verifications (id) on delete restrict,
  verified_at timestamptz not null default now(),
  verified_by_clerk_user_id text not null,
  constraint finance_tax_ruleset_source_verifications_canonical_sha256_format_check check (canonical_sha256 ~ '^[0-9a-f]{64}$'),
  constraint finance_tax_ruleset_source_verifications_source_sha256_format_check check (source_sha256 ~ '^[0-9a-f]{64}$'),
  constraint finance_tax_ruleset_source_verifications_evidence_sha256_format_check check (evidence_sha256 ~ '^[0-9a-f]{64}$'),
  constraint finance_tax_ruleset_source_verifications_status_check check (verification_status in ('passed', 'failed')),
  constraint finance_tax_ruleset_source_verifications_scope_check check (verification_scope = 'official_source'),
  constraint finance_tax_ruleset_source_verifications_actor_check check (btrim(verified_by_clerk_user_id) <> ''),
  constraint finance_tax_ruleset_source_verifications_evidence_shape_check check (
    public.is_valid_finance_tax_ruleset_source_verification_evidence(verification_status, evidence_report)
  )
);

-- There is one append-only chain per ruleset: one root and at most one successor
-- for each record. The record with no successor is the sole current determination.
create unique index finance_tax_ruleset_source_verifications_one_root_per_ruleset_idx
  on public.finance_tax_ruleset_source_verifications (tax_ruleset_id)
  where supersedes_verification_id is null;

create unique index finance_tax_ruleset_source_verifications_one_successor_idx
  on public.finance_tax_ruleset_source_verifications (supersedes_verification_id)
  where supersedes_verification_id is not null;

create unique index finance_tax_ruleset_source_verifications_evidence_hash_unique_idx
  on public.finance_tax_ruleset_source_verifications (tax_ruleset_id, evidence_sha256);

create index finance_tax_ruleset_source_verifications_current_lookup_idx
  on public.finance_tax_ruleset_source_verifications (tax_ruleset_id, verified_at desc, id desc);

create or replace function public.prevent_finance_tax_ruleset_source_verification_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_SOURCE_VERIFICATION_APPEND_ONLY';
end;
$$;

create trigger finance_tax_ruleset_source_verifications_append_only
before update or delete on public.finance_tax_ruleset_source_verifications
for each row execute function public.prevent_finance_tax_ruleset_source_verification_mutation();

create or replace function public.record_finance_tax_ruleset_source_verification(
  p_tax_ruleset_id uuid,
  p_canonical_sha256 text,
  p_source_sha256 text,
  p_verification_status text,
  p_verification_scope text,
  p_evidence_report jsonb,
  p_evidence_sha256 text,
  p_verified_by_clerk_user_id text
)
returns public.finance_tax_ruleset_source_verifications
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ruleset public.finance_tax_rulesets;
  v_current public.finance_tax_ruleset_source_verifications;
  v_record public.finance_tax_ruleset_source_verifications;
  v_expected_evidence_sha256 text;
  v_has_current boolean := false;
begin
  if p_tax_ruleset_id is null
    or p_canonical_sha256 !~ '^[0-9a-f]{64}$'
    or p_source_sha256 !~ '^[0-9a-f]{64}$'
    or p_evidence_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_SOURCE_VERIFICATION_INVALID_HASH';
  end if;
  if p_verification_status not in ('passed', 'failed')
    or p_verification_scope <> 'official_source'
    or p_verified_by_clerk_user_id is null
    or btrim(p_verified_by_clerk_user_id) = '' then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_SOURCE_VERIFICATION_INVALID_INPUT';
  end if;
  if not public.is_valid_finance_tax_ruleset_source_verification_evidence(p_verification_status, p_evidence_report) then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_SOURCE_VERIFICATION_INVALID_EVIDENCE';
  end if;

  v_expected_evidence_sha256 := encode(extensions.digest(p_evidence_report::text, 'sha256'), 'hex');
  if p_evidence_sha256 <> v_expected_evidence_sha256 then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_SOURCE_VERIFICATION_EVIDENCE_HASH_MISMATCH';
  end if;

  -- This parent-row lock serializes evidence recording with publication and makes
  -- current-evidence resolution deterministic. An eventual Admin endpoint must
  -- independently authorize its administrator before invoking this service-role RPC.
  select * into v_ruleset
  from public.finance_tax_rulesets
  where id = p_tax_ruleset_id
  for update;
  if not found then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_SOURCE_VERIFICATION_RULESET_NOT_FOUND';
  end if;
  if p_canonical_sha256 <> v_ruleset.canonical_sha256
    or p_source_sha256 <> v_ruleset.source_sha256 then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_SOURCE_VERIFICATION_RULESET_HASH_MISMATCH';
  end if;
  if v_ruleset.status <> 'imported' then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_SOURCE_VERIFICATION_RULESET_NOT_IMPORTABLE';
  end if;

  select current_record.* into v_current
  from public.finance_tax_ruleset_source_verifications current_record
  where current_record.tax_ruleset_id = v_ruleset.id
    and not exists (
      select 1
      from public.finance_tax_ruleset_source_verifications successor
      where successor.supersedes_verification_id = current_record.id
    );
  v_has_current := found;

  if v_has_current and v_current.verification_status = 'passed' then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_SOURCE_VERIFICATION_ALREADY_APPROVED';
  end if;
  if exists (
    select 1
    from public.finance_tax_ruleset_source_verifications existing
    where existing.tax_ruleset_id = v_ruleset.id
      and existing.evidence_sha256 = p_evidence_sha256
  ) then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_SOURCE_VERIFICATION_DUPLICATE_EVIDENCE';
  end if;

  insert into public.finance_tax_ruleset_source_verifications (
    tax_ruleset_id,
    canonical_sha256,
    source_sha256,
    verification_status,
    verification_scope,
    evidence_report,
    evidence_sha256,
    supersedes_verification_id,
    verified_by_clerk_user_id
  ) values (
    v_ruleset.id,
    p_canonical_sha256,
    p_source_sha256,
    p_verification_status,
    p_verification_scope,
    p_evidence_report,
    p_evidence_sha256,
    case when v_has_current then v_current.id else null end,
    btrim(p_verified_by_clerk_user_id)
  ) returning * into v_record;

  return v_record;
end;
$$;

create or replace function public.publish_finance_tax_ruleset(
  p_ruleset_id uuid,
  p_published_by_clerk_user_id text
)
returns public.finance_tax_rulesets
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_candidate public.finance_tax_rulesets;
  v_previous public.finance_tax_rulesets;
  v_verification public.finance_tax_ruleset_source_verifications;
begin
  select * into v_candidate from public.finance_tax_rulesets where id = p_ruleset_id for update;
  if not found then raise exception 'ruleset not found'; end if;
  if v_candidate.status <> 'imported' then raise exception 'only imported rulesets may be published'; end if;
  if p_published_by_clerk_user_id is null or btrim(p_published_by_clerk_user_id) = '' then
    raise exception 'publishing actor is required';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_candidate.ruleset_key || ':' || v_candidate.tax_year::text, 0));

  select current_record.* into v_verification
  from public.finance_tax_ruleset_source_verifications current_record
  where current_record.tax_ruleset_id = v_candidate.id
    and current_record.verification_scope = 'official_source'
    and not exists (
      select 1
      from public.finance_tax_ruleset_source_verifications successor
      where successor.supersedes_verification_id = current_record.id
    );
  if not found then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_OFFICIAL_SOURCE_VERIFICATION_REQUIRED';
  end if;
  if v_verification.verification_status <> 'passed'
    or v_verification.canonical_sha256 <> v_candidate.canonical_sha256
    or v_verification.source_sha256 <> v_candidate.source_sha256 then
    raise exception using errcode = '22000', message = 'FINANCE_TAX_RULESET_OFFICIAL_SOURCE_VERIFICATION_UNRESOLVED';
  end if;

  select * into v_previous
  from public.finance_tax_rulesets
  where ruleset_key = v_candidate.ruleset_key and tax_year = v_candidate.tax_year and status = 'published'
  for update;

  if v_previous.id is not null then
    update public.finance_tax_rulesets
    set status = 'archived', archived_at = now(), archived_by_clerk_user_id = p_published_by_clerk_user_id,
        superseded_by_ruleset_id = v_candidate.id
    where id = v_previous.id;
  end if;

  update public.finance_tax_rulesets
  set status = 'published', published_at = now(), published_by_clerk_user_id = p_published_by_clerk_user_id
  where id = v_candidate.id
  returning * into v_candidate;
  return v_candidate;
end;
$$;

alter table public.finance_tax_ruleset_source_verifications enable row level security;

revoke all on table public.finance_tax_ruleset_source_verifications from public, anon, authenticated, service_role;
revoke execute on function public.record_finance_tax_ruleset_source_verification(uuid, text, text, text, text, jsonb, text, text) from public, anon, authenticated;
revoke execute on function public.publish_finance_tax_ruleset(uuid, text) from public, anon, authenticated;
grant execute on function public.record_finance_tax_ruleset_source_verification(uuid, text, text, text, text, jsonb, text, text) to service_role;
grant execute on function public.publish_finance_tax_ruleset(uuid, text) to service_role;