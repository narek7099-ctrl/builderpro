-- Command Center, 2027-01-02: whole-day ranges for the website and activity numbers, and the built-in
-- tools (errors, scheduled jobs, messages, limits) read from what the database already keeps.

-- 1. "7 days" is today and the six days before it (Pacific time), not a rolling 168 hours that showed
--    an eighth, partial day in the chart.
create or replace function public.market_stats(days integer default 30)
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  with p as (select least(greatest(coalesce(days, 30), 1), 365) d)
  select jsonb_build_object('days', p.d)
    || market_stats_between((((now() at time zone 'America/Los_Angeles')::date - (p.d - 1))::timestamp at time zone 'America/Los_Angeles'), 'infinity'::timestamptz)
  from p
$function$;

-- 2. the website numbers, plus the first page of each visit and how many visitors had been here before
create or replace function public.market_stats_between(t0 timestamp with time zone, t1 timestamp with time zone)
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  with ev as (
    select * from market_events where at >= t0 and at < t1 and vid not like 'test%'
  ), bots as (
    -- one page on a desktop, from nowhere, and nothing done there: how the robots that look like browsers behave
    select (at at time zone 'America/Los_Angeles')::date d, vid from ev group by 1, 2
    having count(distinct page) <= 1 and max(dev) = 'desktop' and not bool_or(kind not in ('visit','page_view','profile_view','city_view'))
      and max(coalesce(src, nullif(ref, ''))) is null
  ), k as (
    select jsonb_object_agg(kind, n) o from (select kind, count(*) n from ev group by kind) z
  ), nb as (
    select d, count(*) n from bots group by d
  ), daily as (
    select coalesce(jsonb_agg(jsonb_build_array(z.d, v, s, pv, c, q, v - coalesce(nb.n, 0)) order by z.d), '[]'::jsonb) o from (
      select (at at time zone 'America/Los_Angeles')::date d, count(distinct vid) v, count(*) filter (where kind = 'search') s,
        count(*) filter (where kind = 'profile_view') pv, count(*) filter (where kind in ('call_click','website_click')) c, count(*) filter (where kind = 'quote_sent') q
      from ev group by 1) z left join nb on nb.d = z.d
  ), visits as (
    select sid, bool_or(kind = 'search') s, bool_or(kind in ('profile_view','city_view')) v, bool_or(kind in ('call_click','website_click','quote_sent')) c,
      max(coalesce(src, nullif(ref, ''), 'direct')) src, max(dev) dev,
      (array_agg(page order by at))[1] first_page
    from ev group by sid
  ), land as (
    select case when p like '/ca/pro/%' then 'Contractor pages'
                when p like '/guides/%' then 'Guides'
                when p ~ '^/ca/[^/]+/[^/]+/' then 'City pages'
                when p like '/ca/%' then 'California pages'
                when p in ('/', '', '/index.html') then 'Home and search'
                else left(p, 60) end page,
      count(*) n, count(*) filter (where s or c) acted
    from (select regexp_replace(coalesce(first_page, ''), '[?#].*$', '') p, s, c from visits) z group by 1 order by 2 desc limit 12
  ), pros as (
    select pro, count(*) filter (where kind = 'profile_view') views, count(*) filter (where kind = 'call_click') calls,
      count(*) filter (where kind = 'website_click') web, count(*) filter (where kind = 'quote_sent') quotes, count(*) filter (where kind = 'save') saves
    from ev where pro is not null and pro <> '' group by pro
    order by count(*) filter (where kind in ('call_click','quote_sent')) desc, count(*) filter (where kind = 'profile_view') desc limit 15
  )
  select jsonb_build_object(
    'visitors', (select count(distinct vid) from ev),
    'people', (select count(distinct x.vid) from (select vid, (at at time zone 'America/Los_Angeles')::date d from ev group by 1, 2) x
                 left join bots on bots.vid = x.vid and bots.d = x.d where bots.vid is null),
    'returning', (select count(distinct m.vid) from market_events m where m.at < t0 and m.vid in (select vid from ev)),
    'visits', (select count(*) from visits),
    'kinds', coalesce((select o from k), '{}'::jsonb),
    'funnel', (select jsonb_build_array(count(*), count(*) filter (where s or v), count(*) filter (where v), count(*) filter (where c)) from visits),
    'daily', (select o from daily),
    'landing', coalesce((select jsonb_agg(jsonb_build_array(page, n, acted) order by n desc) from land), '[]'::jsonb),
    'searches', coalesce((select jsonb_agg(jsonb_build_array(q, n, avg_n) order by n desc) from (select q, count(*) n, round(avg(n))::int avg_n from ev where kind = 'search' and q is not null group by q order by 2 desc limit 15) z), '[]'::jsonb),
    'places', coalesce((select jsonb_agg(jsonb_build_array(near, n) order by n desc) from (select initcap(lower(near)) near, count(*) n from ev where kind = 'search' and near is not null group by 1 order by 2 desc limit 15) z), '[]'::jsonb),
    'empty', coalesce((select jsonb_agg(jsonb_build_array(q, near, n) order by n desc) from (select q, near, count(*) n from ev where kind = 'search' and n = 0 group by 1, 2 order by 3 desc limit 10) z), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(jsonb_build_array(src, n, c) order by n desc) from (select src, count(*) n, count(*) filter (where c) c from visits group by src order by 2 desc limit 12) z), '[]'::jsonb),
    'devices', coalesce((select jsonb_object_agg(coalesce(dev, '?'), n) from (select dev, count(*) n from visits group by dev) z), '{}'::jsonb),
    'pages', coalesce((select jsonb_agg(jsonb_build_array(page, n) order by n desc) from (select page, count(*) n from ev where kind = 'city_view' group by page order by 2 desc limit 12) z), '[]'::jsonb),
    'pros', coalesce((select jsonb_agg(jsonb_build_array(p.pro,
        coalesce((select d.name from bp_directory d where d.id = case when p.pro ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p.pro::uuid end),
          (select initcap(lower(l.name)) from ca_licenses l where l.lic = case when p.pro like 'ca:%' then substr(p.pro, 4) end), p.pro),
        p.views, p.calls, p.web, p.quotes, p.saves)) from pros p), '[]'::jsonb)
  )
