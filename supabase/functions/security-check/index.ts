// security-check: is BuilderPro locked the way it should be? (owner, 2026-12-25: "add a well operating
// security team to our ai team"). It runs every six hours (cron security-check) and on demand from the
// Command Center's Security page, and it costs nothing: it reads counts from public.bp_security_db, tries our
// own doors without a login and expects them shut, and looks for internal files on the website. The three
// security teams (Access, Data Protection, Threat Watch) read what it finds.
//   cron POST (x-cron-key)                run, save a row in security_checks, alert the admins about anything new
//   { op: "status" }  (admin)             the latest result, the last two weeks, and what the owner accepted
//   { op: "run" }     (admin)             run now
//   { op: "accept", id, on } (admin)      "I know, it's fine": the item goes quiet until what it says changes
// It never stores or returns an email, an IP address, a key or a customer's data: names of things and counts only.
// Deploy: --no-verify-jwt (cron key or the admin check below)
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "", SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const ADMINS = (Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
const SITE = (Deno.env.get("SITE_URL") ?? "https://builderpro-os.com").replace(/\/$/, "");
const sb = (p: string, i: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${p}`, { ...i, headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", ...(i.headers ?? {}) } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const cfg = async (k: string) => String((await (await sb(`ai_config?key=eq.${k}&select=value`)).json())?.[0]?.value ?? "");
const cfgSet = (key: string, value: string) => sb("ai_config?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key, value }) });
async function admin(req: Request) {
  const tok = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!tok || !ADMINS.length) return "";
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${tok}`, apikey: SB_ANON } });
  const e = r.ok ? String((await r.json())?.email ?? "").toLowerCase() : "";
  return ADMINS.includes(e) ? e : "";
}

/* What is open on purpose. Anything not on these lists is reported the first time it shows up. */
const OPEN_FNS = ["app_track", "bp_email_proven", "bp_report_error", "market_contractor_report", "market_find_business", "market_license_check", "market_peer_rank",
  "market_quote_request", "market_review_add", "market_review_stats", "market_reviews_for", "market_track", "pilot_seats"];
const OPEN_WRITE = ["roof_checks"], OPEN_READ = ["calculator_pricing", "embed_themes", "plan_limits"], OPEN_BUCKETS = ["client-logos", "mail-attachments", "social"];
/* admin pages: without a login each has to say no */
const ADMIN_FNS = ["command", "cc-accounts", "cc-money", "cc-traffic", "cc-requests", "house", "health-check", "usage-sync"];
/* tables a stranger must get nothing from */
const PRIVATE = ["accounts", "contacts", "ai_config", "invoices", "client_settings", "app_events"];
/* files that must not be on the public website */
const HIDDEN = ["docs/ops/restore-points.md", "supabase/functions/command/index.ts", "CLAUDE.md", "tools/build-home.py", ".git/config"];

type Check = { id: string; team: "access" | "privacy" | "watch"; title: string; status: "ok" | "tip" | "warn" | "bad"; detail: string; fix?: string };
const more = (a: string[]) => a.slice(0, 6).join(", ") + (a.length > 6 ? ` and ${a.length - 6} more` : "");
const s = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

