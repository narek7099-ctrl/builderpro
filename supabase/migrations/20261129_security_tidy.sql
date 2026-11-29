-- Security tidy (2026-11-29), from the Supabase security advisor.
-- Trigger functions are only ever run by their triggers, so nobody needs to
-- call them over the API. bp_crew_sees_asset2 is used inside RLS policies, so
-- signed-in users keep EXECUTE; signed-out visitors don't need it.
revoke execute on function public.bp_asset_follow_employee() from public, anon, authenticated;
revoke execute on function public.bp_asset_self_assign() from public, anon, authenticated;
revoke execute on function public.bp_employee_assets_follow() from public, anon, authenticated;
revoke execute on function public.bp_crew_sees_asset2(uuid) from public, anon;
grant execute on function public.bp_crew_sees_asset2(uuid) to authenticated;
-- a fixed search_path, like every other function here
alter function public.review_requests_guard() set search_path = public;
