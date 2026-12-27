// inbox — business texting, missed calls, and the Texts / Email pages, in BuilderPro (2026-12-01).
// Replaces ghl-messaging and HighLevel's phone side. The phone company is Twilio;
// nothing goes out until an account has a live number in text_numbers and the
// TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN secrets are set.
//
// The app's Texts and Email pages (same requests they sent to ghl-messaging):
//   { action:"list" }                                   -> { ok, conversations:[{id,contactId,name,phone,email,last,lastDate,dir,unread,lisa}] }
//   { action:"thread", id }                             -> { ok, messages:[{id,dir,body,date,type,activity}] }
//   { action:"send", msgType:"SMS"|"Email", contactId, message, subject?, html?, attachments? } -> { ok }
//     A text from the team pauses Lisa on that conversation for 24 hours.
//   { op:"status" }                                     -> { ok, live, number }
//   { op:"resume", contactId }                          -> Lisa answers that conversation again
// (owner or office sign-in)
//
// The phone company calls these (Twilio webhooks, signed with the auth token):
//   ?hook=sms        a text came in: STOP/START, then Lisa answers (or the team is alerted)
//   ?hook=voice      a call came in: rings the owner's cell for 20 seconds; after hours
//                    (or with no cell set) Lisa answers right away
//   ?hook=voice_done the ring ended: unanswered = Lisa answers (or, with her calls off,
//                    the missed call text-back); caller hung up = missed call text-back
//   ?hook=voice_turn Lisa heard them: she answers (functions/lisa op voice), and may
//   ?hook=voice_wait transfer the call to the owner's cell, or say goodbye and hang up
//   ?hook=xfer_done  the transfer ended: no answer = she takes a message
//   ?hook=call_end   the call is over (the number's call status callback): a call
//                    Lisa answered where they never spoke gets the missed call text
//   ?hook=status     delivery receipts
// The timer (pg_cron bp-texting, x-cron-key) sends what's due:
//   { op:"flush" }
//
// Cost protection (2026-12-02), all here so every text and call passes it:
//   - texts only go to US and Canadian numbers (no Caribbean +1 or premium area codes)
//   - per account: 60 texts an hour, 300 a day; per person: 4 automatic texts a day (25 in a conversation)
//   - the plan's monthly texts and Lisa minutes (plan_limits, counted in usage_month); trials get 30 minutes, 100 texts
//   - an account that's past due, cancelled or never added a card: no texts, no Lisa, calls get a short message
//   - calls: blocked or failed caller ID and spoofed numbers never reach Lisa; at most 4 Lisa calls a day from one
//     number and 20 an hour per account; 10 minutes and 20 back-and-forths per call
//
// Deploy with JWT verification off; the checks are here.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND = Deno.env.get("RESEND_API_KEY") ?? "";
const TW_SID = (Deno.env.get("TWILIO_ACCOUNT_SID") ?? "").trim();
const TW_TOKEN = (Deno.env.get("TWILIO_AUTH_TOKEN") ?? "").trim();
const SELF = `${SB_URL}/functions/v1/inbox`;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-key", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const xml = (body = "") => new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`, { headers: { "Content-Type": "text/xml" } });
const sbH = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
async function rest(path: string, init: RequestInit = {}): Promise<Row[]> {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...sbH, ...(init.headers ?? {}) } });
  if (!r.ok) throw new Error(`${path.split("?")[0]} ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const t = await r.text(); try { const d = t ? JSON.parse(t) : []; return Array.isArray(d) ? d : [d]; } catch { return []; }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (s: unknown, n: number) => String(s ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, n);
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "").slice(-10);
const e164 = (d: string) => "+1" + digits(d);
const pretty = (d: string) => { const x = digits(d); return x.length === 10 ? `(${x.slice(0, 3)}) ${x.slice(3, 6)}-${x.slice(6)}` : x; };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const first = (n: unknown) => clean(n, 60).split(/\s+/)[0] || "there";
const now = () => new Date().toISOString();
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;
/* keep working after the response is sent (Supabase's background tasks) */
const later = (p: Promise<unknown>) => { const q = p.catch((e) => console.error("later", String(e).slice(0, 200))); try { EdgeRuntime?.waitUntil(q); } catch { /* awaited by nobody */ } };

/* ---------- the business ---------- */
const TZ_BY_STATE: Record<string, string> = {
  CA: "America/Los_Angeles", WA: "America/Los_Angeles", OR: "America/Los_Angeles", NV: "America/Los_Angeles",
  AZ: "America/Phoenix", UT: "America/Denver", CO: "America/Denver", NM: "America/Denver", WY: "America/Denver", MT: "America/Denver", ID: "America/Boise",
  TX: "America/Chicago", OK: "America/Chicago", KS: "America/Chicago", NE: "America/Chicago", SD: "America/Chicago", ND: "America/Chicago", MN: "America/Chicago",
  IA: "America/Chicago", MO: "America/Chicago", AR: "America/Chicago", LA: "America/Chicago", MS: "America/Chicago", AL: "America/Chicago", TN: "America/Chicago",
  WI: "America/Chicago", IL: "America/Chicago", AK: "America/Anchorage", HI: "Pacific/Honolulu",
};
function tzOf(address: unknown): string {
  const a = String(address ?? ""), st = (a.match(/\b([A-Z]{2})\b\s*\d{5}/) ?? a.match(/,\s*([A-Z]{2})\s*(?:,|$)/) ?? [])[1] ?? "";
  return st ? (TZ_BY_STATE[st] ?? "America/New_York") : "America/Los_Angeles";
}
type Biz = { owner: string; name: string; email: string; assistant: string; tz: string; hours: Row; on: Record<string, boolean> };
const bizCache = new Map<string, Biz>();
async function biz(owner: string): Promise<Biz> {
  const hit = bizCache.get(owner); if (hit) return hit;
  const [cs, br, ac, au] = await Promise.all([
    rest(`client_settings?user_id=eq.${owner}&select=data&limit=1`).catch(() => []),
    rest(`ai_brain?owner=eq.${owner}&select=assistant_name,business_name&order=updated_at.desc&limit=1`).catch(() => []),
    rest(`accounts?user_id=eq.${owner}&select=business,email&limit=1`).catch(() => []),
    rest(`automations?owner=eq.${owner}&select=key,enabled`).catch(() => []),
  ]);
  const d = cs[0]?.data ?? {}, co = d.company ?? {};
  const b: Biz = { owner, name: clean(co.name || br[0]?.business_name || ac[0]?.business || "us", 80), email: clean(co.email || ac[0]?.email, 160),
    assistant: clean(br[0]?.assistant_name || "Lisa", 40), tz: tzOf(co.address), hours: d.hours && typeof d.hours === "object" ? d.hours : {},
    on: Object.fromEntries(au.map((x) => [x.key, !!x.enabled])) };
  bizCache.set(owner, b); return b;
}
/* the texting automations are on unless the owner switched them off */
const isOn = (b: Biz, key: string) => key in b.on ? b.on[key] : true;
const localParts = (tz: string, at = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(at).map((x) => [x.type, x.value]));
  return { dow: String(p.weekday).slice(0, 3).toLowerCase(), mins: Number(p.hour) * 60 + Number(p.minute) };
};
const mm = (t: unknown) => { const [h, m] = String(t ?? "").split(":").map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : NaN; };
/* open right now, by Settings > Hours (8am to 7pm when never set) */
function openNow(b: Biz): boolean {
  const { dow, mins } = localParts(b.tz), h = b.hours[dow];
  if (h && typeof h === "object") return !!h.open && mins >= mm(h.from) && mins < mm(h.to);
  return mins >= 8 * 60 && mins < 19 * 60;
}
async function notify(owner: string, title: string, body: string, priority: string, dedupe: string, link = "messaging") {
  await rest("rpc/bp_notify", { method: "POST", body: JSON.stringify({ p_owner: owner, p_kind: "texts", p_title: title.slice(0, 140), p_body: body.slice(0, 400), p_link: link, p_job: null, p_priority: priority, p_dedupe: dedupe, p_audience: "office" }) }).catch(() => {});
}
const hourKey = () => now().slice(0, 13);

/* ---------- cost protection ---------- */
/* +1 numbers outside the US and Canada (the Caribbean and Bermuda), where text fraud sends texts */
const NON_US_NPA = new Set(["242", "246", "264", "268", "284", "345", "441", "473", "649", "658", "664", "721", "758", "767", "784", "809", "829", "849", "868", "869", "876"]);
const PREMIUM_NPA = new Set(["900", "976", "500", "521", "522", "523", "524", "525", "526", "527", "528", "529", "532", "533", "544", "566", "577", "588", "600", "700", "710"]);
const usNumber = (d: string) => /^[2-9]\d{2}[2-9]\d{6}$/.test(d) && !NON_US_NPA.has(d.slice(0, 3)) && !PREMIUM_NPA.has(d.slice(0, 3)) && !/^[2-9]11$/.test(d.slice(0, 3)) && !/^[2-9]11$/.test(d.slice(3, 6));
const AUTO_PER_PERSON = 4, CHAT_PER_PERSON = 25, PER_HOUR = 60, PER_DAY = 300;
const segments = (t: string) => { const n = String(t ?? "").length; return n <= 160 ? 1 : Math.ceil(n / 153); };
const month = () => now().slice(0, 7);
async function count(path: string): Promise<number> {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: { ...sbH, Prefer: "count=exact", Range: "0-0" } }); await r.body?.cancel();
    return Number((r.headers.get("content-range") ?? "*/0").split("/")[1] || 0);
  } catch { return 0; }
}
type Acct = { paused: string; lisaMin: number; usedMin: number; texts: number; usedTexts: number };
const acctCache = new Map<string, Acct>();
let limCache: Row[] | null = null;
/* where an account stands this month. No accounts row (BuilderPro's own house account) = no limits. */
async function acct(owner: string): Promise<Acct> {
  if (acctCache.has(owner)) return acctCache.get(owner)!;
  const a = (await rest(`accounts?user_id=eq.${owner}&select=status,plan,checkout_url,stripe_subscription_id&limit=1`).catch(() => []))[0];
  // a trial that went to Stripe checkout but never got a subscription has no card yet
  if (a && a.status === "trial" && a.checkout_url && !a.stripe_subscription_id) a.status = "checkout";
  let out: Acct = { paused: "", lisaMin: 1e9, usedMin: 0, texts: 1e9, usedTexts: 0 };
  if (a) {
    const st = String(a.status ?? "");
    const paused = st === "past_due" ? "past_due" : st === "cancelled" ? "cancelled" : st === "checkout" ? "no_card" : "";
    limCache ??= await rest("plan_limits?select=plan,call_minutes,texts").catch(() => []);
    const lim = limCache.find((x) => x.plan === (st === "trial" ? "trial" : String(a.plan ?? ""))) ?? limCache.find((x) => x.plan === "trial") ?? {};
    const u = (await rest(`usage_month?user_id=eq.${owner}&month=eq.${month()}&select=lisa_minutes,texts&limit=1`).catch(() => []))[0] ?? {};
    out = { paused, lisaMin: Number(lim.call_minutes ?? 30), usedMin: Number(u.lisa_minutes ?? 0), texts: Number(lim.texts ?? 100), usedTexts: Number(u.texts ?? 0) };
  }
  acctCache.set(owner, out); return out;
}
const PAUSED_WHY: Record<string, string> = { past_due: "your card payment didn't go through", cancelled: "your plan is cancelled", no_card: "there's no card on your account yet" };
async function pausedNotice(owner: string, why: string) {
  await notify(owner, "Texts and Lisa are paused", `Lisa isn't answering and texts aren't going out because ${PAUSED_WHY[why] ?? "your account is paused"}. Update your plan in Settings to turn them back on.`, "high", `paused:${why}:${now().slice(0, 10)}`, "settings");
}
const usageAdd = (owner: string, minutes: number, texts: number) =>
  rest("rpc/bp_usage_add", { method: "POST", body: JSON.stringify({ p_owner: owner, p_minutes: minutes, p_texts: texts }) }).catch(() => {});
/* may Lisa answer this call? "" = yes, otherwise why not */
async function lisaCallBlocked(owner: string, phone: string, p: Record<string, string>): Promise<string> {
  const a = await acct(owner);
  if (a.paused) return "paused";
  if (a.usedMin >= a.lisaMin) return "minutes";
  if (phone.length !== 10 || !usNumber(phone)) return "caller";                 // blocked, private or overseas caller ID
  if (/^TN-Validation-Failed/i.test(String(p.StirVerstat ?? ""))) return "spoofed"; // the phone company says the caller ID is fake
  const day = new Date(Date.now() - 864e5).toISOString(), hour = new Date(Date.now() - 3600e3).toISOString();
  if (await count(`lisa_messages?owner=eq.${owner}&thread=eq.${phone}&meta->>call_start=eq.true&created_at=gt.${day}&select=id`) >= 4) return "repeat";
  if (await count(`lisa_messages?owner=eq.${owner}&meta->>call_start=eq.true&created_at=gt.${hour}&select=id`) >= 20) return "flood";
  return "";
}

/* ---------- numbers, contacts, opt-outs ---------- */
async function numberByTo(to: string): Promise<Row | null> {
  return (await rest(`text_numbers?number=eq.${encodeURIComponent(e164(to))}&live=is.true&select=*&limit=1`).catch(() => []))[0] ?? null;
}
async function numberOf(owner: string): Promise<Row | null> {
  return (await rest(`text_numbers?owner=eq.${owner}&live=is.true&select=*&limit=1`).catch(() => []))[0] ?? null;
}
/* calls work the day a number is connected; texts wait until the carriers approve the
   business's registration (A2P 10DLC, 1-2 weeks), when the Command Center sets texts_ok */
const textsOn = (num: Row | null) => !!num && num.texts_ok !== false;
const backBy = (num: Row | null) => textsOn(num) ? "text" : "call";
const providerReady = () => !!(TW_SID && TW_TOKEN);
async function optedOut(owner: string, phone: string): Promise<boolean> {
  return (await rest(`text_optouts?owner=eq.${owner}&phone=eq.${phone}&active=is.true&select=phone&limit=1`).catch(() => [])).length > 0;
}
async function contactByPhone(owner: string, phone: string): Promise<Row | null> {
  const all = await rest(`contacts?owner=eq.${owner}&phone=neq.&select=id,name,phone,email,tags&order=date_added.desc&limit=3000`).catch(() => []);
  return all.find((c) => digits(c.phone) === phone) ?? null;
}
/* an existing customer: a job with this phone that's under way or done */
async function isCustomer(owner: string, phone: string): Promise<Row | null> {
  const pf = await rest(`portal_finance?owner=eq.${owner}&select=jobs&limit=1`).catch(() => []);
  const jobs = Array.isArray(pf[0]?.jobs) ? pf[0].jobs : [];
  return jobs.find((j: Row) => j && digits(j.phone) === phone && ["active", "done"].includes(String(j.status))) ?? null;
}
async function thread(owner: string, phone: string, patch: Row = {}): Promise<Row> {
  return (await rest("lisa_threads?on_conflict=owner,thread", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({ owner, thread: phone, channel: "sms", last_at: now(), ...patch }) }).catch(() => []))[0] ?? {};
}
const addMsg = (owner: string, phone: string, role: string, body: string, meta: Row = {}) =>
  rest("lisa_messages", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ owner, thread: phone, role, body: body.slice(0, 1600), meta }) }).catch(() => {});

/* ---------- Twilio ---------- */
async function twilioSend(from: string, to: string, body: string): Promise<{ ok: boolean; id: string; detail: string }> {
  if (!providerReady()) return { ok: false, id: "", detail: "texting not set up" };
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TW_SID}/Messages.json`, { method: "POST",
      headers: { Authorization: "Basic " + btoa(`${TW_SID}:${TW_TOKEN}`), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: e164(to), From: from, Body: body, StatusCallback: `${SELF}?hook=status` }).toString(), signal: AbortSignal.timeout(15000) });
    const d = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, id: String(d.sid ?? ""), detail: "" } : { ok: false, id: "", detail: `twilio ${r.status}: ${String(d.message ?? "").slice(0, 160)}` };
  } catch (e) { return { ok: false, id: "", detail: String(e).slice(0, 160) }; }
}
/* every webhook is signed: HMAC-SHA1 of the URL plus the sorted form fields, with the auth token */
async function twilioSigned(req: Request, params: Record<string, string>): Promise<boolean> {
  const sig = req.headers.get("x-twilio-signature") ?? "";
  if (!sig || !TW_TOKEN) return false;
  const url = SELF + new URL(req.url).search;
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(TW_TOKEN), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
  return btoa(String.fromCharCode(...mac)) === sig;
}

