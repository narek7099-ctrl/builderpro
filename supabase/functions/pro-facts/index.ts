// pro-facts — real public permit history for California contractor licenses.
//
//   { op:"sync", src:"la"|"sdc"|"marin", offset?, page? }
//        -> { ok, src, groups, lics, upserted, next_offset? }
//        Reads the source's permits from its free Socrata API, already grouped by
//        contractor license (SoQL GROUP BY, so only a few MB come back), and upserts
//        one row per license into public.pro_permits (see
//        supabase/migrations/20261214000000_pro_facts.sql). page (default 50000)
//        license groups per call starting at offset; when there are more,
//        next_offset says where the next call starts. Every source fits in one
//        page today.
//   { op:"status" } -> { ok, rows:{ la, sdc, marin, la2, sf } }
//   { op:"put", src:"la"|"la2"|"sf"|"sdc", rows:[...] }   up to 2,000 rows   -> { ok, upserted }
//        Rows worked out off-line by tools/permit-outcomes.py, which joins each city's permit-status
//        tables to the permits that name a license (too big to join inside this function).
//        src "la" and "sdc" rows carry only the outcome counts { lic, done, judged, expired } and leave
//        the rest of the row alone; "la2" (LA certificate-of-occupancy permits after May 2023) and
//        "sf" (San Francisco) rows are whole rows. Gate: header x-import-key, whose SHA-256 must
//        equal ai_config.permit_import_sha. That row is '' (off) except while a load is running.
//   { op:"putx", kind:"insp"|"insp_sdc"|"insp_marin"|"act", rows:[...] }   up to 2,000 rows   -> { ok, upserted }
//        Other small per-license records worked out off-line (tools/permit-inspections.py: inspection
//        results for Los Angeles, San Diego County and Marin County) into public.pro_extra:
//        { lic, ...numbers, dates, small count maps }. "act" is permits per year and per ZIP
//        code (tools/permit-activity.py). ("solar" is reserved and not loaded.)
//   { op:"putr", rows:[{ lic, name, on, src }] }   up to 2,000 rows   -> { ok, upserted }
//        The state board's monthly revoked-license lists into public.pro_revoked.
//        Same one-time import key as "put".
//
//   la     LA City LADBS permits 2013-01..2023-05   data.lacity.org/resource/hbkd-qubn
//   sdc    San Diego County (unincorporated) permit contractors, updated daily
//          data.sandiegocounty.gov/resource/4ju2-mf55: no dates or values, the
//          year comes from the permit number (PDS2026-RESALT-007173; RES = a home)
//   marin  Marin County permits   data.marincounty.gov/resource/mkbn-caye
//
// Not public: the caller is pg_cron (x-cron-key = ai_config.cron_key) or carries
// the service role key; "put" needs the one-time import key instead. Deployed with verify_jwt on.
// No AI, no texts, no emails, nothing paid: three free open-data APIs and our own database.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const sbH = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };
const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...sbH, ...(init.headers ?? {}) } });

type Row = Record<string, any>;

// constant-time string compare
function same(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function allowed(req: Request): Promise<boolean> {
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (SB_SERVICE && same(bearer, SB_SERVICE)) return true;
  const key = req.headers.get("x-cron-key") ?? "";
  if (!key) return false;
  const cfg: Row[] = await rest("ai_config?key=eq.cron_key&select=value").then((r) => r.ok ? r.json() : []).catch(() => []);
  return same(key, String(cfg[0]?.value ?? ""));
}

async function sha256(s: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
// the off-line loader's one-time key: armed only while ai_config.permit_import_sha holds its hash
async function importAllowed(req: Request): Promise<boolean> {
  const key = req.headers.get("x-import-key") ?? "";
  if (key.length < 32) return false;
  const cfg: Row[] = await rest("ai_config?key=eq.permit_import_sha&select=value").then((r) => r.ok ? r.json() : []).catch(() => []);
  const want = String(cfg[0]?.value ?? "");
  return /^[0-9a-f]{64}$/.test(want) && same(await sha256(key), want);
}

/* ------------------------------------------------------------ licenses */
// "0888104", "B-773805", "1075064-C10", "1041667.001" -> "888104", "773805", "1075064", "1041667".
// Not a license: "0", "", "15-PEOP-00001", "1005T20100048" (an old permit number typed in the box).
export function normLic(raw: unknown): string {
  const s = String(raw ?? "").toUpperCase().trim();
  const m = /^[A-Z]{0,3}[\s#:-]*0*(\d{3,8})(.*)$/.exec(s);
  if (!m) return "";
  if (/^\d/.test(m[2]) || /^[A-Z]*\d{4,}/.test(m[2])) return "";
  return m[1];
}

/* ------------------------------------------------------------ Socrata */
async function soql(base: string, q: Record<string, string>): Promise<Row[]> {
  const u = new URL(base);
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(u, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(120000) });
      if (r.ok) return await r.json();
      const t = (await r.text()).slice(0, 200);
      if (r.status < 500) throw new Error(`socrata ${r.status}: ${t}`);
    } catch (e) {
      if (attempt === 2 || String(e).includes("socrata 4")) throw e;
    }
    await new Promise((res) => setTimeout(res, 2000 * (attempt + 1)));
  }
  return [];
}
// every row of a grouped query, 50000 at a time
async function soqlAll(base: string, q: Record<string, string>): Promise<Row[]> {
  const out: Row[] = [];
  for (let off = 0; ; off += 50000) {
    const rows = await soql(base, { ...q, $limit: "50000", $offset: String(off) });
    out.push(...rows);
    if (rows.length < 50000) return out;
  }
}
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

