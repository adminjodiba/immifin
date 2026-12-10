-- FIN-01-TAX-018B.3B — Two-tier tax ruleset release governance (migration 035).
-- PREPARED MIGRATION ONLY. Do not apply to Supabase DEV or PROD without separate
-- Founder authorization (AGENTS.md §9). Migration 034 is reserved for Universal Disclaimer.
-- Both authorization modes remain disabled (false) until separately activated.

-- 1. Separate mode-specific readiness gates (both disabled in migration 035).
create or replace function public.finance_jurisdiction_review_technical_verifier_ready()
returns boolean
language sql
stable
set search_path = ''
as $$
  select false;
$$;

create or replace function public.finance_jurisdiction_review_professional_verifier_ready()
returns boolean
language sql
stable
set search_path = ''
as $$
  select false;
$$;

create or replace function public.finance_jurisdiction_review_verifier_ready()
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.finance_jurisdiction_review_technical_verifier_ready()
      or public.finance_jurisdiction_review_professional_verifier_ready();
$$;

-- 2. Extend append-only jurisdiction review table with explicit truthful provenance.
alter table public.finance_tax_ruleset_jurisdiction_reviews
  add column approval_mode text,
  add column verification_bundle_reference text,
  add column verification_bundle_sha256 text,
  add column verification_bundle_payload jsonb;

alter table public.finance_tax_ruleset_jurisdiction_reviews
  add constraint finance_jurisdiction_reviews_approval_mode_check
    check (
      approval_mode is null
      or approval_mode in ('TECHNICAL_FOUNDER_VERIFIED', 'INDEPENDENT_PROFESSIONAL_ATTESTED')
    ),
  add constraint finance_jurisdiction_reviews_bundle_sha256_format
    check (
      verification_bundle_sha256 is null
      or verification_bundle_sha256 ~ '^[a-f0-9]{64}$'
    );

-- Drop the legacy single-mode APPROVED check constraint from migration 032
-- (named automatically by PostgreSQL) and replace with strict mode-separated checks.
do $$
declare
  v_constraint_name text;
begin
  select c.conname
  into v_constraint_name
  from pg_constraint c
  join pg_class t on t.oid = c.conrelid
  join pg_namespace n on n.oid = t.relnamespace
  where n.nspname = 'public'
    and t.relname = 'finance_tax_ruleset_jurisdiction_reviews'
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) like '%independent_reviewer_id <> recorded_by_clerk_user_id%';

  if v_constraint_name is not null then
    execute format(
      'alter table public.finance_tax_ruleset_jurisdiction_reviews drop constraint %I',
      v_constraint_name
    );
  end if;
end $$;

alter table public.finance_tax_ruleset_jurisdiction_reviews
  add constraint finance_jurisdiction_reviews_mode_provenance_check
    check (
      (
        decision <> 'APPROVED'
        and approval_mode is null
        and independent_reviewer_id is null
        and reviewer_decided_at is null
        and reviewer_proof_reference is null
        and reviewer_proof_sha256 is null
        and verification_bundle_reference is null
        and verification_bundle_sha256 is null
        and verification_bundle_payload is null
      )
      or (
        decision = 'APPROVED'
        and approval_mode = 'INDEPENDENT_PROFESSIONAL_ATTESTED'
        and independent_reviewer_id is not null
        and btrim(independent_reviewer_id) <> ''
        and independent_reviewer_id <> recorded_by_clerk_user_id
        and reviewer_decided_at is not null
        and reviewer_decided_at <= recorded_at
        and reviewer_proof_reference is not null
        and btrim(reviewer_proof_reference) <> ''
        and reviewer_proof_sha256 is not null
        and reviewer_proof_sha256 ~ '^[a-f0-9]{64}$'
        and verification_bundle_reference is null
        and verification_bundle_sha256 is null
        and verification_bundle_payload is null
      )
      or (
        decision = 'APPROVED'
        and approval_mode = 'TECHNICAL_FOUNDER_VERIFIED'
        and independent_reviewer_id is null
        and reviewer_proof_reference is null
        and reviewer_proof_sha256 is null
        and reviewer_decided_at is not null
        and reviewer_decided_at <= recorded_at
        and verification_bundle_reference is not null
        and btrim(verification_bundle_reference) <> ''
        and verification_bundle_sha256 is not null
        and verification_bundle_sha256 ~ '^[a-f0-9]{64}$'
        and verification_bundle_payload is not null
        and jsonb_typeof(verification_bundle_payload) = 'object'
      )
    );