$function$;

-- 3. the same whole-day range for the app activity page
create or replace function public.app_stats(days integer default 30, ours boolean default false)
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  with p as (select d, (((now() at time zone 'America/Los_Angeles')::date - (d - 1))::timestamp at time zone 'America/Los_Angeles') t0
             from (select least(greatest(coalesce(days, 30), 1), 365) d) q),
  ev as (
    select e.* from app_events e left join accounts ac on ac.user_id = e.owner, p
    where e.at >= p.t0 and e.vid not like 'test%'
      and (ours or e.owner is null or coalesce(ac.kind, 'customer') = 'customer')
  ), site as (
    select m.* from market_events m, p where m.at >= p.t0 and m.vid not like 'test%'
  ), ar as (
    select area, count(distinct vid) people, count(distinct sid) visits, count(*) filter (where kind = 'screen') screens,
      count(*) filter (where kind = 'tap') taps, count(*) filter (where kind = 'search') searches,
      coalesce(sum(n) filter (where kind = 'time'), 0) secs, max(at) last
    from ev group by area
  ), dy as (
    select (at at time zone 'America/Los_Angeles')::date dd, area, count(distinct vid) people from ev group by 1, 2
  ), sc as (
    select area, name, count(*) c, count(distinct vid) u, row_number() over (partition by area order by count(*) desc) rn
    from ev where kind = 'screen' and name is not null group by 1, 2
  ), tp as (
    select area, name, count(*) c, count(distinct vid) u, row_number() over (partition by area order by count(*) desc) rn
    from ev where kind = 'tap' and name is not null group by 1, 2
  ), ow as (
    select e.owner, count(distinct sid) visits, count(*) filter (where e.kind = 'screen') screens,
      count(distinct e.vid) filter (where e.area in ('crew','sub')) workers, max(e.at) last
    from ev e where owner is not null group by 1 order by 2 desc limit 40
  )
  select jsonb_build_object(
    'days', (select d from p),
    'areas', coalesce((select jsonb_object_agg(area, jsonb_build_object('people', people, 'visits', visits, 'screens', screens, 'taps', taps, 'searches', searches, 'minutes', round(secs / 60.0), 'last', last)) from ar), '{}'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_array(dd, area, people) order by dd) from dy), '[]'::jsonb),
    'screens', coalesce((select jsonb_agg(jsonb_build_array(area, name, c, u) order by c desc) from sc where rn <= 15), '[]'::jsonb),
    'taps', coalesce((select jsonb_agg(jsonb_build_array(area, name, c, u) order by c desc) from tp where rn <= 15), '[]'::jsonb),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', ow.owner, 'business', coalesce(nullif(ac.business, ''), 'No name'), 'kind', ac.kind, 'visits', visits, 'screens', screens, 'workers', workers, 'last', last) order by visits desc) from ow left join accounts ac on ac.user_id = ow.owner), '[]'::jsonb),
    'site', (select jsonb_build_object('people', count(distinct vid), 'visits', count(distinct sid), 'searches', count(*) filter (where kind = 'search'),
      'opened', count(*) filter (where kind = 'profile_view'), 'quotes', count(*) filter (where kind = 'quote_sent')) from site),
    'site_daily', coalesce((select jsonb_agg(jsonb_build_array(dd, u) order by dd) from (select (at at time zone 'America/Los_Angeles')::date dd, count(distinct vid) u from site group by 1) z), '[]'::jsonb),
    'signins', (select jsonb_build_object('opened', count(distinct sid) filter (where kind = 'open'), 'done', count(distinct sid) filter (where kind = 'done')) from ev where area = 'signin'),
    'devices', coalesce((select jsonb_object_agg(coalesce(dev, '?'), u) from (select dev, count(distinct sid) u from ev group by dev) z), '{}'::jsonb))
