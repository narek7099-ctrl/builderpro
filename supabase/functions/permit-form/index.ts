// permit-form: finds a city's official permit application for a kind of work and hands
// the PDF to the app (portal/permit-kit.js, a job's Permits tab -> "Fill the city's form").
//
//   { op:"find", place:"Burbank, CA", kind:"roof", kindLabel:"Roofing (re-roof or repair)" }
//     -> { ok, status:"found", title, issuer, pdf_url, page_url, portal_url, note, checked_at, pdf_b64 }
//      | { ok, status:"page_only", page_url, portal_url, note }   (the city blocks downloads: link instead)
//      | { ok, status:"none" }
//
// One shared library (table permit_forms, bucket permit-forms): a city's form is looked up
// once and every contractor with a job there gets the same copy. A lookup is:
//   1. the library row for (place, kind), or (place, "*") for a city with one form for everything;
//   2. otherwise a web search (Gemini with Google Search) for the official PDF, at most
//      DAILY_SEARCHES a day across all users, each result cached for 90 days;
//   3. only official hosts (.gov, .us, or the city's own name in the host) are fetched, the
//      file must really be a PDF under 15 MB, and it is kept in storage for next time.
// Deploy: supabase functions deploy permit-form
// Secrets: GEMINI_API_KEY (already set). PERMIT_FIND_MODEL optional.

const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const MODEL = Deno.env.get("PERMIT_FIND_MODEL") ?? Deno.env.get("PERMIT_MODEL") ?? Deno.env.get("BLUEPRINT_MODEL") ?? "gemini-3.1-pro-preview";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const BUCKET = "permit-forms";
const FRESH_DAYS = 90, DAILY_SEARCHES = 60, MAX_PDF = 15 * 1024 * 1024;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
/* Free plan (2026-12-02): nothing that costs BuilderPro per use */
async function onFree(owner: string): Promise<boolean> {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/accounts?user_id=eq.${encodeURIComponent(owner)}&select=plan&limit=1`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
    return r.ok ? (await r.json())[0]?.plan === "free" : false;
  } catch { return false; }
}
/* a team member works on their owner's account */
async function ownerOf(uid: string): Promise<string> {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/team_members?member=eq.${encodeURIComponent(uid)}&accepted_at=not.is.null&select=owner&limit=1`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
    return (r.ok ? (await r.json())[0]?.owner : "") || uid;
  } catch { return uid; }
}
const clip = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const KINDS = ["roof", "elec", "plumb", "hvac", "remodel", "addition", "solar", "deck", "concrete", "demo", "other"];

const hits = new Map<string, { n: number; at: number }>();
function allow(id: string): boolean {
  const now = Date.now(), h = hits.get(id);
  if (!h || now - h.at > 3600_000) { hits.set(id, { n: 1, at: now }); return true; }
  h.n += 1; return h.n <= 30;
}
async function userFromJwt(req: Request): Promise<{ id: string } | null> {
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return null;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_ANON, Authorization: auth } });
  if (!r.ok) return null;
  const u = await r.json();
  return u?.id ? { id: u.id } : null;
}
const sbH = (extra: Record<string, string> = {}) => ({ apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, ...extra });

/* "Burbank, CA" / "burbank ca 91506" -> "burbank, ca" */
function normPlace(p: string): string {
  let s = clip(p, 80).toLowerCase().replace(/\d{5}(-\d{4})?/g, "").replace(/[^a-z ,.-]/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/^city of /, "").replace(/\s*,\s*/g, ", ").replace(/[,.]+$/, "");
  if (!s.includes(",")) { const m = /^(.*\S)\s+([a-z]{2})$/.exec(s); if (m) s = m[1] + ", " + m[2]; }
  return s;
}
/* neighborhoods inside the City of Los Angeles file with LADBS, so they share its entry */
const LA_HOODS = new Set(["north hollywood", "van nuys", "sherman oaks", "studio city", "encino", "tarzana", "woodland hills", "reseda", "canoga park",
  "northridge", "granada hills", "sylmar", "pacoima", "sun valley", "sunland", "tujunga", "sunland-tujunga", "panorama city", "valley village", "west hills",
  "winnetka", "chatsworth", "porter ranch", "mission hills", "north hills", "arleta", "lake balboa", "toluca lake", "valley glen", "lake view terrace",
  "hollywood", "silver lake", "echo park", "los feliz", "eagle rock", "highland park", "glassell park", "mount washington", "atwater village", "venice",
  "westchester", "playa del rey", "playa vista", "bel air", "palms", "mar vista", "del rey", "sawtelle", "cheviot hills",
  "san pedro", "wilmington", "harbor city", "harbor gateway", "watts", "boyle heights", "koreatown", "mid-city", "hancock park", "pacific palisades",
  "west los angeles", "downtown los angeles", "hyde park", "leimert park", "baldwin hills", "el sereno", "lincoln heights", "cypress park", "chinatown"]);
