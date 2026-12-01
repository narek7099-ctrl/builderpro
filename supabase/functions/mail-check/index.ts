// mail-check — read-only: is BuilderPro's sending domain verified in Resend? (2026-12-01)
//
//   POST { op:"test" }     -> one email to delivered@resend.dev (Resend's test inbox): does the domain send?
//   POST { op:"domains" }  (x-cron-key = ai_config.cron_key, or a Command Center admin)
//     -> { ok, domains:[{ name, status, region, records:[{ record, name, type, value, priority, status }] }] }
//
// Lists the domains on BuilderPro's Resend account and the DNS records each one
// needs, with Resend's own verified / not verified for every record. Sends nothing.
// Deploy with JWT verification off; the checks are here.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const RESEND = Deno.env.get("RESEND_API_KEY") ?? "";
const ADMIN_EMAILS = (Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-key", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function allowed(req: Request): Promise<boolean> {
  const key = req.headers.get("x-cron-key") || "";
  if (key) {
    const r = await fetch(`${SB_URL}/rest/v1/ai_config?key=eq.cron_key&select=value`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
    const v = r.ok ? (await r.json())?.[0]?.value : "";
    if (v && key === v) return true;
  }
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || !ADMIN_EMAILS.length) return false;
  const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: SB_ANON || SB_SERVICE } });
  if (!u.ok) return false;
  return ADMIN_EMAILS.includes(String((await u.json())?.email ?? "").toLowerCase());
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!(await allowed(req))) return json({ ok: false, error: "not authorized" }, 403);
  /* names only (never values) of secrets that look like an email service's, to spot a key saved under another name */
  const names = Object.keys(Deno.env.toObject()).filter((k) => /RESEND|MAIL|SMTP|SENDGRID|POSTMARK/i.test(k)).sort();
  if (!RESEND) return json({ ok: false, error: "RESEND_API_KEY is not set", secret_names: names });
  const h = { Authorization: `Bearer ${RESEND}` };
  /* { op:"test" }: one email to Resend's own test inbox (delivered@resend.dev, no real person, free).
     Resend refuses it when the sending domain isn't verified, so this proves the domain works. */
  let b: Record<string, unknown> = {}; try { b = await req.json(); } catch { /* none */ }
  if (b.op === "test") {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { ...h, "Content-Type": "application/json" },
      body: JSON.stringify({ from: "BuilderPro Check <updates@builderpro-os.com>", to: ["delivered@resend.dev"], subject: "BuilderPro sending check", text: "Sending check." }) });
    const t = await r.json().catch(() => ({}));
    return json({ ok: r.ok, status: r.status, id: (t as Record<string, unknown>)?.id ?? "", error: r.ok ? "" : String((t as Record<string, unknown>)?.message ?? "") });
  }
  const list = await fetch("https://api.resend.com/domains", { headers: h });
  const d = await list.json().catch(() => ({}));
  if (!list.ok) return json({ ok: false, error: `resend ${list.status}: ${String(d?.message ?? "").slice(0, 160)}` });
  const out = [];
  for (const dom of (d?.data ?? []).slice(0, 10)) {
    const one = await fetch(`https://api.resend.com/domains/${dom.id}`, { headers: h });
    const x = one.ok ? await one.json() : {};
    out.push({ name: dom.name, status: dom.status, region: dom.region, created_at: dom.created_at,
      records: (x?.records ?? []).map((r: Record<string, unknown>) => ({ record: r.record, name: r.name, type: r.type, value: r.value, priority: r.priority, status: r.status })) });
  }
  return json({ ok: true, domains: out });
});
