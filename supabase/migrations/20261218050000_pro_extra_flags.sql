-- More public records per contractor license (2026-12-18).
--
-- pro_extra   one small JSON record per license and kind, worked out off-line from big public files and
--             loaded through the pro-facts edge function's "putx" op (tools/permit-put.cjs x:insp file):
--               insp    City of Los Angeles building inspections on the license's permits
--                       (tools/permit-inspections.py): n visits with a clear result, ok approved, fix needed
--                       corrections, permits, first_on, last_on
--               solar   reserved, NOT loaded: solar systems per license from the state's interconnection file.
--                       That file's site forbids reuse outside the net-metering program, so nothing is
--                       loaded unless the owner gets permission.
-- pro_flags   dated public actions against a license that are not in the state license file. Today:
--               debar   barred from public-works jobs by the state Labor Commissioner
--                       (www.dir.ca.gov/dlse/debar.html). Only rows whose license number is on the state's
--                       list AND whose business name there matches our license file are loaded.
-- Both are read only by market_contractor_report (security definer); nobody else can select them.

create table if not exists public.pro_extra (
  lic        text not null,
  kind       text not null,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (lic, kind)
);
alter table public.pro_extra enable row level security;
revoke all on public.pro_extra from public, anon, authenticated;
grant select, insert, update on public.pro_extra to service_role;

create table if not exists public.pro_flags (
  lic        text not null,
  kind       text not null,
  from_on    date not null,
  to_on      date,
  stayed     boolean not null default false,
  ref        text not null default '',
  checked_on date not null default current_date,
  primary key (lic, kind, from_on)
);
alter table public.pro_flags enable row level security;
revoke all on public.pro_flags from public, anon, authenticated;
grant select, insert, update on public.pro_flags to service_role;

-- Labor Commissioner public-works debarments, as listed on 2026-12-18. License number, period and decision
-- number only. "stayed" = the list says a court has put the order on hold.
insert into public.pro_flags (lic, kind, from_on, to_on, stayed, ref, checked_on) values
  ('830772', 'debar', '2025-07-01', '2028-07-01', false, '40-76516-977', '2026-12-18'),
  ('874947', 'debar', '2024-09-13', '2027-09-13', true,  'SC 7278', '2026-12-18'),
  ('967267', 'debar', '2023-03-02', '2024-09-02', false, '40-71536-603', '2026-12-18'),
  ('612429', 'debar', '2021-09-27', '2022-09-26', false, 'LB 6333', '2026-12-18'),
  ('908891', 'debar', '2019-05-06', '2022-05-05', false, 'LB 6328', '2026-12-18'),
  ('411825', 'debar', '2017-10-11', '2019-10-10', false, 'SC 5807', '2026-12-18'),
  ('714836', 'debar', '2018-06-15', '2019-09-16', false, 'LB 5267', '2026-12-18'),
  ('461897', 'debar', '2017-03-01', '2020-02-29', false, 'LB 6207', '2026-12-18'),
  ('610549', 'debar', '2016-10-31', '2019-10-30', false, 'LB 6270', '2026-12-18'),
  ('945723', 'debar', '2016-06-01', '2017-05-31', false, 'LB 5533', '2026-12-18'),
  ('936832', 'debar', '2015-09-11', '2017-03-10', false, 'SC 5800', '2026-12-18'),
  ('726770', 'debar', '2015-02-01', '2018-01-31', false, 'LB 5596', '2026-12-18'),
  ('383306', 'debar', '2014-12-15', '2016-12-14', false, '40-40508-522 & 44-40509-522', '2026-12-18'),
  ('797967', 'debar', '2014-02-28', '2017-02-27', false, 'LB 4511, LB 4512 & LB 4521', '2026-12-18'),
  ('902927', 'debar', '2014-05-01', '2017-04-30', false, 'LB 4202', '2026-12-18'),
  ('659252', 'debar', '2012-06-14', '2015-06-13', false, 'SC 5198', '2026-12-18')
on conflict (lic, kind, from_on) do update set to_on = excluded.to_on, stayed = excluded.stayed, ref = excluded.ref, checked_on = excluded.checked_on;

-- the report hands both to the page (patches the function in place: same body, two more keys)
do $$ declare d text; begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'market_contractor_report';
  if position('''extra'', (select' in d) = 0 then
    d := replace(d, '''linked'', case when d.phone',
      '''extra'', (select jsonb_object_agg(e.kind, e.data) from public.pro_extra e where e.lic = x.lic),
      ''flags'', (select jsonb_agg(jsonb_build_object(''kind'', g.kind, ''from'', g.from_on, ''to'', g.to_on, ''stayed'', g.stayed, ''ref'', g.ref) order by g.from_on desc)
                  from public.pro_flags g where g.lic = x.lic),
      ''linked'', case when d.phone');
    execute d;
  end if;
end $$;