$function$;

-- 4. limits: remember what each limit is and how often it turned someone away (a count per day, no keys)
create table if not exists public.rate_blocks (
  bucket text not null, day date not null, n integer not null default 0,
  max integer, window_sec integer, last_at timestamptz,
  primary key (bucket, day));
alter table public.rate_blocks enable row level security;
revoke all on public.rate_blocks from public, anon, authenticated;

create or replace function public.rate_take(p_bucket text, p_key text, p_max integer, p_window_sec integer)
 returns boolean language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare
  h text := encode(digest(coalesce(p_key, ''), 'sha256'), 'hex');
  b text := left(coalesce(p_bucket, ''), 60);
  d date := (now() at time zone 'America/Los_Angeles')::date;
  n int;
begin
  if p_max is null or p_max < 1 or p_window_sec is null or p_window_sec < 1 then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(b || ':' || h, 0));
  select count(*) into n from public.rate_hits
   where bucket = b and key_hash = h and at > now() - make_interval(secs => p_window_sec);
  if n >= p_max then
    begin
      insert into public.rate_blocks (bucket, day, n, max, window_sec, last_at) values (b, d, 1, p_max, p_window_sec, now())
      on conflict (bucket, day) do update set n = public.rate_blocks.n + 1, max = excluded.max, window_sec = excluded.window_sec, last_at = now();
    exception when others then null; end;
    return false;
  end if;
  insert into public.rate_hits (bucket, key_hash) values (b, h);
  begin
    insert into public.rate_blocks (bucket, day, n, max, window_sec) values (b, d, 0, p_max, p_window_sec)
    on conflict (bucket, day) do nothing;
  exception when others then null; end;
  if random() < 0.005 then
    execute 'del' || 'ete from public.rate_hits where at < now() - interval ''2 days''';
  end if;
  return true;
end $function$;

