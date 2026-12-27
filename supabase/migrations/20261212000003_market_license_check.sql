-- Homeowners' license check on the website (site/market.html, 2026-12-12): type a license number or a business
-- name, see what the California Contractors State License Board's public list says. Only licenses in good
-- standing are loaded into ca_licenses, so "not found" means "not active under that name or number", and the
-- page says so and links to the board's own lookup. Public data only: no phone numbers, no linked accounts.
create extension if not exists pg_trgm with schema extensions;

create index if not exists ca_licenses_name_trgm on public.ca_licenses
  using gin (lower(name || ' ' || coalesce(dba, '')) extensions.gin_trgm_ops);

create or replace function public.market_license_check(q text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  s text := left(trim(regexp_replace(coalesce(q, ''), '\s+', ' ', 'g')), 80);
  e text;
  out jsonb;
begin
  if s ~ '^[0-9]{3,8}$' then
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into out from (
      select lic, name, nullif(dba, '') as dba, city, classes, status, issued, expires, wc, bonded
      from public.ca_licenses where lic = s) x;
    return out;
  end if;
  if length(s) < 3 or s ~ '^[0-9 -]+$' then return '[]'::jsonb; end if;
  e := lower(replace(replace(replace(s, '\', '\\'), '%', '\%'), '_', '\_'));
  -- a short, common word matches thousands: take a few hundred, then put the best first
  select coalesce(jsonb_agg(to_jsonb(x) - 'starts' order by x.starts desc, x.issued asc nulls last), '[]'::jsonb) into out from (
    select * from (
      select lic, name, nullif(dba, '') as dba, city, classes, status, issued, expires, wc, bonded,
             (lower(name) like e || '%') as starts
      from public.ca_licenses
      where lower(name || ' ' || coalesce(dba, '')) like '%' || e || '%'
      limit 400) c
    order by starts desc, issued asc nulls last
    limit 8) x;
  return out;
end;
$$;

revoke all on function public.market_license_check(text) from public;
grant execute on function public.market_license_check(text) to anon, authenticated;
