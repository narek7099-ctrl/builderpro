-- "Project page ready" (2026-12-01): when a project is made, record a project_created
-- event next to the homeowner link the same trigger already makes. functions/automations
-- sends the welcome (email, and a text once the business number is live) when the
-- contractor has that automation on. Only active projects that are new in this save,
-- not samples (bp_ghl_event skips those). Nothing is sent by the database itself.
create or replace function public.bp_portal_auto_link() returns trigger
language plpgsql security definer set search_path = public as $$
declare j jsonb; jid text;
begin
  for j in
    select e
      from jsonb_array_elements(case when jsonb_typeof(new.jobs) = 'array' then new.jobs else '[]'::jsonb end) e
     where coalesce(e->>'id', '') <> ''
       and coalesce(e->>'sample', '') not in ('true', '1')
       and (tg_op = 'INSERT' or jsonb_typeof(old.jobs) <> 'array'
            or not exists (select 1 from jsonb_array_elements(old.jobs) o where o->>'id' = e->>'id'))
  loop
    jid := j->>'id';
    insert into public.customer_portal_links (owner, job_id) values (new.owner, jid) on conflict do nothing;
    if coalesce(j->>'status', 'active') = 'active' then
      perform public.bp_ghl_event(new.owner, 'project_created', j, 'created:' || jid);
    end if;
  end loop;
  return null;
exception when others then
  raise warning 'bp_portal_auto_link: %', sqlerrm;
  return null;
end $$;
revoke all on function public.bp_portal_auto_link() from public, anon, authenticated;
