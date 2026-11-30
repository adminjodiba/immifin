-- FIN-01-009B.1 — reviewed DEV migration only. Do not execute without explicit Product Owner approval.
-- Admin Tax Rules Management requires a narrow service-role read contract because direct table access
-- remains denied, including to service_role. These functions return only management fields.

create function public.list_finance_tax_rulesets_for_admin(
  p_ruleset_key text default null,
  p_tax_year integer default null,
  p_status text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  ruleset_key text,
  canonical_ruleset_id text,
  tax_year integer,
  version text,
  schema_version integer,
  status text,
  canonical_sha256 text,
  source_sha256 text,
  source_filename text,
  imported_at timestamptz,
  imported_by_clerk_user_id text,
  published_at timestamptz,
  published_by_clerk_user_id text,
  archived_at timestamptz,
  archived_by_clerk_user_id text,
  superseded_by_ruleset_id uuid,
  current_verification_status text,
  current_verification_at timestamptz,
  current_verification_evidence_sha256 text,
  current_verification_by_clerk_user_id text
)
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select
    r.id,
    r.ruleset_key,
    r.canonical_ruleset_id,
    r.tax_year,
    r.version,
    r.schema_version,
    r.status,
    r.canonical_sha256,
    r.source_sha256,
    r.source_filename,
    r.imported_at,
    r.imported_by_clerk_user_id,
    r.published_at,
    r.published_by_clerk_user_id,
    r.archived_at,
    r.archived_by_clerk_user_id,
    r.superseded_by_ruleset_id,
    verification.verification_status,
    verification.verified_at,
    verification.evidence_sha256,
    verification.verified_by_clerk_user_id
  from public.finance_tax_rulesets r
  left join lateral (
    select
      v.verification_status,
      v.verified_at,
      v.evidence_sha256,
      v.verified_by_clerk_user_id
    from public.finance_tax_ruleset_source_verifications v
    where v.tax_ruleset_id = r.id
      and v.verification_scope = 'official_source'
      and not exists (
        select 1
        from public.finance_tax_ruleset_source_verifications successor
        where successor.supersedes_verification_id = v.id
      )
    order by v.verified_at desc, v.id desc
    limit 1
  ) verification on true
  where (p_ruleset_key is null or r.ruleset_key = p_ruleset_key)
    and (p_tax_year is null or r.tax_year = p_tax_year)
    and (p_status is null or r.status = p_status)
  order by r.tax_year desc, r.ruleset_key asc, r.imported_at desc, r.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

create function public.get_finance_tax_ruleset_for_admin(
  p_ruleset_id uuid
)
returns table (
  id uuid,
  ruleset_key text,
  canonical_ruleset_id text,
  tax_year integer,
  version text,
  schema_version integer,
  status text,
  canonical_payload jsonb,
  canonical_sha256 text,
  source_references jsonb,
  source_filename text,
  source_sha256 text,
  validation_report jsonb,
  imported_at timestamptz,
  imported_by_clerk_user_id text,
  published_at timestamptz,
  published_by_clerk_user_id text,
  archived_at timestamptz,
  archived_by_clerk_user_id text,
  superseded_by_ruleset_id uuid
)
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select
    r.id,
    r.ruleset_key,
    r.canonical_ruleset_id,
    r.tax_year,
    r.version,
    r.schema_version,
    r.status,
    r.canonical_payload,
    r.canonical_sha256,
    r.source_references,
    r.source_filename,
    r.source_sha256,
    r.validation_report,
    r.imported_at,
    r.imported_by_clerk_user_id,
    r.published_at,
    r.published_by_clerk_user_id,
    r.archived_at,
    r.archived_by_clerk_user_id,
    r.superseded_by_ruleset_id
  from public.finance_tax_rulesets r
  where r.id = p_ruleset_id;
$$;

create function public.list_finance_tax_ruleset_source_verifications_for_admin(
  p_tax_ruleset_id uuid,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  tax_ruleset_id uuid,
  canonical_sha256 text,
  source_sha256 text,
  verification_status text,
  verification_scope text,
  evidence_report jsonb,
  evidence_sha256 text,
  supersedes_verification_id uuid,
  verified_at timestamptz,
  verified_by_clerk_user_id text,
  is_current boolean
)
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select
    v.id,
    v.tax_ruleset_id,
    v.canonical_sha256,
    v.source_sha256,
    v.verification_status,
    v.verification_scope,
    v.evidence_report,
    v.evidence_sha256,
    v.supersedes_verification_id,
    v.verified_at,
    v.verified_by_clerk_user_id,
    not exists (
      select 1
      from public.finance_tax_ruleset_source_verifications successor
      where successor.supersedes_verification_id = v.id
    ) as is_current
  from public.finance_tax_ruleset_source_verifications v
  where v.tax_ruleset_id = p_tax_ruleset_id
  order by v.verified_at desc, v.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

create function public.get_current_finance_tax_ruleset_source_verification_for_admin(
  p_tax_ruleset_id uuid
)
returns table (
  id uuid,
  tax_ruleset_id uuid,
  canonical_sha256 text,
  source_sha256 text,
  verification_status text,
  verification_scope text,
  evidence_sha256 text,
  verified_at timestamptz,
  verified_by_clerk_user_id text
)
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select
    v.id,
    v.tax_ruleset_id,
    v.canonical_sha256,
    v.source_sha256,
    v.verification_status,
    v.verification_scope,
    v.evidence_sha256,
    v.verified_at,
    v.verified_by_clerk_user_id
  from public.finance_tax_ruleset_source_verifications v
  where v.tax_ruleset_id = p_tax_ruleset_id
    and v.verification_scope = 'official_source'
    and not exists (
      select 1
      from public.finance_tax_ruleset_source_verifications successor
      where successor.supersedes_verification_id = v.id
    )
  order by v.verified_at desc, v.id desc
  limit 1;
$$;

revoke execute on function public.list_finance_tax_rulesets_for_admin(text, integer, text, integer, integer) from public, anon, authenticated;
revoke execute on function public.get_finance_tax_ruleset_for_admin(uuid) from public, anon, authenticated;
revoke execute on function public.list_finance_tax_ruleset_source_verifications_for_admin(uuid, integer, integer) from public, anon, authenticated;
revoke execute on function public.get_current_finance_tax_ruleset_source_verification_for_admin(uuid) from public, anon, authenticated;

grant execute on function public.list_finance_tax_rulesets_for_admin(text, integer, text, integer, integer) to service_role;
grant execute on function public.get_finance_tax_ruleset_for_admin(uuid) to service_role;
grant execute on function public.list_finance_tax_ruleset_source_verifications_for_admin(uuid, integer, integer) to service_role;
grant execute on function public.get_current_finance_tax_ruleset_source_verification_for_admin(uuid) to service_role;