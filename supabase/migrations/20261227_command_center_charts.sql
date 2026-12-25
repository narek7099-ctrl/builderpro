-- The Command Center's home charts (owner, 2026-12-25: "more stats graphs but useful stats like income, expense, profit,
-- client amount, new sign ups"). Nothing kept a history of the money, so one row a month is saved from now on.
create table if not exists public.cc_money_months (
  month text primary key, income numeric not null default 0, expenses numeric not null default 0, paying int not null default 0, clients int not null default 0, updated_at timestamptz not null default now());
alter table public.cc_money_months enable row level security;
revoke all on public.cc_money_months from anon, authenticated;

-- the same sums as cc-money's report(): what paying customers pay a month, and the bills plus this month's use
create or replace function public.cc_money_snap() returns void language plpgsql security definer set search_path to 'public' as $f$
declare m text := to_char(now() at time zone 'utc','YYYY-MM'); u jsonb; fx jsonb; inc numeric; pay int; cl int; ex numeric;
begin
  select coalesce((select value::jsonb from ai_config where key='unit_costs' and value like '{%'),'{}'::jsonb) into u;
  select coalesce((select value::jsonb from ai_config where key='fixed_costs' and value like '[%'),'[]'::jsonb) into fx;
  select coalesce(sum(price_monthly),0), count(*) into inc, pay from accounts
    where kind='customer' and status='active' and plan is distinct from 'free' and coalesce(email,'') !~* '\+test|@example\.';
  select count(*) into cl from accounts where kind='customer' and coalesce(status,'') not in ('cancelled','checkout');
  select coalesce(sum(case x->>'every' when 'month' then (x->>'usd')::numeric when 'year' then (x->>'usd')::numeric/12 else 0 end),0) into ex from jsonb_array_elements(fx) x;
  ex := ex + coalesce((select sum(coalesce(lisa_minutes,0))*coalesce((u->>'call_min')::numeric,0.12) + sum(coalesce(texts,0))*coalesce((u->>'text')::numeric,0.011) from usage_month where month=m),0)
    + (select count(*) from text_numbers where live)*coalesce((u->>'number_month')::numeric,3)
    + inc*coalesce((u->>'stripe_pct')::numeric,3.6)/100 + pay*coalesce((u->>'stripe_fixed')::numeric,0.3)
    + coalesce((select sum(cost_cents)/100 from cai_usage where month=m),0) + coalesce((select sum(cost_cents)/100 from cc_usage where month=m),0);
  insert into cc_money_months(month,income,expenses,paying,clients,updated_at) values (m,round(inc,2),round(ex,2),pay,cl,now())
    on conflict (month) do update set income=excluded.income, expenses=excluded.expenses, paying=excluded.paying, clients=excluded.clients, updated_at=now();
end $f$;
revoke all on function public.cc_money_snap() from public, anon, authenticated;
grant execute on function public.cc_money_snap() to service_role;

-- 90 days of sign-ups and website visitors by day (California time), and the saved months
create or replace function public.cc_charts() returns jsonb language sql stable security definer set search_path to 'public' as $f$
with t as (select (now() at time zone 'America/Los_Angeles')::date today)
select jsonb_build_object('today',(select today from t),
  'signups',(select coalesce(jsonb_agg(jsonb_build_array(d,c,h) order by d),'[]'::jsonb) from (
     select d, sum(c) c, sum(h) h from (
       select (created_at at time zone 'America/Los_Angeles')::date d, 1 c, 0 h from accounts where kind='customer' and created_at > now()-interval '91 days'
       union all select (created_at at time zone 'America/Los_Angeles')::date, 0, 1 from auth.users u where raw_user_meta_data->>'bp_role'='homeowner' and created_at > now()-interval '91 days'
         and not exists (select 1 from accounts a where a.user_id=u.id)) s group by d) x),
  'visitors',(select coalesce(jsonb_agg(jsonb_build_array(d,n) order by d),'[]'::jsonb) from (
     select (at at time zone 'America/Los_Angeles')::date d, count(distinct vid) n from market_events where at > now()-interval '91 days' and vid not like 'test%' group by 1) y),
  'months',(select coalesce(jsonb_agg(jsonb_build_array(month,income,expenses,paying,clients) order by month),'[]'::jsonb) from (select * from cc_money_months order by month desc limit 12) z))
$f$;
revoke all on function public.cc_charts() from public, anon, authenticated;
grant execute on function public.cc_charts() to service_role;

select public.cc_money_snap();
select cron.schedule('cc-money-snap','17 7 * * *','select public.cc_money_snap()');
