-- Claiming a listing: a contractor sends a photo of their license card, BuilderPro looks at it in the Command
-- Center (cc-requests, op "claim"), and the state license is connected to the account when it is approved.
-- Until then homeowners keep seeing the plain page made from the state's record. Photos live in a private bucket.

create table if not exists public.license_claims (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  lic        text not null,
  status     text not null default 'started' check (status in ('started', 'pending', 'approved', 'rejected', 'withdrawn')),
  photo      text not null default '',
  note       text not null default '',
  sends      int  not null default 0,
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  decided_at timestamptz
);
create index if not exists license_claims_lic_idx on public.license_claims (lic);
alter table public.license_claims enable row level security;
revoke all on public.license_claims from public, anon, authenticated;
grant select, insert, update, delete on public.license_claims to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('license-photos', 'license-photos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- may this login add a photo right now? (its own open claim, and not hundreds of files)
create or replace function public.bp_claim_can_upload() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.license_claims c where c.user_id = auth.uid() and c.status in ('started', 'pending', 'rejected') and c.sends < 12)
     and (select count(*) from storage.objects o where o.bucket_id = 'license-photos' and o.name like auth.uid()::text || '/%') < 20;
$$;
revoke all on function public.bp_claim_can_upload() from public, anon;
grant execute on function public.bp_claim_can_upload() to authenticated;
create policy "license photos: send own" on storage.objects for insert to authenticated
  with check (bucket_id = 'license-photos' and (storage.foldername(name))[1] = (auth.uid())::text and public.bp_claim_can_upload());

