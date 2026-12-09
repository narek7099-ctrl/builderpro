-- California licensed contractors in Find a Pro (2026-12-09).
--
-- ca_licenses holds the California Contractors State License Board's public
-- "License Master" list (cslb.ca.gov, Public Data Portal, free), loaded by
-- tools/cslb-import.cjs. Homeowners searching Find a Pro see these businesses
-- under the BuilderPro members, as "not on BuilderPro yet" listings with their
-- license status, so a search never comes back empty.
--
-- Street addresses are not kept (many small contractors list their home); only
-- city, ZIP and county. Like bp_directory, the table is never read from the
-- browser: the `pros` edge function reads it with the service key.
--
-- When a contractor's listing is saved (sign-up, Settings), bp_ca_link connects
-- their account to their license:
--   1. the license number they typed, if the name or phone on it matches theirs;
--   2. else their business name, when exactly one California license carries it
--      (ties narrowed by phone, ZIP, then city);
--   3. else nothing, and Settings asks "Is one of these your business?".
-- A license already connected to another account is never taken over.

create table if not exists public.ca_licenses (
  lic        text primary key,                 -- license number
  name       text not null default '',         -- business name as the board has it
  dba        text not null default '',         -- the "doing business as" name, when there is one
  norms      text[] not null default '{}',     -- bp_norm() of the names above, for matching
  city       text not null default '',
  zip        text not null default '',         -- five digits
  county     text not null default '',
  phone      text not null default '',         -- ten digits
  classes    text[] not null default '{}',     -- e.g. {B,C36,C61/D28}
  status     text not null default '',         -- the board's primary status, e.g. CLEAR
  issued     date,
  expires    date,
  wc         text not null default '',         -- workers' comp: coverage type
  bonded     boolean not null default false,
  user_id    uuid references auth.users (id) on delete set null,  -- the BuilderPro account it is connected to
  linked_at  timestamptz,
  linked_by  text not null default '',         -- 'license', 'name', 'picked'
  refused    uuid[] not null default '{}',     -- accounts that said "not my business": never linked to them again
  loaded_at  timestamptz not null default now()
);
create index if not exists ca_licenses_zip on public.ca_licenses (zip) where user_id is null;
create index if not exists ca_licenses_city on public.ca_licenses (lower(city)) where user_id is null;
create index if not exists ca_licenses_classes on public.ca_licenses using gin (classes);
create index if not exists ca_licenses_norms on public.ca_licenses using gin (norms);
create index if not exists ca_licenses_phone on public.ca_licenses (phone);
create unique index if not exists ca_licenses_user on public.ca_licenses (user_id) where user_id is not null;

alter table public.ca_licenses enable row level security;
revoke all on public.ca_licenses from public, anon, authenticated;
grant select, insert, update on public.ca_licenses to service_role;

-- a business name reduced to what matters for matching:
-- "The Smith & Sons Roofing, Inc." -> "smith and sons roofing"
create or replace function public.bp_norm(p text) returns text
language sql immutable parallel safe as $$
  select trim(regexp_replace(
    regexp_replace(
      ' ' || regexp_replace(replace(lower(coalesce(p, '')), '&', ' and '), '[^a-z0-9]+', ' ', 'g') || ' ',
      ' (the|llc|l l c|inc|incorporated|corp|corporation|co|company|ltd|limited|lp|llp|pc|dba)(?= )', ' ', 'g'),
    '\s+', ' ', 'g'));
$$;

