-- Business texting and calls in BuilderPro (2026-12-01; replaces HighLevel's phone side).
-- functions/texting sends and receives through the phone company (Twilio), and
-- handles missed calls. Nothing is sent until an account has a live number here.
--   text_numbers  the business number for an account (Command Center sets it live)
--   text_outbox   every text waiting to go or already sent (Lisa's replies,
--                 team replies, automation texts), sent each minute by the timer
--   text_optouts  people who texted STOP: never texted again until they text START
--   email_log     emails sent from the Email page (functions/inbox)
create table if not exists public.text_numbers (
  number text primary key,                        -- +15551234567
  owner uuid not null,
  forward_to text not null default '',            -- the owner's cell: calls ring here first
  live boolean not null default false,
  provider text not null default 'twilio',
  created_at timestamptz not null default now()
);
create index if not exists text_numbers_owner_idx on public.text_numbers (owner);
create table if not exists public.text_outbox (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null,
  to_phone text not null,                         -- 10 digits
  body text not null,
  kind text not null default 'team',              -- lisa | team | auto:<automation key>
  contact_id text,
  send_at timestamptz not null default now(),
  status text not null default 'queued',          -- queued | sent | delivered | failed | held | skipped
  log boolean not null default true,              -- also add it to the conversation (Lisa's own replies are already there)
  dedupe text,
  provider_id text,
  detail text not null default '',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create unique index if not exists text_outbox_dedupe on public.text_outbox (owner, dedupe) where dedupe is not null;
create index if not exists text_outbox_due on public.text_outbox (send_at) where status = 'queued';
create index if not exists text_outbox_provider on public.text_outbox (provider_id) where provider_id is not null;
create table if not exists public.text_optouts (
  owner uuid not null,
  phone text not null,
  active boolean not null default true,
  reason text not null default 'stop',
  updated_at timestamptz not null default now(),
  primary key (owner, phone)
);
create table if not exists public.email_log (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null,
  contact_id text,
  to_email text not null,
  subject text not null default '',
  body text not null default '',
  status text not null default 'sent',
  provider_id text,
  sent_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists email_log_owner_idx on public.email_log (owner, created_at desc);
alter table public.text_numbers enable row level security;
alter table public.text_outbox enable row level security;
alter table public.text_optouts enable row level security;
alter table public.email_log enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename='text_numbers' and policyname='text_numbers_office') then
    create policy text_numbers_office on public.text_numbers for select using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
  end if;
  if not exists (select 1 from pg_policies where tablename='text_outbox' and policyname='text_outbox_office') then
    create policy text_outbox_office on public.text_outbox for select using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
  end if;
  if not exists (select 1 from pg_policies where tablename='text_optouts' and policyname='text_optouts_office') then
    create policy text_optouts_office on public.text_optouts for select using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
  end if;
  if not exists (select 1 from pg_policies where tablename='email_log' and policyname='email_log_office') then
    create policy email_log_office on public.email_log for select using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
  end if;
end $$;
-- the sender: every minute, but it only wakes functions/texting when a text is due
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'bp-texting') then
    perform cron.schedule('bp-texting', '* * * * *', $c$
      select net.http_post(
        url := 'https://ttzwzouhiwdwamuimhpo.supabase.co/functions/v1/inbox',  -- was /texting, fixed in 20261201_house_automations.sql
        body := '{"op":"flush"}'::jsonb,
        headers := jsonb_build_object('Content-Type','application/json','x-cron-key',(select value from public.ai_config where key='cron_key'))
      ) where exists (select 1 from public.text_outbox where status = 'queued' and send_at <= now())
    $c$);
  end if;
end $$;
