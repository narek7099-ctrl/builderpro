-- Permit outcomes (2026-12-18): was the work signed off by the city?
--
-- Three new counts per license and source on pro_permits, filled by tools/permit-outcomes.py (which joins
-- each city's permit-status tables to the permits that name a contractor license) through the pro-facts
-- edge function's "put" op:
--   judged   permits issued 2 or more years before the load that have a clear status
--   done     of those, signed off by the city (finaled, complete, certificate of occupancy issued)
--   expired  of those, expired without a sign-off
-- (the rest of judged are still open). Cancelled and withdrawn permits are left out.
-- New sources: 'sf' (San Francisco building, electrical and plumbing permits, updated daily) and
-- 'la2' (City of Los Angeles certificate-of-occupancy permits issued after the older LA file ends).

alter table public.pro_permits add column if not exists done int;
alter table public.pro_permits add column if not exists judged int;
alter table public.pro_permits add column if not exists expired int;

create or replace view public.pro_facts with (security_invoker = true) as
select p.lic,
       sum(p.permits)::int                       as permits,
       sum(p.homes)::int                         as homes,
       sum(p.recent)::int                        as recent,
       min(p.first_on)                           as first_on,
       max(p.last_on)                            as last_on,
       round(sum(p.avg_value * p.permits) filter (where p.avg_value is not null)
             / nullif(sum(p.permits) filter (where p.avg_value is not null), 0))  as avg_value,
       coalesce((select jsonb_object_agg(k.key, k.n order by k.n desc)
                   from (select e.key, sum(e.value::int) as n
                           from public.pro_permits q, jsonb_each_text(q.kinds) e
                          where q.lic = p.lic
                          group by e.key) k), '{}'::jsonb)  as kinds,
       array_agg(p.src order by p.src)           as src,
       max(p.updated_at)                         as updated_at,
       coalesce(sum(p.judged), 0)::int           as judged,
       coalesce(sum(p.done), 0)::int             as done,
       coalesce(sum(p.expired), 0)::int          as expired
  from public.pro_permits p
 group by p.lic;

revoke all on public.pro_facts from public, anon, authenticated;
grant select on public.pro_facts to service_role;

-- the report hands the three counts to the page (patches the function in place: same body, three more keys)
do $$ declare d text; begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'market_contractor_report';
  if position('''judged'', f.judged' in d) = 0 then
    d := replace(d, '''kinds'', f.kinds, ''src'', f.src)', '''kinds'', f.kinds, ''src'', f.src, ''judged'', f.judged, ''done'', f.done, ''expired'', f.expired)');
    execute d;
  end if;
end $$;
