// automations-report — the Command Center's Automations tab (2026-12-01).
//
//   POST { op:"report" } -> { ok, runs, switches, accounts, cron, last, pending, recent }
//
// Every automation's runs across all accounts, how many accounts turned each on
// or off, and whether the 5-minute timer is running (public.bp_automations_report).
// Only a Command Center admin (ADMIN_EMAILS, the same list functions/command uses).
//
// Deploy with JWT verification off; the admin check is here.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const ADMIN_EMAILS = (Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function admin(req: Request): Promise<string> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || !ADMIN_EMAILS.length) return "";
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: SB_ANON || SB_SERVICE } });
  if (!r.ok) return "";
  const email = String((await r.json())?.email ?? "").toLowerCase();
  return ADMIN_EMAILS.includes(email) ? email : "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!(await admin(req))) return json({ ok: false, error: "not authorized" }, 403);
  let b: Record<string, unknown> = {}; try { b = await req.json(); } catch { /* none */ }
  if (b.op !== "report") return json({ ok: false, error: "unknown op" }, 400);
  const r = await fetch(`${SB_URL}/rest/v1/rpc/bp_automations_report`, { method: "POST",
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" }, body: "{}" });
  if (!r.ok) return json({ ok: false, error: `report ${r.status}` }, 500);
  return json({ ok: true, ...(await r.json()) });
});
