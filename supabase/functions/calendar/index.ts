// calendar — BuilderPro's own calendar (2026-12-01). Replaces ghl-calendar: no HighLevel.
//
// Same requests the app already sends to ghl-calendar, so the Calendar page,
// the booking form and the dashboard work unchanged:
//   { action:"list",   cal, start?, end? }             -> { ok, events:[{id,title,contactId,start,end,status,address}] }
//   { action:"slots",  cal, start?, end? }             -> { ok, slots:{ "YYYY-MM-DD": [iso, ...] }, tz }
//   { action:"create", cal, contactId, startTime, endTime, title, address?, ignoreValidation? } -> { ok, id }
//   { action:"update", id, startTime?, endTime?, title?, address? }  -> { ok }
//   { action:"delete", id }                            -> { ok }   (cancels it; kept for the record)
//   { action:"status", id, status:"showed"|"noshow"|"confirmed" }   -> { ok }
// cal is "inspection" (visits and inspections) or "jobs".
//
// Open times (slots) come from the business hours in Settings (Mon-Fri 8-5 when
// never set), one hour each, at least 2 hours ahead, skipping closed days,
// anything already booked, and busy time in their Google Calendar (gcal_events). Times are worked out in the business's time zone,
// from the state in its address (Pacific when there's none).
//
// Who may call: the owner or office (their sign-in), or our own functions
// (book-public) with x-internal-key = the service key and body.owner.
//
// Deploy with JWT verification off; the checks are here.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-internal-key", "Access-Control-Allow-Methods": "POST, OPTIONS" };
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const sbH = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };
async function rest(path: string, init: RequestInit = {}): Promise<Row[]> {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...sbH, ...(init.headers ?? {}) } });
  if (!r.ok) throw new Error(`${path.split("?")[0]} ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const t = await r.text(); try { const d = t ? JSON.parse(t) : []; return Array.isArray(d) ? d : [d]; } catch { return []; }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (s: unknown, n: number) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
const CALS = ["inspection", "jobs"];

/* ---------- who's asking ---------- */
async function who(req: Request, b: Row): Promise<{ owner: string; uid: string } | { err: string; status: number }> {
  if (SB_SERVICE && req.headers.get("x-internal-key") === SB_SERVICE && UUID.test(String(b.owner ?? ""))) return { owner: String(b.owner), uid: "" };
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt || jwt.split(".").length !== 3) return { err: "Sign in to use the calendar.", status: 401 };
  let uid = "";
  try { const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${jwt}` } }); uid = r.ok ? String((await r.json())?.id ?? "") : ""; } catch { /* below */ }
  if (!UUID.test(uid)) return { err: "Sign in to use the calendar.", status: 401 };
  const tm = (await rest(`team_members?member=eq.${uid}&accepted_at=not.is.null&select=owner,role&limit=1`).catch(() => []))[0];
  if (tm && tm.role !== "office") return { err: "Only the owner and office can change the calendar.", status: 403 };
  return { owner: String(tm?.owner ?? uid), uid };
}

