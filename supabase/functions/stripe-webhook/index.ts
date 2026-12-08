// IN USE (payments bridge). A pay link for a HighLevel invoice (stripe-pay
// op "invoice") carries bp_ghl_invoice + bp_ghl_loc; when that card goes
// through, the payment is recorded on the HighLevel invoice here, so it shows
// as paid there and the "Invoice Paid" workflows (10, 15, 16) run unchanged.
//
// stripe-webhook — Stripe telling us a card went through on a contractor's
// own connected account.
//
// Handles, for Connect events:
//   checkout.session.completed / payment_intent.succeeded
//        -> log the payment and top up the job's "paid so far", so profit on
//           the job is right without anyone typing it in; a BuilderPro invoice
//           (metadata bp_inv, from functions/invoices) is marked paid or part-paid
//   account.updated
//        -> keep the Payouts page honest about what Stripe will allow
//   account.application.deauthorized
//        -> the contractor unlinked us from inside Stripe; forget the account
//
// Nothing here trusts the request until the signature checks out: anyone can
// POST to this URL, so the body is verified against the signing secret first
// and rejected outright if it does not match.
//
// Deploy:  supabase functions deploy stripe-webhook      (Verify JWT OFF —
//          Stripe does not carry our JWT; the signature is the auth.)
// Secrets: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET  (whsec_… from the
//          endpoint you add in Stripe → Developers → Webhooks, listening to
//          "events on connected accounts")

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const SK = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const WH_SECRET = Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "";

const sbH = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

/* ---------- signature ----------
   Stripe signs `${timestamp}.${rawBody}` with the endpoint secret and sends
   it as  t=…,v1=…  . Recompute and compare; anything else is not from Stripe. */
