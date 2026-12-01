// house — BuilderPro's own automations, for BuilderPro's own customers (2026-12-01).
// These used to be workflows W1–W7 in a HighLevel account (docs/GHL-BUILD-GUIDE.md section 1).
// Now BuilderPro runs them itself, and the Command Center's Automations tab shows them
// ("BuilderPro's own").
//
//   house_demo            W1  someone started a sign-up or asked for a walkthrough and didn't finish
//   house_trial           W2  new account: welcome, quick wins, finish checkout, a call task on day 3
//   house_trial_ending    W3  3 days and 1 day before the trial ends
//   house_paid            W4  thank you when they start paying; 30 days later a referral ask
//   house_payment_failed  W5  card failed: day 0, 3 and 7, then a call task
//   house_cancelled       W6  why did you cancel (day 0), what's new (day 30 and 60)
//   house_inactive        W7  hasn't opened BuilderPro in 7 days
//
// Each one is off until switched on in the Command Center (ai_config house_auto, JSON
// { key: switched-on time }). Only things that happen after it was switched on get
// messages, so turning one on never mails old accounts about old news.
// Email from BuilderPro (Resend), replies to support@. Texts once BuilderPro's own business
// number is live (text_numbers of the house owner); functions/inbox sends them 8am–8pm.
// Every send is logged in automation_runs (key house_*), so nothing goes twice.
//
//   timer (pg_cron bp-house, x-cron-key):  { op:"run" }
//   Command Center (ADMIN_EMAILS):         { op:"status" } | { op:"set", key, on }
//                                          { op:"pipeline" } -> both boards: BuilderPro's own customers
//                                          (interested, trial, paid, past due, cancelled) and every
//                                          contractor's leads by stage (the app's Contacts stages)
//
// Deploy with JWT verification off; the checks are here.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const RESEND = Deno.env.get("RESEND_API_KEY") ?? "";
const TEXTING = !!(Deno.env.get("TWILIO_ACCOUNT_SID") ?? "").trim();
const ADMIN_EMAILS = (Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
const SITE = "https://builderpro-os.com";
const APP = `${SITE}/app`;
const WALK = `${SITE}/#walkthrough`;
const FROM = "BuilderPro <updates@builderpro-os.com>";
const REPLY = "support@builderpro-os.com";
const SIGN = "Narek, BuilderPro";
const MAX_EMAILS = 40;
// accounts made before this run only get messages about what changes from now on
const HOUSE_START = Date.parse("2026-12-01T20:00:00Z");

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-key", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const sbH = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
async function rest(path: string, init: RequestInit = {}): Promise<Row[]> {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...sbH, ...(init.headers ?? {}) } });
  if (!r.ok) throw new Error(`${path.split("?")[0]} ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const t = await r.text(); try { const d = t ? JSON.parse(t) : []; return Array.isArray(d) ? d : [d]; } catch { return []; }
}
const clean = (s: unknown, n: number) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
const first = (s: unknown) => clean(s, 80).split(/\s+/)[0] || "there";
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "").slice(-10);
const DAY = 864e5;
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Los_Angeles" });

export const KEYS = ["house_demo", "house_trial", "house_trial_ending", "house_paid", "house_payment_failed", "house_cancelled", "house_inactive"] as const;
type Key = typeof KEYS[number];

/* ---------- switches ---------- */
async function cfg(key: string): Promise<string> {
  return String((await rest(`ai_config?key=eq.${key}&select=value`).catch(() => []))[0]?.value ?? "");
}
async function switches(): Promise<Record<string, string>> {
  try { const v = JSON.parse(await cfg("house_auto") || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}
async function setSwitch(key: string, on: boolean) {
  const s = await switches();
  if (on) s[key] = s[key] || new Date().toISOString(); else delete s[key];
  await rest("ai_config?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key: "house_auto", value: JSON.stringify(s) }) });
  return s;
}

/* ---------- sending ---------- */
let sent = 0;
function page(text: string, button = "", link = ""): string {
  const e = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const F = "font-family:Arial,Helvetica,sans-serif;";
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f4f6f9"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f6f9"><tr><td align="center" style="padding:24px 12px">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid #e1e6ee;border-radius:12px">`
    + `<tr><td style="padding:24px 28px 4px;${F}font-size:18px;font-weight:bold;color:#001530">BuilderPro</td></tr>`
    + `<tr><td style="padding:10px 28px 8px;${F}font-size:15px;line-height:1.55;color:#1f2937">${e(text).replace(/\n/g, "<br>")}</td></tr>`
    + (link ? `<tr><td style="padding:12px 28px 8px"><a href="${e(link)}" style="display:inline-block;background:#006fff;color:#ffffff;${F}font-size:15px;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:8px">${e(button)}</a></td></tr>` : "")
    + `<tr><td style="padding:12px 28px 24px;${F}font-size:12px;line-height:1.5;color:#6b7280">Just reply to this email to reach us.</td></tr></table></td></tr></table></body></html>`;
}
async function mail(to: string, subject: string, text: string, button = "", link = ""): Promise<{ status: string; detail: string }> {
  if (!RESEND) return { status: "skipped", detail: "email isn't set up" };
  if (!EMAIL.test(to)) return { status: "skipped", detail: "no email" };
  if (sent >= MAX_EMAILS) return { status: "later", detail: "run limit" };
  sent++;
  try {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY, subject, html: page(text, button, link), text: text + (link ? "\n\n" + link : "") }), signal: AbortSignal.timeout(10000) });
    if (r.ok) return { status: "sent", detail: "" };
    const d = await r.json().catch(() => ({}));
    return { status: "failed", detail: clean(d?.message ?? r.status, 160) };
  } catch (e) { return { status: "failed", detail: clean(String(e), 120) }; }
}
type Ctx = { house: string; number: boolean; on: Record<string, string>; out: Row; stop: boolean };
async function done(owner: string, dedupe: string): Promise<Row | null> {
  return (await rest(`automation_runs?owner=eq.${owner}&dedupe=eq.${encodeURIComponent(dedupe)}&select=id,created_at&limit=1`).catch(() => []))[0] ?? null;
}
async function log(owner: string, key: Key, dedupe: string, channel: string, status: string, to: string, detail: string) {
  await rest("automation_runs?on_conflict=owner,dedupe", { method: "POST", headers: { Prefer: "return=minimal,resolution=ignore-duplicates" },
    body: JSON.stringify({ owner, key, dedupe, channel, status, to_addr: to.slice(0, 160), detail: detail.slice(0, 300) }) }).catch(() => {});
}
/* one step: an email (and a text when BuilderPro's number is live), once */
async function step(c: Ctx, owner: string, key: Key, dedupe: string, to: { email: string; phone: string }, subject: string, text: string, opts: { button?: string; link?: string; sms?: string } = {}) {
  if (c.stop || await done(owner, dedupe)) return;
  const r = await mail(clean(to.email, 160).toLowerCase(), subject, `${text}\n\n${SIGN}`, opts.button, opts.link);
  if (r.status === "later") { c.stop = true; return; }
  await log(owner, key, dedupe, "email", r.status, to.email, r.detail);
  c.out[r.status === "sent" ? "emails" : "skipped"]++;
  const ph = digits(to.phone);
  if (opts.sms && c.number && ph.length === 10 && !await done(c.house, dedupe + ":t")) {
    await rest("text_outbox?on_conflict=owner,dedupe", { method: "POST", headers: { Prefer: "return=minimal,resolution=ignore-duplicates" },
      body: JSON.stringify({ owner: c.house, to_phone: ph, body: opts.sms.slice(0, 600), kind: "auto:" + key, dedupe: "house:" + dedupe }) }).catch(() => {});
    await log(c.house, key, dedupe + ":t", "text", "sent", ph, "");
    c.out.texts++;
  }
}
/* a task for you in the Command Center (Support) */
async function task(c: Ctx, owner: string, key: Key, dedupe: string, email: string, subject: string, body: string) {
  if (await done(owner, dedupe)) return;
  await rest("support_requests", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ owner, email, kind: "house_task", subject, body }) }).catch(() => {});
  await log(owner, key, dedupe, "alert", "sent", "", "task in Support");
  c.out.tasks++;
}
const isOn = (c: Ctx, key: Key, since: number) => !!c.on[key] && since >= Date.parse(c.on[key]);

