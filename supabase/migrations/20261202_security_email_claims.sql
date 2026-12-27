-- Security (2026-12-02): an account made by our own sign-up functions is confirmed
-- without anyone clicking an email link, so its email isn't proven. Such accounts are
-- flagged at creation (app_metadata.self_signup) and can't claim a team, crew or
-- subcontractor seat by email until the person signs in through an emailed link
-- (password reset or magic link), which proves they own the address.

create or replace function public.bp_flag_self_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- confirmed at the moment it's made, and not from an invite = made by our admin sign-up
  if new.invited_at is null and new.email_confirmed_at is not null then
    new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb) || '{"self_signup": true}'::jsonb;
  end if;
  return new;
end $$;
revoke execute on function public.bp_flag_self_signup() from public, anon, authenticated;

create trigger bp_flag_self_signup before insert on auth.users
  for each row execute function public.bp_flag_self_signup();

-- the signed-in person proved their email: an invite account, any account not made
-- by our sign-up, or this session started from an emailed link
create or replace function public.bp_email_proven() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'self_signup')::boolean, false) = false
      or exists (select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) m
                  where m ->> 'method' in ('otp', 'magiclink', 'recovery', 'invite', 'email/signup', 'email_change'));
$$;

create or replace function public.bp_team_claim()
 returns setof team_members
 language plpgsql security definer set search_path to 'public'
as $function$
begin
  if public.bp_email_proven() then
    update public.team_members
       set member = auth.uid(), accepted_at = coalesce(accepted_at, now())
     where member is null
       and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''));
  end if;
  return query select * from public.team_members where member = auth.uid() and accepted_at is not null;
end $function$;

create or replace function public.bp_sub_compliance(p_sub uuid)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
with latest as (
  select distinct on (kind) kind, expires, number
  from public.sub_documents
  where sub_id = p_sub and kind in ('coi','license','w9')
    and exists (select 1 from public.subcontractors s
                where s.id = p_sub
                  and (s.owner = public.bp_owner() or s.team_id in (select id from public.team_members where member = auth.uid())
                       or (public.bp_email_proven() and lower(s.email) = lower(coalesce(auth.jwt() ->> 'email', '')))))
  order by kind, expires desc nulls last, created_at desc),
st as (select kind, expires, number,
  case when kind = 'w9' or expires is null then 'valid'
       when expires < current_date then 'expired'
       when expires <= current_date + 30 then 'expiring' else 'valid' end s from latest)
select jsonb_build_object(
  'status', case when exists (select 1 from st where s = 'expired') then 'expired'
                 when not exists (select 1 from st where kind = 'coi') then 'missing'
                 when exists (select 1 from st where s = 'expiring') then 'expiring' else 'valid' end,
  'docs', coalesce((select jsonb_object_agg(kind, jsonb_build_object('expires', expires, 'number', number, 'status', s)) from st), '{}'::jsonb));
$function$;
