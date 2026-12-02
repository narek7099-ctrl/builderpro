// phone-admin — the Agency Command Center's "Phone numbers" tab.
//
//   POST { op: "list" }                          -> every client that has started the Business number step
//   POST { op: "set", user_id, status }          -> status: "pending" | "live" | "none"
//   POST { op: "connect", user_id, number }      -> the Twilio number is bought: calls go live now
//        (Lisa answers), texting waits for carrier approval. Points the number's webhooks at
//        functions/inbox when the Twilio secrets are set.
// Two steps because carriers take 1-2 weeks to approve a business for texting (A2P 10DLC):
//   connect          text_numbers.live = true, texts_ok = false   (status "calls")
//   set live         texts_ok = true                               (status "live": texting on)
//   set pending      texts_ok = false                              (back to calls only)
//   set none         live = false                                  (number off)
//
// Admin only: the caller's Supabase login must be in ADMIN_EMAILS (the same
// secret the agency function uses). A client's texting banner and Settings
// read data.phone.status from client_settings, so "live" switches them on.
//
// Deploy: supabase functions deploy phone-admin --no-verify-jwt   (the admin check is below)

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ADMIN_EMAILS = (Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const H = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };

async function admin(req: Request): Promise<string> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || !ADMIN_EMAILS.length) return "";
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: SB_ANON } });
  if (!r.ok) return "";
  const email = String((await r.json())?.email ?? "").toLowerCase();
  return ADMIN_EMAILS.includes(email) ? email : "";
}

