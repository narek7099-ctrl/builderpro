-- The Command Center loads fast (owner, 2026-12-25: "it takes very long to load").
-- cron.job_run_details keeps every run and has an index on runid only, so these read the newest runs
-- by runid instead of the whole table (that took about 5 seconds, every 5 minutes, for status-check).
create or replace function public.bp_health_db() returns jsonb language plpgsql security definer set search_path to 'public','cron','net' as $f$
declare top bigint := (select coalesce(max(runid),0) from cron.job_run_details); out jsonb;
begin
  with r as materialized (select d.jobid, d.start_time, d.status, left(d.return_message,160) why from cron.job_run_details d where d.runid > top - 7000),
  s as (select jobid, max(start_time) as last, count(*) filter (where status='failed' and start_time > now() - interval '24 hours') as failed from r group by jobid),
  w as (select distinct on (jobid) jobid, why from r where status='failed' order by jobid, start_time desc)
  select jsonb_build_object(
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('name', j.jobname, 'schedule', j.schedule, 'active', j.active,
        'last', coalesce(s.last, case when j.active then (select d.start_time from cron.job_run_details d where d.runid > top - 60000 and d.runid <= top - 7000 and d.jobid = j.jobid order by d.runid desc limit 1) end),
        'failed', coalesce(s.failed,0), 'why', w.why))
      from cron.job j left join s on s.jobid=j.jobid left join w on w.jobid=j.jobid), '[]'::jsonb),
    'calls', (select jsonb_build_object('total', count(*), 'failed', count(*) filter (where status_code is null or status_code >= 500))
      from net._http_response where created > now() - interval '6 hours')) into out;
  return out;
end $f$;

create or replace function public.bp_automations_report() returns jsonb language sql security definer set search_path to 'public','cron','net' as $f$
select jsonb_build_object(
  'runs', (select coalesce(jsonb_agg(x),'[]'::jsonb) from (
      select key, count(*) as total, count(*) filter (where status='sent') as sent, count(*) filter (where status='failed') as failed,
        count(*) filter (where status='skipped') as skipped, count(*) filter (where created_at > now() - interval '7 days') as week,
        count(distinct owner) as accounts, max(created_at) as last_at
      from public.automation_runs group by key) x),
  'switches', (select coalesce(jsonb_agg(y),'[]'::jsonb) from (
      select key, count(*) filter (where enabled) as on_n, count(*) filter (where not enabled) as off_n from public.automations group by key) y),
  'accounts', (select count(*) from public.accounts),
  'cron', (select coalesce(jsonb_agg(z),'[]'::jsonb) from (
      select d.start_time, d.status from cron.job_run_details d
      where d.runid > (select coalesce(max(runid),0) - 5000 from cron.job_run_details)
        and d.jobid = (select jobid from cron.job where jobname='bp-automations' limit 1)
      order by d.runid desc limit 12) z),
  'last', (select jsonb_build_object('at', r.created, 'body', r.content::jsonb) from net._http_response r
      where r.content like '{"ok":%"alerts"%' order by r.created desc limit 1),
  'pending', (select count(*) from public.ghl_events where bp_done_at is null),
  'recent', (select coalesce(jsonb_agg(w),'[]'::jsonb) from (
      select key, status, channel, detail, created_at from public.automation_runs order by created_at desc limit 25) w))
$f$;

-- everything the Command Center's first page shows, in one answer (cc-money op "home" adds the money)
create or replace function public.cc_home() returns jsonb language sql stable security definer set search_path to 'public','cron' as $f$
with a as (select * from public.accounts where kind='customer'),
 sec as (select at, checks from public.security_checks order by at desc limit 1),
 acc as (select coalesce((select value::jsonb from public.ai_config where key='security_accepted' and value like '{%'),'{}'::jsonb) j)
select jsonb_build_object(
  'by_status', (select coalesce(jsonb_object_agg(status,n),'{}'::jsonb) from (select coalesce(status,'') status, count(*) n from a group by 1) s),
  'customers', (select count(*) from a), 'demo', (select count(*) from public.accounts where kind='demo'),
  'signups_7d', (select count(*) from a where created_at > now() - interval '7 days'),
  'trials_ending', (select coalesce(jsonb_agg(business),'[]'::jsonb) from a where status='trial' and trial_ends_at between now() and now() + interval '3 days'),
  'approvals', (select count(*) from public.ai_approvals where status='pending'),
  'errors', (select count(*) from public.client_errors where status='open'),
  'requests', (select count(*) from public.support_requests where status='open') + (select count(*) from public.market_quote_requests where status='open'),
  'health', (select jsonb_build_object('at',at,'ok',ok,'problems',problems) from public.health_checks order by at desc limit 1),
  'security', (select jsonb_build_object('at',sec.at,'open',(select coalesce(jsonb_agg(c->>'title'),'[]'::jsonb) from jsonb_array_elements(sec.checks) c
      where c->>'status' in ('warn','bad') and (acc.j->>(c->>'id')) is distinct from (c->>'detail'))) from sec, acc),
  'site', (select jsonb_build_object('at',at,'ok',ok,'down',(select coalesce(jsonb_agg(c->>'label'),'[]'::jsonb) from jsonb_array_elements(comps) c where c->>'ok'='false')) from public.status_checks order by at desc limit 1),
  'timer', (select max(d.start_time) from cron.job_run_details d where d.runid > (select coalesce(max(runid),0) - 2000 from cron.job_run_details)
      and d.jobid = (select jobid from cron.job where jobname='bp-automations' limit 1)),
  'sent_7d', (select count(*) from public.automation_runs where created_at > now() - interval '7 days'),
  'own_on', (select count(*) from jsonb_object_keys(coalesce((select value::jsonb from public.ai_config where key='house_auto' and value like '{%'),'{}'::jsonb))),
  'shifts_on', coalesce((select value from public.ai_config where key='shifts_on'),'true')='true',
  'ai_limit', coalesce((select nullif(regexp_replace(value,'[^0-9.]','','g'),'')::numeric from public.ai_config where key='cc_monthly_limit_usd'),30))
$f$;
revoke all on function public.cc_home() from public, anon, authenticated;
grant execute on function public.cc_home() to service_role;

-- 7-day uptime per part, counted in the database (the Status page used to download every row)
create or replace function public.cc_uptime() returns jsonb language sql stable security definer set search_path to 'public' as $f$
select coalesce(jsonb_object_agg(k, pct),'{}'::jsonb) from (
  select c->>'k' k, round(100.0 * count(*) filter (where c->>'ok'='true') / count(*), 2) pct
  from public.status_checks s, jsonb_array_elements(s.comps) c where s.at > now() - interval '7 days' group by 1) x
$f$;
revoke all on function public.cc_uptime() from public, anon, authenticated;
grant execute on function public.cc_uptime() to service_role;
