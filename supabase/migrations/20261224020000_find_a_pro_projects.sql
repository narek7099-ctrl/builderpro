-- Find a Pro: a project portfolio and a tagline on each listing (2026-12-24).
-- Both are typed in Settings -> Find a Pro listing (client_settings.data.company.projects / .tagline).
-- Only photos in our own public client-logos bucket are kept, and a project without a photo stays off the public listing.
alter table public.bp_directory
  add column if not exists projects jsonb not null default '[]',
  add column if not exists tagline text not null default '';

create or replace function public.bp_dir_projects(p jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(x.o order by x.i), '[]'::jsonb) from (
    select t.i, jsonb_build_object(
      'id', left(coalesce(t.e->>'id', t.i::text), 24),
      'title', left(btrim(t.e->>'title'), 80),
      'about', left(btrim(coalesce(t.e->>'about', '')), 600),
      'service', left(btrim(coalesce(t.e->>'service', '')), 60),
      'city', left(btrim(coalesce(t.e->>'city', '')), 60),
      'cost', left(btrim(coalesce(t.e->>'cost', '')), 40),
      'time', left(btrim(coalesce(t.e->>'time', '')), 40),
      'year', case when coalesce(t.e->>'year', '') ~ '^(19|20)\d\d$' then t.e->>'year' else '' end,
      'photos', ph.a) o
    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality t(e, i)
    cross join lateral (
      select coalesce(jsonb_agg(q.u order by q.k), '[]'::jsonb) a from (
        select u, k from jsonb_array_elements_text(case when jsonb_typeof(t.e->'photos') = 'array' then t.e->'photos' else '[]'::jsonb end) with ordinality z(u, k)
         where u like 'https://ttzwzouhiwdwamuimhpo.supabase.co/storage/v1/object/public/client-logos/%' and length(u) < 400
         order by k limit 8) q) ph
    where jsonb_typeof(t.e) = 'object' and btrim(coalesce(t.e->>'title', '')) <> '' and jsonb_array_length(ph.a) > 0
    order by t.i limit 12) x
$$;
revoke all on function public.bp_dir_projects(jsonb) from public, anon, authenticated;

-- bp_dir_sync also copies them to the listing (the rest of the function is unchanged)
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.bp_dir_sync(uuid)'::regprocedure);
  if d like '%bp_dir_projects%' then return; end if;
  n := replace(d, 'photos, license, block_reason, updated_at)', 'photos, projects, tagline, license, block_reason, updated_at)');
  n := replace(n, 'v_listed, v_yelp, ph, left(', 'v_listed, v_yelp, ph, public.bp_dir_projects(co->''projects''), left(btrim(coalesce(co->>''tagline'', '''')), 90), left(');
  n := replace(n, 'photos = excluded.photos,', 'photos = excluded.photos, projects = excluded.projects, tagline = excluded.tagline,');
  if n not like '%photos, projects, tagline, license%' or n not like '%public.bp_dir_projects(co%' or n not like '%projects = excluded.projects%' then
    raise exception 'bp_dir_sync changed shape: nothing applied';
  end if;
  execute n;
end $do$;
