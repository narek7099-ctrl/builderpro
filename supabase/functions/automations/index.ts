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
//   5. Leads (new contacts from the website, calculators, Find a Pro...): a welcome email,
//      an alert when one hasn't been picked up in 30 minutes, a check-in email after 90 quiet days.
//   6. Urgent customer messages (leak, emergency, upset...): a high-priority alert.
//   7. Texts (once the account's business number is live, functions/inbox sends them):
//      Lisa's first text to every new lead (calculator and Find a Pro leads get their
//      own opener), two follow-ups when they don't answer, the 30-day check-in after
//      "needs more time", and the storm follow-up to past customers.
//   Also: when a job is marked done, the final balance invoice (functions/invoices).
//   Also (2026-12-01): "Project page ready", the welcome email (and text, once the number is
//   live) when a project is made, with the homeowner's link. Every project update carries a
//   working link: a project with no link gets one made, and a link the contractor turned off
//   leaves the link part out. A project with "Automatic project updates" off (job.noAutoMsgs,
//   the project's Customer tab) gets none of the project messages.
// Each send is written to automation_runs (the log the Automations page shows),
// once per thing (unique dedupe), so a run that repeats never sends twice.
//
// Never sends to sample or test jobs (sample flag, "(sample)" / "(test)" names,
// demo job ids, example.com addresses). Texts only go to accounts with a live business
// number (text_numbers) once the phone company is connected (TWILIO_ACCOUNT_SID).
//
// Deploy with JWT verification off; the cron key is the check.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const SITE = (Deno.env.get("PORTAL_URL") || "https://builderpro-os.com/").replace(/\/?$/, "/");
const FROM_ADDR = "updates@builderpro-os.com";
const MAX_EMAILS = 80;   // per run, all accounts together
const TEXTING = !!(Deno.env.get("TWILIO_ACCOUNT_SID") ?? "").trim();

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
  subject?: (j: Row, d: Row, co: Row) => string; text?: (j: Row, d: Row, x: Row) => string; button?: string; priority?: string; sms?: (j: Row, d: Row, co: Row) => string };
