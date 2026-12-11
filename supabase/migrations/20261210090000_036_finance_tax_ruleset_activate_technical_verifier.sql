-- FIN-01-TAX-018B.3D.2 — Controlled activation of TECHNICAL_FOUNDER_VERIFIED
-- authorization mode ONLY (migration 036).
--
-- Governance invariants preserved:
-- - Enables `public.finance_jurisdiction_review_technical_verifier_ready()` (`true`).
-- - Explicitly keeps `public.finance_jurisdiction_review_professional_verifier_ready()` (`false`).
-- - Does NOT authorize any jurisdiction, import/publish any ruleset, or insert any review row.
-- - Preserves all migration 032/033/035 append-only, RLS, candidate FOR UPDATE locking,
--   individual/atomic batch RPC, and service_role-only privilege boundaries.

create or replace function public.finance_jurisdiction_review_technical_verifier_ready()
returns boolean
language sql
stable
set search_path = ''
as $$
  select true;
$$;

create or replace function public.finance_jurisdiction_review_professional_verifier_ready()
returns boolean
language sql
stable
set search_path = ''
as $$
  select false;
$$;

revoke all on function public.finance_jurisdiction_review_technical_verifier_ready() from public, anon, authenticated, service_role;
revoke all on function public.finance_jurisdiction_review_professional_verifier_ready() from public, anon, authenticated, service_role;