async function check(): Promise<Check[]> {
  const out: Check[] = [];
  const add = (team: Check["team"], id: string, title: string, status: Check["status"], detail: string, fix = "") => out.push({ id, team, title, status, detail, ...(status !== "ok" && fix ? { fix } : {}) });
  const t = (ms = 12000) => AbortSignal.timeout(ms);
  const dbR = await sb("rpc/bp_security_db", { method: "POST", body: JSON.stringify({ p_admins: ADMINS }) });
  // deno-lint-ignore no-explicit-any
  const d: any = dbR.ok ? await dbR.json() : null;
  if (!d) { add("privacy", "db", "Database check", "warn", "The database didn't answer the security check.", "Press Check now. If it keeps failing, ask Claude to look at bp_security_db."); }
  const extra = (a: string[] | undefined, ok: string[]) => (a ?? []).filter((x) => !ok.includes(x));

  /* --- who can get in --- */
  // a call without a login: a shut door answers 401 or 403
  const doors = await Promise.all(ADMIN_FNS.map(async (f) => {
    try { const r = await fetch(`${SB_URL}/functions/v1/${f}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SB_ANON }, body: "{}", signal: t() }); await r.body?.cancel(); return [f, r.status] as const; }
    catch { return [f, 0] as const; }
  }));
  const open = doors.filter(([, c]) => c >= 200 && c < 300).map(([f]) => f), quiet = doors.filter(([, c]) => c === 0 || c === 404 || c >= 500).map(([f]) => f);
  add("access", "doors", "Admin pages refuse strangers", open.length ? "bad" : quiet.length ? "warn" : "ok",
    open.length ? `Answered without a login: ${more(open)}.` : quiet.length ? `Couldn't be tested: ${more(quiet)}.` : `All ${ADMIN_FNS.length} said no to a call without a login.`,
    open.length ? "Tell Claude now: these need their login check back." : "Check System health, then run this again.");
  const timer = await fetch(`${SB_URL}/functions/v1/command?shift=1`, { method: "POST", headers: { "x-cron-key": "not-the-key" }, signal: t() }).then(async (r) => { await r.body?.cancel(); return r.status; }).catch(() => 0);
  add("access", "timers", "Timers need their key", timer === 403 || timer === 401 ? "ok" : timer >= 200 && timer < 300 ? "bad" : "warn", timer === 403 || timer === 401 ? "A made-up key was refused." : timer ? `A made-up key got the answer ${timer}.` : "The timer didn't answer.", "Ask Claude to check the timer key.");
  add("access", "admins", "Admin list", !ADMINS.length ? "bad" : ADMINS.length > 4 ? "warn" : "ok", `${s(ADMINS.length, "email")} can open the Command Center${d ? `, ${d.admins} with a login` : ""}.`, "Keep the ADMIN_EMAILS secret to people who need it.");
  if (d) {
    add("access", "2fa", "Two-step login for admins", d.admins_no_2fa ? "tip" : "ok", d.admins_no_2fa ? "Admin logins use a password only." : "Every admin has it on.", "Use a long password you don't use anywhere else. Ask Claude to add a phone-code step to this login.");
    add("access", "places", "Where admins sign in", d.admin_places > 8 ? "warn" : "ok", `${s(d.admin_places, "network")} in the last 7 days, ${s(d.admin_new, "new sign-in")} today.`, "If that isn't you moving between home, phone and work, change your password.");
    add("access", "fails", "Admin actions that failed", d.admin_fails > 10 ? "warn" : "ok", `${d.admin_fails} in the last day.`, "Open the audit log and see what kept failing.");
    add("access", "demo", "Demo logins", d.demo_open ? "tip" : "ok", d.demo_open ? `${s(d.demo_open, "demo account")} can still sign in.` : "None can sign in.", "Lock the ones you don't show people: Accounts, open the demo, Lock sign-in.");
    add("access", "invites", "Old team invites", d.stale_invites ? "warn" : "ok", d.stale_invites ? `${s(d.stale_invites, "invite")} older than 30 days never accepted.` : "None left open.", "The contractor can remove them under Team.");
  }

  /* --- whose data could be seen --- */
  if (d) {
    add("privacy", "rls", "Every table is locked", d.no_rls.length ? "bad" : "ok", d.no_rls.length ? `No lock on: ${more(d.no_rls)}.` : "Row security is on for every table.", "Tell Claude now: turn row security on for these.");
    const w = extra(d.open_write, OPEN_WRITE), r = extra(d.open_read, OPEN_READ), f = extra(d.anon_fns, OPEN_FNS), b = extra(d.public_buckets, OPEN_BUCKETS);
    add("privacy", "write", "Who can write", w.length ? "bad" : "ok", w.length ? `Anyone can write to: ${more(w)}.` : "Nothing new is open to strangers.", "Ask Claude to limit who can write here.");
    add("privacy", "read", "Who can read", r.length ? "bad" : "ok", r.length ? `Anyone can read: ${more(r)}.` : "Only price lists, themes and plan limits are public.", "Ask Claude to limit who can read these.");
    add("privacy", "fns", "Database functions open to visitors", f.length ? "warn" : "ok", f.length ? `New and open: ${more(f)}.` : `The ${d.anon_fns.length} the website needs, nothing else.`, "If the website doesn't need them, ask Claude to close them.");
    add("privacy", "path", "Database functions are pinned", d.loose_fns.length ? "warn" : "ok", d.loose_fns.length ? `Missing a fixed search path: ${more(d.loose_fns)}.` : "All of them.", "Ask Claude to pin these.");
    add("privacy", "buckets", "Public folders", b.length ? "bad" : "ok", b.length ? `New public folder: ${more(b)}.` : "Only logos, social pictures and email attachments (by their private link).", "Make the folder private unless everyone should see it.");
  }
  // the same call a stranger's browser could make: it has to come back empty
  const seen = (await Promise.all(PRIVATE.map(async (x) => {
    try { const r = await fetch(`${SB_URL}/rest/v1/${x}?select=*&limit=1`, { headers: { apikey: SB_ANON, Authorization: `Bearer ${SB_ANON}` }, signal: t() }); const j = await r.json().catch(() => null); return Array.isArray(j) && j.length ? x : ""; }
    catch { return ""; }
  }))).filter(Boolean);
  add("privacy", "anon", "A stranger reading private tables", seen.length ? "bad" : "ok", seen.length ? `Rows came back from: ${more(seen)}.` : `Tried ${PRIVATE.length} private tables without a login and got nothing.`, "Tell Claude now.");
  const files = (await Promise.all(HIDDEN.map(async (x) => {
    try { const r = await fetch(`${SITE}/${x}?s=${Date.now()}`, { method: "HEAD", redirect: "manual", signal: t() }); await r.body?.cancel(); return r.status === 200 ? x : ""; } catch { return ""; }
  }))).filter(Boolean);
  add("privacy", "files", "Our notes and server code stay off the website", files.length ? "bad" : "ok", files.length ? `Anyone can open: ${more(files)}.` : "None of them open on builderpro-os.com.", "Ask Claude to take them off the website.");
  const repo = await fetch("https://api.github.com/repos/narek7099-ctrl/builderpro", { headers: { "User-Agent": "builderpro-security-check", Accept: "application/vnd.github+json" }, signal: t() }).then(async (r) => { await r.body?.cancel(); return r.status; }).catch(() => 0);
  if (repo === 200 || repo === 404) add("privacy", "repo", "The code is private", repo === 200 ? "warn" : "ok", repo === 200 ? "Anyone can read BuilderPro's code on GitHub." : "GitHub shows it to nobody without access.", "GitHub Pro lets a private repo keep the website running. Upgrade first, then switch the repo to private.");

  /* --- people misusing it --- */
  if (d) {
    const usual = Math.max(1, d.signups_30d / 30);
    add("watch", "signups", "Sign-ups", d.signups_24h > Math.max(8, usual * 6) ? "warn" : "ok", `${d.signups_24h} in the last day, ${d.signups_30d} in 30 days.`, "Look at the newest accounts for made-up names or emails.");
    add("watch", "signfail", "Failed sign-ups", d.signup_fails_24h > 20 ? "warn" : "ok", `${d.signup_fails_24h} of ${d.signup_tries_24h} tries in the last day.`, "A wave of failures is usually a bot. Ask Claude to tighten the sign-up limit.");
    const top = (d.limits_24h ?? [])[0] ?? ["", 0];
    add("watch", "limits", "One connection doing too much", top[1] > 1500 ? "warn" : "ok", top[1] ? `The busiest made ${top[1]} requests in a day.` : "Nothing unusual.", "Ask Claude to lower the limit on that part of the site.");
    add("watch", "bots", "Bots copying the search", d.site_top > 400 ? "warn" : "ok", d.site_top ? `The busiest website visit today did ${d.site_top} things.` : "No visits stood out.", "Real people rarely pass 100. Ask Claude to add a limit if it repeats.");
    add("watch", "reviews", "Reviews", d.reviews_24h > 10 ? "warn" : "ok", `${d.reviews_24h} new in the last day.`, "Read them under Traffic and hide any that look fake.");
    add("watch", "errors", "Errors that look like probing", d.errors_24h > 300 ? "warn" : "ok", `${d.errors_24h} app errors in the last day.`, "Open Errors and see if they come from one place.");
  }
  return out;
}

/* a bell notification for each admin with a BuilderPro login; once per set of findings */
async function alertAdmins(title: string, body: string, dedupe: string) {
  const u = await (await fetch(`${SB_URL}/auth/v1/admin/users?per_page=1000`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } })).json().catch(() => ({}));
  for (const x of (u?.users ?? []) as { id: string; email?: string }[]) {
    if (!ADMINS.includes(String(x.email ?? "").toLowerCase())) continue;
    const had = await (await sb(`notifications?user_id=eq.${x.id}&dedupe=eq.${encodeURIComponent(dedupe)}&select=id`)).json().catch(() => []);
    if (Array.isArray(had) && had.length) continue;
    await sb("notifications", { method: "POST", body: JSON.stringify({ owner: x.id, user_id: x.id, kind: "system_health", title, body, link: "command", priority: "high", dedupe }) });
  }
}
const accepted = async (): Promise<Record<string, string>> => { try { return JSON.parse((await cfg("security_accepted")) || "{}"); } catch { return {}; } };
const withAccepted = (c: Check[], a: Record<string, string>) => c.map((x) => x.status !== "ok" && a[x.id] && a[x.id] === x.detail ? { ...x, status: "accepted" } : x);
const needs = (c: { status: string }[]) => c.filter((x) => x.status === "warn" || x.status === "bad");

async function runAndSave(source: string) {
  const prev = (await (await sb("security_checks?select=checks&order=at.desc&limit=1")).json().catch(() => []))?.[0]?.checks as Check[] | undefined;
  const raw = await check(), acc = await accepted(), now = withAccepted(raw, acc), open = needs(now) as Check[];
  await sb("security_checks", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ ok: !open.length, checks: raw, source }) });
  if (source === "timer") {
    const before = new Set((prev ?? []).filter((x) => x.status === "warn" || x.status === "bad").map((x) => x.id + x.status));
    const fresh = open.filter((x) => !before.has(x.id + x.status));
    if (fresh.length) await alertAdmins(`Security: ${fresh[0].title}${fresh.length > 1 ? ` and ${fresh.length - 1} more` : ""}`, `${fresh[0].detail} Open the Command Center, Security, to see what to do.`, `sec-${new Date().toISOString().slice(0, 10)}-${fresh.map((x) => x.id).join(".")}`);
  }
  return { at: new Date().toISOString(), checks: now };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const key = req.headers.get("x-cron-key");
  if (key) {
    const c = await cfg("cron_key");
    if (!c || key !== c) return json({ ok: false }, 403);
    const r = await runAndSave("timer");
    return json({ ok: true, open: needs(r.checks).length });
  }
  const who = await admin(req);
  if (!who) return json({ ok: false, error: "not authorized" }, 403);
  const b = await req.json().catch(() => ({}));
  if (b.op === "run") return json({ ok: true, data: await runAndSave("manual") });
  const rows = await (await sb(`security_checks?at=gt.${new Date(Date.now() - 14 * 864e5).toISOString()}&select=at,ok,checks&order=at.desc&limit=80`)).json().catch(() => []);
  const last = Array.isArray(rows) ? rows[0] : null;
  if (b.op === "accept") {
    const a = await accepted(), it = ((last?.checks ?? []) as Check[]).find((x) => x.id === b.id);
    if (!it) return json({ ok: false, error: "That item isn't in the latest check." }, 400);
    if (b.on === false) delete a[it.id]; else a[it.id] = it.detail;
    await cfgSet("security_accepted", JSON.stringify(a));
    sb("audit_log", { method: "POST", body: JSON.stringify({ actor: who, op: "security.accept", args: { id: it.id, on: b.on !== false }, ok: true, status: 200 }) }).catch(() => {});
    return json({ ok: true });
  }
  return json({ ok: true, data: last ? { at: last.at, checks: withAccepted(last.checks, await accepted()) } : null, history: (Array.isArray(rows) ? rows : []).map((x: { at: string; ok: boolean }) => ({ at: x.at, ok: x.ok })) });
});
