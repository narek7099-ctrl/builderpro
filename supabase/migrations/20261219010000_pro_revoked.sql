-- Licenses the state board listed as revoked (its monthly "Revoked licenses" lists, January 2020 on).
-- Most of them are no longer in the board's current license file, so until now a homeowner who typed
-- one of these numbers got "not found". Rows are loaded by the pro-facts function ("putr").
-- The board prints the license number, the business name and the date; it prints no reason.

create table if not exists public.pro_revoked (
  lic        text primary key,
  name       text not null,
  revoked_on date not null,
  src        text not null default '',          -- the board's list the row was read from
  times      int  not null default 1,           -- how many lists it appears on
  earlier    date[] not null default '{}',      -- dates of earlier listings
  back       boolean not null default false,    -- true when the license is in the current license file again
  loaded_at  timestamptz not null default now()
);
alter table public.pro_revoked enable row level security;
revoke all on public.pro_revoked from anon, authenticated;
comment on table public.pro_revoked is 'State board revoked-license lists, 2020 on. Read only through market_license_check / market_contractor_report.';

-- License check: a revoked license that is in neither license table is found by number and by name.
create or replace function public.market_license_check(q text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  s text := left(trim(regexp_replace(coalesce(q, ''), '\s+', ' ', 'g')), 80);
  e text;
  out jsonb;
begin
  if s ~ '^[0-9]{3,8}$' then
    s := regexp_replace(s, '^0+', '');
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into out from (
      select lic, name, nullif(dba, '') as dba, city, classes, status, issued, expires, wc, bonded, null::date as revoked
      from public.ca_licenses where lic = s
      union all
      select d.lic, initcap(lower(d.name)), null, d.city, d.classes, d.status, d.issued, d.expires,
             case when d.wc_type ilike '%exempt%' then 'exempt' when d.wc_type ilike '%does not have%' or d.wc_type = '' then '' else 'insured' end,
             (d.cb_co <> '' and (d.cb_cancel is null or d.cb_cancel > current_date)), null::date
      from public.ca_license_detail d
      where d.lic = s and not exists (select 1 from public.ca_licenses l where l.lic = d.lic)
      union all
      select r.lic, initcap(lower(r.name)), null, null::text, '{}'::text[], 'REVOKED', null::date, null::date, '', false, r.revoked_on
      from public.pro_revoked r
      where r.lic = s and not exists (select 1 from public.ca_licenses l where l.lic = r.lic)
        and not exists (select 1 from public.ca_license_detail d where d.lic = r.lic)) x;
    return out;
  end if;
  if length(s) < 3 or s ~ '^[0-9 -]+$' then return '[]'::jsonb; end if;
  e := lower(replace(replace(replace(s, '\', '\\'), '%', '\%'), '_', '\_'));
  select coalesce(jsonb_agg(to_jsonb(x) - 'starts' order by x.starts desc, x.issued asc nulls last), '[]'::jsonb) into out from (
    select * from (
      (select lic, name, nullif(dba, '') as dba, city, classes, status, issued, expires, wc, bonded, null::date as revoked,
             (lower(name) like e || '%') as starts
       from public.ca_licenses
       where lower(name || ' ' || coalesce(dba, '')) like '%' || e || '%'
       limit 400)
      union all
      (select d.lic, initcap(lower(d.name)), null, d.city, d.classes, d.status, d.issued, d.expires,
             case when d.wc_type ilike '%exempt%' then 'exempt' when d.wc_type ilike '%does not have%' or d.wc_type = '' then '' else 'insured' end,
             (d.cb_co <> '' and (d.cb_cancel is null or d.cb_cancel > current_date)), null::date,
             (lower(d.name) like e || '%')
       from public.ca_license_detail d
       where d.status <> 'CLEAR' and lower(d.name) like '%' || e || '%'
         and not exists (select 1 from public.ca_licenses l where l.lic = d.lic)
       limit 60)
      union all
      (select r.lic, initcap(lower(r.name)), null, null::text, '{}'::text[], 'REVOKED', null::date, null::date, '', false, r.revoked_on,
             (lower(r.name) like e || '%')
       from public.pro_revoked r
       where lower(r.name) like '%' || e || '%'
         and not exists (select 1 from public.ca_licenses l where l.lic = r.lic)
         and not exists (select 1 from public.ca_license_detail d where d.lic = r.lic)
       limit 40)) c
    order by starts desc, issued asc nulls last
    limit 8) x;
  return out;
end;
$function$;

-- Report: add the revoked listing, and answer for a revoked license that is in neither license table
-- ("gone": true). The function is patched in place so the rest of it stays exactly as it is.
do $$
declare d text := pg_get_functiondef('public.market_contractor_report(text)'::regprocedure);
        n text;
begin
  if position('pro_revoked' in d) > 0 then return; end if;
  n := replace(d, '''name'', coalesce(l.name, d.name),', '''name'', coalesce(l.name, d.name, initcap(lower(rv.name))),');
  n := replace(n, '''status'', coalesce(nullif(d.status, ''''), l.status),',
                  '''status'', coalesce(nullif(d.status, ''''), l.status, ''REVOKED''),');
  n := replace(n, '''linked'', case when d.phone',
                  '''revoked'', case when rv.lic is not null then jsonb_strip_nulls(jsonb_build_object(''on'', rv.revoked_on, ''src'', nullif(rv.src, ''''),
                  ''times'', rv.times, ''earlier'', case when cardinality(rv.earlier) > 0 then to_jsonb(rv.earlier) end, ''back'', rv.back)) end,
      ''gone'', (l.lic is null and d.lic is null),
      ''linked'', case when d.phone');
  n := replace(n, 'left join public.ca_license_detail d on d.lic = x.lic
    where l.lic is not null or d.lic is not null)',
                  'left join public.ca_license_detail d on d.lic = x.lic
    left join public.pro_revoked rv on rv.lic = x.lic
    where l.lic is not null or d.lic is not null or rv.lic is not null)');
  if length(n) - length(d) < 400 or position('rv.lic is not null)' in n) = 0 or position('''gone''' in n) = 0
     or position('initcap(lower(rv.name))' in n) = 0 or position('l.status, ''REVOKED'')' in n) = 0 then
    raise exception 'market_contractor_report: the patch did not apply';
  end if;
  execute n;
end $$;