function cityOf(place: string): string {
  const [c, st] = place.split(", ");
  return st === "ca" && LA_HOODS.has(c) ? "los angeles, ca" : place;
}
const citySlug = (place: string) => place.split(",")[0].replace(/[^a-z]/g, "");

/* only the city's own sites: .gov / .us, or the city's name in the host (lovelafayette.org) */
const AGGREGATORS = /dochub|pdffiller|uslegalforms|formspal|templateroller|signnow|pdfsimpli|formsbank|lawdepot|scribd|yumpu|docplayer|pdf4pro|fill\.io|airslate/;
function official(u: string, place: string): boolean {
  let h = "";
  try { const x = new URL(u); if (x.protocol !== "https:" && x.protocol !== "http:") return false; h = x.hostname.toLowerCase(); } catch { return false; }
  if (/^[\d.]+$/.test(h) || h.includes(":") || h === "localhost" || AGGREGATORS.test(h)) return false;
  if (/\.(gov|us)$/.test(h)) return true;
  const slug = citySlug(place);
  return slug.length >= 4 && h.replace(/[^a-z]/g, "").includes(slug);
}

async function db(path: string, init: RequestInit = {}) {
  return await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: sbH({ "Content-Type": "application/json", ...(init.headers as Record<string, string> ?? {}) }), signal: AbortSignal.timeout(8000) });
}
type Row = { id?: string; place: string; kind: string; status: string; title?: string | null; issuer?: string | null; pdf_url?: string | null; page_url?: string | null; portal_url?: string | null; note?: string | null; storage_path?: string | null; source?: string; checked_at?: string };
async function cached(place: string, kind: string): Promise<Row | null> {
  const r = await db(`permit_forms?place=eq.${encodeURIComponent(place)}&kind=in.(${encodeURIComponent(kind)},*)&select=*`);
  if (!r.ok) return null;
  const rows: Row[] = await r.json();
  return rows.find((x) => x.kind === kind) ?? rows.find((x) => x.kind === "*") ?? null;
}
async function upsert(row: Row) {
  await db("permit_forms?on_conflict=place,kind", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ ...row, checked_at: new Date().toISOString() }) });
}
async function searchesToday(): Promise<number> {
  const since = new Date(Date.now() - 86400_000).toISOString();
  const r = await db(`permit_forms?source=eq.search&checked_at=gte.${encodeURIComponent(since)}&select=id`, { headers: { Prefer: "count=exact", Range: "0-0" } });
  const m = /\/(\d+)$/.exec(r.headers.get("content-range") ?? "");
  return m ? +m[1] : 0;
}

async function store(path: string, bytes: Uint8Array) {
  await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${path}`, { method: "POST", headers: sbH({ "Content-Type": "application/pdf", "x-upsert": "true" }), body: bytes, signal: AbortSignal.timeout(20000) });
}
async function load(path: string): Promise<Uint8Array | null> {
  const r = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${path}`, { headers: sbH(), signal: AbortSignal.timeout(20000) }).catch(() => null);
  return r && r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
}

