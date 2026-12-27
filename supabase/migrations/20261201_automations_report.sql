-- The Command Center's Automations tab (2026-12-01): every automation's runs across all accounts,
-- how many accounts switched each on or off, and whether the 5-minute timer is running.
-- Only the service role can run it; functions/automations-report checks the admin first.
create or replace function public.bp_automations_report() returns jsonb
language sql security definer set search_path = public, cron, net as $$
select jsonb_build_object(
  'runs', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select key, count(*) as total,
        count(*) filter (where status = 'sent') as sent,
        count(*) filter (where status = 'failed') as failed,
        count(*) filter (where status = 'skipped') as skipped,
        count(*) filter (where created_at > now() - interval '7 days') as week,
        count(distinct owner) as accounts, max(created_at) as last_at
      from public.automation_runs group by key) x),
  'switches', (select coalesce(jsonb_agg(y), '[]'::jsonb) from (
      select key, count(*) filter (where enabled) as on_n, count(*) filter (where not enabled) as off_n
      from public.automations group by key) y),
  'accounts', (select count(*) from public.accounts),
  'cron', (select coalesce(jsonb_agg(z), '[]'::jsonb) from (
      select d.start_time, d.status from cron.job_run_details d join cron.job j on j.jobid = d.jobid
      where j.jobname = 'bp-automations' order by d.start_time desc limit 12) z),
  'last', (select jsonb_build_object('at', r.created, 'body', r.content::jsonb) from net._http_response r
      where r.content like '{"ok":%"alerts"%' order by r.created desc limit 1),
  'pending', (select count(*) from public.ghl_events where bp_done_at is null),
  'recent', (select coalesce(jsonb_agg(w), '[]'::jsonb) from (
      select key, status, channel, detail, created_at from public.automation_runs order by created_at desc limit 25) w)
)
$$;
revoke all on function public.bp_automations_report() from public, anon, authenticated;
grant execute on function public.bp_automations_report() to service_role;
