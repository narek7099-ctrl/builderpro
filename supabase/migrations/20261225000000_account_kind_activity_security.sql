-- 2026-12-25, owner: "remove all fake accounts or list them as demos so it doesnt show us fake profit",
-- "add tracking to everything", "add a well operating security team".

-- 1. What an account is: a real customer, one of our demos/tests, or BuilderPro itself. Only customers count
--    in the Command Center's money, trials and sign-ups. Set from Command Center > Accounts (cc-accounts op kind).
alter table public.accounts add column if not exists kind text not null default 'customer'
  constraint accounts_kind_ck check (kind in ('customer','demo','ours'));

-- 2. Activity in the portals: which screens get opened and which buttons get used, by contractors, their office
--    and crew, subcontractors, homeowners following a project, the sign-in pages and the website's own buttons.
--    Nothing anyone types is kept: no names, search words, messages, numbers, IPs or user ids. A row has the kind of
--    portal, the screen's or button's own name, the account it belongs to (never which worker), a random id for
--    the browser and one for the visit. Searches homeowners make on the website stay in market_events.
create table if not exists public.app_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  area text not null check (area in ('contractor','office','crew','sub','homeowner','signin','website')),
  kind text not null check (kind in ('open','screen','tap','search','time','done')),
  name text,
  owner uuid,
  vid text not null,
  sid text not null,
  n int,
  dev text
);
create index if not exists app_events_at on public.app_events (at desc);
create index if not exists app_events_sid on public.app_events (sid, at desc);
create index if not exists app_events_owner on public.app_events (owner, at desc) where owner is not null;
alter table public.app_events enable row level security;
revoke all on public.app_events from public, anon, authenticated;