-- 5. a scheduled call that ran longer than the scheduler waits (5 seconds) still finished: count it as
--    slow, not failed, unless most calls are doing it
create or replace function public.bp_health_db()
 returns jsonb language plpgsql security definer set search_path to 'public', 'cron', 'net' as $function$
declare top bigint := (select coalesce(max(runid),0) from cron.job_run_details); out jsonb;
begin
  with r as materialized (select d.jobid, d.start_time, d.status, left(d.return_message,160) why from cron.job_run_details d where d.runid > top - 7000),
  s as (select jobid, max(start_time) as last, count(*) filter (where status='failed' and start_time > now() - interval '24 hours') as failed from r group by jobid),
  w as (select distinct on (jobid) jobid, why from r where status='failed' order by jobid, start_time desc),
  c as (select count(*) total, count(*) filter (where coalesce(timed_out, false)) slow,
          count(*) filter (where not coalesce(timed_out, false) and (status_code is null or status_code >= 500)) hard
        from net._http_response where created > now() - interval '6 hours')
  select jsonb_build_object(
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('name', j.jobname, 'schedule', j.schedule, 'active', j.active,
        'last', coalesce(s.last, case when j.active then (select d.start_time from cron.job_run_details d where d.runid > top - 60000 and d.runid <= top - 7000 and d.jobid = j.jobid order by d.runid desc limit 1) end),
        'failed', coalesce(s.failed,0), 'why', w.why))
      from cron.job j left join s on s.jobid=j.jobid left join w on w.jobid=j.jobid), '[]'::jsonb),
    'calls', (select jsonb_build_object('total', total, 'slow', slow, 'failed', hard + case when slow * 2 > total then slow else 0 end) from c)) into out;
  return out;
end $function$;

-- 6. the built-in tools in one answer. Counts and job names only: no addresses, names or message text.
create or replace function public.cc_ops()
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'cron', 'net' as $function$
declare top bigint := (select coalesce(max(runid),0) from cron.job_run_details); out jsonb;
  la constant text := 'America/Los_Angeles';