/* ---------- sending what's due ---------- */
const QUIET_OK = new Set(["lisa", "team", "auto:missed_call_text", "auto:missed_call_after_hours"]);
async function sendRow(row: Row): Promise<string> {
  // claim it, so two timers never send the same text
  const got = await rest(`text_outbox?id=eq.${row.id}&status=eq.queued`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ status: "sending" }) }).catch(() => []);
  if (!got.length) return "taken";
  const set = (p: Row) => rest(`text_outbox?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(p) }).catch(() => {});
  const num = await numberOf(row.owner);
  if (!num || !providerReady()) { await set({ status: "held", detail: "texting not set up" }); return "held"; }
  if (!textsOn(num)) { await set({ status: "held", detail: "texting not approved yet" }); return "held"; }
  if (await optedOut(row.owner, row.to_phone)) { await set({ status: "skipped", detail: "opted out" }); return "skipped"; }
  // cost protection: where it goes, how many, and whether the account is paying
  const to = digits(row.to_phone);
  if (!usNumber(to)) { await set({ status: "skipped", detail: "not a US or Canadian number" }); return "skipped"; }
  const a = await acct(row.owner);
  if (a.paused) { await set({ status: "held", detail: "account paused: " + a.paused }); await pausedNotice(row.owner, a.paused); return "held"; }
  if (a.usedTexts + segments(row.body) > a.texts) {
    await set({ status: "held", detail: "monthly texts used up" });
    await notify(row.owner, "You've used this month's texts", `Your plan includes ${a.texts} texts a month and they're used up, so texts are on hold until the 1st. Move to a bigger plan in Settings to keep texting.`, "high", `texts-cap:${month()}`, "settings");
    await rest(`usage_month?user_id=eq.${row.owner}&month=eq.${month()}&texts_capped_at=is.null`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ texts_capped_at: now() }) }).catch(() => {});
    return "held";
  }
  const hourAgo = new Date(Date.now() - 3600e3).toISOString(), dayAgo = new Date(Date.now() - 864e5).toISOString();
  const sentSince = (t: string, extra = "") => count(`text_outbox?owner=eq.${row.owner}&status=in.(sent,delivered)&sent_at=gt.${t}${extra}&select=id`);
  if (await sentSince(hourAgo) >= PER_HOUR) { await set({ status: "queued", send_at: new Date(Date.now() + 20 * 60e3).toISOString() }); return "later"; }
  if (await sentSince(dayAgo) >= PER_DAY) {
    await set({ status: "held", detail: "daily text limit" });
    await notify(row.owner, "Texting paused for today", `Your account sent ${PER_DAY} texts in the last day, so the rest wait. If that wasn't you, tell us right away.`, "high", `texts-day:${now().slice(0, 10)}`);
    return "held";
  }
  const chat = row.kind === "lisa" || row.kind === "team";
  if (await sentSince(dayAgo, `&to_phone=eq.${to}` + (chat ? "" : "&kind=like.auto*")) >= (chat ? CHAT_PER_PERSON : AUTO_PER_PERSON)) { await set({ status: "skipped", detail: "too many texts to this number today" }); return "skipped"; }
  const b = await biz(row.owner);
  // automation texts only go out 8am to 8pm where the business is
  if (!QUIET_OK.has(row.kind)) {
    const { mins } = localParts(b.tz);
    if (mins < 8 * 60 || mins >= 20 * 60) {
      let t = Date.now(); for (let i = 0; i < 96 && (() => { const m = localParts(b.tz, new Date(t)).mins; return m < 8 * 60 || m >= 20 * 60; })(); i++) t += 15 * 60e3;
      await set({ status: "queued", send_at: new Date(t + Math.floor(Math.random() * 20) * 60e3).toISOString() }); return "later";
    }
  }
  const r = await twilioSend(num.number, row.to_phone, row.body);
  await set(r.ok ? { status: "sent", provider_id: r.id, sent_at: now(), detail: "" } : { status: "failed", detail: r.detail });
  if (r.ok) { await usageAdd(row.owner, 0, segments(row.body)); a.usedTexts += segments(row.body); }
  if (r.ok && row.log) {
    await addMsg(row.owner, row.to_phone, row.kind === "team" ? "team" : "lisa", row.body, { kind: row.kind });
    await thread(row.owner, row.to_phone, row.contact_id ? { contact_id: row.contact_id } : {});
  }
  return r.ok ? "sent" : "failed";
}
async function queue(owner: string, to: string, body: string, kind: string, opts: { dedupe?: string; contactId?: string; delaySec?: number; log?: boolean } = {}): Promise<Row | null> {
  const ins = await rest("text_outbox" + (opts.dedupe ? "?on_conflict=owner,dedupe" : ""), { method: "POST",
    headers: { Prefer: "return=representation" + (opts.dedupe ? ",resolution=ignore-duplicates" : "") },
    body: JSON.stringify({ owner, to_phone: digits(to), body: body.slice(0, 1200), kind, contact_id: opts.contactId || null, dedupe: opts.dedupe || null,
      log: opts.log !== false, send_at: new Date(Date.now() + (opts.delaySec ?? 0) * 1000).toISOString() }) }).catch(() => []);
  return ins[0] ?? null;
}

