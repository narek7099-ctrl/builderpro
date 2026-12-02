-- Cost protection (2026-12-02): monthly texts per plan, a smaller trial allowance, and one
-- counter the texting/calls function adds to. Nothing here sends or bills anything.
alter table public.plan_limits add column if not exists texts integer not null default 300;
alter table public.usage_month add column if not exists texts integer not null default 0;
alter table public.usage_month add column if not exists lisa_minutes numeric not null default 0;
alter table public.usage_month add column if not exists texts_capped_at timestamptz;

-- trials: 30 Lisa minutes and 100 texts; paid plans keep their minutes for now (the pricing switch sets the new ones)
update public.plan_limits set call_minutes = 30, texts = 100, updated_at = now() where plan = 'trial';
update public.plan_limits set texts = 300,  updated_at = now() where plan = 'foundation';
update public.plan_limits set texts = 1000, updated_at = now() where plan = 'os';
update public.plan_limits set texts = 2000, updated_at = now() where plan = 'enterprise';

-- add to this month's usage (service role only)
create or replace function public.bp_usage_add(p_owner uuid, p_minutes numeric default 0, p_texts integer default 0)
returns void language sql security definer set search_path = public as $$
  insert into public.usage_month (user_id, month, lisa_minutes, texts, updated_at)
  values (p_owner, to_char(now() at time zone 'utc', 'YYYY-MM'), greatest(p_minutes, 0), greatest(p_texts, 0), now())
  on conflict (user_id, month) do update
    set lisa_minutes = public.usage_month.lisa_minutes + greatest(excluded.lisa_minutes, 0),
        texts = public.usage_month.texts + greatest(excluded.texts, 0),
        updated_at = now();
$$;
revoke execute on function public.bp_usage_add(uuid, numeric, integer) from public, anon, authenticated;
