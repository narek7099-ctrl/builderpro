// doc-view: the public side of a shared order list or inspection report (2026-12-08).
// builderpro-os.com/doc.html#<token> posts { token } here. No sign-in: the token is the key.
// The contractor's app writes the snapshot into public.shared_docs (RLS: owner only); this
// returns it with fresh, one-hour links for the photos and logo it names. Only files under the
// owner's own folder are signed, so a snapshot can't be used to reach anyone else's files.
// verify_jwt = false (it is opened by customers and suppliers who have no account).

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const BUCKET = "project-files";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const sbH = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };
const arr = (x: unknown): any[] => (Array.isArray(x) ? x : []);
const TOKEN = /^[a-f0-9]{24,64}$/;

const hits = new Map<string, number[]>();
function limited(key: string, max: number, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  const a = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  a.push(now);
  hits.set(key, a);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  return a.length > max;
}

async function sign(ref: unknown, owner: string): Promise<string> {
  const s = String(ref ?? "");
  if (/^https:\/\//i.test(s)) return s;
  if (/^data:image\/(png|jpe?g|webp|svg\+xml);base64,/i.test(s) && s.length < 600_000) return s;
  if (!s.startsWith("sb:")) return "";
  const path = s.slice(3).split("#")[0];
  if (!path.startsWith(owner + "/") || path.includes("..")) return "";
  try {
    const r = await fetch(`${SB_URL}/storage/v1/object/sign/${BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`, {
      method: "POST", headers: sbH, body: JSON.stringify({ expiresIn: 3600 }),
    });
    const d = await r.json();
    return d && d.signedURL ? `${SB_URL}/storage/v1${d.signedURL}` : "";
  } catch { return ""; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "?";
  if (limited("ip:" + ip, 120)) return json({ error: "slow_down" }, 429);
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const token = String(body?.token ?? "").toLowerCase();
  if (!TOKEN.test(token)) return json({ error: "not_found" }, 404);

  const r = await fetch(`${SB_URL}/rest/v1/shared_docs?token=eq.${token}&select=token,owner,kind,title,payload,enabled,views,updated_at`, { headers: sbH });
  const row = r.ok ? (await r.json())[0] : null;
  if (!row || !row.enabled) return json({ error: "not_found" }, 404);

  const p = row.payload && typeof row.payload === "object" ? row.payload : {};
  const photos = (await Promise.all(arr(p.photos).slice(0, 60).map(async (x: any) => ({ url: await sign(x?.ref, row.owner), cap: String(x?.cap ?? "").slice(0, 300) }))))
    .filter((x) => x.url);
  const co = p.company && typeof p.company === "object" ? p.company : {};
  const company = { name: String(co.name ?? "").slice(0, 120), phone: String(co.phone ?? "").slice(0, 40), lic: String(co.lic ?? "").slice(0, 60), logo: await sign(co.logo, row.owner) };

  // a view count, best effort
  if (!limited("seen:" + token + ":" + ip, 1, 30 * 60 * 1000)) {
    fetch(`${SB_URL}/rest/v1/shared_docs?token=eq.${token}`, {
      method: "PATCH", headers: { ...sbH, Prefer: "return=minimal" },
      body: JSON.stringify({ views: (Number(row.views) || 0) + 1, last_seen_at: new Date().toISOString() }),
    }).catch(() => {});
  }

  return json({
    kind: row.kind, title: row.title, updated_at: row.updated_at, company,
    sub: String(p.sub ?? "").slice(0, 300),
    meta: arr(p.meta).slice(0, 12).map((m: any) => [String(arr(m)[0] ?? "").slice(0, 40), String(arr(m)[1] ?? "").slice(0, 300)]),
    html: String(p.html ?? "").slice(0, 200_000),
    table: p.table && typeof p.table === "object" ? {
      cols: arr(p.table.cols).slice(0, 10).map((c: any) => String(c ?? "").slice(0, 40)),
      num: arr(p.table.num).slice(0, 10).map(Boolean),
      rows: arr(p.table.rows).slice(0, 500).map((rw: any) => arr(rw).slice(0, 10).map((c: any) => String(c ?? "").slice(0, 400))),
      foot: arr(p.table.foot).slice(0, 10).map((c: any) => String(c ?? "").slice(0, 120)),
    } : null,
    note: String(p.note ?? "").slice(0, 1000),
    photos,
  });
});