-- does this account still have to show the license is theirs before its own listing can be shown?
create or replace function public.bp_claim_needed(p_user uuid, p_name text, p_license text, p_state text, p_city text, p_zips text[], p_phone text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_ok text; v_st text; v_norm text := public.bp_norm(p_name); v_typed text := regexp_replace(coalesce(p_license, ''), '\D', '', 'g'); n int;
begin
  select lic into v_ok from public.ca_licenses where user_id = p_user;
  if v_ok is null then
    select lic, status into v_ok, v_st from public.license_claims where user_id = p_user;
    if v_st in ('started', 'pending', 'rejected') then return true; end if;
    if v_st is distinct from 'approved' then v_ok := null; end if;
  end if;
  if coalesce(p_state, '') not in ('', 'CA') then return false; end if;
  if v_typed <> '' and v_typed is distinct from v_ok and exists (select 1 from public.ca_licenses where lic = v_typed) then return true; end if;
  if length(coalesce(v_norm, '')) < 3 then return false; end if;
  if v_ok is not null and exists (select 1 from public.ca_licenses where lic = v_ok and norms @> array[v_norm]) then return false; end if;
  select count(*) into n from public.ca_licenses where norms @> array[v_norm];
  if n = 0 then return false; end if;
  if n = 1 then return true; end if;
  return exists (select 1 from public.ca_licenses where norms @> array[v_norm]
                  and ((length(coalesce(p_phone, '')) = 10 and phone = p_phone) or zip = any(coalesce(p_zips, '{}')) or (coalesce(p_city, '') <> '' and lower(city) = lower(p_city))));
end $$;
revoke all on function public.bp_claim_needed(uuid, text, text, text, text, text[], text) from public, anon, authenticated;

-- connecting an account to a state license: only an approved claim does it, once the account's own listing is showing
create or replace function public.bp_ca_link(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_lic text;
begin
  if p_user is null or exists (select 1 from public.ca_licenses where user_id = p_user) then return; end if;
  if not exists (select 1 from public.bp_directory where user_id = p_user and listed) then return; end if;
  select lic into v_lic from public.license_claims where user_id = p_user and status = 'approved';
  if v_lic is null then return; end if;
  update public.ca_licenses set user_id = p_user, linked_at = now(), linked_by = 'photo' where lic = v_lic and user_id is null;
exception when others then raise warning 'bp_ca_link %: %', p_user, sqlerrm;
end $$;
revoke all on function public.bp_ca_link(uuid) from public, anon, authenticated;

-- the contractor's side
create or replace function public.bp_my_claim() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := public.bp_owner(); c record; l record; e timestamptz;
begin
  if v_user is null then return null; end if;
  select * into c from public.license_claims where user_id = v_user;
  if not found or c.status = 'withdrawn' then return null; end if;
  select lic, name, dba, city, classes, status into l from public.ca_licenses where lic = c.lic;
  select email_verified_at into e from public.accounts where user_id = v_user;
  return jsonb_build_object('lic', c.lic, 'status', c.status, 'note', c.note, 'sent_at', c.sent_at, 'email_ok', e is not null,
    'name', coalesce(nullif(l.dba, ''), l.name), 'city', l.city, 'classes', l.classes, 'left', greatest(0, 12 - c.sends));
end $$;
revoke all on function public.bp_my_claim() from public, anon;
grant execute on function public.bp_my_claim() to authenticated;

create or replace function public.bp_claim_start(p_lic text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid := public.bp_owner(); v_lic text := regexp_replace(coalesce(p_lic, ''), '\D', '', 'g'); c record;
begin
  if v_user is null or auth.uid() <> v_user then return jsonb_build_object('ok', false, 'error', 'Only the account owner can do this.'); end if;
  if not exists (select 1 from public.accounts where user_id = v_user) then return jsonb_build_object('ok', false, 'error', 'Finish making your account first.'); end if;
  if not exists (select 1 from public.ca_licenses where lic = v_lic) then return jsonb_build_object('ok', false, 'error', 'We couldn''t find that license number in California''s list.'); end if;
  if exists (select 1 from public.ca_licenses where lic = v_lic and user_id is not null and user_id <> v_user) then return jsonb_build_object('ok', false, 'error', 'Another account already runs this listing. Email support@builderpro-os.com and we''ll sort it out.'); end if;
  if exists (select 1 from public.ca_licenses where user_id = v_user and lic <> v_lic) then return jsonb_build_object('ok', false, 'error', 'Your account is already connected to a different license.'); end if;
  select * into c from public.license_claims where user_id = v_user;
  if found and c.lic = v_lic and c.status <> 'withdrawn' then return jsonb_build_object('ok', true, 'claim', public.bp_my_claim()); end if;
  if found and c.status = 'approved' then return jsonb_build_object('ok', false, 'error', 'Your account is already connected to a different license.'); end if;
  insert into public.license_claims as x (user_id, lic) values (v_user, v_lic)
    on conflict (user_id) do update set lic = excluded.lic, status = 'started', photo = '', note = '', sent_at = null, decided_at = null;
  update public.support_requests set status = 'done', handled_at = now() where owner = v_user and kind = 'license_claim' and status = 'open';
  perform public.bp_dir_sync(v_user);
  return jsonb_build_object('ok', true, 'claim', public.bp_my_claim());
end $$;
revoke all on function public.bp_claim_start(text) from public, anon;
grant execute on function public.bp_claim_start(text) to authenticated;

create or replace function public.bp_claim_send(p_path text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid := public.bp_owner(); c record; a record; l record;
begin
  if v_user is null or auth.uid() <> v_user then return jsonb_build_object('ok', false, 'error', 'Only the account owner can do this.'); end if;
  select * into c from public.license_claims where user_id = v_user for update;
  if not found or c.status in ('approved', 'withdrawn') then return jsonb_build_object('ok', false, 'error', 'There is nothing to check right now.'); end if;
  if c.sends >= 12 then return jsonb_build_object('ok', false, 'error', 'Too many tries. Email support@builderpro-os.com and we''ll help.'); end if;
  if p_path !~ ('^' || v_user::text || '/[A-Za-z0-9_-]{6,60}\.(jpg|png|webp)$')
     or not exists (select 1 from storage.objects where bucket_id = 'license-photos' and name = p_path) then
    return jsonb_build_object('ok', false, 'error', 'That photo didn''t arrive. Try again.'); end if;
  update public.license_claims set status = 'pending', photo = p_path, note = '', sent_at = now(), decided_at = null, sends = sends + 1 where user_id = v_user;
  if not exists (select 1 from public.support_requests where owner = v_user and kind = 'license_claim' and status = 'open') then
    select business, email into a from public.accounts where user_id = v_user;
    select coalesce(nullif(dba, ''), name) nm, city into l from public.ca_licenses where lic = c.lic;
    insert into public.support_requests (owner, email, kind, subject, body, status)
    values (v_user, a.email, 'license_claim', 'License check: ' || coalesce(a.business, ''), 'Claiming license #' || c.lic || ' (' || coalesce(l.nm, '') || ', ' || coalesce(l.city, '') || ').', 'open');
  end if;
  perform public.bp_dir_sync(v_user);
  return jsonb_build_object('ok', true, 'claim', public.bp_my_claim());
end $$;
revoke all on function public.bp_claim_send(text) from public, anon;
grant execute on function public.bp_claim_send(text) to authenticated;

-- BuilderPro's answer. Only the server can call it (cc-requests checks who is asking)
create or replace function public.bp_claim_decide(p_user uuid, p_ok boolean, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  select * into c from public.license_claims where user_id = p_user for update;
  if not found or c.status <> 'pending' then return jsonb_build_object('ok', false, 'error', 'This one is no longer waiting for an answer.'); end if;
  if p_ok and (exists (select 1 from public.ca_licenses where lic = c.lic and user_id is not null and user_id <> p_user)
            or exists (select 1 from public.license_claims where lic = c.lic and user_id <> p_user and status = 'approved')) then
    return jsonb_build_object('ok', false, 'error', 'Another account is already approved for this license.'); end if;
  update public.license_claims set status = case when p_ok then 'approved' else 'rejected' end, note = left(btrim(coalesce(p_note, '')), 300), photo = '', decided_at = now() where user_id = p_user;
  if p_ok then
    update public.client_settings set data = jsonb_set(coalesce(data, '{}'::jsonb), '{company}', coalesce(data->'company', '{}'::jsonb) || jsonb_build_object('license', c.lic)) where user_id = p_user;
  end if;
  update public.support_requests set status = 'done', handled_at = now() where owner = p_user and kind = 'license_claim' and status = 'open';
  perform public.bp_dir_sync(p_user);
  return jsonb_build_object('ok', true, 'photo', c.photo);
end $$;
revoke all on function public.bp_claim_decide(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.bp_claim_decide(uuid, boolean, text) to service_role;

-- "This is me" in Settings on an older copy of the app: the photo is needed now
create or replace function public.bp_claim_license(p_lic text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb := public.bp_claim_start(p_lic);
begin
  if not coalesce((r->>'ok')::boolean, false) then return r; end if;
  return jsonb_build_object('ok', false, 'claim', r->'claim', 'error', 'Almost there. Reload BuilderPro, then send a photo of your license card.');
end $$;
revoke all on function public.bp_claim_license(text) from public, anon;
grant execute on function public.bp_claim_license(text) to authenticated;

create or replace function public.bp_unlink_license() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid := public.bp_owner();
begin
  if v_user is null or auth.uid() <> v_user then return jsonb_build_object('ok', false); end if;
  update public.ca_licenses set user_id = null, linked_at = null, linked_by = '' where user_id = v_user;
  update public.license_claims set status = 'withdrawn', photo = '' where user_id = v_user;
  update public.support_requests set status = 'done', handled_at = now() where owner = v_user and kind = 'license_claim' and status = 'open';
  perform public.bp_dir_sync(v_user);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.bp_unlink_license() from public, anon;
grant execute on function public.bp_unlink_license() to authenticated;

-- the directory row, as before, plus one more reason not to show it yet: 'claim'
CREATE OR REPLACE FUNCTION public.bp_dir_sync(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  v_sample := coalesce(v_sample, false);   -- no row yet: not a sample, so every check below counts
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
  v_block := case
    when not coalesce((co->>'listed')::boolean, true) then 'off'
    when v_hidden is not null then 'review'
    when st in ('active', 'trial') and not v_card then 'card'
    when st = 'free' and v_email is null then 'email'
    when st not in ('active', 'trial', 'free') then 'plan'
    when v_name = '' then 'name'
    when v_phone !~ '^[2-9]\d{2}[2-9]\d{6}$' and not v_sample then 'phone'
    when not v_sample and public.bp_claim_needed(p_user, v_name, co->>'license', v_state, v_city, zs, v_phone) then 'claim'
    else '' end;
  v_listed := v_block = '';
  insert into public.bp_directory as d (user_id, name, trade, services, about, city, state, zips, area, phone, website, logo, color, listed, yelp_id, photos, projects, tagline, license, block_reason, updated_at)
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
          v_listed, v_yelp, ph, public.bp_dir_projects(co->'projects'), left(btrim(coalesce(co->>'tagline', '')), 90), left(trim(coalesce(co->>'license', '')), 40), v_block, now())
  on conflict (user_id) do update set
    name = excluded.name, trade = excluded.trade, services = excluded.services, about = excluded.about,
    city = excluded.city, state = excluded.state, zips = excluded.zips, area = excluded.area,
    phone = excluded.phone, website = excluded.website, logo = excluded.logo, color = excluded.color,
    listed = excluded.listed, photos = excluded.photos, projects = excluded.projects, tagline = excluded.tagline, yelp_id = excluded.yelp_id,
    license = excluded.license, block_reason = excluded.block_reason,
    yelp = case when d.yelp_id = excluded.yelp_id then d.yelp else '{}'::jsonb end,
    yelp_at = case when d.yelp_id = excluded.yelp_id then d.yelp_at else null end,
    updated_at = now();
  perform public.bp_dir_reviews(p_user);
exception when others then raise warning 'bp_dir_sync %: %', p_user, sqlerrm;
end $function$;
revoke all on function public.bp_dir_sync(uuid) from public, anon, authenticated;

-- the claim page asks this before it makes a login: does this page already have an owner? (true or false, nothing else)
create or replace function public.market_listing_owned(p_lic text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.ca_licenses where lic = p_lic and user_id is not null)
      or exists (select 1 from public.license_claims where lic = p_lic and status = 'approved');
$$;
revoke all on function public.market_listing_owned(text) from public;
grant execute on function public.market_listing_owned(text) to anon, authenticated;
