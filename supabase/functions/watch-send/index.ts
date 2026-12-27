// watch-send: the emails behind "Get alerts" on a contractor report.
//
// pg_cron calls this once a day with x-cron-key (ai_config.cron_key): POST {}
// It asks the database which alerts no longer match the record they were saved against
// (public.market_watch_due), emails each homeowner what changed, and stores the new snapshot
// (public.market_watch_mark) so the same change is never sent twice. A change with nothing a
// homeowner would care about (a renewal date moving forward) is stored without an email.
// Nothing here can be called from the website: without the cron key it answers 403.
//
// Secrets: RESEND_API_KEY (already set for invoices and reminders). Without it nothing is sent
// and nothing is marked, so the alerts go out once a mailer is there.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const SITE = "https://builderpro-os.com";
const FROM = "BuilderPro alerts <updates@builderpro-os.com>";
const MAX_EMAILS = 150;

type Row = Record<string, unknown>;
const H = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const e = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const day = (s: unknown) => { const d = new Date(String(s ?? "").slice(0, 10) + "T12:00:00Z"); return isNaN(+d) ? "" : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }); };
const title = (s: unknown) => String(s ?? "").toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Llc|Inc|Hvac)\b/g, (m) => m.toUpperCase());

async function rpc(fn: string, body: Row): Promise<unknown> {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: H, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${fn} ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

/* what changed, in the words the report uses. An empty list means nothing worth an email. */
export function changes(was: Row, now: Row): string[] {
  const out: string[] = [];
  const st = (x: Row) => String(x.status ?? "");
  const off = (x: Row) => st(x) !== "" && st(x) !== "CLEAR";
  if (st(now) === "REVOKED" && st(was) !== "REVOKED") out.push("The state board now lists the license as revoked.");
  else if (off(now) && !off(was)) out.push("The state's file now shows the license as suspended.");
  else if (!off(now) && off(was)) out.push("The license shows as active again.");
  else if (off(now) && off(was) && st(now) !== st(was)) out.push("The reason for the suspension on the state's file has changed.");
  const today = new Date().toISOString().slice(0, 10);
  const exN = String(now.expires ?? ""), exW = String(was.expires ?? "");
  if (now.expired && !was.expired) out.push(`The license shows as expired on ${day(exN)}.`);
  else if (was.expired && !now.expired && exN > exW) out.push(`The license has been renewed through ${day(exN)}.`);
  if (now.wc !== was.wc) {
    if (now.wc === "none") out.push("The state's file no longer shows current workers' comp coverage.");
    else if (now.wc === "exempt") out.push("They now tell the state they have no employees, so no workers' comp is on file.");
    else if (now.wc === "insured") out.push("Workers' comp insurance is now on file with the state.");
  }
  if (now.bond !== was.bond && typeof now.bond === "boolean") out.push(now.bond ? "A contractor bond is on file again." : "The state's file no longer lists a contractor bond.");
  if (now.pend_susp && now.pend_susp !== was.pend_susp && String(now.pend_susp) >= today) out.push(`The state shows a suspension pending on ${day(now.pend_susp)} unless what's outstanding is fixed first.`);
  if (now.revoked && now.revoked !== was.revoked && st(now) !== "REVOKED") out.push(`The state board listed the license as revoked effective ${day(now.revoked)}.`);
  if (now.debar && now.debar !== was.debar) out.push("The state Labor Commissioner has barred the company from public works jobs.");
  return out;
}

function html(name: string, lic: string, list: string[], token: string): string {
  const F = "font-family:Arial,Helvetica,sans-serif;";
  const link = `${SITE}/?id=ca:${encodeURIComponent(lic)}&rep=1&utm_source=alert`;
  const stop = `${SITE}/?unwatch=${encodeURIComponent(token)}`;
  return `<!doctype html><html><body style="margin:0;padding:0;background:#EEF1F6">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#EEF1F6"><tr><td align="center" style="padding:24px 12px">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid #e1e6ee;border-radius:14px">`
    + `<tr><td style="padding:24px 28px 4px;${F}font-size:18px;font-weight:bold;color:#1F2125">Builder<span style="color:#0B8E69">Pro</span></td></tr>`
    + `<tr><td style="padding:10px 28px 4px;${F}font-size:15px;line-height:1.55;color:#1F2125">The public record for <b>${e(name)}</b> (license #${e(lic)}) has changed since you asked for alerts:</td></tr>`
    + `<tr><td style="padding:4px 28px 4px;${F}font-size:15px;line-height:1.6;color:#1F2125"><ul style="margin:8px 0;padding-left:20px">${list.map((x) => `<li>${e(x)}</li>`).join("")}</ul></td></tr>`
    + `<tr><td style="padding:10px 28px 8px"><a href="${e(link)}" style="display:inline-block;background:#0B8E69;color:#ffffff;${F}font-size:15px;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:999px">See the full report</a></td></tr>`
    + `<tr><td style="padding:8px 28px 6px;${F}font-size:13px;line-height:1.5;color:#6E7380">This comes from the state's public records as we last loaded them. Records can change quickly, so check today's status on the state license board's site before you act on it.</td></tr>`
    + `<tr><td style="padding:6px 28px 24px;${F}font-size:12px;line-height:1.5;color:#6E7380">You asked for these alerts on builderpro-os.com. <a href="${e(stop)}" style="color:#0B8E69">Stop these alerts</a></td></tr>`
    + `</table></td></tr></table></body></html>`;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false }, 405);
  try {
    const c = await fetch(`${SB_URL}/rest/v1/ai_config?key=eq.cron_key&select=value`, { headers: H });
    const key = (c.ok ? (await c.json())[0]?.value : "") ?? "";
    if (!key || req.headers.get("x-cron-key") !== key) return json({ ok: false }, 403);
    if (!RESEND_KEY) return json({ ok: true, sent: 0, note: "no_mailer" });
    const due = (await rpc("market_watch_due", { p_limit: 400 }) as Row[]) ?? [];
    let sent = 0, quiet = 0, failed = 0;
    for (const w of due) {
      const was = (w.was ?? {}) as Row, now = (w.now_is ?? {}) as Row;
      const list = changes(was, now);
      if (!list.length) { await rpc("market_watch_mark", { p_id: w.id, p_snap: now, p_sent: false }); quiet++; continue; }
      if (sent >= MAX_EMAILS) break;
      const name = title(now.name || was.name || "A contractor you're watching");
      const stop = `${SITE}/?unwatch=${encodeURIComponent(String(w.token))}`;
      const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: FROM, to: [String(w.email)], subject: `A change on ${name}'s public record`.slice(0, 150),
          html: html(name, String(w.lic), list, String(w.token)), headers: { "List-Unsubscribe": `<${stop}>` } }),
        signal: AbortSignal.timeout(10000) }).catch(() => null);
      if (r && r.ok) { await rpc("market_watch_mark", { p_id: w.id, p_snap: now, p_sent: true }); sent++; }
      else failed++;
    }
    return json({ ok: true, due: due.length, sent, quiet, failed });
  } catch (err) {
    return json({ ok: false, error: String(err).slice(0, 200) }, 500);
  }
});
