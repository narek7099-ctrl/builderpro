// status-check: is BuilderPro up right now? (owner, 2026-12-06: "add an app activity tracker to see
// if anything goes down"). Runs every 5 minutes (cron bp-status-check) and saves one row in
// status_checks; the Command Center's Status page draws the last 24 hours and 7 days from them.
// Spends nothing: it loads the app page, asks Supabase's sign-in service if it's healthy, reads one
// row, pings key functions with OPTIONS (they answer before doing any work) and reads the
// scheduler's history and the app-error log.
//   cron POST (x-cron-key)   run the checks, save a row, tell the admins when a part goes down
//                            (twice in a row, so one slow answer doesn't wake anyone) or comes back
//   { op: "status" } (admin) the last 24 hours of checks, 7-day uptime, and today's activity
//   { op: "run" }    (admin) check now, save and return it
// Deploy: --no-verify-jwt (cron key or the admin check below)
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "", SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const ADMINS = (Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
const SITE = "https://builderpro-os.com";
const sb = (p: string, i: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${p}`, { ...i, headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", ...(i.headers ?? {}) } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const cfg = async (k: string) => String((await (await sb(`ai_config?key=eq.${k}&select=value`)).json())?.[0]?.value ?? "");
async function admin(req: Request) {
  const tok = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!tok || !ADMINS.length) return false;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${tok}`, apikey: SB_ANON } });
  return r.ok && ADMINS.includes(String((await r.json())?.email ?? "").toLowerCase());
}

// the parts of BuilderPro a contractor would notice first, in plain words
const FUNCS: Record<string, string> = {
  "lead-in": "New leads", "book-public": "Booking pages", "stripe-pay": "Card payments", "customer-portal": "Customer project pages",
  "account-signup": "Sign-ups", "lisa": "Lisa (AI receptionist)", "inbox": "Texts and inbox", "push-send": "Phone notifications",
};
type Comp = { k: string; label: string; ok: boolean; ms: number; note?: string; warn?: boolean };
const every = (s: string) => { const f = s.trim().split(/\s+/); if (f[4] && f[4] !== "*") return 10080; if (f[2] && f[2] !== "*") return 44640; const m = s.match(/^\*\/(\d+) /) ?? s.match(/^\d+-\d+\/(\d+) /); return m ? Number(m[1]) : s === "* * * * *" ? 1 : /^\d+ \* \* \* \*$/.test(s) ? 60 : 1440; };   // weekly and monthly jobs get their own gap
const late = (gap: number) => gap >= 1440 ? gap + 120 : gap * 3 + 10;   // a daily or slower job 2 hours past due; a frequent one 3 runs missed

