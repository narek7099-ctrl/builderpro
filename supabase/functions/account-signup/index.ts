// account-signup: self-serve sign-up from signup.html. One call:
//   1) creates the BuilderPro login (confirmed, so they can sign straight in)
//   2) saves the account (plan, price, every onboarding answer) and fills the
//      portal's settings (company, owner, hours) so the software is set up
//   3) sets the account up in BuilderPro itself (2026-12-01, no HighLevel): Lisa's knowledge
//      from their answers, onboard_state "ready". The old HighLevel build only runs when
//      ai_config ghl_provision = "on"
//   4) returns a Stripe Checkout link: card now, 14-day trial (30 days for the
//      first pilot seats, ai_config.pilot_seats / pilot_seats()), then monthly
//
//   POST { plan, name, email, phone, password, business, trade, profile{...}, website? (honeypot) }
//   -> { ok, checkout_url? }   (no checkout_url when STRIPE_SECRET_KEY isn't set: plain trial)
//   plan "free": no card, no trial, no checkout (status "free"): 1 login, 30 contacts, 3 active jobs,
//   calendar, estimates and invoices, supply lists, a Find a Pro listing. Nothing that costs us per use.
//
// Plans and prices (2026-12-02): Free $0, Solo $49 (key foundation), Crew $129 (os), Unlimited $249
// (enterprise, AI Team and Calculators included). Add-ons: AI Team $49, Calculators $29, Website $49.
// Each is a real Stripe price, found by its lookup key (bp_<key>_<cents>) and created the first
// time it's needed, so a price change is a new key and old subscriptions keep their old price.
//   POST { op:"catalog" }  (x-cron-key)            -> { ok, prices:{ key: price id } }  makes sure all exist
//   POST { op:"migrate", dry?:true } (x-cron-key)  -> moves paying accounts on the old prices to the new ones
//
// Deploy: --no-verify-jwt (the visitor has no login yet).
// Secrets: STRIPE_SECRET_KEY, GHL_API_KEY, GHL_COMPANY_ID, GHL_SNAPSHOT_ID; SITE_URL (optional)
import { SB_URL, SB_SERVICE, sb, provisionClient, hoursText } from "./ghl.ts";

export const PLANS: Record<string, { name: string; price: number; minutes: number }> = {
  free: { name: "Free", price: 0, minutes: 0 },
  foundation: { name: "Solo", price: 49, minutes: 100 },
  os: { name: "Crew", price: 129, minutes: 300 },
  enterprise: { name: "Unlimited", price: 249, minutes: 500 },
};
const PAID = (plan: string) => plan !== "free" && !!PLANS[plan];
// Add-ons ride on the same subscription as the plan. Unlimited includes the AI Team and Calculators.
export const ADDONS: Record<string, { name: string; price: number }> = {
  ai: { name: "AI Team", price: 49 },
  calcs: { name: "Calculators", price: 29 },
  website: { name: "Website", price: 49 },
};
type Addons = { ai?: boolean; calcs?: boolean; website?: boolean };
const pickAddons = (plan: string, a: Addons = {}): string[] => !PAID(plan) ? [] :
  Object.keys(ADDONS).filter((k) => a[k as keyof Addons] && !((k === "ai" || k === "calcs") && plan === "enterprise"));
const TRIAL_DAYS = Number(Deno.env.get("TRIAL_DAYS") ?? "14");
const PILOT_DAYS = Number(Deno.env.get("PILOT_TRIAL_DAYS") ?? "30");
/* a pilot seat still open? (the first sign-ups get a month free) */
async function pilotOpen(): Promise<boolean> {
  try { const r = await sb("rpc/pilot_seats", { method: "POST", body: "{}" }); const d = await r.json(); return Number(d?.left ?? 0) > 0; }
  catch { return false; }
}
const SK = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const SITE = (Deno.env.get("SITE_URL") ?? "https://builderpro-os.com").replace(/\/$/, "");
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const clean = (v: unknown, n = 120) => String(v ?? "").trim().slice(0, n);

