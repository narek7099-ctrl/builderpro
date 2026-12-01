-- Lisa by text, in BuilderPro (2026-12-01; replaces HighLevel's Conversation AI).
-- functions/lisa writes these: one thread per customer phone per business, and
-- every text in it (the customer's, Lisa's, the team's, and Lisa's own notes such
-- as "booked Tue 10am" or "handed to the team"). The office reads them in the app.
create table if not exists public.lisa_threads (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null,
  thread text not null,                           -- the customer's phone, digits only
  contact_id text,
  name text not null default '',
  channel text not null default 'sms',            -- sms | web
  paused_until timestamptz,                       -- handed to the team: Lisa stays quiet until then
  last_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (owner, thread)
);
create table if not exists public.lisa_messages (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null,
  thread text not null,
  role text not null,                             -- customer | lisa | team | note
  body text not null default '',
  meta jsonb not null default '{}'::jsonb,        -- tokens, cost in cents, model, actions
  created_at timestamptz not null default now()
);
create index if not exists lisa_messages_thread_idx on public.lisa_messages (owner, thread, created_at);
alter table public.lisa_threads enable row level security;
alter table public.lisa_messages enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename='lisa_threads' and policyname='lisa_threads_office') then
    create policy lisa_threads_office on public.lisa_threads for select
      using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
  end if;
  if not exists (select 1 from pg_policies where tablename='lisa_messages' and policyname='lisa_messages_office') then
    create policy lisa_messages_office on public.lisa_messages for select
      using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
  end if;
end $$;
