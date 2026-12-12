-- Website traffic and conversions (builderpro-os.com, the homeowner search site, site/market.html, and the
-- city pages under /ca/). One row per thing a visitor does: a visit, a search, opening a pro, tapping their
-- phone number, sending a quote request, saving, sharing, a contractor tapping "Get your free listing".
--
-- No IPs, no cookies, no names or phone numbers: a random visitor id kept in the browser (vid), a random id
-- per visit (sid), the page, the search words and place they typed, and which listing (pro: a BuilderPro
-- listing uuid or "ca:<license>"). Searches keep the listings that were shown (pros), so a contractor can see
-- how often they came up.
--
-- Writes: only through market_track(jsonb), which anyone may call (the website is anonymous); it clamps every
-- field, takes only known kinds and at most 20 events per call, and stops taking events from a visit that
-- sends more than 120 in 10 minutes. Reads: the Command Center (cc-traffic, service role) and each contractor's
-- own numbers through my_listing_stats().

create table if not exists public.market_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  vid text not null,
  sid text not null,
  kind text not null,
  page text,
  pro text,
  q text,
  near text,
  n int,
  pros text[],
  src text,
  ref text,
  dev text,
  constraint market_events_kind check (kind in ('visit','search','result_click','profile_view','call_click','website_click',
    'license_click','quote_open','quote_sent','save','share','pro_cta','pro_signup_click','city_view','map_pin','filter','more'))
);
create index if not exists market_events_at on public.market_events (at desc);
create index if not exists market_events_pro on public.market_events (pro, at desc) where pro is not null;
create index if not exists market_events_sid on public.market_events (sid, at desc);
create index if not exists market_events_pros on public.market_events using gin (pros) where kind = 'search';

alter table public.market_events enable row level security;
revoke all on public.market_events from public, anon, authenticated;

create or replace function public.market_track(e jsonb)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  x jsonb; k int := 0; s text; v text;
  kinds text[] := array['visit','search','result_click','profile_view','call_click','website_click','license_click','quote_open',
    'quote_sent','save','share','pro_cta','pro_signup_click','city_view','map_pin','filter','more'];
  c text := '[^A-Za-z0-9_-]';
begin
  if jsonb_typeof(e) <> 'object' then return 0; end if;
  s := left(regexp_replace(coalesce(e->>'s',''), c, '', 'g'), 40);
  v := left(regexp_replace(coalesce(e->>'v',''), c, '', 'g'), 40);
  if length(s) < 8 or length(v) < 8 or jsonb_typeof(e->'e') <> 'array' then return 0; end if;
  if (select count(*) from market_events where sid = s and at > now() - interval '10 minutes') > 120 then return 0; end if;
  for x in select * from jsonb_array_elements(e->'e') limit 20 loop
    continue when jsonb_typeof(x) <> 'object' or not coalesce((x->>'k') = any(kinds), false);
    insert into market_events (vid, sid, kind, page, pro, q, near, n, pros, src, ref, dev)
    values (v, s, x->>'k',
      nullif(left(x->>'p', 200), ''),
      nullif(left(regexp_replace(coalesce(x->>'pro',''), '[^A-Za-z0-9:_-]', '', 'g'), 60), ''),
      nullif(left(lower(btrim(x->>'q')), 80), ''),
      nullif(left(btrim(x->>'near'), 80), ''),
      case when (x->>'n') ~ '^\d{1,5}$' then (x->>'n')::int end,
      case when jsonb_typeof(x->'pros') = 'array' then
        (select array_agg(left(regexp_replace(t, '[^A-Za-z0-9:_-]', '', 'g'), 60)) from (select jsonb_array_elements_text(x->'pros') t limit 50) z)
      end,
      nullif(left(regexp_replace(coalesce(e->>'src',''), '[^A-Za-z0-9._-]', '', 'g'), 40), ''),
      nullif(left(regexp_replace(coalesce(e->>'ref',''), '[^A-Za-z0-9.-]', '', 'g'), 80), ''),
      case when e->>'d' in ('phone','tablet','desktop') then e->>'d' end);
    k := k + 1;
  end loop;
  return k;
end $$;
revoke all on function public.market_track(jsonb) from public;
grant execute on function public.market_track(jsonb) to anon, authenticated;

-- A contractor's own numbers on the website for the last N days (their Find a Pro listing, and their
-- California license when their account is connected to it): times shown in searches, profile views,
-- phone taps, website taps, quote requests, saves. Team members see their owner's numbers (bp_owner).
-- Shown in Settings > Find a Pro listing (portal/lstprev.js).
create or replace function public.my_listing_stats(days int default 30)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select array_remove(array[(select id::text from bp_directory where user_id = coalesce(public.bp_owner(), auth.uid()) limit 1),
      (select 'ca:' || lic from ca_licenses where user_id = coalesce(public.bp_owner(), auth.uid()) limit 1)], null) ids
  ), ev as (
    select m.* from market_events m, me
    where m.at > now() - make_interval(days => least(greatest(coalesce(days, 30), 1), 365))
      and (m.pro = any(me.ids) or (m.kind = 'search' and m.pros && me.ids))
  )
  select jsonb_build_object(
    'days', least(greatest(coalesce(days, 30), 1), 365),
    'shown', count(*) filter (where kind = 'search'),
    'views', count(*) filter (where kind = 'profile_view'),
    'calls', count(*) filter (where kind = 'call_click'),
    'website', count(*) filter (where kind = 'website_click'),
    'quotes', count(*) filter (where kind = 'quote_sent'),
    'saves', count(*) filter (where kind = 'save'))
  from ev
$$;
revoke all on function public.my_listing_stats(int) from public, anon;
grant execute on function public.my_listing_stats(int) to authenticated;

-- Command Center > Website (cc-traffic, service role only): traffic and conversions on builderpro-os.com for the
-- last N days. Test visits (vid starting "test") are left out.
create or replace function public.market_stats(days int default 30)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with ev as (
    select * from market_events
    where at > now() - make_interval(days => least(greatest(coalesce(days, 30), 1), 365)) and vid not like 'test%'
  ), k as (
    select jsonb_object_agg(kind, n) o from (select kind, count(*) n from ev group by kind) z
  ), daily as (
    select coalesce(jsonb_agg(jsonb_build_array(d, v, s, pv, c, q) order by d), '[]'::jsonb) o from (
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
    'days', least(greatest(coalesce(days, 30), 1), 365),
    'visitors', (select count(distinct vid) from ev),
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
$$;
revoke all on function public.market_stats(int) from public, anon, authenticated;