async function timed(label: string, k: string, fn: () => Promise<string>): Promise<Comp> {
  const t0 = Date.now();
  try { const bad = await fn(); return { k, label, ok: !bad, ms: Date.now() - t0, ...(bad ? { note: bad } : {}) }; }
  catch (e) { return { k, label, ok: false, ms: Date.now() - t0, note: String((e as Error)?.message ?? e).slice(0, 120) }; }
}
async function check(): Promise<Comp[]> {
  const out: Comp[] = await Promise.all([
    timed("Website and app", "site", async () => { const r = await fetch(`${SITE}/app.html`, { signal: AbortSignal.timeout(15000), redirect: "follow" }); const t = await r.text(); return r.ok && /BuilderPro/.test(t) ? "" : `answered ${r.status}`; }),
    timed("Sign-in", "auth", async () => { const r = await fetch(`${SB_URL}/auth/v1/health`, { headers: { apikey: SB_ANON }, signal: AbortSignal.timeout(10000) }); await r.body?.cancel(); return r.ok ? "" : `answered ${r.status}`; }),
    timed("Database", "db", async () => { const r = await sb("accounts?select=user_id&limit=1", { signal: AbortSignal.timeout(10000) }); await r.body?.cancel(); return r.ok ? "" : `answered ${r.status}`; }),
    ...Object.entries(FUNCS).map(([f, label]) => timed(label, "fn:" + f, async () => {
      const r = await fetch(`${SB_URL}/functions/v1/${f}`, { method: "OPTIONS", signal: AbortSignal.timeout(12000) }); await r.body?.cancel();
      return r.status === 404 ? "missing" : r.status >= 500 ? `crashing (error ${r.status})` : "";
    })),
  ]);
  // scheduled jobs: every active one ran recently (texts, automations, calendar sync...)
  out.push(await timed("Scheduled jobs", "jobs", async () => {
    const db = await (await sb("rpc/bp_health_db", { method: "POST", body: "{}" })).json();
    const lateJobs = (db?.jobs ?? []).filter((j: { active: boolean; last: string; schedule: string }) => j.active && j.last && Date.now() - Date.parse(j.last) > late(every(j.schedule)) * 6e4)
      .map((j: { name: string }) => j.name);
    return lateJobs.length ? `${lateJobs.length} late: ${lateJobs.slice(0, 3).join(", ")}` : "";
  }));
  // AI (Claude): Lisa and the AI team note each answer and each failure (ai_config ai_last_ok / ai_last_error).
  // Checking costs nothing: no AI call is made here. Down when the newest note is a failure from the last day.
  out.push(await timed("AI (Claude)", "ai", async () => {
    const r = await (await sb("ai_config?key=in.(ai_last_ok,ai_last_error)&select=key,value")).json().catch(() => []);
    const v = (k: string) => (Array.isArray(r) ? r : []).find((x: { key: string }) => x.key === k)?.value ?? "";
    let err: { at?: string; msg?: string } = {}; try { err = JSON.parse(v("ai_last_error") || "{}"); } catch { /* none */ }
    const errAt = Date.parse(err.at ?? "") || 0, okAt = Date.parse(v("ai_last_ok")) || 0;
    if (!errAt || errAt < okAt || Date.now() - errAt > 864e5) return "";
    const m = String(err.msg ?? "");
    return /credit balance/i.test(m) ? "out of credit: add credit in the Anthropic console (Plans & Billing)"
      : /api[-_ ]?key|authentication|401/i.test(m) ? "the Anthropic key isn't working"
      : /overloaded|529|rate/i.test(m) ? "Claude was busy on the last try" : "the last AI answer failed: " + m.slice(0, 80);
  }));
  // app errors in the last 15 minutes: lots of new ones means something broke for people
  const errs = await timed("App errors", "errors", async () => {
    const rows = await (await sb(`client_errors?last_at=gt.${new Date(Date.now() - 15 * 6e4).toISOString()}&select=count,first_at`)).json();
    const n = (Array.isArray(rows) ? rows : []).reduce((a: number, x: { count: number }) => a + (Number(x.count) || 1), 0);
    const fresh = (Array.isArray(rows) ? rows : []).filter((x: { first_at: string }) => Date.now() - Date.parse(x.first_at) < 15 * 6e4).length;
    return fresh >= 5 || n >= 60 ? `${fresh} new kinds of error, ${n} in all, in the last 15 minutes` : "";
  });
  out.push({ ...errs, warn: !errs.ok, ok: true });   /* errors are a warning, never "down" */
  return out;
}

