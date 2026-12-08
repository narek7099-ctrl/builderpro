-- Private links for order lists and inspection reports (2026-12-08: "make sure everything is
-- shareable through our software and outside of it").
-- A row is a snapshot of the document at the time it was shared; sharing again refreshes it
-- under the same link. Anyone with the token can read it through the doc-view function
-- (builderpro-os.com/doc.html#<token>); nothing reads this table without signing in.
create table if not exists public.shared_docs (
  token        text primary key check (token ~ '^[a-f0-9]{24,64}$'),
  owner        uuid not null default public.bp_owner(),
  kind         text not null check (kind in ('order_list', 'inspection')),
  ref          text not null check (length(ref) <= 200),
  title        text not null default '' check (length(title) <= 200),
  payload      jsonb not null default '{}'::jsonb check (pg_column_size(payload) < 400000),
  enabled      boolean not null default true,
  views        integer not null default 0,
  last_seen_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index if not exists shared_docs_owner_ref on public.shared_docs (owner, kind, ref);
alter table public.shared_docs enable row level security;
create policy shared_docs_own on public.shared_docs for all
  using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew' and not (select public.bp_is_sub()))
  with check (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew' and not (select public.bp_is_sub()));
revoke all on public.shared_docs from anon;
grant select, insert, update, delete on public.shared_docs to authenticated;
