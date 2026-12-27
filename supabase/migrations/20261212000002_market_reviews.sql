-- Homeowner reviews of state-licensed contractors on builderpro-os.com (no account needed).
--
-- BuilderPro members already get reviews from real jobs (review_requests -> bp_directory.bp_rating).
-- The licensed contractors from the state list (ids 'ca:<license>') had none, so homeowners can
-- review them here:
--   market_review_add(r)        anon: write or change your review (one per browser per pro)
--   market_review_stats(ids)    anon: { "<id>": [average, count] } for a results list
--   market_reviews_for(pro)     anon: the summary and the newest 30 reviews for a pro's page
--   market_review_hide(id, on)  service only (Command Center > Website, via cc-traffic)
-- Spam limits: 6 reviews a day per browser and per connection (stored only as a salted hash,
-- never the address), no links, 20-2000 characters. Reviews show right away; BuilderPro hides fakes.

create table if not exists public.market_reviews (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  edited_at  timestamptz,
  pro        text not null check (pro ~ '^ca:[A-Za-z0-9]{1,12}$'),
  vid        text not null check (length(vid) between 8 and 40),
  iph        text,
  name       text not null check (length(name) between 2 and 60),
  stars      int  not null check (stars between 1 and 5),
  body       text not null check (length(body) between 20 and 2000),
  hired      text check (hired in ('yes', 'no', 'quote')),
  hidden     boolean not null default false
);
create unique index if not exists market_reviews_pro_vid on public.market_reviews (pro, vid);
create index if not exists market_reviews_pro on public.market_reviews (pro, at desc) where not hidden;
create index if not exists market_reviews_iph on public.market_reviews (iph, at desc);
alter table public.market_reviews enable row level security;
revoke all on public.market_reviews from anon, authenticated;

create or replace function public.market_review_add(r jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_vid  text := left(regexp_replace(coalesce(r->>'v', ''), '[^a-z0-9]', '', 'g'), 40);
  v_pro  text := left(coalesce(r->>'pro', ''), 20);
  v_name text := btrim(regexp_replace(left(coalesce(r->>'name', ''), 60), '\s+', ' ', 'g'));
  v_body text := btrim(left(coalesce(r->>'body', ''), 2000));
  v_hire text := nullif(r->>'hired', '');
  v_st   int;
  v_ip   text;
  v_iph  text;
begin
  begin v_st := (r->>'stars')::int; exception when others then v_st := null; end;
  if length(v_vid) < 8 then return jsonb_build_object('ok', false, 'error', 'Reload the page and try again.'); end if;
  if v_pro !~ '^ca:[A-Za-z0-9]{1,12}$' or not exists (select 1 from ca_licenses where lic = substr(v_pro, 4)) then
    return jsonb_build_object('ok', false, 'error', 'This contractor isn''t on the state list.');
  end if;
  if v_st is null or v_st not between 1 and 5 then return jsonb_build_object('ok', false, 'error', 'Pick 1 to 5 stars.'); end if;
  if length(v_name) < 2 then return jsonb_build_object('ok', false, 'error', 'Add your name.'); end if;
  if length(v_body) < 20 then return jsonb_build_object('ok', false, 'error', 'Tell people a bit more (at least 20 characters).'); end if;
  if v_body ~* '(https?://|www\.|\.com\b|\.net\b)' then return jsonb_build_object('ok', false, 'error', 'Please leave out links.'); end if;
  if v_hire is not null and v_hire not in ('yes', 'no', 'quote') then v_hire := null; end if;

  begin
    v_ip := btrim(split_part(coalesce((current_setting('request.headers', true))::json->>'x-forwarded-for', ''), ',', 1));
  exception when others then v_ip := ''; end;
  v_iph := case when v_ip = '' then null else md5('bp-reviews-2026:' || v_ip) end;

  if not exists (select 1 from market_reviews where pro = v_pro and vid = v_vid) and (
       (select count(*) from market_reviews where vid = v_vid and at > now() - interval '1 day') >= 6
    or (v_iph is not null and (select count(*) from market_reviews where iph = v_iph and at > now() - interval '1 day') >= 6)) then
    return jsonb_build_object('ok', false, 'error', 'That''s a lot of reviews for one day. Try again tomorrow.');
  end if;

  insert into market_reviews (pro, vid, iph, name, stars, body, hired)
  values (v_pro, v_vid, v_iph, v_name, v_st, v_body, v_hire)
  on conflict (pro, vid) do update set name = excluded.name, stars = excluded.stars, body = excluded.body,
    hired = excluded.hired, iph = excluded.iph, edited_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.market_review_stats(ids text[])
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(pro, jsonb_build_array(a, n)), '{}'::jsonb)
  from (select pro, round(avg(stars)::numeric, 1) a, count(*)::int n
          from market_reviews
         where not hidden and pro = any (ids[1:120])
         group by pro) s;
$$;

create or replace function public.market_reviews_for(p text, v text default '')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'avg', (select round(avg(stars)::numeric, 1) from market_reviews where pro = p and not hidden),
    'n', (select count(*) from market_reviews where pro = p and not hidden),
    'dist', (select jsonb_agg((select count(*) from market_reviews where pro = p and not hidden and stars = s) order by s desc) from generate_series(1, 5) s),
    'hired', (select count(*) from market_reviews where pro = p and not hidden and hired = 'yes'),
    'mine', (select jsonb_build_object('stars', stars, 'name', name, 'body', body, 'hired', hired)
               from market_reviews where pro = p and vid = v and length(v) >= 8),
    'list', coalesce((select jsonb_agg(jsonb_build_object(
               'id', id, 'stars', stars, 'body', body, 'hired', hired, 'at', at, 'edited', edited_at is not null,
               'name', btrim(split_part(name, ' ', 1) || ' ' || coalesce(nullif(left(split_part(name, ' ', 2), 1), '') || '.', ''))) order by at desc)
             from (select * from market_reviews where pro = p and not hidden order by at desc limit 30) x), '[]'::jsonb));
$$;

create or replace function public.market_review_hide(rid bigint, hide boolean)
returns boolean
language sql
volatile
security definer
set search_path = public
as $$
  update market_reviews set hidden = hide where id = rid returning true;
$$;

revoke all on function public.market_review_add(jsonb), public.market_review_stats(text[]), public.market_reviews_for(text, text), public.market_review_hide(bigint, boolean) from public;
revoke all on function public.market_review_hide(bigint, boolean) from anon, authenticated;
grant execute on function public.market_review_add(jsonb), public.market_review_stats(text[]), public.market_reviews_for(text, text) to anon, authenticated;

-- the Command Center's Website page lists the newest reviews (hidden ones too) so fakes can be hidden
create or replace function public.market_reviews_admin(lim int default 40)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'at', r.at, 'pro', r.pro, 'pro_name', l.name, 'name', r.name, 'stars', r.stars,
           'body', left(r.body, 300), 'hired', r.hired, 'hidden', r.hidden,
           'same_conn', (select count(*) from market_reviews z where z.iph = r.iph and r.iph is not null)) order by r.at desc), '[]'::jsonb)
  from (select * from market_reviews where vid not like 'test%' order by at desc limit least(greatest(lim, 1), 200)) r
  left join ca_licenses l on l.lic = substr(r.pro, 4);
$$;
revoke all on function public.market_reviews_admin(int) from public, anon, authenticated;
