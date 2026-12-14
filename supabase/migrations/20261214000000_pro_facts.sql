-- Real permit history for California contractors (2026-12-14).
--
-- pro_permits holds, per CSLB license number and per public source, how many
-- building permits name that license, filled by the `pro-facts` edge function
-- from three free Socrata datasets (no sign-in needed):
--   la     LA City LADBS permits, 2013-01 .. 2023-05   data.lacity.org hbkd-qubn
--   sdc    San Diego County (unincorporated) permit contractors, updated daily
--          data.sandiegocounty.gov 4ju2-mf55 (no dates: the year comes from the
--          permit number "PDS2026-RESALT-007173", so first_on is Jan 1 of the
--          first year and last_on Dec 31 of the last year, never past today)
--   marin  Marin County permits, current   data.marincounty.gov mkbn-caye
--
-- lic matches public.ca_licenses.lic: digits only, no leading zeros.
-- recent counts permits in the 3 years before the sync (so LA, which ends in
-- 2023, has none). kinds: the most common permit types, e.g. {"Electrical":120}.
--
-- Read only with the service key (the `pros` edge function): RLS on, no
-- policies for anon or signed-in users.

create table if not exists public.pro_permits (
  lic        text not null,
  src        text not null,                 -- 'la', 'sdc', 'marin'
  permits    int not null default 0,
  homes      int not null default 0,        -- permits on homes (1-2 family dwellings / residential)
  recent     int not null default 0,        -- permits in the 3 years before updated_at
  first_on   date,
  last_on    date,
  avg_value  numeric,                       -- average stated job value, where the source has one
  kinds      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (lic, src)
);

alter table public.pro_permits enable row level security;
revoke all on public.pro_permits from public, anon, authenticated;
grant select, insert, update on public.pro_permits to service_role;

-- one row per license across every source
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
       max(p.updated_at)                         as updated_at
  from public.pro_permits p
 group by p.lic;

revoke all on public.pro_facts from public, anon, authenticated;
grant select on public.pro_facts to service_role;

-- every Monday at 10:23 UTC: San Diego County and Marin refresh (LA's data
-- stopped in 2023, so it is loaded once). pro-facts runs with verify_jwt on:
-- the gateway gets the public anon key (the same one app.html ships), and
-- the function itself checks x-cron-key (ai_config.cron_key).
select cron.unschedule('pro-facts-weekly') where exists (select 1 from cron.job where jobname = 'pro-facts-weekly');
select cron.schedule('pro-facts-weekly', '23 10 * * 1', $c$
  select net.http_post(
    url := 'https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/pro-facts',
    headers := jsonb_build_object('Content-Type','application/json',
      'Authorization','Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR0end6b3VoaXdkd2FtdWltaHBvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMxMTc2NjgsImV4cCI6MjA5ODY5MzY2OH0.oVqdHZlZLWJd_8nkgPRA9VgAqY4ytg51N1mT3Hqekso',
      'x-cron-key',(select value from public.ai_config where key='cron_key')),
    body := jsonb_build_object('op','sync','src',s), timeout_milliseconds := 300000)
  from unnest(array['sdc','marin']) s
$c$);
