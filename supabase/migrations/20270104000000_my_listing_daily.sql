-- My listing > Your stats (portal/mylisting.js): the owner's own Find a Pro numbers, day by day, for the last N days
-- (California days), with the same stretch before it to compare to. Only ever answers for the signed-in owner's listing.
-- Page visits leave out robot-like ones by the same rule as the Command Center (market_stats_between): one page on a
-- desktop, from nowhere, and nothing done there that day.
create or replace function public.my_listing_daily(days int default 30)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with o as (
    select coalesce(public.bp_owner(), auth.uid()) uid, least(greatest(coalesce(days, 30), 1), 90) n, (now() at time zone 'America/Los_Angeles')::date today
  ), me as (
    select o.*, array_remove(array[(select id::text from bp_directory where user_id = o.uid limit 1),
      (select 'ca:' || lic from ca_licenses where user_id = o.uid limit 1)], null) ids,
      (select (min(at) at time zone 'America/Los_Angeles')::date from market_events) since
    from o
  ), ev as (
    select (m.at at time zone 'America/Los_Angeles')::date d, m.kind
    from me join market_events m on m.at > now() - make_interval(days => 2 * me.n + 1) and m.vid not like 'test%'
      and ((m.kind in ('profile_view','call_click','website_click') and m.pro = any(me.ids)) or (m.kind = 'search' and m.pros && me.ids))
    where not (m.kind = 'profile_view' and m.dev = 'desktop' and coalesce(m.src, nullif(m.ref, '')) is null
      and not exists (select 1 from market_events x where x.vid = m.vid and x.at between m.at - interval '1 day' and m.at + interval '1 day'
        and (x.at at time zone 'America/Los_Angeles')::date = (m.at at time zone 'America/Los_Angeles')::date
        and (x.page is distinct from m.page or x.kind not in ('visit','page_view','profile_view','city_view') or coalesce(x.src, nullif(x.ref, '')) is not null)))
  ), dd as (
    select g::date d from me, generate_series(me.today - (me.n - 1), me.today, interval '1 day') g
  ), day as (
    select dd.d, count(ev.kind) filter (where kind = 'search') s, count(ev.kind) filter (where kind = 'profile_view') v,
      count(ev.kind) filter (where kind = 'call_click') c, count(ev.kind) filter (where kind = 'website_click') w
    from dd left join ev on ev.d = dd.d group by dd.d
  )
  select jsonb_build_object('days', me.n, 'since', me.since, 'from', me.today - (me.n - 1),
    'shown', (select jsonb_agg(s order by d) from day), 'views', (select jsonb_agg(v order by d) from day),
    'calls', (select jsonb_agg(c order by d) from day), 'website', (select jsonb_agg(w order by d) from day),
    'prev', case when me.since <= me.today - (2 * me.n - 1) then (select jsonb_build_object('shown', count(*) filter (where kind = 'search'),
      'views', count(*) filter (where kind = 'profile_view'), 'calls', count(*) filter (where kind = 'call_click'), 'website', count(*) filter (where kind = 'website_click'))
      from ev where ev.d between me.today - (2 * me.n - 1) and me.today - me.n) end)
  from me
$$;
revoke all on function public.my_listing_daily(int) from public, anon;
grant execute on function public.my_listing_daily(int) to authenticated;