// a bell notification (and a phone push once the app has its keys) for each Command Center admin
async function alertAdmins(title: string, body: string, dedupe: string) {
  const u = await (await fetch(`${SB_URL}/auth/v1/admin/users?per_page=1000`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } })).json().catch(() => ({}));
  const ids = (u?.users ?? []).filter((x: { email?: string }) => ADMINS.includes(String(x.email ?? "").toLowerCase())).map((x: { id: string }) => x.id);
  for (const id of ids) {
    const had = await (await sb(`notifications?user_id=eq.${id}&dedupe=eq.${encodeURIComponent(dedupe)}&select=id`)).json().catch(() => []);
    if (Array.isArray(had) && had.length) continue;
    await sb("notifications", { method: "POST", body: JSON.stringify({ owner: id, user_id: id, kind: "system_health", title, body, link: "command", priority: "high", dedupe }) });
  }
}
async function runAndSave(alert: boolean) {
  const comps = await check(), ok = comps.every((c) => c.ok);
  const prev = await (await sb("status_checks?select=at,comps&order=at.desc&limit=2")).json().catch(() => []);
  await sb("status_checks", { method: "POST", body: JSON.stringify({ ok, comps }) });
  if (alert && Array.isArray(prev)) {
    const was = (row: { comps?: Comp[] } | undefined, k: string) => row?.comps?.find((c) => c.k === k)?.ok;
    const day = new Date().toISOString().slice(0, 13);
    for (const c of comps) {
      // down twice in a row, and it was up the time before: it just went down
      if (!c.ok && was(prev[0], c.k) === false && was(prev[1], c.k) !== false)
        await alertAdmins(`BuilderPro: ${c.label} is down`, `${c.label} hasn't worked for the last 10 minutes${c.note ? " (" + c.note + ")" : ""}. Open the Command Center, Status.`, `status-down-${c.k}-${day}`);
      // up now after two or more downs: it's back
      if (c.ok && was(prev[0], c.k) === false && was(prev[1], c.k) === false)
        await alertAdmins(`BuilderPro: ${c.label} is working again`, `${c.label} is answering normally again.`, `status-up-${c.k}-${day}`);
    }
  }
  return { at: new Date().toISOString(), ok, comps };
}

async function status() {
  const since = (h: number) => new Date(Date.now() - h * 36e5).toISOString();
  const [day, week] = await Promise.all([
    sb(`status_checks?at=gt.${since(24)}&select=at,ok,comps&order=at.asc&limit=400`).then((r) => r.json()).catch(() => []),
    sb(`status_checks?at=gt.${since(24 * 7)}&select=at,comps&order=at.asc&limit=2100`).then((r) => r.json()).catch(() => []),
  ]);
  // uptime over 7 days, per part
  const up: Record<string, { n: number; ok: number }> = {};
  for (const row of Array.isArray(week) ? week : []) for (const c of row.comps ?? []) { const u = up[c.k] ??= { n: 0, ok: 0 }; u.n++; if (c.ok) u.ok++; }
  // today's activity: who's using it, what came in, what broke
  const cnt = async (p: string) => { const r = await sb(p, { method: "HEAD", headers: { Prefer: "count=exact" } }); return Number((r.headers.get("content-range") ?? "").split("/")[1]) || 0; };
  const [now15, today, signups, leads, emails, errRows] = await Promise.all([
    cnt(`accounts?last_seen_at=gt.${since(0.25)}&select=user_id`), cnt(`accounts?last_seen_at=gt.${since(24)}&select=user_id`),
    cnt(`accounts?created_at=gt.${since(24)}&select=user_id`), cnt(`lead_log?created_at=gt.${since(24)}&select=id`),
    cnt(`email_log?created_at=gt.${since(24)}&select=id`),
    sb(`client_errors?last_at=gt.${since(24)}&select=message,area,view,count,last_at,status&order=last_at.desc&limit=8`).then((r) => r.json()).catch(() => []),
  ]);
  const errs = Array.isArray(errRows) ? errRows : [];
  return {
    checks: (Array.isArray(day) ? day : []).map((r: { at: string; ok: boolean; comps: Comp[] }) => ({ at: r.at, ok: r.ok, c: (r.comps ?? []).map((x) => [x.k, x.ok ? (x.warn ? 2 : 1) : 0, x.ms]) })),
    latest: Array.isArray(day) && day.length ? day[day.length - 1] : null,
    uptime: Object.fromEntries(Object.entries(up).map(([k, u]) => [k, u.n ? Math.round((u.ok / u.n) * 10000) / 100 : null])),
    activity: { now: now15, today, signups, leads, emails, errors: errs.reduce((a: number, x: { count: number }) => a + (Number(x.count) || 1), 0), recent: errs },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const key = req.headers.get("x-cron-key");
  if (key) {
    const c = await cfg("cron_key");
    if (!c || key !== c) return new Response("no", { status: 403 });
    return json({ ok: true, result: await runAndSave(true) });
  }
  if (!(await admin(req))) return json({ ok: false, error: "not authorized" }, 403);
  const b = await req.json().catch(() => ({}));
  if (b.op === "run") return json({ ok: true, data: await runAndSave(false), status: await status() });
  return json({ ok: true, status: await status() });
});
