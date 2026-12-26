-- Data for the public contractor pages (tools/build-pros.py) and the 150-city trade pages (tools/build-pages.py).
-- Public-record facts only, no street addresses. Nobody outside can call these: grant to anon for the minute it takes
-- to pull the data, then revoke (all three were revoked again after the 2026-12-26 pull).
create or replace function public.pro_page_rows(p_after text default '', p_lim int default 1500)
returns jsonb language sql stable security definer set search_path to 'public' set statement_timeout to '60s' as $$
  select coalesce(jsonb_agg(to_jsonb(z) order by z.lic), '[]'::jsonb) from (
    select l.lic, l.name, nullif(l.dba,'') dba, l.city, left(l.zip,5) zip, l.phone, l.classes cls, l.issued iss, l.expires exp,
      case when d.wc_type ilike '%exempt%' then 'x' when d.wc_type ilike '%does not have%' or coalesce(d.wc_type,'')='' then '' else 'i' end wc,
      nullif(d.wc_co,'') wco, nullif(d.cb_co,'') bco, d.cb_amount bamt, d.btype bt, d.loaded_at::date asof,
      f.permits p, f.homes h, f.recent r, f.first_on f1, f.last_on l1, f.done dn, f.judged jd, f.src,
      (select e.data from pro_extra e where e.lic=l.lic and e.kind='act') act,
      (select jsonb_build_object('n', sum((e.data->>'n')::int), 'ok', sum((e.data->>'ok')::int), 'l', max(e.data->>'last_on')) from pro_extra e where e.lic=l.lic and e.kind like 'insp%') ins
    from ca_licenses l join ca_license_detail d using(lic)
      join lateral (select sum(permits)::int permits, sum(homes)::int homes, sum(recent)::int recent, min(first_on) first_on, max(last_on) last_on, sum(done)::int done, sum(judged)::int judged, array_agg(src) src from pro_permits q where q.lic=l.lic) f on f.permits >= 10 and f.last_on >= date '2021-01-01'
    where l.lic > p_after and l.lic in (select lic from pro_permits)
      and l.status='CLEAR' and l.expires > current_date + 30 and coalesce(d.db_co,'')='' and coalesce(d.db_reason,'')='' and d.db_required is null
      and d.pend_susp is null and d.pend_class is null and coalesce(d.status2,'')='' and d.cb_co<>'' and d.cb_cancel is null
      and not exists (select 1 from pro_flags g where g.lic=l.lic) and not exists (select 1 from pro_revoked r where r.lic=l.lic)
      and (d.btype <> 'Sole Owner' or coalesce(nullif(l.dba,''),l.name) ~* '(construct|roof|plumb|electric|build|company|\mco\M|service|heating|\mair\M|hvac|paint|landsc|concrete|floor|remodel|solar|pool|\mtree|fence|design|enterprise|contract|develop|glass|window|door|\mtile|mason|insulat|home|improve|renovat|restor|systems|energy|cooling|refrig|drywall|excavat|grading|\msign|steel|weld)')
    order by l.lic limit least(p_lim, 3000)) z
$$;

create or replace function public.ca_city_pages_n(trades jsonb, lim int, off int default 0)
returns jsonb language sql stable security definer set search_path to 'public' set statement_timeout to '60s' as $$
  with live as (select * from ca_licenses where status in ('CLEAR','ACTIVE') and expires >= current_date and user_id is null),
  cities as (select upper(city) c from live where city is not null and city <> '' group by 1 order by count(*) desc, 1 limit lim offset off),
  t as (select key slug, array(select jsonb_array_elements_text(value)) cls from jsonb_each(trades)),
  hits as (select t.slug, c.c, l.lic, l.name, l.zip, l.phone, l.issued, l.expires, l.wc, l.bonded, l.classes,
      row_number() over (partition by t.slug, c.c order by l.issued asc nulls last, l.lic) rn, count(*) over (partition by t.slug, c.c) n
    from t join live l on l.classes && t.cls join cities c on upper(l.city) = c.c)
  select jsonb_build_object('cities', (select jsonb_agg(c) from cities), 'pages', coalesce(jsonb_agg(jsonb_build_object('t', slug, 'c', c, 'n', n, 'rows', rows)), '[]'::jsonb))
  from (select slug, c, max(n) n, jsonb_agg(jsonb_build_array(lic, name, left(zip, 5), phone, extract(year from issued)::int, wc = 'insured', bonded, extract(year from expires)::int, classes) order by rn) rows
    from hits where rn <= 10 group by slug, c) z
$$;

create or replace function public.zip_city_list() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_object_agg(z, c) from (select distinct on (z) z, c from (select left(zip,5) z, upper(city) c, count(*) n from ca_licenses where zip ~ '^9[0-6]' group by 1,2) q where n>=3 order by z, n desc) w
$$;

revoke all on function public.pro_page_rows(text,int) from public, anon, authenticated;
revoke all on function public.ca_city_pages_n(jsonb,int,int) from public, anon, authenticated;
revoke all on function public.zip_city_list() from public, anon, authenticated;