/* --------------------------------------------------------- aggregation */
type Agg = { permits: number; homes: number; recent: number; first: string; last: string; vs: number; vn: number; kinds: Record<string, number> };
const blank = (): Agg => ({ permits: 0, homes: 0, recent: 0, first: "", last: "", vs: 0, vn: 0, kinds: {} });
function add(m: Map<string, Agg>, lic: string, x: Partial<Agg>) {
  const a = m.get(lic) ?? blank();
  a.permits += x.permits ?? 0; a.homes += x.homes ?? 0; a.recent += x.recent ?? 0;
  a.vs += x.vs ?? 0; a.vn += x.vn ?? 0;
  if (x.first && (!a.first || x.first < a.first)) a.first = x.first;
  if (x.last && (!a.last || x.last > a.last)) a.last = x.last;
  for (const [k, n] of Object.entries(x.kinds ?? {})) if (k) a.kinds[k] = (a.kinds[k] ?? 0) + n;
  m.set(lic, a);
}
const num = (v: unknown) => Number.isFinite(Number(v)) ? Number(v) : 0;
const day = (v: unknown) => /^\d{4}-\d{2}-\d{2}/.test(String(v ?? "")) ? String(v).slice(0, 10) : "";
const top = (k: Record<string, number>, n = 8) =>
  Object.fromEntries(Object.entries(k).sort((a, b) => b[1] - a[1]).slice(0, n));

const today = () => new Date().toISOString().slice(0, 10);
const yearsAgo = (y: number) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - y); return d.toISOString().slice(0, 10); };

// San Diego County permit type codes (PDS2026-RESALT-...). Older numbered codes ("1031") are kept as "Older permit".
const SD_KIND: Record<string, string> = {
  RESALT: "Residential alteration", RESACC: "Residential accessory", RESPRI: "Residential primary", RESGRD: "Residential grading",
  COMALT: "Commercial alteration", COMACC: "Commercial accessory", COMPRI: "Commercial primary", MHPARK: "Mobile home park",
};
const sdKind = (k: string) => SD_KIND[k] ?? (/^\d{4}/.test(k) ? "Older permit" : /^[A-Z]{4,6}$/.test(k) ? k : "Other");

type Page = { aggs: Map<string, Agg>; groups: number; more: boolean };

async function la(offset: number, page: number): Promise<Page> {
  const URL_ = "https://data.lacity.org/resource/hbkd-qubn.json";
  const where = "license is not null and license != '0'";
  const cut = yearsAgo(3);
  const g = await soql(URL_, {
    $select: `license,count(*) as n,min(issue_date) as first,max(issue_date) as last,sum(valuation) as vs,` +
      `sum(case(valuation>0,1,true,0)) as vn,sum(case(permit_sub_type='1 or 2 Family Dwelling',1,true,0)) as homes,` +
      `sum(case(issue_date>=${lit(cut)},1,true,0)) as recent`,
    $where: where, $group: "license", $order: "license", $limit: String(page), $offset: String(offset),
  });
  const aggs = new Map<string, Agg>();
  if (!g.length) return { aggs, groups: 0, more: false };
  const lo = String(g[0].license), hi = String(g[g.length - 1].license);
  const kinds = await soqlAll(URL_, {
    $select: "license,permit_type,count(*) as n",
    $where: `${where} and license >= ${lit(lo)} and license <= ${lit(hi)}`,
    $group: "license,permit_type", $order: "license,permit_type",
  });
  const kmap = new Map<string, Record<string, number>>();
  for (const k of kinds) {
    const m = kmap.get(k.license) ?? {};
    m[String(k.permit_type || "Other")] = num(k.n);
    kmap.set(k.license, m);
  }
  for (const x of g) {
    const lic = normLic(x.license);
    if (!lic || lic === "0") continue;
    add(aggs, lic, {
      permits: num(x.n), homes: num(x.homes), recent: num(x.recent), first: day(x.first), last: day(x.last),
      vs: num(x.vs), vn: num(x.vn), kinds: kmap.get(x.license) ?? {},
    });
  }
  return { aggs, groups: g.length, more: g.length >= page };
}

