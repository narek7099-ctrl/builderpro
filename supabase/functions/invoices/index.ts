// invoices — invoices kept in BuilderPro (2026-12-01), replacing HighLevel invoices.
//
// Signed in (owner or office; the same request shape the old ghl-invoice took, so the
// estimate/invoice builder, payment plans and the offline outbox work unchanged):
//   { action:"create", contactId, contactName, phone?, email?, title, amount, items?:[{name,description,qty,amount}],
//     discount?, description?, dueDays?, send:"sms"|"email"|"both", jobId?, kind?, estimateId? }
//        -> { ok, id, number, link, sent, reason? }
//   { action:"list" }   -> { ok, items:[{ id, number, name, total, paid, due, status, contact, createdAt, dueDate, link, kind, jobId }] }
//                          send:"none" makes the invoice and its link without emailing or texting anyone (a QR code shown in person)
//   { op:"check", id, deep? } -> { ok, status, paid, due, viewed, paying, clearing }   where one invoice stands (the QR screen
//                          watches it). paying: the customer is on Stripe's page; clearing (deep): a bank payment is on its way
//   key on create: the same key again gives the same invoice (a retry after a dropped connection)
// Signed in as an employee (role crew, 2026-12-25): create with a jobId they're assigned to, check and void what they made,
//   and status. Names, phone and email come from the job, never from the request. Nothing is sent to anyone.
//   { op:"resend", id }                      -> { ok, sent, reason? }   the same link again (a reminder)
//   { op:"void", id }                        -> { ok }
//   { op:"mark_paid", id, amount?, method? } -> { ok }   cash, check or Zelle the contractor took in person
//   { op:"status" }                          -> { ok, mailer, stripe }   can it email, can customers pay by card
// Server to server (header x-bp-internal = the service key): { action:"create", owner, ... } from estimate-options.
// Public (the token in the link is the credential):
//   { op:"get", token }   -> what the customer sees (first open marks it viewed and tells the contractor)
//   { op:"pay", token }   -> { ok, url }  Stripe Checkout for the open balance, on the contractor's OWN
//                            Stripe (a direct charge, no fee taken); stripe-webhook marks it paid.
//
// The customer's page is builderpro-os.com/#inv=<token> (portal/invpage.js).
// Email goes out through Resend in the contractor's name, with replies going to the contractor.
// Texting: not until the business texting number is approved; until then a text-only send
// returns sent:false and the link, and the app offers to copy it.
//
// Deploy: supabase functions deploy invoices --no-verify-jwt   (the public view has no login)
// Secrets: RESEND_API_KEY, STRIPE_SECRET_KEY (already set for supply orders and payments).
//          INVOICE_FROM optional ("Invoices <invoices@builderpro-os.com>").

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM = Deno.env.get("INVOICE_FROM") || "Invoices <invoices@builderpro-os.com>";
const SK = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const SITE = (Deno.env.get("PORTAL_URL") || "https://builderpro-os.com/").replace(/\/?$/, "/");
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
type Row = Record<string, any>;
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const sbH = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };
const rest = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...sbH, ...(init.headers ?? {}) } });
const one = async (path: string): Promise<Row | null> => { const r = await rest(path).catch(() => null); return r && r.ok ? ((await r.json())?.[0] ?? null) : null; };
const clean = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOK = /^[a-f0-9]{40}$/;
const money = (n: number) => "$" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const link = (token: string) => `${SITE}#inv=${token}`;
const now = () => new Date().toISOString();

