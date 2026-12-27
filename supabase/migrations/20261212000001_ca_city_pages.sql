-- Data for the website's city pages (/ca/<trade>/<city>/, tools/build-pages.py): for each trade and the 40 California
-- cities with the most licensed contractors, how many active licenses there are and the 10 longest licensed.
-- Public license facts only (no street addresses). Not callable by the public: to refresh data/ca-city-pages.json,
-- grant execute to anon, run the curl in tools/build-pages.py's header, then revoke it again.
create or replace function public.ca_city_pages(trades jsonb)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with live as (
    select * from ca_licenses where status in ('CLEAR','ACTIVE') and expires >= current_date and user_id is null
  ), cities as (
    select upper(city) c from live where city is not null and city <> '' group by 1 order by count(*) desc limit 40
  ), t as (
    select key slug, array(select jsonb_array_elements_text(value)) cls from jsonb_each(trades)
  ), hits as (
    select t.slug, c.c, l.lic, l.name, l.zip, l.phone, l.issued, l.expires, l.wc, l.bonded, l.classes,
      row_number() over (partition by t.slug, c.c order by l.issued asc nulls last, l.lic) rn,
      count(*) over (partition by t.slug, c.c) n
    from t join live l on l.classes && t.cls join cities c on upper(l.city) = c.c
  )
  select jsonb_build_object('cities', (select jsonb_agg(c) from cities), 'pages', coalesce(jsonb_agg(jsonb_build_object('t', slug, 'c', c, 'n', n, 'rows', rows)), '[]'::jsonb))
  from (
    select slug, c, max(n) n, jsonb_agg(jsonb_build_array(lic, name, left(zip, 5), phone, extract(year from issued)::int, wc = 'insured', bonded, extract(year from expires)::int, classes) order by rn) rows
    from hits where rn <= 10 group by slug, c
  ) z
$$;
revoke all on function public.ca_city_pages(jsonb) from public, anon, authenticated;
