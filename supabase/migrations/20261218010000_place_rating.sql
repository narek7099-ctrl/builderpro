-- The Google rating on a contractor report (2026-12-18, owner: "show the google rating").
-- supabase/functions/place-rating looks a licensed contractor up on Google and hands back Google's rating.
-- Google's terms let us keep a place's ID and nothing else, so that is all ca_place holds: which Google
-- listing (if any) matched a license by phone number, and when we last looked. The rating itself is
-- fetched fresh each time and never stored.
-- place_usage counts lookups per day so the function can stop before Google's free monthly allowance runs out.
-- Service role only; nothing here is readable from the website.

create table if not exists public.ca_place (
  lic        text primary key,
  place_id   text,
  matched    boolean not null default false,
  checked_at timestamptz not null default now()
);
alter table public.ca_place enable row level security;
revoke all on public.ca_place from public, anon, authenticated;
grant select, insert, update on public.ca_place to service_role;

create table if not exists public.place_usage (
  day date primary key,
  n   integer not null default 0
);
alter table public.place_usage enable row level security;
revoke all on public.place_usage from public, anon, authenticated;
grant select, insert, update on public.place_usage to service_role;

-- Take one lookup from today's allowance. True when there was one left.
create or replace function public.place_usage_take(p_cap integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  if coalesce(p_cap, 0) < 1 then return false; end if;
  insert into place_usage (day, n) values ((now() at time zone 'America/Los_Angeles')::date, 1)
  on conflict (day) do update set n = place_usage.n + 1 where place_usage.n < p_cap
  returning true into ok;
  return coalesce(ok, false);
end $$;
revoke all on function public.place_usage_take(integer) from public, anon, authenticated;
grant execute on function public.place_usage_take(integer) to service_role;