async function sdc(offset: number, page: number): Promise<Page> {
  const URL_ = "https://data.sandiegocounty.gov/resource/4ju2-mf55.json";
  // California licenses only (a blank state is the county's own CSLB contractors)
  const where = "starts_with(permit_number,'PDS') and contractor_license_number is not null and " +
    "(contractor_license_state='CA' or contractor_license_state is null)";
  const y = new Date().getUTCFullYear();
  const g = await soql(URL_, {
    $select: `contractor_license_number as lic,count(*) as n,min(permit_number) as first,max(permit_number) as last,` +
      `sum(case(substring(permit_number,9,3)='RES',1,true,0)) as homes,sum(case(permit_number>=${lit("PDS" + (y - 2))},1,true,0)) as recent`,
    $where: where, $group: "contractor_license_number", $order: "contractor_license_number", $limit: String(page), $offset: String(offset),
  });
  const aggs = new Map<string, Agg>();
  if (!g.length) return { aggs, groups: 0, more: false };
  const lo = String(g[0].lic), hi = String(g[g.length - 1].lic);
  const kinds = await soqlAll(URL_, {
    $select: "contractor_license_number as lic,substring(permit_number,9,6) as k,count(*) as n",
    $where: `${where} and contractor_license_number >= ${lit(lo)} and contractor_license_number <= ${lit(hi)}`,
    $group: "lic,k", $order: "lic,k",
  });
  const kmap = new Map<string, Record<string, number>>();
  for (const k of kinds) {
    const m = kmap.get(k.lic) ?? {};
    const label = sdKind(String(k.k ?? ""));
    m[label] = (m[label] ?? 0) + num(k.n);
    kmap.set(k.lic, m);
  }
  const yearOf = (p: unknown) => { const m = /^PDS(\d{4})-/.exec(String(p ?? "")); return m ? Number(m[1]) : 0; };
  const t = today();
  for (const x of g) {
    const lic = normLic(x.lic);
    if (!lic || lic === "0") continue;
    const fy = yearOf(x.first), ly = yearOf(x.last);
    // only the year is known: the range Jan 1 of the first year .. Dec 31 of the last, never past today
    const last = ly ? `${ly}-12-31` : "";
    add(aggs, lic, {
      permits: num(x.n), homes: num(x.homes), recent: num(x.recent),
      first: fy ? `${fy}-01-01` : "", last: last && last > t ? t : last, kinds: kmap.get(x.lic) ?? {},
    });
  }
  return { aggs, groups: g.length, more: g.length >= page };
}

async function marin(offset: number, page: number): Promise<Page> {
  const URL_ = "https://data.marincounty.gov/resource/mkbn-caye.json";
  const cut = yearsAgo(3);
  // one grouped query: license x residential/commercial x the work done ("ReRoofing; ", "Service Upgrade, EV Charging Station; ")
  const g = await soql(URL_, {
    $select: `contractor_license as lic,type_permit as t,construction as k,count(*) as n,min(issued_date) as first,max(issued_date) as last,` +
      `sum(construction_value) as vs,sum(case(construction_value>0,1,true,0)) as vn,sum(case(issued_date>=${lit(cut)},1,true,0)) as recent`,
    $where: "contractor_license is not null and contractor_license != '' and issued_date is not null",
    $group: "lic,t,k", $order: "lic,t,k", $limit: String(page), $offset: String(offset),
  });
  const aggs = new Map<string, Agg>();
  for (const x of g) {
    const lic = normLic(x.lic);
    if (!lic || lic === "0") continue;
    const n = num(x.n), kinds: Record<string, number> = {};
    for (const w of String(x.k ?? "").split(/[,;]+/).map((s) => s.trim()).filter((s) => s && !/^with electronic inspection$/i.test(s))) {
      kinds[w] = (kinds[w] ?? 0) + n;
    }
    if (!Object.keys(kinds).length) kinds[String(x.t || "Other").charAt(0) + String(x.t || "Other").slice(1).toLowerCase()] = n;
    add(aggs, lic, {
      permits: n, homes: x.t === "RESIDENTIAL" ? n : 0, recent: num(x.recent), first: day(x.first), last: day(x.last),
      vs: num(x.vs), vn: num(x.vn), kinds,
    });
  }
  return { aggs, groups: g.length, more: g.length >= page };
}

