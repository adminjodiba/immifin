-- FIN-01-TAX-018B.2C. Apply only under separate environment-specific authorization.
-- The verifier readiness gate is deliberately disabled until an approved provenance mechanism exists.
create function public.finance_jurisdiction_review_verifier_ready()
returns boolean language sql stable set search_path = '' as $$
  select false;
$$;

create function public.read_finance_governed_jurisdiction_reviews(p_ruleset_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'verifierReady', public.finance_jurisdiction_review_verifier_ready(),
    'decisions', coalesce((
      select jsonb_agg(to_jsonb(review))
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

create function public.enforce_finance_governed_jurisdiction_publication()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  snapshot jsonb;
begin
  -- The UPDATE holds the same candidate row lock as the migration 032 append RPC.
  -- A rejection rolls back the existing publication RPC, including any prior archive update.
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

create trigger finance_tax_rulesets_governed_jurisdiction_publication
  before update of status on public.finance_tax_rulesets
  for each row when (old.status = 'imported' and new.status = 'published' and new.schema_version = 2)
  execute function public.enforce_finance_governed_jurisdiction_publication();

revoke all on function public.finance_jurisdiction_review_verifier_ready() from public, anon, authenticated, service_role;
revoke all on function public.enforce_finance_governed_jurisdiction_publication() from public, anon, authenticated, service_role;
revoke all on function public.read_finance_governed_jurisdiction_reviews(uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_finance_governed_jurisdiction_reviews(uuid) to service_role;
