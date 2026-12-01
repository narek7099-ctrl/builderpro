// automations — BuilderPro's own automations (2026-12-01). No HighLevel.
//
// pg_cron calls this every 5 minutes with x-cron-key (ai_config.cron_key): POST { op:"run" }
//
// What it does each run:
//   1. Project events BuilderPro already records in ghl_events (the database
//      notices them: job scheduled, crew arrived, phase done, payment received,
//      over budget, crew no-show...). Each one not handled yet (bp_done_at is
//      null) goes to its automation:
//        - alerts to the contractor: an app notification (bp_notify), on by default
//        - messages to the customer: an email from BuilderPro in the contractor's
//          name, replies going to the contractor. Off until the contractor turns
//          them on in Settings -> Automations.
//   2. Invoices past due (BuilderPro invoices): a reminder email 1, 4 and 10 days late.
//   3. Estimates sent but not answered: a follow-up email 2 and 5 days after.
//   4. Calendar appointments (inspections): confirmation, a reminder the day before,
//      cancelled and no-show emails, and "estimate due" to the contractor after the visit.
// Each send is written to automation_runs (the log the Automations page shows),
// once per thing (unique dedupe), so a run that repeats never sends twice.
//
// Never sends to sample or test jobs (sample flag, "(sample)" / "(test)" names,
// demo job ids, example.com addresses). Texts are not sent yet: business texting
// needs carrier registration; until then every customer message goes by email.
//
// Deploy with JWT verification off; the cron key is the check.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const SITE = (Deno.env.get("PORTAL_URL") || "https://builderpro-os.com/").replace(/\/?$/, "/");
const FROM_ADDR = "updates@builderpro-os.com";
const MAX_EMAILS = 80;   // per run, all accounts together

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const sbH = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };
async function rest(path: string, init: RequestInit = {}): Promise<Row[]> {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...sbH, ...(init.headers ?? {}) } });
  if (!r.ok) throw new Error(`${path.split("?")[0]}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  const t = await r.text();
  try { const d = t ? JSON.parse(t) : []; return Array.isArray(d) ? d : [d]; } catch { return []; }
}
const rpc = (fn: string, args: unknown) => rest(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
const clean = (s: unknown, n: number) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
const r2 = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;
const money = (n: unknown) => "$" + r2(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const dayOf = (s: unknown) => { const v = String(s ?? "").slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return ""; return new Date(v + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }); };
const first = (s: unknown) => clean(s, 80).replace(/\s*\((sample|test|demo)\)\s*$/i, "").split(/\s+/)[0] || "there";

/* ---------- the catalog: each automation, who it goes to, on by default or not ----------
   key = the event kind (or invoice_overdue / estimate_followup); the Automations page uses the same keys. */
type Def = { to: "owner" | "customer"; on: boolean; title?: (j: Row, d: Row) => string; body?: (j: Row, d: Row) => string;
  subject?: (j: Row, d: Row, co: Row) => string; text?: (j: Row, d: Row, x: Row) => string; button?: string; priority?: string };
const T = (j: Row) => clean(j.title, 120) || "your project";
const N = (j: Row) => clean(j.name, 80).replace(/\s*\((sample|test|demo)\)\s*$/i, "") || "A customer";
const CATALOG: Record<string, Def> = {
  /* alerts to the contractor */
  over_budget: { to: "owner", on: true, priority: "high", title: (j) => `${N(j)}: job over budget`, body: (j, d) => `${T(j)}: ${money(d.spent)} spent of a ${money(d.budget)} budget.` },
  crew_no_show: { to: "owner", on: true, priority: "high", title: (j) => `No one has clocked in at ${N(j)}`, body: (j, d) => `${T(j)} was due to start${d.start ? " at " + clean(d.start, 10) : ""} today. Check with your crew.` },
  job_stalled: { to: "owner", on: true, title: (j) => `${N(j)}: job looks stuck`, body: (j, d) => clean(d.note, 200) || `${T(j)} hasn't moved in a while.` },
  materials_not_ready: { to: "owner", on: true, priority: "high", title: (j) => `Materials not ready for ${N(j)}`, body: (j, d) => clean(d.note, 200) || `${T(j)} starts soon and the materials aren't confirmed.` },
  weather_risk: { to: "owner", on: true, title: (j) => `Weather risk for ${N(j)}`, body: (j, d) => clean(d.note, 200) || `Rain or wind is forecast for ${dayOf(d.date) || "the work day"}.` },
  message_unanswered: { to: "owner", on: true, priority: "high", title: (j) => `${N(j)} is waiting on a reply`, body: (j, d) => clean(d.note, 200) || "A customer message has no answer yet." },
  sub_insurance_expiring: { to: "owner", on: true, title: () => "A sub's insurance is expiring", body: (_j, d) => clean(d.note, 200) || "Ask them for a new certificate before their next job." },
  payment_overdue: { to: "owner", on: true, priority: "high", title: (j) => `${N(j)}: payment overdue`, body: (j, d) => `${T(j)}${d.amount ? ": " + money(d.amount) : ""}${d.days ? ", " + clean(d.days, 6) + " days late" : ""}. Send a reminder from Invoices.` },

  /* messages to the customer (off until the contractor turns them on) */
  job_scheduled: { to: "customer", on: false, subject: (j) => `You're on the schedule: ${T(j)}`, button: "See your project",
    text: (j, d, x) => `Hi ${first(j.name)}, good news: ${T(j)} is on the schedule${dayOf(d.date) ? " to start " + dayOf(d.date) : ""}. You can follow along, see photos and message us on your project page: ${x.portal}` },
  visit_tomorrow: { to: "customer", on: false, subject: () => "See you tomorrow", button: "See your project",
    text: (j, _d, x) => `Hi ${first(j.name)}, a quick reminder that we'll be at ${clean(j.addr, 120) || "your home"} tomorrow${clean(j.sched?.time, 30) ? " (" + clean(j.sched.time, 30) + ")" : ""} for ${T(j)}. Reply to this email if anything changes. ${x.portal}` },
  crew_arrived: { to: "customer", on: false, subject: () => "Our crew just arrived", button: "See your project",
    text: (j, _d, x) => `Hi ${first(j.name)}, our crew just arrived at ${clean(j.addr, 120) || "your home"} and is getting started on ${T(j)}. ${x.portal}` },
  phase_done: { to: "customer", on: false, subject: (j) => `Progress update: ${T(j)}`, button: "See your project",
    text: (j, d, x) => `Hi ${first(j.name)}, progress on ${T(j)}: ${clean(d.phase, 80) || "the next step"} is done.${d.next ? " Next up: " + clean(d.next, 80) + "." : ""} Photos and the schedule are on your project page: ${x.portal}` },
  schedule_moved: { to: "customer", on: false, subject: (j) => `Schedule update: ${T(j)}`, button: "See your project",
    text: (j, d, x) => `Hi ${first(j.name)}, a schedule update for ${T(j)}${dayOf(d.date) ? ": the new start date is " + dayOf(d.date) : ""}. Sorry for any trouble, and reply here with any questions. ${x.portal}` },
  inspection_scheduled: { to: "customer", on: false, subject: () => "Your inspection is scheduled", button: "See your project",
    text: (j, d, x) => `Hi ${first(j.name)}, the ${clean(d.inspection, 60) || "city"} inspection for ${T(j)} is scheduled${dayOf(d.date) ? " for " + dayOf(d.date) : ""}. Nothing you need to do. ${x.portal}` },
  change_order_waiting: { to: "customer", on: false, subject: (j) => `A change to ${T(j)} needs your OK`, button: "Review the change",
    text: (j, d, x) => `Hi ${first(j.name)}, there's a change to ${T(j)}${d.amount ? " (" + money(d.amount) + ")" : ""} waiting for your approval. You can review and sign it here: ${x.portal}` },
  payment_received: { to: "customer", on: false, subject: () => "Payment received, thank you", button: "See your project",
    text: (j, d, x) => `Hi ${first(j.name)}, we received your payment${d.amount ? " of " + money(d.amount) : ""} for ${T(j)}. Thank you! Your receipts and balance are on your project page: ${x.portal}` },
  contract_signed: { to: "customer", on: false, subject: () => "Welcome aboard", button: "Open your project page",
    text: (j, _d, x) => `Hi ${first(j.name)}, thanks for signing! Your project page has your schedule, photos, documents and payments, and you can message us there any time: ${x.portal}` },
  job_completed: { to: "customer", on: false, subject: (j) => `${T(j)} is complete`, button: "Leave a review",
    text: (j, _d, x) => `Hi ${first(j.name)}, ${T(j)} is complete. Thank you for choosing us! If you have a minute, a quick review means a lot to a small business like ours: ${x.review}` },
  warranty_followup: { to: "customer", on: false, subject: () => "Your warranty information", button: "See your project",
    text: (j, _d, x) => `Hi ${first(j.name)}, your warranty details for ${T(j)} are saved on your project page. If anything ever needs a look, just reply to this email. ${x.portal}` },
  job_anniversary: { to: "customer", on: false, subject: () => "A year already", button: "See your project",
    text: (j, _d, x) => `Hi ${first(j.name)}, it's been a year since we finished ${T(j)}. Want us to take a quick look to make sure everything is holding up? Just reply to this email. ${x.portal}` },
  invoice_overdue: { to: "customer", on: false, button: "View & pay invoice" },
  /* appointments (the BuilderPro calendar, inspections) */
  appt_confirm: { to: "customer", on: false, button: "" },
  appt_cancelled: { to: "customer", on: false, button: "" },
  appt_noshow: { to: "customer", on: false, button: "" },
  appt_followup: { to: "owner", on: true },
  estimate_followup: { to: "customer", on: false, button: "See your estimate" },
};