/* fetch a file from a city site; a PDF comes back as bytes, a web page as its text */
async function grab(u: string): Promise<{ url: string; pdf?: Uint8Array; html?: string } | null> {
  try {
    const r = await fetch(u, { headers: { "User-Agent": UA, Accept: "application/pdf,text/html;q=0.9,*/*;q=0.5" }, redirect: "follow", signal: AbortSignal.timeout(15000) });
    if (!r.ok) { await r.body?.cancel(); return null; }
    const len = +(r.headers.get("content-length") ?? 0); if (len > MAX_PDF) { await r.body?.cancel(); return null; }
    const buf = new Uint8Array(await r.arrayBuffer()); if (buf.length > MAX_PDF) return null;
    if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return { url: r.url || u, pdf: buf };  // %PDF
    const ct = r.headers.get("content-type") ?? "";
    if (/html/i.test(ct)) return { url: r.url || u, html: new TextDecoder().decode(buf.slice(0, 1_500_000)) };
  } catch { /* unreachable or blocked */ }
  return null;
}
const KIND_WORDS: Record<string, RegExp> = {
  roof: /roof|re-?roof|residential|building/i, elec: /electric|mep|m-e-p|combination|residential/i, plumb: /plumb|mep|m-e-p|combination|residential/i,
  hvac: /mechanical|hvac|mep|m-e-p|combination|residential/i, remodel: /residential|building|alteration|remodel/i, addition: /residential|building|addition|adu|new/i,
  solar: /solar|pv|photovoltaic|electric/i, deck: /residential|building|deck|patio|fence/i, concrete: /residential|building|flatwork|driveway|grading/i,
  demo: /demo/i, other: /residential|building/i,
};
/* PDF links on a city's forms page, best guess for this kind of work first */
function pdfLinks(html: string, base: string, place: string, kind: string): string[] {
  const out: { u: string; s: number }[] = [];
  const re = /<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    let u = ""; try { u = new URL(m[1].replace(/&amp;/g, "&"), base).href; } catch { continue; }
    const text = (m[2].replace(/<[^>]+>/g, " ") + " " + u).toLowerCase();
    if (!/\.pdf\b|\/documents?\/|showpublisheddocument|download/i.test(u) || !official(u, place)) continue;
    if (!/permit|application|apply/.test(text)) continue;
    let s = 1;
    if (/application/.test(text)) s += 2;
    if (KIND_WORDS[kind]?.test(text)) s += 3;
    if (/commercial|industrial|pool|sign\b|encroach|tenant|fire|grading|planning|fee|schedule|correction|checklist|handout/.test(text) && !/residential/.test(text)) s -= 3;
    out.push({ u, s });
  }
  return [...new Map(out.sort((a, b) => b.s - a.s).map((x) => [x.u, x])).values()].filter((x) => x.s > 0).slice(0, 4).map((x) => x.u);
}

const PROMPT = (place: string, label: string) => `Find the official building permit application form that a licensed contractor would file with the building department of ${place} (USA) for this work: ${label}.
Search the web. Prefer the city's own site (or the county's, if the county issues permits there). Answer with JSON only, no other text:
{"issuer":"which department issues it, e.g. City of Burbank Building & Safety","title":"the form's title as the city names it","pdf_url":"direct https link to the PDF application, or empty","page_url":"the official page that lists the permit forms","portal_url":"the city's online permit portal if applications are filed online, or empty","note":"one short sentence a contractor needs to know (e.g. 'Burbank takes applications through ProjectDox'), or empty"}
Never invent a link: use only links you found. Leave a field empty when unsure.`;

async function search(place: string, label: string): Promise<{ issuer: string; title: string; pdf_url: string; page_url: string; portal_url: string; note: string; seen: string[] } | null> {
  if (!GEMINI_API_KEY) return null;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_API_KEY}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(60000),
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: PROMPT(place, label) }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0, maxOutputTokens: 2048 } }),
  }).catch(() => null);
  if (!r || !r.ok) return null;
  const out = await r.json();
  const text = out?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
  const seen = (out?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []).map((c: { web?: { uri?: string } }) => c?.web?.uri ?? "").filter(Boolean).slice(0, 6);
  const m = /\{[\s\S]*\}/.exec(text);
  let a: Record<string, string> = {};
  try { a = m ? JSON.parse(m[0]) : {}; } catch { /* not JSON */ }
  return { issuer: clip(a.issuer, 120), title: clip(a.title, 160), pdf_url: clip(a.pdf_url, 500), page_url: clip(a.page_url, 500), portal_url: clip(a.portal_url, 500), note: clip(a.note, 240), seen };
}