const SOURCES: Record<string, (offset: number, page: number) => Promise<Page>> = { la, sdc, marin };

async function sync(b: Row) {
  const src = String(b.src ?? "");
  const run = SOURCES[src];
  if (!run) return json({ ok: false, error: "src must be la, sdc or marin" }, 400);
  const offset = Math.max(0, Math.floor(Number(b.offset) || 0));
  const page = Math.min(50000, Math.max(1000, Math.floor(Number(b.page) || 50000)));
  const t0 = Date.now();
  const { aggs, groups, more } = await run(offset, page);
  const now = new Date().toISOString();
  const rows = [...aggs.entries()].map(([lic, a]) => ({
    lic, src, permits: a.permits, homes: a.homes, recent: a.recent,
    first_on: a.first || null, last_on: a.last || null,
    avg_value: a.vn > 0 ? Math.round(a.vs / a.vn) : null,
    kinds: top(a.kinds), updated_at: now,
  }));
  let upserted = 0;
  for (let i = 0; i < rows.length; i += 1000) {
    const chunk = rows.slice(i, i + 1000);
    const r = await rest("pro_permits?on_conflict=lic,src", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(chunk),
    });
    if (!r.ok) {
      const t = (await r.text()).slice(0, 300);
      console.error("pro-facts upsert", src, r.status, t);
      return json({ ok: false, src, error: `upsert failed at row ${i}: ${r.status} ${t}`, upserted }, 502);
    }
    upserted += chunk.length;
  }
  const out: Row = { ok: true, src, groups, lics: aggs.size, upserted, ms: Date.now() - t0 };
  if (more) out.next_offset = offset + page;
  console.log("pro-facts sync", JSON.stringify(out));
  return json(out);
}

/* ------------------------------------------------------------ put */
const PUT_SRC = new Set(["la", "la2", "sf", "sdc"]);
const PUT_COUNTS_ONLY = new Set(["la", "sdc"]);   // their rows come from "sync"; "put" only adds the outcome counts
const whole = (v: unknown, max = 10000000) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n) : 0; };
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
async function put(b: Row) {
  const src = String(b.src ?? "");
  if (!PUT_SRC.has(src)) return json({ ok: false, error: "src must be la, la2, sf or sdc" }, 400);
  if (!Array.isArray(b.rows) || b.rows.length > 2000) return json({ ok: false, error: "rows: up to 2000" }, 400);
  const now = new Date().toISOString();
  const seen = new Set<string>();
  const rows = (b.rows as Row[]).map((r) => cleanPut(src, r, now)).filter((r): r is Row => !!r && !seen.has(String(r.lic)) && !!seen.add(String(r.lic)));
  if (!rows.length) return json({ ok: true, src, upserted: 0 });
  const r = await rest("pro_permits?on_conflict=lic,src", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(rows),
  });
  if (!r.ok) {
    const t = (await r.text()).slice(0, 300);
    console.error("pro-facts put", src, r.status, t);
    return json({ ok: false, src, error: `upsert failed: ${r.status} ${t}` }, 502);
  }
  return json({ ok: true, src, upserted: rows.length });
}

