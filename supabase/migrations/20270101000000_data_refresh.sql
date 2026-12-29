-- Contractor records recheck themselves every 3 hours.
--   data-refresh (edge function) is called by .github/workflows/data-refresh.yml on main; it proves who it is
--   with GitHub's own signed token, so no key is stored anywhere.
--   The state's license file is new about once a week and its site cuts long downloads off, so a load may take
--   several runs: data_checks remembers how far the current file got (the file is in license-number order).
--   Only rows that differ are written: the database is on a small plan.

create table if not exists public.data_checks (
  src         text primary key,              -- 'lic' (state license file), 'sf', 'la2', 'sdc', 'marin'
  checked_at  timestamptz not null default now(),
  source_date date,                          -- newest change in the source, by its own dates
  through     text not null default '',      -- lic: loaded up to this license number (text order)
  complete    boolean not null default false,
  tried_at    timestamptz,                   -- last full download attempt
  stamp       text not null default '',      -- permits: the source's own "last updated" mark
  changed     integer not null default 0     -- rows written from the current source file
);
alter table public.data_checks enable row level security;   -- no policies: service role and the functions below
revoke all on public.data_checks from public, anon, authenticated;
grant select, insert, update on public.data_checks to service_role;

-- up to 2,000 license rows (cleaned by the edge function). p_dry only counts what would change.
create or replace function public.ca_refresh_rows(p jsonb, p_date date, p_dry boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_d int := 0; v_l int := 0; v_at timestamptz := p_date + time '12:00' at time zone 'UTC';
begin
  if pg_database_size(current_database()) > 6000::bigint * 1024 * 1024 then   -- Pro plan since 2026-12-29 (8 GB included); was 490 MB on the free plan
    raise exception 'database nearly full: not loading';
  end if;
  create temp table if not exists _r (like public.ca_license_detail) on commit drop;
  create temp table if not exists _n (lic text primary key, norms text[]) on commit drop;
  truncate _r, _n;
  insert into _r select (jsonb_populate_record(null::public.ca_license_detail, x || jsonb_build_object('loaded_at', v_at))).* from jsonb_array_elements(p) x;
  insert into _n select x->>'lic', array(select jsonb_array_elements_text(x->'norms')) from jsonb_array_elements(p) x;
  if p_dry then
    select count(*) into v_d from _r r left join ca_license_detail t using (lic)
      where t.lic is null or (to_jsonb(r) - 'loaded_at') is distinct from (to_jsonb(t) - 'loaded_at');
    select count(*) into v_l from _r r join _n n using (lic) left join ca_licenses t using (lic)
      where (t.lic is null and r.status in ('CLEAR','ACTIVE') and r.expires >= current_date)
         or (t.lic is not null and (t.name, t.norms, t.city, t.zip, t.county, t.phone, t.classes, t.status, t.issued, t.expires, t.wc, t.bonded)
             is distinct from (r.name, n.norms, r.city, r.zip, r.county, r.phone, r.classes, r.status, r.issued, r.expires,
               case when r.wc_type = '' then '' when r.wc_type ~* 'exempt' then 'exempt' else 'insured' end, r.cb_co <> ''));
    return jsonb_build_object('detail', v_d, 'licenses', v_l);
  end if;

  insert into ca_license_detail select r.* from _r r left join ca_license_detail t using (lic)
    where t.lic is null or (to_jsonb(r) - 'loaded_at') is distinct from (to_jsonb(t) - 'loaded_at')
  on conflict (lic) do update set
    name=excluded.name, city=excluded.city, zip=excluded.zip, county=excluded.county, phone=excluded.phone, classes=excluded.classes,
    issued=excluded.issued, expires=excluded.expires, status=excluded.status, status2=excluded.status2, btype=excluded.btype,
    reissued=excluded.reissued, inactive_on=excluded.inactive_on, reactive_on=excluded.reactive_on, pend_susp=excluded.pend_susp,
    pend_class=excluded.pend_class, asbestos=excluded.asbestos, wc_type=excluded.wc_type, wc_co=excluded.wc_co, wc_from=excluded.wc_from,
    wc_to=excluded.wc_to, wc_cancel=excluded.wc_cancel, wc_susp=excluded.wc_susp, cb_co=excluded.cb_co, cb_from=excluded.cb_from,
    cb_cancel=excluded.cb_cancel, cb_amount=excluded.cb_amount, lb_co=excluded.lb_co, lb_from=excluded.lb_from, lb_cancel=excluded.lb_cancel,
    lb_amount=excluded.lb_amount, db_co=excluded.db_co, db_from=excluded.db_from, db_cancel=excluded.db_cancel, db_amount=excluded.db_amount,
    db_required=excluded.db_required, db_reason=excluded.db_reason, db_case=excluded.db_case, updated=excluded.updated, loaded_at=excluded.loaded_at;
  get diagnostics v_d = row_count;

  -- the search list: a license in good standing is added; one already there always follows the state
  -- (the search only shows status CLEAR or ACTIVE, not expired). Links to accounts are never touched.
  insert into ca_licenses (lic, name, norms, city, zip, county, phone, classes, status, issued, expires, wc, bonded, loaded_at)
    select r.lic, r.name, n.norms, r.city, r.zip, r.county, r.phone, r.classes, r.status, r.issued, r.expires,
      case when r.wc_type = '' then '' when r.wc_type ~* 'exempt' then 'exempt' else 'insured' end, r.cb_co <> '', v_at
    from _r r join _n n using (lic)
    where (r.status in ('CLEAR','ACTIVE') and r.expires >= current_date) or exists (select 1 from ca_licenses l where l.lic = r.lic)
  on conflict (lic) do update set
    name=excluded.name, norms=excluded.norms, city=excluded.city, zip=excluded.zip, county=excluded.county, phone=excluded.phone,
    classes=excluded.classes, status=excluded.status, issued=excluded.issued, expires=excluded.expires, wc=excluded.wc,
    bonded=excluded.bonded, loaded_at=excluded.loaded_at
  where (ca_licenses.name, ca_licenses.norms, ca_licenses.city, ca_licenses.zip, ca_licenses.county, ca_licenses.phone, ca_licenses.classes,
         ca_licenses.status, ca_licenses.issued, ca_licenses.expires, ca_licenses.wc, ca_licenses.bonded)
    is distinct from (excluded.name, excluded.norms, excluded.city, excluded.zip, excluded.county, excluded.phone, excluded.classes,
         excluded.status, excluded.issued, excluded.expires, excluded.wc, excluded.bonded);
  get diagnostics v_l = row_count;
  return jsonb_build_object('detail', v_d, 'licenses', v_l);
end $$;
revoke all on function public.ca_refresh_rows(jsonb, date, boolean) from public, anon, authenticated;
grant execute on function public.ca_refresh_rows(jsonb, date, boolean) to service_role;

-- for the report: how current one license's state record is, and when each source was last looked at
create or replace function public.market_data_checked(p_lic text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'as_of', (select source_date from data_checks where src = 'lic' and (complete or p_lic collate "C" <= through collate "C")),
    'checked_at', (select checked_at from data_checks where src = 'lic'),
    'permits_at', (select max(checked_at) from data_checks where src <> 'lic'));
$$;
revoke all on function public.market_data_checked(text) from public;
grant execute on function public.market_data_checked(text) to anon, authenticated, service_role;

-- a permit row that comes back the same is not written again
create or replace function public.pro_permits_same() returns trigger language plpgsql set search_path = public as $$
begin
  if (to_jsonb(new) - 'updated_at') = (to_jsonb(old) - 'updated_at') then return null; end if;
  return new;
end $$;
create or replace trigger pro_permits_same before update on public.pro_permits for each row execute function public.pro_permits_same();

-- reuse freed space early instead of growing
alter table public.ca_licenses set (autovacuum_vacuum_scale_factor = 0.02);
alter table public.ca_license_detail set (autovacuum_vacuum_scale_factor = 0.02);
alter table public.pro_permits set (autovacuum_vacuum_scale_factor = 0.05);

-- San Diego County and Marin permits: every 3 hours instead of every Monday, and note the check
select cron.alter_job(jobid, schedule := '41 */3 * * *',
  command := rtrim(command, E'; \n') || E';\ninsert into public.data_checks (src, checked_at) values (''sdc'', now()), (''marin'', now()) on conflict (src) do update set checked_at = excluded.checked_at;')
from cron.job where jobname = 'pro-facts-weekly' and command not like '%data_checks%';

-- look the sent rows up by license number; the planner otherwise read both whole tables for every batch
alter function public.ca_refresh_rows(jsonb, date, boolean) set enable_hashjoin = off;
alter function public.ca_refresh_rows(jsonb, date, boolean) set enable_mergejoin = off;
alter function public.ca_refresh_rows(jsonb, date, boolean) set enable_seqscan = off;
