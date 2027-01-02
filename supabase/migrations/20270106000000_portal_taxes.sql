-- Finances > Taxes: two small logs a contractor keeps for tax time.
--   portal_tax_payments  tax the business has paid (estimated payments, a balance with the return...)
--   portal_mileage       business trips: the day, where, why and how many miles
-- Neither one moves money or changes the books. Rows are never removed by the app;
-- one taken off a list is kept with status 'void'.
-- Who can see them: the owner and their office staff. Crew and subcontractors cannot.

create table if not exists public.portal_tax_payments (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid(),
  paid_on     date not null,
  amount      numeric(12,2) not null check (amount > 0 and amount <= 9999999),
  paid_to     text not null default 'federal' check (paid_to in ('federal','state','other')),
  tax_year    smallint not null check (tax_year between 2000 and 2100),
  period      smallint not null default 0 check (period between 0 and 4),
  note        text check (char_length(note) <= 300),
  status      text not null default 'ok' check (status in ('ok','void')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists portal_tax_payments_owner_year on public.portal_tax_payments (owner, tax_year, status);

create table if not exists public.portal_mileage (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid(),
  day         date not null,
  miles       numeric(7,1) not null check (miles > 0 and miles <= 5000),
  place       text not null check (char_length(place) between 1 and 160),
  purpose     text check (char_length(purpose) <= 200),
  job_id      text check (char_length(job_id) <= 80),
  job_name    text check (char_length(job_name) <= 160),
  status      text not null default 'ok' check (status in ('ok','void')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists portal_mileage_owner_day on public.portal_mileage (owner, status, day);

alter table public.portal_tax_payments enable row level security;
alter table public.portal_mileage enable row level security;

revoke all on public.portal_tax_payments from anon, public;
revoke all on public.portal_tax_payments from authenticated;
grant select, insert, update on public.portal_tax_payments to authenticated;
revoke all on public.portal_mileage from anon, public;
revoke all on public.portal_mileage from authenticated;
grant select, insert, update on public.portal_mileage to authenticated;

create policy portal_tax_payments_sel on public.portal_tax_payments for select to authenticated
  using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
create policy portal_tax_payments_ins on public.portal_tax_payments for insert to authenticated
  with check (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
create policy portal_tax_payments_upd on public.portal_tax_payments for update to authenticated
  using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew')
  with check (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');

create policy portal_mileage_sel on public.portal_mileage for select to authenticated
  using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
create policy portal_mileage_ins on public.portal_mileage for insert to authenticated
  with check (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
create policy portal_mileage_upd on public.portal_mileage for update to authenticated
  using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew')
  with check (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');

-- the same "last changed" stamp the bills table uses
create or replace trigger portal_tax_payments_touch before update on public.portal_tax_payments
  for each row execute function public.portal_bills_touch();
create or replace trigger portal_mileage_touch before update on public.portal_mileage
  for each row execute function public.portal_bills_touch();