/* ---------- a text came in ---------- */
const STOP = /^\s*(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout|opt out)\s*[.!]*\s*$/i;
const START = /^\s*(start|unstop)\s*[.!]*\s*$/i;
async function inboundSms(p: Record<string, string>): Promise<Response> {
  const num = await numberByTo(p.To ?? ""); if (!num) return xml();
  const owner = String(num.owner), phone = digits(p.From), body = clean(p.Body, 1600);
  if (phone.length !== 10 || !body) return xml();
  const b = await biz(owner);
  if (STOP.test(body)) {
    await rest("text_optouts?on_conflict=owner,phone", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ owner, phone, active: true, reason: "stop", updated_at: now() }) }).catch(() => {});
    await thread(owner, phone, { paused_until: new Date(Date.now() + 3650 * 864e5).toISOString() });
    await addMsg(owner, phone, "customer", body); await addMsg(owner, phone, "note", "Texted STOP. No more texts go to this number.");
    return xml();   // the phone company sends the unsubscribe confirmation itself
  }
  if (START.test(body)) {
    await rest(`text_optouts?owner=eq.${owner}&phone=eq.${phone}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ active: false, updated_at: now() }) }).catch(() => {});
    await thread(owner, phone, { paused_until: null });
    await addMsg(owner, phone, "customer", body); await addMsg(owner, phone, "note", "Texted START. Texts are back on.");
    return xml();
  }
  const c = await contactByPhone(owner, phone), cust = await isCustomer(owner, phone);
  const name = clean(c?.name || cust?.name || "", 80) || pretty(phone);
  // existing customers and switched-off Lisa: the team answers
  const ac = await acct(owner);
  if (ac.paused) await pausedNotice(owner, ac.paused);
  if (cust || !textsOn(num) || !isOn(b, "lisa_texts") || await optedOut(owner, phone) || ac.paused || ac.usedTexts >= ac.texts || !usNumber(phone)) {
    await thread(owner, phone, { contact_id: c?.id ?? null, name: c?.name ?? "" });
    await addMsg(owner, phone, "customer", body);
    await notify(owner, `New text from ${name}`, body.slice(0, 300), "normal", `txt-in:${phone}:${hourKey()}`);
    return xml();
  }
  // Lisa answers, 30 to 90 seconds later like a person would. The phone company
  // only waits 15 seconds for this webhook, so she works after it's answered.
  later(lisaAnswers(owner, phone, body, c, name, p.MessageSid || ""));
  return xml();
}
async function lisaAnswers(owner: string, phone: string, body: string, c: Row | null, name: string, sid: string) {
  let d: Row = {};
  try {
    const r = await fetch(`${SB_URL}/functions/v1/lisa`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${SB_SERVICE}`, apikey: SB_SERVICE, "x-internal-key": SB_SERVICE },
      body: JSON.stringify({ op: "reply", owner, from: phone, name: c?.name ?? "", message: body, channel: "sms" }), signal: AbortSignal.timeout(110000) });
    d = await r.json().catch(() => ({}));
  } catch { d = {}; }
  if (d.reply) await queue(owner, phone, String(d.reply), "lisa", { dedupe: "in:" + (sid || phone + ":" + Date.now()), contactId: c?.id ?? undefined, delaySec: d.after_hours ? 20 : 30 + Math.floor(Math.random() * 61), log: false });
  else if (!d.paused && !d.after_hours && !d.limited) await notify(owner, `New text from ${name}`, body.slice(0, 300), "high", `txt-in:${phone}:${hourKey()}`);   // Lisa couldn't answer
}

