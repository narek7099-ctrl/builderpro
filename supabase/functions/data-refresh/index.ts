// data-refresh — loads what changed in the public contractor records (see supabase/migrations/20270101000000_data_refresh.sql).
// Called only by .github/workflows/data-refresh.yml in this repository, on main (tools/data-refresh.cjs).
//   header x-gh-token: GitHub's signed token for that run (OIDC). Checked below: signature, audience,
//   repository, branch and workflow file. No stored key. Deployed with verify_jwt off: this check is the gate.
//   { op: "state" }                                        -> the data_checks rows
//   { op: "lic", rows, date, dry? }                         up to 1,000 license rows
//   { op: "permits", src: "sf"|"la2", rows }                up to 2,000 permit summaries
//   { op: "note", src, source_date?, through?, complete?, tried?, stamp?, changed? }
// It writes four tables, only the columns named here. No AI, no texts, no emails, nothing paid.
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
type Row = Record<string, unknown>;

const ISS = "https://token.actions.githubusercontent.com", AUD = "builderpro-data-refresh", REPO = "narek7099-ctrl/builderpro";
const JWKS = createRemoteJWKSet(new URL(ISS + "/.well-known/jwks"));
export function claimsOk(c: Row): boolean {
  return c.repository === REPO && c.ref === "refs/heads/main" &&
    c.workflow_ref === `${REPO}/.github/workflows/data-refresh.yml@refs/heads/main` &&
    (c.event_name === "schedule" || c.event_name === "workflow_dispatch" || c.event_name === "push");
}
async function allowed(req: Request): Promise<boolean> {
  const t = req.headers.get("x-gh-token") ?? "";
  if (t.length < 100 || t.length > 8000) return false;
  try { return claimsOk((await jwtVerify(t, JWKS, { issuer: ISS, audience: AUD, algorithms: ["RS256"] })).payload as Row); } catch { return false; }
}

// column -> kind (t: text with a length cap, d: date, i: whole number, a: license classes)
const FIELDS: Record<string, string | number> = {
  name: 160, city: 80, zip: 5, county: 60, phone: 10, classes: "a", issued: "d", expires: "d",
  status: 40, status2: 120, btype: 30, reissued: "d", inactive_on: "d", reactive_on: "d", pend_susp: "d", pend_class: "d", asbestos: 10,
  wc_type: 60, wc_co: 120, wc_from: "d", wc_to: "d", wc_cancel: "d", wc_susp: "d",
  cb_co: 120, cb_from: "d", cb_cancel: "d", cb_amount: "i",
  lb_co: 120, lb_from: "d", lb_cancel: "d", lb_amount: "i",
  db_co: 120, db_from: "d", db_cancel: "d", db_amount: "i", db_required: "d", db_reason: 40, db_case: 30,
  updated: "d", loaded_at: "ts",
};
const isDay = (v: unknown) => typeof v === "string" && /^(19|20)\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);

export function clean(r: Row): Row | null {
  const lic = String(r?.lic ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (!/^\d{3,8}$/.test(lic)) return null;
  const o: Row = { lic };
  for (const [k, kind] of Object.entries(FIELDS)) {
    const v = r[k];
    if (typeof kind === "number") o[k] = String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, kind);
    else if (kind === "d") o[k] = isDay(v) ? v : null;
    else if (kind === "i") { const n = Number(v); o[k] = Number.isFinite(n) && n >= 0 && n < 100000000 && v !== null && v !== "" ? Math.round(n) : null; }
    else if (kind === "a") o[k] = Array.isArray(v) ? v.map((x) => String(x)).filter((x) => /^(A|B\d?|C\d{1,2}|D\d{1,2}|ASB|HAZ)$/.test(x)).slice(0, 30) : [];
    else if (kind === "ts") o[k] = typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(v) ? v : new Date().toISOString();
  }
  o.zip = /^\d{5}$/.test(String(o.zip)) ? o.zip : "";
  o.phone = String(o.phone).replace(/\D/g, "").slice(-10);
  return o;
}
// the names a license matches by: already reduced words, nothing else
const norms = (v: unknown) => Array.isArray(v) ? [...new Set(v.map((x) => String(x)).filter((x) => /^[a-z0-9 ]{3,160}$/.test(x)))].slice(0, 4) : [];

