-- A tracking number for every payment (owner, 2026-12-26). One permanent line per money movement; lines are only ever
-- added (an undo is its own line with a minus amount). Card and bank payments, and invoices marked paid, add themselves
-- through triggers. What the contractor records by hand in the app comes through money_log_add.
create table if not exists public.money_log (
  id bigint generated always as identity primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  ref text not null unique,
  dir text not null default 'in' check (dir in ('in','out')),
  amount numeric(14,2) not null check (amount <> 0),
  method text not null default '',
  who text not null default '',
  note text not null default '',
  job_id text,
  invoice_id uuid,
  invoice_no bigint,
  src text,
  made_by uuid,
  at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (owner, src)
);
create index if not exists money_log_owner_idx on public.money_log (owner, at desc);
create index if not exists money_log_invoice_idx on public.money_log (invoice_id) where invoice_id is not null;
alter table public.money_log enable row level security;
revoke all on public.money_log from anon, authenticated;
grant select on public.money_log to authenticated;
create policy money_log_read on public.money_log for select to authenticated
  using (owner = (select public.bp_owner()) and (select public.bp_team_role()) <> 'crew' and not (select public.bp_is_sub()));

-- BP-7K4M-92QX: no 0/O or 1/I/L, so it can be read out over the phone
create or replace function public.bp_money_ref() returns text language plpgsql volatile security definer set search_path = public as $$
declare a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; r text; i int;
begin
  loop
    r := '';
    for i in 1..8 loop r := r || substr(a, 1 + floor(random() * 31)::int, 1); end loop;
    r := 'BP-' || left(r, 4) || '-' || right(r, 4);
    exit when not exists (select 1 from public.money_log where ref = r);
  end loop;
  return r;
end $$;

-- a card or bank payment that went through. Never allowed to get in the way of the payment itself.
create or replace function public.money_log_stripe() returns trigger language plpgsql security definer set search_path = public as $$
declare v record; j text;
begin
  if new.status <> 'succeeded' or coalesce(new.amount, 0) = 0 then return new; end if;
  if new.invoice_ref ~ '^[0-9]{1,12}$' then
    select id, number::bigint as number, job_id::text as job_id, customer::text as customer, title::text as title into v from public.invoices where owner = new.owner and number = new.invoice_ref::bigint limit 1;
  else
    select null::uuid id, null::bigint number, null::text job_id, null::text customer, null::text title into v;
  end if;
  j := coalesce(v.job_id, case when new.invoice_ref like 'portal:%' then left(substr(new.invoice_ref, 8), 80) end, new.job_id::text);
  insert into public.money_log (owner, ref, dir, amount, method, who, note, job_id, invoice_id, invoice_no, src, at)
  values (new.owner, public.bp_money_ref(), 'in', round(new.amount / 100.0, 2), 'online', left(coalesce(nullif(v.customer, ''), new.customer_name, ''), 120),
    left(coalesce(nullif(v.title, ''), new.description, ''), 200), j, v.id, v.number, 'pi:' || new.payment_intent, coalesce(new.paid_at, now()))
  on conflict do nothing;
  return new;
exception when others then
  raise warning 'money_log_stripe: %', sqlerrm; return new;
end $$;
create or replace trigger money_log_stripe after insert on public.stripe_payments for each row execute function public.money_log_stripe();

-- an invoice marked paid by hand (functions/invoices writes each one on the invoice)
create or replace function public.money_log_invoice() returns trigger language plpgsql security definer set search_path = public as $$
declare i int; e jsonb;
begin
  if jsonb_typeof(new.audit) <> 'array' or jsonb_typeof(old.audit) <> 'array' then return new; end if;
  for i in jsonb_array_length(old.audit) .. jsonb_array_length(new.audit) - 1 loop
    e := new.audit -> i;
    if e ->> 'event' = 'marked_paid' and coalesce((e ->> 'amount')::numeric, 0) <> 0 then
      insert into public.money_log (owner, ref, dir, amount, method, who, note, job_id, invoice_id, invoice_no, src, made_by, at)
      values (new.owner, public.bp_money_ref(), 'in', round((e ->> 'amount')::numeric, 2), left(coalesce(e ->> 'method', 'other'), 30), left(new.customer, 120), left(new.title, 200),
        new.job_id, new.id, new.number, 'inv:' || new.id || ':' || i, case when e ->> 'by' ~ '^[0-9a-f-]{36}$' then (e ->> 'by')::uuid end, now())
      on conflict do nothing;
    end if;
  end loop;
  return new;