/* ---------- calls ---------- */
async function missedCall(num: Row, from: string, afterHours: boolean) {
  const owner = String(num.owner), phone = digits(from), b = await biz(owner);
  if (phone.length !== 10 || !usNumber(phone)) return;
  const c = await contactByPhone(owner, phone), cust = await isCustomer(owner, phone);
  const who = clean(c?.name || cust?.name || "", 80) || pretty(phone);
  if (!textsOn(num)) {   // no text-back until texting is approved: the owner calls them
    await notify(owner, `Missed call from ${who}`, `Call them back at ${pretty(phone)}. Missed-call texts start once your business number is approved for texting.`, "high", `call:${phone}:${hourKey()}`);
    return;
  }
  await notify(owner, `Missed call from ${who}`, afterHours ? "After hours. They got a text saying you'll call in the morning." : "They got a text back. Call them when you can.", "normal", `call:${phone}:${hourKey()}`);
  const key = afterHours ? "missed_call_after_hours" : "missed_call_text";
  if (!isOn(b, key) || await optedOut(owner, phone)) return;
  const fn = c?.name || cust?.name ? first(c?.name || cust?.name) : "";
  const text = afterHours
    ? `${fn ? "Hi " + fn + ", s" : "S"}orry we missed you! This is ${b.name}. We'll call you first thing in the morning. If it's easier, just text us here what you need.`
    : cust ? `Hi ${fn || "there"}, sorry we missed your call! We'll call you right back, or just text us here.`
    : `Hi, this is ${b.assistant}, ${b.name}'s AI assistant. Sorry we missed your call! How can we help?`;
  await thread(owner, phone, { contact_id: c?.id ?? null });
  await queue(owner, phone, text, "auto:" + key, { dedupe: `mc:${phone}:${hourKey()}`, contactId: c?.id });
  await rest("automation_runs?on_conflict=owner,dedupe", { method: "POST", headers: { Prefer: "return=minimal,resolution=ignore-duplicates" },
    body: JSON.stringify({ owner, key, dedupe: `mc:${phone}:${hourKey()}`, channel: "text", status: "sent", to_addr: pretty(phone), detail: "" }) }).catch(() => {});
}
/* ---------- Lisa on the phone ---------- */
const VOICE = "Polly.Joanna-Neural";
const say = (t: string) => `<Say voice="${VOICE}">${esc(t)}</Say>`;
const hookUrl = (hook: string, q: Record<string, string | number>) => esc(`${SELF}?hook=${hook}&` + new URLSearchParams(Object.fromEntries(Object.entries(q).map(([k, v]) => [k, String(v)]))).toString());
const listen = (text: string, q: Record<string, string | number>) =>
  `<Gather input="speech" action="${hookUrl("voice_turn", q)}" method="POST" speechTimeout="auto" timeout="8" speechModel="phone_call" language="en-US" actionOnEmptyResult="true">${say(text)}</Gather>`;
