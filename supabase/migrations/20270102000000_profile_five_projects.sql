-- Find a Pro profile (owner, 2026-12-29): the public page shows the five latest projects, each with up to five photos.
-- Same function as 20261224020000_find_a_pro_projects.sql with the two limits lowered (was 12 projects, 8 photos).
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
         order by k limit 5) q) ph
    where jsonb_typeof(t.e) = 'object' and btrim(coalesce(t.e->>'title', '')) <> '' and jsonb_array_length(ph.a) > 0
    order by t.i limit 5) x
$$;
revoke all on function public.bp_dir_projects(jsonb) from public, anon, authenticated;
