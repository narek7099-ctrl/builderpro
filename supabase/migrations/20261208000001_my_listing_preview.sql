-- Settings > Find a Pro listing shows a live preview of the listing (2026-12-08).
-- The owner's own status call also returns the parts only the server knows:
-- the listing id (for "open my real listing") and the review numbers.
create or replace function public.bp_my_listing() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('listed', d.listed, 'block', d.block_reason, 'hidden', d.hidden_at is not null,
    'id', d.id,
    'bp_rating', d.bp_rating, 'bp_count', d.bp_count,
    'yelp_rating', case when coalesce((d.yelp->>'count')::int, 0) > 0 then (d.yelp->>'rating')::numeric end,
    'yelp_count', coalesce((d.yelp->>'count')::int, 0))
    from public.bp_directory d where d.user_id = public.bp_owner();
$$;
revoke execute on function public.bp_my_listing() from public, anon;
grant execute on function public.bp_my_listing() to authenticated;
