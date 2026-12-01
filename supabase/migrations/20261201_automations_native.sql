-- BuilderPro's own automations (2026-12-01): no HighLevel.
-- automations: each account's on/off per automation (missing row = the default in functions/automations)
-- automation_runs: what ran, to whom, and how it went (the log on Settings -> Automations)
create table if not exists public.automations (
  owner uuid not null,
  key text not null,
  enabled boolean not null,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (owner, key)
);
alter table public.automations enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename='automations' and policyname='automations_office') then
    create policy automations_office on public.automations for all
      using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew')
      with check (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
  end if;
end $$;

create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null,
  key text not null,
  job_id text,
  dedupe text not null,
  channel text not null default 'alert',
  status text not null,
  to_addr text not null default '',
  detail text not null default '',
  created_at timestamptz not null default now(),
  unique (owner, dedupe)
);
create index if not exists automation_runs_owner_idx on public.automation_runs (owner, created_at desc);
alter table public.automation_runs enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename='automation_runs' and policyname='automation_runs_read') then
    create policy automation_runs_read on public.automation_runs for select
      using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
  end if;
end $$;

-- project events BuilderPro already records; the runner marks each one it has handled
alter table public.ghl_events add column if not exists bp_done_at timestamptz;
update public.ghl_events set bp_done_at = now() where bp_done_at is null;   -- history: never sent
create index if not exists ghl_events_bp_todo_idx on public.ghl_events (created_at) where bp_done_at is null;

-- the timer: every 5 minutes
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'bp-automations') then
    perform cron.schedule('bp-automations', '1-59/5 * * * *', $c$
      select net.http_post(url := 'https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/automations',
        headers := jsonb_build_object('Content-Type','application/json','x-cron-key',(select value from public.ai_config where key='cron_key')),
        body := '{"op":"run"}'::jsonb, timeout_milliseconds := 60000);
    $c$);
  end if;
end $$;
