-- BuilderPro's own automations (functions/house), 2026-12-01.
-- 1) Each account remembers its current status and when it started (trial, paid, past due,
--    cancelled), so a status change starts that automation once.
alter table public.accounts add column if not exists house_state jsonb;
-- 2) The timer: every 15 minutes. house returns at once while every switch is off.
select cron.schedule('bp-house', '3-59/15 * * * *', $c$
  select net.http_post(url := 'https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/house',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-key',(select value from public.ai_config where key='cron_key')),
    body := '{"op":"run"}'::jsonb, timeout_milliseconds := 60000);
$c$);
-- 3) The texting timer called functions/texting, which doesn't exist; texts are sent by functions/inbox.
select cron.alter_job((select jobid from cron.job where jobname = 'bp-texting'), command := $c$
  select net.http_post(
    url := 'https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/inbox',
    body := '{"op":"flush"}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','x-cron-key',(select value from public.ai_config where key='cron_key'))
  ) where exists (select 1 from public.text_outbox where status = 'queued' and send_at <= now())
$c$);
