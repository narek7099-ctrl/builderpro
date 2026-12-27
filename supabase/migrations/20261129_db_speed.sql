-- Database speed (2026-11-29), from the Supabase performance advisor.
-- 1) RLS policies called zero-argument "who am I" functions (auth.uid(), bp_owner(),
--    bp_team_role(), bp_role(), bp_is_sub()) bare, which Postgres may run once per
--    row. Wrapped in (select ...) they run once per query. Same meaning: checked
--    on 5 test users across every table with policies, 0 differences.
--    The originals are kept in bp_backup.policies_20261129.
create schema if not exists bp_backup;
revoke all on schema bp_backup from public, anon, authenticated;
create table if not exists bp_backup.policies_20261129 as
  select schemaname, tablename, policyname, cmd, roles, qual, with_check, now() as saved_at from pg_policies where schemaname = 'public';
do $$
declare p record; q text; c text; re text := '(?<!SELECT )(?<![A-Za-z_.])((?:public\.)?(?:bp_owner|bp_team_role|bp_role|bp_is_sub)\(\)|auth\.(?:uid|jwt|role)\(\))'; n int := 0;
begin
  for p in select schemaname, tablename, policyname, cmd, qual, with_check from pg_policies where schemaname = 'public' loop
    q := case when p.qual is null then null else regexp_replace(p.qual, re, '(select \1)', 'g') end;
    c := case when p.with_check is null then null else regexp_replace(p.with_check, re, '(select \1)', 'g') end;
    if q is distinct from p.qual or c is distinct from p.with_check then
      execute format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename)
        || case when q is not null then ' using (' || q || ')' else '' end
        || case when c is not null then ' with check (' || c || ')' else '' end;
      n := n + 1;
    end if;
  end loop;
  raise notice 'policies rewritten: %', n;
end $$;

-- 2) indexes for foreign keys that had none (joins and deletes on the parent row)
create index if not exists ai_approvals_thread_id_idx on public.ai_approvals(thread_id);
create index if not exists ai_mcp_oauth_state_conn_id_idx on public.ai_mcp_oauth_state(conn_id);
create index if not exists cai_approvals_owner_idx on public.cai_approvals(owner);
create index if not exists cai_approvals_thread_id_idx on public.cai_approvals(thread_id);
create index if not exists employees_team_id_idx on public.employees(team_id);
create index if not exists purchase_orders_list_id_idx on public.purchase_orders(list_id);
create index if not exists purchase_orders_supplier_id_idx on public.purchase_orders(supplier_id);
create index if not exists sub_documents_sub_id_idx on public.sub_documents(sub_id);
create index if not exists team_messages_sender_idx on public.team_messages(sender);
create index if not exists team_threads_created_by_idx on public.team_threads(created_by);
create index if not exists worker_reviews_employee_id_idx on public.worker_reviews(employee_id);
create index if not exists worker_reviews_sub_id_idx on public.worker_reviews(sub_id);