/* ---------- the automations ---------- */
async function run(): Promise<Row> {
  const on = await switches();
  const out: Row = { emails: 0, texts: 0, tasks: 0, skipped: 0, errors: [] as string[] };
  if (!Object.keys(on).length) return { ...out, off: true };
  const owners = (await cfg("ghl_house_owners")).split(",").map((x) => x.trim()).filter(Boolean);
  const house = (await cfg("house_owner")) || owners[0] || "";
  if (!house) return { ...out, error: "no house owner (ai_config house_owner)" };
  const number = TEXTING && (await rest(`text_numbers?owner=eq.${house}&live=is.true&select=number&limit=1`).catch(() => [])).length > 0;
  const c: Ctx = { house, number, on, out, stop: false };
  const now = Date.now();

  const accts = (await rest("accounts?select=user_id,email,full_name,business,phone,plan,status,trial_ends_at,created_at,last_seen_at,house_state,checkout_url,price_monthly&order=created_at.desc&limit=1000"))
    .filter((a) => !owners.includes(String(a.user_id)) && !/@(example\.(com|org|net)|test\.com)$/i.test(String(a.email)));
  const emails = new Set(accts.map((a) => String(a.email).toLowerCase()));

  for (const a of accts) {
    if (c.stop) break;
    try {
      // each status has an episode: when it started. Seen for the first time on an older account: no messages
      let hs = (a.house_state && typeof a.house_state === "object") ? a.house_state : null;
      if (!hs || hs.status !== a.status) {
        const made = Date.parse(a.created_at);
        hs = { status: a.status, since: new Date(hs ? now : (made >= HOUSE_START ? made : now)).toISOString(), seeded: !hs && made < HOUSE_START };
        await rest(`accounts?user_id=eq.${a.user_id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ house_state: hs }) });
      }
      if (hs.seeded) continue;
      const since = Date.parse(hs.since), age = now - since, uid = String(a.user_id), to = { email: a.email, phone: a.phone }, fn = first(a.full_name);
      const made = Date.parse(a.created_at), ageAcct = now - made;

      if (a.status === "trial" || a.status === "checkout") {
        // W2 welcome and setup help, counted from the day the account was made
        if (isOn(c, "house_trial", made)) {
          await step(c, uid, "house_trial", `ht0:${uid}`, to, "Welcome to BuilderPro",
            `Hi ${fn}, welcome to BuilderPro! Your account is ready. Sign in any time at builderpro-os.com/app, on your computer or your phone.\n\nThe three things that make the biggest difference this week:\n1. Tell Lisa about your services and prices on the AI page, then tap Publish.\n2. Add your first project. Your customer gets their own project page.\n3. Invite your crew so they can clock in from their phones.\n\nAny questions, just reply.`,
            { button: "Open BuilderPro", link: APP, sms: `Hi ${fn}, it's BuilderPro. Your account is ready: ${APP} Reply here any time with questions.` });
          if (a.status === "checkout" && ageAcct >= 3600e3)
            await step(c, uid, "house_trial", `htc:${uid}`, to, "Finish starting your free trial",
              `Hi ${fn}, your BuilderPro account is saved, but the card step wasn't finished. Add a card to start your free trial. You won't be charged until the trial ends, and you can cancel any time.`,
              { button: "Finish checkout", link: a.checkout_url || APP });
          if (ageAcct >= 2 * DAY) {
            const todo = await setupLeft(uid);
            if (todo.length) await step(c, uid, "house_trial", `ht2:${uid}`, to, "Quick wins for your first week",
              `Hi ${fn}, a couple of quick wins that take about 10 minutes each:\n${todo.map((t, i) => `${i + 1}. ${t}`).join("\n")}`,
              { button: "Open BuilderPro", link: APP, sms: `Quick win today: ${todo[0]} ${APP}` });
          }
          if (ageAcct >= 3 * DAY) await task(c, uid, "house_trial", `ht3:${uid}`, a.email, `Call ${clean(a.full_name, 60) || a.business}: how's setup going?`,
            `${a.business} (${a.plan}) is on day 3 of the trial.\nPhone: ${a.phone || "none"}\nEmail: ${a.email}\nStill to do: ${(await setupLeft(uid)).join("; ") || "nothing, they've done the basics"}`);
          if (ageAcct >= 5 * DAY) await step(c, uid, "house_trial", `ht5:${uid}`, to, "Put BuilderPro on your phone",
            `Hi ${fn}, BuilderPro works like an app on your phone. Open builderpro-os.com/app in Safari (iPhone) or Chrome (Android) and tap Add to Home Screen. Your crew can do the same to clock in and see their jobs.`,
            { button: "Open BuilderPro", link: APP, sms: `Tip: open ${APP} on your phone and tap Add to Home Screen. It works like an app.` });
        }
        // W3 trial ending
        const end = Date.parse(a.trial_ends_at), left = end - now;
        if (isOn(c, "house_trial_ending", Math.max(made, end - 3 * DAY)) && left > 0) {
          const card = a.status === "trial";
          if (left <= 3 * DAY) await step(c, uid, "house_trial_ending", `te3:${uid}:${a.trial_ends_at}`, to, "Your BuilderPro trial ends in 3 days",
            card ? `Hi ${fn}, your free trial ends ${dayOf(a.trial_ends_at)}. You keep everything you've set up when it switches to your plan ($${a.price_monthly}/month). Questions? Just reply.`
              : `Hi ${fn}, your free trial ends ${dayOf(a.trial_ends_at)}, and there's no card on file yet. Add one to keep your account and everything in it.`,
            { button: card ? "Open BuilderPro" : "Add a card", link: card ? APP : (a.checkout_url || APP), sms: `Hi ${fn}, your BuilderPro trial ends in 3 days. ${card ? "You keep everything when it switches to paid." : "Add a card to keep your account: " + (a.checkout_url || APP)} Questions? Just reply.` });
          if (left <= DAY) await step(c, uid, "house_trial_ending", `te1:${uid}:${a.trial_ends_at}`, to, "Last day of your trial",
            `Hi ${fn}, tomorrow is the last day of your BuilderPro trial. Anything I can help with before then? Just reply.`,
            { sms: `Last day of your BuilderPro trial tomorrow. Anything I can help with before then?` });
        }
      }
      if (a.status === "active" && isOn(c, "house_paid", since)) {
        // W4 thank you, then 30 days later a referral ask
        await step(c, uid, "house_paid", `pd0:${uid}`, to, "Thanks for choosing BuilderPro",
          `Hi ${fn}, thank you for choosing BuilderPro! Your plan is active. If anything ever isn't working the way you need, reply to this email and you'll get a real person.`);
        const p0 = await done(uid, `pd0:${uid}`);
        if (p0 && now - Date.parse(p0.created_at) >= 30 * DAY) await step(c, uid, "house_paid", `pd30:${uid}`, to, "How's BuilderPro working for you?",
          `Hi ${fn}, you've had BuilderPro for a month now. How's it working for you? If it's helping, the best thanks is telling another contractor about it: builderpro-os.com. And if something's missing, reply and tell me.`,
          { sms: `Hi ${fn}, how's BuilderPro working for you? If it's helping, send another contractor our way: builderpro-os.com` });
      }
      if (a.status === "past_due" && isOn(c, "house_payment_failed", since)) {
        // W5 card failed
        await step(c, uid, "house_payment_failed", `pf0:${uid}:${hs.since}`, to, "Your payment didn't go through",
          `Hi ${fn}, your last BuilderPro payment didn't go through. Nothing is paused yet. Update your card in BuilderPro under Settings > Plan & billing.`,
          { button: "Update my card", link: APP });
        if (age >= 3 * DAY) await step(c, uid, "house_payment_failed", `pf3:${uid}:${hs.since}`, to, "Your card still needs updating",
          `Hi ${fn}, your BuilderPro card still didn't go through. Update it under Settings > Plan & billing so nothing pauses.`,
          { button: "Update my card", link: APP, sms: `Hey ${fn}, your BuilderPro card didn't go through. Update it here so nothing pauses: ${APP}` });
        if (age >= 7 * DAY) {
          await step(c, uid, "house_payment_failed", `pf7:${uid}:${hs.since}`, to, "Please update your card",
            `Hi ${fn}, it's been a week and your BuilderPro payment still hasn't gone through. Update your card under Settings > Plan & billing, or reply if something's wrong.`,
            { button: "Update my card", link: APP, sms: `Hi ${fn}, your BuilderPro payment still hasn't gone through. Update your card: ${APP}` });
          await task(c, uid, "house_payment_failed", `pft:${uid}:${hs.since}`, a.email, `Call ${clean(a.full_name, 60) || a.business} about payment`,
            `${a.business}'s card has failed for a week.\nPhone: ${a.phone || "none"}\nEmail: ${a.email}`);
        }
      }
      if (a.status === "cancelled" && isOn(c, "house_cancelled", since)) {
        // W6 why, then what's new
        await step(c, uid, "house_cancelled", `cx0:${uid}:${hs.since}`, to, "One quick question",
          `Hi ${fn}, sorry to see you go. One quick question, if you don't mind: what made you cancel? Just reply with a line. It really helps.`);
        if (age >= 30 * DAY) await step(c, uid, "house_cancelled", `cx30:${uid}:${hs.since}`, to, "We've added a lot since you left",
          `Hi ${fn}, we've added a lot to BuilderPro since you left. Want a quick look? Book a 20-minute walkthrough any time.`,
          { button: "Book a walkthrough", link: WALK, sms: `Hey ${fn}, we've added a lot to BuilderPro since you left. Want a quick look? ${WALK}` });
        if (age >= 60 * DAY) await step(c, uid, "house_cancelled", `cx60:${uid}:${hs.since}`, to, "Still open to a quick look?",
          `Hi ${fn}, last note from me: if BuilderPro could help this season, a 20-minute walkthrough shows everything new. No pressure either way.`,
          { button: "Book a walkthrough", link: WALK });
      }
      if ((a.status === "trial" || a.status === "active") && c.on.house_inactive) {
        // W7 not using it: 7 to 30 days since they last opened BuilderPro, once per absence
        const seen = Date.parse(a.last_seen_at || a.created_at);
        if (now - seen >= 7 * DAY && now - seen < 30 * DAY)
          await step(c, uid, "house_inactive", `in:${uid}:${a.last_seen_at || a.created_at}`, to, "Want help getting set up?",
            `Hi ${fn}, I haven't seen you in BuilderPro this week. Want 15 minutes on a call to get it set up the way you work? Book a time, or just reply.`,
            { button: "Book 15 minutes", link: WALK, sms: `Hi ${fn}, haven't seen you in BuilderPro this week. Want 15 minutes on a call to get it set up the way you work? ${WALK}` });
      }
    } catch (e) { (out.errors as string[]).push(`${a.email}: ${String(e).slice(0, 120)}`); }
  }

  // W1: started a sign-up (or asked for a walkthrough) 45 minutes ago and has no account
  if (on.house_demo && !c.stop) {
    const rows = await rest(`signup_interest?created_at=gte.${new Date(Math.max(Date.parse(on.house_demo), now - 7 * DAY)).toISOString()}&created_at=lte.${new Date(now - 45 * 6e4).toISOString()}&select=email,name,phone,plan,source,business,created_at&limit=200`).catch(() => []);
    for (const s of rows) {
      if (c.stop) break;
      const em = String(s.email).toLowerCase();
      if (emails.has(em) || /@(example\.(com|org|net)|test\.com)$/i.test(em)) continue;
      const fn = first(s.name), walk = s.source === "walkthrough", to = { email: em, phone: s.phone };
      await step(c, house, "house_demo", `dm0:${em}`, to, walk ? "Your BuilderPro walkthrough" : "Want a quick look at BuilderPro?",
        `Hi ${fn}, it's Narek from BuilderPro. ${walk ? "Thanks for asking for a walkthrough. I'll call you to find a time, or reply with one that works." : "Saw you started signing up. Want me to walk you through it this week? It takes 20 minutes."}\n\nWhat BuilderPro does for you:\n- Lisa answers your calls and texts and books the inspection\n- Estimates to paid in one place\n- Your crew on their phones: jobs, photos, clock-in`,
        { button: walk ? "" : "Book a walkthrough", link: walk ? "" : WALK, sms: `Hi ${fn}, it's Narek from BuilderPro. ${walk ? "Thanks for asking for a walkthrough! When's a good time this week?" : "Saw you wanted a look. Want me to walk you through it this week? " + WALK}` });
      const d0 = await done(house, `dm0:${em}`);
      if (d0 && now - Date.parse(d0.created_at) >= DAY && !walk)
        await step(c, house, "house_demo", `dm1:${em}`, to, "Still want that walkthrough?",
          `Hi ${fn}, still want that walkthrough? It takes 20 minutes, and you can start your free trial any time at builderpro-os.com.`,
          { button: "Book a walkthrough", link: WALK, sms: `Still want that BuilderPro walkthrough? Takes 20 min: ${WALK}` });
    }
  }
  return out;
}

