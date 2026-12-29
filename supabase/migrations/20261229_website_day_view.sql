-- The Command Center's Website page, one day at a time (2026-12-29). The counting moved out of market_stats into
-- market_stats_between, so the 7/30/90-day page and the day view always count the same way. Days are California days.
create or replace function public.market_stats_between(t0 timestamptz, t1 timestamptz)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  with ev as (
    select * from market_events where at >= t0 and at < t1 and vid not like 'test%'
  ), bots as (
    -- one page on a desktop, from nowhere, and nothing done there: how the robots that look like browsers behave
    select (at at time zone 'America/Los_Angeles')::date d, vid from ev group by 1, 2
    having count(distinct page) <= 1 and max(dev) = 'desktop' and not bool_or(kind not in ('visit','page_view','profile_view','city_view'))
      and max(coalesce(src, nullif(ref, ''))) is null
  ), k as (
    select jsonb_object_agg(kind, n) o from (select kind, count(*) n from ev group by kind) z
  ), daily as (
    select coalesce(jsonb_agg(jsonb_build_array(d, v, s, pv, c, q, v - coalesce((select count(*) from bots where bots.d = z.d), 0)) order by d), '[]'::jsonb) o from (
      select (at at time zone 'America/Los_Angeles')::date d, count(distinct vid) v, count(*) filter (where kind = 'search') s,
        count(*) filter (where kind = 'profile_view') pv, count(*) filter (where kind in ('call_click','website_click')) c, count(*) filter (where kind = 'quote_sent') q
      from ev group by 1) z
  ), visits as (
    select sid, bool_or(kind = 'search') s, bool_or(kind in ('profile_view','city_view')) v, bool_or(kind in ('call_click','website_click','quote_sent')) c,
      max(coalesce(src, nullif(ref, ''), 'direct')) src, max(dev) dev
    from ev group by sid
  ), pros as (
    select pro, count(*) filter (where kind = 'profile_view') views, count(*) filter (where kind = 'call_click') calls,
      count(*) filter (where kind = 'website_click') web, count(*) filter (where kind = 'quote_sent') quotes, count(*) filter (where kind = 'save') saves
    from ev where pro is not null and pro <> '' group by pro
    order by count(*) filter (where kind in ('call_click','quote_sent')) desc, count(*) filter (where kind = 'profile_view') desc limit 15
  )
  select jsonb_build_object(
    'visitors', (select count(distinct vid) from ev),
    'people', (select count(distinct vid) from ev where not exists (select 1 from bots where bots.vid = ev.vid and bots.d = (ev.at at time zone 'America/Los_Angeles')::date)),
    'visits', (select count(*) from visits),
    'kinds', coalesce((select o from k), '{}'::jsonb),
    'funnel', (select jsonb_build_array(count(*), count(*) filter (where s or v), count(*) filter (where v), count(*) filter (where c)) from visits),
    'daily', (select o from daily),
    'searches', coalesce((select jsonb_agg(jsonb_build_array(q, n, avg_n) order by n desc) from (select q, count(*) n, round(avg(n))::int avg_n from ev where kind = 'search' and q is not null group by q order by 2 desc limit 15) z), '[]'::jsonb),
    'places', coalesce((select jsonb_agg(jsonb_build_array(near, n) order by n desc) from (select initcap(lower(near)) near, count(*) n from ev where kind = 'search' and near is not null group by 1 order by 2 desc limit 15) z), '[]'::jsonb),
    'empty', coalesce((select jsonb_agg(jsonb_build_array(q, near, n) order by n desc) from (select q, near, count(*) n from ev where kind = 'search' and n = 0 group by 1, 2 order by 3 desc limit 10) z), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(jsonb_build_array(src, n, c) order by n desc) from (select src, count(*) n, count(*) filter (where c) c from visits group by src order by 2 desc limit 12) z), '[]'::jsonb),
    'devices', coalesce((select jsonb_object_agg(coalesce(dev, '?'), n) from (select dev, count(*) n from visits group by dev) z), '{}'::jsonb),
    'pages', coalesce((select jsonb_agg(jsonb_build_array(page, n) order by n desc) from (select page, count(*) n from ev where kind = 'city_view' group by page order by 2 desc limit 12) z), '[]'::jsonb),
    'pros', coalesce((select jsonb_agg(jsonb_build_array(p.pro,
        coalesce((select d.name from bp_directory d where d.id::text = p.pro), (select initcap(lower(l.name)) from ca_licenses l where 'ca:' || l.lic = p.pro), p.pro),
        p.views, p.calls, p.web, p.quotes, p.saves)) from pros p), '[]'::jsonb)
  )
$function$;
revoke execute on function public.market_stats_between(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.market_stats_between(timestamptz, timestamptz) to service_role;

create or replace function public.market_stats(days integer default 30)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select jsonb_build_object('days', least(greatest(coalesce(days, 30), 1), 365))
    || market_stats_between(now() - make_interval(days => least(greatest(coalesce(days, 30), 1), 365)), 'infinity'::timestamptz)
$function$;

-- one California day: the same numbers, plus people by hour, the day before to compare with, and the first day counted
create or replace function public.market_day(d date)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  with b as (
    select (d::timestamp at time zone 'America/Los_Angeles') t0, ((d + 1)::timestamp at time zone 'America/Los_Angeles') t1,
      ((d - 1)::timestamp at time zone 'America/Los_Angeles') p0
  )
  select market_stats_between(b.t0, b.t1) || jsonb_build_object('day', d,
    'today', (now() at time zone 'America/Los_Angeles')::date,
    'since', (select (min(at) at time zone 'America/Los_Angeles')::date from market_events where vid not like 'test%'),
    'hours', coalesce((select jsonb_agg(jsonb_build_array(h, v) order by h) from (select extract(hour from at at time zone 'America/Los_Angeles')::int h, count(distinct vid) v
      from market_events where at >= b.t0 and at < b.t1 and vid not like 'test%' group by 1) z), '[]'::jsonb),
    'before', (select jsonb_build_object('visitors', count(distinct vid), 'search', count(*) filter (where kind = 'search'), 'profile_view', count(*) filter (where kind = 'profile_view'),
      'call_click', count(*) filter (where kind = 'call_click')) from market_events where at >= b.p0 and at < b.t0 and vid not like 'test%'))
  from b
$function$;
revoke execute on function public.market_day(date) from public, anon, authenticated;
grant execute on function public.market_day(date) to service_role;
