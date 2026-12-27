-- "Watch this contractor" (2026-12-26). A homeowner leaves an email on a report and is told when the
-- public record changes: license status or expiry, workers' comp, bond, a revoked listing, a public-works
-- ban. The row keeps a small snapshot of the record as it was; the watch-send function compares it with
-- today's record after each data refresh, emails what changed, and stores the new snapshot.
-- Nobody can read the table from the website: everything goes through the functions below.

create table if not exists public.pro_watch (
  id           uuid primary key default gen_random_uuid(),
  lic          text not null,
  email        text not null,
  token        uuid not null default gen_random_uuid(),
  vid          text not null default '',
  iph          text,
  snap         jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  last_sent_at timestamptz,
  sent         int not null default 0,
  off_at       timestamptz,
  unique (lic, email),
  unique (token)
);
alter table public.pro_watch enable row level security;
revoke all on public.pro_watch from public, anon, authenticated;
grant select, insert, update on public.pro_watch to service_role;
comment on table public.pro_watch is 'Homeowner alerts on a contractor license. Read and written only through market_watch_* (security definer) and the watch-send function.';

-- the parts of the public record an alert is about
create or replace function public.market_watch_snap(p_lic text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'name', coalesce(l.name, initcap(lower(d.name)), initcap(lower(rv.name))),
    'status', coalesce(nullif(d.status, ''), l.status, case when rv.lic is not null then 'REVOKED' end),
    'expires', coalesce(d.expires, l.expires),
    'expired', case when coalesce(d.expires, l.expires) < current_date then true end,
    'wc', case when d.lic is not null then case when d.wc_type ilike '%exempt%' then 'exempt' when d.wc_type ilike '%does not have%' or d.wc_type = '' then 'none' else 'insured' end
               else nullif(l.wc, '') end,
    'bond', case when d.lic is not null then (d.cb_co <> '' and (d.cb_cancel is null or d.cb_cancel > current_date)) else l.bonded end,
    'pend_susp', d.pend_susp,
    'revoked', rv.revoked_on,
    'debar', (select max(g.from_on) from pro_flags g where g.lic = x.lic and g.kind = 'debar')))
  from (select p_lic as lic) x
  left join ca_licenses l on l.lic = x.lic
  left join ca_license_detail d on d.lic = x.lic
  left join pro_revoked rv on rv.lic = x.lic
  where l.lic is not null or d.lic is not null or rv.lic is not null;
$$;
revoke all on function public.market_watch_snap(text) from public, anon, authenticated;

create or replace function public.market_watch_add(r jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_vid   text := left(regexp_replace(coalesce(r->>'v', ''), '[^a-z0-9]', '', 'g'), 40);
  v_email text := lower(btrim(left(coalesce(r->>'email', ''), 120)));
  v_lic   text := regexp_replace(left(regexp_replace(coalesce(r->>'lic', ''), '\D', '', 'g'), 8), '^0+', '');
  v_ip    text;
  v_iph   text;
  v_snap  jsonb;
begin
  if length(v_vid) < 8 then return jsonb_build_object('ok', false, 'error', 'Reload the page and try again.'); end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then return jsonb_build_object('ok', false, 'error', 'That email doesn''t look right.'); end if;
  if coalesce((r->>'agree')::boolean, false) is not true then return jsonb_build_object('ok', false, 'error', 'Tick the box so we can email you.'); end if;
  v_snap := market_watch_snap(v_lic);
  if v_snap is null then return jsonb_build_object('ok', false, 'error', 'We couldn''t find that license.'); end if;
  begin
    v_ip := btrim(split_part(coalesce((current_setting('request.headers', true))::json->>'x-forwarded-for', ''), ',', 1));
  exception when others then v_ip := ''; end;
  v_iph := case when v_ip = '' then null else md5('bp-watch-2026:' || v_ip) end;
  if exists (select 1 from pro_watch where lic = v_lic and email = v_email and off_at is null) then
    return jsonb_build_object('ok', true, 'dup', true);
  end if;
  if (select count(*) from pro_watch where vid = v_vid and created_at > now() - interval '1 day') >= 10
     or (v_iph is not null and (select count(*) from pro_watch where iph = v_iph and created_at > now() - interval '1 day') >= 15)
     or (select count(*) from pro_watch where email = v_email and off_at is null) >= 25
     or (select count(*) from pro_watch where created_at > now() - interval '1 day') >= 500 then
    return jsonb_build_object('ok', false, 'error', 'That''s a lot of alerts for one day. Try again tomorrow.');
  end if;
  insert into pro_watch (lic, email, vid, iph, snap) values (v_lic, v_email, v_vid, v_iph, v_snap)
  on conflict (lic, email) do update set off_at = null, snap = excluded.snap, vid = excluded.vid, iph = excluded.iph, created_at = now();
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.market_watch_add(jsonb) from public;
grant execute on function public.market_watch_add(jsonb) to anon, authenticated;

-- the link at the foot of every alert: one tap turns it off. all = every alert for that email.
create or replace function public.market_watch_off(p_token text, p_all boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare w pro_watch; n int := 0;
begin
  if coalesce(p_token, '') !~* '^[0-9a-f-]{36}$' then return jsonb_build_object('ok', false); end if;
  select * into w from pro_watch where token = p_token::uuid;
  if w.id is null then return jsonb_build_object('ok', false); end if;
  if p_all then update pro_watch set off_at = now() where email = w.email and off_at is null; get diagnostics n = row_count;
  else update pro_watch set off_at = coalesce(off_at, now()) where id = w.id; n := 1; end if;
  return jsonb_build_object('ok', true, 'n', n, 'name', (w.snap->>'name'), 'lic', w.lic);
end $$;
revoke all on function public.market_watch_off(text, boolean) from public;
grant execute on function public.market_watch_off(text, boolean) to anon, authenticated;

-- for the watch-send function (service role only): the alerts whose record no longer matches the snapshot
create or replace function public.market_watch_due(p_limit int default 200)
returns table (id uuid, email text, token uuid, lic text, was jsonb, now_is jsonb)
language sql stable security definer set search_path = public as $$
  select w.id, w.email, w.token, w.lic, w.snap, s.snap
  from pro_watch w cross join lateral (select market_watch_snap(w.lic) as snap) s
  where w.off_at is null and s.snap is not null and (s.snap - 'name') is distinct from (w.snap - 'name')
  order by w.created_at limit greatest(1, least(coalesce(p_limit, 200), 500));
$$;
revoke all on function public.market_watch_due(int) from public, anon, authenticated;
grant execute on function public.market_watch_due(int) to service_role;

create or replace function public.market_watch_mark(p_id uuid, p_snap jsonb, p_sent boolean)
returns void language sql security definer set search_path = public as $$
  update pro_watch set snap = p_snap, last_sent_at = case when p_sent then now() else last_sent_at end, sent = sent + case when p_sent then 1 else 0 end where id = p_id;
$$;
revoke all on function public.market_watch_mark(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.market_watch_mark(uuid, jsonb, boolean) to service_role;