const T = (j: Row) => clean(j.title, 120) || "your project";
/* the link part of a message: left out when the project has no working link */
const lk = (x: Row, lead: string, without = "") => x.portal ? ` ${lead}: ${x.portal}` : without;
const tail = (x: Row) => x.portal ? " " + x.portal : "";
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
    text: (j, d, x) => `Hi ${first(j.name)}, good news: ${T(j)} is on the schedule${dayOf(d.date) ? " to start " + dayOf(d.date) : ""}.${lk(x, "You can follow along, see photos and message us on your project page")}` },
  visit_tomorrow: { to: "customer", on: false, subject: () => "See you tomorrow", button: "See your project",
    text: (j, _d, x) => `Hi ${first(j.name)}, a quick reminder that we'll be at ${clean(j.addr, 120) || "your home"} tomorrow${clean(j.sched?.time, 30) ? " (" + clean(j.sched.time, 30) + ")" : ""} for ${T(j)}. Reply to this email if anything changes.${tail(x)}` },
  crew_arrived: { to: "customer", on: false, subject: () => "Our crew just arrived", button: "See your project",
    text: (j, _d, x) => `Hi ${first(j.name)}, our crew just arrived at ${clean(j.addr, 120) || "your home"} and is getting started on ${T(j)}.${tail(x)}` },
  phase_done: { to: "customer", on: false, subject: (j) => `Progress update: ${T(j)}`, button: "See your project",
    text: (j, d, x) => `Hi ${first(j.name)}, progress on ${T(j)}: ${clean(d.phase, 80) || "the next step"} is done.${d.next ? " Next up: " + clean(d.next, 80) + "." : ""}${lk(x, "Photos and the schedule are on your project page")}` },
  schedule_moved: { to: "customer", on: false, subject: (j) => `Schedule update: ${T(j)}`, button: "See your project",
    text: (j, d, x) => `Hi ${first(j.name)}, a schedule update for ${T(j)}${dayOf(d.date) ? ": the new start date is " + dayOf(d.date) : ""}. Sorry for any trouble, and reply here with any questions.${tail(x)}` },
  inspection_scheduled: { to: "customer", on: false, subject: () => "Your inspection is scheduled", button: "See your project",
    text: (j, d, x) => `Hi ${first(j.name)}, the ${clean(d.inspection, 60) || "city"} inspection for ${T(j)} is scheduled${dayOf(d.date) ? " for " + dayOf(d.date) : ""}. Nothing you need to do.${tail(x)}` },
  change_order_waiting: { to: "customer", on: false, subject: (j) => `A change to ${T(j)} needs your OK`, button: "Review the change",
    text: (j, d, x) => `Hi ${first(j.name)}, there's a change to ${T(j)}${d.amount ? " (" + money(d.amount) + ")" : ""} waiting for your approval.${lk(x, "You can review and sign it here", " Reply to this email with any questions.")}` },
  payment_received: { to: "customer", on: false, subject: () => "Payment received, thank you", button: "See your project",
    text: (j, d, x) => `Hi ${first(j.name)}, we received your payment${d.amount ? " of " + money(d.amount) : ""} for ${T(j)}. Thank you!${lk(x, "Your receipts and balance are on your project page")}` },
  contract_signed: { to: "customer", on: false, subject: () => "Welcome aboard", button: "Open your project page",
    text: (j, _d, x) => `Hi ${first(j.name)}, thanks for signing!${lk(x, "Your project page has your schedule, photos, documents and payments, and you can message us there any time", " We'll be in touch with next steps.")}` },
  job_completed: { to: "customer", on: false, subject: (j) => `${T(j)} is complete`, button: "Leave a review",
    text: (j, _d, x) => `Hi ${first(j.name)}, ${T(j)} is complete. Thank you for choosing us! If you have a minute, a quick review means a lot to a small business like ours${x.review ? ": " + x.review : "."}` },
  warranty_followup: { to: "customer", on: false, subject: () => "Your warranty information", button: "See your project",
    text: (j, _d, x) => `Hi ${first(j.name)}, your warranty details for ${T(j)} are saved on your project page. If anything ever needs a look, just reply to this email.${tail(x)}` },
  job_anniversary: { to: "customer", on: false, subject: () => "A year already", button: "See your project",
    text: (j, _d, x) => `Hi ${first(j.name)}, it's been a year since we finished ${T(j)}. Want us to take a quick look to make sure everything is holding up? Just reply to this email.${tail(x)}` },
  /* "Project page ready": when a project is made (OS and Enterprise); email, plus a text once the number is live */
  project_created: { to: "customer", on: false, subject: (j) => `Your project page: ${T(j)}`, button: "Open your project page",
    text: (j, _d, x) => `Hi ${first(j.name)}, here's your project page for ${T(j)}: the schedule, photos, payments and messages, all in one place.${tail(x)}`,
    sms: (j, _d, co) => `Hi ${first(j.name)}, it's ${co.name || "your contractor"}. Here's your project page for ${T(j)}: schedule, photos, payments and messages in one place.` },
  invoice_overdue: { to: "customer", on: false, button: "View & pay invoice" },
  /* appointments (the BuilderPro calendar, inspections) */
  appt_confirm: { to: "customer", on: false, button: "" },
  appt_cancelled: { to: "customer", on: false, button: "" },
  appt_noshow: { to: "customer", on: false, button: "" },
  appt_followup: { to: "owner", on: true },
  /* leads, final invoice, urgent messages (2026-12-01) */
  lead_welcome: { to: "customer", on: false },
  lead_waiting: { to: "owner", on: true },
  reactivation: { to: "customer", on: false },
  final_invoice: { to: "customer", on: false },
  priority_alert: { to: "owner", on: true },
  estimate_followup: { to: "customer", on: false, button: "See your estimate" },
  /* texting (2026-12-01): on by default, they only run once the business number is live */
  lisa_texts: { to: "customer", on: true },
  calc_text: { to: "customer", on: true },
  find_pro_text: { to: "customer", on: true },
  lisa_sort: { to: "owner", on: true },
  needs_time: { to: "customer", on: true },
  not_interested: { to: "owner", on: true },
  missed_call_text: { to: "customer", on: true },
  missed_call_after_hours: { to: "customer", on: true },
  lisa_handoff: { to: "owner", on: true },
  storm_followup: { to: "customer", on: true,
    sms: (j, d, co) => `Hi ${first(j.name)}, it's ${co.name || "us"}. After the recent storm we're offering free roof checks for past customers. Want us to swing by? Just reply YES.${d.note ? " " + clean(d.note, 200) : ""}` },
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
type Acct = { free?: boolean; on: Record<string, boolean>; since: Record<string, number>; co: Row; jobs: Row[]; links: Record<string, string>; tz: string; texts: boolean; assistant: string; phone: string };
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
  const [set, cs, pf, ln, num, br] = await Promise.all([
    rest(`automations?owner=eq.${owner}&select=key,enabled,updated_at`).catch(() => []),
    rest(`client_settings?user_id=eq.${owner}&select=data&limit=1`).catch(() => []),
    rest(`portal_finance?owner=eq.${owner}&select=jobs&limit=1`).catch(() => []),
    rest(`customer_portal_links?owner=eq.${owner}&enabled=is.true&select=job_id,token`).catch(() => []),
    TEXTING ? rest(`text_numbers?owner=eq.${owner}&live=is.true&select=number&limit=1`).catch(() => []) : Promise.resolve([]),
    rest(`ai_brain?owner=eq.${owner}&select=assistant_name&order=updated_at.desc&limit=1`).catch(() => []),
  ]);
  /* the Free plan has no automations: nothing on it costs BuilderPro per use (2026-12-02) */
  const plan = String((await rest(`accounts?user_id=eq.${owner}&select=plan&limit=1`).catch(() => []))[0]?.plan ?? "");
  const c = (cs[0]?.data?.company ?? {}) as Row;
  const a: Acct = { free: plan === "free",
    on: Object.fromEntries(set.map((x) => [x.key, !!x.enabled])),
    since: Object.fromEntries(set.map((x) => [x.key, Date.parse(x.updated_at) || 0])),
    co: { name: clean(c.name, 80), email: clean(c.email, 120), logo: /^https:\/\//i.test(String(c.logoUrl ?? "")) ? String(c.logoUrl) : "",
      review: /^https:\/\//i.test(String(c.reviewUrl ?? "")) ? String(c.reviewUrl) : "" },
    jobs: Array.isArray(pf[0]?.jobs) ? pf[0].jobs : [],
    links: Object.fromEntries(ln.map((x) => [x.job_id, x.token])),
    tz: tzOf(c.address),
    texts: TEXTING && num.length > 0, assistant: clean(br[0]?.assistant_name || "Lisa", 40), phone: clean(c.phone, 30),
  };
  accts.set(owner, a); return a;
}
const isOn = (a: Acct, key: string) => !a.free && (key in a.on ? a.on[key] : !!CATALOG[key]?.on);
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
    if (ev.kind === "job_completed") await finalInvoice(ev, a, out).catch((e) => (out.errors as string[]).push("final: " + String(e).slice(0, 120)));
    const mark = () => rest(`ghl_events?id=eq.${ev.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ bp_done_at: new Date().toISOString() }) }).catch(() => {});
    if (!def || !isOn(a, ev.kind)) { await mark(); out.off++; continue; }
    const j = a.jobs.find((x) => x && String(x.id) === String(ev.job_id)) ?? {};
    const d = (ev.data ?? {}) as Row, dd = "ev:" + ev.id;
    if (def.to === "owner") {
      await rpc("bp_notify", { p_owner: ev.owner, p_kind: "auto_" + ev.kind, p_title: def.title!(j, d).slice(0, 140), p_body: def.body!(j, d).slice(0, 400),
        p_link: ev.job_id ? `activejobs:${ev.job_id}` : "", p_job: ev.job_id || null, p_priority: def.priority || "normal", p_dedupe: "auto:" + ev.id, p_audience: "office" }).catch(() => {});
      await log(ev.owner, ev.kind, ev.job_id, dd, "alert", "sent", "", "");
      out.alerts++;
    } else if (j.id && j.noAutoMsgs) {
      await log(ev.owner, ev.kind, ev.job_id, dd, def.sms && ev.kind !== "project_created" ? "text" : "email", "skipped", "", "updates off for this project");
      out.skipped++;
    } else if (ev.kind === "project_created") {
      if (!await welcome(ev, j, a, d, dd, out)) break;   // this run's email budget is used up
    } else if (def.sms) {
      const ph = digits(j.phone);
      if (!j.id || isSample(j)) await log(ev.owner, ev.kind, ev.job_id, dd, "text", "skipped", "", j.id ? "sample job" : "job not found");
      else if (!a.texts) await log(ev.owner, ev.kind, ev.job_id, dd, "text", "skipped", "", "texting isn't set up yet");
      else if (ph.length !== 10) await log(ev.owner, ev.kind, ev.job_id, dd, "text", "skipped", "", "no phone");
      else {
        await queueText(a, ev.owner, ph, def.sms(j, d, a.co), ev.kind, "auto:" + dd, "");
        // their YES goes to Lisa, who books the visit
        await rest("lisa_threads?on_conflict=owner,thread", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ owner: ev.owner, thread: ph, name: clean(j.name, 80), paused_until: null, last_at: new Date().toISOString() }) }).catch(() => {});
        await log(ev.owner, ev.kind, ev.job_id, dd, "text", "sent", ph, "");
        out.texts++;
      }
    } else {
      if (!j.id || isSample(j)) { await log(ev.owner, ev.kind, ev.job_id, dd, "email", "skipped", "", j.id ? "sample job" : "job not found"); await mark(); out.skipped++; continue; }
      const tok = await linkOf(ev.owner, a, String(j.id));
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

/* the homeowner's link for a project. None yet (projects from before 2026-11-27): one is made,
   the same as pressing "Create link". Turned off by the contractor: "" (the message leaves the link out). */
async function linkOf(owner: string, a: Acct, jobId: string): Promise<string> {
  if (a.links[jobId]) return a.links[jobId];
  const have = await rest(`customer_portal_links?owner=eq.${owner}&job_id=eq.${encodeURIComponent(jobId)}&select=token,enabled&limit=1`).catch(() => []);
  if (have.length) return have[0].enabled ? (a.links[jobId] = String(have[0].token)) : "";
  const made = await rest("customer_portal_links?on_conflict=owner,job_id", { method: "POST", headers: { Prefer: "return=representation,resolution=ignore-duplicates" },
    body: JSON.stringify({ owner, job_id: jobId }) }).catch(() => []);
  return made[0]?.token ? (a.links[jobId] = String(made[0].token)) : "";
}

/* "Project page ready": the welcome email, and the text once the business number is live.
   Returns false when this run's email budget is used up (the event waits for the next run). */
async function welcome(ev: Row, j: Row, a: Acct, d: Row, dd: string, out: Row): Promise<boolean> {
  const def = CATALOG.project_created, skip = async (why: string) => { await log(ev.owner, ev.kind, ev.job_id, dd, "email", "skipped", "", why); out.skipped++; };
  if (!j.id || isSample(j)) { await skip(j.id ? "sample job" : "job not found"); return true; }
  const tok = await linkOf(ev.owner, a, String(j.id));
  if (!tok) { await skip("the homeowner link is turned off"); return true; }
  const x = { portal: `${SITE}#home=${tok}` }, email = clean(j.email, 160), ph = digits(j.phone);
  const canText = a.texts && ph.length === 10;
  if (!EMAIL.test(email) && !canText) { await skip(a.texts ? "no email or phone" : "no email (texts start once your business number is live)"); return true; }
  if (EMAIL.test(email) && !await done(ev.owner, dd)) {
    const r = await mail(a.co, email, def.subject!(j, d, a.co), def.text!(j, d, x), def.button!);
    if (r.status === "later") return false;
    await log(ev.owner, ev.kind, ev.job_id, dd, "email", r.status, email, r.detail);
    out[r.status === "sent" ? "emails" : "skipped"]++;
  }
  if (canText && !await done(ev.owner, dd + ":t")) {
    await queueText(a, ev.owner, ph, `${def.sms!(j, d, a.co)} ${x.portal}`, ev.kind, "auto:" + dd + ":t", "");
    await log(ev.owner, ev.kind, ev.job_id, dd + ":t", "text", "sent", ph, "");
    out.texts++;
  }
  return true;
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

/* when a job is marked done: the final balance invoice, emailed (functions/invoices) */
async function finalInvoice(ev: Row, a: Acct, out: Row) {
  if (!isOn(a, "final_invoice")) return;
  const j = a.jobs.find((x) => x && String(x.id) === String(ev.job_id));
  if (!j || isSample(j)) return;
  const dd = `final:${j.id}`;
  if (await done(ev.owner, dd)) return;
  const method = String(j.pay?.method ?? "");
  if (method === "financing" || method === "insurance") { await log(ev.owner, "final_invoice", j.id, dd, "email", "skipped", "", `paid by ${method}`); return; }
  const open = await rest(`invoices?owner=eq.${ev.owner}&job_id=eq.${encodeURIComponent(String(j.id))}&status=in.(sent,viewed,partial)&select=total,paid`).catch(() => []);
  const contract = r2(j.estimate), owed = r2(contract - r2(j.collected) - open.reduce((t, v) => t + Number(v.total) - Number(v.paid), 0));
  if (!(owed >= 1)) { await log(ev.owner, "final_invoice", j.id, dd, "email", "skipped", "", "nothing left to bill"); return; }
  const email = clean(j.email, 160);
  const res = await fetch(`${SB_URL}/functions/v1/invoices`, { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${SB_SERVICE}`, apikey: SB_SERVICE, "x-bp-internal": SB_SERVICE },
    body: JSON.stringify({ action: "create", owner: ev.owner, contactId: String(j.contactId ?? ""), contactName: clean(j.name, 120).replace(/\s*\((sample|test|demo)\)\s*$/i, ""), phone: clean(j.phone, 30), email,
      title: `Final balance: ${T(j)}`.slice(0, 140), kind: "final", amount: owed, dueDays: 7, send: email ? "email" : "sms", jobId: String(j.id),
      items: [{ name: `Final balance for ${T(j)}`.slice(0, 120), description: contract ? `Balance on the ${money(contract)} job` : "", qty: 1, amount: owed }] }),
    signal: AbortSignal.timeout(20000) }).catch(() => null);
  const d = res ? await res.json().catch(() => ({})) as Row : {};
  if (!d?.ok) { await log(ev.owner, "final_invoice", j.id, dd, "email", "failed", email, clean(d?.error ?? "invoice not created", 160)); return; }
  await log(ev.owner, "final_invoice", j.id, dd, "email", d.sent ? "sent" : "skipped", email, d.sent ? `invoice #${d.number}` : `invoice #${d.number} made; ${d.reason || "not emailed"}`);
  out[d.sent ? "emails" : "skipped"]++;
  /* the job knows it was billed, the way the app records an invoice it sends */
  const pf = (await rest(`portal_finance?owner=eq.${ev.owner}&select=jobs&limit=1`).catch(() => []))[0];
  const jobs: Row[] = Array.isArray(pf?.jobs) ? pf.jobs : [];
  const jj = jobs.find((x) => x && String(x.id) === String(j.id));
  if (jj) {
    jj.quote = jj.quote ?? {}; jj.quote.invoices = Array.isArray(jj.quote.invoices) ? jj.quote.invoices : [];
    jj.quote.invoices.push({ id: d.id, type: "final", amount: owed, at: Date.now() });
    if (jj.pay && jj.pay.method === "deposit") { jj.pay.sent = jj.pay.sent ?? {}; jj.pay.sent.final = { at: Date.now(), amount: owed, inv: d.id }; }
    await rest(`portal_finance?owner=eq.${ev.owner}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ jobs }) }).catch(() => {});
  }
  await rpc("bp_notify", { p_owner: ev.owner, p_kind: "auto_final_invoice", p_title: d.sent ? `Final invoice sent to ${N(j)}` : `Send ${N(j)} the final invoice`,
    p_body: d.sent ? `${money(owed)} for ${T(j)}, due in 7 days.` : `The ${money(owed)} invoice is ready but couldn't be emailed. Copy its link from Invoices.`,
    p_link: "invoices", p_job: String(j.id), p_priority: d.sent ? "normal" : "high", p_dedupe: "auto:" + dd, p_audience: "office" }).catch(() => {});
}

/* 5. leads: new contacts that came in from the website, calculators, Find a Pro, missed calls... */
const LAUNCH = Date.parse("2026-12-01T06:00:00Z");   // nothing that came in before this is touched
const NOT_LEAD = /^(added by you|imported)$/i;
async function leads(out: Row) {
  const now = Date.now();
  const recent = await rest(`contacts?date_added=gte.${new Date(Math.max(LAUNCH, now - 2 * 864e5)).toISOString()}&select=id,owner,name,phone,email,tags,date_added&order=date_added.asc&limit=500`);
  const quiet = await rest(`contacts?date_added=gte.${new Date(now - 120 * 864e5).toISOString()}&date_added=lte.${new Date(now - 90 * 864e5).toISOString()}&email=neq.&select=id,owner,name,phone,email,tags,date_added&limit=500`);
  const isLead = (c: Row) => !(c.tags ?? []).some((t: string) => NOT_LEAD.test(String(t))) && !sampleName(c.name) && !sampleMail(c.email);
  const lc = (s: unknown) => clean(s, 120).toLowerCase().replace(/\s*\((sample|test|demo)\)\s*$/, "");
  const jobFor = (a: Acct, c: Row) => a.jobs.filter((j) => j && (String(j.contactId ?? "") === String(c.id) || (lc(j.name) && lc(j.name) === lc(c.name))));
  for (const c of recent) {
    if (!isLead(c)) continue;
    const a = await acct(c.owner), added = Date.parse(c.date_added), age = now - added, biz = a.co.name || "us";
    if (isOn(a, "lead_welcome") && added > (a.since.lead_welcome || 0) && EMAIL.test(String(c.email ?? ""))) {
      const dd = `lead-w:${c.id}`;
      if (!await done(c.owner, dd)) {
        const r = await mail(a.co, c.email, `Thanks for reaching out to ${biz}`,
          `Hi ${first(c.name)}, thanks for reaching out to ${biz}! We got your request and will be in touch shortly. If it helps, reply to this email with a few photos and the best time to reach you.`, "");
        if (r.status === "later") return;
        await log(c.owner, "lead_welcome", "", dd, "email", r.status, c.email, r.detail);
        out[r.status === "sent" ? "emails" : "skipped"]++;
      }
    }
    if (isOn(a, "lead_waiting") && age >= 30 * 60e3 && age < 24 * 3600e3 && !jobFor(a, c).length) {
      const dd = `lead-q:${c.id}`;
      if (!await done(c.owner, dd)) {
        const mins = Math.round(age / 60e3);
        await rpc("bp_notify", { p_owner: c.owner, p_kind: "auto_lead_waiting", p_title: `New lead waiting: ${clean(c.name, 60) || "a new lead"}`.slice(0, 140),
          p_body: `Came in ${mins < 90 ? mins + " minutes" : Math.round(mins / 60) + " hours"} ago and hasn't been picked up.${c.phone ? " Call " + clean(c.phone, 30) + "." : ""}`,
          p_link: "contacts", p_job: null, p_priority: "high", p_dedupe: "auto:" + dd, p_audience: "office" }).catch(() => {});
        await log(c.owner, "lead_waiting", "", dd, "alert", "sent", "", "");
        out.alerts++;
      }
    }
  }
  for (const c of quiet) {
    if (!isLead(c) || !EMAIL.test(String(c.email ?? ""))) continue;
    const a = await acct(c.owner);
    if (!isOn(a, "reactivation")) continue;
    if (jobFor(a, c).some((j) => j.status === "active" || j.status === "done")) continue;   // they hired you
    const dd = `react:${c.id}`;
    if (await done(c.owner, dd)) continue;
    const r = await mail(a.co, c.email, "Still thinking about your project?",
      `Hi ${first(c.name)}, it's been a few months since you reached out to ${a.co.name || "us"}. Still thinking about your project? Reply to this email and we'll find a time that works. No pressure either way.`, "");
    if (r.status === "later") return;
    await log(c.owner, "reactivation", "", dd, "email", r.status, c.email, r.detail);
    out[r.status === "sent" ? "emails" : "skipped"]++;
  }
}

/* 7. texts: Lisa's first text to new leads, follow-ups, "needs time" check-ins.
   Queued in text_outbox; functions/inbox sends them 8am to 8pm where the business is. */
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "").slice(-10);
async function queueText(a: Acct, owner: string, to: string, body: string, key: string, dedupe: string, contactId: string) {
  await rest("text_outbox?on_conflict=owner,dedupe", { method: "POST", headers: { Prefer: "return=minimal,resolution=ignore-duplicates" },
    body: JSON.stringify({ owner, to_phone: digits(to), body: body.slice(0, 1200), kind: "auto:" + key, contact_id: contactId || null, dedupe }) });
}
const NO_TEXT = /^(added by you|imported|added-manually|system-test|do-not-contact|booked online|customer|texted lisa|not interested|needs time)$/i;
const FIRST_KINDS = ["auto:lisa_texts", "auto:calc_text", "auto:find_pro_text"];
async function texts(out: Row) {
  if (!TEXTING) return;
  const now = Date.now();
  /* first text: new leads with a phone and no conversation yet */
  const recent = await rest(`contacts?date_added=gte.${new Date(Math.max(LAUNCH, now - 2 * 864e5)).toISOString()}&date_added=lte.${new Date(now - 60e3).toISOString()}&phone=neq.&select=id,owner,name,phone,email,tags,date_added&order=date_added.asc&limit=300`);
  for (const c of recent) {
    const ph = digits(c.phone), tags: string[] = (c.tags ?? []).map(String);
    if (ph.length !== 10 || sampleName(c.name) || sampleMail(c.email) || tags.some((t) => NO_TEXT.test(t))) continue;
    const a = await acct(c.owner);
    if (!a.texts || !isOn(a, "lisa_texts")) continue;
    if (a.jobs.some((j) => j && digits(j.phone) === ph && ["active", "done"].includes(String(j.status)))) continue;   // already a customer
    const [th, opt] = await Promise.all([
      rest(`lisa_threads?owner=eq.${c.owner}&thread=eq.${ph}&select=id&limit=1`).catch(() => []),
      rest(`text_optouts?owner=eq.${c.owner}&phone=eq.${ph}&active=is.true&select=phone&limit=1`).catch(() => []),
    ]);
    if (th.length || opt.length) continue;   // they've already texted, called or been texted, or said STOP
    const calc = tags.some((t) => /calculator/i.test(t)), pro = tags.some((t) => /find.?a.?pro|quote.?request/i.test(t));
    const key = calc ? "calc_text" : pro ? "find_pro_text" : "lisa_texts";
    if (!isOn(a, key)) continue;
    const biz = a.co.name || "us", fn = first(c.name);
    const body = calc ? `Hi ${fn}, this is ${a.assistant} with ${biz}. Thanks for getting an instant quote! Want us to come out and confirm the numbers with a free inspection?`
      : pro ? `Hi ${fn}, this is ${biz}. Got your quote request, we'll text you shortly.`
      : `Hi ${fn}, this is ${a.assistant} with ${biz}. Thanks for reaching out! What kind of project can we help you with?`;
    const dd = `lt1:${c.id}`;
    await queueText(a, c.owner, ph, body, key, dd, String(c.id));
    // Find a Pro: the owner answers first, Lisa takes over after 4 hours
    await rest("lisa_threads?on_conflict=owner,thread", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ owner: c.owner, thread: ph, contact_id: String(c.id), name: clean(c.name, 80), last_at: new Date().toISOString(), paused_until: pro ? new Date(now + 4 * 3600e3).toISOString() : null }) }).catch(() => {});
    if (pro) await rpc("bp_notify", { p_owner: c.owner, p_kind: "auto_find_pro", p_title: `New quote request: ${clean(c.name, 60) || ph}`.slice(0, 140),
      p_body: `They got a text saying you'll reply shortly. Answer from Texts. ${a.assistant} takes over in 4 hours if you don't.`, p_link: "messaging", p_job: null, p_priority: "high", p_dedupe: "auto:fp:" + c.id, p_audience: "office" }).catch(() => {});
    await log(c.owner, key, "", dd, "text", "sent", ph, "");
    out.texts++;
  }
  /* follow-ups: no answer a day after the first text, then 3 days after; then "needs time" */
  const sent = await rest(`text_outbox?kind=in.(${FIRST_KINDS.join(",")})&status=in.(sent,delivered)&sent_at=gte.${new Date(now - 14 * 864e5).toISOString()}&sent_at=lte.${new Date(now - 864e5).toISOString()}&select=owner,to_phone,contact_id,kind,sent_at&limit=300`).catch(() => []);
  for (const t of sent) {
    const a = await acct(t.owner), key = String(t.kind).slice(5);
    if (!a.texts || !isOn(a, key)) continue;
    const ph = t.to_phone, cid = String(t.contact_id ?? ph), age = now - Date.parse(t.sent_at);
    const [heard, th] = await Promise.all([
      rest(`lisa_messages?owner=eq.${t.owner}&thread=eq.${ph}&role=in.(customer,team)&created_at=gt.${t.sent_at}&select=id&limit=1`).catch(() => []),
      rest(`lisa_threads?owner=eq.${t.owner}&thread=eq.${ph}&select=name,paused_until&limit=1`).catch(() => []),
    ]);
    if (heard.length) continue;
    if (key === "find_pro_text" && age >= 4 * 3600e3 && !await done(t.owner, `fp4:${cid}`)) {
      await rpc("bp_notify", { p_owner: t.owner, p_kind: "auto_find_pro", p_title: `Quote request still waiting: ${clean(th[0]?.name, 60) || ph}`.slice(0, 140),
        p_body: `${a.assistant} is following up with them now.`, p_link: "messaging", p_job: null, p_priority: "normal", p_dedupe: "auto:fp4:" + cid, p_audience: "office" }).catch(() => {});
      await log(t.owner, key, "", `fp4:${cid}`, "alert", "sent", "", "");
    }
    const fn = first(th[0]?.name), biz = a.co.name || "us";
    if (age >= 864e5 && !await done(t.owner, `lt2:${cid}`)) {
      await queueText(a, t.owner, ph, `Hi ${fn}, just checking in. Do you still need help with your project? Happy to set up a free inspection.`, key, `lt2:${cid}`, String(t.contact_id ?? ""));
      await log(t.owner, key, "", `lt2:${cid}`, "text", "sent", ph, ""); out.texts++;
    } else if (age >= 4 * 864e5 && await done(t.owner, `lt2:${cid}`) && !await done(t.owner, `lt3:${cid}`)) {
      await queueText(a, t.owner, ph, `Last check-in from ${biz}. If you ever need us, just text here${a.phone ? " or call " + a.phone : ""}.`, key, `lt3:${cid}`, String(t.contact_id ?? ""));
      await log(t.owner, key, "", `lt3:${cid}`, "text", "sent", ph, ""); out.texts++;
    } else if (age >= 7 * 864e5 && await done(t.owner, `lt3:${cid}`) && !await done(t.owner, `lt4:${cid}`) && t.contact_id) {
      const c = (await rest(`contacts?id=eq.${t.contact_id}&select=tags&limit=1`).catch(() => []))[0];
      if (c) await rest(`contacts?id=eq.${t.contact_id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ tags: Array.from(new Set([...(c.tags ?? []), "Needs time"])) }) }).catch(() => {});
      await log(t.owner, key, "", `lt4:${cid}`, "tag", "sent", "", "no answer: needs time");
    }
  }
  /* "needs more time" (Lisa's close-out): a check-in 30 days later, and Lisa answers again */
  const notes = await rest(`lisa_messages?role=eq.note&meta->>close=eq.needs_time&created_at=gte.${new Date(now - 45 * 864e5).toISOString()}&created_at=lte.${new Date(now - 30 * 864e5).toISOString()}&select=id,owner,thread,created_at&limit=200`).catch(() => []);
  for (const n of notes) {
    const a = await acct(n.owner), dd = `nt:${n.id}`;
    if (!a.texts || !isOn(a, "needs_time") || await done(n.owner, dd)) continue;
    const heard = await rest(`lisa_messages?owner=eq.${n.owner}&thread=eq.${n.thread}&role=eq.customer&created_at=gt.${n.created_at}&select=id&limit=1`).catch(() => []);
    if (heard.length) continue;
    const th = (await rest(`lisa_threads?owner=eq.${n.owner}&thread=eq.${n.thread}&select=name,contact_id&limit=1`).catch(() => []))[0] ?? {};
    await queueText(a, n.owner, n.thread, `Hi ${first(th.name)}, it's ${a.assistant} with ${a.co.name || "us"} checking back in. Still thinking about your project? Happy to set up a free inspection whenever works.`, "needs_time", dd, String(th.contact_id ?? ""));
    await rest(`lisa_threads?owner=eq.${n.owner}&thread=eq.${n.thread}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ paused_until: null }) }).catch(() => {});
    await log(n.owner, "needs_time", "", dd, "text", "sent", n.thread, ""); out.texts++;
  }
}

/* 6. urgent customer messages (the project page's Messages): an alert right away */
const URGENT = /\b(leak(ing|s)?|flood(ing|ed)?|emergency|urgent|asap|water (is )?(coming|pouring)|fire|smoke|sparks?|gas smell|no heat|no power|unsafe|danger|collapsed?|angry|upset|unacceptable|refund|lawyer|attorney|cancel(l?ing)? (the )?(job|contract))\b/i;
async function urgent(out: Row) {
  const since = new Date(Math.max(LAUNCH, Date.now() - 864e5)).toISOString();
  const rows = await rest(`customer_messages?from_customer=is.true&created_at=gte.${since}&select=id,owner,job_id,author,body,created_at&order=created_at.asc&limit=300`);
  for (const m of rows) {
    if (!URGENT.test(String(m.body ?? ""))) continue;
    const a = await acct(m.owner);
    if (!isOn(a, "priority_alert")) continue;
    const dd = `urgent:${m.id}`;
    if (await done(m.owner, dd)) continue;
    const j = a.jobs.find((x) => x && String(x.id) === String(m.job_id)) ?? {};
    if (j.id && isSample(j)) continue;
    await rpc("bp_notify", { p_owner: m.owner, p_kind: "auto_priority", p_title: `Urgent: ${clean(m.author, 40) || N(j)} needs you`.slice(0, 140),
      p_body: `"${clean(m.body, 220)}"${j.id ? " · " + T(j) : ""}`.slice(0, 400), p_link: m.job_id ? `activejobs:${m.job_id}` : "", p_job: m.job_id || null,
      p_priority: "high", p_dedupe: "auto:" + dd, p_audience: "office" }).catch(() => {});
    await log(m.owner, "priority_alert", m.job_id || "", dd, "alert", "sent", "", "");
    out.alerts++;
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
  const out: Row = { alerts: 0, emails: 0, texts: 0, skipped: 0, off: 0, errors: [] as string[] };
  for (const [name, fn] of [["events", events], ["overdue", overdue], ["estimates", estimates], ["appointments", appointments], ["leads", leads], ["urgent", urgent], ["texts", texts]] as const) {
    try { await fn(out); } catch (e) { (out.errors as string[]).push(`${name}: ${String(e).slice(0, 160)}`); }
  }
  return json({ ok: true, ...out });
});
