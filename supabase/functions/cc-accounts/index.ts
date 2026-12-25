// cc-accounts: one customer's page in the Command Center (owner, 2026-12-06: "make the command
// center more detailed and powerful so we can control everything from it"; picked the customer
// control page, with billing changes confirmed twice). Admins only (ADMIN_EMAILS).
//   { op: "get", user_id }                 everything about the account in one answer
//   { op: "trial", user_id, days }         add days to a trial (Stripe too, when they have a subscription)
//   { op: "free_months", user_id, months } a 100%-off coupon on their subscription for N months (Stripe)
//   { op: "lock" | "unlock", user_id }     block or allow their sign-in (their data stays)
//   { op: "reset", user_id }               email them a password reset link
//   { op: "kind", user_id, kind }         customer | demo | ours: only customers count in money and sign-ups
//   { op: "note", user_id, note }          save a note about them
// Plan changes and cancelling go through account-signup with as_user (the same code a customer uses).
// Every action is written to audit_log. Deploy: --no-verify-jwt (the admin check below)
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "", SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const ADMINS = (Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
const SK = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const SITE = (Deno.env.get("SITE_URL") ?? "https://builderpro-os.com").replace(/\/$/, "");
const sb = (p: string, i: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${p}`, { ...i, headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", ...(i.headers ?? {}) } });
const authAdmin = (p: string, i: RequestInit = {}) => fetch(`${SB_URL}/auth/v1/admin/${p}`, { ...i, headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", ...(i.headers ?? {}) } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const rows = async (p: string) => { try { const r = await sb(p); const d = await r.json(); return Array.isArray(d) ? d : []; } catch { return []; } };
async function admin(req: Request) {
  const tok = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!tok || !ADMINS.length) return "";
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${tok}`, apikey: SB_ANON } });
  if (!r.ok) return "";
  const e = String((await r.json())?.email ?? "").toLowerCase();
  return ADMINS.includes(e) ? e : "";
}
async function stripe(path: string, body?: Record<string, string>) {
  const r = await fetch(`https://api.stripe.com/v1${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${SK}`, "Content-Type": "application/x-www-form-urlencoded" }, body: body ? new URLSearchParams(body).toString() : undefined });
  const d = await r.json();
  if (!r.ok) throw new Error(d?.error?.message ?? "Stripe error");
  return d;
}
const audit = (actor: string, op: string, args: Record<string, unknown>, ok: boolean) =>
  sb("audit_log", { method: "POST", body: JSON.stringify({ actor, op: "cc_" + op, args, ok, status: ok ? 200 : 400 }) }).catch(() => {});

async function get(id: string) {
  const a = (await rows(`accounts?user_id=eq.${id}&select=*`))[0];
  if (!a) return { ok: false, error: "No such account." };
  const month = new Date().toISOString().slice(0, 7);
  const [team, usage, ai, notes, reqs, errs, log, user, counts] = await Promise.all([
    rows(`team_members?owner=eq.${id}&select=email,name,role,invited_at,accepted_at&order=created_at.asc`),
    rows(`usage_month?user_id=eq.${id}&select=month,minutes,calls,included,texts,lisa_minutes,chat_replies,extra_billed&order=month.desc&limit=3`),
    rows(`cai_usage?owner=eq.${id}&select=month,messages,cost_cents&order=month.desc&limit=3`),
    rows(`account_notes?account=eq.${id}&select=id,note,by_email,created_at&order=created_at.desc&limit=50`),
    rows(`support_requests?owner=eq.${id}&select=kind,subject,status,created_at&order=created_at.desc&limit=10`),
    rows(`client_errors?users=cs.{${id}}&select=message,view,count,last_at,status&order=last_at.desc&limit=8`),
    rows(`audit_log?args->>user_id=eq.${id}&select=actor,op,created_at,ok&order=created_at.desc&limit=20`),
    authAdmin(`users/${id}`).then((r) => r.json()).catch(() => ({})),
    Promise.all(["contacts", "lead_log"].map(async (t) => {
      try { const r = await sb(`${t}?owner=eq.${id}&select=owner`, { method: "HEAD", headers: { Prefer: "count=exact" } }); return Number((r.headers.get("content-range") ?? "").split("/")[1]) || 0; } catch { return null; }
    })),
  ]);
  // billing, read straight from Stripe
  let billing: Record<string, unknown> | null = null;
  if (SK && a.stripe_subscription_id) {
    try {
      const s = await stripe(`/subscriptions/${a.stripe_subscription_id}?expand[]=discounts`);
      const items = (s.items?.data ?? []).map((it: { price: { unit_amount: number; nickname?: string; product: string }; quantity: number }) => ({ amount: (it.price?.unit_amount ?? 0) / 100 * (it.quantity ?? 1) }));
      billing = { status: s.status, period_end: s.current_period_end ? new Date(s.current_period_end * 1000).toISOString() : (s.items?.data?.[0]?.current_period_end ? new Date(s.items.data[0].current_period_end * 1000).toISOString() : null),
        trial_end: s.trial_end ? new Date(s.trial_end * 1000).toISOString() : null, cancel_at: s.cancel_at ? new Date(s.cancel_at * 1000).toISOString() : null,
        monthly: items.reduce((x: number, y: { amount: number }) => x + y.amount, 0),
        discount: (s.discounts ?? []).map((d: { coupon?: { name?: string; percent_off?: number; duration_in_months?: number }; end?: number }) => ({ name: d.coupon?.name ?? "", pct: d.coupon?.percent_off ?? null, ends: d.end ? new Date(d.end * 1000).toISOString() : null })),
        url: `https://dashboard.stripe.com/subscriptions/${a.stripe_subscription_id}` };
    } catch (e) { billing = { error: String((e as Error).message).slice(0, 160) }; }
  }
  const banned = user?.banned_until && Date.parse(user.banned_until) > Date.now();
  return { ok: true, data: {
    account: a, team, usage, ai, notes, requests: reqs, errors: errs, log, billing,
    login: { last_sign_in: user?.last_sign_in_at ?? null, confirmed: !!(user?.email_confirmed_at), locked: !!banned, created: user?.created_at ?? null, providers: user?.app_metadata?.providers ?? [] },
    counts: { contacts: counts[0], leads: counts[1] },
  } };
}

