-- Bills a contractor owes (supplier invoices, rent, insurance...), with a due date.
-- An unpaid bill is not an expense yet: marking it paid books the expense in Finances
-- (the browser does that through the normal finance save). Rows are never removed by
-- the app; a bill taken off the list is kept with status 'void'.
-- Who can see them: the owner and their office staff. Crew and subcontractors cannot.

create table if not exists public.portal_bills (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid(),
  vendor      text not null check (char_length(vendor) between 1 and 120),
  amount      numeric(12,2) not null check (amount > 0 and amount <= 9999999),
  due         date not null,
  category    text not null default 'Other' check (char_length(category) <= 40),
  job_id      text check (char_length(job_id) <= 80),
  job_name    text check (char_length(job_name) <= 160),
  note        text check (char_length(note) <= 500),
  repeat      text check (repeat in ('weekly','monthly','yearly')),
  status      text not null default 'open' check (status in ('open','paid','void')),
  paid_at     timestamptz,
  paid_with   text check (char_length(paid_with) <= 60),
  book_key    text check (char_length(book_key) <= 80),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists portal_bills_owner_due on public.portal_bills (owner, status, due);

alter table public.portal_bills enable row level security;

revoke all on public.portal_bills from anon, public;
revoke all on public.portal_bills from authenticated;
grant select, insert, update on public.portal_bills to authenticated;

create policy portal_bills_sel on public.portal_bills for select to authenticated
  using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
create policy portal_bills_ins on public.portal_bills for insert to authenticated
  with check (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');
create policy portal_bills_upd on public.portal_bills for update to authenticated
  using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew')
  with check (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew');

create or replace function public.portal_bills_touch() returns trigger
  language plpgsql set search_path = public as
$$ begin new.updated_at := now(); return new; end $$;

create or replace trigger portal_bills_touch before update on public.portal_bills
  for each row execute function public.portal_bills_touch();

-- a trigger function: nobody needs to call it
revoke execute on function public.portal_bills_touch() from public, anon, authenticated;