/* ---------- email in the contractor's name ---------- */
function brandEmail(text: string, button: string, logo = ""): string {
  const e = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const link = (text.match(/https:\/\/\S+/) ?? [""])[0];
  const cut = text.indexOf(": "), biz = cut > 0 && cut < 80 ? text.slice(0, cut) : "Your contractor";
  let body = cut > 0 && cut < 80 ? text.slice(cut + 2) : text;
  if (link) body = body.replace(link, "").replace(/\s*(here)?\s*:?\s*$/i, ".").replace(/\.\.$/, ".");
  body = body.trim(); body = body.charAt(0).toUpperCase() + body.slice(1);
  const F = "font-family:Arial,Helvetica,sans-serif;";
  const top = /^https:\/\//i.test(logo)
    ? `<img src="${e(logo)}" alt="${e(biz)}" height="48" style="display:block;height:auto;max-height:48px;max-width:220px;border:0">`
    : `<span style="${F}font-size:18px;font-weight:bold;color:#001530">${e(biz)}</span>`;
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f4f6f9">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f6f9"><tr><td align="center" style="padding:24px 12px">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid #e1e6ee;border-radius:12px">`
    + `<tr><td style="padding:24px 28px 6px">${top}</td></tr>`
    + `<tr><td style="padding:10px 28px 8px;${F}font-size:15px;line-height:1.55;color:#1f2937">${e(body).replace(/\n/g, "<br>")}</td></tr>`
    + (link ? `<tr><td style="padding:12px 28px 8px"><a href="${e(link)}" style="display:inline-block;background:#006fff;color:#ffffff;${F}font-size:15px;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:8px">${e(button)}</a></td></tr>`
      + `<tr><td style="padding:4px 28px 24px;${F}font-size:12px;line-height:1.5;color:#6b7280">Button not working? Open this link:<br><a href="${e(link)}" style="color:#006fff;word-break:break-all">${e(link)}</a></td></tr>` : `<tr><td style="padding:0 0 16px"></td></tr>`)
    + `</table></td></tr></table></body></html>`;
}
let sentThisRun = 0;
async function mail(co: Row, to: string, subject: string, text: string, button: string): Promise<{ status: string; detail: string }> {
  if (!RESEND_KEY) return { status: "skipped", detail: "no_mailer" };
  if (!EMAIL.test(to)) return { status: "skipped", detail: "no_email" };
  if (sentThisRun >= MAX_EMAILS) return { status: "later", detail: "run limit" };
  sentThisRun++;
  const name = String(co.name || "Your contractor").replace(/[<>"]/g, "").slice(0, 60);
  try {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: `${name} <${FROM_ADDR}>`, to: [to], reply_to: EMAIL.test(String(co.email || "")) ? co.email : undefined,
        subject: subject.slice(0, 150), html: brandEmail(`${name}: ${text}`, button, String(co.logo || "")) }),
      signal: AbortSignal.timeout(10000) });
    if (r.ok) return { status: "sent", detail: "" };
    const d = await r.json().catch(() => ({})) as Row;
    return { status: "failed", detail: clean(d?.message ?? r.status, 160) };
  } catch (e) { return { status: "failed", detail: clean(String(e), 120) }; }
}

