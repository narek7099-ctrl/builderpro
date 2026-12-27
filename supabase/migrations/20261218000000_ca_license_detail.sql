-- The rest of the state license record (2026-12-18, owner: "keep improving the details for the reports,
-- find more sources ... public data").
--
-- public.ca_licenses keeps ten columns of the California Contractors State License Board's free "License
-- Master" file, and only the licenses in good standing, because search lists them. The same file says much
-- more, for every license that is renewed or expired-but-renewable (about 241,000): who insures the crew and
-- until when, who backs the bond and for how much, whether the board made them post a DISCIPLINARY bond,
-- whether the license is suspended and why, whether a suspension is pending, when it was reissued or went
-- inactive. public.ca_license_detail holds that, one row per license, including the licenses that are NOT
-- in good standing (so a homeowner who looks one up hears "suspended", not "not found").
--
-- Search never reads this table: only the report (market_contractor_report) and the license lookup
-- (market_license_check) do, through their own functions. Like ca_licenses: no street address, and never
-- read from the browser. Loaded by tools/cslb-detail-import.cjs through the `ca-detail-import` edge function.

create table if not exists public.ca_license_detail (
  lic         text primary key,                 -- license number: digits, no leading zeros
  -- the basics, so a license that is not in ca_licenses can still be shown
  name        text not null default '',
  city        text not null default '',
  zip         text not null default '',
  county      text not null default '',
  phone       text not null default '',
  classes     text[] not null default '{}',
  issued      date,
  expires     date,
  -- standing
  status      text not null default '',         -- the board's primary status: CLEAR, "Contr Bond Susp", "Work Comp Susp", ...
  status2     text not null default '',         -- its secondary status: "Pending Case/CIT", "7073E Probation", "DISC Bond Filed", ...
  btype       text not null default '',         -- Sole Owner, Corporation, Limited Liability, Partnership, JointVenture
  reissued    date,
  inactive_on date,
  reactive_on date,
  pend_susp   date,                             -- a suspension takes effect on this date unless they fix it
  pend_class  date,                             -- a classification comes off the license on this date
  asbestos    text not null default '',
  -- workers' comp
  wc_type     text not null default '',         -- the board's wording: Exempt, Workers' Compensation Insurance, ...
  wc_co       text not null default '',         -- insurer
  wc_from     date,
  wc_to       date,
  wc_cancel   date,
  wc_susp     date,
  -- contractor's bond
  cb_co       text not null default '',
  cb_from     date,
  cb_cancel   date,
  cb_amount   integer,
  -- LLC employee/worker bond
  lb_co       text not null default '',
  lb_from     date,
  lb_cancel   date,
  lb_amount   integer,
  -- disciplinary bond: the board requires one after a license was suspended or revoked for discipline
  db_co       text not null default '',
  db_from     date,
  db_cancel   date,
  db_amount   integer,
  db_required date,
  db_reason   text not null default '',         -- Issuance, Conditional, Replacement Bond, Reinstatement, Association
  db_case     text not null default '',         -- the board's case number
  updated     date,                             -- the board's own "last update" for this license
  loaded_at   timestamptz not null default now()
);
-- names of the licenses that are not in good standing, for the lookup by business name (about 11,500 rows)
create index if not exists ca_license_detail_off_name on public.ca_license_detail (lower(name)) where status <> 'CLEAR';

alter table public.ca_license_detail enable row level security;   -- no policies: the service role and the functions below
revoke all on public.ca_license_detail from public, anon, authenticated;
grant select, insert, update on public.ca_license_detail to service_role;

-- One license in full. The basics come from ca_licenses when the license is there (the name is already
-- tidied), otherwise from the detail row; everything else from the detail row, which is the newer load.
create or replace function public.market_contractor_report(p_lic text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when coalesce(p_lic, '') !~ '^[0-9]{3,8}$' then null else (
    select jsonb_build_object(
      'lic', x.lic, 'name', coalesce(l.name, d.name), 'dba', nullif(l.dba, ''),
      'city', coalesce(l.city, d.city), 'zip', coalesce(l.zip, d.zip), 'phone', coalesce(l.phone, d.phone),
      'classes', coalesce(l.classes, d.classes), 'status', coalesce(nullif(d.status, ''), l.status),
      'issued', coalesce(l.issued, d.issued), 'expires', coalesce(d.expires, l.expires),
      'wc', case when d.lic is null then l.wc
                 when d.wc_type = '' then ''
                 when d.wc_type ilike '%exempt%' then 'exempt'
                 when d.wc_type ilike '%does not have%' then 'none'
                 else 'insured' end,
      'bonded', case when d.lic is null then l.bonded else (d.cb_co <> '' and (d.cb_cancel is null or d.cb_cancel > current_date)) end,
      'as_of', coalesce(d.loaded_at, l.loaded_at)::date,
      'more', case when d.lic is null then null else jsonb_strip_nulls(jsonb_build_object(
        'status', d.status, 'status2', nullif(d.status2, ''), 'btype', nullif(d.btype, ''),
        'reissued', d.reissued, 'inactive_on', d.inactive_on, 'reactive_on', d.reactive_on,
        'pend_susp', d.pend_susp, 'pend_class', d.pend_class, 'asbestos', nullif(d.asbestos, ''),
        'wc_type', nullif(d.wc_type, ''), 'wc_co', nullif(d.wc_co, ''), 'wc_from', d.wc_from, 'wc_to', d.wc_to,
        'wc_cancel', d.wc_cancel, 'wc_susp', d.wc_susp,
        'cb_co', nullif(d.cb_co, ''), 'cb_from', d.cb_from, 'cb_cancel', d.cb_cancel, 'cb_amount', d.cb_amount,
        'lb_co', nullif(d.lb_co, ''), 'lb_from', d.lb_from, 'lb_cancel', d.lb_cancel, 'lb_amount', d.lb_amount,
        'db', case when d.db_co <> '' or d.db_required is not null or d.db_reason <> '' then jsonb_strip_nulls(jsonb_build_object(
                'from', d.db_from, 'cancel', d.db_cancel, 'amount', d.db_amount, 'required', d.db_required,
                'reason', nullif(d.db_reason, ''), 'case', nullif(d.db_case, ''))) end,
        'updated', d.updated)) end,
      'facts', (select jsonb_build_object('permits', f.permits, 'homes', f.homes, 'recent', f.recent, 'first', f.first_on,
                  'last', f.last_on, 'avg', f.avg_value, 'kinds', f.kinds, 'src', f.src)
                from public.pro_facts f where f.lic = x.lic and f.permits > 0))
    from (select p_lic as lic) x
    left join public.ca_licenses l on l.lic = x.lic
    left join public.ca_license_detail d on d.lic = x.lic
    where l.lic is not null or d.lic is not null) end;
$$;
revoke all on function public.market_contractor_report(text) from public;
grant execute on function public.market_contractor_report(text) to anon, authenticated, service_role;

-- The license lookup: a number or a business name. Licenses in good standing come from ca_licenses as
-- before; a license that is suspended (or otherwise not in good standing) now comes back too, from the
-- detail table, with its status, so the page can say so instead of "not found".
create or replace function public.market_license_check(q text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  s text := left(trim(regexp_replace(coalesce(q, ''), '\s+', ' ', 'g')), 80);
  e text;
  out jsonb;
begin
  if s ~ '^[0-9]{3,8}$' then
    s := regexp_replace(s, '^0+', '');
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into out from (
      select lic, name, nullif(dba, '') as dba, city, classes, status, issued, expires, wc, bonded
      from public.ca_licenses where lic = s
      union all
      select d.lic, initcap(lower(d.name)), null, d.city, d.classes, d.status, d.issued, d.expires,
             case when d.wc_type ilike '%exempt%' then 'exempt' when d.wc_type ilike '%does not have%' or d.wc_type = '' then '' else 'insured' end,
             (d.cb_co <> '' and (d.cb_cancel is null or d.cb_cancel > current_date))
      from public.ca_license_detail d
      where d.lic = s and not exists (select 1 from public.ca_licenses l where l.lic = d.lic)) x;
    return out;
  end if;
  if length(s) < 3 or s ~ '^[0-9 -]+$' then return '[]'::jsonb; end if;
  e := lower(replace(replace(replace(s, '\', '\\'), '%', '\%'), '_', '\_'));
  -- a short, common word matches thousands: take a few hundred, then put the best first
  select coalesce(jsonb_agg(to_jsonb(x) - 'starts' order by x.starts desc, x.issued asc nulls last), '[]'::jsonb) into out from (
    select * from (
      (select lic, name, nullif(dba, '') as dba, city, classes, status, issued, expires, wc, bonded,
             (lower(name) like e || '%') as starts
       from public.ca_licenses
       where lower(name || ' ' || coalesce(dba, '')) like '%' || e || '%'
       limit 400)
      union all
      (select d.lic, initcap(lower(d.name)), null, d.city, d.classes, d.status, d.issued, d.expires,
             case when d.wc_type ilike '%exempt%' then 'exempt' when d.wc_type ilike '%does not have%' or d.wc_type = '' then '' else 'insured' end,
             (d.cb_co <> '' and (d.cb_cancel is null or d.cb_cancel > current_date)),
             (lower(d.name) like e || '%')
       from public.ca_license_detail d
       where d.status <> 'CLEAR' and lower(d.name) like '%' || e || '%'
         and not exists (select 1 from public.ca_licenses l where l.lic = d.lic)
       limit 60)) c
    order by starts desc, issued asc nulls last
    limit 8) x;
  return out;
end;
$$;
revoke all on function public.market_license_check(text) from public;
grant execute on function public.market_license_check(text) to anon, authenticated;

-- The name lookup over licenses that are not in good standing: a trigram index, so it doesn't read all
-- 11,500 of them one by one (that took over a second and sometimes ran past the website's time limit).
create index if not exists ca_license_detail_off_trgm on public.ca_license_detail using gin (lower(name) extensions.gin_trgm_ops) where status <> 'CLEAR';