const lisaOn = (b: Biz) => isOn(b, "lisa_calls") && !!(Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
async function lisaPicksUp(num: Row, p: Record<string, string>): Promise<Response> {
  const owner = String(num.owner), phone = digits(p.From), b = await biz(owner), sid = clean(p.CallSid, 64);
  const c = phone.length === 10 ? await contactByPhone(owner, phone) : null;
  if (phone.length === 10) {
    await thread(owner, phone, { contact_id: c?.id ?? null });
    await addMsg(owner, phone, "note", `Call from ${pretty(phone)}. ${b.assistant} answered.`, { call: sid, call_start: true, after_hours: !openNow(b) });
  }
  // callers are told up front it's an AI that takes notes (state AI-disclosure rules; calls are never recorded)
  return xml(listen(`Hi, thanks for calling ${b.name}. I'm ${b.assistant}, their AI assistant, and I'll take notes so the team can follow up. How can I help?`, { s: Date.now(), t: 0, e: 0 }));
}
/* what Lisa says for one turn, once functions/lisa has it */
async function replyFor(owner: string, phone: string, sid: string, t: number): Promise<Row | null> {
  return (await rest(`lisa_messages?owner=eq.${owner}&thread=eq.${phone}&role=eq.lisa&meta->>call=eq.${encodeURIComponent(sid)}&meta->>turn=eq.${t}&select=body,meta&limit=1`).catch(() => []))[0] ?? null;
}
async function waitReply(owner: string, phone: string, sid: string, t: number, ms: number): Promise<Row | null> {
  const end = Date.now() + ms;
  while (Date.now() < end) { const r = await replyFor(owner, phone, sid, t); if (r) return r; await new Promise((z) => setTimeout(z, 600)); }
  return null;
}
async function speak(num: Row, r: Row, q: Record<string, string | number>): Promise<Response> {
  const text = String(r.body ?? "").trim() || "Sorry, could you say that again?";
  if (r.meta?.transfer) {
    const fwd = digits(num.forward_to);
    if (fwd.length === 10) return xml(`${say(text)}<Dial timeout="20" action="${hookUrl("xfer_done", q)}">${e164(fwd)}</Dial>`);
    await notify(String(num.owner), "Call them back within the hour", `${pretty(String(q.from ?? ""))} asked for you on the phone.`, "high", `xfer:${q.sid}`);
    return xml(`${say(text + " Actually, I can't reach them right this second. I'll have them call you back within the hour.")}<Hangup/>`);
  }
  if (r.meta?.end) return xml(`${say(text)}<Hangup/>`);
  return xml(listen(text, { s: q.s, t: q.t, e: 0 }));
}
async function voiceTurn(p: Record<string, string>, url: URL): Promise<Response> {
  const num = await numberByTo(p.To ?? ""); if (!num) return xml("<Hangup/>");
  const owner = String(num.owner), phone = digits(p.From), sid = clean(p.CallSid, 64), b = await biz(owner);
  const s = Number(url.searchParams.get("s")) || Date.now(), e = Number(url.searchParams.get("e")) || 0;
  let t = Number(url.searchParams.get("t")) || 0;
  const speech = clean(p.SpeechResult, 800);
  // ten minutes and twenty back-and-forths is the most a call runs
  if (Date.now() - s > 9.5 * 60e3 || t >= 20) {
    await notify(owner, `Call them back: ${pretty(phone)}`, `The call with ${b.assistant} ran long.`, "high", `long:${sid}`);
    return xml(`${say("I need to let you go, but I'll have someone call you back shortly. Thanks for calling!")}<Hangup/>`);
  }
  if (!speech) {
    if (e >= 1) return xml(`${say(textsOn(num) ? "Sorry, I didn't catch that. I'll send you a text in a moment." : "Sorry, I didn't catch that. Someone will call you right back.")}<Hangup/>`);   // call_end sends the text (or tells the owner)
    return xml(listen("You still there?", { s, t, e: e + 1 }));
  }
  t += 1;
  later(lisaVoice(owner, phone, speech, sid, t));
  const r = await waitReply(owner, phone, sid, t, 6500);
  if (r) return speak(num, r, { s, t, sid, from: phone });
  return xml(`${say("One sec.")}<Redirect method="POST">${hookUrl("voice_wait", { s, t, w: 1 })}</Redirect>`);
}
async function voiceWait(p: Record<string, string>, url: URL): Promise<Response> {
  const num = await numberByTo(p.To ?? ""); if (!num) return xml("<Hangup/>");
  const owner = String(num.owner), phone = digits(p.From), sid = clean(p.CallSid, 64);
  const s = Number(url.searchParams.get("s")) || Date.now(), t = Number(url.searchParams.get("t")) || 1, w = Number(url.searchParams.get("w")) || 1;
  const r = await waitReply(owner, phone, sid, t, 9000);
  if (r) return speak(num, r, { s, t, sid, from: phone });
  if (w >= 2) {
    await notify(owner, `Call them back: ${pretty(phone)}`, "Lisa couldn't answer on the phone.", "high", `vfail:${sid}`);
    return xml(`${say("Sorry, I'm having trouble on my end. I'll have someone call you back within the hour.")}<Hangup/>`);
  }
  return xml(`${say("Bear with me.")}<Redirect method="POST">${hookUrl("voice_wait", { s, t, w: w + 1 })}</Redirect>`);
}
async function lisaVoice(owner: string, phone: string, speech: string, call: string, turn: number) {
  await fetch(`${SB_URL}/functions/v1/lisa`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${SB_SERVICE}`, apikey: SB_SERVICE, "x-internal-key": SB_SERVICE },
    body: JSON.stringify({ op: "voice", owner, from: phone, speech, call, turn }), signal: AbortSignal.timeout(60000) }).catch(() => null);
}
async function xferDone(p: Record<string, string>): Promise<Response> {
  if (String(p.DialCallStatus) === "completed") return xml("<Hangup/>");
  const num = await numberByTo(p.To ?? ""); if (!num) return xml("<Hangup/>");
  const phone = digits(p.From);
  await notify(String(num.owner), `Call them back within the hour: ${pretty(phone)}`, "They asked for you on the phone and the transfer wasn't picked up.", "high", `xfer:${clean(p.CallSid, 64)}`);
  if (phone.length === 10) await addMsg(String(num.owner), phone, "note", "Transfer wasn't picked up. Promised a call back within the hour.", { call: clean(p.CallSid, 64) });
  return xml(`${say("Sorry, I couldn't get them right now. I'll have them call you back within the hour. Thanks for calling!")}<Hangup/>`);
}
/* the call is over: Lisa answered but they never said anything = a missed call */
async function callEnd(p: Record<string, string>) {
  const num = await numberByTo(p.To ?? ""); if (!num) return;
  const owner = String(num.owner), phone = digits(p.From), sid = clean(p.CallSid, 64);
  if (phone.length !== 10 || !sid) return;
  const rows = await rest(`lisa_messages?owner=eq.${owner}&thread=eq.${phone}&meta->>call=eq.${encodeURIComponent(sid)}&select=role,body,meta,created_at&order=created_at.asc&limit=100`).catch(() => []);
  const start = rows.find((r) => r.meta?.call_start);
  if (!start) return;   // Lisa never picked up: voice / voice_done already handled it
  // Lisa's minutes this month (whole minutes, like the phone company bills)
  const secs = Number(p.CallDuration ?? 0) || Math.max(0, (Date.now() - Date.parse(String(start.created_at ?? now()))) / 1000);
  if (secs > 0 && !rows.some((r) => r.meta?.billed)) {
    await usageAdd(owner, Math.max(1, Math.ceil(secs / 60)), 0);
    await addMsg(owner, phone, "note", `Call ended (${Math.max(1, Math.ceil(secs / 60))} min).`, { call: sid, billed: true });
  }
  const said = rows.filter((r) => r.role === "customer");
  if (!said.length) return missedCall(num, phone, !!start.meta?.after_hours);
  if (!rows.some((r) => r.meta?.end || r.meta?.transfer || r.meta?.summary)) {
    const b = await biz(owner);
    await notify(owner, `Call with ${b.assistant}: ${pretty(phone)}`, `They hung up. Last thing they said: "${clean(said[said.length - 1].body, 200)}"`, "normal", `cend:${sid}`);
  }
}
/* calls Lisa won't take: forward to the owner's cell when there is one, else a short message (no text for robocalls) */
async function noLisa(num: Row, p: Record<string, string>, why: string): Promise<Response> {
  const owner = String(num.owner), b = await biz(owner), phone = digits(p.From);
  if (why === "spoofed") return xml("<Reject/>");
  if (why === "paused") {
    await pausedNotice(owner, (await acct(owner)).paused);
    return xml(`<Say voice="Polly.Joanna">Thanks for calling ${esc(b.name)}. This line can't take calls right now. Please try again later.</Say><Hangup/>`);
  }
  if (why === "minutes") await notify(owner, "Lisa's minutes are used up", "Lisa used this month's call minutes, so calls ring your cell (or get a text back) until the 1st. Move to a bigger plan in Settings for more.", "high", `min-cap:${month()}`, "settings");
  const fwd = digits(num.forward_to);
  if (fwd.length === 10 && openNow(b)) return xml(`<Dial timeout="20" action="${SELF}?hook=voice_done&amp;nolisa=1">${e164(fwd)}</Dial>`);
  if (why === "minutes" || why === "repeat") await missedCall(num, phone, !openNow(b));
  return xml(`<Say voice="Polly.Joanna">Thanks for calling ${esc(b.name)}. We can't pick up right now${why === "minutes" || why === "repeat" ? `, so we'll ${backBy(num)} you right back` : ""}.</Say><Hangup/>`);
}
async function voice(p: Record<string, string>): Promise<Response> {
  const num = await numberByTo(p.To ?? ""); if (!num) return xml("<Reject/>");
  const b = await biz(String(num.owner));
  const why = await lisaCallBlocked(String(num.owner), digits(p.From), p);
  if (why === "paused" || why === "spoofed") return noLisa(num, p, why);
  if (why && (lisaOn(b) || !openNow(b))) return noLisa(num, p, why);
  if (!openNow(b) && lisaOn(b)) return lisaPicksUp(num, p);
  if (!openNow(b)) {
    await missedCall(num, p.From ?? "", true);
    return xml(`<Say voice="Polly.Joanna">Thanks for calling ${esc(b.name)}. We're closed right now. ${textsOn(num) ? "We'll text you in a moment, and call you back" : "We'll call you back"} first thing in the morning.</Say><Hangup/>`);
  }
  const fwd = digits(num.forward_to);
  if (fwd.length === 10) return xml(`<Dial timeout="20" action="${SELF}?hook=voice_done">${e164(fwd)}</Dial>`);
  if (lisaOn(b)) return lisaPicksUp(num, p);
  await missedCall(num, p.From ?? "", false);
  return xml(`<Say voice="Polly.Joanna">Thanks for calling ${esc(b.name)}. We can't pick up right now, so we'll ${backBy(num)} you right back.</Say><Hangup/>`);
}
async function voiceDone(p: Record<string, string>): Promise<Response> {
  if (String(p.DialCallStatus) === "completed") return xml("<Hangup/>");
  const num = await numberByTo(p.To ?? ""); if (!num) return xml("<Hangup/>");
  // they hung up while it rang: a missed call; otherwise nobody picked up: Lisa does
  if (String(p.CallStatus) !== "completed" && lisaOn(await biz(String(num.owner)))) {
    const why = await lisaCallBlocked(String(num.owner), digits(p.From), p);
    if (!why) return lisaPicksUp(num, p);
    if (why === "caller" || why === "flood") return xml(`<Say voice="Polly.Joanna">Sorry we missed you. Please try again later.</Say><Hangup/>`);
  }
  await missedCall(num, p.From ?? "", false);
  return xml(`<Say voice="Polly.Joanna">Sorry we missed you. We'll ${backBy(num)} you right back.</Say><Hangup/>`);
}

/* ---------- the Texts and Email pages ---------- */
async function signedIn(req: Request): Promise<{ owner: string; uid: string } | null> {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt || jwt.split(".").length !== 3) return null;
  let uid = "";
  try { const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${jwt}` } }); uid = r.ok ? String((await r.json())?.id ?? "") : ""; } catch { /* below */ }
  if (!UUID.test(uid)) return null;
  const tm = (await rest(`team_members?member=eq.${uid}&accepted_at=not.is.null&select=owner,role&limit=1`).catch(() => []))[0];
  if (tm && tm.role !== "office") return null;
  return { owner: String(tm?.owner ?? uid), uid };
}
/* a conversation is a contact (its id), or a phone ("p:5551234567") or an email ("e:...") with no contact */
async function who(owner: string, id: string): Promise<{ contact: Row | null; phone: string; email: string }> {
  if (id.startsWith("p:")) { const phone = digits(id.slice(2)); return { contact: await contactByPhone(owner, phone), phone, email: "" }; }
  if (id.startsWith("e:")) return { contact: null, phone: "", email: clean(id.slice(2), 160).toLowerCase() };
  const safe = id.replace(/[^0-9a-zA-Z_-]/g, "");
  const c = (await rest(`contacts?owner=eq.${owner}&or=(${UUID.test(safe) ? `id.eq.${safe},` : ""}ghl_id.eq.${safe})&select=id,name,phone,email,tags&limit=1`).catch(() => []))[0] ?? null;
  return { contact: c, phone: digits(c?.phone), email: clean(c?.email, 160).toLowerCase() };
}
async function list(owner: string) {
  const since = new Date(Date.now() - 120 * 864e5).toISOString();
  const [threads, msgs, mails, contacts] = await Promise.all([
    rest(`lisa_threads?owner=eq.${owner}&last_at=gte.${since}&select=thread,contact_id,name,paused_until,last_at&order=last_at.desc&limit=200`).catch(() => []),
    rest(`lisa_messages?owner=eq.${owner}&created_at=gte.${since}&role=neq.note&select=thread,role,body,created_at&order=created_at.desc&limit=2000`).catch(() => []),
    rest(`email_log?owner=eq.${owner}&created_at=gte.${since}&select=contact_id,to_email,subject,body,created_at&order=created_at.desc&limit=500`).catch(() => []),
    rest(`contacts?owner=eq.${owner}&select=id,name,phone,email&limit=3000`).catch(() => []),
  ]);
  const byPhone = new Map(contacts.filter((c) => digits(c.phone).length === 10).map((c) => [digits(c.phone), c]));
  const byId = new Map(contacts.map((c) => [String(c.id), c]));
  const out = new Map<string, Row>();
  for (const t of threads) {
    const c = (t.contact_id && byId.get(String(t.contact_id))) || byPhone.get(t.thread) || null;
    const id = c ? String(c.id) : "p:" + t.thread;
    const mine = msgs.filter((m) => m.thread === t.thread);
    const lastIdx = mine.findIndex((m) => m.role !== "customer");
    const last = mine[0];
    out.set(id, { id, contactId: id, name: clean(c?.name || t.name, 80) || pretty(t.thread), phone: pretty(t.thread), email: clean(c?.email, 160),
      last: clean(last?.body, 160), lastType: "SMS", lastDate: last?.created_at || t.last_at, dir: last ? (last.role === "customer" ? "inbound" : "outbound") : "",
      unread: last?.role === "customer" ? (lastIdx < 0 ? mine.length : lastIdx) : 0,
      lisa: !(t.paused_until && Date.parse(t.paused_until) > Date.now()) });
  }
  for (const m of mails) {
    const c = m.contact_id ? byId.get(String(m.contact_id)) : contacts.find((x) => clean(x.email, 160).toLowerCase() === String(m.to_email).toLowerCase());
    const id = c ? String(c.id) : "e:" + String(m.to_email).toLowerCase();
    const have = out.get(id);
    if (have && Date.parse(have.lastDate) >= Date.parse(m.created_at)) continue;
    out.set(id, { ...(have ?? { id, contactId: id, name: clean(c?.name, 80) || m.to_email, phone: c?.phone ? pretty(c.phone) : "", email: m.to_email, unread: 0, lisa: false }),
      last: clean(m.subject || m.body, 160), lastType: "Email", lastDate: m.created_at, dir: "outbound" });
  }
  const conversations = [...out.values()].sort((a, b) => Date.parse(b.lastDate) - Date.parse(a.lastDate)).slice(0, 100);
  return { ok: true, conversations };
}
async function threadOf(owner: string, id: string) {
  const w = await who(owner, id);
  const [msgs, mails] = await Promise.all([
    w.phone ? rest(`lisa_messages?owner=eq.${owner}&thread=eq.${w.phone}&select=id,role,body,meta,created_at&order=created_at.asc&limit=500`).catch(() => []) : Promise.resolve([]),
    w.contact || w.email ? rest(`email_log?owner=eq.${owner}&${w.contact ? `or=(contact_id.eq.${w.contact.id}${w.email ? `,to_email.eq.${encodeURIComponent(w.email)}` : ""})` : `to_email=eq.${encodeURIComponent(w.email)}`}&select=id,subject,body,created_at&order=created_at.asc&limit=200`).catch(() => []) : Promise.resolve([]),
  ]);
  const b = await biz(owner);
  const messages = [
    ...msgs.map((m) => m.role === "note" ? { id: m.id, dir: "", body: "", date: m.created_at, type: "note", activity: clean(m.body, 200) }
      : { id: m.id, dir: m.role === "customer" ? "inbound" : "outbound", body: m.body, date: m.created_at, type: m.meta?.channel === "call" ? "Call" : "SMS",
          by: (m.role === "lisa" ? b.assistant : m.role === "team" ? "Team" : "") + (m.meta?.channel === "call" ? (m.role === "customer" ? "On the phone" : " · on the phone") : ""), activity: null }),
    ...mails.map((m) => ({ id: m.id, dir: "outbound", body: (m.subject ? m.subject + "\n\n" : "") + m.body, date: m.created_at, type: "Email", by: "Email", activity: null })),
  ].sort((a, b2) => Date.parse(a.date) - Date.parse(b2.date));
  return { ok: true, messages };
}
async function sendText(owner: string, id: string, text: string) {
  const w = await who(owner, id);
  if (w.phone.length !== 10) return { ok: false, status: "no phone", error: "There's no phone number for this person." };
  const tn = await numberOf(owner);
  if (!tn || !providerReady()) return { ok: false, status: "texting off", error: "Business texting isn't set up yet. Texts go out once your business number is approved." };
  if (!textsOn(tn)) return { ok: false, status: "texting pending", error: "Texting turns on once the phone carriers approve your business number (usually 1 to 2 weeks). Calls already work." };
  if (await optedOut(owner, w.phone)) return { ok: false, status: "opted out", error: "They texted STOP, so texts can't go to them." };
  if (!usNumber(w.phone)) return { ok: false, status: "not US", error: "Texts only go to US and Canadian numbers." };
  const ac = await acct(owner);
  if (ac.paused) return { ok: false, status: "paused", error: `Texting is paused because ${PAUSED_WHY[ac.paused]}. Update your plan in Settings.` };
  if (ac.usedTexts >= ac.texts) return { ok: false, status: "used up", error: `This month's ${ac.texts} texts are used up. Move to a bigger plan in Settings to keep texting.` };
  // the team took over: Lisa stays out of this conversation for a day
  await thread(owner, w.phone, { contact_id: w.contact?.id ?? null, paused_until: new Date(Date.now() + 24 * 3600e3).toISOString() });
  const row = await queue(owner, w.phone, text, "team", { contactId: w.contact?.id });
  const st = row ? await sendRow(row) : "failed";
  return { ok: st === "sent", status: st, error: st === "sent" ? "" : "It didn't send. Try again in a minute." };
}
async function sendEmail(owner: string, uid: string, id: string, b0: Row) {
  const w = await who(owner, id);
  const to = w.email || clean(b0.email, 160).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { ok: false, status: "no email", error: "There's no email address for this person." };
  if (!RESEND) return { ok: false, status: "email off", error: "Email isn't set up yet." };
  const b = await biz(owner), text = clean(b0.text || b0.message, 20000), subject = clean(b0.subject, 200) || `Message from ${b.name}`;
  const html = typeof b0.html === "string" && b0.html.trim() ? String(b0.html).slice(0, 200000) : `<div style="font:15px/1.55 -apple-system,Segoe UI,Arial,sans-serif;color:#0f2540">${esc(text).replace(/\n/g, "<br>")}</div>`;
  const attachments = (Array.isArray(b0.attachments) ? b0.attachments : []).filter((u: unknown) => typeof u === "string" && /^https:\/\//.test(u)).slice(0, 10)
    .map((u: string) => ({ path: u, filename: decodeURIComponent(u.split("/").pop()?.split("?")[0] || "file") }));
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `${b.name.replace(/[<>"]/g, "")} <updates@builderpro-os.com>`, to: [to], subject, html, text, ...(b.email ? { reply_to: b.email } : {}), ...(attachments.length ? { attachments } : {}) }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, status: "failed", error: "The email didn't send. Try again." };
  await rest("email_log", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ owner, contact_id: w.contact?.id ?? null, to_email: to, subject, body: text.slice(0, 20000), provider_id: String(d.id ?? ""), sent_by: uid }) }).catch(() => {});
  return { ok: true, status: "sent" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  bizCache.clear(); acctCache.clear();
  const hook = new URL(req.url).searchParams.get("hook");
  if (hook) {
    const form = await req.formData().catch(() => null);
    const p: Record<string, string> = {}; form?.forEach((v, k) => { p[k] = String(v); });
    if (!(await twilioSigned(req, p))) return new Response("forbidden", { status: 403 });
    try {
      if (hook === "sms") return await inboundSms(p);
      if (hook === "voice") return await voice(p);
      if (hook === "voice_done") return await voiceDone(p);
      if (hook === "voice_turn") return await voiceTurn(p, new URL(req.url));
      if (hook === "voice_wait") return await voiceWait(p, new URL(req.url));
      if (hook === "xfer_done") return await xferDone(p);
      if (hook === "call_end") { await callEnd(p); return xml(); }
      if (hook === "status" && p.MessageSid) {
        const st = String(p.MessageStatus);
        if (["delivered", "undelivered", "failed"].includes(st))
          await rest(`text_outbox?provider_id=eq.${encodeURIComponent(p.MessageSid)}`, { method: "PATCH", headers: { Prefer: "return=minimal" },
            body: JSON.stringify({ status: st === "delivered" ? "delivered" : "failed", detail: p.ErrorCode ? "error " + clean(p.ErrorCode, 20) : "" }) }).catch(() => {});
        return xml();
      }
    } catch (e) { console.error(hook, String(e).slice(0, 300)); }
    return xml();
  }
  let b: Row = {}; try { b = await req.json(); } catch { return json({ ok: false, error: "invalid JSON" }, 400); }

  if (b.op === "flush") {
    const key = req.headers.get("x-cron-key") || "", cfg = await rest(`ai_config?key=eq.cron_key&select=value`).catch(() => []);
    if (!key || key !== cfg[0]?.value) return json({ ok: false, error: "unauthorized" }, 401);
    const due = await rest(`text_outbox?status=eq.queued&send_at=lte.${now()}&select=*&order=send_at.asc&limit=60`).catch(() => []);
    const out: Row = {};
    for (const row of due) { const s = await sendRow(row); out[s] = (out[s] ?? 0) + 1; }
    return json({ ok: true, ...out });
  }

  const w = await signedIn(req);
  if (!w) return json({ ok: false, error: "Sign in as the owner or office." }, 401);
  try {
    if (b.op === "status") { const n = await numberOf(w.owner); return json({ ok: true, live: !!n && providerReady(), texts: textsOn(n) && providerReady(), number: n ? pretty(n.number) : "" }); }
    if (b.op === "resume") {
      const x = await who(w.owner, clean(b.contactId, 120));
      if (x.phone.length === 10) await thread(w.owner, x.phone, { paused_until: null });
      return json({ ok: true });
    }
    const action = String(b.action || "list");
    if (action === "list") return json(await list(w.owner));
    if (action === "thread") return json(await threadOf(w.owner, clean(b.id, 120)));
    if (action === "send") {
      const id = clean(b.contactId, 120), text = clean(b.message, 1600);
      if (!id || !text) return json({ ok: false, error: "Pick a person and type a message." }, 400);
      return json(String(b.msgType).toLowerCase() === "email" ? await sendEmail(w.owner, w.uid, id, b) : await sendText(w.owner, id, text));
    }
    return json({ ok: false, error: "unknown action" }, 400);
  } catch (e) { console.error("inbox", String(e).slice(0, 300)); return json({ ok: false, error: "Something went wrong. Try again." }, 500); }
});