/* a number costs money to register and run: only for accounts with a card on file (2026-12-02). "" = fine */
async function cardOk(uid: string): Promise<string> {
  const a = await fetch(`${SB_URL}/rest/v1/accounts?user_id=eq.${encodeURIComponent(uid)}&select=status,plan,checkout_url,stripe_subscription_id&limit=1`, { headers: H });
  const ac = (a.ok ? await a.json() : [])[0];
  if (ac && (ac.status === "free" || ac.plan === "free")) return "They're on the Free plan, which has no business number. It comes with Solo and up.";
  const noCard = ac && (["checkout", "past_due", "cancelled"].includes(String(ac.status)) || (ac.status === "trial" && ac.checkout_url && !ac.stripe_subscription_id));
  if (!noCard) return "";
  return ac.status === "past_due" ? "Their payment failed. Switch the number on once their card is updated." : ac.status === "cancelled" ? "Their plan is cancelled." : "They haven't added a card yet. Switch the number on once they have.";
}
/* point the Twilio number at functions/inbox (calls, texts, call status). Free: only changes settings. */
async function pointHooks(num: string): Promise<string> {
  const sid = (Deno.env.get("TWILIO_ACCOUNT_SID") ?? "").trim(), tok = (Deno.env.get("TWILIO_AUTH_TOKEN") ?? "").trim();
  const inbox = `${SB_URL}/functions/v1/inbox`;
  const manual = `Set the number's webhooks in Twilio: calls ${inbox}?hook=voice, call status ${inbox}?hook=call_end, messages ${inbox}?hook=sms (all POST).`;
  if (!sid || !tok) return "Twilio isn't connected yet. " + manual;
  const auth = { Authorization: "Basic " + btoa(`${sid}:${tok}`) };
  try {
    const l = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(num)}`, { headers: auth });
    const pn = l.ok ? (await l.json())?.incoming_phone_numbers?.[0] : null;
    if (!pn?.sid) return "That number isn't in this Twilio account. " + manual;
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers/${pn.sid}.json`, { method: "POST", headers: { ...auth, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ VoiceUrl: `${inbox}?hook=voice`, VoiceMethod: "POST", StatusCallback: `${inbox}?hook=call_end`, StatusCallbackMethod: "POST", SmsUrl: `${inbox}?hook=sms`, SmsMethod: "POST" }).toString() });
    return r.ok ? "Webhooks set in Twilio." : "Twilio didn't accept the webhooks. " + manual;
  } catch { return "Couldn't reach Twilio. " + manual; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const who = await admin(req);
  if (!who) return json({ ok: false, error: "not authorized" }, 403);
  let b: { op?: string; user_id?: string; status?: string; number?: string } = {};
  try { b = await req.json(); } catch { /* none */ }

  if (b.op === "list") {
    const r = await fetch(`${SB_URL}/rest/v1/client_settings?select=user_id,email,data,updated_at&data->phone=not.is.null&order=updated_at.desc`, { headers: H });
    const rows = (r.ok ? await r.json() : []) as { user_id: string; email: string; data: Record<string, any>; updated_at: string }[];
    return json({ ok: true, data: rows.map((x) => ({
      user_id: x.user_id, email: x.email, business: x.data?.company?.name ?? "",
      number: x.data?.phone?.number ?? x.data?.company?.phone ?? "", type: x.data?.phone?.type ?? "", path: x.data?.phone?.path ?? "",
      legal: x.data?.phone?.legal ?? "", status: x.data?.phone?.status ?? "", callsAt: x.data?.phone?.callsAt ?? "", requestedAt: x.data?.phone?.requestedAt ?? "", liveAt: x.data?.phone?.liveAt ?? "",
    })) });
  }

  if (b.op === "connect") {
    const d = String((b as { number?: string }).number ?? "").replace(/\D/g, "").slice(-10);
    if (!b.user_id || d.length !== 10) return json({ ok: false, error: "Enter the 10-digit Twilio number." }, 400);
    const card = await cardOk(b.user_id); if (card) return json({ ok: false, error: card }, 409);
    const g = await fetch(`${SB_URL}/rest/v1/client_settings?user_id=eq.${encodeURIComponent(b.user_id)}&select=data`, { headers: H });
    const row = (g.ok ? await g.json() : [])[0];
    if (!row) return json({ ok: false, error: "client not found" }, 404);
    const num = "+1" + d, cell = String(row.data?.owner?.phone ?? "").replace(/\D/g, "").slice(-10);
    const taken = await fetch(`${SB_URL}/rest/v1/text_numbers?number=eq.${encodeURIComponent(num)}&owner=neq.${encodeURIComponent(b.user_id)}&select=owner&limit=1`, { headers: H });
    if (taken.ok && (await taken.json()).length) return json({ ok: false, error: "That number belongs to another account." }, 409);
    // one number per account: any older one is switched off, never deleted
    await fetch(`${SB_URL}/rest/v1/text_numbers?owner=eq.${encodeURIComponent(b.user_id)}&number=neq.${encodeURIComponent(num)}`, { method: "PATCH", headers: H, body: JSON.stringify({ live: false }) });
    const up = await fetch(`${SB_URL}/rest/v1/text_numbers?on_conflict=number`, { method: "POST", headers: { ...H, Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ number: num, owner: b.user_id, live: true, texts_ok: false, forward_to: cell.length === 10 ? cell : "", provider: "twilio" }) });
    if (!up.ok) return json({ ok: false, error: "Couldn't save the number: " + (await up.text()).slice(0, 120) }, 500);
    const data = row.data ?? {};
    data.phone = { ...(data.phone ?? {}), number: num, status: "calls", callsAt: new Date().toISOString() };
    await fetch(`${SB_URL}/rest/v1/client_settings?user_id=eq.${encodeURIComponent(b.user_id)}`, { method: "PATCH", headers: H, body: JSON.stringify({ data, updated_at: new Date().toISOString() }) });
    const hooks = await pointHooks(num);
    fetch(`${SB_URL}/rest/v1/audit_log`, { method: "POST", headers: H, body: JSON.stringify({ actor: who, op: "phone.connect", args: { user_id: b.user_id, number: num }, ok: true, status: 200 }) }).catch(() => {});
    return json({ ok: true, hooks });
  }

  if (b.op === "set") {
    const status = b.status === "live" || b.status === "pending" ? b.status : "none";
    if (!b.user_id) return json({ ok: false, error: "user_id required" }, 400);
    const g = await fetch(`${SB_URL}/rest/v1/client_settings?user_id=eq.${encodeURIComponent(b.user_id)}&select=data`, { headers: H });
    const row = (g.ok ? await g.json() : [])[0];
    if (!row) return json({ ok: false, error: "client not found" }, 404);
    /* a live number costs money to register and run: only for accounts with a card on file (2026-12-02) */
    if (status === "live") { const card = await cardOk(b.user_id); if (card) return json({ ok: false, error: card }, 409); }
    // texting on/off on the number itself (calls stay as they are); "none" switches the number off
    const has = await fetch(`${SB_URL}/rest/v1/text_numbers?owner=eq.${encodeURIComponent(b.user_id)}&live=is.true&select=number&limit=1`, { headers: H });
    const live = has.ok ? (await has.json()).length > 0 : false;
    if (status === "live" && !live) return json({ ok: false, error: "Connect their Twilio number first (calls), then mark texting approved." }, 409);
    await fetch(`${SB_URL}/rest/v1/text_numbers?owner=eq.${encodeURIComponent(b.user_id)}`, { method: "PATCH", headers: H,
      body: JSON.stringify(status === "live" ? { texts_ok: true, texts_ok_at: new Date().toISOString() } : status === "pending" ? { texts_ok: false } : { live: false, texts_ok: false }) });
    const data = row.data ?? {};
    data.phone = { ...(data.phone ?? {}), status: status === "none" ? "" : status === "pending" && live ? "calls" : status, ...(status === "live" ? { liveAt: new Date().toISOString() } : {}) };
    const p = await fetch(`${SB_URL}/rest/v1/client_settings?user_id=eq.${encodeURIComponent(b.user_id)}`, {
      method: "PATCH", headers: H, body: JSON.stringify({ data, updated_at: new Date().toISOString() }) });
    fetch(`${SB_URL}/rest/v1/audit_log`, { method: "POST", headers: H, body: JSON.stringify({ actor: who, op: "phone.set", args: { user_id: b.user_id, status }, ok: p.ok, status: p.status }) }).catch(() => {});
    return json({ ok: p.ok });
  }
  return json({ ok: false, error: "unknown op" }, 400);
});
