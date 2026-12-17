// cc-requests: client requests for the Command Center (an ADMIN_EMAILS login).
//   { op: "list" }        open requests (cancellations, website add-ons, phone numbers,
//                         failed setups...), Enterprise clients first (priority support)
//                         plus homeowner quote requests from the website (kind quote_request, id "q:<uuid>",
//                         table market_quote_requests): the owner phones contractors by hand
//   { op: "done", id }    mark one handled
//   { op: "listing", id, action: "restore"|"hide" }   a Find a Pro report (kind listing_report):
//                         put the reported listing back, or keep it hidden; either way the report is handled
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
  const rows = await (await sb("support_requests?status=eq.open&select=id,owner,email,kind,subject,body,created_at&order=created_at.desc&limit=100")).json();
  const ids = [...new Set((Array.isArray(rows) ? rows : []).map((x: { owner: string }) => x.owner).filter(Boolean))];
  const accts = ids.length ? await (await sb(`accounts?user_id=in.(${ids.join(",")})&select=user_id,business,plan,status`)).json() : [];
  const by = new Map((Array.isArray(accts) ? accts : []).map((a: { user_id: string }) => [a.user_id, a]));
  // deno-lint-ignore no-explicit-any
  const data = (Array.isArray(rows) ? rows : []).map((x: any) => { const a: any = by.get(x.owner) ?? {}; return { ...x, business: a.business ?? "", plan: a.plan ?? "", priority: a.plan === "enterprise" }; })
    .sort((p, q) => Number(q.priority) - Number(p.priority));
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