/* ---------- who is asking ---------- */
async function caller(req: Request): Promise<{ owner: string; uid: string; role: string; jwt: string; name: string } | null> {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt || jwt.split(".").length !== 3) return null;
  let uid = "";
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${jwt}` } });
    uid = r.ok ? String((await r.json())?.id ?? "") : "";
  } catch { /* below */ }
  if (!UUID.test(uid)) return null;
  const tm = await one(`team_members?member=eq.${uid}&accepted_at=not.is.null&select=owner,role,name&limit=1`);
  if (tm && tm.role !== "office" && tm.role !== "crew") return null;   // subs don't bill customers
  return { owner: String(tm?.owner ?? uid), uid, role: tm ? String(tm.role) : "owner", jwt, name: clean(tm?.name, 80) };
}
const hits = new Map<string, { n: number; at: number }>();
function allow(key: string, max: number, windowMs = 3600_000): boolean {
  const t = Date.now(), h = hits.get(key);
  if (!h || t - h.at > windowMs) { hits.set(key, { n: 1, at: t }); return true; }
  h.n += 1; return h.n <= max;
}

/* ---------- the contractor's brand ---------- */
async function company(owner: string): Promise<Row> {
  const s = await one(`client_settings?user_id=eq.${owner}&select=data&limit=1`);
  const co = (s?.data?.company ?? {}) as Row;
  const hex = /^#[0-9a-f]{6}$/i.test(String(co.brandColor ?? "")) ? String(co.brandColor) : "";
  const lg = String(co.logoUrl ?? "");
  return { name: clean(co.name, 80), phone: clean(co.phone, 30), email: clean(co.email, 120), address: clean(co.address, 160),
    logo: /^https:\/\//i.test(lg) && lg.length < 2000 ? lg : "", color: hex, license: clean(co.license, 40) };
}
async function stripeRow(owner: string): Promise<Row | null> {
  return await one(`stripe_accounts?owner=eq.${owner}&select=account_id,charges_enabled,currency&limit=1`);
}

/* ---------- email in the contractor's name ---------- */
function esc(s: string) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function mailHtml(co: Row, lines: string[], button: string, url: string, foot = ""): string {
  const F = "font-family:Arial,Helvetica,sans-serif;";
  const top = co.logo ? `<img src="${esc(co.logo)}" alt="${esc(co.name || "")}" height="48" style="display:block;height:auto;max-height:48px;max-width:220px;border:0">`
    : `<span style="${F}font-size:18px;font-weight:bold;color:#001530">${esc(co.name || "Your contractor")}</span>`;
  const c = co.color || "#006fff";
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f4f6f9">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f6f9"><tr><td align="center" style="padding:24px 12px">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid #e1e6ee;border-radius:12px">`
    + `<tr><td style="padding:24px 28px 6px">${top}</td></tr>`
    + lines.map((l) => `<tr><td style="padding:6px 28px;${F}font-size:15px;line-height:1.55;color:#1f2937">${l}</td></tr>`).join("")
    + `<tr><td style="padding:16px 28px 8px"><a href="${esc(url)}" style="display:inline-block;background:${c};color:#ffffff;${F}font-size:15px;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:8px">${esc(button)}</a></td></tr>`
    + `<tr><td style="padding:4px 28px 18px;${F}font-size:12px;line-height:1.5;color:#6b7280">Button not working? Open this link:<br><a href="${esc(url)}" style="color:#006fff;word-break:break-all">${esc(url)}</a></td></tr>`
    + (foot ? `<tr><td style="padding:0 28px 22px;${F}font-size:12px;line-height:1.5;color:#6b7280">${foot}</td></tr>` : "")
    + `</table></td></tr></table></body></html>`;
}
async function sendMail(co: Row, to: string, subject: string, html: string): Promise<{ sent: boolean; reason?: string }> {
  if (!RESEND_KEY) return { sent: false, reason: "no_mailer" };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { sent: false, reason: "no_email" };
  const addr = (FROM.match(/<([^>]+)>/) ?? ["", FROM])[1];
  const from = co.name ? `${String(co.name).replace(/[<>"]/g, "").slice(0, 60)} <${addr}>` : FROM;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], reply_to: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(co.email || "") ? co.email : undefined, subject, html }),
      signal: AbortSignal.timeout(10000),
    });
    if (r.ok) return { sent: true };
    const d = await r.json().catch(() => ({}));
    return { sent: false, reason: "mail_failed: " + clean(d?.message ?? r.status, 120) };
  } catch (e) { return { sent: false, reason: "mail_failed: " + clean(String(e), 80) }; }
}
async function deliver(inv: Row, co: Row, reminder = false): Promise<{ sent: boolean; reason?: string }> {
  const due = r2(Number(inv.total) - Number(inv.paid));
  const biz = co.name || "Your contractor";
  const first = clean(inv.customer, 80).split(/\s+/)[0] || "there";
  const dueTxt = inv.due_date ? new Date(inv.due_date + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
  const lines = [
    `Hi ${esc(first)},`,
    reminder ? `A friendly reminder: invoice #${inv.number}${inv.title ? " (" + esc(inv.title) + ")" : ""} for <b>${money(due)}</b> is still open${dueTxt ? ", due " + esc(dueTxt) : ""}.`
      : `Here's your invoice #${inv.number}${inv.title ? " for " + esc(inv.title) : ""}: <b>${money(due)}</b>${dueTxt ? ", due " + esc(dueTxt) : ""}.`,
    `You can see the details and pay securely online.`,
  ];
  const foot = `${esc(biz)}${co.phone ? " · " + esc(co.phone) : ""}${co.email ? " · Reply to this email to reach us." : ""}`;
  const subject = (reminder ? "Reminder: " : "") + `Invoice #${inv.number} from ${biz} · ${money(due)}`;
  const want = String(inv.via || "email");
  if (want === "sms") return { sent: false, reason: "no_texting" };
  return await sendMail(co, String(inv.email || ""), subject, mailHtml(co, lines, "View & pay invoice", link(inv.token), foot));
}

/* ---------- what the customer sees ---------- */
function forCustomer(inv: Row, co: Row, canPay: boolean) {
  return {
    number: inv.number, title: inv.title, kind: inv.kind, items: inv.items, subtotal: Number(inv.subtotal), discount: Number(inv.discount),
    total: Number(inv.total), paid: Number(inv.paid), due: r2(Number(inv.total) - Number(inv.paid)), status: inv.status,
    dueDate: inv.due_date, issued: inv.sent_at || inv.created_at, note: inv.note, customer: inv.customer, paidAt: inv.paid_at,
    business: { name: co.name, phone: co.phone, email: co.email, address: co.address, logo: co.logo, color: co.color, license: co.license },
    canPay,
  };
}
async function notify(owner: string, title: string, body: string, dedupe: string, priority = "normal") {
  await rest("rpc/bp_notify", { method: "POST", body: JSON.stringify({ p_owner: owner, p_kind: "invoice", p_title: title, p_body: body, p_link: "invoices", p_job: null, p_priority: priority, p_dedupe: dedupe, p_audience: "office" }) }).catch(() => {});
}

/* ---------- create ---------- */
function linesOf(b: Row, title: string, amount: number) {
  const raw = Array.isArray(b.items) ? (b.items as Row[]).slice(0, 80) : [];
  const items = raw.map((it) => ({
    name: clean(it?.name, 120) || "Item", description: clean(it?.description ?? "", 300),
    qty: Math.max(0.01, r2(Number(it?.qty ?? 1)) || 1), amount: r2(Math.max(0, Number(it?.amount ?? 0))),
  })).filter((it) => it.amount > 0);
  if (!items.length) return [{ name: title || "Invoice", description: clean(b.description, 300), qty: 1, amount: r2(amount) }];
  return items;
}
async function create(b: Row, who: { owner: string; uid: string }) {
  if (!allow("create:" + who.owner, 120)) return json({ ok: false, error: "That's a lot of invoices in an hour. Try again a bit later." }, 429);
  const title = clean(b.title, 140) || "Invoice";
  const items = linesOf(b, title, Number(b.amount));
  const subtotal = r2(items.reduce((t, it) => t + r2(it.qty * it.amount), 0));
  const discount = Math.min(subtotal, r2(Math.max(0, Number(b.discount ?? 0))));
  const total = r2(subtotal - discount);
  if (!(total > 0)) return json({ ok: false, error: "The invoice is $0. Add a line or an amount." });
  if (total > 9_999_999) return json({ ok: false, error: "That amount is too large." });
  const via = ["sms", "email", "both"].includes(String(b.send)) ? String(b.send) : "email";
  const kind = ["deposit", "progress", "final", "full"].includes(String(b.kind)) ? String(b.kind)
    : /^deposit/i.test(title) ? "deposit" : /^final/i.test(title) ? "final" : /^progress|payment \d/i.test(title) ? "progress" : "full";
  const days = Math.min(365, Math.max(0, Math.round(Number(b.dueDays ?? 14)) || 0));
  const dueDate = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  const token = [...crypto.getRandomValues(new Uint8Array(20))].map((x) => x.toString(16).padStart(2, "0")).join("");
  let saved: Row | null = null;
  const key = /^[a-f0-9]{16,64}$/.test(String(b.key ?? "")) ? String(b.key) : "";
  if (key) {
    const had = await one(`invoices?owner=eq.${who.owner}&audit=cs.${encodeURIComponent(JSON.stringify([{ key, by: who.uid }]))}&status=neq.void&select=id,number,token,total&limit=1`);
    if (had && Math.abs(Number(had.total) - total) < 0.005) return json({ ok: true, id: had.id, number: had.number, link: link(had.token), sent: false, reason: "shown_in_person" });
  }
  for (let attempt = 0; attempt < 4 && !saved; attempt++) {
    const last = await one(`invoices?owner=eq.${who.owner}&select=number&order=number.desc&limit=1`);
    const number = Math.max(1000, Number(last?.number ?? 1000)) + 1 + attempt;
    const r = await rest("invoices", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({
      owner: who.owner, number, job_id: clean(b.jobId, 80) || null, contact_id: clean(b.contactId, 80) || null, title, kind, items, subtotal, discount, total,
      status: "sent", due_date: dueDate, note: clean(b.description, 1000), customer: clean(b.contactName, 120), email: clean(b.email, 160).toLowerCase(), phone: clean(b.phone, 30),
      via, token, sent_at: now(), estimate_id: UUID.test(String(b.estimateId ?? "")) ? b.estimateId : null,
      audit: [{ at: now(), event: "created", by: who.uid, ...(key ? { key } : {}) }],
    }) });
    if (r.ok) saved = (await r.json())?.[0] ?? null;
    else if (r.status !== 409) return json({ ok: false, error: "Couldn't save the invoice. Try again." }, 500);
  }
  if (!saved) return json({ ok: false, error: "Couldn't save the invoice. Try again." }, 500);
  const co = await company(who.owner);
  /* a QR code on the contractor's screen (portal/takepay.js, 2026-12-25): the customer is standing there, nothing is sent */
  const d: { sent: boolean; reason?: string } = b.send === "none" ? { sent: false, reason: "shown_in_person" } : await deliver(saved, co);
  await rest(`invoices?id=eq.${saved.id}`, { method: "PATCH", body: JSON.stringify({ audit: [...saved.audit, { at: now(), event: d.sent ? "emailed" : "not_sent", reason: d.reason ?? "" }] }) }).catch(() => {});
  return json({ ok: true, id: saved.id, number: saved.number, link: link(saved.token), sent: d.sent, reason: d.reason ?? "" });
}