async function act(op: string, b: Record<string, unknown>, who: string) {
  const id = String(b.user_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Pick an account." };
  const a = (await rows(`accounts?user_id=eq.${id}&select=*`))[0];
  if (!a) return { ok: false, error: "No such account." };
  if (op === "note") {
    const note = String(b.note ?? "").trim().slice(0, 2000);
    if (!note) return { ok: false, error: "Write a note first." };
    const r = await sb("account_notes", { method: "POST", body: JSON.stringify({ account: id, note, by_email: who }) });
    return { ok: r.ok };
  }
  if (op === "kind") {
    const kind = String(b.kind ?? "");
    if (!["customer", "demo", "ours"].includes(kind)) return { ok: false, error: "Pick customer, demo or ours." };
    // a card being charged is a customer, whatever we'd like to call it
    if (kind !== "customer" && a.stripe_subscription_id) return { ok: false, error: "They have a real subscription, so they count as a customer." };
    const r = await sb(`accounts?user_id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ kind }) });
    return r.ok ? { ok: true, kind } : { ok: false, error: "Couldn't save that." };
  }
  if (op === "trial") {
    const days = Math.max(1, Math.min(90, Number(b.days) || 0));
    if (a.status !== "trial") return { ok: false, error: "They aren't on a trial." };
    const base = Math.max(Date.now(), Date.parse(a.trial_ends_at ?? "") || Date.now());
    const end = new Date(base + days * 864e5);
    if (SK && a.stripe_subscription_id) await stripe(`/subscriptions/${a.stripe_subscription_id}`, { trial_end: String(Math.floor(end.getTime() / 1000)), proration_behavior: "none" });
    await sb(`accounts?user_id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ trial_ends_at: end.toISOString() }) });
    return { ok: true, trial_ends_at: end.toISOString() };
  }
  if (op === "free_months") {
    const months = Math.max(1, Math.min(12, Number(b.months) || 0));
    if (!SK || !a.stripe_subscription_id) return { ok: false, error: "They don't have a Stripe subscription yet." };
    const c = await stripe("/coupons", { percent_off: "100", duration: "repeating", duration_in_months: String(months), name: `BuilderPro: ${months} free month${months > 1 ? "s" : ""}`, max_redemptions: "1", "metadata[by]": who, "metadata[user_id]": id });
    await stripe(`/subscriptions/${a.stripe_subscription_id}`, { "discounts[0][coupon]": c.id });
    return { ok: true, coupon: c.id };
  }
  if (op === "lock" || op === "unlock") {
    const r = await authAdmin(`users/${id}`, { method: "PUT", body: JSON.stringify({ ban_duration: op === "lock" ? "876000h" : "none" }) });
    return r.ok ? { ok: true } : { ok: false, error: "Supabase didn't take the change." };
  }
  if (op === "reset") {
    if (!a.email) return { ok: false, error: "No email on the account." };
    const r = await fetch(`${SB_URL}/auth/v1/recover?redirect_to=${encodeURIComponent(SITE + "/app")}`, { method: "POST", headers: { apikey: SB_ANON, "Content-Type": "application/json" }, body: JSON.stringify({ email: a.email }) });
    return r.ok ? { ok: true } : { ok: false, error: "The reset email couldn't be sent. Try again in a minute." };
  }
  return { ok: false, error: "unknown op" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const who = await admin(req);
  if (!who) return json({ ok: false, error: "not authorized" }, 403);
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  const op = String(b.op ?? "");
  if (op === "get") return json(await get(String(b.user_id ?? "")));
  try {
    const r = await act(op, b, who);
    if (op !== "note") await audit(who, op, { user_id: b.user_id, days: b.days ?? null, months: b.months ?? null, ...(op === "kind" ? { kind: b.kind } : {}) }, !!r.ok);
    return json(r, r.ok ? 200 : 400);
  } catch (e) {
    await audit(who, op, { user_id: b.user_id, error: String((e as Error).message).slice(0, 160) }, false);
    return json({ ok: false, error: String((e as Error).message).slice(0, 200) }, 400);
  }
});
