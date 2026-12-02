-- Marketplace safety (2026-12-02): a listing goes live only for a real business (a name, a
-- 10-digit phone, and a card on file or a verified email), shows its license number, and
-- is hidden for review after reports from 3 different people. Nothing is ever deleted:
-- an account that goes away is just unlisted.
alter table public.bp_directory add column if not exists license text not null default '';
alter table public.bp_directory add column if not exists hidden_at timestamptz;
alter table public.bp_directory add column if not exists hidden_reason text not null default '';
alter table public.bp_directory add column if not exists block_reason text not null default '';
alter table public.accounts add column if not exists email_verified_at timestamptz;

create table if not exists public.listing_reports (
  id uuid primary key default gen_random_uuid(),
  pro_id uuid not null,
  reason text not null,
  details text not null default '',
  reporter text not null default '',    -- a one-way hash of the reporter's network address and the day
  created_at timestamptz not null default now()
);
alter table public.listing_reports enable row level security;   -- the service role only
create index if not exists listing_reports_pro on public.listing_reports (pro_id, created_at desc);

create or replace function public.bp_dir_sync(p_user uuid)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
declare
  co jsonb; st text; acc_trade text; acc_name text; addr text; m text[]; zs text[]; ph text[];
  v_city text := ''; v_state text := ''; v_name text; v_listed boolean; v_yelp text := '';
  v_card boolean; v_email timestamptz; v_hidden timestamptz; v_phone text; v_block text := ''; v_sample boolean := false;
begin
  if p_user is null then return; end if;
  select coalesce(s.data->'company', '{}'::jsonb) into co from public.client_settings s where s.user_id = p_user;
  select a.status, a.trade, a.business, not (a.status = 'trial' and a.checkout_url is not null and a.stripe_subscription_id is null), a.email_verified_at
    into st, acc_trade, acc_name, v_card, v_email
    from public.accounts a where a.user_id = p_user;
  if st is null then update public.bp_directory set listed = false, block_reason = 'plan', updated_at = now() where user_id = p_user; return; end if;
  select d.hidden_at, coalesce(d.sample, false) into v_hidden, v_sample from public.bp_directory d where d.user_id = p_user;
  co := coalesce(co, '{}'::jsonb);
  addr := coalesce(co->>'address', '');
  m := regexp_match(addr, '([^,]+),\s*([A-Za-z]{2})\.?\s*(\d{5})?(?:-\d{4})?\s*$');
  if m is not null then v_city := trim(m[1]); v_state := upper(m[2]); end if;
  select coalesce(array_agg(distinct z), '{}') into zs
    from (select (regexp_matches(addr || ' ' || coalesce(co->>'serviceArea', ''), '(?<!\d)(\d{5})(?!\d)', 'g'))[1] z) q;
  m := regexp_match(coalesce(co->>'yelp', ''), 'yelp\.[a-z.]+/biz/([A-Za-z0-9_%-]+)');
  if m is not null then v_yelp := left(m[1], 120);
  elsif coalesce(co->>'yelp', '') ~ '^[A-Za-z0-9_-]{3,120}$' then v_yelp := co->>'yelp'; end if;
  select coalesce(array_agg(u), '{}') into ph from (
    select u from jsonb_array_elements_text(case when jsonb_typeof(co->'photos') = 'array' then co->'photos' else '[]'::jsonb end) with ordinality t(u, i)
     where (u like 'https://ttzwzouhiwdwamuimhpo.supabase.co/storage/v1/object/public/client-logos/%' or u like 'https://builderpro-os.com/assets/demo/%') and length(u) < 400
     order by i limit 10) q;
  v_name := left(trim(coalesce(nullif(co->>'name', ''), acc_name, '')), 120);
  v_phone := right(regexp_replace(coalesce(co->>'phone', ''), '\D', '', 'g'), 10);
  -- why a listing isn't live, first reason wins (shown in Settings)
  v_block := case
    when not coalesce((co->>'listed')::boolean, true) then 'off'
    when v_hidden is not null then 'review'
    when st in ('active', 'trial') and not v_card then 'card'
    when st = 'free' and v_email is null then 'email'
    when st not in ('active', 'trial', 'free') then 'plan'
    when v_name = '' then 'name'
    when v_phone !~ '^[2-9]\d{2}[2-9]\d{6}$' and not v_sample then 'phone'   -- BuilderPro's labelled sample companies use made-up numbers
    else '' end;
  v_listed := v_block = '';
  insert into public.bp_directory as d (user_id, name, trade, services, about, city, state, zips, area, phone, website, logo, color, listed, yelp_id, photos, license, block_reason, updated_at)
  values (p_user, v_name,
          left(initcap(trim(coalesce(nullif(co->>'trade', ''), acc_trade, ''))), 60),
          left(trim(coalesce(co->>'services', '')), 400),
          left(trim(coalesce(co->>'about', '')), 600),
          left(v_city, 80), v_state, zs,
          left(trim(coalesce(co->>'serviceArea', '')), 300),
          left(trim(coalesce(co->>'phone', '')), 40),
          left(trim(coalesce(co->>'website', '')), 200),
          case when coalesce(nullif(co->>'logoUrl', ''), co->>'logo', '') ~* '^https://' then left(coalesce(nullif(co->>'logoUrl', ''), co->>'logo'), 500) else '' end,
          case when coalesce(co->>'brandColor', '') ~* '^#[0-9a-f]{6}$' then co->>'brandColor' else '' end,
          v_listed, v_yelp, ph, left(trim(coalesce(co->>'license', '')), 40), v_block, now())
  on conflict (user_id) do update set
    name = excluded.name, trade = excluded.trade, services = excluded.services, about = excluded.about,
    city = excluded.city, state = excluded.state, zips = excluded.zips, area = excluded.area,
    phone = excluded.phone, website = excluded.website, logo = excluded.logo, color = excluded.color,
    listed = excluded.listed, photos = excluded.photos, yelp_id = excluded.yelp_id,
    license = excluded.license, block_reason = excluded.block_reason,
    yelp = case when d.yelp_id = excluded.yelp_id then d.yelp else '{}'::jsonb end,
    yelp_at = case when d.yelp_id = excluded.yelp_id then d.yelp_at else null end,
    updated_at = now();
  perform public.bp_dir_reviews(p_user);
exception when others then raise warning 'bp_dir_sync %: %', p_user, sqlerrm;
end $function$;

-- a free account proves its email by signing in from an emailed link; this records it
create or replace function public.bp_mark_email_verified() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) m
                                       where m ->> 'method' in ('otp', 'magiclink', 'recovery', 'invite', 'email/signup')) then return false; end if;
  update public.accounts set email_verified_at = coalesce(email_verified_at, now()) where user_id = auth.uid();
  perform public.bp_dir_sync(auth.uid());
  return true;
end $$;
revoke execute on function public.bp_mark_email_verified() from public, anon;
grant execute on function public.bp_mark_email_verified() to authenticated;

-- the owner's own listing status for Settings (why it isn't live)
create or replace function public.bp_my_listing() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('listed', d.listed, 'block', d.block_reason, 'hidden', d.hidden_at is not null)
    from public.bp_directory d where d.user_id = public.bp_owner();
$$;
revoke execute on function public.bp_my_listing() from public, anon;
grant execute on function public.bp_my_listing() to authenticated;