/* ---------- list / manage ---------- */
async function list(who: { owner: string }) {
  const r = await rest(`invoices?owner=eq.${who.owner}&select=id,number,title,total,paid,status,customer,email,phone,created_at,sent_at,viewed_at,paid_at,due_date,token,kind,job_id&order=created_at.desc&limit=300`);
  const rows: Row[] = r.ok ? await r.json() : [];
  const today = new Date().toISOString().slice(0, 10);
  return json({ ok: true, native: true, items: rows.map((v) => ({
    id: v.id, number: v.number, name: v.title, total: Number(v.total), paid: Number(v.paid), due: r2(Number(v.total) - Number(v.paid)),
    status: v.status === "viewed" || v.status === "sent" ? (v.due_date && v.due_date < today ? "overdue" : v.status) : v.status,
    contact: v.customer, email: v.email, phone: v.phone, createdAt: v.created_at, dueDate: v.due_date, viewedAt: v.viewed_at, paidAt: v.paid_at,
    link: link(v.token), kind: v.kind, jobId: v.job_id,
  })) });
}
async function mine(id: unknown, owner: string): Promise<Row | null> {
  if (!UUID.test(String(id ?? ""))) return null;
  return await one(`invoices?id=eq.${id}&owner=eq.${owner}&select=*&limit=1`);
}
/* an employee's payment: on a job they're assigned to (crew_me, asked as them, only has those), as that customer */
async function crewCreate(b: Row, who: { owner: string; uid: string; jwt: string; name: string }) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/crew_me`, { method: "POST", headers: { apikey: SB_SERVICE, Authorization: `Bearer ${who.jwt}`, "Content-Type": "application/json" }, body: "{}" }).catch(() => null);
  const me = r && r.ok ? await r.json().catch(() => null) : null;
  if (!me) return json({ ok: false, error: "Couldn't check your jobs. Try again." }, 502);
  const j = (Array.isArray(me.projects) ? me.projects as Row[] : []).find((x) => String(x?.id ?? "") === String(b.jobId ?? "") && b.jobId);
  if (!j) return json({ ok: false, error: "You're not on that job. Ask your boss to add you." }, 403);
  const n = r2(Number(b.amount)), t = clean(b.title, 140) || "Payment";
  if (!(n >= 0.5) || n > 999_999) return json({ ok: false, error: "Enter an amount from $0.50 to $999,999." });
  const res = await create({ send: "none", key: b.key, jobId: j.id, contactName: j.name || "Customer", phone: j.phone, email: j.email, title: t, amount: n, items: [{ name: t, qty: 1, amount: n }], dueDays: 0, kind: "progress" }, who);
  const d = await res.clone().json().catch(() => ({}));
  if (d?.ok) {
    /* the employee never sees what the job is worth, so the office hears when it's more than is left */
    const f = await one(`portal_finance?owner=eq.${who.owner}&select=jobs&limit=1`), full = (Array.isArray(f?.jobs) ? f!.jobs as Row[] : []).find((x) => String(x?.id ?? "") === String(j.id));
    const left = r2(Number(full?.estimate ?? 0) - Number(full?.collected ?? 0)), over = Number(full?.estimate ?? 0) > 0 && n > left + 0.004;
    await notify(who.owner, `${me.employee?.name || who.name || "An employee"} is taking a ${money(n)} payment`, `${j.name || "Customer"} · ${t}${over ? `. That's more than the ${money(Math.max(0, left))} left on this job.` : ""}`, "crew-pay-" + d.id, over ? "high" : "normal");
  }
  return res;
}

/* ---------- Stripe pages opened for an invoice ----------
   Each one is written on the invoice (audit "checkout"). Before another is opened, or the invoice is cancelled or marked
   paid by hand, the ones still open are closed, so nobody can pay twice or pay something that was cancelled.
     clear    nothing open, nothing on its way
     going    a payment went through or is clearing right now
     unknown  Stripe couldn't be asked */
const pages = (inv: Row): string[] => (Array.isArray(inv.audit) ? inv.audit as Row[] : []).filter((a) => a?.event === "checkout" && /^cs_[A-Za-z0-9_]+$/.test(String(a.session ?? ""))).map((a) => String(a.session));
async function pageState(id: string, account: string, close: boolean): Promise<"clear" | "open" | "going" | "unknown"> {
  const h = { Authorization: `Bearer ${SK}`, "Stripe-Account": account }, u = `https://api.stripe.com/v1/checkout/sessions/${id}`;
  try {
    if (close) { const x = await fetch(u + "/expire", { method: "POST", headers: h, signal: AbortSignal.timeout(8000) }); if (x.ok) return "clear"; }
    const r = await fetch(u + "?expand[]=payment_intent", { headers: h, signal: AbortSignal.timeout(8000) });
    if (r.status === 404 || r.status === 403 || r.status === 401) return "clear";   // a Stripe account that isn't connected any more
    if (!r.ok) return "unknown";
    const s = await r.json();
    if (s.status === "expired") return "clear";
    if (s.status === "open") return close ? "unknown" : "open";
    return s.payment_status === "paid" || ["processing", "succeeded"].includes(String(s.payment_intent?.status ?? "")) ? "going" : "clear";
  } catch { return "unknown"; }
}
async function closePages(inv: Row): Promise<"clear" | "going" | "unknown"> {
  const ids = pages(inv).slice(-6); if (!ids.length || !SK) return "clear";
  const st = await stripeRow(inv.owner); if (!st?.account_id) return "clear";
  const got = await Promise.all(ids.map((id) => pageState(id, st.account_id, true)));
  /* one that is already counted on the invoice isn't "going" any more */
  const counted = (inv.audit as Row[]).filter((a) => a?.event === "paid_card").length;
  if (got.filter((x) => x === "going").length > counted) return "going";
  return got.includes("unknown") ? "unknown" : "clear";
}
const GOING = "A payment for this is already going through. Don't take it again.";
async function check(b: Row, who: { owner: string; uid: string; role?: string }) {
  const inv = await mine(b.id, who.owner); if (!inv || !theirs(inv, who)) return json({ ok: false, error: "Invoice not found." }, 404);
  const open = inv.status !== "paid" && inv.status !== "void" ? pages(inv) : [];
  let clearing = false;
  if (b.deep && open.length && SK && allow("deep:" + inv.id, 400)) {
    const st = await stripeRow(inv.owner);
    if (st?.account_id) clearing = await byBank(open[open.length - 1], st.account_id);
  }
  return json({ ok: true, status: inv.status, paid: Number(inv.paid), due: r2(Number(inv.total) - Number(inv.paid)), viewed: !!inv.viewed_at, paying: open.length > 0, clearing });
}
/* finished on Stripe's page but not paid: a bank payment that is clearing (one that bounced isn't) */
async function byBank(id: string, account: string): Promise<boolean> {
  try { const r = await fetch(`https://api.stripe.com/v1/checkout/sessions/${id}?expand[]=payment_intent`, { headers: { Authorization: `Bearer ${SK}`, "Stripe-Account": account }, signal: AbortSignal.timeout(8000) }); const s = r.ok ? await r.json() : null; return s?.status === "complete" && s?.payment_status === "unpaid" && s?.payment_intent?.status === "processing"; } catch { return false; }
}
/* an employee only sees and cancels what they made themselves */
const theirs = (inv: Row, who: { uid: string; role?: string }) => who.role !== "crew" || (Array.isArray(inv.audit) && inv.audit[0]?.event === "created" && inv.audit[0]?.by === who.uid);
async function resend(b: Row, who: { owner: string; uid: string }) {
  const inv = await mine(b.id, who.owner); if (!inv) return json({ ok: false, error: "Invoice not found." }, 404);
  if (inv.status === "paid" || inv.status === "void") return json({ ok: false, error: inv.status === "paid" ? "That invoice is already paid." : "That invoice was voided." });
  if (!allow("resend:" + inv.id, 6, 86400_000)) return json({ ok: false, error: "This one was sent several times today already." }, 429);
  const d = await deliver({ ...inv, via: inv.via === "sms" && inv.email ? "email" : inv.via }, await company(who.owner), true);
  await rest(`invoices?id=eq.${inv.id}`, { method: "PATCH", body: JSON.stringify({ reminded_at: now(), updated_at: now(), audit: [...inv.audit, { at: now(), event: d.sent ? "reminded" : "remind_failed", reason: d.reason ?? "", by: who.uid }] }) });
  return json({ ok: true, sent: d.sent, reason: d.reason ?? "", link: link(inv.token) });
}
async function voidIt(b: Row, who: { owner: string; uid: string; role?: string }) {
  const inv = await mine(b.id, who.owner); if (!inv || !theirs(inv, who)) return json({ ok: false, error: "Invoice not found." }, 404);
  if (Number(inv.paid) > 0) return json({ ok: false, error: "Part of this invoice is paid, so it can't be voided. Mark the rest paid or refund in Stripe." });
  const pg = await closePages(inv);
  if (pg !== "clear") return json({ ok: false, error: pg === "going" ? "They just paid, so it can't be cancelled." : "Couldn't cancel it just now. Try again in a moment." });
  await rest(`invoices?id=eq.${inv.id}`, { method: "PATCH", body: JSON.stringify({ status: "void", updated_at: now(), audit: [...inv.audit, { at: now(), event: "voided", by: who.uid }] }) });
  return json({ ok: true });
}
async function markPaid(b: Row, who: { owner: string; uid: string }) {
  const inv = await mine(b.id, who.owner); if (!inv) return json({ ok: false, error: "Invoice not found." }, 404);
  if (inv.status === "void") return json({ ok: false, error: "That invoice was voided." });
  const open = r2(Number(inv.total) - Number(inv.paid));
  const amt = b.amount == null || b.amount === "" ? open : r2(Number(String(b.amount).replace(/[$,\s]/g, "")));
  if (!(amt > 0) || amt > open + 0.001) return json({ ok: false, error: `Enter an amount up to ${money(open)}.` });
  const pg = await closePages(inv);
  if (pg !== "clear") return json({ ok: false, error: pg === "going" ? GOING : "Couldn't reach Stripe to check for a card payment. Try again in a moment." });
  const paid = r2(Number(inv.paid) + amt), full = paid >= Number(inv.total) - 0.001;
  await rest(`invoices?id=eq.${inv.id}`, { method: "PATCH", body: JSON.stringify({ paid, status: full ? "paid" : "partial", paid_at: full ? now() : inv.paid_at, updated_at: now(),
    audit: [...inv.audit, { at: now(), event: "marked_paid", amount: amt, method: clean(b.method, 30) || "other", by: who.uid }] }) });
  return json({ ok: true, paid, status: full ? "paid" : "partial", jobId: inv.job_id, amount: amt });
}