-- 3. Restricted TECHNICAL_FOUNDER_VERIFIED approval RPC.
-- Validates actual bundle contents and exact lineage under candidate row lock;
-- a caller supplying only a syntactically valid hash is rejected.
create or replace function public.record_technical_finance_jurisdiction_approval(
  p_tax_ruleset_id uuid,
  p_jurisdiction text,
  p_canonical_sha256 text,
  p_evidence_artifact_id text,
  p_evidence_artifact_path text,
  p_evidence_sha256 text,
  p_supersedes_id uuid,
  p_recorded_by_clerk_user_id text,
  p_reason text,
  p_verified_at timestamptz,
  p_verification_bundle_reference text,
  p_verification_bundle_sha256 text,
  p_verification_bundle_payload jsonb
)
returns public.finance_tax_ruleset_jurisdiction_reviews
language plpgsql
security definer
set search_path = ''
as $$
declare
  candidate public.finance_tax_rulesets%rowtype;
  previous public.finance_tax_ruleset_jurisdiction_reviews%rowtype;
  appended public.finance_tax_ruleset_jurisdiction_reviews%rowtype;
  packet_count integer;
  packet_hash text;
  packet_year text;
  bundle_jurisdiction_count integer;
  bundle_entry jsonb;
begin
  if not public.finance_jurisdiction_review_technical_verifier_ready() then
    raise exception 'JURISDICTION_REVIEW_TECHNICAL_VERIFIER_UNAVAILABLE';
  end if;

  if p_verification_bundle_reference is null or btrim(p_verification_bundle_reference) = ''
     or p_verification_bundle_sha256 is null or p_verification_bundle_sha256 !~ '^[a-f0-9]{64}$'
     or p_verification_bundle_payload is null or jsonb_typeof(p_verification_bundle_payload) <> 'object'
     or p_verified_at is null then
    raise exception 'JURISDICTION_REVIEW_INVALID_BUNDLE';
  end if;

  -- Hold the same candidate row lock used by 032 appends/revocations and 033 publication.
  select * into candidate
  from public.finance_tax_rulesets
  where id = p_tax_ruleset_id
  for update;

  if not found then
    raise exception 'JURISDICTION_REVIEW_RULESET_NOT_FOUND';
  end if;

  if candidate.schema_version <> 2
     or candidate.status <> 'imported'
     or candidate.canonical_sha256 is distinct from p_canonical_sha256 then
    raise exception 'JURISDICTION_REVIEW_LINEAGE_MISMATCH';
  end if;

  select count(*), min(packet ->> 'evidencePacketSha256'), min(packet ->> 'taxYear')
  into packet_count, packet_hash, packet_year
  from jsonb_array_elements(candidate.canonical_payload -> 'stateIncomeTaxRulesets') as packets(packet)
  where packet ->> 'stateCode' = p_jurisdiction;

  if packet_count <> 1
     or packet_year is distinct from candidate.tax_year::text
     or packet_hash is null
     or packet_hash is distinct from p_evidence_sha256 then
    raise exception 'JURISDICTION_REVIEW_LINEAGE_MISMATCH';
  end if;

  select * into previous
  from public.finance_tax_ruleset_jurisdiction_reviews
  where tax_ruleset_id = p_tax_ruleset_id
    and jurisdiction = p_jurisdiction
  order by event_number desc
  limit 1;

  if previous.id is null or previous.id is distinct from p_supersedes_id then
    raise exception 'JURISDICTION_REVIEW_STALE_HEAD';
  end if;

  if not public.finance_jurisdiction_review_transition_allowed(previous.decision, 'APPROVED', candidate.status) then
    raise exception 'JURISDICTION_REVIEW_INVALID_TRANSITION';
  end if;

  if previous.evidence_artifact_id is distinct from p_evidence_artifact_id
     or previous.evidence_artifact_path is distinct from p_evidence_artifact_path
     or previous.evidence_sha256 is distinct from p_evidence_sha256 then
    raise exception 'JURISDICTION_REVIEW_LINEAGE_MISMATCH';
  end if;

  -- Validate actual Technical Verification Bundle contents (never trust hash alone).
  if p_verification_bundle_payload ->> 'schemaVersion' is distinct from 'immifin.finance.technical-verification-bundle.v1'
     or p_verification_bundle_payload ->> 'approvalMode' is distinct from 'TECHNICAL_FOUNDER_VERIFIED'
     or p_verification_bundle_payload ->> 'taxYear' is distinct from candidate.tax_year::text
     or p_verification_bundle_payload -> 'ruleset' ->> 'canonicalRulesetId' is distinct from candidate.canonical_ruleset_id
     or p_verification_bundle_payload -> 'ruleset' ->> 'version' is distinct from candidate.version
     or p_verification_bundle_payload -> 'ruleset' ->> 'canonicalSha256' is distinct from candidate.canonical_sha256
     or coalesce(p_verification_bundle_payload -> 'implementationRevision' ->> 'gitCommitSha', '') !~ '^[a-f0-9]{7,40}$'
     or p_verification_bundle_payload -> 'regressionSuite' -> 'passed' is distinct from 'true'::jsonb
     or coalesce((p_verification_bundle_payload -> 'regressionSuite' ->> 'failedCount')::integer, -1) <> 0
     or coalesce((p_verification_bundle_payload -> 'regressionSuite' ->> 'totalCount')::integer, 0) <= 0
     or p_verification_bundle_payload -> 'secondPassVerification' -> 'completed' is distinct from 'true'::jsonb
     or p_verification_bundle_payload -> 'secondPassVerification' ->> 'actorType' is distinct from 'INTERNAL_TECHNICAL_CROSS_CHECK'
     or jsonb_typeof(p_verification_bundle_payload -> 'jurisdictions') is distinct from 'array' then
    raise exception 'JURISDICTION_REVIEW_INVALID_BUNDLE';
  end if;

  select count(*), (array_agg(entry))[1]
  into bundle_jurisdiction_count, bundle_entry
  from jsonb_array_elements(p_verification_bundle_payload -> 'jurisdictions') as entries(entry)
  where entry ->> 'jurisdiction' = p_jurisdiction;

  if bundle_jurisdiction_count <> 1
     or bundle_entry is null
     or bundle_entry ->> 'evidenceArtifactId' is distinct from p_evidence_artifact_id
     or bundle_entry ->> 'evidenceArtifactPath' is distinct from p_evidence_artifact_path
     or bundle_entry ->> 'evidenceSha256' is distinct from p_evidence_sha256
     or bundle_entry -> 'benchmarkPassed' is distinct from 'true'::jsonb
     or coalesce((bundle_entry ->> 'benchmarkCaseCount')::integer, 0) <= 0
     or bundle_entry -> 'secondPassVerified' is distinct from 'true'::jsonb
     or jsonb_typeof(bundle_entry -> 'unsupportedComponents') is distinct from 'array' then
    raise exception 'JURISDICTION_REVIEW_INVALID_BUNDLE';
  end if;

  insert into public.finance_tax_ruleset_jurisdiction_reviews (
    tax_ruleset_id,
    jurisdiction,
    tax_year,
    canonical_ruleset_id,
    ruleset_version,
    canonical_sha256,
    evidence_artifact_id,
    evidence_artifact_path,
    evidence_sha256,
    event_number,
    decision,
    supersedes_id,
    recorded_by_clerk_user_id,
    reason,
    approval_mode,
    independent_reviewer_id,
    reviewer_decided_at,
    reviewer_proof_reference,
    reviewer_proof_sha256,
    verification_bundle_reference,
    verification_bundle_sha256,
    verification_bundle_payload
  )
  values (
    candidate.id,
    p_jurisdiction,
    candidate.tax_year,
    candidate.canonical_ruleset_id,
    candidate.version,
    candidate.canonical_sha256,
    p_evidence_artifact_id,
    p_evidence_artifact_path,
    p_evidence_sha256,
    previous.event_number + 1,
    'APPROVED',
    p_supersedes_id,
    p_recorded_by_clerk_user_id,
    p_reason,
    'TECHNICAL_FOUNDER_VERIFIED',
    null,
    p_verified_at,
    null,
    null,
    btrim(p_verification_bundle_reference),
    p_verification_bundle_sha256,
    p_verification_bundle_payload
  )
  returning * into appended;

  return appended;