async function stripe(path: string, body?: Record<string, string>) {
  const r = await fetch(`https://api.stripe.com/v1${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${SK}`, "Content-Type": "application/x-www-form-urlencoded" }, body: body ? new URLSearchParams(body).toString() : undefined });
  const d = await r.json();
  if (!r.ok) throw new Error(d?.error?.message ?? "Stripe error");
  return d;
}
const TAX = (Deno.env.get("STRIPE_TAX") ?? "").trim().toLowerCase() === "on";
/* the Stripe price for a plan or add-on at today's amount: found by lookup key, made the first time */
const priceIds: Record<string, string> = {};
async function priceId(key: string, name: string, usd: number): Promise<string> {
  const lk = `bp_${key}_${usd * 100}`;
  if (priceIds[lk]) return priceIds[lk];
  const find = async () => (await stripe(`/prices?active=true&limit=1&lookup_keys%5B%5D=${lk}`))?.data?.[0]?.id as string | undefined;
  let id = await find();
  if (!id) {
    try {
      const prod = await stripe("/products", { name, "metadata[key]": key });
      id = (await stripe("/prices", { product: prod.id, currency: "usd", unit_amount: String(usd * 100), "recurring[interval]": "month",
        tax_behavior: "exclusive", lookup_key: lk, nickname: `${name} $${usd}/mo`, "metadata[key]": key })).id;
    } catch (e) { id = await find(); if (!id) throw e; }   // made at the same moment by another request
  }
  return priceIds[lk] = id!;
}
const nameOf = (key: string, plan: string) => key === "plan" ? `BuilderPro ${PLANS[plan].name}` : `BuilderPro ${ADDONS[key].name}`;
const usdOf = (key: string, plan: string) => key === "plan" ? PLANS[plan].price : ADDONS[key].price;
const keyFor = (key: string, plan: string) => key === "plan" ? plan : key;   // the plan's price is per plan
const item = async (i: number, key: string, plan: string) => ({
  [`line_items[${i}][quantity]`]: "1", [`line_items[${i}][price]`]: await priceId(keyFor(key, plan), nameOf(key, plan), usdOf(key, plan)),
});
export async function checkoutFor(uid: string, email: string, business: string, plan: string, customer = "", addons: string[] = [], days = TRIAL_DAYS) {
  const p = PLANS[plan];
  // a customer saved under the other Stripe mode (test vs live) doesn't exist here: make a fresh one
  if (customer) { try { await stripe(`/customers/${customer}`); } catch { customer = ""; } }
  if (!customer) customer = (await stripe("/customers", { email, name: business, "metadata[user_id]": uid })).id;
  let lines: Record<string, string> = await item(0, "plan", plan);
  for (const [i, k] of addons.entries()) lines = { ...lines, ...(await item(i + 1, k, plan)) };
  const monthly = p.price + addons.reduce((t, k) => t + ADDONS[k].price, 0);
  /* sales tax on the subscription (about 20 states tax software). Off until the STRIPE_TAX secret is "on":
     Stripe Tax costs 0.5% a charge and needs the state registrations added in the Stripe dashboard first. */
  const tax: Record<string, string> = TAX ? { "automatic_tax[enabled]": "true", billing_address_collection: "required", "customer_update[address]": "auto", "customer_update[name]": "auto" } : {};
  const s = await stripe("/checkout/sessions", {
    mode: "subscription", customer, client_reference_id: uid, ...lines, ...tax,
    ...(days > 0 ? { "subscription_data[trial_period_days]": String(days) } : {}),
    "subscription_data[metadata][trial_days]": String(days), "metadata[trial_days]": String(days),
    "subscription_data[metadata][user_id]": uid, "subscription_data[metadata][plan]": plan, "subscription_data[metadata][addons]": addons.join(","),
    "metadata[user_id]": uid, "metadata[plan]": plan, "metadata[addons]": addons.join(","), "metadata[price]": String(monthly),
    "subscription_data[metadata][price]": String(monthly),
    payment_method_collection: "always",
    success_url: `${SITE}/signup.html?done=1`,
    cancel_url: `${SITE}/signup.html?step=pay`,
  });
  return { customer, url: s.url as string };
}

