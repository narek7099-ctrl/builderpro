-- Private info in Settings (owner, 2026-12-26): each login's own personal details, opened with their own 6-digit code.
-- The table can't be read by anyone through the app. The details are encrypted with the code plus a key kept in the
-- vault, so without the code there is nothing to show. Wrong codes are counted here, not in the browser.
-- Forgot the code: the account password clears it and it starts empty.
create table if not exists public.private_info (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code_hash text,
  box bytea,
  fails int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.private_info enable row level security;
revoke all on public.private_info from public, anon, authenticated;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'private_info_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'private_info_key', 'Second half of the key for private_info');
  end if;
end $$;

-- the code mixed with the vault key; null (and so refused) when the key is missing
create or replace function public.private_info_mix(p_uid uuid, p_code text, p_use text) returns text
language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac(p_use || ':' || p_uid::text || ':' || p_code, s.decrypted_secret, 'sha256'), 'hex') from vault.decrypted_secrets s where s.name = 'private_info_key' limit 1
$$;
revoke all on function public.private_info_mix(uuid, text, text) from public, anon, authenticated;

-- only the boxes on the page, as short text
create or replace function public.private_info_clean(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, left(p->>k, case when k = 'notes' then 4000 else 200 end)), '{}'::jsonb)
  from unnest(array['name','born','phone','email','address','em_name','em_rel','em_phone','notes']) k
  where jsonb_typeof(p) = 'object' and coalesce(p->>k, '') <> ''
$$;
revoke all on function public.private_info_clean(jsonb) from public, anon, authenticated;

create or replace function public.private_info(p_do text, p_code text default null, p_data jsonb default null, p_new text default null, p_password text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); r public.private_info; good boolean; n int; c text; d jsonb;
begin
  if me is null then return jsonb_build_object('ok', false, 'error', 'signin'); end if;
  if p_do = 'status' then
    select * into r from public.private_info where user_id = me;
    return jsonb_build_object('ok', true, 'set', r.code_hash is not null, 'wait', greatest(0, ceil(extract(epoch from coalesce(r.locked_until, now()) - now())))::int);
  end if;
  if p_do not in ('create', 'open', 'save', 'change', 'reset') then return jsonb_build_object('ok', false, 'error', 'unknown'); end if;

  insert into public.private_info (user_id) values (me) on conflict do nothing;
  select * into r from public.private_info where user_id = me for update;   -- one try at a time

  -- a new code: six digits, not one of the first ones anybody would guess
  c := case p_do when 'create' then p_code when 'change' then p_new end;
  if p_do in ('create', 'change') then
    if coalesce(c, '') !~ '^[0-9]{6}$' then return jsonb_build_object('ok', false, 'error', 'six'); end if;
    if c ~ '^([0-9])\1{5}$' or c in ('123456', '654321', '012345', '123123', '121212') then return jsonb_build_object('ok', false, 'error', 'easy'); end if;
  end if;

  if p_do = 'create' then
    if r.code_hash is not null then return jsonb_build_object('ok', false, 'error', 'exists'); end if;
    if public.private_info_mix(me, c, 'code') is null then return jsonb_build_object('ok', false, 'error', 'down'); end if;
    update public.private_info set code_hash = extensions.crypt(public.private_info_mix(me, c, 'code'), extensions.gen_salt('bf', 10)),
      box = extensions.pgp_sym_encrypt('{}', public.private_info_mix(me, c, 'box'), 'cipher-algo=aes256'), fails = 0, locked_until = null, updated_at = now() where user_id = me;
    return jsonb_build_object('ok', true, 'data', '{}'::jsonb);
  end if;

  if r.code_hash is null then return jsonb_build_object('ok', false, 'error', 'none'); end if;
  if r.locked_until > now() then return jsonb_build_object('ok', false, 'error', 'wait', 'wait', ceil(extract(epoch from r.locked_until - now()))::int); end if;

  if p_do = 'reset' then
    select coalesce(u.encrypted_password, '') <> '' and extensions.crypt(coalesce(p_password, ''), u.encrypted_password) = u.encrypted_password into good from auth.users u where u.id = me;
  else
    good := coalesce(p_code, '') ~ '^[0-9]{6}$' and extensions.crypt(public.private_info_mix(me, p_code, 'code'), r.code_hash) = r.code_hash;
  end if;
  if good is not true then
    n := r.fails + 1;   -- every fifth wrong try waits longer: 15 minutes, 1 hour, 2 and a quarter ... up to a day
    update public.private_info set fails = n, locked_until = case when n % 5 = 0 then now() + least(interval '1 day', interval '15 minutes' * (n / 5) * (n / 5)) end where user_id = me returning * into r;
    return jsonb_build_object('ok', false, 'error', case when n % 5 = 0 then 'wait' else 'wrong' end, 'left', 5 - n % 5, 'wait', greatest(0, ceil(extract(epoch from coalesce(r.locked_until, now()) - now())))::int);
  end if;

  if p_do = 'reset' then
    update public.private_info set code_hash = null, box = null, fails = 0, locked_until = null, updated_at = now() where user_id = me;
    return jsonb_build_object('ok', true);
  end if;
  d := extensions.pgp_sym_decrypt(r.box, public.private_info_mix(me, p_code, 'box'))::jsonb;
  if p_do = 'save' then d := public.private_info_clean(p_data); end if;
  c := coalesce(c, p_code);
  if p_do = 'open' then
    update public.private_info set fails = 0, locked_until = null where user_id = me;
  else
    update public.private_info set fails = 0, locked_until = null, updated_at = now(),
      code_hash = case when p_do = 'change' then extensions.crypt(public.private_info_mix(me, c, 'code'), extensions.gen_salt('bf', 10)) else code_hash end,
      box = extensions.pgp_sym_encrypt(d::text, public.private_info_mix(me, c, 'box'), 'cipher-algo=aes256') where user_id = me;
  end if;
  return jsonb_build_object('ok', true, 'data', d);
end $$;
revoke all on function public.private_info(text, text, jsonb, text, text) from public, anon;
grant execute on function public.private_info(text, text, jsonb, text, text) to authenticated;