-- connect one account to its California license (see the top of this file)
create or replace function public.bp_ca_link(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  d record; v_norm text; v_lic text; v_phone text; v_cnt int; v_pick text;
begin
  if p_user is null then return; end if;
  if exists (select 1 from public.ca_licenses where user_id = p_user) then return; end if;
  select name, license, zips, phone, city, state into d from public.bp_directory where user_id = p_user;
  if not found or coalesce(d.state, '') not in ('', 'CA') then return; end if;
  v_norm := public.bp_norm(d.name);
  v_phone := right(regexp_replace(coalesce(d.phone, ''), '\D', '', 'g'), 10);

  -- 1. the license number they typed, when the name or phone on it is theirs
  v_lic := regexp_replace(coalesce(d.license, ''), '\D', '', 'g');
  if v_lic <> '' then
    update public.ca_licenses set user_id = p_user, linked_at = now(), linked_by = 'license'
     where lic = v_lic and user_id is null and not (p_user = any(refused))
       and ((v_norm <> '' and norms @> array[v_norm]) or (length(v_phone) = 10 and phone = v_phone));
    if found then return; end if;
  end if;

  -- 2. the business name, when it points at one license
  if length(v_norm) < 3 then return; end if;
  select count(*) into v_cnt from public.ca_licenses where norms @> array[v_norm];
  if v_cnt = 0 then return; end if;
  if v_cnt = 1 then
    select lic into v_pick from public.ca_licenses where norms @> array[v_norm] and user_id is null and not (p_user = any(refused));
  else
    -- several businesses share the name: the one with their phone, else their ZIP, else their city
    select lic into v_pick from (
      select lic, count(*) over () n from public.ca_licenses
       where norms @> array[v_norm] and user_id is null and not (p_user = any(refused)) and length(v_phone) = 10 and phone = v_phone) q where n = 1;
    if v_pick is null then
      select lic into v_pick from (
        select lic, count(*) over () n from public.ca_licenses
         where norms @> array[v_norm] and user_id is null and not (p_user = any(refused)) and zip = any(coalesce(d.zips, '{}'))) q where n = 1;
    end if;
    if v_pick is null and coalesce(d.city, '') <> '' then
      select lic into v_pick from (
        select lic, count(*) over () n from public.ca_licenses
         where norms @> array[v_norm] and user_id is null and not (p_user = any(refused)) and lower(city) = lower(d.city)) q where n = 1;
    end if;
  end if;
  if v_pick is not null then
    update public.ca_licenses set user_id = p_user, linked_at = now(), linked_by = 'name' where lic = v_pick and user_id is null and not (p_user = any(refused));
  end if;
exception when others then raise warning 'bp_ca_link %: %', p_user, sqlerrm;
end $$;
revoke all on function public.bp_ca_link(uuid) from public, anon, authenticated;

-- whenever a listing's name, license number, phone or place changes
create or replace function public.bp_ca_on_dir() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.bp_ca_link(new.user_id); return null; end $$;
revoke all on function public.bp_ca_on_dir() from public, anon, authenticated;
create or replace trigger bp_ca_on_dir after insert or update of name, license, phone, zips, city, state on public.bp_directory
  for each row execute function public.bp_ca_on_dir();

-- the license an account is connected to, or the ones its name could be (Settings)
create or replace function public.bp_my_license() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := public.bp_owner(); v_norm text; r jsonb; c jsonb;
begin
  if v_user is null then return null; end if;
  select jsonb_build_object('lic', lic, 'name', coalesce(nullif(dba, ''), name), 'city', city, 'classes', classes,
                            'status', status, 'expires', expires, 'issued', issued, 'wc', wc, 'bonded', bonded, 'by', linked_by)
    into r from public.ca_licenses where user_id = v_user;
  if r is not null then return jsonb_build_object('linked', r); end if;
  select public.bp_norm(name) into v_norm from public.bp_directory where user_id = v_user;
  if length(coalesce(v_norm, '')) < 3 then return jsonb_build_object('linked', null, 'maybe', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object('lic', lic, 'name', coalesce(nullif(dba, ''), name), 'city', city,
                                               'classes', classes, 'taken', user_id is not null) order by city), '[]'::jsonb)
    into c from (select * from public.ca_licenses where norms @> array[v_norm] and not (v_user = any(refused)) limit 8) q;
  return jsonb_build_object('linked', null, 'maybe', c);
end $$;
revoke execute on function public.bp_my_license() from public, anon;
grant execute on function public.bp_my_license() to authenticated;

-- "Is one of these your business?": only a license whose name matches theirs and is free
create or replace function public.bp_claim_license(p_lic text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid := public.bp_owner(); v_norm text;
begin
  if v_user is null or auth.uid() <> v_user then return jsonb_build_object('ok', false, 'error', 'Only the account owner can do this.'); end if;
  if exists (select 1 from public.ca_licenses where user_id = v_user) then return jsonb_build_object('ok', false, 'error', 'Your account is already connected to a license.'); end if;
  select public.bp_norm(name) into v_norm from public.bp_directory where user_id = v_user;
  update public.ca_licenses set user_id = v_user, linked_at = now(), linked_by = 'picked'
   where lic = regexp_replace(coalesce(p_lic, ''), '\D', '', 'g') and user_id is null and not (v_user = any(refused)) and length(coalesce(v_norm, '')) >= 3 and norms @> array[v_norm];
  if not found then return jsonb_build_object('ok', false, 'error', 'That license is under a different name, or is already connected to another account.'); end if;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.bp_claim_license(text) from public, anon;
grant execute on function public.bp_claim_license(text) to authenticated;

-- not mine after all (and never suggested or linked again)
create or replace function public.bp_unlink_license() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid := public.bp_owner();
begin
  if v_user is null or auth.uid() <> v_user then return jsonb_build_object('ok', false); end if;
  update public.ca_licenses set user_id = null, linked_at = null, linked_by = '', refused = refused || v_user where user_id = v_user;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.bp_unlink_license() from public, anon;
grant execute on function public.bp_unlink_license() to authenticated;