const whole = (v: unknown, max = 10000000) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n) : 0; };
const day = (v: unknown) => /^\d{4}-\d{2}-\d{2}/.test(String(v ?? "")) ? String(v).slice(0, 10) : "";
const PUT_COUNTS_ONLY = new Set<string>();
export function cleanPut(src: string, r: Row, now: string): Row | null {
  const lic = String(r?.lic ?? "");
  if (!/^[1-9]\d{2,7}$/.test(lic)) return null;
  const judged = whole(r.judged), done = Math.min(whole(r.done), judged), expired = Math.min(whole(r.expired), judged - done);
  const out: Row = { lic, src, judged, done, expired };
  if (PUT_COUNTS_ONLY.has(src)) return out;           // outcome counts only: the rest of the row stays as it is
  const kinds: Record<string, number> = {};
  if (r.kinds && typeof r.kinds === "object" && !Array.isArray(r.kinds)) {
    for (const [k, n] of Object.entries(r.kinds as Row).slice(0, 8)) {
      const label = String(k).replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, 40);
      if (label && whole(n) > 0) kinds[label] = whole(n);
    }
  }
  const permits = whole(r.permits);
  if (!permits) return null;
  return {
    ...out, permits, homes: Math.min(whole(r.homes), permits), recent: Math.min(whole(r.recent), permits),
    first_on: day(r.first_on) || null, last_on: day(r.last_on) || null,
    avg_value: r.avg_value === null || r.avg_value === undefined || !(Number(r.avg_value) > 0) ? null : whole(r.avg_value, 1000000000),
    kinds, updated_at: now,
  };
}

async function lic(b: Row) {
  if (!Array.isArray(b.rows) || !b.rows.length || b.rows.length > 1000) return json({ ok: false, error: "send 1 to 1000 rows" }, 400);
  if (!isDay(b.date) || String(b.date) > new Date().toISOString().slice(0, 10)) return json({ ok: false, error: "date" }, 400);
  const seen = new Set<string>(), good: Row[] = [];
  for (const r of b.rows as Row[]) {
    const c = clean(r); if (!c || seen.has(String(c.lic))) continue;
    seen.add(String(c.lic)); delete c.loaded_at; good.push({ ...c, norms: norms(r.norms) });
  }
  const r = await rest("rpc/ca_refresh_rows", { method: "POST", body: JSON.stringify({ p: good, p_date: b.date, p_dry: b.dry === true }) });
  if (!r.ok) return json({ ok: false, error: `db ${r.status}: ${(await r.text()).slice(0, 300)}` }, 500);
  return json({ ok: true, sent: good.length, ...(await r.json()) });
}
async function permits(b: Row) {
  const src = String(b.src ?? "");
  if (src !== "sf" && src !== "la2") return json({ ok: false, error: "src" }, 400);
  if (!Array.isArray(b.rows) || !b.rows.length || b.rows.length > 2000) return json({ ok: false, error: "send 1 to 2000 rows" }, 400);
  const now = new Date().toISOString(), seen = new Set<string>();
  const rows = (b.rows as Row[]).map((r) => cleanPut(src, r, now)).filter((r): r is Row => !!r && !seen.has(String(r.lic)) && !!seen.add(String(r.lic)));
  if (!rows.length) return json({ ok: true, upserted: 0 });
  const r = await rest("pro_permits?on_conflict=lic,src", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(rows) });
  if (!r.ok) return json({ ok: false, error: `db ${r.status}: ${(await r.text()).slice(0, 300)}` }, 500);
  return json({ ok: true, upserted: rows.length });
}
async function note(b: Row) {
  const src = String(b.src ?? "");
  if (!["lic", "sf", "la2"].includes(src)) return json({ ok: false, error: "src" }, 400);
  const now = new Date().toISOString(), o: Row = { src, checked_at: now };
  if (isDay(b.source_date)) o.source_date = b.source_date;
  if (typeof b.through === "string" && /^\d{0,8}$/.test(b.through)) o.through = b.through;
  if (typeof b.complete === "boolean") o.complete = b.complete;
  if (b.tried === true) o.tried_at = now;
  if (typeof b.stamp === "string") o.stamp = b.stamp.replace(/[^\w,-]/g, "").slice(0, 200);
  if (Number.isInteger(b.changed)) o.changed = whole(b.changed);
  const r = await rest("data_checks?on_conflict=src", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify([o]) });
  return r.ok ? json({ ok: true }) : json({ ok: false, error: `db ${r.status}` }, 500);
}

if (import.meta.main) Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  if (!(await allowed(req))) return json({ ok: false, error: "not allowed" }, 401);
  const b: Row = await req.json().catch(() => ({}));
  if (b.op === "state") return json({ ok: true, checks: await rest("data_checks?select=*").then((r) => r.json()) });
  if (b.op === "lic") return await lic(b);
  if (b.op === "permits") return await permits(b);
  if (b.op === "note") return await note(b);
  return json({ ok: false, error: "unknown op" }, 400);
});