create or replace function public.app_track(e jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare
  x jsonb; k int := 0; s text; v text; a text; o uuid; r text; ip text; d text;
begin
  if jsonb_typeof(e) <> 'object' or jsonb_typeof(e->'e') <> 'array' then return 0; end if;
  s := left(regexp_replace(coalesce(e->>'s',''), '[^A-Za-z0-9_-]', '', 'g'), 40);
  v := left(regexp_replace(coalesce(e->>'v',''), '[^A-Za-z0-9_-]', '', 'g'), 40);
  if length(s) < 8 or length(v) < 8 then return 0; end if;
  a := e->>'a';
  if auth.uid() is null then
    -- nobody is signed in: only the pages that work without a login, and only so much from one connection
    if a is null or a not in ('homeowner','signin','website') then return 0; end if;
    ip := split_part(coalesce(nullif(current_setting('request.headers', true), '')::json->>'x-forwarded-for', ''), ',', 1);
    if not public.rate_take('app_track', ip, 200, 600) then return 0; end if;
    -- and only so much in all, so a flood of made-up visits can't fill the table
    if (select count(*) from (select 1 from app_events where owner is null and at > now() - interval '1 hour' limit 40000) z) >= 40000 then return 0; end if;
  elsif a is null or a not in ('homeowner','signin','website') then
    -- the portal comes from the login, not from what the browser says
    o := public.bp_owner(); r := public.bp_role();
    a := case r when 'owner' then 'contractor' when 'office' then 'office' when 'sub' then 'sub' else 'crew' end;
  end if;
  if (select count(*) from app_events where sid = s and at > now() - interval '10 minutes') > 400 then return 0; end if;
  d := case when e->>'d' in ('phone','tablet','desktop') then e->>'d' end;
  for x in select * from jsonb_array_elements(e->'e') limit 40 loop
    continue when jsonb_typeof(x) <> 'object' or not coalesce(x->>'k' in ('open','screen','tap','search','time','done'), false);
    insert into app_events (area, kind, name, owner, vid, sid, n, dev)
    values (a, x->>'k', nullif(left(regexp_replace(coalesce(x->>'n',''), '[^A-Za-z0-9_.-]', '', 'g'), 48), ''), o, v, s,
      case when (x->>'c') ~ '^\d{1,6}$' then (x->>'c')::int end, d);
    k := k + 1;
  end loop;
  return k;
end $$;
revoke all on function public.app_track(jsonb) from public;
grant execute on function public.app_track(jsonb) to anon, authenticated;

-- Command Center > Activity (cc-traffic, service role only). Our own and demo accounts are left out unless asked for.
create or replace function public.app_stats(days int default 30, ours boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  with p as (select least(greatest(coalesce(days, 30), 1), 365) d),
  ev as (
    select e.* from app_events e left join accounts ac on ac.user_id = e.owner, p
    where e.at > now() - make_interval(days => p.d) and e.vid not like 'test%'
      and (ours or e.owner is null or coalesce(ac.kind, 'customer') = 'customer')
  ), site as (
    select * from market_events m, p where m.at > now() - make_interval(days => p.d) and m.vid not like 'test%'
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
$$;
revoke all on function public.app_stats(int, boolean) from public, anon, authenticated;
grant execute on function public.app_stats(int, boolean) to service_role;

-- 3. Security checks: the result of each run (function security-check), read by Command Center > Security and the
--    three security teams.
create table if not exists public.security_checks (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  ok boolean not null,
  checks jsonb not null,
  source text
);
create index if not exists security_checks_at on public.security_checks (at desc);
alter table public.security_checks enable row level security;
revoke all on public.security_checks from public, anon, authenticated;

-- the facts the check needs from inside the database (counts and object names only: no emails, IPs or keys)
create or replace function public.bp_security_db(p_admins text[] default '{}')
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'no_rls', coalesce((select jsonb_agg(c.relname order by 1) from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r','p') and not c.relrowsecurity), '[]'::jsonb),
    'open_write', coalesce((select jsonb_agg(distinct tablename) from pg_policies where schemaname = 'public' and cmd <> 'SELECT'
      and (roles && array['anon','public']::name[]) and coalesce(qual, 'true') in ('true','(true)') and coalesce(with_check, 'true') in ('true','(true)')), '[]'::jsonb),
    'open_read', coalesce((select jsonb_agg(distinct tablename) from pg_policies where schemaname = 'public' and cmd in ('SELECT','ALL')
      and (roles && array['anon','public','authenticated']::name[]) and qual in ('true','(true)')), '[]'::jsonb),
    'anon_fns', coalesce((select jsonb_agg(distinct p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype and has_function_privilege('anon', p.oid, 'execute')), '[]'::jsonb),
    'loose_fns', coalesce((select jsonb_agg(distinct p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) x where x like 'search_path=%')), '[]'::jsonb),
    'public_buckets', coalesce((select jsonb_agg(id order by id) from storage.buckets where public), '[]'::jsonb),
    'admins', (select count(*) from auth.users where lower(email) = any (p_admins)),
    'admins_no_2fa', (select count(*) from auth.users u where lower(u.email) = any (p_admins)
      and not exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified')),
    'admin_places', (select count(distinct s.ip) from auth.sessions s join auth.users u on u.id = s.user_id
      where lower(u.email) = any (p_admins) and coalesce(s.refreshed_at at time zone 'utc', s.created_at) > now() - interval '7 days'),
    'admin_new', (select count(*) from auth.sessions s join auth.users u on u.id = s.user_id
      where lower(u.email) = any (p_admins) and s.created_at > now() - interval '24 hours'),
    'demo_open', (select count(*) from accounts a join auth.users u on u.id = a.user_id where a.kind = 'demo' and coalesce(u.banned_until, now() - interval '1 day') < now()),
    'stale_invites', (select count(*) from team_members where accepted_at is null and invited_at < now() - interval '30 days'),
    'signups_24h', (select count(*) from auth.users where created_at > now() - interval '24 hours'),
    'signups_30d', (select count(*) from auth.users where created_at > now() - interval '30 days'),
    'signup_tries_24h', (select count(*) from signup_attempts where created_at > now() - interval '24 hours'),
    'signup_fails_24h', (select count(*) from signup_attempts where created_at > now() - interval '24 hours' and not ok),
    'limits_24h', coalesce((select jsonb_agg(jsonb_build_array(bucket, top) order by top desc) from
      (select bucket, max(c) top from (select bucket, key_hash, count(*) c from rate_hits where at > now() - interval '24 hours' group by 1, 2) q group by 1 order by 2 desc limit 6) z), '[]'::jsonb),
    'errors_24h', (select coalesce(sum(count), 0) from client_errors where status = 'open' and last_at > now() - interval '24 hours'),
    'site_top', (select coalesce(max(c), 0) from (select count(*) c from market_events where at > now() - interval '24 hours' and vid not like 'test%' group by sid) z),
    'reviews_24h', (select count(*) from market_reviews where at > now() - interval '24 hours'),
    'admin_fails', (select count(*) from audit_log where not ok and created_at > now() - interval '24 hours'))
$$;
revoke all on function public.bp_security_db(text[]) from public, anon, authenticated;
grant execute on function public.bp_security_db(text[]) to service_role;

-- the security team's check, every six hours (functions/security-check; scheduled once the function was live)
select cron.schedule('security-check','23 */6 * * *', $$select net.http_post(url:='https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/security-check', headers:=jsonb_build_object('x-cron-key',(select value from ai_config where key='cron_key'),'Content-Type','application/json'), body:='{}'::jsonb, timeout_milliseconds:=60000)$$);