// Switch plan or add-ons from the portal. Stripe prorates the difference on the next bill.
// deno-lint-ignore no-explicit-any
async function change(a: any, plan: string, want: Addons) {
  if (!a) return json({ ok: false, error: "No account." }, 400);
  if (!PLANS[plan]) plan = a.plan;
  const cur: Addons = a.profile?.addons ?? {};
  const merged: Addons = { ai: want.ai ?? cur.ai, calcs: want.calcs ?? cur.calcs, website: want.website ?? cur.website };
  const addons = pickAddons(plan, merged);
  if (plan === "free" && PAID(a.plan)) return json({ ok: false, error: "To move to Free, cancel your plan in Settings. You keep everything and drop to Free when it ends." }, 400);
  /* Free (or no subscription yet) to a paid plan: card at Stripe Checkout, with the 14-day trial.
     The account stays on Free until checkout finishes (billing-webhook moves it then). */
  if (PAID(plan) && (!a.stripe_subscription_id || a.status === "cancelled")) {
    if (!SK) return json({ ok: false, error: "Billing isn't set up yet. Contact support@builderpro-os.com." }, 400);
    let c;
    try { c = await checkoutFor(a.user_id, a.email, a.business, plan, a.stripe_customer_id ?? "", addons, a.plan === "free" && a.status === "free" ? TRIAL_DAYS : 0); }   /* one trial: an ended plan restarts without one */
    catch (e) { console.error("stripe upgrade", e); return json({ ok: false, error: "The payment page couldn't be opened. Try again in a minute." }, 502); }
    await sb(`accounts?user_id=eq.${a.user_id}`, { method: "PATCH", body: JSON.stringify({ stripe_customer_id: c.customer, checkout_url: c.url }) });
    return json({ ok: true, checkout_url: c.url });
  }
  if (SK && a.stripe_subscription_id) {
    let sub;
    try { sub = await stripe(`/subscriptions/${a.stripe_subscription_id}`); }
    catch { return json({ ok: false, error: "We couldn't find your subscription in Stripe. Finish checkout first, or contact support." }, 400); }
    const items: { id: string; price: { product: string } }[] = sub.items?.data ?? [];
    const keyOf = async (it: { price: { product: string } }) => (await stripe(`/products/${it.price.product}`)).metadata?.key ?? "plan";
    const have: Record<string, string> = {};
    for (const it of items) have[await keyOf(it)] = (it as { id: string }).id;
    const body: Record<string, string> = { proration_behavior: "create_prorations", "metadata[plan]": plan, "metadata[addons]": addons.join(",") };
    let i = 0;
    // every plan key ("foundation", "os", "enterprise", or the old "plan") is the plan's own line
    for (const k of Object.keys(have)) if (PLANS[k] && k !== "plan") { have.plan = have.plan ?? have[k]; }
    for (const key of ["plan", ...Object.keys(ADDONS)]) {
      const on = key === "plan" || addons.includes(key);
      if (on) { if (have[key]) body[`items[${i}][id]`] = have[key]; body[`items[${i}][price]`] = await priceId(keyFor(key, plan), nameOf(key, plan), usdOf(key, plan)); i++; }
      else if (have[key]) { body[`items[${i}][id]`] = have[key]; body[`items[${i}][deleted]`] = "true"; i++; }
    }
    try { await stripe(`/subscriptions/${a.stripe_subscription_id}`, body); }
    catch (e) { return json({ ok: false, error: String(e).replace(/^Error: /, "") }, 400); }
  }
  const price = PLANS[plan].price + addons.reduce((t, k) => t + ADDONS[k].price, 0);
  if (addons.includes("website") && !cur.website) await websiteRequest(a);
  await sb(`accounts?user_id=eq.${a.user_id}`, { method: "PATCH", body: JSON.stringify({ plan, price_monthly: price,
    profile: { ...(a.profile ?? {}), addons: { ai: addons.includes("ai"), calcs: addons.includes("calcs"), website: addons.includes("website") } },
    ...(addons.includes("ai") ? { ai_addon: "active" } : a.ai_addon === "active" && !a.ai_addon_sub_id ? { ai_addon: "off" } : {}) }) });
  return json({ ok: true, plan, price, addons });
}

/* Cancel from the portal: Stripe ends the plan at the end of the period, so a trial is
   never charged and a paid month runs out. "Keep my plan" undoes it before then.
   Either way a request lands in the Command Center so the owner sees it. */
// deno-lint-ignore no-explicit-any
async function cancelPlan(a: any, on: boolean, reason: string, notes: string) {
  if (!a) return json({ ok: false, error: "Only the account owner can change the plan." }, 403);
  let end: string | null = null;
  if (SK && a.stripe_subscription_id) {
    // deno-lint-ignore no-explicit-any
    let sub: any;
    try { sub = await stripe(`/subscriptions/${a.stripe_subscription_id}`, { cancel_at_period_end: on ? "true" : "false", ...(on ? { "metadata[cancel_reason]": reason.slice(0, 450) } : {}) }); }
    catch (e) { return json({ ok: false, error: "Your plan couldn't be changed: " + String(e).replace(/^Error: /, "") + ". Email support@builderpro-os.com and we'll do it." }, 400); }
    const t = sub.cancel_at ?? (sub.status === "trialing" ? sub.trial_end : sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end);
    end = on && t ? new Date(t * 1000).toISOString() : null;
    if (a.ai_addon_sub_id) await stripe(`/subscriptions/${a.ai_addon_sub_id}`, { cancel_at_period_end: on ? "true" : "false" }).catch(() => {});
    await sb(`accounts?user_id=eq.${a.user_id}`, { method: "PATCH", body: JSON.stringify({ cancel_at: end }) });
  } else if (on) {
    // no subscription (never added a card): nothing will be charged, the plan just stops
    end = new Date().toISOString();
    await sb(`accounts?user_id=eq.${a.user_id}`, { method: "PATCH", body: JSON.stringify({ status: "cancelled", cancel_at: end }) });
  }
  await sb("support_requests", { method: "POST", body: JSON.stringify({ owner: a.user_id, email: a.email, kind: on ? "cancel" : "cancel_undone",
    subject: (on ? "Cancelled: " : "Kept their plan: ") + (a.business || a.email),
    body: on ? `Reason: ${reason || "(none)"}${notes ? "\n" + notes : ""}\nStripe: the plan ends ${end ? end.slice(0, 10) : "now"} with no further charges. Nothing to do unless you want to reach out.`
      : "They pressed Keep my plan, so the cancellation is undone in Stripe and billing continues as normal." }) }).catch(() => {});
  return json({ ok: true, cancel_at: end });
}
/* the Website add-on is built by hand: tell the owner in the Command Center */
// deno-lint-ignore no-explicit-any
const websiteRequest = (a: any) => sb("support_requests", { method: "POST", body: JSON.stringify({ owner: a.user_id, email: a.email, kind: "website_addon",
  subject: "Build a website: " + (a.business || a.email), body: "They added the $49 Website add-on. Build and host their site with their calculator, booking page and Lisa." }) }).catch(() => {});

