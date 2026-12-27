-- Leak check, 24 Dec 2026. Three rules were wider than they should be.
-- 1) any signed-in account could change or erase every contractor's calculator prices
alter policy "signed-in users can edit" on public.calculator_pricing
  using (owner = (select public.bp_owner())) with check (owner = (select public.bp_owner()));
-- 2) damage-check requests with no owner (can hold a homeowner's contact details) were readable and editable by any signed-in account
alter policy roof_checks_sel on public.roof_checks using (owner = (select auth.uid()));
alter policy roof_checks_upd on public.roof_checks using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
-- 3) the demo assistant rows were readable without signing in; nothing in the app reads them that way
alter policy ai_brain_read on public.ai_brain using (owner = (select auth.uid()));
