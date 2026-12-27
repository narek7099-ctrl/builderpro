-- BuilderPro's own invoices (2026-12-01): no HighLevel.
-- Written only by functions/invoices (service role); the customer opens one by its
-- token (#inv=<token>) through that function. RLS on with no policies: no browser
-- reads or writes this table directly.
create table if not exists public.invoices (
  id uuid default gen_random_uuid() not null primary key,
  owner uuid not null,
  number integer not null,
  job_id text,
  contact_id text,
  title text default 'Invoice' not null,
  kind text default 'full' not null,          -- deposit | progress | final | full
  items jsonb default '[]'::jsonb not null,
  subtotal numeric default 0 not null,
  discount numeric default 0 not null,
  total numeric default 0 not null,
  paid numeric default 0 not null,
  status text default 'sent' not null,         -- draft | sent | viewed | partial | paid | void
  due_date date,
  note text default '' not null,
  customer text default '' not null,
  email text default '' not null,
  phone text default '' not null,
  via text default 'email' not null,
  token text not null unique,
  sent_at timestamptz,
  viewed_at timestamptz,
  paid_at timestamptz,
  reminded_at timestamptz,
  estimate_id uuid,
  audit jsonb default '[]'::jsonb not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  unique (owner, number)
);
create index if not exists invoices_owner_idx on public.invoices (owner, created_at desc);
create index if not exists invoices_job_idx on public.invoices (owner, job_id);
alter table public.invoices enable row level security;
