-- BuilderPro's own calendar appointments (2026-12-01): inspections and booked jobs. No HighLevel.
-- Written by functions/calendar; read by the Calendar page and functions/automations
-- (confirmations, reminders, cancelled, no-show, estimate due).
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null,
  cal text not null default 'inspection',        -- inspection | jobs
  title text not null default 'Appointment',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  address text not null default '',
  contact_id text,
  customer text not null default '',
  email text not null default '',
  phone text not null default '',
  notes text not null default '',
  status text not null default 'confirmed',       -- confirmed | showed | noshow | cancelled
  source text not null default 'app',             -- app | booking
  created_by uuid,
  status_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists appointments_owner_idx on public.appointments (owner, starts_at);
create index if not exists appointments_starts_idx on public.appointments (starts_at) where status = 'confirmed';
alter table public.appointments enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename='appointments' and policyname='appointments_office') then
    create policy appointments_office on public.appointments for all
      using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew')
      with check (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
  end if;
end $$;
