-- Saved pros on the BuilderPro website (site/market.html, 2026-12-10): one row per homeowner holding the
-- pros they hearted (a small snapshot of each, so the Saved page draws without a search). Only the
-- homeowner can read or change their own row. Nothing else reads it.
create table if not exists public.homeowner_saves (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  pros       jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  constraint homeowner_saves_list check (jsonb_typeof(pros) = 'array' and jsonb_array_length(pros) <= 200)
);
alter table public.homeowner_saves enable row level security;
revoke all on public.homeowner_saves from public, anon, authenticated;
grant select, insert, update on public.homeowner_saves to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'homeowner_saves' and policyname = 'homeowner saves: own row') then
    create policy "homeowner saves: own row" on public.homeowner_saves for all to authenticated
      using (user_id = auth.uid()) with check (user_id = auth.uid());
  end if;
end $$;