async function verify(raw: string, header: string): Promise<boolean> {
  if (!WH_SECRET || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=").map((x) => x.trim())) as [string, string][]);
  const t = parts["t"];
  const v1 = parts["v1"];
  if (!t || !v1) return false;
  // reject replays of an old body
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;

  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(WH_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${raw}`));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hex.length !== v1.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ v1.charCodeAt(i);
  return diff === 0;
}

async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init,
    headers: { ...sbH, Prefer: "return=representation,resolution=merge-duplicates", ...(init.headers ?? {}) },
  });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}

/* whose account this event belongs to: always the connected account the money
   went to (Stripe signs that), never the charge's metadata. Every contractor holds
   their own Stripe keys and can write any metadata on their own payments, so a
   bp_owner that doesn't match the account means someone is pointing their payment
   at another contractor: ignore it. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function ownerFor(accountId: string, meta: Record<string, string> = {}): Promise<string> {
  if (!accountId) return "";
  try {
    const rows = await rest(`stripe_accounts?account_id=eq.${encodeURIComponent(accountId)}&select=owner&limit=1`);
    const owner = String(rows?.[0]?.owner ?? "");
    if (!UUID.test(owner)) return "";
    if (meta.bp_owner && meta.bp_owner !== owner) { console.error("bp_owner mismatch", accountId); return ""; }
    return owner;
  } catch { return ""; }
}
/* the HighLevel sub-account on a pay link must be this contractor's own */
async function ownsLoc(owner: string, loc: string): Promise<boolean> {
  if (!loc) return false;
  try { const r = await rest(`accounts?user_id=eq.${owner}&ghl_location_id=eq.${encodeURIComponent(loc)}&select=user_id&limit=1`); return !!r?.length; } catch { return false; }
}

/* what Stripe kept, so the contractor sees the real net. Best effort: the
   payment is already recorded whether or not this lookup works. */
/* the charge behind a payment intent: how it was paid (card or bank) and who paid */
async function chargeOf(paymentIntent: string, accountId: string): Promise<Record<string, any> | null> {
  if (!paymentIntent) return null;
  try {
    const r = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntent)}?expand[]=latest_charge`, {
      headers: { Authorization: `Bearer ${SK}`, ...(accountId ? { "Stripe-Account": accountId } : {}) },
    });
    if (!r.ok) return null;
    const pi = await r.json();
    return pi?.latest_charge && typeof pi.latest_charge === "object" ? pi.latest_charge : null;
  } catch { return null; }
}
async function feeFor(paymentIntent: string, accountId: string): Promise<{ fee: number; net: number }> {
  try {
    const r = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntent)}?expand[]=latest_charge.balance_transaction`, {
      headers: { Authorization: `Bearer ${SK}`, "Stripe-Account": accountId },
    });
    if (!r.ok) return { fee: 0, net: 0 };
    const pi = await r.json();
    const bt = pi?.latest_charge?.balance_transaction;
    return { fee: Number(bt?.fee ?? 0) || 0, net: Number(bt?.net ?? 0) || 0 };
  } catch { return { fee: 0, net: 0 }; }
}


/* ---------- BuilderPro payments bridge ----------
   Customers pay through the contractor's own Stripe connected in BuilderPro
   (stripe-pay), not through HighLevel. The HighLevel invoice stays the record:
   when the card goes through, stripe-webhook records the payment on it, so
   "Invoice Paid" workflows fire as before. Contractors never see HighLevel. */
const BR_SB = Deno.env.get("SUPABASE_URL") ?? "", BR_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const BR_SITE = Deno.env.get("PORTAL_URL") || "https://builderpro-os.com/";
/* the BuilderPro Connect app's agency login (ghl_oauth, saved when it was installed),
   renewed when it's about to run out. It can open any sub-account; the agency key can't. */
const APP_SB = Deno.env.get("SUPABASE_URL") ?? "", APP_SK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const APP_ID = Deno.env.get("GHL_CLIENT_ID") ?? "", APP_SECRET = Deno.env.get("GHL_CLIENT_SECRET") ?? "", APP_CO = Deno.env.get("GHL_COMPANY_ID") ?? "";
let appTok: { t: string; exp: number } | null = null;
async function appToken(): Promise<string> {
  if (appTok && appTok.exp > Date.now() + 60e3) return appTok.t;
  try {
    const h = { apikey: APP_SK, Authorization: `Bearer ${APP_SK}`, "Content-Type": "application/json" };
    const row = (await (await fetch(`${APP_SB}/rest/v1/ghl_oauth?id=eq.1&select=*`, { headers: h })).json())?.[0];
    if (!row?.refresh_token) return "";
    const exp = Date.parse(row.expires_at ?? "") || 0;
    if (row.access_token && exp > Date.now() + 60e3) { appTok = { t: row.access_token, exp }; return row.access_token; }
    if (!APP_ID || !APP_SECRET) return "";
    const r = await fetch("https://services.leadconnectorhq.com/oauth/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ client_id: APP_ID, client_secret: APP_SECRET, grant_type: "refresh_token", refresh_token: row.refresh_token, user_type: "Company" }).toString(),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.access_token) return "";
    const nexp = Date.now() + (Number(d.expires_in || 86400) - 60) * 1000;
    appTok = { t: d.access_token, exp: nexp };
    await fetch(`${APP_SB}/rest/v1/ghl_oauth?id=eq.1`, { method: "PATCH", headers: h, body: JSON.stringify({ access_token: d.access_token, refresh_token: d.refresh_token ?? row.refresh_token, expires_at: new Date(nexp).toISOString(), updated_at: new Date().toISOString() }) });
    return d.access_token;
  } catch { return ""; }
}
/* a token for one sub-account, opened with the app's login */
const appLocTok: Record<string, string> = {};
async function appMint(loc: string): Promise<string> {
  if (!loc || !APP_CO) return "";
  if (appLocTok[loc]) return appLocTok[loc];
  const t = await appToken();
  if (!t) return "";
  try {
    const r = await fetch("https://services.leadconnectorhq.com/oauth/locationToken", {
      method: "POST", headers: { Authorization: `Bearer ${t}`, Version: "2021-07-28", Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ companyId: APP_CO, locationId: loc }).toString(), signal: AbortSignal.timeout(8000),
    });
    if (r.ok) { const d = await r.json(); if (d?.access_token) return (appLocTok[loc] = String(d.access_token)); }
  } catch { /* none */ }
  return "";
}
/* the client's own HighLevel key, saved from the Command Center */
async function savedKey(loc: string): Promise<string> {
  if (!loc || !BR_SB) return "";
  try {
    const r = await fetch(`${BR_SB}/rest/v1/ghl_keys?location_id=eq.${encodeURIComponent(loc)}&select=token`, { headers: { apikey: BR_KEY, Authorization: `Bearer ${BR_KEY}` } });
    return r.ok ? String((await r.json())?.[0]?.token ?? "") : "";
  } catch { return ""; }
}

/* mark the HighLevel invoice paid (HighLevel API: record a payment on an invoice) */
async function markGhlPaid(loc: string, inv: string, dollars: number, intent: string): Promise<string> {
  const t = await savedKey(loc) || Deno.env.get("GHL_TOKEN_" + loc) || await appMint(loc) || Deno.env.get("GHL_TOKEN") || "";
  if (!t) return "no HighLevel key for " + loc;
  const r = await fetch(`https://services.leadconnectorhq.com/invoices/${inv}/record-payment`, {
    method: "POST", headers: { Authorization: `Bearer ${t}`, Version: "2021-07-28", Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ altId: loc, altType: "location", mode: "other", amount: Math.round(dollars * 100) / 100,
      notes: `Paid by card through BuilderPro (Stripe ${intent})`, fulfilledAt: new Date().toISOString() }),
  });
  return r.ok ? "" : `record-payment ${r.status}: ${(await r.text()).slice(0, 200)}`;
}

