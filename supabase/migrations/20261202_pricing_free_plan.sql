-- Pricing switch (2026-12-02): Free $0, Solo $49 (plan key foundation), Crew $129 (os),
-- Unlimited $249 (enterprise). Plan keys stay the same; names, prices and allowances change.
-- Free: 30 contacts added by hand, 3 active jobs at a time, no Lisa minutes or texts, no AI.
-- The limits are checked here for anything a signed-in person saves; BuilderPro's own servers
-- (Find a Pro quote requests, an estimate a homeowner accepts) are never blocked by them.

insert into public.plan_limits (plan, call_minutes, extra_minutes_max, ai_team_msgs, chat_replies, texts) values
  ('free', 0, 0, 0, 0, 0)
on conflict (plan) do update set call_minutes = 0, extra_minutes_max = 0, ai_team_msgs = 0, chat_replies = 0, texts = 0, updated_at = now();
update public.plan_limits set call_minutes = 100, extra_minutes_max = 100, texts = 300,  updated_at = now() where plan = 'foundation';
update public.plan_limits set call_minutes = 300, extra_minutes_max = 300, texts = 800,  updated_at = now() where plan = 'os';
update public.plan_limits set call_minutes = 500, extra_minutes_max = 500, texts = 1500, ai_team_msgs = 250, updated_at = now() where plan = 'enterprise';

create or replace function public.bp_is_free(p_owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select plan = 'free' from public.accounts where user_id = p_owner), false);
$$;
revoke all on function public.bp_is_free(uuid) from public, anon;
grant execute on function public.bp_is_free(uuid) to authenticated, service_role;

/* Free: 30 contacts a person adds (Find a Pro requests come from the server and always land) */
create or replace function public.bp_free_contacts_cap() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'authenticated' then return new; end if;
  if not public.bp_is_free(new.owner) then return new; end if;
  if (select count(*) from public.contacts where owner = new.owner) >= 30 then
    raise exception 'free_contacts_limit' using hint = 'The Free plan keeps up to 30 contacts. Upgrade to Solo for unlimited contacts.';
  end if;
  return new;
end $$;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'bp_free_contacts_cap') then
    create trigger bp_free_contacts_cap before insert on public.contacts for each row execute function public.bp_free_contacts_cap();
  end if;
end $$;

/* Free: 3 active jobs at a time (a save that adds a 4th active job is refused; finishing one frees a slot) */
create or replace function public.bp_free_jobs_cap() returns trigger
language plpgsql security definer set search_path = public as $$
declare n_new int; n_old int := 0;
begin
  if coalesce(auth.role(), '') <> 'authenticated' then return new; end if;
  if not public.bp_is_free(new.owner) then return new; end if;
  select count(*) into n_new from jsonb_array_elements(case when jsonb_typeof(new.jobs) = 'array' then new.jobs else '[]'::jsonb end) j where j->>'status' = 'active';
  if tg_op = 'UPDATE' then
    select count(*) into n_old from jsonb_array_elements(case when jsonb_typeof(old.jobs) = 'array' then old.jobs else '[]'::jsonb end) j where j->>'status' = 'active';
  end if;
  if n_new > 3 and n_new > n_old then
    raise exception 'free_jobs_limit' using hint = 'The Free plan has 3 active jobs at a time. Finish one, or upgrade to Solo for unlimited jobs.';
  end if;
  return new;
end $$;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'bp_free_jobs_cap') then
    create trigger bp_free_jobs_cap before insert or update of jobs on public.portal_finance for each row execute function public.bp_free_jobs_cap();
  end if;
end $$;
