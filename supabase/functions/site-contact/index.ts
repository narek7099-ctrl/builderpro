// site-contact: the form on the "coming soon" homepage (site/coming-soon.html).
//
//   POST { name, phone, email, company?, message, hp, t }  (text/plain or JSON)
//     -> { ok: true }
//
// Saves the message to support_requests (kind "website"), which the Command
// Center (command.html) lists for the BuilderPro team. No texts, emails or AI
// calls go out from here.
//
// Spam guards: a hidden "hp" field real people leave empty, "t" = ms the page
// was open (bots post instantly), field length caps, and a per-IP limit.
// Public: deploy with --no-verify-jwt (visitors have no login).

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, max);

const hits = new Map<string, { n: number; at: number }>();
function allow(ip: string): boolean {
  const now = Date.now(), h = hits.get(ip);
  if (!h || now - h.at > 3600_000) { hits.set(ip, { n: 1, at: now }); return true; }
  h.n += 1; return h.n <= 5;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  let b: Record<string, unknown> = {};
  try { const raw = await req.text(); if (raw.length > 20_000) return json({ ok: false, error: "too large" }, 413); b = JSON.parse(raw); }
  catch { return json({ ok: false, error: "bad request" }, 400); }

  // a bot filled the hidden field or posted before a person could type: say ok, keep nothing
  if (clean(b.hp, 200) || Number(b.t ?? 0) < 2500) return json({ ok: true });

  const name = clean(b.name, 120), phone = clean(b.phone, 40), email = clean(b.email, 160).toLowerCase();
  const company = clean(b.company, 160), message = clean(b.message, 4000);
  if (!name) return json({ ok: false, error: "Please add your name." }, 400);
  const okEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email), okPhone = phone.replace(/\D/g, "").length >= 10;
  if (!okEmail && !okPhone) return json({ ok: false, error: "Please add a phone number or an email so we can reach you." }, 400);

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "?";
  if (!allow(ip)) return json({ ok: false, error: "Thanks, we already have your message. We'll be in touch soon." }, 429);

  const body = [
    "From the coming-soon page on builderpro-os.com",
    "Name: " + name,
    company ? "Company: " + company : "",
    phone ? "Phone: " + phone : "",
    email ? "Email: " + email : "",
    "",
    message || "(no message)",
  ].filter((x) => x !== "").join("\n");
  const r = await fetch(`${SB_URL}/rest/v1/support_requests`, {
    method: "POST",
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ kind: "website", email: okEmail ? email : null, subject: "Website contact: " + name + (company ? " (" + company + ")" : ""), body }),
  });
  if (!r.ok) { console.error("site-contact insert failed", r.status, (await r.text()).slice(0, 200)); return json({ ok: false, error: "Something went wrong. Please call or text 818-453-1111." }, 500); }
  return json({ ok: true });
});