/* an invoice kept in BuilderPro (functions/invoices) paid by card: add it, and tell the office */
async function markInvoicePaid(owner: string, id: string, dollars: number, intent: string, name: string) {
  try {
    const rows = await rest(`invoices?id=eq.${id}&owner=eq.${owner}&select=id,number,title,total,paid,paid_at,audit,customer`);
    const inv = rows?.[0]; if (!inv) return;
    const paid = Math.round((Number(inv.paid) + dollars) * 100) / 100, full = paid >= Number(inv.total) - 0.001;
    const at = new Date().toISOString();
    await rest(`invoices?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ paid, status: full ? "paid" : "partial", paid_at: full ? at : inv.paid_at, updated_at: at,
      audit: [...(inv.audit ?? []), { at, event: "paid_card", amount: dollars, intent }] }) });
    const fmt = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    await rest("rpc/bp_notify", { method: "POST", body: JSON.stringify({ p_owner: owner, p_kind: "payment", p_title: `${inv.customer || name || "A customer"} paid ${fmt(dollars)}`,
      p_body: `Invoice #${inv.number}${inv.title ? " · " + inv.title : ""}${full ? " · paid in full" : ""}`, p_link: "invoices", p_job: null, p_priority: "high", p_dedupe: "inv-paid-" + intent, p_audience: "office" }) }).catch(() => {});
  } catch (e) { console.error("markInvoicePaid", e); }
}
/* put the money back on the job, the way a payment recorded by hand would */
async function creditJob(owner: string, jobId: string, dollars: number, name: string) {
  if (!owner || !(dollars > 0)) return;
  try {
    const rows = await rest(`portal_finance?owner=eq.${owner}&select=jobs`);
    const jobs: Record<string, unknown>[] = (rows?.[0]?.jobs ?? []) as Record<string, unknown>[];
    if (!jobs.length) return;
    // the pay link carried the job id; fall back to an active job in that name
    let job = jobId ? jobs.find((j) => String(j.id ?? "") === jobId) : undefined;
    if (!job && name) {
      job = jobs.find((j) => j.status === "active" && String(j.name ?? "").toLowerCase() === name.toLowerCase());
    }
    if (!job) return;
    const prev = Number(job.collected ?? 0) || 0;
    job.collected = Math.round((prev + dollars) * 100) / 100;
    await rest(`portal_finance?owner=eq.${owner}`, { method: "PATCH", body: JSON.stringify({ jobs }) });
  } catch { /* the payment log still stands */ }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false }, 405);

  const raw = await req.text();
  if (!(await verify(raw, req.headers.get("stripe-signature") ?? ""))) {
    return json({ ok: false, error: "bad signature" }, 400);
  }

  let ev: Record<string, any> = {};
  try { ev = JSON.parse(raw); } catch { return json({ ok: false, error: "bad body" }, 400); }

  const type = String(ev?.type ?? "");
  const accountId = String(ev?.account ?? "");
  const obj = ev?.data?.object ?? {};

  try {
    if (type === "checkout.session.completed" || type === "payment_intent.succeeded") {
      const meta = (obj?.metadata ?? {}) as Record<string, string>;
      const owner = await ownerFor(accountId, meta);
      if (!owner) return json({ ok: true, skipped: "unknown account" });

      const isSession = type === "checkout.session.completed";
      /* invoice pay links always go through Checkout: act on the session only, so the
         two events Stripe sends for one payment can't both mark the invoice paid */
      /* ...except a bank payment (2026-12-08): its Checkout session completes before the money has
         cleared (payment_status "unpaid", skipped below), and the money arriving days later only shows
         up here, as payment_intent.succeeded. So for an invoice, this event counts when the payment was
         made from a bank account, and is left to the session for a card. */
      let viaBank = false, piWho: Record<string, string> = {};
      if (!isSession && (meta.bp_ghl_invoice || meta.bp_inv)) {
        const ch = await chargeOf(String(obj?.id ?? ""), accountId);
        viaBank = ch?.payment_method_details?.type === "us_bank_account";
        if (!viaBank) return json({ ok: true, skipped: "handled by checkout.session.completed" });
        piWho = { name: String(ch?.billing_details?.name ?? ""), email: String(ch?.billing_details?.email ?? "") };
      }
      const intent = String(isSession ? (obj?.payment_intent ?? "") : (obj?.id ?? ""));
      if (!intent) return json({ ok: true, skipped: "no payment intent" });
      // a Checkout session that has not actually been paid is not money
      if (isSession && obj?.payment_status && obj.payment_status !== "paid") {
        return json({ ok: true, skipped: "session unpaid" });
      }

      /* Stripe sends both checkout.session.completed and payment_intent.succeeded for
         one card payment: handle each payment once, so the job and the invoice aren't
         credited twice. A row that is already there means it was handled. */
      const seen = await rest(`stripe_payments?payment_intent=eq.${encodeURIComponent(intent)}&select=id&limit=1`).catch(() => []);
      if (seen?.length) return json({ ok: true, duplicate: intent });

      const amount = Number(isSession ? (obj?.amount_total ?? 0) : (obj?.amount_received ?? obj?.amount ?? 0)) || 0;
      const { fee, net } = await feeFor(intent, accountId);
      const who = isSession ? (obj?.customer_details ?? {}) : piWho;
      const name = String(who?.name ?? "");

      /* a HighLevel invoice paid through BuilderPro: show it paid there too.
         A failure answers 500 before anything is saved, so Stripe's retry starts clean. */
      if (meta.bp_ghl_invoice && meta.bp_ghl_loc && /^[A-Za-z0-9]{6,40}$/.test(meta.bp_ghl_invoice) && await ownsLoc(owner, meta.bp_ghl_loc)) {
        const err = await markGhlPaid(meta.bp_ghl_loc, meta.bp_ghl_invoice, amount / 100, intent);
        if (err && !/already|paid/i.test(err)) { console.error("markGhlPaid", err); return json({ ok: false, error: err }, 500); }
      }
      await rest("stripe_payments", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify({
          owner, account_id: accountId, payment_intent: intent,
          checkout_session: isSession ? String(obj?.id ?? "") : "",
          amount, fee, net: net || Math.max(0, amount - fee),
          currency: String(obj?.currency ?? "usd"),
          status: "succeeded",
          customer_name: name,
          customer_email: String(who?.email ?? ""),
          description: String(obj?.description ?? "").slice(0, 300),
          invoice_ref: String(meta.bp_invoice ?? ""),
          // job ids are not uuids ("j1727..."); the job is credited by creditJob below
          job_id: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(meta.bp_job ?? "")) ? meta.bp_job : null,
          paid_at: new Date().toISOString(),
        }),
      });

      /* an invoice kept in BuilderPro (functions/invoices): add the payment to it */
      if (UUID.test(String(meta.bp_inv ?? ""))) await markInvoicePaid(owner, meta.bp_inv, amount / 100, intent, name);
      await creditJob(owner, String(meta.bp_job ?? ""), amount / 100, name);
      return json({ ok: true, recorded: intent });
    }

    if (type === "account.updated") {
      const owner = await ownerFor(accountId);
      if (!owner) return json({ ok: true, skipped: "unknown account" });
      const due: string[] = [...(obj?.requirements?.currently_due ?? []), ...(obj?.requirements?.past_due ?? [])];
      await rest(`stripe_accounts?owner=eq.${owner}`, {
        method: "PATCH",
        body: JSON.stringify({
          charges_enabled: !!obj?.charges_enabled,
          payouts_enabled: !!obj?.payouts_enabled,
          details_submitted: !!obj?.details_submitted,
          requirements_due: due.slice(0, 12).join(","),
          business_name: obj?.business_profile?.name ?? "",
          country: obj?.country ?? "",
          currency: obj?.default_currency ?? "usd",
          checked_at: new Date().toISOString(),
        }),
      });
      return json({ ok: true, updated: owner });
    }

    if (type === "account.application.deauthorized") {
      const owner = await ownerFor(accountId);
      if (owner) {
        await rest(`stripe_accounts?owner=eq.${owner}`, {
          method: "PATCH",
          body: JSON.stringify({
            account_id: "", charges_enabled: false, payouts_enabled: false,
            details_submitted: false, requirements_due: "", disconnected_at: new Date().toISOString(),
          }),
        });
      }
      return json({ ok: true, disconnected: owner });
    }
  } catch (e) {
    // 500 so Stripe retries rather than dropping a real payment
    return json({ ok: false, error: String((e as Error)?.message ?? e) }, 500);
  }

  return json({ ok: true, ignored: type });
});