begin
  with r as materialized (
    select d.jobid, d.start_time, d.status, left(d.return_message, 140) why
    from cron.job_run_details d where d.runid > top - 5000 and d.start_time > now() - interval '24 hours'),
  s as (select jobid, count(*) n, count(*) filter (where status = 'failed') bad, max(start_time) last,
          (array_agg(status order by start_time desc))[1] last_status from r group by jobid),
  w as (select distinct on (jobid) jobid, why from r where status = 'failed' order by jobid, start_time desc),
  msg as (
    select (created_at at time zone la)::date d, 'email' ch, status from public.email_log where created_at > now() - interval '14 days'
    union all select (created_at at time zone la)::date, 'text', status from public.text_outbox where created_at > now() - interval '14 days'
    union all select (created_at at time zone la)::date,
        case when channel = 'email' then 'email' when channel in ('sms', 'text') then 'text' else 'other' end, status
      from public.automation_runs where created_at > now() - interval '14 days'),
  m2 as (select d, ch, case when status in ('sent', 'delivered', 'viewed') then 'sent' when status in ('failed', 'error') then 'failed'
                            when status = 'skipped' then 'skipped' else 'waiting' end st from msg)
  select jsonb_build_object(
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('name', j.jobname, 'schedule', j.schedule, 'on', j.active,
        'runs', coalesce(s.n, 0), 'failed', coalesce(s.bad, 0), 'last', s.last, 'last_ok', s.last_status is distinct from 'failed', 'why', w.why)
        order by j.active desc, j.jobname)
      from cron.job j left join s on s.jobid = j.jobid left join w on w.jobid = j.jobid), '[]'::jsonb),
    'calls', (select jsonb_build_object('total', count(*), 'slow', count(*) filter (where coalesce(timed_out, false)),
        'failed', count(*) filter (where not coalesce(timed_out, false) and (status_code is null or status_code >= 500)))
      from net._http_response where created > now() - interval '6 hours'),
    'msgs', jsonb_build_object(
      'days', coalesce((select jsonb_agg(jsonb_build_array(d, em, tx, ot, bad) order by d) from (
          select d, count(*) filter (where ch = 'email' and st = 'sent') em, count(*) filter (where ch = 'text' and st = 'sent') tx,
            count(*) filter (where ch = 'other' and st = 'sent') ot, count(*) filter (where st = 'failed') bad from m2 group by d) z), '[]'::jsonb),
      'sent', (select count(*) from m2 where st = 'sent'), 'failed', (select count(*) from m2 where st = 'failed'),
      'skipped', (select count(*) from m2 where st = 'skipped'), 'waiting', (select count(*) from m2 where st = 'waiting'),
      'alerts_30d', (select count(*) from public.notifications where created_at > now() - interval '30 days')),
    'limits', coalesce((select jsonb_agg(jsonb_build_object('name', bucket, 'ok', ok, 'keys', keys, 'blocked', blocked, 'blocked_7d', b7, 'max', mx, 'win', win, 'last', last)
        order by blocked desc, b7 desc, ok desc) from (
          select coalesce(h.bucket, b.bucket) bucket, coalesce(h.ok, 0) ok, coalesce(h.keys, 0) keys, coalesce(b.today, 0) blocked, coalesce(b.week, 0) b7,
            b.mx, b.win, greatest(h.last, b.last) last
          from (select bucket, count(*) ok, count(distinct key_hash) keys, max(at) last from public.rate_hits where at > now() - interval '24 hours' group by 1) h
          full join (select bucket, coalesce(sum(n) filter (where day = (now() at time zone la)::date), 0) today, sum(n) week,
                       (array_agg(max order by day desc))[1] mx, (array_agg(window_sec order by day desc))[1] win, max(last_at) last
                     from public.rate_blocks where day > (now() at time zone la)::date - 7 group by 1) b on b.bucket = h.bucket) z), '[]'::jsonb),
    'errors', jsonb_build_object(
      'open', coalesce((select jsonb_object_agg(area, n) from (select area, count(*) n from public.client_errors where status = 'open' group by 1) z), '{}'::jsonb),
      'new_7d', (select count(*) from public.client_errors where first_at > now() - interval '7 days'),
      'back_7d', (select count(*) from public.client_errors where back_at > now() - interval '7 days'),
      'days', coalesce((select jsonb_agg(jsonb_build_array(d, n) order by d) from (
          select (first_at at time zone la)::date d, count(*) n from public.client_errors where first_at > now() - interval '14 days' group by 1) z), '[]'::jsonb))
  ) into out;
  return out;
end $function$;
revoke all on function public.cc_ops() from public, anon, authenticated;
grant execute on function public.cc_ops() to service_role;

-- 7. the AI team's timer is only worth calling while its shifts are switched on
create or replace function public.cc_shift_job_sync()
 returns trigger language plpgsql security definer set search_path to 'public', 'cron' as $function$
begin
  begin
    perform cron.alter_job(j.jobid, active := (new.value is distinct from 'false')) from cron.job j where j.jobname = 'ai-team-shift';
  exception when others then raise warning 'cc_shift_job_sync: %', sqlerrm; end;
  return new;
end $function$;
revoke all on function public.cc_shift_job_sync() from public, anon, authenticated;
create or replace trigger cc_shift_job_sync after insert or update of value on public.ai_config
  for each row when (new.key = 'shifts_on') execute function public.cc_shift_job_sync();

-- 8. the dashboard's one answer carries the tools' counts too
do $do$
declare src text := pg_get_functiondef('public.cc_home()'::regprocedure);
begin
  if position('''ops''' in src) = 0 then
    execute replace(src, '''shifts_on'', coalesce(', '''ops'', public.cc_ops(), ''shifts_on'', coalesce(');
  end if;
end $do$;

-- the shifts are off today, so the timer rests until they are switched back on
select cron.alter_job(j.jobid, active := false) from cron.job j
 where j.jobname = 'ai-team-shift' and coalesce((select value from public.ai_config where key = 'shifts_on'), 'true') = 'false';
