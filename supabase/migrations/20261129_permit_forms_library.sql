-- Shared library of cities' permit application forms, found once and reused for every contractor
-- (supabase/functions/permit-form). Read and written only by that function (service role).
create table if not exists public.permit_forms (
  id uuid primary key default gen_random_uuid(),
  place text not null,            -- normalized "burbank, ca"
  kind text not null,             -- permit-kit kind key (roof, elec, ...) or '*' for every kind
  status text not null default 'found',  -- found | page_only | none
  title text, issuer text,
  pdf_url text, page_url text, portal_url text, note text,
  storage_path text,
  source text not null default 'search', -- search | seed
  checked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (place, kind)
);
alter table public.permit_forms enable row level security;
insert into storage.buckets (id, name, public)
select 'permit-forms', 'permit-forms', false
where not exists (select 1 from storage.buckets where id = 'permit-forms');
-- seeded by hand (no search needed): Burbank, Pasadena, Glendale, Sacramento, Pleasanton, Carpinteria