/* try the links in order: a PDF wins; a page is searched for its PDF links */
async function firstPdf(urls: string[], place: string, kind: string): Promise<{ url: string; pdf: Uint8Array } | null> {
  const tried = new Set<string>();
  for (const u of urls) {
    if (!u || tried.has(u)) continue; tried.add(u);
    const g = await grab(u);
    if (!g || !official(g.url, place)) continue;
    if (g.pdf) return { url: g.url, pdf: g.pdf };
    if (g.html) {
      for (const l of pdfLinks(g.html, g.url, place, kind)) {
        if (tried.has(l)) continue; tried.add(l);
        const p = await grab(l);
        if (p?.pdf && official(p.url, place)) return { url: p.url, pdf: p.pdf };
      }
    }
  }
  return null;
}
function b64(bytes: Uint8Array): string {
  let s = ""; const C = 0x8000;
  for (let i = 0; i < bytes.length; i += C) s += String.fromCharCode(...bytes.subarray(i, i + C));
  return btoa(s);
}
const pub = (row: Row) => ({ status: row.status, title: row.title ?? "", issuer: row.issuer ?? "", pdf_url: row.pdf_url ?? "", page_url: row.page_url ?? "", portal_url: row.portal_url ?? "", note: row.note ?? "", checked_at: row.checked_at ?? new Date().toISOString() });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let b: { op?: string; place?: string; kind?: string; kindLabel?: string } = {};
  try { b = await req.json(); } catch { /* none */ }
  if (b.op !== "find") return json({ ok: false, error: "unknown op" }, 400);
  const user = await userFromJwt(req);
  if (!user) return json({ ok: false, error: "sign in required", reason: "Sign in to use this." }, 401);
  if (!allow(user.id)) return json({ ok: false, error: "slow_down", reason: "That's a lot of lookups in an hour. Try again a bit later." }, 429);
  const place = cityOf(normPlace(b.place ?? "")), kind = KINDS.includes(String(b.kind)) ? String(b.kind) : "other", label = clip(b.kindLabel, 80) || kind;
  if (!/^[a-z .'-]{2,}, [a-z .]{2,}$/.test(place)) return json({ ok: true, status: "none", reason: "no_city" });

  // 1. the library
  let row = await cached(place, kind);
  const fresh = row && (row.source === "seed" || Date.now() - Date.parse(row.checked_at ?? "") < (row.status === "none" ? 7 : FRESH_DAYS) * 86400_000);  // a miss is tried again after a week
  if (row && fresh) {
    if (row.status === "found") {
      let bytes = row.storage_path ? await load(row.storage_path) : null;
      if (!bytes && row.pdf_url) {   // a seeded link not fetched yet, or storage lost it
        const g = await grab(row.pdf_url);
        if (g?.pdf && official(g.url, place)) { bytes = g.pdf; row.storage_path = `${place.replace(/[^a-z]+/g, "-")}/${row.kind === "*" ? "all" : row.kind}.pdf`; await store(row.storage_path, bytes); await upsert({ ...row, id: undefined }); }
      }
      if (bytes) return json({ ok: true, ...pub(row), pdf_b64: b64(bytes) });
      return json({ ok: true, ...pub(row), status: row.page_url ? "page_only" : "none" });
    }
    return json({ ok: true, ...pub(row) });
  }

  // 2. a search, within the daily budget
  if (await onFree(await ownerOf(user.id))) return json({ ok: false, upgrade: true, error: "This is on paid plans. Upgrade to Solo ($49 a month) in Settings > Plan & billing." }, 402);
  if ((await searchesToday()) >= DAILY_SEARCHES) return json({ ok: true, status: row ? row.status : "none", reason: "busy", ...(row ? pub(row) : {}) });
  const s = await search(place, label);
  if (!s) return json({ ok: true, status: "none", reason: "search_failed" });
  const page = official(s.page_url, place) ? s.page_url : "", portal = official(s.portal_url, place) ? s.portal_url : "";
  const got = await firstPdf([official(s.pdf_url, place) ? s.pdf_url : "", page, ...s.seen], place, kind);
  row = { place, kind, status: got ? "found" : page ? "page_only" : "none", title: s.title || null, issuer: s.issuer || null, pdf_url: got?.url ?? null, page_url: page || null, portal_url: portal || null, note: s.note || null, storage_path: null, source: "search" };
  if (got) { row.storage_path = `${place.replace(/[^a-z]+/g, "-")}/${kind}.pdf`; await store(row.storage_path, got.pdf); }
  await upsert(row);
  return json({ ok: true, ...pub(row), ...(got ? { pdf_b64: b64(got.pdf) } : {}) });
});