/* what a new account hasn't done yet, in the order that helps most */
async function setupLeft(uid: string): Promise<string[]> {
  const [br, pf, tm] = await Promise.all([
    rest(`ai_brain?owner=eq.${uid}&select=published_at,services&limit=1`).catch(() => []),
    rest(`portal_finance?owner=eq.${uid}&select=jobs&limit=1`).catch(() => []),
    rest(`team_members?owner=eq.${uid}&select=member&limit=1`).catch(() => []),
  ]);
  const jobs = (Array.isArray(pf[0]?.jobs) ? pf[0].jobs : []).filter((j: Row) => j && !j.sample && !/\((sample|test)\)/i.test(String(j.name ?? "")));
  const out: string[] = [];
  if (!br[0]?.published_at) out.push("Tell Lisa your services and prices on the AI page, then tap Publish.");
  if (!jobs.length) out.push("Add your first project. Your customer gets their own project page.");
  if (!tm.length) out.push("Invite your crew under Settings > Team so they can clock in from their phones.");
  return out;
}

/* ---------- the Command Center's two pipeline boards ---------- */
const TAG = (t: unknown) => String(t ?? "").toLowerCase().trim().replace(/\s+/g, "-");
/* a lead's stage, the same order as the app's Contacts page (bpStageOf in app.html) */
function leadStage(tags: unknown): string {
  const t = (Array.isArray(tags) ? tags : []).map(TAG), has = (x: string) => t.includes(x);
  if (has("job-complete") || has("paid-in-full") || has("final-sent")) return "done";
  if (has("deposit-sent") || has("estimate-accepted") || has("customer") || has("won")) return "won";
  if (has("not-interested")) return "lost";
  if (has("needs-time")) return "later";
  if (has("estimate-sent") || has("estimate")) return "quoted";
  if (has("inspection-booked") || has("booked") || has("booked-online")) return "booked";
  if (has("contacted") || has("missed-call") || has("missed-call-no-response") || has("texted-lisa")) return "contacted";
  return "new";
}
async function pipeline(): Promise<Row> {
  const owners = (await cfg("ghl_house_owners")).split(",").map((x) => x.trim()).filter(Boolean);
  const now = Date.now(), since = new Date(now - 180 * DAY).toISOString();
  const [accts, interest, contacts, settings] = await Promise.all([
    rest("accounts?select=user_id,email,full_name,business,plan,status,price_monthly,created_at,trial_ends_at,house_state,last_seen_at,pilot&order=created_at.desc&limit=1000"),
    rest(`signup_interest?created_at=gte.${new Date(now - 60 * DAY).toISOString()}&select=email,name,business,plan,source,created_at&order=created_at.desc&limit=300`).catch(() => []),
    rest(`contacts?date_added=gte.${since}&select=id,owner,name,tags,date_added,updated_at&order=date_added.desc&limit=3000`).catch(() => []),
    rest("client_settings?select=user_id,data->company->>name&limit=2000").catch(() => []),
  ]);
  const biz = new Map<string, string>();
  for (const x of settings) if (x.name) biz.set(String(x.user_id), clean(x.name, 80));
  for (const a of accts) biz.set(String(a.user_id), clean(a.business, 80) || biz.get(String(a.user_id)) || "");
  const emails = new Set(accts.map((a) => String(a.email).toLowerCase()));
  const customers = accts.filter((a) => !owners.includes(String(a.user_id))).map((a) => ({
    id: a.user_id, name: clean(a.business, 80) || a.email, who: clean(a.full_name, 80), email: a.email, plan: a.plan, price: a.price_monthly, pilot: !!a.pilot,
    stage: a.status === "checkout" ? "trial" : a.status, card: a.status !== "checkout", since: a.house_state?.since || a.created_at,
    trial_ends: a.trial_ends_at, seen: a.last_seen_at, test: /\+[^@]*@|@(example\.(com|org|net)|test\.com)$/i.test(String(a.email)),
  }));
  for (const s of interest) if (!emails.has(String(s.email).toLowerCase()))
    customers.push({ id: "i:" + s.email, name: clean(s.business, 80) || clean(s.name, 80) || s.email, who: clean(s.name, 80), email: s.email, plan: s.plan, price: 0, pilot: false,
      stage: "interested", card: false, since: s.created_at, trial_ends: null, seen: null, test: /@(example\.(com|org|net)|test\.com)$/i.test(String(s.email)), walk: s.source === "walkthrough" });
  const leads = contacts.filter((c) => !/\((sample|test|demo)\)/i.test(String(c.name ?? "")) && !(c.tags ?? []).map(TAG).includes("system-test"))
    .map((c) => ({ id: c.id, name: clean(c.name, 80) || "No name", account: biz.get(String(c.owner)) || "", owner: c.owner, stage: leadStage(c.tags), added: c.date_added, moved: c.updated_at || c.date_added }));
  const accounts = [...new Set(leads.map((l) => l.owner))].map((o) => ({ id: o, name: biz.get(String(o)) || "Account" })).sort((x, y) => x.name.localeCompare(y.name));
  return { customers, leads, accounts };
}