/* ---------- public ---------- */
async function byToken(token: unknown): Promise<Row | null> {
  if (!TOK.test(String(token ?? ""))) return null;
  return await one(`invoices?token=eq.${token}&select=*&limit=1`);
}
async function get(b: Row, ip: string) {
  if (!allow("get:" + ip, 120)) return json({ ok: false, error: "Too many requests. Try again in a few minutes." }, 429);
  const inv = await byToken(b.token);
  if (!inv || inv.status === "draft") return json({ ok: false, error: "not_found" });
  const [co, st] = await Promise.all([company(inv.owner), stripeRow(inv.owner)]);
  if (!inv.viewed_at && inv.status !== "void") {
    await rest(`invoices?id=eq.${inv.id}`, { method: "PATCH", body: JSON.stringify({ viewed_at: now(), status: inv.status === "sent" ? "viewed" : inv.status, audit: [...inv.audit, { at: now(), event: "viewed" }] }) }).catch(() => {});
    if (inv.status === "sent") await notify(inv.owner, `${inv.customer || "Your customer"} opened invoice #${inv.number}`, `${money(Number(inv.total) - Number(inv.paid))} · ${inv.title}`, "inv-view-" + inv.id);
    if (inv.status === "sent") inv.status = "viewed";
  }
  return json({ ok: true, invoice: forCustomer(inv, co, !!(SK && st?.account_id && st?.charges_enabled)) });
}
/* Card, or straight from the customer's bank (2026-12-08): Stripe's US bank payments let the customer
   log in to any US bank (0.8%, capped at $5, on the contractor's own Stripe). If the contractor's Stripe
   can't take bank payments yet, the page opens with whatever it can take (cards). */
