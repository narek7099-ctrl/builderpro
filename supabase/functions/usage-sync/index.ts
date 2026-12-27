// usage-sync: each contractor's Lisa call minutes this month against their plan. The minutes themselves are
// counted by the phone side (inbox) as calls end, in usage_month.lisa_minutes, and that's also where calls stop
// at the limit. This only keeps the plan's number beside them and tells people. pg_cron runs it hourly.
//   - 80% of the plan's minutes: a notice in their portal (warned80)
//   - the plan's limit (plan_limits): capped_at is set once, the contractor gets a bell notice and the owner a
//     "minutes_capped" request in the Command Center
// { op: "usage" } (an ADMIN_EMAILS login): this month's minutes per account.
// Deploy: --no-verify-jwt (cron key or the admin check below)
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "", SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const sb = (p: string, i: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${p}`, { ...i, headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", ...(i.headers ?? {}) } });
const cfg = async (k: string) => String((await (await sb(`ai_config?key=eq.${k}&select=value`)).json())?.[0]?.value ?? "");
const ADMINS = (Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
async function admin(req: Request) {
  const tok = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!tok || !ADMINS.length) return false;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${tok}`, apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "" } });
  return r.ok && ADMINS.includes(String((await r.json())?.email ?? "").toLowerCase());
}
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const rows = async (p: string): Promise<Row[]> => { const r = await sb(p); const d = r.ok ? await r.json().catch(() => []) : []; return Array.isArray(d) ? d : []; };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const month = new Date().toISOString().slice(0, 7), c = await cfg("cron_key");
  if (!c || req.headers.get("x-cron-key") !== c) {
    if (!(await admin(req))) return json({ ok: false, error: "not authorized" }, 403);
    const data = await rows(`usage_month?month=eq.${month}&select=user_id,lisa_minutes,texts,included,capped_at,updated_at`);
    return json({ ok: true, data: data.map((u) => ({ ...u, minutes: Math.ceil(Number(u.lisa_minutes) || 0) })) });
  }
  const used = await rows(`usage_month?month=eq.${month}&lisa_minutes=gt.0&select=user_id,minutes,included,lisa_minutes,warned80,capped_at`);
  if (!used.length) return json({ ok: true, checked: 0 });
  const [accts, lims] = await Promise.all([rows(`accounts?user_id=in.(${used.map((u) => u.user_id).join(",")})&select=user_id,email,business,plan,status,kind`), rows("plan_limits?select=plan,call_minutes")]);
  const notify = (b: Row) => sb("rpc/bp_notify", { method: "POST", body: JSON.stringify(b) }).catch(() => null);
  for (const u of used) {
    const a = accts.find((x) => x.user_id === u.user_id); if (!a) continue;
    const included = Number(lims.find((l) => l.plan === (a.status === "trial" || a.status === "checkout" ? "trial" : a.plan))?.call_minutes ?? 0), min = Math.ceil(Number(u.lisa_minutes) || 0);
    const warn = included > 0 && min >= included * 0.8, full = included > 0 && min >= included;
    if (min === Number(u.minutes) && included === Number(u.included) && warn === !!u.warned80 && full === !!u.capped_at) continue;
    await sb(`usage_month?user_id=eq.${u.user_id}&month=eq.${month}`, { method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ minutes: min, included, warned80: !!u.warned80 || warn, ...(full && !u.capped_at ? { capped_at: new Date().toISOString() } : {}) }) });
    if (!full || u.capped_at) continue;
    await notify({ p_owner: u.user_id, p_kind: "plan_limit", p_title: "Lisa's call minutes are used up for this month",
      p_body: `Lisa has answered ${min} minutes of calls, your plan's limit of ${included}. Calls will ring through to you instead. It resets on the 1st, or upgrade your plan for more minutes.`,
      p_link: "settings:plan", p_priority: "high", p_dedupe: "mincap:" + month, p_audience: "office" });
    if (a.kind === "customer") await sb("support_requests", { method: "POST", body: JSON.stringify({ owner: u.user_id, email: a.email, kind: "minutes_capped",
      subject: `Call-minute limit reached: ${a.business || a.email} (${min}/${included} min)`, body: `They used every call minute on their plan for ${month}. Calls ring through to them until the 1st. A good moment to offer the next plan.` }) }).catch(() => {});
  }
  return json({ ok: true, checked: used.length });
});
