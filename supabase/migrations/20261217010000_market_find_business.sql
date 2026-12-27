-- Search by business name from the main search box (2026-12-17, owner: "make the search more powerful and
-- better"). The contractor check already finds a business by name (market_license_check); this is the same
-- idea for the search box and its suggestions, with three differences:
--   * every word typed has to be in the name, in any order ("roofing titan" finds Titan Roofing)
--   * businesses near the place being searched come first (same ZIP, then same city, then the same ZIP area)
--   * each row carries its ZIP, phone and permit counts, so it draws as a normal result row
-- Public facts only, all from the state license list and permit records already shown on the site.
create or replace function public.market_find_business(q text, near text default '')
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'extensions'
as $function$
declare
  s text := left(trim(regexp_replace(coalesce(q, ''), '\s+', ' ', 'g')), 80);
  n text := lower(left(trim(coalesce(near, '')), 60));
  z3 text := case when lower(left(trim(coalesce(near, '')), 60)) ~ '^[0-9]{5}$' then left(trim(near), 3) else null end;
  e text;
  w text;
  nm constant text := 'lower(l.name || '' '' || coalesce(l.dba, ''''))';   -- the expression ca_licenses_name_trgm indexes
  cond text := '';
  words int := 0;
  long_word boolean := false;
  out jsonb;
begin
  if length(s) < 3 or s ~ '^[0-9 -]+$' then return '[]'::jsonb; end if;
  e := lower(replace(replace(replace(s, '\', '\\'), '%', '\%'), '_', '\_'));
  -- one LIKE per word, ANDed: that form uses the trigram index ("like all (array)" does not, and timed out)
  foreach w in array regexp_split_to_array(e, '[^a-z0-9&\\%_]+') loop
    if length(w) >= 2 and w not in ('the', 'and', 'inc', 'llc', 'co', 'of', 'dba') then
      words := words + 1;
      if length(w) >= 3 then long_word := true; end if;
      cond := cond || case when cond = '' then '' else ' and ' end || format('%s like %L', nm, '%' || w || '%');
    end if;
  end loop;
  if words = 0 or words > 6 or not long_word then return '[]'::jsonb; end if;
  execute format($q$
    select coalesce(jsonb_agg(to_jsonb(x) - 'rk' order by x.rk desc, x.issued asc nulls last), '[]'::jsonb) from (
      select d.*, (select jsonb_build_object('permits', f.permits, 'homes', f.homes, 'recent', f.recent) from public.pro_facts f where f.lic = d.lic and f.permits > 0) as facts
      from (
        select distinct on (c.lic) c.* from (
          (select l.lic, l.name, nullif(l.dba, '') as dba, l.city, l.zip, l.phone, l.classes, l.issued, l.expires, l.wc, l.bonded,
                  (case when l.zip = $1 then 5 when lower(l.city) = $1 then 4 else 3 end) + (case when lower(l.name) like $3 || '%%' then 1 else 0 end) as rk
           from public.ca_licenses l
           where %1$s
             and $1 <> '' and (($2 is not null and l.zip like $2 || '%%') or lower(l.city) = $1)
           limit 200)
          union all
          (select l.lic, l.name, nullif(l.dba, '') as dba, l.city, l.zip, l.phone, l.classes, l.issued, l.expires, l.wc, l.bonded,
                  (case when lower(l.name) like $3 || '%%' then 1 else 0 end) as rk
           from public.ca_licenses l
           where %1$s
           limit 400)
        ) c
        order by c.lic, c.rk desc) d
      order by d.rk desc, d.issued asc nulls last
      limit 12) x
  $q$, cond) into out using n, z3, e;
  return out;
end;
$function$;
grant execute on function public.market_find_business(text, text) to anon, authenticated;
