// ca-detail-import — bulk loader for public.ca_license_detail (the rest of the state license record:
// see supabase/migrations/20261218000000_ca_license_detail.sql). Called only by tools/cslb-detail-import.cjs.
//
//   POST { rows: [ { lic, name, city, zip, ... } ] }   up to 2,000 rows   -> { ok, upserted }
//   header x-import-key: the loader's one-time key
//
// OFF unless it is armed: public.ai_config must hold a row key = 'ca_detail_import_sha' whose value is the
// SHA-256 (hex) of the one-time key. The key itself is never stored anywhere but the loader's machine; after
// a load the row's value is set back to '' and every call is refused again. Deployed with verify_jwt off
// (the loader has no account); the key check is the gate.
// It writes one table with the service role, only the columns listed in FIELDS, each one checked.
// No AI, no texts, no emails, nothing paid.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const sbH = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };
const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...sbH, ...(init.headers ?? {}) } });

type Row = Record<string, unknown>;

// constant-time string compare
function same(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function sha256(s: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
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

if (import.meta.main) Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const key = req.headers.get("x-import-key") ?? "";
  if (key.length < 32 || key.length > 200) return json({ ok: false, error: "not allowed" }, 401);
  const cfg: Row[] = await rest("ai_config?key=eq.ca_detail_import_sha&select=value").then((r) => r.ok ? r.json() : []).catch(() => []);
  const want = String(cfg[0]?.value ?? "");
  if (!/^[0-9a-f]{64}$/.test(want)) return json({ ok: false, error: "the loader is off" }, 403);
  if (!same(await sha256(key), want)) return json({ ok: false, error: "not allowed" }, 401);

  const body = await req.json().catch(() => null);
  const rows: Row[] = Array.isArray(body?.rows) ? body.rows : [];
  if (!rows.length || rows.length > 2000) return json({ ok: false, error: "send 1 to 2000 rows" }, 400);
  const seen = new Set<string>(); const good: Row[] = [];
  for (const r of rows) { const c = clean(r); if (c && !seen.has(String(c.lic))) { seen.add(String(c.lic)); good.push(c); } }
  if (!good.length) return json({ ok: true, upserted: 0 });
  const r = await rest("ca_license_detail?on_conflict=lic", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(good) });
  if (!r.ok) return json({ ok: false, error: `db ${r.status}: ${(await r.text()).slice(0, 300)}` }, 500);
  return json({ ok: true, upserted: good.length });
});
