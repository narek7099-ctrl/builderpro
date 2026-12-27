-- Launch risks 9-14 (2026-12-02)
-- 9  Calls work the day a number is connected; texting waits for carrier approval (A2P 10DLC).
--    text_numbers.live = calls (Lisa answers); text_numbers.texts_ok = texts can go out.
-- 13/14  Fixed monthly costs and per-use prices live in ai_config so the Command Center's
--    Money page can show real profit and warn when a price change eats a plan's margin.
-- 12 The "before launch" ownership checklist (accounts that must move to the LLC).

alter table public.text_numbers add column if not exists texts_ok boolean not null default true;   -- rows from before: texting was already on
alter table public.text_numbers alter column texts_ok set default false;                          -- new numbers: calls first, texts once approved
alter table public.text_numbers add column if not exists texts_ok_at timestamptz;

insert into public.ai_config (key, value) values
  ('unit_costs', '{"call_min":0.12,"text":0.011,"number_month":3,"a2p_once":19,"stripe_pct":3.6,"stripe_fixed":0.30,"tax_pct":0.5,"checked_at":""}'),
  ('fixed_costs', '[{"name":"Supabase","usd":25,"every":"month"},{"name":"Email (Resend)","usd":20,"every":"month"},{"name":"Apple developer","usd":99,"every":"year"},{"name":"Google Play","usd":25,"every":"once"},{"name":"Domain","usd":20,"every":"year"},{"name":"LLC fees","usd":0,"every":"year"},{"name":"Insurance","usd":0,"every":"month"}]'),
  ('launch_checklist', '{}')
on conflict (key) do nothing;