async function bankOrCard(body: Record<string, string>, account: string, idem: string): Promise<Record<string, any> | null> {
  const go = async (b: Record<string, string>, k: string) => {
    const r = await fetch("https://api.stripe.com/v1/checkout/sessions", { method: "POST",
      headers: { Authorization: `Bearer ${SK}`, "Content-Type": "application/x-www-form-urlencoded", "Stripe-Account": account, "Idempotency-Key": `${idem}-${k}` }, body: new URLSearchParams(b).toString() });
    const o = await r.json().catch(() => ({}));
    return r.ok && o?.url ? o : null;
  };
  /* Link (2027-01-02) is Stripe's own wallet: a customer who saves a card there once can reuse it with any
     contractor, and the card never reaches BuilderPro. A Stripe account that can't offer it gets the page without. */
  const bank = { ...body, "payment_method_types[0]": "card", "payment_method_types[1]": "us_bank_account" };
  return (await go({ ...bank, "payment_method_types[2]": "link" }, "l")) ?? (await go(bank, "b")) ?? (await go(body, "c"));
}
async function pay(b: Row, ip: string) {
  if (!allow("pay:" + ip, 20)) return json({ ok: false, error: "Too many attempts. Try again in a few minutes." }, 429);
  const inv = await byToken(b.token);
  if (!inv || inv.status === "draft") return json({ ok: false, error: "This invoice couldn't be found. Contact your contractor." });
  if (inv.status === "void") return json({ ok: false, error: "This invoice was cancelled. Contact your contractor." });
  const due = r2(Number(inv.total) - Number(inv.paid));
  if (inv.status === "paid" || due <= 0) return json({ ok: false, paid: true, error: "This invoice is already paid. Thank you!" });
  const st = await stripeRow(inv.owner);
  if (!SK || !st?.account_id || !st?.charges_enabled) return json({ ok: false, error: "Online payment isn't set up for this contractor yet. Contact them to pay another way." });
  if (due < 0.5) return json({ ok: false, error: "The amount left is too small to pay online. Contact your contractor." });
  const pg = await closePages(inv);
  if (pg !== "clear") return json({ ok: false, error: pg === "going" ? "Your payment is already going through. Give it a minute, then reload this page." : "Payment couldn't start. Try again in a minute." });
  const label = `Invoice #${inv.number}${inv.title ? " · " + inv.title : ""}`.slice(0, 250);
  const md: Record<string, string> = { bp_owner: inv.owner, bp_inv: inv.id, bp_invoice: String(inv.number), bp_job: String(inv.job_id ?? "").slice(0, 80) };
  const body: Record<string, string> = {
    mode: "payment", "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": String(st.currency || "usd").toLowerCase(),
    "line_items[0][price_data][unit_amount]": String(Math.round(due * 100)),
    "line_items[0][price_data][product_data][name]": label,
    success_url: `${SITE}#inv=${inv.token}&paid=1`, cancel_url: `${SITE}#inv=${inv.token}`,
  };
  Object.entries(md).forEach(([k, x]) => { body[`metadata[${k}]`] = x; body[`payment_intent_data[metadata][${k}]`] = x; });
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(inv.email || "")) body.customer_email = inv.email;
  body["payment_intent_data[description]"] = `${label}${inv.customer ? " — " + inv.customer : ""}`.slice(0, 200);
  /* two taps at once get the same page */
  const out = await bankOrCard(body, st.account_id, `inv-${inv.id}-${pages(inv).length}-${Math.round(due * 100)}`);
  if (!out?.url) return json({ ok: false, error: "Payment couldn't start. Try again in a minute." });
  /* written down before the customer gets the page; if it was cancelled or paid meanwhile, the page is closed again */
  const nowInv = await byToken(b.token);
  const kept = nowInv && nowInv.status !== "void" && nowInv.status !== "paid"
    && (pages(nowInv).includes(out.id) || (await rest(`invoices?id=eq.${inv.id}`, { method: "PATCH", body: JSON.stringify({ audit: [...nowInv.audit, { at: now(), event: "checkout", session: out.id }] }) }).catch(() => null))?.ok);
  if (!kept) { await pageState(out.id, st.account_id, true); return json({ ok: false, error: "Payment couldn't start. Reload the page and try again." }); }
  return json({ ok: true, url: out.url, amount: money(due) });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let b: Row = {};
  try { b = await req.json(); } catch { /* none */ }
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "?";
  try {
    if (b.op === "get") return await get(b, ip);
    if (b.op === "pay") return await pay(b, ip);
    /* estimate-options creates the deposit invoice when a customer signs (server to server) */
    if (req.headers.get("x-bp-internal") === SB_SERVICE && SB_SERVICE && UUID.test(String(b.owner ?? "")) && b.action === "create") return await create(b, { owner: String(b.owner), uid: "system" });
    const who = await caller(req);
    if (!who) return json({ ok: false, error: "Sign in to manage invoices." }, 401);
    if (who.role === "crew") {   // employees: take a payment on their own jobs, nothing else
      if (b.action === "create" || b.op === "create") return await crewCreate(b, who);
      if (b.op === "check") return await check(b, who);
      if (b.op === "void") return await voidIt(b, who);
      if (b.op === "status") { const st = await stripeRow(who.owner); return json({ ok: true, stripe: !!(SK && st?.account_id && st?.charges_enabled) }); }
      return json({ ok: false, error: "Sign in to manage invoices." }, 401);
    }
    if (b.action === "create" || b.op === "create") return await create(b, who);
    if (b.action === "list" || b.op === "list") return await list(who);
    if (b.op === "check") return await check(b, who);
    if (b.op === "resend") return await resend(b, who);
    if (b.op === "void") return await voidIt(b, who);
    if (b.op === "mark_paid") return await markPaid(b, who);
    if (b.op === "status") { const st = await stripeRow(who.owner); return json({ ok: true, mailer: !!RESEND_KEY, stripe: !!(SK && st?.account_id && st?.charges_enabled) }); }
    return json({ ok: false, error: "unknown op" }, 400);
  } catch (e) {
    console.error("invoices", e);
    return json({ ok: false, error: "Something went wrong. Try again." }, 500);
  }
});
