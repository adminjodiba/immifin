-- FIN-01-008C1 — reviewed DEV corrective migration only. Do not execute without approval.
-- A scalar composite return produces one all-null row on no match. SETOF preserves zero rows.

drop function public.resolve_published_finance_tax_ruleset(text, integer);

create function public.resolve_published_finance_tax_ruleset(
  p_ruleset_key text,
  p_tax_year integer
)
returns setof public.finance_tax_rulesets
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select r.*
  from public.finance_tax_rulesets r
  where r.ruleset_key = p_ruleset_key
    and r.tax_year = p_tax_year
    and r.status = 'published';
$$;

revoke execute on function public.resolve_published_finance_tax_ruleset(text, integer) from public;
revoke execute on function public.resolve_published_finance_tax_ruleset(text, integer) from anon;
revoke execute on function public.resolve_published_finance_tax_ruleset(text, integer) from authenticated;
grant execute on function public.resolve_published_finance_tax_ruleset(text, integer) to service_role;