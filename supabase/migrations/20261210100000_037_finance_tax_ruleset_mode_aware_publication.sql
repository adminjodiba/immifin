-- FIN-01-TAX-018B.3E.2 — Mode-aware governed publication trigger correction (migration 037).
-- PREPARED MIGRATION ONLY. Do not apply to Supabase DEV or PROD without separate
-- Founder migration authorization (AGENTS.md §9).
--
-- Resolves the migration 035 publication trigger incompatibility where
-- `enforce_finance_governed_jurisdiction_publication()` unconditionally required
-- `packet -> 'reviewerAttested' = 'true'::jsonb` even for `TECHNICAL_FOUNDER_VERIFIED`
-- approvals. Aligns PostgreSQL with the approved two-tier governance model:
-- - `TECHNICAL_FOUNDER_VERIFIED` requires `packet ->> 'authorizationMode' = 'TECHNICAL_FOUNDER_VERIFIED'`,
--   truthful `packet -> 'reviewerAttested' = 'false'::jsonb`, `independent_reviewer_id IS NULL`,
--   and valid verification bundle reference + SHA-256.
-- - `INDEPENDENT_PROFESSIONAL_ATTESTED` retains `packet -> 'reviewerAttested' = 'true'::jsonb`,
--   matching or legacy-omitted `authorizationMode`, non-null independent reviewer + proof lineage,
--   and `professionalVerifierReady = true`.
-- - Rejects missing, unknown, conflicting, or mismatched authorization modes.
-- - Preserves all existing locks, append-only triggers, RLS, privileges, and immutability guards.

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

  -- Reject unknown authorizationMode values on any state packet.
  if exists (
    select 1 from jsonb_array_elements(new.canonical_payload -> 'stateIncomeTaxRulesets') as packets(packet)
    where packet ? 'authorizationMode'
      and packet ->> 'authorizationMode' not in ('TECHNICAL_FOUNDER_VERIFIED', 'INDEPENDENT_PROFESSIONAL_ATTESTED')
  ) then
    raise exception 'FINANCE_JURISDICTION_REVIEW_APPROVAL_MISMATCH';
  end if;

  if exists (
    select 1 from jsonb_array_elements(new.canonical_payload -> 'stateIncomeTaxRulesets') as packets(packet)
    where packet ->> 'runtimeAuthorization' = 'AUTHORIZED'
      and (
        (select count(*) from jsonb_array_elements(snapshot -> 'decisions') as heads(head)
            where head ->> 'jurisdiction' = packet ->> 'stateCode') <> 1
        or not exists (
          select 1 from jsonb_array_elements(snapshot -> 'decisions') as heads(head)
          where head ->> 'jurisdiction' = packet ->> 'stateCode'
            and head ->> 'decision' = 'APPROVED'
            and head ->> 'tax_year' = new.tax_year::text
            and packet ->> 'taxYear' = new.tax_year::text
            and head ->> 'canonical_ruleset_id' = new.canonical_ruleset_id
            and head ->> 'ruleset_version' = new.version
            and head ->> 'canonical_sha256' = new.canonical_sha256
            and head ->> 'evidence_sha256' = packet ->> 'evidencePacketSha256'
            and (
              (
                head ->> 'approval_mode' = 'TECHNICAL_FOUNDER_VERIFIED'
                and packet ->> 'authorizationMode' = 'TECHNICAL_FOUNDER_VERIFIED'
                and packet -> 'reviewerAttested' = 'false'::jsonb
                and coalesce(jsonb_typeof(head -> 'independent_reviewer_id'), 'null') = 'null'
                and coalesce(jsonb_typeof(head -> 'reviewer_proof_reference'), 'null') = 'null'
                and coalesce(jsonb_typeof(head -> 'reviewer_proof_sha256'), 'null') = 'null'
                and nullif(btrim(coalesce(head ->> 'verification_bundle_reference', '')), '') is not null
                and coalesce(head ->> 'verification_bundle_sha256', '') ~ '^[a-f0-9]{64}$'
              )
              or (
                head ->> 'approval_mode' = 'INDEPENDENT_PROFESSIONAL_ATTESTED'
                and (
                  not (packet ? 'authorizationMode')
                  or packet ->> 'authorizationMode' = 'INDEPENDENT_PROFESSIONAL_ATTESTED'
                )
                and packet -> 'reviewerAttested' = 'true'::jsonb
                and nullif(btrim(coalesce(head ->> 'independent_reviewer_id', '')), '') is not null
                and nullif(btrim(coalesce(head ->> 'reviewer_proof_reference', '')), '') is not null
                and coalesce(head ->> 'reviewer_proof_sha256', '') ~ '^[a-f0-9]{64}$'
              )
            )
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

revoke all on function public.enforce_finance_governed_jurisdiction_publication() from public, anon, authenticated, service_role;
