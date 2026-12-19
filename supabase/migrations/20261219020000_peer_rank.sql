-- "How they compare": where a contractor's permit record sits among the others in the same permit source.
-- A report shows it as "more permits than 96% of the contractors with permits in Los Angeles". Sources are
-- ranked one at a time because they cover different years (Los Angeles 2013 to 2023, San Francisco from 1993),
-- so a count from one is not comparable with a count from another. The license's biggest source is used.
-- Sign-off (permits closed with a final inspection, of the permits old enough to judge) is ranked among
-- contractors with at least 10 judged permits there, and only when this one has 10 too.
-- Returns counts only; the page works out the percentages. Null when the license has no permits on record.
create index if not exists pro_permits_src_permits_idx on public.pro_permits (src, permits);

create or replace function public.market_peer_rank(p_lic text)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with me as (
    select src, permits, coalesce(judged, 0) as judged, coalesce(done, 0) as done
    from public.pro_permits
    where lic = regexp_replace(left(coalesce(p_lic, ''), 12), '^0+', '') and permits > 0
    order by permits desc, src limit 1
  )
  -- one pass over the source's rows; shares are compared cross-multiplied, in whole numbers
  select jsonb_build_object(
    'src', me.src, 'mine', me.permits,
    'n', count(*),
    'below', count(*) filter (where p.permits < me.permits),
    'same', count(*) filter (where p.permits = me.permits),
    'so_n', case when me.judged >= 10 then count(*) filter (where p.judged >= 10) end,
    'so_below', case when me.judged >= 10 then count(*) filter (where p.judged >= 10 and p.done::bigint * me.judged < me.done::bigint * p.judged) end,
    'so_pct', case when me.judged >= 10 then round(100.0 * me.done / me.judged) end
  )
  from me join public.pro_permits p on p.src = me.src and p.permits > 0
  group by me.src, me.permits, me.judged, me.done;
$function$;
revoke all on function public.market_peer_rank(text) from public;
grant execute on function public.market_peer_rank(text) to anon, authenticated;
