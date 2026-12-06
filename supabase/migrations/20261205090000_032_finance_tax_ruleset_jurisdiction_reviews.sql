-- FIN-01-TAX-018B.2B. Apply only under separate environment-specific authorization.
create table public.finance_tax_ruleset_jurisdiction_reviews (
  id uuid primary key default gen_random_uuid(),
  tax_ruleset_id uuid not null references public.finance_tax_rulesets(id) on delete restrict,
  jurisdiction text not null check (jurisdiction ~ '^[A-Z]{2}$'),
  tax_year integer not null check (tax_year between 1 and 9999),
  canonical_ruleset_id text not null check (btrim(canonical_ruleset_id) <> ''),
  ruleset_version text not null check (btrim(ruleset_version) <> ''),
  canonical_sha256 text not null check (canonical_sha256 ~ '^[a-f0-9]{64}$'),
  evidence_artifact_id text not null check (btrim(evidence_artifact_id) <> ''),
  evidence_artifact_path text not null check (btrim(evidence_artifact_path) <> ''),
  evidence_sha256 text not null check (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  event_number integer not null check (event_number > 0),
  decision text not null check (decision in ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED')),
  supersedes_id uuid,
  recorded_by_clerk_user_id text not null check (btrim(recorded_by_clerk_user_id) <> ''),
  recorded_at timestamptz not null default clock_timestamp(),
  reason text not null check (char_length(btrim(reason)) between 1 and 2000),
  independent_reviewer_id text,
  reviewer_decided_at timestamptz,
  reviewer_proof_reference text,
  reviewer_proof_sha256 text,
  unique (id, tax_ruleset_id, jurisdiction),
  unique (tax_ruleset_id, jurisdiction, event_number),
  unique (supersedes_id),
  foreign key (supersedes_id, tax_ruleset_id, jurisdiction)
    references public.finance_tax_ruleset_jurisdiction_reviews(id, tax_ruleset_id, jurisdiction) on delete restrict,
  check ((supersedes_id is null and event_number = 1 and decision = 'PENDING')
      or (supersedes_id is not null and event_number > 1)),
  check (
    (decision = 'APPROVED'
      and independent_reviewer_id is not null and btrim(independent_reviewer_id) <> ''
      and independent_reviewer_id <> recorded_by_clerk_user_id
      and reviewer_decided_at is not null and reviewer_decided_at <= recorded_at
      and reviewer_proof_reference is not null and btrim(reviewer_proof_reference) <> ''
      and reviewer_proof_sha256 is not null and reviewer_proof_sha256 ~ '^[a-f0-9]{64}$')
    or (decision <> 'APPROVED' and independent_reviewer_id is null
      and reviewer_decided_at is null and reviewer_proof_reference is null and reviewer_proof_sha256 is null)
  )
);

alter table public.finance_tax_ruleset_jurisdiction_reviews enable row level security;
revoke all on table public.finance_tax_ruleset_jurisdiction_reviews from public, anon, authenticated, service_role;

create function public.prevent_finance_jurisdiction_review_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'JURISDICTION_REVIEW_APPEND_ONLY';
end;
$$;
create trigger finance_jurisdiction_reviews_append_only
  before update or delete or truncate on public.finance_tax_ruleset_jurisdiction_reviews
  for each statement execute function public.prevent_finance_jurisdiction_review_mutation();

create function public.finance_jurisdiction_review_transition_allowed(
  previous_decision text, next_decision text, ruleset_status text
) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(
    (ruleset_status = 'imported' and (
      (previous_decision is null and next_decision = 'PENDING')
      or (previous_decision = 'PENDING' and next_decision in ('APPROVED', 'REJECTED'))
      or (previous_decision in ('APPROVED', 'REJECTED') and next_decision = 'PENDING')
    ))
    or (ruleset_status in ('imported', 'published', 'archived')
      and previous_decision = 'APPROVED' and next_decision = 'REVOKED'),
    false
  );
$$;

create function public.append_finance_jurisdiction_review(
  p_tax_ruleset_id uuid, p_jurisdiction text, p_canonical_sha256 text,
  p_evidence_artifact_id text, p_evidence_artifact_path text, p_evidence_sha256 text,
  p_decision text, p_supersedes_id uuid, p_recorded_by_clerk_user_id text, p_reason text
) returns public.finance_tax_ruleset_jurisdiction_reviews
language plpgsql security definer set search_path = '' as $$
declare
  candidate public.finance_tax_rulesets%rowtype;
  previous public.finance_tax_ruleset_jurisdiction_reviews%rowtype;
  appended public.finance_tax_ruleset_jurisdiction_reviews%rowtype;
  packet_count integer;
  packet_hash text;
  packet_year text;
begin
  -- This RPC cannot attest. Enabling approvals requires an approved verifier and a new reviewed contract.
  if p_decision = 'APPROVED' then
    raise exception 'JURISDICTION_REVIEW_VERIFIER_UNAVAILABLE';
  end if;
  if p_decision is null or p_decision not in ('PENDING', 'REJECTED', 'REVOKED') then
    raise exception 'JURISDICTION_REVIEW_INVALID_TRANSITION';
  end if;

  -- The row lock is also used by existing publication. It serializes head selection and append.
  select * into candidate from public.finance_tax_rulesets
    where id = p_tax_ruleset_id for update;
  if not found then raise exception 'JURISDICTION_REVIEW_RULESET_NOT_FOUND'; end if;
  if candidate.schema_version <> 2 or candidate.canonical_sha256 is distinct from p_canonical_sha256 then
    raise exception 'JURISDICTION_REVIEW_LINEAGE_MISMATCH';
  end if;
  select count(*), min(packet ->> 'evidencePacketSha256'), min(packet ->> 'taxYear')
    into packet_count, packet_hash, packet_year
    from jsonb_array_elements(candidate.canonical_payload -> 'stateIncomeTaxRulesets') as packets(packet)
    where packet ->> 'stateCode' = p_jurisdiction;
  if packet_count <> 1 or packet_year is distinct from candidate.tax_year::text or packet_hash is null then
    raise exception 'JURISDICTION_REVIEW_LINEAGE_MISMATCH';
  end if;

  select * into previous from public.finance_tax_ruleset_jurisdiction_reviews
    where tax_ruleset_id = p_tax_ruleset_id and jurisdiction = p_jurisdiction
    order by event_number desc limit 1;
  if previous.id is distinct from p_supersedes_id then
    raise exception 'JURISDICTION_REVIEW_STALE_HEAD';
  end if;
  if not public.finance_jurisdiction_review_transition_allowed(previous.decision, p_decision, candidate.status) then
    raise exception 'JURISDICTION_REVIEW_INVALID_TRANSITION';
  end if;
  -- Revocation uses the historical approval's lineage even if the research registry has moved on.
  if p_decision = 'REVOKED' then
    p_evidence_artifact_id := previous.evidence_artifact_id;
    p_evidence_artifact_path := previous.evidence_artifact_path;
    p_evidence_sha256 := previous.evidence_sha256;
  end if;
  if packet_hash is distinct from p_evidence_sha256 then
    raise exception 'JURISDICTION_REVIEW_LINEAGE_MISMATCH';
  end if;
  if previous.id is not null and (
    previous.evidence_artifact_id is distinct from p_evidence_artifact_id
    or previous.evidence_artifact_path is distinct from p_evidence_artifact_path
    or previous.evidence_sha256 is distinct from p_evidence_sha256
  ) then
    raise exception 'JURISDICTION_REVIEW_LINEAGE_MISMATCH';
  end if;

  insert into public.finance_tax_ruleset_jurisdiction_reviews (
    tax_ruleset_id, jurisdiction, tax_year, canonical_ruleset_id, ruleset_version,
    canonical_sha256, evidence_artifact_id, evidence_artifact_path, evidence_sha256,
    event_number, decision, supersedes_id, recorded_by_clerk_user_id, reason
  ) values (
    candidate.id, p_jurisdiction, candidate.tax_year, candidate.canonical_ruleset_id, candidate.version,
    candidate.canonical_sha256, p_evidence_artifact_id, p_evidence_artifact_path, p_evidence_sha256,
    coalesce(previous.event_number, 0) + 1, p_decision, p_supersedes_id, p_recorded_by_clerk_user_id, p_reason
  ) returning * into appended;
  return appended;
end;
$$;

create function public.list_finance_jurisdiction_reviews(
  p_tax_ruleset_id uuid, p_jurisdiction text, p_before integer
) returns setof public.finance_tax_ruleset_jurisdiction_reviews
language sql stable security definer set search_path = '' as $$
  select * from public.finance_tax_ruleset_jurisdiction_reviews
  where tax_ruleset_id = p_tax_ruleset_id and jurisdiction = p_jurisdiction
    and (p_before is null or event_number < p_before)
  order by event_number desc limit 50;
$$;

revoke all on function public.prevent_finance_jurisdiction_review_mutation() from public, anon, authenticated, service_role;
revoke all on function public.finance_jurisdiction_review_transition_allowed(text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.append_finance_jurisdiction_review(uuid, text, text, text, text, text, text, uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.list_finance_jurisdiction_reviews(uuid, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.append_finance_jurisdiction_review(uuid, text, text, text, text, text, text, uuid, text, text) to service_role;
grant execute on function public.list_finance_jurisdiction_reviews(uuid, text, integer) to service_role;