async function admin(req: Request): Promise<boolean> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || !ADMIN_EMAILS.length) return false;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: SB_ANON || SB_SERVICE } });
  if (!r.ok) return false;
  return ADMIN_EMAILS.includes(String((await r.json())?.email ?? "").toLowerCase());
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false }, 405);
  let b: Row = {}; try { b = await req.json(); } catch { /* none */ }
  if (b.op === "run") {
    const key = req.headers.get("x-cron-key") || "", want = await cfg("cron_key");
    if (!key || !want || key !== want) return json({ ok: false, error: "unauthorized" }, 401);
    sent = 0;
    try { return json({ ok: true, ...(await run()) }); } catch (e) { return json({ ok: false, error: String(e).slice(0, 200) }, 500); }
  }
  if (!(await admin(req))) return json({ ok: false, error: "not authorized" }, 403);
  if (b.op === "status") {
    const owners = (await cfg("ghl_house_owners")).split(",").map((x) => x.trim()).filter(Boolean);
    const house = (await cfg("house_owner")) || owners[0] || "";
    const number = house ? (await rest(`text_numbers?owner=eq.${house}&live=is.true&select=number&limit=1`).catch(() => []))[0]?.number ?? "" : "";
    return json({ ok: true, on: await switches(), mail: !!RESEND, number: TEXTING ? number : "" });
  }
  if (b.op === "pipeline") return json({ ok: true, ...(await pipeline()) });
  if (b.op === "set" && (KEYS as readonly string[]).includes(String(b.key))) return json({ ok: true, on: await setSwitch(String(b.key), !!b.on) });
  return json({ ok: false, error: "unknown op" }, 400);
});