end;
$$;

-- 3b. Restricted single-transaction batch TECHNICAL_FOUNDER_VERIFIED approval RPC (FIN-01-TAX-018B.3C.2).
-- Acquires the candidate row FOR UPDATE lock once and validates/inserts all selected
-- jurisdictions inside one PostgreSQL transaction: all commit together or none commit.
create or replace function public.record_technical_finance_jurisdiction_approvals_batch(
  p_tax_ruleset_id uuid,
  p_canonical_sha256 text,
  p_recorded_by_clerk_user_id text,
  p_reason text,
  p_verified_at timestamptz,
  p_verification_bundle_reference text,
  p_verification_bundle_sha256 text,
  p_verification_bundle_payload jsonb,
  p_items jsonb
)
returns setof public.finance_tax_ruleset_jurisdiction_reviews
language plpgsql
security definer
set search_path = ''
as $$
declare
  candidate public.finance_tax_rulesets%rowtype;
  previous public.finance_tax_ruleset_jurisdiction_reviews%rowtype;
  appended public.finance_tax_ruleset_jurisdiction_reviews%rowtype;
  item_count integer;
  distinct_count integer;
  item record;
  v_jurisdiction text;
  v_supersedes_id uuid;
  v_evidence_artifact_id text;
  v_evidence_artifact_path text;
  v_evidence_sha256 text;
  packet_count integer;
  packet_hash text;
  packet_year text;
  bundle_jurisdiction_count integer;
  bundle_entry jsonb;