/* ------------------------------------------------------------ putx */
// Small per-license records of other kinds (inspections, solar installs...) into public.pro_extra.
// Only plain facts get through: whole or decimal numbers, dates, and small label -> count maps
// (up to 40 entries, enough for one count per year since 1990).
const X_KIND = new Set(["insp", "insp_sdc", "insp_marin", "solar", "act"]);
export function cleanExtra(kind: string, r: Row, now: string): Row | null {
  const lic = String(r?.lic ?? "");
  if (!/^[1-9]\d{2,7}$/.test(lic)) return null;
  const data: Row = {};
  let keys = 0;
  for (const [k, v] of Object.entries(r ?? {})) {
    if (k === "lic" || keys >= 16 || !/^[a-z][a-z0-9_]{0,15}$/.test(k)) continue;
    if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e10) data[k] = Math.round(v * 100) / 100;
    else if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) data[k] = v;
    else if (v && typeof v === "object" && !Array.isArray(v)) {
      const m: Record<string, number> = {};
      for (const [label, n] of Object.entries(v as Row).slice(0, 40)) {
        const t = String(label).replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, 40);
        if (t && whole(n) > 0) m[t] = whole(n);
      }
      if (!Object.keys(m).length) continue;
      data[k] = m;
    } else continue;
    keys++;
  }
  return keys ? { lic, kind, data, updated_at: now } : null;
}
async function putx(b: Row) {
  const kind = String(b.kind ?? "");
  if (!X_KIND.has(kind)) return json({ ok: false, error: "unknown kind" }, 400);
  if (!Array.isArray(b.rows) || b.rows.length > 2000) return json({ ok: false, error: "rows: up to 2000" }, 400);
  const now = new Date().toISOString();
  const seen = new Set<string>();
  const rows = (b.rows as Row[]).map((r) => cleanExtra(kind, r, now)).filter((r): r is Row => !!r && !seen.has(String(r.lic)) && !!seen.add(String(r.lic)));
  if (!rows.length) return json({ ok: true, kind, upserted: 0 });
  const r = await rest("pro_extra?on_conflict=lic,kind", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(rows),
  });
  if (!r.ok) {
    const t = (await r.text()).slice(0, 300);
    console.error("pro-facts putx", kind, r.status, t);
    return json({ ok: false, kind, error: `upsert failed: ${r.status} ${t}` }, 502);
  }
  return json({ ok: true, kind, upserted: rows.length });
}

/* ------------------------------------------------------------ putr */
// The state board's revoked-license lists into public.pro_revoked: license, business name, date, and the
// list the row was read from. Nothing else is stored.
const R_SRC = /^https:\/\/www\.cslb\.ca\.gov\/Resources\/Reports\/Revoked\/Revoked\d{6}\.pdf$/;
export function cleanRevoked(r: Row, now: string): Row | null {
  const lic = String(r?.lic ?? "");
  if (!/^[1-9]\d{2,7}$/.test(lic)) return null;
  const name = String(r?.name ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  const on = day(r?.on);
  if (!name || !on) return null;
  const src = String(r?.src ?? "");
  const earlier = Array.isArray(r?.earlier) ? (r.earlier as unknown[]).map(day).filter((d) => !!d && d < on).slice(0, 10) : [];
  return {
    lic, name, revoked_on: on, src: R_SRC.test(src) ? src : "", times: Math.max(1, Math.min(whole(r?.times_listed ?? r?.times), 50)),
    earlier, back: r?.stayed === true || r?.back === true, loaded_at: now,
  };
}
async function putr(b: Row) {
  if (!Array.isArray(b.rows) || b.rows.length > 2000) return json({ ok: false, error: "rows: up to 2000" }, 400);
  const now = new Date().toISOString();
  const seen = new Set<string>();
  const rows = (b.rows as Row[]).map((r) => cleanRevoked(r, now)).filter((r): r is Row => !!r && !seen.has(String(r.lic)) && !!seen.add(String(r.lic)));
  if (!rows.length) return json({ ok: true, upserted: 0 });
  const r = await rest("pro_revoked?on_conflict=lic", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(rows),
  });
  if (!r.ok) {
    const t = (await r.text()).slice(0, 300);
    console.error("pro-facts putr", r.status, t);
    return json({ ok: false, error: `upsert failed: ${r.status} ${t}` }, 502);
  }
  return json({ ok: true, upserted: rows.length });
}

async function status() {
  const rows: Row = {};
  for (const s of [...Object.keys(SOURCES), "la2", "sf"]) {
    const r = await rest(`pro_permits?src=eq.${s}&select=lic`, { method: "HEAD", headers: { Prefer: "count=exact", Range: "0-0" } });
    rows[s] = Number((r.headers.get("content-range") ?? "").split("/")[1]) || 0;
  }
  return json({ ok: true, rows });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const cron = await allowed(req);
  if (!cron && !(await importAllowed(req))) return json({ ok: false, error: "unauthorized" }, 401);
  let b: Row = {};
  try { b = await req.json(); } catch { return json({ ok: false, error: "Bad request" }, 400); }
  if (!cron && b.op !== "put" && b.op !== "putx" && b.op !== "putr") return json({ ok: false, error: "unauthorized" }, 401);   // the import key only loads rows
  try {
    if (b.op === "put") return await put(b);
    if (b.op === "putx") return await putx(b);
    if (b.op === "putr") return await putr(b);
    if (b.op === "sync") return await sync(b);
    if (b.op === "status") return await status();
    return json({ ok: false, error: "Unknown op" }, 400);
  } catch (e) {
    console.error("pro-facts", e);
    return json({ ok: false, error: String(e).slice(0, 300) }, 500);
  }
});
