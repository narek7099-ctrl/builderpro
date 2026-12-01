// book-public — the homeowner side of the BuilderPro calendar (2026-12-01; no HighLevel).
//
// A contractor's booking page (builderpro-os.com/book/?u=<their id>) talks to
// this. No sign-in: the homeowner is anonymous. Everything is scoped by `u`, the
// contractor's owner id (or, for older links, the slug on ai_brain).
//
//   { op:"info",  u }                  -> { ok, ready, business, phone, hours, area, visit, len, confirms }
//   { op:"slots", u, from, to }        -> { ok, slots:{ "YYYY-MM-DD": [iso, ...] }, tz }
//   { op:"book",  u, startTime, name, phone, email?, address?, notes? } -> { ok, id, startTime }
//
// Open times and bookings go through functions/calendar (the same calendar the
// contractor sees in the app), server to server with the service key. A booking
// adds (or reuses) the contact, lands on the calendar as booked online, and the
// contractor gets an alert. The confirmation and reminder emails come from
// functions/automations when the contractor has them on.
//
// Deploy:  supabase functions deploy book-public --no-verify-jwt

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const sbH = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
async function rest(path: string, init: RequestInit = {}): Promise<Row[]> {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...sbH, ...(init.headers ?? {}) } });
  if (!r.ok) throw new Error(`${path.split("?")[0]} ${r.status}`);
  const t = await r.text(); try { const d = t ? JSON.parse(t) : []; return Array.isArray(d) ? d : [d]; } catch { return []; }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (s: unknown, n: number) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