begin
  if not public.finance_jurisdiction_review_technical_verifier_ready() then
    raise exception 'JURISDICTION_REVIEW_TECHNICAL_VERIFIER_UNAVAILABLE';
  end if;

  if p_recorded_by_clerk_user_id is null or btrim(p_recorded_by_clerk_user_id) = ''
     or p_reason is null or btrim(p_reason) = '' or char_length(btrim(p_reason)) > 2000 then
    raise exception 'JURISDICTION_REVIEW_INVALID_REQUEST';
  end if;

  if p_verification_bundle_reference is null or btrim(p_verification_bundle_reference) = ''
     or p_verification_bundle_sha256 is null or p_verification_bundle_sha256 !~ '^[a-f0-9]{64}$'
     or p_verification_bundle_payload is null or jsonb_typeof(p_verification_bundle_payload) <> 'object'
     or p_verified_at is null then
    raise exception 'JURISDICTION_REVIEW_INVALID_BUNDLE';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'JURISDICTION_REVIEW_INVALID_REQUEST';
  end if;

  item_count := jsonb_array_length(p_items);
  if item_count < 1 or item_count > 51 then
    raise exception 'JURISDICTION_REVIEW_INVALID_REQUEST';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) as elems(elem)
    where jsonb_typeof(elem) <> 'object'
       or nullif(btrim(coalesce(elem ->> 'jurisdiction', '')), '') is null
       or coalesce(elem ->> 'supersedesId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or nullif(btrim(coalesce(elem ->> 'evidenceArtifactId', '')), '') is null
       or nullif(btrim(coalesce(elem ->> 'evidenceArtifactPath', '')), '') is null
       or coalesce(elem ->> 'evidenceSha256', '') !~ '^[a-f0-9]{64}$'
  ) then
    raise exception 'JURISDICTION_REVIEW_INVALID_REQUEST';
  end if;

  select count(distinct btrim(elem ->> 'jurisdiction'))
  into distinct_count
  from jsonb_array_elements(p_items) as elems(elem);

  if distinct_count <> item_count then
    raise exception 'JURISDICTION_REVIEW_DUPLICATE_JURISDICTION';
  end if;

  -- Hold the same candidate row lock used by 032 appends/revocations, 033 publication, and 035 single approvals.
  select * into candidate
  from public.finance_tax_rulesets
  where id = p_tax_ruleset_id
  for update;

  if not found then
    raise exception 'JURISDICTION_REVIEW_RULESET_NOT_FOUND';
  end if;

  if candidate.schema_version <> 2
     or candidate.status <> 'imported'
     or candidate.canonical_sha256 is distinct from p_canonical_sha256 then
    raise exception 'JURISDICTION_REVIEW_LINEAGE_MISMATCH';
  end if;

  -- Validate top-level Technical Verification Bundle contents (never trust hash alone).
  if p_verification_bundle_payload ->> 'schemaVersion' is distinct from 'immifin.finance.technical-verification-bundle.v1'
     or p_verification_bundle_payload ->> 'approvalMode' is distinct from 'TECHNICAL_FOUNDER_VERIFIED'
     or p_verification_bundle_payload ->> 'taxYear' is distinct from candidate.tax_year::text
     or p_verification_bundle_payload -> 'ruleset' ->> 'canonicalRulesetId' is distinct from candidate.canonical_ruleset_id
     or p_verification_bundle_payload -> 'ruleset' ->> 'version' is distinct from candidate.version
     or p_verification_bundle_payload -> 'ruleset' ->> 'canonicalSha256' is distinct from candidate.canonical_sha256
     or coalesce(p_verification_bundle_payload -> 'implementationRevision' ->> 'gitCommitSha', '') !~ '^[a-f0-9]{7,40}$'
     or p_verification_bundle_payload -> 'regressionSuite' -> 'passed' is distinct from 'true'::jsonb
     or coalesce((p_verification_bundle_payload -> 'regressionSuite' ->> 'failedCount')::integer, -1) <> 0
     or coalesce((p_verification_bundle_payload -> 'regressionSuite' ->> 'totalCount')::integer, 0) <= 0
     or p_verification_bundle_payload -> 'secondPassVerification' -> 'completed' is distinct from 'true'::jsonb
     or p_verification_bundle_payload -> 'secondPassVerification' ->> 'actorType' is distinct from 'INTERNAL_TECHNICAL_CROSS_CHECK'
     or jsonb_typeof(p_verification_bundle_payload -> 'jurisdictions') is distinct from 'array' then
    raise exception 'JURISDICTION_REVIEW_INVALID_BUNDLE';
  end if;

  for item in
    select
      btrim(elem ->> 'jurisdiction') as jurisdiction,
      (elem ->> 'supersedesId')::uuid as supersedes_id,
      btrim(elem ->> 'evidenceArtifactId') as evidence_artifact_id,
      btrim(elem ->> 'evidenceArtifactPath') as evidence_artifact_path,
      elem ->> 'evidenceSha256' as evidence_sha256
    from jsonb_array_elements(p_items) as elems(elem)
    order by btrim(elem ->> 'jurisdiction') asc
  loop
    v_jurisdiction := item.jurisdiction;
    v_supersedes_id := item.supersedes_id;
    v_evidence_artifact_id := item.evidence_artifact_id;
    v_evidence_artifact_path := item.evidence_artifact_path;
    v_evidence_sha256 := item.evidence_sha256;

    select count(*), min(packet ->> 'evidencePacketSha256'), min(packet ->> 'taxYear')
    into packet_count, packet_hash, packet_year
    from jsonb_array_elements(candidate.canonical_payload -> 'stateIncomeTaxRulesets') as packets(packet)
    where packet ->> 'stateCode' = v_jurisdiction;

    if packet_count <> 1
       or packet_year is distinct from candidate.tax_year::text
       or packet_hash is null
       or packet_hash is distinct from v_evidence_sha256 then
      raise exception 'JURISDICTION_REVIEW_LINEAGE_MISMATCH';
    end if;

    select * into previous
    from public.finance_tax_ruleset_jurisdiction_reviews
    where tax_ruleset_id = p_tax_ruleset_id
      and jurisdiction = v_jurisdiction
    order by event_number desc
    limit 1;

    if previous.id is null or previous.id is distinct from v_supersedes_id then
      raise exception 'JURISDICTION_REVIEW_STALE_HEAD';
    end if;

    if not public.finance_jurisdiction_review_transition_allowed(previous.decision, 'APPROVED', candidate.status) then
      raise exception 'JURISDICTION_REVIEW_INVALID_TRANSITION';
    end if;

    if previous.evidence_artifact_id is distinct from v_evidence_artifact_id
       or previous.evidence_artifact_path is distinct from v_evidence_artifact_path
       or previous.evidence_sha256 is distinct from v_evidence_sha256 then
      raise exception 'JURISDICTION_REVIEW_LINEAGE_MISMATCH';
    end if;

    select count(*), (array_agg(entry))[1]
    into bundle_jurisdiction_count, bundle_entry
    from jsonb_array_elements(p_verification_bundle_payload -> 'jurisdictions') as entries(entry)
    where entry ->> 'jurisdiction' = v_jurisdiction;

    if bundle_jurisdiction_count <> 1
       or bundle_entry is null
       or bundle_entry ->> 'evidenceArtifactId' is distinct from v_evidence_artifact_id
       or bundle_entry ->> 'evidenceArtifactPath' is distinct from v_evidence_artifact_path
       or bundle_entry ->> 'evidenceSha256' is distinct from v_evidence_sha256
       or bundle_entry -> 'benchmarkPassed' is distinct from 'true'::jsonb
       or coalesce((bundle_entry ->> 'benchmarkCaseCount')::integer, 0) <= 0
       or bundle_entry -> 'secondPassVerified' is distinct from 'true'::jsonb
       or jsonb_typeof(bundle_entry -> 'unsupportedComponents') is distinct from 'array' then
      raise exception 'JURISDICTION_REVIEW_INVALID_BUNDLE';
    end if;

    insert into public.finance_tax_ruleset_jurisdiction_reviews (
      tax_ruleset_id,
      jurisdiction,
      tax_year,
      canonical_ruleset_id,
      ruleset_version,
      canonical_sha256,
      evidence_artifact_id,
      evidence_artifact_path,
      evidence_sha256,
      event_number,
      decision,
      supersedes_id,
      recorded_by_clerk_user_id,
      reason,
      approval_mode,
      independent_reviewer_id,
      reviewer_decided_at,
      reviewer_proof_reference,
      reviewer_proof_sha256,
      verification_bundle_reference,
      verification_bundle_sha256,
      verification_bundle_payload
    )
    values (
      candidate.id,
      v_jurisdiction,
      candidate.tax_year,
      candidate.canonical_ruleset_id,
      candidate.version,
      candidate.canonical_sha256,
      v_evidence_artifact_id,
      v_evidence_artifact_path,
      v_evidence_sha256,
      previous.event_number + 1,
      'APPROVED',
      v_supersedes_id,
      btrim(p_recorded_by_clerk_user_id),
      btrim(p_reason),
      'TECHNICAL_FOUNDER_VERIFIED',
      null,
      p_verified_at,
      null,
      null,
      btrim(p_verification_bundle_reference),
      p_verification_bundle_sha256,
      p_verification_bundle_payload
    )
    returning * into appended;

    return next appended;
  end loop;

  return;
