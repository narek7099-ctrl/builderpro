// cc-requests: client requests for the Command Center (an ADMIN_EMAILS login).
//   { op: "list" }        open requests (cancellations, website add-ons, phone numbers,
//                         failed setups...), Enterprise clients first (priority support)
//                         plus homeowner quote requests from the website (kind quote_request, id "q:<uuid>",
//                         table market_quote_requests): the owner phones contractors by hand
//   { op: "done", id }    mark one handled
//   { op: "listing", id, action: "restore"|"hide" }   a Find a Pro report (kind listing_report):
//                         put the reported listing back, or keep it hidden; either way the report is handled
//   { op: "claim", id, action: "approve"|"reject", note }   someone claiming a listing sent their license card
//                         (kind license_claim, table license_claims): the photo opens from a link that lasts
//                         10 minutes, and is deleted once it is answered
// Deploy: --no-verify-jwt (the admin check is below)
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "", SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ADMINS = (Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
const sb = (p: string, i: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${p}`, { ...i, headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", ...(i.headers ?? {}) } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
async function admin(req: Request) {
  const tok = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!tok || !ADMINS.length) return false;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${tok}`, apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "" } });
  return r.ok && ADMINS.includes(String((await r.json())?.email ?? "").toLowerCase());
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!(await admin(req))) return json({ ok: false, error: "not authorized" }, 403);
  const b = await req.json().catch(() => ({}));
  if (b.op === "done" && /^q:[0-9a-f-]{36}$/i.test(String(b.id ?? ""))) {
    const r = await sb(`market_quote_requests?id=eq.${String(b.id).slice(2)}`, { method: "PATCH", body: JSON.stringify({ status: "done", handled_at: new Date().toISOString() }) });
    return json({ ok: r.ok });
  }
  if (b.op === "done") {
    const r = await sb(`support_requests?id=eq.${encodeURIComponent(String(b.id ?? ""))}`, { method: "PATCH", body: JSON.stringify({ status: "done", handled_at: new Date().toISOString() }) });
    return json({ ok: r.ok });
  }
  if (b.op === "listing") {
    const g = await (await sb(`support_requests?id=eq.${encodeURIComponent(String(b.id ?? ""))}&kind=eq.listing_report&select=owner&limit=1`)).json();
    const owner = Array.isArray(g) ? String(g[0]?.owner ?? "") : "";
    if (!/^[0-9a-f-]{36}$/i.test(owner)) return json({ ok: false, error: "That report wasn't found." }, 404);
    const restore = b.action === "restore";
    await sb(`bp_directory?user_id=eq.${owner}`, { method: "PATCH", body: JSON.stringify(restore ? { hidden_at: null, hidden_reason: "" } : { hidden_at: new Date().toISOString(), hidden_reason: "reviewed", listed: false, block_reason: "review" }) });
    if (restore) await sb("rpc/bp_dir_sync", { method: "POST", body: JSON.stringify({ p_user: owner }) });
    // every open report on this listing is settled by the decision
    await sb(`support_requests?owner=eq.${owner}&kind=eq.listing_report&status=eq.open`, { method: "PATCH", body: JSON.stringify({ status: "done", handled_at: new Date().toISOString() }) });
    return json({ ok: true });
  }
  if (b.op === "claim") {
    const g = await (await sb(`support_requests?id=eq.${encodeURIComponent(String(b.id ?? ""))}&kind=eq.license_claim&select=owner&limit=1`)).json().catch(() => []);
    const owner = Array.isArray(g) ? String(g[0]?.owner ?? "") : "";
    if (!/^[0-9a-f-]{36}$/i.test(owner) || !["approve", "reject"].includes(b.action)) return json({ ok: false, error: "That request wasn't found." }, 404);
    const d = await (await sb("rpc/bp_claim_decide", { method: "POST", body: JSON.stringify({ p_user: owner, p_ok: b.action === "approve", p_note: String(b.note ?? "").slice(0, 300) }) })).json().catch(() => null);
    if (!d?.ok) return json({ ok: false, error: d?.error ?? "Couldn't save that. Try again." });
    // every photo they sent goes, not only the last one
    const st = (path: string, method: string, body: unknown) => fetch(`${SB_URL}/storage/v1/object/${path}`, { method, headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const files = await st("list/license-photos", "POST", { prefix: owner + "/", limit: 100 }).then((r) => r.json()).catch(() => []);
    const names = (Array.isArray(files) ? files : []).map((f: { name: string }) => `${owner}/${f.name}`);
    const gone = names.length ? (await st("license-photos", "DELETE", { prefixes: names }).catch(() => null))?.ok === true : true;
    return json({ ok: true, photo_deleted: gone });
  }
  const rows = await (await sb("support_requests?status=eq.open&select=id,owner,email,kind,subject,body,created_at&order=created_at.desc&limit=100")).json();
  const ids = [...new Set((Array.isArray(rows) ? rows : []).map((x: { owner: string }) => x.owner).filter(Boolean))];
  const accts = ids.length ? await (await sb(`accounts?user_id=in.(${ids.join(",")})&select=user_id,business,plan,status`)).json() : [];
  const by = new Map((Array.isArray(accts) ? accts : []).map((a: { user_id: string }) => [a.user_id, a]));
  // deno-lint-ignore no-explicit-any
  const data = (Array.isArray(rows) ? rows : []).map((x: any) => { const a: any = by.get(x.owner) ?? {}; return { ...x, business: a.business ?? "", plan: a.plan ?? "", priority: a.plan === "enterprise" }; })
    .sort((p, q) => Number(q.priority) - Number(p.priority));
  // people claiming a listing: what the state has on file next to what they typed, and their photo
  // deno-lint-ignore no-explicit-any
  const cl: any[] = data.filter((x: any) => x.kind === "license_claim" && x.owner);
  if (cl.length) {
    const own = cl.map((x) => x.owner).join(",");
    const [claims, prof] = await Promise.all([
      sb(`license_claims?user_id=in.(${own})&status=eq.pending&select=user_id,lic,photo,sent_at,sends`).then((r) => r.json()).catch(() => []),
      sb(`accounts?user_id=in.(${own})&select=user_id,full_name,phone,email,email_verified_at`).then((r) => r.json()).catch(() => []),
    ]);
    const C = Array.isArray(claims) ? claims : [], lics = [...new Set(C.map((c) => String(c.lic)).filter((l) => /^\d+$/.test(l)))];
    const [state, others] = lics.length ? await Promise.all([
      sb(`ca_licenses?lic=in.(${lics.join(",")})&select=lic,name,dba,city,phone,status,expires,classes`).then((r) => r.json()).catch(() => []),
      sb(`license_claims?lic=in.(${lics.join(",")})&status=in.(pending,approved)&select=lic,user_id`).then((r) => r.json()).catch(() => []),
    ]) : [[], []];
    await Promise.all(cl.map(async (x) => {
      const c = C.find((k) => k.user_id === x.owner); if (!c) return;
      const l = (Array.isArray(state) ? state : []).find((k: { lic: string }) => String(k.lic) === String(c.lic)) ?? {}, a = (Array.isArray(prof) ? prof : []).find((k: { user_id: string }) => k.user_id === x.owner) ?? {};
      const s = c.photo ? await fetch(`${SB_URL}/storage/v1/object/sign/license-photos/${c.photo}`, { method: "POST", headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: 600 }) }).then((r) => r.json()).catch(() => ({})) : {};
      x.claim = { lic: c.lic, sends: c.sends, photo: s?.signedURL ? `${SB_URL}/storage/v1${s.signedURL}` : "", state: { name: l.name ?? "", dba: l.dba ?? "", city: l.city ?? "", phone: l.phone ?? "", status: l.status ?? "", expires: l.expires ?? "", classes: l.classes ?? [] },
        typed: { name: a.full_name ?? "", phone: a.phone ?? "", email: a.email ?? "", email_ok: !!a.email_verified_at }, others: (Array.isArray(others) ? others : []).filter((k: { lic: string; user_id: string }) => String(k.lic) === String(c.lic) && k.user_id !== x.owner).length };
    }));
  }
  // homeowner quote requests go first: someone is waiting on a call back
  const qr = await (await sb("market_quote_requests?status=eq.open&select=id,at,name,phone,email,zip,job,details,about_lic&order=at.desc&limit=100")).json();
  // deno-lint-ignore no-explicit-any
  const quotes = (Array.isArray(qr) ? qr : []).map((x: any) => ({
    id: `q:${x.id}`, kind: "quote_request", created_at: x.at, email: x.email ?? "", phone: x.phone ?? "", business: `${x.name ?? ""} · ${x.zip ?? ""}`, plan: "", priority: false,
    subject: `Quotes: ${x.job ?? ""}`,
    body: [`${x.job ?? ""} · ZIP ${x.zip ?? ""}`, x.details ? String(x.details) : "", x.about_lic ? `Came from the check on license #${x.about_lic}` : ""].filter(Boolean).join("\n"),
  }));
  return json({ ok: true, data: [...quotes, ...data] });
});