async function calendar(owner: string, body: Row): Promise<Row> {
  try {
    const r = await fetch(`${SB_URL}/functions/v1/calendar`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${SB_SERVICE}`, apikey: SB_SERVICE, "x-internal-key": SB_SERVICE },
      body: JSON.stringify({ ...body, owner }), signal: AbortSignal.timeout(15000) });
    const d = await r.json().catch(() => ({}));
    return { ...d, status: r.status };
  } catch { return { ok: false, status: 0 }; }
}

/* ---------- who is `u` ---------- */
type Biz = { owner: string; business: string; phone: string; hours: string; area: string; visit: string; len: number; confirms: boolean };
const DAYS: Record<string, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
function hoursText(h: Row): string {
  if (!h || typeof h !== "object") return "Mon–Fri 8am–5pm";
  const f = (t: unknown) => { const [a, b] = String(t ?? "").split(":"); const hh = Number(a); if (!Number.isFinite(hh)) return String(t ?? ""); return ((hh % 12) || 12) + (b && b !== "00" ? ":" + b : "") + (hh < 12 ? "am" : "pm"); };
  return Object.keys(DAYS).filter((k) => h[k]?.open).map((k) => `${DAYS[k]} ${f(h[k].from)}–${f(h[k].to)}`).join(", ");
}
function visitWord(trade: unknown): string {
  const t = String(trade ?? "").toLowerCase();
  if (/roof/.test(t)) return "Roof inspection"; if (/hvac|heat|air|furnace/.test(t)) return "HVAC visit"; if (/plumb/.test(t)) return "Plumbing visit";
  if (/electric/.test(t)) return "Electrical visit"; if (/solar/.test(t)) return "Solar site visit"; if (/paint/.test(t)) return "Painting estimate visit";
  if (/gutter/.test(t)) return "Gutter inspection"; if (/sid(ing|e)/.test(t)) return "Siding inspection"; if (/window|door/.test(t)) return "Window & door visit";
  if (/floor/.test(t)) return "Flooring estimate visit"; if (/landscap|lawn|tree/.test(t)) return "Yard visit"; if (/pool/.test(t)) return "Pool visit";
  return "Site visit";
}
const cache = new Map<string, { at: number; b: Biz | null }>();
async function findBiz(u: string): Promise<Biz | null> {
  const hit = cache.get(u); if (hit && Date.now() - hit.at < 60000) return hit.b;
  let owner = "";
  if (UUID.test(u)) owner = u;
  else if (u) owner = String((await rest(`ai_brain?slug=eq.${encodeURIComponent(u)}&select=owner&limit=1`).catch(() => []))[0]?.owner ?? "");
  let b: Biz | null = null;
  if (UUID.test(owner)) {
    const [cs, br, auto] = await Promise.all([
      rest(`client_settings?user_id=eq.${owner}&select=data&limit=1`).catch(() => []),
      rest(`ai_brain?owner=eq.${owner}&select=business_name,phone,service_area&limit=1`).catch(() => []),
      rest(`automations?owner=eq.${owner}&key=eq.appt_confirm&select=enabled&limit=1`).catch(() => []),
    ]);
    const d = cs[0]?.data, co = d?.company ?? {}, r = br[0] ?? {};
    if (d || br.length) b = {
      owner, business: clean(co.name || r.business_name, 120), phone: clean(co.phone || r.phone, 40), area: clean(co.serviceArea || r.service_area, 120),
      hours: hoursText(d?.hours), visit: visitWord(co.trade), len: Math.max(30, Math.min(240, Number(d?.booking?.len) || 60)), confirms: !!auto[0]?.enabled,
    };
  }
  cache.set(u, { at: Date.now(), b });
  return b;
}

/* ---------- light per-address limits ---------- */
const hits = new Map<string, number[]>();
function allow(key: string, max: number, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now(), a = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  a.push(now); hits.set(key, a);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  return a.length <= max;
}
const ipOf = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("cf-connecting-ip") || "anon";

/* the contact for a booking: the one with this phone or email, else a new one */
async function contactFor(owner: string, name: string, phone: string, email: string): Promise<string> {
  const digits = phone.replace(/\D/g, "").slice(-10);
  const all = await rest(`contacts?owner=eq.${owner}&select=id,phone,email&order=date_added.desc&limit=2000`).catch(() => []);
  const m = all.find((c) => (digits.length === 10 && String(c.phone ?? "").replace(/\D/g, "").slice(-10) === digits) || (email && String(c.email ?? "").toLowerCase() === email.toLowerCase()));
  if (m) return String(m.id);
  const ins = await rest("contacts", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ owner, name, phone, email, tags: ["Booked online"], notes: "" }) }).catch(() => []);
  return String(ins[0]?.id ?? "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  let b: Row; try { b = await req.json(); } catch { return json({ ok: false, error: "invalid JSON" }, 400); }
  const op = String(b.op || ""), ip = ipOf(req);
  if (!allow("r:" + ip, 120)) return json({ ok: false, error: "Too many requests. Try again in a few minutes." }, 429);
  if (op === "book" && !allow("b:" + ip, 6)) return json({ ok: false, error: "Too many bookings from here. Call us instead." }, 429);
  const u = String(b.u || "").replace(/[^0-9a-z_-]/gi, "").slice(0, 80);
  const biz = await findBiz(u);

  if (op === "info") {
    if (!biz) return json({ ok: true, ready: false, reason: "not_found", business: "", phone: "" });
    return json({ ok: true, ready: true, mode: "builderpro", business: biz.business, phone: biz.phone, hours: biz.hours, area: biz.area, visit: biz.visit, len: biz.len, confirms: biz.confirms });
  }
  if (!biz) return json({ ok: false, error: "This booking link isn't set up. Please call the business instead." }, 404);

  if (op === "slots") {
    const from = Number(b.from) || Date.now(), to = Math.min(Number(b.to) || from + 31 * 864e5, from + 62 * 864e5);
    const d = await calendar(biz.owner, { action: "slots", cal: "inspection", start: from, end: to });
    if (!d.ok) return json({ ok: false, error: "Could not read the calendar right now." }, 502);
    return json({ ok: true, slots: d.slots ?? {}, tz: d.tz ?? "" });
  }

  if (op === "book") {
    const name = clean(b.name, 120), phone = clean(b.phone, 40), email = clean(b.email, 160), address = clean(b.address, 240), notes = clean(b.notes, 1000);
    const startMs = Date.parse(String(b.startTime || ""));
    if (!name || phone.replace(/\D/g, "").length < 10) return json({ ok: false, error: "Name and phone are required." }, 400);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: "That email doesn't look right." }, 400);
    if (!startMs || startMs < Date.now()) return json({ ok: false, error: "Pick a time in the future." }, 400);
    const taken = () => json({ ok: false, error: "That time was just taken. Pick another." }, 409);
    // only a time the calendar itself offers can be booked
    const s = await calendar(biz.owner, { action: "slots", cal: "inspection", start: startMs - 864e5, end: startMs + 864e5 });
    if (!s.ok || !Object.values(s.slots ?? {}).flat().some((iso) => Date.parse(String(iso)) === startMs)) return taken();
    const cid = await contactFor(biz.owner, name, phone, email);
    const r = await calendar(biz.owner, { action: "create", cal: "inspection", contactId: cid, name, phone, email, address, notes, source: "booking",
      startTime: new Date(startMs).toISOString(), endTime: new Date(startMs + biz.len * 60000).toISOString(), title: biz.visit });
    if (!r.ok) return r.status === 409 ? taken() : json({ ok: false, error: "Could not book that time. Please try another." }, 502);
    const when = new Date(startMs).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: s.tz || "America/Los_Angeles" });
    await rest("rpc/bp_notify", { method: "POST", body: JSON.stringify({ p_owner: biz.owner, p_kind: "booking", p_title: `New booking: ${name}`.slice(0, 140),
      p_body: `${biz.visit}, ${when}${address ? " at " + address : ""}. ${phone}${notes ? " · \"" + notes.slice(0, 120) + "\"" : ""}`.slice(0, 400),
      p_link: "calendar", p_job: null, p_priority: "high", p_dedupe: "book:" + (r.id || startMs), p_audience: "office" }) }).catch(() => {});
    return json({ ok: true, id: r.id || "", startTime: new Date(startMs).toISOString(), business: biz.business, phone: biz.phone });
  }
  return json({ ok: false, error: "unknown op" }, 400);
});
