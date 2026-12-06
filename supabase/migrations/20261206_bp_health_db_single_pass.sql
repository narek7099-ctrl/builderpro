-- bp_health_db read cron's run history three times per job (4+ seconds with ~150k runs, close to the
-- 8-second limit when the database is busy). One grouped pass gives the same answer in well under a second.
-- Applied 2026-12-06.
create or replace function public.bp_health_db()
 returns jsonb
 language sql
 security definer
 set search_path to 'public', 'cron', 'net'
as $function$
  with d as (
    select jobid, max(start_time) as last,
      count(*) filter (where status = 'failed' and start_time > now() - interval '24 hours') as failed
    from cron.job_run_details group by jobid),
  w as (
    select distinct on (jobid) jobid, left(return_message, 160) as why
    from cron.job_run_details where status = 'failed' order by jobid, start_time desc)
  select jsonb_build_object(
    'jobs', coalesce((select jsonb_agg(jsonb_build_object(
        'name', j.jobname, 'schedule', j.schedule, 'active', j.active,
        'last', d.last, 'failed', coalesce(d.failed, 0), 'why', w.why))
      from cron.job j left join d on d.jobid = j.jobid left join w on w.jobid = j.jobid), '[]'::jsonb),
    'calls', (select jsonb_build_object('total', count(*), 'failed', count(*) filter (where status_code is null or status_code >= 500))
      from net._http_response where created > now() - interval '6 hours'));
$function$;
