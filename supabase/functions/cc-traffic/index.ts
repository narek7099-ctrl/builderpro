// cc-traffic: the website's traffic and conversions for the Command Center (an ADMIN_EMAILS login).
//   { op: "stats", days?: 1..365 }  -> { ok, data: public.market_stats(days) }
//      visitors, visits, every kind of event (searches, profile views, phone taps, quote requests...),
//      the funnel (visit -> searched or looked -> opened a pro -> called or asked for a quote), by day,
//      top searches, places, searches with no results, sources, devices, city pages and the pros people chose.
// The events come from builderpro-os.com through the market_track RPC (supabase/migrations/20261212000000_market_events.sql).
// Deploy: --no-verify-jwt (the admin check is below)
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "", SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ADMINS = (Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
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
  const days = Math.min(365, Math.max(1, Math.round(Number(b.days) || 30)));
  const r = await fetch(`${SB_URL}/rest/v1/rpc/market_stats`, {
    method: "POST", body: JSON.stringify({ days }),
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" },
  });
  if (!r.ok) return json({ ok: false, error: "Couldn't read the website numbers." }, 502);
  return json({ ok: true, data: await r.json() });
});
