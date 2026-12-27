-- weekly backup: leave out the big public-record tables (applied live 2026-12-27)
create or replace function bp_backup.take() returns text language plpgsql security definer set search_path to '' as $function$
declare
  t text; part jsonb; n int; doc jsonb := '{}'::jsonb; nt int := 0; nr int := 0;
  s int := (extract(week from now())::int % 4);
begin
  -- public records that can be downloaded again are left out: hundreds of thousands of rows in one value
  -- ran the server out of memory (2026-12-13 and 12-20). The account links on ca_licenses are kept.
  for t in select tablename from pg_catalog.pg_tables where schemaname = 'public'
      and tablename not in ('ca_licenses', 'ca_license_detail', 'pro_permits', 'pro_extra', 'pro_revoked') order by tablename loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb), count(*) from public.%I x', t) into part, n;
    doc := doc || jsonb_build_object('public.' || t, part); nt := nt + 1; nr := nr + n;
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('lic', x.lic, 'user_id', x.user_id, 'linked_at', x.linked_at, 'linked_by', x.linked_by, 'refused', x.refused)), '[]'::jsonb), count(*)
    into part, n from public.ca_licenses x where x.user_id is not null or x.refused <> '{}';
  doc := doc || jsonb_build_object('public.ca_licenses(links)', part); nt := nt + 1; nr := nr + n;
  foreach t in array array['users', 'identities'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb), count(*) from auth.%I x', t) into part, n;
    doc := doc || jsonb_build_object('auth.' || t, part); nt := nt + 1; nr := nr + n;
  end loop;
  insert into bp_backup.snapshots (slot, taken_at, tables, row_count, data) values (s, now(), nt, nr, doc)
    on conflict (slot) do update set taken_at = excluded.taken_at, tables = excluded.tables, row_count = excluded.row_count, data = excluded.data;
  return format('slot %s: %s tables, %s rows', s, nt, nr);
end $function$;
