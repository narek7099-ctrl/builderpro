-- The contractor check (2026-12-17, owner: "give a purpose to visit our site which doesn't need pictures").
-- The website's front door becomes "Got a quote? Check the contractor before you sign": a homeowner types a
-- license number or a business name and gets a report from public records. Two things are needed here:
--
--   market_contractor_report(lic)  one license in full (the state board's row, its phone and ZIP, and the
--        permit history from pro_facts), so a report opens from a shared link without a search first.
--   market_quote_requests + market_quote_request(r)  "Want quotes from pros with a strong record near you?"
--        at the bottom of a report. The homeowner leaves the job and how to reach them; BuilderPro's owner
--        sees it in the Command Center (cc-requests) and phones contractors by hand. Nothing is texted or
--        emailed by this code. Service role only: the page writes through the function, which checks the
--        fields and limits how many one visitor or network address can send in a day.

create or replace function public.market_contractor_report(p_lic text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when coalesce(p_lic, '') !~ '^[0-9]{3,8}$' then null else (
    select jsonb_build_object(
      'lic', l.lic, 'name', l.name, 'dba', nullif(l.dba, ''), 'city', l.city, 'zip', l.zip, 'phone', l.phone,
      'classes', l.classes, 'status', l.status, 'issued', l.issued, 'expires', l.expires, 'wc', l.wc, 'bonded', l.bonded,
      'as_of', l.loaded_at::date,
      'facts', (select jsonb_build_object('permits', f.permits, 'homes', f.homes, 'recent', f.recent, 'first', f.first_on,
                  'last', f.last_on, 'avg', f.avg_value, 'kinds', f.kinds, 'src', f.src)
                from public.pro_facts f where f.lic = l.lic and f.permits > 0))
    from public.ca_licenses l where l.lic = p_lic) end;
$$;
revoke all on function public.market_contractor_report(text) from public;
grant execute on function public.market_contractor_report(text) to anon, authenticated, service_role;

create table if not exists public.market_quote_requests (
  id         uuid primary key default gen_random_uuid(),
  at         timestamptz not null default now(),
  vid        text not null default '',          -- the visitor's random id from the page (not an account)
  iph        text,                              -- a one-way hash of the network address, for the daily limit
  name       text not null,
  phone      text not null,
  email      text not null default '',
  zip        text not null,
  job        text not null,                     -- "Roof repair"
  details    text not null default '',
  about_lic  text not null default '',          -- the license whose report they were reading, if any
  status     text not null default 'open',      -- open | done
  handled_at timestamptz
);
alter table public.market_quote_requests enable row level security;   -- no policies: the service role only
revoke all on public.market_quote_requests from anon, authenticated;
create index if not exists market_quote_requests_open on public.market_quote_requests (status, at desc);
create index if not exists market_quote_requests_iph on public.market_quote_requests (iph, at desc);

create or replace function public.market_quote_request(r jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vid   text := left(regexp_replace(coalesce(r->>'v', ''), '[^a-z0-9]', '', 'g'), 40);
  v_name  text := btrim(regexp_replace(left(coalesce(r->>'name', ''), 80), '\s+', ' ', 'g'));
  v_phone text := right(regexp_replace(coalesce(r->>'phone', ''), '\D', '', 'g'), 10);
  v_email text := lower(btrim(left(coalesce(r->>'email', ''), 120)));
  v_zip   text := btrim(left(coalesce(r->>'zip', ''), 5));
  v_job   text := btrim(regexp_replace(left(coalesce(r->>'job', ''), 80), '\s+', ' ', 'g'));
  v_det   text := btrim(left(coalesce(r->>'details', ''), 1000));
  v_lic   text := left(regexp_replace(coalesce(r->>'lic', ''), '\D', '', 'g'), 8);
  v_ip    text;
  v_iph   text;
begin
  if length(v_vid) < 8 then return jsonb_build_object('ok', false, 'error', 'Reload the page and try again.'); end if;
  if coalesce((r->>'agree')::boolean, false) is not true then return jsonb_build_object('ok', false, 'error', 'Tick the box so we can contact you about your request.'); end if;
  if length(v_job) < 3 then return jsonb_build_object('ok', false, 'error', 'Tell us what you need done.'); end if;
  if v_zip !~ '^9[0-6][0-9]{3}$' then return jsonb_build_object('ok', false, 'error', 'Add a California ZIP code.'); end if;
  if length(v_name) < 2 then return jsonb_build_object('ok', false, 'error', 'Add your name.'); end if;
  if v_phone !~ '^[2-9][0-9]{2}[2-9][0-9]{6}$' then return jsonb_build_object('ok', false, 'error', 'Add a phone number with the area code.'); end if;
  if v_email <> '' and v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then return jsonb_build_object('ok', false, 'error', 'That email doesn''t look right. You can leave it blank.'); end if;
  if (v_job || ' ' || v_det) ~* '(https?://|www\.)' then return jsonb_build_object('ok', false, 'error', 'Please leave out links.'); end if;

  begin
    v_ip := btrim(split_part(coalesce((current_setting('request.headers', true))::json->>'x-forwarded-for', ''), ',', 1));
  exception when others then v_ip := ''; end;
  v_iph := case when v_ip = '' then null else md5('bp-quotes-2026:' || v_ip) end;

  -- the same person asking again today about the same job: already have it
  if exists (select 1 from market_quote_requests where phone = v_phone and lower(job) = lower(v_job) and at > now() - interval '1 day') then
    return jsonb_build_object('ok', true, 'dup', true, 'la', v_zip ~ '^9(0[0-9]|1[0-8])');
  end if;
  if (select count(*) from market_quote_requests where vid = v_vid and at > now() - interval '1 day') >= 3
     or (v_iph is not null and (select count(*) from market_quote_requests where iph = v_iph and at > now() - interval '1 day') >= 5)
     or (select count(*) from market_quote_requests where at > now() - interval '1 day') >= 300 then
    return jsonb_build_object('ok', false, 'error', 'That''s a lot of requests for one day. Try again tomorrow.');
  end if;

  insert into market_quote_requests (vid, iph, name, phone, email, zip, job, details, about_lic)
  values (v_vid, v_iph, v_name, v_phone, v_email, v_zip, v_job, v_det, v_lic);
  return jsonb_build_object('ok', true, 'la', v_zip ~ '^9(0[0-9]|1[0-8])');
end $$;
revoke all on function public.market_quote_request(jsonb) from public;
grant execute on function public.market_quote_request(jsonb) to anon, authenticated, service_role;
