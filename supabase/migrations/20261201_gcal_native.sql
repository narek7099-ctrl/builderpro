-- Google Calendar on BuilderPro's own calendar (2026-12-01): a Google event the
-- contractor marks "customer appointment" becomes a row in appointments; this
-- links the two so moving or deleting it in Google follows (functions/gcal).
alter table public.gcal_events add column if not exists bp_appt_id uuid;
create index if not exists gcal_events_owner_time on public.gcal_events (owner, starts_at);
