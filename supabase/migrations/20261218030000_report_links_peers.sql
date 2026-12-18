-- Contractor report: two more facts from the state license file (2026-12-18).
--
-- 1. linked: other licenses that list the same phone number as this one (the state's own file), with
--    whether each is in good standing. Only when 1 to 5 others share it: a number on many licenses is
--    an answering service or an agent, not a link between businesses. No score effect; the report
--    shows it as something to ask about.
-- 2. peers: for each class on the license, how many licenses in good standing hold that class and how
--    many of them were issued in a later year, so the report can say "licensed longer than 8 in 10
--    roofing contractors". Counts come from ca_class_stats, rebuilt by ca_class_stats_refresh() after
--    each load of the state file.

-- a plain index on every row: the lookup compares two columns, so a partial index (the first try, still
-- in the database as ca_license_detail_phone) is never picked and each report took 6 seconds
create index if not exists ca_license_detail_phone_all on public.ca_license_detail (phone);

create table if not exists public.ca_class_stats (
  cls        text primary key,
  n          int not null,
  years      jsonb not null,               -- {"1994": 212, ...}: licenses in good standing by issue year
  updated_at timestamptz not null default now()
);
alter table public.ca_class_stats enable row level security;
revoke all on public.ca_class_stats from public, anon, authenticated;
grant select, insert, update on public.ca_class_stats to service_role;

create or replace function public.ca_class_stats_refresh() returns int
language plpgsql security definer set search_path to 'public' as $$
declare k int;
begin
  insert into public.ca_class_stats as s (cls, n, years, updated_at)
  select q.c, sum(q.k)::int, jsonb_object_agg(q.y::text, q.k), now()
    from (select c, extract(year from d.issued)::int as y, count(*) as k
            from public.ca_license_detail d, unnest(d.classes) c
           where d.status = 'CLEAR' and d.issued is not null
           group by 1, 2) q
   group by q.c
  on conflict (cls) do update set n = excluded.n, years = excluded.years, updated_at = now();
  get diagnostics k = row_count;
  return k;
end $$;
revoke execute on function public.ca_class_stats_refresh() from public, anon, authenticated;
select public.ca_class_stats_refresh();

create or replace function public.market_contractor_report(p_lic text)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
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
                from public.pro_facts f where f.lic = x.lic and f.permits > 0),
      'linked', case when d.phone ~ '\d{7}' then (
                  select case when count(*) between 1 and 5 then
                           jsonb_agg(jsonb_strip_nulls(jsonb_build_object('lic', o.lic, 'name', o.name, 'city', o.city,
                             'off', o.status <> 'CLEAR', 'issued', o.issued, 'btype', nullif(o.btype, ''))) order by o.issued nulls last, o.lic) end
                    from public.ca_license_detail o where o.phone = d.phone and o.lic <> d.lic) end,
      'peers', case when coalesce(l.issued, d.issued) is not null then (
                  select jsonb_agg(jsonb_build_object('cls', s.cls, 'n', s.n,
                           'newer', (select coalesce(sum(e.value::int), 0) from jsonb_each_text(s.years) e
                                      where e.key::int > extract(year from coalesce(l.issued, d.issued))::int)) order by s.n)
                    from public.ca_class_stats s where s.cls = any(coalesce(l.classes, d.classes))) end)
    from (select p_lic as lic) x
    left join public.ca_licenses l on l.lic = x.lic
    left join public.ca_license_detail d on d.lic = x.lic
    where l.lic is not null or d.lic is not null) end;
$function$;