/* ---------- time zones ---------- */
const TZ_BY_STATE: Record<string, string> = {
  CA: "America/Los_Angeles", WA: "America/Los_Angeles", OR: "America/Los_Angeles", NV: "America/Los_Angeles",
  AZ: "America/Phoenix", UT: "America/Denver", CO: "America/Denver", NM: "America/Denver", WY: "America/Denver", MT: "America/Denver", ID: "America/Boise",
  TX: "America/Chicago", OK: "America/Chicago", KS: "America/Chicago", NE: "America/Chicago", SD: "America/Chicago", ND: "America/Chicago", MN: "America/Chicago",
  IA: "America/Chicago", MO: "America/Chicago", AR: "America/Chicago", LA: "America/Chicago", MS: "America/Chicago", AL: "America/Chicago", TN: "America/Chicago",
  WI: "America/Chicago", IL: "America/Chicago",
  AK: "America/Anchorage", HI: "Pacific/Honolulu",
};
function tzOf(address: unknown): string {
  const a = String(address ?? "");
  const st = (a.match(/\b([A-Z]{2})\b\s*\d{5}/) ?? a.match(/,\s*([A-Z]{2})\s*(?:,|$)/) ?? [])[1] ?? "";
  if (!st) return "America/Los_Angeles";
  return TZ_BY_STATE[st] ?? "America/New_York";
}
function offsetMin(tz: string, at: Date): number {
  try {
    const v = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
    const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(v); if (!m) return 0;
    return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
  } catch { return 0; }
}
/* "YYYY-MM-DD" + minutes after midnight, in tz -> the instant */
function at(day: string, mins: number, tz: string): Date {
  const guess = new Date(`${day}T00:00:00Z`).getTime() + mins * 60000;
  const off = offsetMin(tz, new Date(guess));
  return new Date(guess - off * 60000);
}
const localDay = (d: Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const DOW = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const mm = (t: unknown) => { const p = String(t ?? "").split(":"); const h = Number(p[0]), m = Number(p[1] ?? 0); return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : NaN; };

async function settings(owner: string): Promise<{ tz: string; hours: Row; len: number }> {
  const s = (await rest(`client_settings?user_id=eq.${owner}&select=data&limit=1`).catch(() => []))[0]?.data ?? {};
  const len = Math.max(30, Math.min(240, Number(s?.booking?.len) || 60));
  return { tz: tzOf(s?.company?.address), hours: s?.hours && typeof s.hours === "object" ? s.hours : {}, len };
}

/* ---------- the actions ---------- */
const out = (r: Row) => ({ id: r.id, title: r.title, contactId: r.contact_id || null, start: r.starts_at, end: r.ends_at, status: r.status, address: r.address, customer: r.customer, phone: r.phone, email: r.email, source: r.source });

async function list(o: string, b: Row) {
  const cal = CALS.includes(String(b.cal)) ? String(b.cal) : "inspection";
  const start = new Date(Number(b.start) || Date.now() - 30 * 864e5).toISOString();
  const end = new Date(Number(b.end) || Date.now() + 120 * 864e5).toISOString();
  const rows = await rest(`appointments?owner=eq.${o}&cal=eq.${cal}&status=neq.cancelled&starts_at=gte.${start}&starts_at=lte.${end}&order=starts_at.asc&limit=1000&select=*`);
  return json({ ok: true, events: rows.map(out) });
}

async function freeSlots(o: string, from: number, to: number): Promise<{ slots: Record<string, string[]>; tz: string }> {
  const { tz, hours, len } = await settings(o);
  const [closed, busy, google] = await Promise.all([
    rest(`booking_closed_days?owner=eq.${o}&select=day`).catch(() => []),
    rest(`appointments?owner=eq.${o}&status=neq.cancelled&ends_at=gte.${new Date(from).toISOString()}&starts_at=lte.${new Date(to).toISOString()}&select=starts_at,ends_at`).catch(() => []),
    // their Google Calendar (functions/gcal): busy time there isn't open here either
    rest(`gcal_events?owner=eq.${o}&kind=neq.appt&ends_at=gte.${new Date(from).toISOString()}&starts_at=lte.${new Date(to).toISOString()}&select=starts_at,ends_at`).catch(() => []),
  ]);
  busy.push(...google);
  const shut = new Set(closed.map((x) => String(x.day).slice(0, 10)));
  const taken = busy.map((x) => [Date.parse(x.starts_at), Date.parse(x.ends_at)]);
  const earliest = Date.now() + 2 * 3600e3;
  const slots: Record<string, string[]> = {};
  for (let t = from; t <= to; t += 864e5) {
    const day = localDay(new Date(t), tz);
    if (slots[day] || shut.has(day)) continue;
    const dow = DOW[new Date(`${day}T12:00:00Z`).getUTCDay()];
    const h = hours[dow];
    const open = h ? !!h.open : !["sat", "sun"].includes(dow);
    if (!open) continue;
    const a = h ? mm(h.from) : 480, z = h ? mm(h.to) : 1020;
    if (!(z > a)) continue;
    const list: string[] = [];
    for (let m = a; m + len <= z; m += len) {
      const s = at(day, m, tz).getTime(), e = s + len * 60000;
      if (s < earliest) continue;
      if (taken.some(([x, y]) => s < y && e > x)) continue;
      list.push(new Date(s).toISOString());
    }
    if (list.length) slots[day] = list;
  }
  return { slots, tz };
}
async function slots(o: string, b: Row) {
  const from = Math.max(Number(b.start) || Date.now(), Date.now());
  const to = Math.min(Number(b.end) || from + 21 * 864e5, from + 62 * 864e5);
  return json({ ok: true, ...(await freeSlots(o, from, to)) });
}

async function contactOf(o: string, id: string): Promise<Row> {
  if (!UUID.test(id)) return {};
  return (await rest(`contacts?id=eq.${id}&owner=eq.${o}&select=name,phone,email&limit=1`).catch(() => []))[0] ?? {};
}
const notAvail = () => json({ ok: false, status: 409, detail: JSON.stringify({ message: "The slot you have selected is no longer available." }) });

async function create(o: string, uid: string, b: Row) {
  const cal = CALS.includes(String(b.cal)) ? String(b.cal) : "inspection";
  const s = Date.parse(String(b.startTime ?? "")), e = Date.parse(String(b.endTime ?? "")) || s + 3600e3;
  if (!s || !(e > s) || e - s > 14 * 3600e3) return json({ ok: false, status: 400, error: "Pick a start and end time." }, 400);
  if (cal === "inspection" && !b.ignoreValidation) {
    const clash = await rest(`appointments?owner=eq.${o}&status=neq.cancelled&starts_at=lt.${new Date(e).toISOString()}&ends_at=gt.${new Date(s).toISOString()}&cal=eq.inspection&select=id&limit=1`).catch(() => []);
    if (clash.length) return notAvail();
  }
  const cid = clean(b.contactId, 80), c = await contactOf(o, cid);
  const row = {
    owner: o, cal, title: clean(b.title, 160) || (cal === "jobs" ? "Job" : "Appointment"),
    starts_at: new Date(s).toISOString(), ends_at: new Date(e).toISOString(), address: clean(b.address, 240),
    contact_id: cid || null, customer: clean(c.name ?? b.name, 120), email: clean(c.email ?? b.email, 160), phone: clean(c.phone ?? b.phone, 40),
    notes: clean(b.notes, 1000), source: ["booking", "lisa"].includes(String(b.source)) ? String(b.source) : "app", created_by: UUID.test(uid) ? uid : null,
  };
  const ins = await rest("appointments", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(row) });
  return json({ ok: true, id: ins[0]?.id ?? "", event: ins[0] ? out(ins[0]) : null });
}
async function mine(o: string, id: unknown): Promise<Row | null> {
  if (!UUID.test(String(id ?? ""))) return null;
  return (await rest(`appointments?id=eq.${id}&owner=eq.${o}&select=*&limit=1`).catch(() => []))[0] ?? null;
}
async function update(o: string, b: Row) {
  const a = await mine(o, b.id); if (!a) return json({ ok: false, status: 404, error: "That appointment is gone." }, 404);
  const p: Row = { updated_at: new Date().toISOString() };
  if (b.startTime) { const s = Date.parse(String(b.startTime)); if (!s) return json({ ok: false, status: 400 }, 400); p.starts_at = new Date(s).toISOString(); }
  if (b.endTime) { const e = Date.parse(String(b.endTime)); if (!e) return json({ ok: false, status: 400 }, 400); p.ends_at = new Date(e).toISOString(); }
  if (p.starts_at && !p.ends_at) p.ends_at = new Date(Date.parse(p.starts_at) + (Date.parse(a.ends_at) - Date.parse(a.starts_at))).toISOString();
  if (b.title != null) p.title = clean(b.title, 160) || a.title;
  if (b.address != null) p.address = clean(b.address, 240);
  if (p.starts_at && a.status !== "confirmed") { p.status = "confirmed"; p.status_at = p.updated_at; }   // moved = booked again
  await rest(`appointments?id=eq.${a.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(p) });
  return json({ ok: true });
}
async function setStatus(o: string, id: unknown, status: string) {
  const a = await mine(o, id); if (!a) return json({ ok: true, status: 404 });   // already gone counts as done
  const now = new Date().toISOString();
  await rest(`appointments?id=eq.${a.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status, status_at: now, updated_at: now }) });
  return json({ ok: true });
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  let b: Row = {}; try { b = await req.json(); } catch { return json({ ok: false, error: "invalid JSON" }, 400); }
  try {
    const w = await who(req, b);
    if ("err" in w) return json({ ok: false, error: w.err }, w.status);
    const action = String(b.action || "list");
    if (action === "list") return await list(w.owner, b);
    if (action === "slots") return await slots(w.owner, b);
    if (action === "create") return await create(w.owner, w.uid, b);
    if (action === "update") return await update(w.owner, b);
    if (action === "delete") return await setStatus(w.owner, b.id, "cancelled");
    if (action === "status") {
      const st = String(b.status);
      if (!["showed", "noshow", "confirmed"].includes(st)) return json({ ok: false, error: "unknown status" }, 400);
      return await setStatus(w.owner, b.id, st);
    }
    return json({ ok: false, error: "unknown action" }, 400);
  } catch (e) { return json({ ok: false, error: String(e).slice(0, 200) }, 500); }
});