/* ---------- per account ---------- */
type Acct = { on: Record<string, boolean>; co: Row; jobs: Row[]; links: Record<string, string>; tz: string };
const TZ_BY_STATE: Record<string, string> = {
  CA: "America/Los_Angeles", WA: "America/Los_Angeles", OR: "America/Los_Angeles", NV: "America/Los_Angeles",
  AZ: "America/Phoenix", UT: "America/Denver", CO: "America/Denver", NM: "America/Denver", WY: "America/Denver", MT: "America/Denver", ID: "America/Boise",
  TX: "America/Chicago", OK: "America/Chicago", KS: "America/Chicago", NE: "America/Chicago", SD: "America/Chicago", ND: "America/Chicago", MN: "America/Chicago",
  IA: "America/Chicago", MO: "America/Chicago", AR: "America/Chicago", LA: "America/Chicago", MS: "America/Chicago", AL: "America/Chicago", TN: "America/Chicago",
  WI: "America/Chicago", IL: "America/Chicago", AK: "America/Anchorage", HI: "Pacific/Honolulu",
};
function tzOf(address: unknown): string {
  const a = String(address ?? ""), st = (a.match(/\b([A-Z]{2})\b\s*\d{5}/) ?? a.match(/,\s*([A-Z]{2})\s*(?:,|$)/) ?? [])[1] ?? "";
  return st ? (TZ_BY_STATE[st] ?? "America/New_York") : "America/Los_Angeles";
}
const when = (iso: unknown, tz: string) => { const d = new Date(String(iso ?? "")); return isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }); };
const accts = new Map<string, Acct>();
async function acct(owner: string): Promise<Acct> {
  const have = accts.get(owner); if (have) return have;
  const [set, cs, pf, ln] = await Promise.all([
    rest(`automations?owner=eq.${owner}&select=key,enabled`).catch(() => []),
    rest(`client_settings?user_id=eq.${owner}&select=data&limit=1`).catch(() => []),
    rest(`portal_finance?owner=eq.${owner}&select=jobs&limit=1`).catch(() => []),
    rest(`customer_portal_links?owner=eq.${owner}&enabled=is.true&select=job_id,token`).catch(() => []),
  ]);
  const c = (cs[0]?.data?.company ?? {}) as Row;
  const a: Acct = {
    on: Object.fromEntries(set.map((x) => [x.key, !!x.enabled])),
    co: { name: clean(c.name, 80), email: clean(c.email, 120), logo: /^https:\/\//i.test(String(c.logoUrl ?? "")) ? String(c.logoUrl) : "",
      review: /^https:\/\//i.test(String(c.reviewUrl ?? "")) ? String(c.reviewUrl) : "" },
    jobs: Array.isArray(pf[0]?.jobs) ? pf[0].jobs : [],
    links: Object.fromEntries(ln.map((x) => [x.job_id, x.token])),
    tz: tzOf(c.address),
  };
  accts.set(owner, a); return a;
}
const isOn = (a: Acct, key: string) => key in a.on ? a.on[key] : !!CATALOG[key]?.on;
const sampleName = (s: unknown) => /\((sample|test|demo)\)/i.test(String(s ?? ""));
const sampleMail = (s: unknown) => /@(example\.(com|org|net)|test\.com)$/i.test(String(s ?? ""));
const isSample = (j: Row) => !!j.sample || sampleName(j.name) || /^j?(demo|test|sample)/i.test(String(j.id ?? "")) || sampleMail(j.email);

async function log(owner: string, key: string, jobId: string, dedupe: string, channel: string, status: string, to: string, detail: string) {
  await rest("automation_runs?on_conflict=owner,dedupe", { method: "POST", headers: { Prefer: "return=minimal,resolution=ignore-duplicates" },
    body: JSON.stringify({ owner, key, job_id: jobId || null, dedupe, channel, status, to_addr: to.slice(0, 160), detail: detail.slice(0, 300) }) }).catch(() => {});
}
async function done(owner: string, dedupe: string): Promise<boolean> {
  return (await rest(`automation_runs?owner=eq.${owner}&dedupe=eq.${encodeURIComponent(dedupe)}&select=id&limit=1`).catch(() => [])).length > 0;
}

/* 1. project events */
async function events(out: Row) {
  const since = new Date(Date.now() - 3 * 864e5).toISOString();
  const rows = await rest(`ghl_events?bp_done_at=is.null&created_at=gte.${since}&order=created_at.asc&limit=200&select=id,owner,kind,job_id,data`);
  for (const ev of rows) {
    const def = CATALOG[ev.kind], a = await acct(ev.owner);
    const mark = () => rest(`ghl_events?id=eq.${ev.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ bp_done_at: new Date().toISOString() }) }).catch(() => {});
    if (!def || !isOn(a, ev.kind)) { await mark(); out.off++; continue; }
    const j = a.jobs.find((x) => x && String(x.id) === String(ev.job_id)) ?? {};
    const d = (ev.data ?? {}) as Row, dd = "ev:" + ev.id;
    if (def.to === "owner") {
      await rpc("bp_notify", { p_owner: ev.owner, p_kind: "auto_" + ev.kind, p_title: def.title!(j, d).slice(0, 140), p_body: def.body!(j, d).slice(0, 400),
        p_link: ev.job_id ? `activejobs:${ev.job_id}` : "", p_job: ev.job_id || null, p_priority: def.priority || "normal", p_dedupe: "auto:" + ev.id, p_audience: "office" }).catch(() => {});
      await log(ev.owner, ev.kind, ev.job_id, dd, "alert", "sent", "", "");
      out.alerts++;
    } else {
      if (!j.id || isSample(j)) { await log(ev.owner, ev.kind, ev.job_id, dd, "email", "skipped", "", j.id ? "sample job" : "job not found"); await mark(); out.skipped++; continue; }
      const tok = a.links[String(j.id)];
      const x = { portal: tok ? `${SITE}#home=${tok}` : "", review: a.co.review || (tok ? `${SITE}#home=${tok}&review=1` : "") };
      const text = def.text!(j, d, x).replace(/\s+$/, "");
      const r = await mail(a.co, clean(j.email, 160), def.subject!(j, d, a.co), text, def.button || "Open");
      if (r.status === "later") break;   // this run's email budget is used up: the rest wait for the next run
      await log(ev.owner, ev.kind, ev.job_id, dd, "email", r.status, clean(j.email, 160), r.detail);
      out[r.status === "sent" ? "emails" : "skipped"]++;
    }
    await mark();
  }
}

/* 2. BuilderPro invoices past due: reminders 1, 4 and 10 days late */
const OD_STEPS = [1, 4, 10];
async function overdue(out: Row) {
  const today = new Date().toISOString().slice(0, 10);
  const rows = await rest(`invoices?status=in.(sent,viewed,partial)&due_date=lt.${today}&select=id,owner,number,title,total,paid,due_date,customer,email,token,job_id&limit=300`);
  for (const v of rows) {
    const a = await acct(v.owner);
    if (!isOn(a, "invoice_overdue")) continue;
    const late = Math.floor((Date.parse(today) - Date.parse(v.due_date)) / 864e5);
    const step = OD_STEPS.filter((s) => late >= s).length; if (!step) continue;
    const dd = `inv-od:${v.id}:${step}`;
    if (await done(v.owner, dd)) continue;
    if (sampleName(v.customer) || sampleMail(v.email)) { await log(v.owner, "invoice_overdue", v.job_id, dd, "email", "skipped", "", "sample"); continue; }
    const left = r2(Number(v.total) - Number(v.paid));
    const r = await mail(a.co, v.email, `Reminder: invoice #${v.number} is past due`,
      `Hi ${first(v.customer)}, a friendly reminder that invoice #${v.number}${v.title ? " (" + clean(v.title, 80) + ")" : ""} for ${money(left)} was due ${dayOf(v.due_date)}. You can pay it securely here: ${SITE}#inv=${v.token}`,
      CATALOG.invoice_overdue.button!);
    if (r.status === "later") break;
    await log(v.owner, "invoice_overdue", v.job_id, dd, "email", r.status, v.email, r.detail);
    if (r.status === "sent") await rest(`invoices?id=eq.${v.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ reminded_at: new Date().toISOString() }) }).catch(() => {});
    out[r.status === "sent" ? "emails" : "skipped"]++;
  }
}

/* 3. estimates sent and not answered: follow up 2 and 5 days after */
const EST_STEPS = [2, 5];
async function estimates(out: Row) {
  const now = Date.now(), since = new Date(now - 30 * 864e5).toISOString();
  const rows = await rest(`estimate_options?status=eq.sent&created_at=gte.${since}&select=id,owner,job_id,customer,email,title,token,created_at,expires_at&limit=300`);
  for (const o of rows) {
    if (o.expires_at && Date.parse(o.expires_at) < now) continue;
    const a = await acct(o.owner);
    if (!isOn(a, "estimate_followup")) continue;
    const age = Math.floor((now - Date.parse(o.created_at)) / 864e5);
    const step = EST_STEPS.filter((s) => age >= s).length; if (!step) continue;
    const dd = `est-fu:${o.id}:${step}`;
    if (await done(o.owner, dd)) continue;
    if (sampleName(o.customer) || sampleMail(o.email)) { await log(o.owner, "estimate_followup", o.job_id, dd, "email", "skipped", "", "sample"); continue; }
    const r = await mail(a.co, o.email, `Your estimate: ${clean(o.title, 80) || "following up"}`,
      `Hi ${first(o.customer)}, just checking in on your estimate for ${clean(o.title, 100) || "your project"}. Any questions at all, reply to this email. You can see it and approve it here: ${SITE}#est=${o.token}`,
      CATALOG.estimate_followup.button!);
    if (r.status === "later") break;
    await log(o.owner, "estimate_followup", o.job_id, dd, "email", r.status, o.email, r.detail);
    out[r.status === "sent" ? "emails" : "skipped"]++;
  }
}

/* 4. appointments on the BuilderPro calendar (inspections and visits) */
async function appointments(out: Row) {
  const now = Date.now(), since = new Date(now - 3 * 864e5).toISOString(), soon = new Date(now + 26 * 3600e3).toISOString(), nowIso = new Date(now).toISOString();
  const rows = await rest(`appointments?cal=eq.inspection&or=(updated_at.gte.${since},and(starts_at.gte.${nowIso},starts_at.lte.${soon}),and(ends_at.gte.${new Date(now - 2 * 864e5).toISOString()},ends_at.lte.${nowIso}))&select=*&order=starts_at.asc&limit=500`);
  for (const a of rows) {
    const acc = await acct(a.owner), start = Date.parse(a.starts_at), end = Date.parse(a.ends_at), sample = sampleName(a.customer) || sampleMail(a.email);
    const what = clean(a.title, 120).replace(/\s*·\s*[^·]*$/, "") || "your visit", place = clean(a.address, 160);
    const send = async (key: string, dd: string, subject: string, text: string) => {
      if (!isOn(acc, key) || await done(a.owner, dd)) return true;
      if (sample) { await log(a.owner, key, "", dd, "email", "skipped", "", "sample"); return true; }
      const r = await mail(acc.co, a.email, subject, text, "");
      if (r.status === "later") return false;
      await log(a.owner, key, "", dd, "email", r.status, a.email, r.detail);
      out[r.status === "sent" ? "emails" : "skipped"]++;
      return true;
    };
    const hi = `Hi ${first(a.customer)}`, biz = acc.co.name || "us";
    if (a.status === "confirmed" && start > now + 3600e3) {
      const moved = Date.parse(a.updated_at) - Date.parse(a.created_at) > 120e3;
      if (Date.parse(a.updated_at) >= Date.parse(since) && !await send("appt_confirm", `appt-c:${a.id}:${a.starts_at}`, moved ? "Your visit has a new time" : "You're booked",
        `${hi}, ${moved ? "your " + what + " is now" : "you're booked for " + what} on ${when(a.starts_at, acc.tz)}${place ? " at " + place : ""}. If you need to change it, just reply to this email.`)) return;
      if (start - now <= 26 * 3600e3 && Date.parse(a.updated_at) < now - 2 * 3600e3 && !await send("appt_confirm", `appt-r:${a.id}:${a.starts_at}`, "See you soon",
        `${hi}, a reminder that we'll see you ${when(a.starts_at, acc.tz)}${place ? " at " + place : ""} for ${what}. Reply to this email if anything changes.`)) return;
    }
    if (a.status === "cancelled" && a.status_at && Date.parse(a.status_at) >= Date.parse(since) && start > Date.parse(a.status_at)) {
      if (!await send("appt_cancelled", `appt-x:${a.id}`, "Your visit was cancelled",
        `${hi}, your ${what} on ${when(a.starts_at, acc.tz)} was cancelled. Want a new time? Just reply to this email and ${biz} will set one up.`)) return;
    }
    if (a.status === "noshow" && a.status_at && Date.parse(a.status_at) >= Date.parse(since)) {
      if (!await send("appt_noshow", `appt-n:${a.id}`, "Sorry we missed you",
        `${hi}, we stopped by for your ${what} on ${when(a.starts_at, acc.tz)} but missed you. No problem, reply to this email with a day and time that works and we'll come back.`)) return;
    }
    /* to the contractor: the visit is over, time for the estimate */
    if ((a.status === "confirmed" || a.status === "showed") && end < now && end > now - 2 * 864e5 && isOn(acc, "appt_followup")) {
      const dd = `appt-f:${a.id}`;
      if (!await done(a.owner, dd)) {
        await rpc("bp_notify", { p_owner: a.owner, p_kind: "auto_appt_followup", p_title: `Estimate due: ${clean(a.customer, 60) || "your visit"}`.slice(0, 140),
          p_body: `${what}${place ? " at " + place : ""} is done. Send the estimate while it's fresh, or mark the visit a no-show in the calendar.`.slice(0, 400),
          p_link: "estimates", p_job: null, p_priority: "normal", p_dedupe: "auto:" + dd, p_audience: "office" }).catch(() => {});
        await log(a.owner, "appt_followup", "", dd, "alert", "sent", "", "");
        out.alerts++;
      }
    }
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false }, 405);
  const key = req.headers.get("x-cron-key") || "";
  const cfg = await rest(`ai_config?key=eq.cron_key&select=value`).catch(() => []);
  if (!key || !cfg[0]?.value || key !== cfg[0].value) return json({ ok: false, error: "unauthorized" }, 401);
  let b: Row = {}; try { b = await req.json(); } catch { /* none */ }
  if (b.op !== "run") return json({ ok: false, error: "unknown op" }, 400);
  accts.clear(); sentThisRun = 0;
  const out: Row = { alerts: 0, emails: 0, skipped: 0, off: 0, errors: [] as string[] };
  for (const [name, fn] of [["events", events], ["overdue", overdue], ["estimates", estimates], ["appointments", appointments]] as const) {
    try { await fn(out); } catch (e) { (out.errors as string[]).push(`${name}: ${String(e).slice(0, 160)}`); }
  }
  return json({ ok: true, ...out });
});