/* Cards on file (2027-01-02). The card is typed on Stripe's own page (Checkout in setup mode) and lives in
   Stripe; BuilderPro only ever reads the brand, the last four digits and the expiry. The card that pays is
   the subscription's default, else the customer's default.
     { op:"cards" }              -> { ok, cards:[{ id, brand, last4, exp_month, exp_year, wallet, default }], next, due }
     { op:"card_add" }           -> { ok, url }     Stripe's page; it comes back to app.html?portal=1&card=<session>
     { op:"card_done", session } -> the new card becomes the default, then the same answer as "cards"
     { op:"card_default", id } | { op:"card_remove", id } -> the same answer as "cards"
     { op:"pay_due" }            -> pays the overdue bill with the default card (the app asks twice first) */
// deno-lint-ignore no-explicit-any
type Acct = any;
const subsOf = (a: Acct): string[] => [a.stripe_subscription_id, a.ai_addon_sub_id].filter((x) => typeof x === "string" && x);
async function custOf(a: Acct): Promise<string> {
  if (!a.stripe_customer_id) return "";
  // a customer saved under the other Stripe mode doesn't exist here; anything else (Stripe not answering) is an error, not "no cards"
  try { const c = await stripe(`/customers/${a.stripe_customer_id}`); return c?.deleted ? "" : a.stripe_customer_id; }
  catch (e) { if (/no such customer/i.test(String(e))) return ""; throw e; }
}
async function cardsOf(a: Acct) {
  const cust = await custOf(a);
  if (!cust) return { ok: true, cards: [], next: null, due: null };
  const [c, pm] = await Promise.all([stripe(`/customers/${cust}`), stripe(`/customers/${cust}/payment_methods?type=card&limit=20`)]);
  // deno-lint-ignore no-explicit-any
  let sub: any = null;
  if (a.stripe_subscription_id) { try { sub = await stripe(`/subscriptions/${a.stripe_subscription_id}`); } catch { sub = null; } }
  const idOf = (v: unknown) => typeof v === "string" ? v : (v as { id?: string } | null)?.id ?? "";
  const def = idOf(sub?.default_payment_method) || idOf(c?.invoice_settings?.default_payment_method);
  // deno-lint-ignore no-explicit-any
  const cards = ((pm?.data ?? []) as any[]).map((x) => ({ id: x.id, brand: String(x.card?.brand ?? "card"), last4: String(x.card?.last4 ?? ""),
    exp_month: Number(x.card?.exp_month ?? 0), exp_year: Number(x.card?.exp_year ?? 0), wallet: String(x.card?.wallet?.type ?? ""), default: x.id === def }));
  let next = null, due = null;
  if (sub && ["trialing", "active", "past_due"].includes(sub.status) && !sub.cancel_at_period_end) {
    const t = sub.status === "trialing" ? sub.trial_end : sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
    if (t) next = { at: new Date(t * 1000).toISOString(), amount: Number(a.price_monthly) || 0 };
  }
  if (sub && ["past_due", "unpaid"].includes(sub.status)) {
    try { const iv = (await stripe(`/invoices?subscription=${sub.id}&status=open&limit=1`))?.data?.[0]; if (iv) due = { amount: (Number(iv.amount_remaining) || 0) / 100, since: new Date((iv.created ?? 0) * 1000).toISOString() }; } catch { /* none */ }
  }
  return { ok: true, cards, next, due };
}
async function cardDefault(a: Acct, cust: string, pm: string) {
  await stripe(`/customers/${cust}`, { "invoice_settings[default_payment_method]": pm });
  for (const id of subsOf(a)) await stripe(`/subscriptions/${id}`, { default_payment_method: pm }).catch(() => {});
}
async function cardOp(a: Acct, op: string, b: Record<string, unknown>) {
  if (!a) return json({ ok: false, error: "Only the account owner can manage cards." }, 403);
  if (!SK) return json({ ok: false, error: "Billing isn't set up yet. Contact support@builderpro-os.com." }, 400);
  try {
    if (op === "cards") return json(await cardsOf(a));
    if (op === "card_add") {
      let cust = await custOf(a);
      if (!cust) {
        cust = (await stripe("/customers", { email: a.email, name: a.business || a.full_name || a.email, "metadata[user_id]": a.user_id })).id;
        await sb(`accounts?user_id=eq.${a.user_id}`, { method: "PATCH", body: JSON.stringify({ stripe_customer_id: cust }) });
      }
      const s = await stripe("/checkout/sessions", { mode: "setup", customer: cust, "payment_method_types[0]": "card", client_reference_id: a.user_id,
        "metadata[user_id]": a.user_id, "metadata[kind]": "card_on_file", "setup_intent_data[metadata][user_id]": a.user_id,
        success_url: `${SITE}/app.html?portal=1&card={CHECKOUT_SESSION_ID}`, cancel_url: `${SITE}/app.html?portal=1&card=cancel` });
      return json({ ok: true, url: s.url });
    }
    const cust = await custOf(a);
    if (!cust) return json({ ok: false, error: "No card on file yet." }, 400);
    if (op === "card_done") {
      // the session named in the address, or the newest finished one: either way it must be this customer's own
      const sid = clean(b.session, 120);
      // deno-lint-ignore no-explicit-any
      let ses: any = null;
      if (/^cs_[A-Za-z0-9_]+$/.test(sid)) { try { ses = await stripe(`/checkout/sessions/${sid}`); } catch { ses = null; } }
      // deno-lint-ignore no-explicit-any
      if (!ses) ses = ((await stripe(`/checkout/sessions?customer=${cust}&limit=5`))?.data ?? []).find((x: any) => x.mode === "setup" && x.status === "complete");
      if (!ses || ses.customer !== cust || ses.mode !== "setup" || ses.status !== "complete") return json({ ok: false, error: "That card wasn't saved. Try adding it again." }, 400);
      const si = await stripe(`/setup_intents/${typeof ses.setup_intent === "string" ? ses.setup_intent : ses.setup_intent?.id}`);
      const pm = typeof si.payment_method === "string" ? si.payment_method : si.payment_method?.id;
      if (!pm) return json({ ok: false, error: "That card wasn't saved. Try adding it again." }, 400);
      // the same card added twice: keep the new one, let go of the older copy
      try {
        const all = (await stripe(`/customers/${cust}/payment_methods?type=card&limit=20`))?.data ?? [];
        // deno-lint-ignore no-explicit-any
        const mine = all.find((x: any) => x.id === pm);
        // deno-lint-ignore no-explicit-any
        for (const x of all as any[]) if (x.id !== pm && mine?.card?.fingerprint && x.card?.fingerprint === mine.card.fingerprint) await stripe(`/payment_methods/${x.id}/detach`, {}).catch(() => {});
      } catch { /* the list is only tidied */ }
      await cardDefault(a, cust, pm);
      return json({ ...(await cardsOf(a)), added: pm });
    }
    if (op === "pay_due") {
      if (!a.stripe_subscription_id) return json({ ok: false, error: "Nothing is overdue." }, 400);
      const iv = (await stripe(`/invoices?subscription=${a.stripe_subscription_id}&status=open&limit=1`))?.data?.[0];
      if (!iv) return json({ ...(await cardsOf(a)), paid: false, note: "Nothing is overdue." });
      try { await stripe(`/invoices/${iv.id}/pay`, {}); }
      catch (e) { return json({ ok: false, error: "The card was declined: " + String(e).replace(/^Error: /, "") }, 402); }
      return json({ ...(await cardsOf(a)), paid: true });
    }
    // make default / remove: the card has to be one of this customer's own
    const id = clean(b.id, 80);
    if (!/^pm_[A-Za-z0-9]+$/.test(id)) return json({ ok: false, error: "Pick a card." }, 400);
    const pm = await stripe(`/payment_methods/${id}`).catch(() => null);
    if (!pm || pm.customer !== cust) return json({ ok: false, error: "That card isn't on this account." }, 404);
    if (op === "card_default") { await cardDefault(a, cust, id); return json(await cardsOf(a)); }
    if (op === "card_remove") {
      const now = await cardsOf(a);
      const others = now.cards.filter((x) => x.id !== id);
      const billed = !!now.next || !!now.due;
      if (!others.length && billed) return json({ ok: false, error: "This card pays for your plan. Add another card first, then remove this one." }, 400);
      if (now.cards.find((x) => x.id === id)?.default && others.length) await cardDefault(a, cust, others[0].id);
      await stripe(`/payment_methods/${id}/detach`, {});
      return json(await cardsOf(a));
    }
  } catch (e) { console.error("cards", op, e); return json({ ok: false, error: "Stripe didn't answer. Try again in a minute." }, 502); }
  return json({ ok: false, error: "unknown op" }, 400);
}
const CARD_OPS = ["cards", "card_add", "card_done", "card_default", "card_remove", "pay_due"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { return json({ ok: false, error: "Bad request." }, 400); }
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();

  // a signed-in account that left checkout: hand them a fresh link
  const isCard = CARD_OPS.includes(String(b.op));
  if (isCard || b.op === "resume" || b.op === "change" || b.op === "cancel" || b.op === "uncancel") {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const u = await (await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "" } })).json().catch(() => ({}));
    if (!u?.id) return json({ ok: false, error: "Sign in first." }, 401);
    /* the Command Center changes or cancels a plan for a customer (2026-12-06): an admin's token plus
       as_user picks the account; everything after runs exactly as if they did it themselves */
    let uid = u.id;
    const as = clean(b.as_user, 60);
    if (as) {
      const admins = (Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
      if (isCard || b.op === "resume" || !admins.includes(String(u.email ?? "").toLowerCase()) || !/^[0-9a-f-]{36}$/i.test(as)) return json({ ok: false, error: "not authorized" }, 403);
      uid = as;
      await sb("audit_log", { method: "POST", body: JSON.stringify({ actor: String(u.email ?? ""), op: "cc_" + String(b.op), args: { user_id: as, plan: b.plan ?? null }, ok: true, status: 200 }) }).catch(() => {});
    }
    const a = (await (await sb(`accounts?user_id=eq.${uid}&select=*`)).json())[0];
    if (isCard) return await cardOp(a, String(b.op), b);
    if (b.op === "change") return await change(a, clean(b.plan, 20), (b.addons ?? {}) as Addons);
    if (b.op === "cancel" || b.op === "uncancel") return await cancelPlan(a, b.op === "cancel", clean(b.reason, 200), clean(b.notes, 2000));
    if (!a || !SK || !PAID(a.plan)) return json({ ok: false, error: "Nothing to pay for." }, 400);
    /* a plan that already exists is never started a second time: a failed payment is fixed with a card on file */
    if (a.stripe_subscription_id && ["trial", "active", "past_due"].includes(a.status)) return json({ ok: true, has_plan: true, cards_url: `${SITE}/app.html?portal=1&card=open` });
    let c;
    try { c = await checkoutFor(u.id, a.email, a.business, a.plan, a.stripe_customer_id, pickAddons(a.plan, a.profile?.addons ?? {}), a.pilot ? PILOT_DAYS : TRIAL_DAYS); }
    catch (e) { console.error("stripe resume", e); return json({ ok: false, error: "The payment page couldn't be opened. Try again in a minute." }, 502); }
    await sb(`accounts?user_id=eq.${u.id}`, { method: "PATCH", body: JSON.stringify({ stripe_customer_id: c.customer, checkout_url: c.url }) });
    return json({ ok: true, checkout_url: c.url });
  }

  /* the Stripe catalog and the move to the new prices: BuilderPro's own timer key only */
  if (b.op === "catalog" || b.op === "migrate") {
    const key = req.headers.get("x-cron-key") ?? "", cfg = await (await sb("ai_config?key=eq.cron_key&select=value")).json().catch(() => []);
    if (!key || key !== String(cfg?.[0]?.value ?? "")) return json({ ok: false, error: "unauthorized" }, 401);
    if (!SK) return json({ ok: false, error: "STRIPE_SECRET_KEY isn't set." }, 400);
    if (b.op === "catalog") {
      const prices: Record<string, string> = {};
      for (const k of Object.keys(PLANS)) if (PAID(k)) prices[k] = await priceId(k, nameOf("plan", k), PLANS[k].price);
      for (const k of Object.keys(ADDONS)) prices[k] = await priceId(k, nameOf(k, "os"), ADDONS[k].price);
      return json({ ok: true, prices });
    }
    /* every paying or trialing account onto today's price for its plan, from its next bill (no proration) */
    const dry = b.dry !== false;
    const rows = await (await sb("accounts?stripe_subscription_id=neq.&status=in.(active,trial,past_due)&select=user_id,email,business,plan,price_monthly,profile,stripe_subscription_id")).json().catch(() => []);
    const out: unknown[] = [];
    for (const a of (Array.isArray(rows) ? rows : [])) {
      if (!PAID(a.plan)) continue;
      try {
        const sub = await stripe(`/subscriptions/${a.stripe_subscription_id}`);
        const items: { id: string; price: { id: string; product: string; unit_amount: number } }[] = sub.items?.data ?? [];
        const body: Record<string, string> = { proration_behavior: "none" };
        let i = 0, total = 0; const keep: string[] = [];
        for (const it of items) {
          const k = (await stripe(`/products/${it.price.product}`)).metadata?.key ?? "plan";
          const isPlan = k === "plan" || !!PLANS[k];
          const add = isPlan ? "" : k;
          if (add && (add === "ai" || add === "calcs") && a.plan === "enterprise") { body[`items[${i}][id]`] = it.id; body[`items[${i}][deleted]`] = "true"; i++; continue; }   // now included
          const want = isPlan ? await priceId(a.plan, nameOf("plan", a.plan), PLANS[a.plan].price) : ADDONS[add] ? await priceId(add, nameOf(add, a.plan), ADDONS[add].price) : it.price.id;
          total += isPlan ? PLANS[a.plan].price : ADDONS[add] ? ADDONS[add].price : (it.price.unit_amount ?? 0) / 100;
          if (add) keep.push(add);
          if (want !== it.price.id) { body[`items[${i}][id]`] = it.id; body[`items[${i}][price]`] = want; i++; }
        }
        out.push({ business: a.business, plan: PLANS[a.plan].name, from: a.price_monthly, to: total, changes: i });
        if (!dry && i) {
          await stripe(`/subscriptions/${a.stripe_subscription_id}`, { ...body, "metadata[price]": String(total) });
          await sb(`accounts?user_id=eq.${a.user_id}`, { method: "PATCH", body: JSON.stringify({ price_monthly: total }) });
        }
      } catch (e) { out.push({ business: a.business, error: String(e).replace(/^Error: /, "").slice(0, 160) }); }
    }
    return json({ ok: true, dry, accounts: out });
  }

  // the login step of signup.html, before the rest: kept so the house account can follow up
  // (workflow W1) if they don't finish. Only name, email, phone and plan.
  if (b.op === "interest") {
    const em = clean(b.email, 200).toLowerCase();
    if (clean(b.website) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return json({ ok: true });
    const since = new Date(Date.now() - 3600_000).toISOString();
    const n = await sb(`signup_interest?ip=eq.${encodeURIComponent(ip)}&created_at=gt.${since}&select=email`, { headers: { Prefer: "count=exact" } });
    if (ip && Number((n.headers.get("content-range") ?? "*/0").split("/")[1] || 0) >= 20) return json({ ok: true });
    // "Book a walkthrough" on the homepage: tagged right away (not after 45 minutes) and shown in the Command Center
    const walk = b.source === "walkthrough";
    if (walk && !clean(b.phone, 40)) return json({ ok: false, error: "Add a phone number so we can reach you." }, 400);
    await sb("signup_interest?on_conflict=email", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ email: em, name: clean(b.name), phone: clean(b.phone, 40), plan: clean(b.plan, 20), ip,
        ...(walk ? { source: "walkthrough", business: clean(b.business), tagged_at: null, created_at: new Date().toISOString() } : {}) }) });
    if (walk) await sb("support_requests", { method: "POST", body: JSON.stringify({ owner: null, email: em, kind: "walkthrough",
      subject: "Walkthrough: " + (clean(b.business) || clean(b.name) || em),
      body: `${clean(b.name)}${clean(b.business) ? ", " + clean(b.business) : ""}\nPhone: ${clean(b.phone, 40)}\nEmail: ${em}\nThey asked for a 20-minute walkthrough on the homepage. W1 follows up too; call them to book a time.` }) }).catch(() => {});
    return json({ ok: true });
  }

  const plan = clean(b.plan, 20);
  const name = clean(b.name), business = clean(b.business), email = clean(b.email, 200).toLowerCase(), phone = clean(b.phone, 40), trade = clean(b.trade, 80);
  const password = String(b.password ?? "");
  const pr = (b.profile && typeof b.profile === "object" ? b.profile : {}) as Record<string, unknown>;
  const profile: Record<string, unknown> = {};
  for (const k of ["address", "city", "state", "zip", "website", "license", "serviceArea", "crewSize", "years", "services", "pricing", "emergency",
    "assistantName", "tone", "leadGoal", "faqs", "languages", "notes", "timezone", "referral"]) if (pr[k] != null) profile[k] = clean(pr[k], 2000);
  if (pr.hours && typeof pr.hours === "object") profile.hours = pr.hours;
  const addons = pickAddons(plan, (b.addons ?? {}) as Addons);
  profile.addons = { ai: addons.includes("ai"), calcs: addons.includes("calcs"), website: addons.includes("website") };
  if (clean(b.website)) return json({ ok: true });   // bot filled the hidden field
  if (!PLANS[plan]) return json({ ok: false, error: "Pick a plan." }, 400);
  if (!name || !business) return json({ ok: false, error: "Add your name and business name." }, 400);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: "That email doesn't look right." }, 400);
  /* Google or Apple (2026-12-29): they are already signed in, so the login is theirs and its email is proven. It must be a
     real Google/Apple login with no business, team spot or homeowner account on it. No password is made. */
  let own = "";
  if (b.oauth === true) {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const u = await (await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "" } })).json().catch(() => ({}));
    if (!u?.id || String(u.email ?? "").toLowerCase() !== email) return json({ ok: false, error: "Your login timed out. Sign in with Google or Apple again." }, 401);
    if (!(u.identities ?? []).some((i: { provider?: string }) => i.provider === "google" || i.provider === "apple")) return json({ ok: false, error: "Sign in with Google or Apple again." }, 400);
    if (u.user_metadata?.bp_role === "homeowner") return json({ ok: false, error: "That's a homeowner account. Use a different email for your business." }, 409);
    const has = await Promise.all([sb(`accounts?user_id=eq.${u.id}&select=user_id&limit=1`), sb(`team_members?member=eq.${u.id}&select=id&limit=1`)]);
    if (has.some((r) => !r.ok)) return json({ ok: false, error: "Couldn't create your account. Try again." }, 500);
    if ((await has[0].json()).length || (await has[1].json()).length) return json({ ok: false, exists: true, error: "There's already an account with that email. Sign in instead." }, 409);
    own = u.id;
  } else if (password.length < 8) return json({ ok: false, error: "Use a password of at least 8 characters." }, 400);

  const since = new Date(Date.now() - 3600_000).toISOString();
  const cnt = await sb(`signup_attempts?ip=eq.${encodeURIComponent(ip)}&created_at=gt.${since}&select=id`, { headers: { Prefer: "count=exact" } });
  const total = Number((cnt.headers.get("content-range") ?? "*/0").split("/")[1] || 0);
  if (ip && total >= 5) return json({ ok: false, error: "Too many sign-ups from here. Try again in an hour." }, 429);
  const log = (ok: boolean) => sb("signup_attempts", { method: "POST", body: JSON.stringify({ ip, email, ok }) }).catch(() => {});

  // an admin address can't be claimed through sign-up (these accounts are made without proving the email)
  if ((Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean).includes(email))
    return json({ ok: false, exists: true, error: "There's already an account with that email. Sign in instead." }, 409);

  const ur = await fetch(`${SB_URL}/auth/v1/admin/users${own ? "/" + own : ""}`, {
    method: own ? "PUT" : "POST", headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ...(own ? {} : { email, password, email_confirm: true }), user_metadata: { full_name: name, business, phone, trade, plan } }),
  });
  const ud = await ur.json().catch(() => ({}));
  if (!ur.ok || !ud?.id) {
    await log(false);
    const exists = /already|registered|exists/i.test(JSON.stringify(ud));
    return json({ ok: false, exists, error: exists ? "There's already an account with that email. Sign in instead." : "Couldn't create your account. Try again." }, exists ? 409 : 500);
  }
  const uid = ud.id as string;
  await log(true);

  // a pilot seat if one is open: a month free instead of 14 days (paid plans only)
  const free = plan === "free";
  const pilot = free ? false : await pilotOpen();
  const days = pilot ? PILOT_DAYS : TRIAL_DAYS;
  // Stripe first, so the account row knows where billing stands
  let checkout = { customer: "", url: "" };
  if (SK && !free) { try { checkout = await checkoutFor(uid, email, business, plan, "", addons, days); } catch (e) { console.error("stripe", e); } }
  await sb("accounts", { method: "POST", body: JSON.stringify({
    user_id: uid, email, full_name: name, business, phone, trade, plan, price_monthly: PLANS[plan].price + addons.reduce((t, k) => t + ADDONS[k].price, 0), profile,
    ai_addon: addons.includes("ai") ? "active" : "off",
    status: free ? "free" : checkout.url ? "checkout" : "trial", trial_ends_at: free ? null : new Date(Date.now() + days * 864e5).toISOString(), pilot,
    stripe_customer_id: checkout.customer, checkout_url: checkout.url }) });

  if (addons.includes("website")) await websiteRequest({ user_id: uid, email, business });

  // the portal's own settings, so Settings, the calendar and the AI page are filled in on first login
  await sb("client_settings?on_conflict=user_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ user_id: uid, email, data: {
      company: { name: business, phone, email, trade, website: profile.website ?? "", license: profile.license ?? "",
        address: [profile.address, profile.city, profile.state, profile.zip].filter(Boolean).join(", "), serviceArea: profile.serviceArea ?? "" },
      owner: { name, phone, email },
      ...(profile.hours ? { hours: profile.hours } : {}),
      plan: { key: plan, name: PLANS[plan].name, price: PLANS[plan].price },
    } }) });

  // BuilderPro sets the account up itself (2026-12-01): no HighLevel needed.
  // Lisa's knowledge from their answers (the same row the AI page's Publish edits).
  const steps = ["Your BuilderPro login and account", "Settings filled in from your answers (company, owner, hours)"];
  const pv = (k: string) => String(profile[k] ?? "");
  const rb = await sb("ai_brain?on_conflict=slug", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ slug: `u-${uid.slice(0, 8)}`, owner: uid, owner_email: email, is_demo: false,
      assistant_name: pv("assistantName") || "Lisa", business_name: business, industry: trade, tone: pv("tone") || "Friendly", phone,
      services: pv("services"), pricing: pv("pricing"), hours: hoursText(profile.hours as Record<string, never> | undefined), service_area: pv("serviceArea"), faqs: pv("faqs"),
      custom_instructions: [pv("emergency") ? "We offer emergency service: " + pv("emergency") : "", pv("leadGoal") ? "Main goal on every call: " + pv("leadGoal") : "",
        pv("languages") ? "Languages spoken: " + pv("languages") : "", pv("notes")].filter(Boolean).join("\n") }) }).catch(() => null);
  steps.push(rb?.ok ? `${pv("assistantName") || "Lisa"} set up with your services, hours and answers` : "Lisa: add her details on the AI page");
  steps.push("Calendar, estimates, invoices and automations ready");
  await sb(`accounts?user_id=eq.${uid}`, { method: "PATCH", body: JSON.stringify({ onboard_state: "ready", setup_log: steps }) });

  // The old HighLevel build, only when switched back on (ai_config ghl_provision = "on"): in the
  // background; the command center's onboarding queue retries a failed build.
  const ghl = await sb("ai_config?key=eq.ghl_provision&select=value").then((r) => r.json()).catch(() => []);
  if (String(ghl?.[0]?.value ?? "") === "on") {
    const work = (async () => {
      const r = await provisionClient({ name, business, email, phone, trade, profile, plan, userId: uid });
      await sb(`accounts?user_id=eq.${uid}`, { method: "PATCH", body: JSON.stringify({ ghl_location_id: r.locationId, onboard_state: r.locationId ? "provisioned" : "new", setup_log: [...steps, ...r.steps, ...(r.error ? ["Error: " + r.error] : [])] }) });
    })().catch(async (e) => { await sb(`accounts?user_id=eq.${uid}`, { method: "PATCH", body: JSON.stringify({ setup_log: [...steps, "HighLevel error: " + String(e).slice(0, 200)] }) }); });
    try { (globalThis as unknown as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(work); } catch { await work; }
  }

  return json({ ok: true, free, trial_days: free ? 0 : days, pilot, checkout_url: checkout.url || undefined });
});