exception when others then
  raise warning 'money_log_invoice: %', sqlerrm; return new;
end $$;
create or replace trigger money_log_invoice after update of audit on public.invoices for each row execute function public.money_log_invoice();

-- recorded by hand in the app. The app makes the number, so it can show it at once and work without a signal;
-- sending the same one twice changes nothing.
create or replace function public.money_log_add(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare o uuid := public.bp_owner(); r text := upper(coalesce(p ->> 'ref', '')); n numeric; t timestamptz; k int;
begin
  if auth.uid() is null or public.bp_team_role() = 'crew' or public.bp_is_sub() then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if r !~ '^BP-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$' then return jsonb_build_object('ok', false, 'error', 'bad_ref'); end if;
  if coalesce(p ->> 'amount', '') !~ '^-?[0-9]{1,9}(\.[0-9]{1,2})?$' then return jsonb_build_object('ok', false, 'error', 'bad_amount'); end if;
  n := (p ->> 'amount')::numeric;
  if n = 0 then return jsonb_build_object('ok', false, 'error', 'bad_amount'); end if;
  begin t := (p ->> 'at')::timestamptz; exception when others then t := null; end;
  if t is null or t > now() or t < now() - interval '30 days' then t := now(); end if;
  if (select count(*) from public.money_log where owner = o and created_at > now() - interval '1 hour') >= 600 then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
  insert into public.money_log (owner, ref, dir, amount, method, who, note, job_id, made_by, at)
  values (o, r, case when p ->> 'dir' = 'out' then 'out' else 'in' end, n, left(coalesce(p ->> 'method', ''), 30), left(coalesce(p ->> 'who', ''), 120), left(coalesce(p ->> 'note', ''), 200),
    nullif(left(coalesce(p ->> 'job_id', ''), 80), ''), auth.uid(), t)
  on conflict do nothing;
  get diagnostics k = row_count;
  return jsonb_build_object('ok', k = 1 or exists (select 1 from public.money_log where ref = r and owner = o), 'ref', r);
end $$;

create or replace function public.money_log_list(p_job text default null, p_limit int default 300) returns setof public.money_log
language sql stable security invoker set search_path = public as $$
  select * from public.money_log where owner = (select public.bp_owner()) and (p_job is null or job_id = p_job) order by at desc, id desc limit least(greatest(coalesce(p_limit, 300), 1), 1000)
$$;

-- the numbers on one invoice: for the office, or the employee who took the payment
create or replace function public.money_log_invoice_refs(p_invoice uuid) returns table (ref text, amount numeric, method text, at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.ref, m.amount, m.method, m.at from public.money_log m join public.invoices v on v.id = m.invoice_id
  where v.id = p_invoice and auth.uid() is not null and v.owner = public.bp_owner() and not public.bp_is_sub()
    and (public.bp_team_role() <> 'crew' or v.audit -> 0 ->> 'by' = auth.uid()::text) order by m.at desc
$$;
-- the customer, with the private link to their invoice
create or replace function public.money_log_receipt(p_token text) returns table (ref text, amount numeric, at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.ref, m.amount, m.at from public.invoices v join public.money_log m on m.invoice_id = v.id where p_token ~ '^[a-f0-9]{40}$' and v.token = p_token order by m.at
$$;

revoke all on function public.bp_money_ref(), public.money_log_stripe(), public.money_log_invoice(), public.money_log_add(jsonb), public.money_log_list(text, int), public.money_log_invoice_refs(uuid), public.money_log_receipt(text) from public, anon, authenticated;
grant execute on function public.money_log_add(jsonb), public.money_log_list(text, int), public.money_log_invoice_refs(uuid) to authenticated;
grant execute on function public.money_log_receipt(text) to anon, authenticated;