end;
$$;

-- 4. Update snapshot reader (033) to expose mode-specific readiness flags and lean heads.
create or replace function public.read_finance_governed_jurisdiction_reviews(p_ruleset_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'verifierReady', public.finance_jurisdiction_review_verifier_ready(),
    'technicalVerifierReady', public.finance_jurisdiction_review_technical_verifier_ready(),
    'professionalVerifierReady', public.finance_jurisdiction_review_professional_verifier_ready(),
    'decisions', coalesce((
      select jsonb_agg(to_jsonb(review) - 'verification_bundle_payload')
      from public.finance_tax_ruleset_jurisdiction_reviews review
      where review.tax_ruleset_id = candidate.id
        and not exists (
          select 1 from public.finance_tax_ruleset_jurisdiction_reviews successor
          where successor.supersedes_id = review.id
        )
    ), '[]'::jsonb)
  )
  from public.finance_tax_rulesets candidate
  where candidate.id = p_ruleset_id and candidate.status in ('imported', 'published', 'archived');
$$;

-- 5. Update governed publication trigger (033) to enforce mode-specific readiness gates.
create or replace function public.enforce_finance_governed_jurisdiction_publication()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  snapshot jsonb;
begin
  snapshot := public.read_finance_governed_jurisdiction_reviews(new.id);

  if jsonb_typeof(new.canonical_payload -> 'stateIncomeTaxRulesets') is distinct from 'array'
     or snapshot is null then
    raise exception 'FINANCE_JURISDICTION_REVIEW_CONTRACT_UNAVAILABLE';
  end if;

  if exists (
    select 1 from jsonb_array_elements(new.canonical_payload -> 'stateIncomeTaxRulesets') as packets(packet)
    group by packet ->> 'stateCode'
    having packet ->> 'stateCode' is null or count(*) <> 1
  ) then
    raise exception 'FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH';
  end if;

  if exists (
    select 1 from jsonb_array_elements(new.canonical_payload -> 'stateIncomeTaxRulesets') as packets(packet)
    where packet ->> 'runtimeAuthorization' = 'AUTHORIZED'
  ) and snapshot ->> 'verifierReady' is distinct from 'true' then
    raise exception 'FINANCE_JURISDICTION_REVIEW_VERIFIER_UNAVAILABLE';
  end if;

  -- Enforce mode-specific readiness for every APPROVED head.
  if exists (
    select 1 from jsonb_array_elements(snapshot -> 'decisions') as heads(head)
    where head ->> 'decision' = 'APPROVED'
      and (
        (head ->> 'approval_mode' = 'TECHNICAL_FOUNDER_VERIFIED'
          and snapshot ->> 'technicalVerifierReady' is distinct from 'true')
        or (head ->> 'approval_mode' = 'INDEPENDENT_PROFESSIONAL_ATTESTED'
          and snapshot ->> 'professionalVerifierReady' is distinct from 'true')
      )
  ) then
    raise exception 'FINANCE_JURISDICTION_REVIEW_VERIFIER_UNAVAILABLE';
  end if;

  if exists (
    select 1 from jsonb_array_elements(new.canonical_payload -> 'stateIncomeTaxRulesets') as packets(packet)
    where packet ->> 'runtimeAuthorization' = 'AUTHORIZED'
      and (
        packet -> 'reviewerAttested' is distinct from 'true'::jsonb
        or (select count(*) from jsonb_array_elements(snapshot -> 'decisions') as heads(head)
            where head ->> 'jurisdiction' = packet ->> 'stateCode') <> 1
        or not exists (
          select 1 from jsonb_array_elements(snapshot -> 'decisions') as heads(head)
          where head ->> 'jurisdiction' = packet ->> 'stateCode'
            and head ->> 'decision' = 'APPROVED'
            and head ->> 'approval_mode' in ('TECHNICAL_FOUNDER_VERIFIED', 'INDEPENDENT_PROFESSIONAL_ATTESTED')
            and head ->> 'tax_year' = new.tax_year::text
            and packet ->> 'taxYear' = new.tax_year::text
            and head ->> 'canonical_ruleset_id' = new.canonical_ruleset_id
            and head ->> 'ruleset_version' = new.version
            and head ->> 'canonical_sha256' = new.canonical_sha256
            and head ->> 'evidence_sha256' = packet ->> 'evidencePacketSha256'
        )
      )
  ) or exists (
    select 1 from jsonb_array_elements(snapshot -> 'decisions') as heads(head)
    where head ->> 'decision' = 'APPROVED'
      and not exists (
        select 1 from jsonb_array_elements(new.canonical_payload -> 'stateIncomeTaxRulesets') as packets(packet)
        where packet ->> 'stateCode' = head ->> 'jurisdiction'
          and packet ->> 'runtimeAuthorization' = 'AUTHORIZED'
      )
  ) then
    raise exception 'FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH';
  end if;

  return new;
end;
$$;

-- 6. Strict privilege boundaries (service_role only for RPCs; zero direct table grants).
revoke all on function public.finance_jurisdiction_review_technical_verifier_ready() from public, anon, authenticated, service_role;
revoke all on function public.finance_jurisdiction_review_professional_verifier_ready() from public, anon, authenticated, service_role;
revoke all on function public.finance_jurisdiction_review_verifier_ready() from public, anon, authenticated, service_role;
revoke all on function public.record_technical_finance_jurisdiction_approval(uuid, text, text, text, text, text, uuid, text, text, timestamptz, text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.record_technical_finance_jurisdiction_approval(uuid, text, text, text, text, text, uuid, text, text, timestamptz, text, text, jsonb) to service_role;
revoke all on function public.record_technical_finance_jurisdiction_approvals_batch(uuid, text, text, text, timestamptz, text, text, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.record_technical_finance_jurisdiction_approvals_batch(uuid, text, text, text, timestamptz, text, text, jsonb, jsonb) to service_role;
