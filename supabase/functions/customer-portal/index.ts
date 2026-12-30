// customer-portal — the homeowner's side of a job.
//
// The owner sends a private link, builderpro-os.com/#home=<token>. The page
// has no login: the token is the credential, and this function is the only
// thing it talks to. Every answer is about the one job the token belongs to.
//
//   POST { op:"get", token }
//     -> { ok, business:{name, logo, color (#rrggbb or ""), phone, email, contact (owner's first name)}, job:{...}, money:{...},
//          crew:[{name, trade, photo}], photos:[{url}], docs:[{name, type, url}],
//          contracts:[{title, status, signed_at, link}],
//          permits:[{type, number, status, approved, expires, inspections:[{kind, date, result}]}],
//          job also carries start (plan start), phases[].start, and
//          schedule:[{date, time ("HH:MM" or ""), dur (minutes)}] for every scheduled day,
//          messages:[...], changes:[...], payments:[...], canPay,
//          plan:{method, steps:[{name, amount, paid, state}], financing?, insurance?, offer?} }
//          (the payment plan from portal/payplan.js: the schedule, the lender's
//          apply link, the claim; never the lender fee or anything internal)
//   POST { op:"message", token, body }
//   POST { op:"change_order_decide", token, id, decision:"approve"|"decline",
//          signer_name, signature (data:image/png), consent:true, note? }
//   POST { op:"review", token, rating:1-5, text?, cats?:{quality,communication,schedule,cleanup,value},
//          hire?:bool, photos?:[k of photos[]], share?:bool }  (once the job is done; posting
//          again edits it). "get" also returns review (theirs, with the contractor's
//          reply), reviewable and reviewUrl (the business's Google link).
//   A link the owner turned off still opens a finished job for a signed-in homeowner
//   who saved it (Authorization: their session): read-only, archived:true; only
//   "get" and "review" work then.
//   POST { op:"pay", token } -> { ok, url } the homeowner's newest open BuilderPro
//          invoice (#inv=<token>): card checkout on the contractor's own Stripe
//          (functions/invoices), which then marks the invoice paid
//
// Never returned: the owner id, other jobs, phone numbers of the crew, crew
// pay, subcontractors and their prices or invoices, expenses or profit.
// Photos and documents only when the owner shared them, as signed URLs that
// last an hour.
//
// Deploy:  supabase functions deploy customer-portal --no-verify-jwt
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (injected), PORTAL_URL.
// Nothing here talks to HighLevel since 2026-12-01.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const PORTAL_URL = Deno.env.get("PORTAL_URL") ?? "https://builderpro-os.com";
const BUCKET = "project-files";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const sbH = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };
type Row = Record<string, any>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const arr = (x: unknown): any[] => (Array.isArray(x) ? x : []);
const num = (x: unknown) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
const r2 = (n: number) => Math.round(n * 100) / 100;
const clean = (s: unknown, n: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim().slice(0, n);
const first = (s: unknown) => clean(s, 80).split(/\s+/)[0] || "";

const clientIp = (req: Request) =>
  (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("cf-connecting-ip") || "";
const agentOf = (req: Request) => (req.headers.get("user-agent") ?? "").slice(0, 300);

// --- rate limit: per IP, per isolate. Stops someone hammering to guess tokens
// or flooding the thread; the 48-hex token is the real lock.
const hits = new Map<string, number[]>();
function limited(key: string, max: number, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  const a = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  a.push(now);
  hits.set(key, a);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  return a.length > max;
}
const recent = (key: string, windowMs = 10 * 60 * 1000) => (hits.get(key) ?? []).filter((t) => Date.now() - t < windowMs).length;

async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...sbH, ...(init.headers ?? {}) } });
  const txt = await r.text();
  let data: any = null;
  try { data = txt ? JSON.parse(txt) : null; } catch { data = txt; }
  return { ok: r.ok, status: r.status, data };
}
const rows = (r: { data: any }) => (Array.isArray(r.data) ? r.data : []);

async function signed(ref: unknown, owner: string): Promise<string> {
  const s = String(ref ?? "");
  if (/^https:\/\//i.test(s)) return s;
  if (/^data:image\/(png|jpe?g|webp);base64,/i.test(s) && s.length < 3_000_000) return s;  // demo / not yet uploaded
  if (!s.startsWith("sb:")) return "";
  const path = s.slice(3).split("#")[0];
  if (!owner || !path.startsWith(owner + "/") || path.includes("..")) return "";   // only this contractor's own files
  try {
    const r = await fetch(`${SB_URL}/storage/v1/object/sign/${BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`, {
      method: "POST", headers: sbH, body: JSON.stringify({ expiresIn: 3600 }),
    });
    const d = await r.json();
    const u = d?.signedURL || d?.signedUrl || "";
    return u ? (u.startsWith("http") ? u : `${SB_URL}/storage/v1${u}`) : "";
  } catch { return ""; }
}

type Ctx = { link: Row; job: Row; jobs: Row[]; archived?: boolean };
/* the signed-in homeowner behind the request, or "" (the page sends their session when they have one) */
async function homeownerOf(req: Request): Promise<string> {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt || jwt.split(".").length !== 3) return "";
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${jwt}` }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) return "";
    const u = await r.json();
    return UUID.test(String(u?.id ?? "")) ? String(u.id) : "";
  } catch { return ""; }
}
/* An enabled link opens for anyone holding it. A link the owner turned off still
   opens a FINISHED job, read-only, for a signed-in homeowner who saved it to their
   account (homeowner_projects): their past projects stay theirs. */
async function byToken(token: unknown, req: Request): Promise<Ctx | null> {
  const t = String(token ?? "");
  if (!/^[a-f0-9]{40,64}$/i.test(t)) return null;
  const l = rows(await rest(`customer_portal_links?token=eq.${t.toLowerCase()}&select=*&limit=1`))[0];
  if (!l) return null;
  const pf = rows(await rest(`portal_finance?owner=eq.${l.owner}&select=jobs&limit=1`))[0];
  const jobs = arr(pf?.jobs);
  const job = jobs.find((j) => String(j?.id ?? "") === l.job_id);
  if (!job) return null;
  if (l.enabled) return { link: l, job, jobs };
  if (job.status !== "done") return null;
  const uid = await homeownerOf(req);
  if (!uid) return null;
  const saved = rows(await rest(`homeowner_projects?user_id=eq.${uid}&token=eq.${t.toLowerCase()}&select=token&limit=1`))[0];
  return saved ? { link: l, job, jobs, archived: true } : null;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const isoDay = (s: unknown) => { const v = String(s ?? "").slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ""; };
// the next Monday-to-Friday day after an ISO date
function nextWorkDay(s: string): string {
  const d = new Date(s + "T12:00:00Z");
  if (isNaN(d.getTime())) return "";
  do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return iso(d);
}

/* contract total: the job's estimate plus approved change orders the owner's
   portal has not yet folded into it (it remembers which in job.custCoApplied) */
function moneyOf(job: Row, changes: Row[], payments: Row[]) {
  const applied = new Set(arr(job.custCoApplied).map(String));
  const pendingAdd = changes.filter((c) => c.status === "approved" && !applied.has(String(c.id))).reduce((t, c) => t + num(c.amount), 0);
  const contract = r2(num(job.estimate) + pendingAdd);
  const paid = r2(num(job.collected));
  return { contract, paid, due: r2(Math.max(contract - paid, 0)), changeOrders: r2(changes.filter((c) => c.status === "approved").reduce((t, c) => t + num(c.amount), 0)), payments };
}

/* the payment plan (portal/payplan.js keeps j.pay): the same maths, only
   what the homeowner should see */
const isLink = (s: unknown) => /^https:\/\/[^\s"'<>]+\.[^\s"'<>]+$/i.test(String(s ?? "")) && String(s).length < 600;
function planOf(j: Row, C: number, fin: Row) {
  const offer = isLink(fin?.link) ? { lender: clean(fin.lender, 60) || "our lender", link: String(fin.link) } : null;
  const pay = j.pay && typeof j.pay === "object" ? j.pay as Row : null;
  if (!pay) return { method: "", steps: [], offer };
  const method = ["full", "deposit", "financing", "insurance"].includes(String(pay.method)) ? String(pay.method) : "";
  const phases = arr(j.plan?.phases);
  const finished = j.status === "done" || (phases.length > 0 && phases.every((p) => p && p.doneAt));
  const agreed = j.status === "active" || j.status === "done" || j.quote?.status === "accepted";
  const checks = arr(pay.ins?.checks);
  const insRecv = r2(checks.reduce((t, c) => t + (c?.status === "received" ? num(c.amount) : 0), 0));
  const st: { id: string; name: string; amount: number; trig: boolean }[] = [];
  if (method === "full") st.push({ id: "full", name: "Full payment", amount: C, trig: pay.fullWhen === "done" ? finished : agreed });
  if (method === "deposit") {
    const d = pay.dep ?? {};
    let dep = r2(C * num(d.pct) / 100);
    if (num(d.capPct) > 0) dep = Math.min(dep, r2(C * num(d.capPct) / 100));
    if (num(d.max) > 0) dep = Math.min(dep, num(d.max));
    let used = Math.max(0, dep);
    st.push({ id: "dep", name: "Deposit", amount: Math.max(0, dep), trig: agreed });
    arr(pay.progress).forEach((s) => {
      const a = r2(C * num(s?.pct) / 100); used += a;
      const ph = String(s?.phase ?? "");
      st.push({ id: String(s?.id ?? ""), name: clean(s?.name, 80) || "Progress payment", amount: a, trig: !!s?.ready || (!!ph && phases.some((p) => p && p.name === ph && p.doneAt)) });
    });
    st.push({ id: "final", name: "Final balance", amount: Math.max(0, r2(C - used)), trig: !!pay.finalReady || finished });
  }
  // the customer's own lender pays the contractor directly: only the part the customer pays themselves is a step
  const own = method === "financing" && !!pay.fin?.own;
  const ownPaid = own ? r2(arr(pay.fin?.draws).reduce((t, d) => t + num(d?.amount), 0)) : 0;
  const ownPart = own ? Math.min(C, r2(num(pay.fin?.part))) : 0;
  if (ownPart > 0) st.push({ id: "own", name: "Your part", amount: ownPart, trig: !!pay.fin?.partReady || finished });
  const ded = r2(num(pay.ins?.deductible));
  if (method === "insurance" && ded > 0) st.push({ id: "ded", name: "Your deductible", amount: ded, trig: agreed });
  let rem = r2(num(j.collected));
  if (method === "insurance") rem = Math.max(0, r2(rem - insRecv));
  if (own) rem = Math.max(0, r2(rem - ownPaid));
  const sent = (pay.sent && typeof pay.sent === "object") ? pay.sent as Row : {};
  const steps = st.filter((s) => s.amount > 0.004).map((s) => {
    const paid = Math.min(s.amount, rem); rem = r2(rem - paid);
    const left = r2(s.amount - paid);
    return { name: s.name, amount: r2(s.amount), paid: r2(paid), state: left <= 0.009 ? "paid" : (sent[s.id] || s.trig) ? "due" : "upcoming" };
  });
  // tell: this server takes ins_check and fin_status, so the page may show those buttons
  const out: Row = { method, steps, offer: method === "financing" || method === "insurance" ? null : offer, tell: true };
  if (method === "financing") {
    const f = pay.fin ?? {};
    const link = isLink(f.link) ? String(f.link) : offer?.link ?? "";
    if (own) out.financing = { own: true, lender: clean(f.lender, 60), link: "", status: f.status === "funded" ? "funded" : "approved", approved: 0, paid: ownPaid };
    else out.financing = { lender: clean(f.lender, 60) || offer?.lender || "", link, status: ["offered", "applied", "approved", "funded"].includes(String(f.status)) ? String(f.status) : "offered", approved: r2(num(f.approved)) };
  }
  if (method === "insurance") {
    const homeowner = Math.max(0, r2(num(j.collected) - insRecv));
    // an insurer check the homeowner deposited and paid on by card (the check row has card: true)
    const cardAmt = r2(checks.reduce((t, c) => t + (c?.card && !["denied", "received"].includes(String(c?.status)) ? num(c?.amount) : 0), 0));
    const passedOn = Math.min(cardAmt, Math.max(0, r2(homeowner - ded)));
    const expected = r2(checks.reduce((t, c) => t + (["denied", "submitted", "received"].includes(String(c?.status)) ? 0 : num(c?.amount)), 0));
    out.insurance = {
      carrier: clean(pay.ins?.carrier, 80), claim: clean(pay.ins?.claim, 60),
      deductible: ded, deductiblePaid: r2(Math.min(ded, homeowner)),
      fromInsurer: r2(insRecv + passedOn), stillExpected: Math.max(0, r2(expected - passedOn)), completionSent: !!pay.ins?.completionAt,
    };
  }
  return out;
}

/* the job's photos the owner shared, in order (a review's photos point into this list) */
function sharedPhotos(j: Row, l: Row): string[] {
  const sp = new Set(arr(l.share_photos).map(String));
  return arr(j.photos).map(String).filter((p) => sp.has(p)).slice(0, 60);
}
const REV_CATS = ["quality", "communication", "schedule", "cleanup", "value"];
/* the homeowner's own review as their page shows it, with the contractor's reply */
async function reviewOf(r: Row | undefined, owner: string) {
  if (!r) return null;
  const cats: Row = {};
  REV_CATS.forEach((k) => { const v = Math.round(num(r.cats?.[k])); if (v >= 1 && v <= 5) cats[k] = v; });
  return {
    rating: num(r.overall), text: String(r.overall_comment ?? ""), cats, hire: typeof r.would_hire === "boolean" ? r.would_hire : null,
    share: !!r.share, at: r.used_at, edited: !!r.edited_at,
    photos: (await Promise.all(arr(r.photos).slice(0, 6).map((p) => signed(String(p), owner)))).filter(Boolean),
    refs: arr(r.photos).map(String),
    reply: r.reply ? String(r.reply) : "", reply_at: r.reply_at || null,
  };
}

async function view(c: Ctx) {
  const { link: l, job: j } = c;
  const owner = l.owner, jid = encodeURIComponent(l.job_id);
  const [cs, msgs, cos, cts, pays, loc, rvw] = await Promise.all([
    rest(`client_settings?user_id=eq.${owner}&select=data&limit=1`),
    rest(`customer_messages?owner=eq.${owner}&job_id=eq.${jid}&select=id,from_customer,author,body,created_at,read_at&order=created_at.asc&limit=300`),
    rest(`customer_change_orders?owner=eq.${owner}&job_id=eq.${jid}&status=neq.void&select=id,title,description,amount,status,signer_name,signed_at,signature,created_at&order=created_at.desc`),
    rest(`contracts?owner=eq.${owner}&job_id=eq.${jid}&status=in.(sent,viewed,signed)&select=title,status,token,amount,signed_at,sent_at&order=created_at.desc`),
    rest(`stripe_payments?owner=eq.${owner}&invoice_ref=eq.${encodeURIComponent("portal:" + l.job_id)}&status=eq.succeeded&select=amount,paid_at,currency&order=paid_at.desc&limit=50`),
    rest(`stripe_accounts?owner=eq.${owner}&charges_enabled=is.true&select=account_id&limit=1`),
    rest(`review_requests?owner=eq.${owner}&job_id=eq.${jid}&used_at=not.is.null&sample=is.false&select=overall,overall_comment,cats,would_hire,photos,share,used_at,edited_at,reply,reply_at&order=used_at.desc&limit=1`),
  ]);
  const data = rows(cs)[0]?.data ?? {};
  const co = data.company ?? {};
  // the person the homeowner is talking to: the owner's first name, if set
  const contact = first(data.owner?.name);

  // crew: the job's crew (settings.crews) and people put on it directly —
  // first names, trade and photo only
  const ids = new Set<string>();
  arr(j.assignees).forEach((a) => { if (UUID.test(String(a?.employeeId ?? ""))) ids.add(String(a.employeeId)); });
  if (typeof j.crew === "string") {
    const cr = arr(data.crews).find((x) => String(x?.id ?? "") === j.crew);
    arr(cr?.members).forEach((m) => { if (UUID.test(String(m))) ids.add(String(m)); });
  } else arr(j.crew).forEach((m) => { if (UUID.test(String(m))) ids.add(String(m)); });
  const emps = ids.size ? rows(await rest(`employees?owner=eq.${owner}&active=is.true&id=in.(${[...ids].join(",")})&select=name,trade,photo_url&order=name.asc`)) : [];
  const crew = await Promise.all(emps.map(async (e: Row) => ({ name: first(e.name), trade: clean(e.trade, 60), photo: await signed(e.photo_url, owner) })));

  const sd = new Set(arr(l.share_docs).map(String));
  // k: the photo's place in the shared list, so a review can point at it
  const shared = sharedPhotos(j, l);
  const photos = (await Promise.all(shared.map(async (p, k) => ({ url: await signed(p, owner), k })))).filter((x) => x.url);
  const docs = (await Promise.all(arr(j.docs).filter((d) => d && sd.has(String(d.d))).slice(0, 60).map(async (d) => ({
    name: clean(d.n, 120) || "Document", type: /pdf/i.test(String(d.t ?? "")) ? "pdf" : "image", url: await signed(d.d, owner),
  })))).filter((d) => d.url);

  const today = iso(new Date());
  const dates = arr(j.sched?.dates).map(String).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  // phases: each starts the working day after the one before it ends (the
  // plan's own rule, portal/progress.js); the first starts on plan.start
  const planStart = isoDay(j.plan?.start);
  let prevDue = "";
  const phases = arr(j.plan?.phases).map((p, i) => {
    const due = isoDay(p?.due);
    const start = i === 0 ? planStart : prevDue ? nextWorkDay(prevDue) : "";
    prevDue = due;
    return { name: clean(p?.name, 80), days: num(p?.days) || 1, due, start: start && due && start > due ? due : start, done: !!p?.doneAt };
  });
  // every scheduled day with its time window (slots[day] = {t:"HH:MM", dur:minutes}),
  // past ones too so the calendar can show them; nothing else from the slot
  const slots: Row = (j.sched?.slots && typeof j.sched.slots === "object") ? j.sched.slots : {};
  const schedule = dates.slice(-120).map((d) => {
    const sl = slots[d] && typeof slots[d] === "object" ? slots[d] : null;
    const t = /^\d{1,2}:\d{2}$/.test(String(sl?.t ?? "")) ? String(sl.t) : "";
    return { date: d, time: t, dur: t ? Math.max(0, Math.min(24 * 60, Math.round(num(sl?.dur)))) : 0 };
  });
  const tot = phases.reduce((t, p) => t + p.days, 0), done = phases.reduce((t, p) => t + (p.done ? p.days : 0), 0);
  const changes = rows(cos);
  const payments = rows(pays).map((p: Row) => ({ amount: r2(num(p.amount) / 100), at: p.paid_at }));

  return {
    ok: true,
    archived: !!c.archived,
    business: {
      name: clean(co.name, 120), logo: /^https:\/\//i.test(String(co.logoUrl ?? "")) ? co.logoUrl : "",
      color: /^#[0-9a-f]{6}$/i.test(String(co.brandColor ?? "")) ? String(co.brandColor) : "",
      phone: clean(co.phone, 40), email: clean(co.email, 120), contact,
    },
    job: {
      title: clean(j.title, 160), customer: first(j.name), addr: clean(j.addr, 200),
      status: j.status === "done" ? "done" : "active",
      done_at: j.status === "done" && Number.isFinite(Number(j.doneAt)) && Number(j.doneAt) > 0 ? new Date(Number(j.doneAt)).toISOString() : (j.status === "done" ? isoDay(j.doneAt) : ""),
      progress: tot ? Math.round(done / tot * 100) : (j.status === "done" ? 100 : null),
      phases, next_visit: dates.find((d) => d >= today) || "", time: clean(j.sched?.time, 40),
      visits: dates.filter((d) => d >= today).slice(0, 10),
      finish: phases.length ? phases[phases.length - 1].due : "",
      start: planStart || phases.find((p) => p.start)?.start || dates[0] || "",
      schedule,
    },
    money: moneyOf(j, changes, payments),
    review: await reviewOf(rows(rvw)[0], owner),
    reviewable: j.status === "done",
    reviewUrl: /^https:\/\//i.test(String(co.reviewUrl ?? "")) && String(co.reviewUrl).length < 500 ? String(co.reviewUrl) : "",
    plan: planOf(j, moneyOf(j, changes, payments).contract, data.financing ?? {}),
    canPay: rows(loc).length > 0,   // card payments on the contractor's own Stripe
    crew,
    photos, docs,
    contracts: rows(cts).map((k: Row) => ({ title: clean(k.title, 160), status: k.status, signed_at: k.signed_at, amount: k.amount, link: `${PORTAL_URL}#sign=${k.token}` })),
    permits: arr(j.permits).filter((p) => p && String(p.gone ?? "") !== "true").map((p) => ({
      type: clean(p.type, 80), number: clean(p.number, 60), status: clean(p.status, 40), approved: clean(p.approved, 10), expires: clean(p.expires, 10),
      // inspections: what, when, result only (no inspector notes, no fees)
      inspections: arr(p.inspections).filter((x) => x && (x.date || x.kind)).slice(0, 30).map((x) => ({
        kind: clean(x.kind, 80), date: isoDay(x.date), result: ["Passed", "Failed", "Pending"].includes(String(x.result)) ? String(x.result) : "Pending",
      })),
    })),
    messages: rows(msgs).map((m: Row) => ({ id: m.id, mine: !!m.from_customer, author: m.from_customer ? "" : clean(m.author, 60) || contact || clean(co.name, 60), body: m.body, at: m.created_at, read: !!m.read_at })),
    changes: changes.map((x: Row) => ({ id: x.id, title: x.title, description: x.description, amount: num(x.amount), status: x.status, signer_name: x.signer_name, signed_at: x.signed_at, signature: x.status === "approved" ? x.signature : null, at: x.created_at })),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  if (!SB_URL || !SB_SERVICE) return json({ ok: false, error: "missing secrets" }, 500);
  const ip = clientIp(req) || "anon";
  if (limited(ip, 120)) return json({ ok: false, error: "Too many requests. Try again in a few minutes." }, 429);

  let b: Row;
  try { b = await req.json(); } catch { return json({ ok: false, error: "invalid JSON" }, 400); }

  try {
    // twenty wrong tokens from one address and it waits, right or wrong
    if (recent("miss:" + ip) >= 20) return json({ ok: false, error: "Too many requests. Try again in a few minutes." }, 429);
    const c = await byToken(b.token, req);
    if (!c) { limited("miss:" + ip, 20); return json({ ok: false, error: "not_found" }, 404); }
    const { link: l } = c;
    const owner = l.owner, jid = encodeURIComponent(l.job_id);
    // an archived project (link turned off, job finished) is read-only, except the homeowner's own review
    if (c.archived && b.op !== "get" && b.op !== "review") return json({ ok: false, error: "This project is archived, so messages and payments are closed. Call or text your contractor directly." });

    if (b.op === "get" && c.archived) return json(await view(c));
    if (b.op === "get") {
      const now = new Date().toISOString();
      // seen: the link (owner sees "last viewed"), and the business's messages
      await Promise.all([
        rest(`customer_portal_links?owner=eq.${owner}&job_id=eq.${jid}`, { method: "PATCH", body: JSON.stringify({ last_seen_at: now }) }),
        rest(`customer_messages?owner=eq.${owner}&job_id=eq.${jid}&from_customer=is.false&read_at=is.null`, { method: "PATCH", body: JSON.stringify({ read_at: now }) }),
      ]);
      return json(await view(c));
    }

    if (b.op === "message") {
      if (limited("msg:" + ip, 20)) return json({ ok: false, error: "That's a lot of messages at once. Try again in a few minutes." }, 429);
      const body = clean(b.body, 2000);
      if (!body) return json({ ok: false, error: "Type a message first." });
      const r = await rest("customer_messages", {
        method: "POST", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ owner, job_id: l.job_id, from_customer: true, author: first(c.job.name), body }),
      });
      if (!r.ok) return json({ ok: false, error: "Couldn't send. Try again." }, 500);
      return json(await view(c));
    }

    /* The homeowner tells the contractor about money that does not move through BuilderPro (2026-12-29):
       an insurer's check that arrived, or where a loan application stands. It lands in the same thread as a
       message, in fixed words the contractor's Money tab can read. Nothing on the job is changed here: the
       contractor records the money themselves, with the usual double confirmation. */
    if (b.op === "ins_check" || b.op === "fin_status") {
      if (limited("payrep:" + ip, 8)) return json({ ok: false, error: "Too many updates at once. Try again in a few minutes." }, 429);
      const pay = (c.job.pay ?? {}) as Row, method = String(pay.method ?? "");
      const usd = (n: number) => "$" + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      const amt = r2(num(b.amount));
      let body = "";
      if (b.op === "ins_check") {
        if (method !== "insurance") return json({ ok: false, error: "This project isn't set up as an insurance claim." });
        if (!(amt > 0) || amt > 5000000) return json({ ok: false, error: "Type the amount on the check." });
        const HOW: Record<string, string> = {
          hand: "I'll hand it to you.", mail: "I'll mail it to you.",
          card: "I deposited it and want to pay you by card. Please send me the invoice.",
          mortgage: "It is made out to me and my mortgage company, so it needs their signature first.",
        };
        body = `Insurance check: ${usd(amt)} arrived. ${HOW[String(b.how)] ?? HOW.hand}`;
      } else {
        if (method !== "financing" || pay.fin?.own) return json({ ok: false, error: "This project isn't set up with financing." });
        const lender = clean(pay.fin?.lender, 60) || "the lender";
        if (b.status === "applied") body = `Financing update: I applied with ${lender}.`;
        else if (b.status === "approved") {
          if (!(amt > 0) || amt > 5000000) return json({ ok: false, error: "Type the amount you were approved for." });
          body = `Financing update: I was approved for ${usd(amt)} with ${lender}.`;
        } else return json({ ok: false, error: "unknown status" }, 400);
      }
      const r = await rest("customer_messages", {
        method: "POST", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ owner, job_id: l.job_id, from_customer: true, author: first(c.job.name), body }),
      });
      if (!r.ok) return json({ ok: false, error: "Couldn't send. Try again." }, 500);
      return json(await view(c));
    }

    if (b.op === "change_order_decide") {
      const id = String(b.id ?? "");
      if (!UUID.test(id)) return json({ ok: false, error: "not_found" }, 404);
      const co = rows(await rest(`customer_change_orders?id=eq.${id}&owner=eq.${owner}&job_id=eq.${jid}&select=id,status&limit=1`))[0];
      if (!co) return json({ ok: false, error: "not_found" }, 404);
      if (co.status !== "pending") return json({ ok: false, error: co.status === "void" ? "This change was withdrawn by your contractor." : "You already answered this one." });
      const approve = b.decision === "approve";
      const now = new Date().toISOString();
      let patch: Row;
      if (approve) {
        const name = clean(b.signer_name, 120), sig = String(b.signature ?? "");
        if (name.length < 2) return json({ ok: false, error: "Please type your full name." });
        if (b.consent !== true) return json({ ok: false, error: "Please tick the box agreeing to sign electronically." });
        if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sig) || sig.length > 400000) return json({ ok: false, error: "Please add your signature." });
        patch = { status: "approved", signer_name: name, signature: sig, signed_at: now, ip: clientIp(req), agent: agentOf(req) };
      } else {
        patch = { status: "declined", signer_name: clean(b.signer_name, 120) || null, signed_at: now, decline_note: clean(b.note, 500) || null, ip: clientIp(req), agent: agentOf(req) };
      }
      // conditional on still pending, so a double tap or a withdraw racing it cannot both land
      const r = await rest(`customer_change_orders?id=eq.${id}&owner=eq.${owner}&status=eq.pending`, {
        method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(patch),
      });
      if (!r.ok || !rows(r).length) return json({ ok: false, error: "This change order was just updated. Reload the page." }, 409);
      return json(await view(c));
    }

    if (b.op === "review") {
      if (limited("rev:" + ip, 12)) return json({ ok: false, error: "Too many tries. Try again in a few minutes." }, 429);
      if (c.job.status !== "done") return json({ ok: false, error: "You can review the work once the job is finished." });
      const overall = Math.round(num(b.rating));
      if (overall < 1 || overall > 5) return json({ ok: false, error: "Pick 1 to 5 stars first." });
      const text = clean(b.text, 2000);
      const cats: Row = {};
      REV_CATS.forEach((k) => { const v = Math.round(num((b.cats ?? {})[k])); if (v >= 1 && v <= 5) cats[k] = v; });
      const shared = sharedPhotos(c.job, l);
      const pics = [...new Set(arr(b.photos).map((k) => Math.floor(num(k))))].filter((k) => k >= 0 && k < shared.length).slice(0, 6).map((k) => shared[k]);
      const now = new Date().toISOString();
      const words = {
        overall, overall_comment: text || null, cats, would_hire: typeof b.hire === "boolean" ? b.hire : null,
        photos: pics, share: b.share !== false,
      };
      const sel = `owner=eq.${owner}&job_id=eq.${jid}&sample=is.false`;
      const done = rows(await rest(`review_requests?${sel}&used_at=not.is.null&select=token&order=used_at.desc&limit=1`))[0];
      let r: { ok: boolean; status: number; data: any };
      if (done) {
        r = await rest(`review_requests?token=eq.${done.token}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ ...words, edited_at: now }) });
      } else {
        const open = rows(await rest(`review_requests?${sel}&used_at=is.null&select=token&order=created_at.desc&limit=1`))[0];
        const who = { customer_name: clean(c.job.name, 120) || null, job_title: clean(c.job.title, 160) || null, source: "portal" };
        r = open
          ? await rest(`review_requests?token=eq.${open.token}&used_at=is.null`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ ...words, ...who, used_at: now }) })
          : await rest("review_requests", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ ...words, ...who, owner, job_id: l.job_id, used_at: now }) });
      }
      if (!r.ok) { console.error("review save", r.status, JSON.stringify(r.data).slice(0, 300)); return json({ ok: false, error: "Couldn't post your review. Try again." }, 500); }
      return json(await view(c));
    }

    if (b.op === "pay") {
      if (limited("pay:" + ip, 10)) return json({ ok: false, error: "Too many attempts. Try again in a few minutes." }, 429);
      const no = (error: string) => json({ ok: false, error });
      /* BuilderPro's own invoices (2026-12-01; no HighLevel): this job's newest open one, else one
         sent to this homeowner's email. The link opens the invoice page, which pays by card on the
         contractor's own Stripe and marks it paid. */
      const sel = "select=token,total,paid,status,created_at&status=in.(sent,viewed,partial)&order=created_at.desc&limit=1";
      let inv = rows(await rest(`invoices?owner=eq.${owner}&job_id=eq.${jid}&${sel}`))[0];
      const em = String(c.job.email ?? "").trim().toLowerCase();
      if (!inv && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) inv = rows(await rest(`invoices?owner=eq.${owner}&email=ilike.${encodeURIComponent(em)}&${sel}`))[0];
      if (!inv) return no("There's no open invoice yet. Your contractor will send one when a payment is due.");
      return json({ ok: true, url: `${PORTAL_URL}#inv=${inv.token}`, amount: Math.max(0, num(inv.total) - num(inv.paid)) });
    }

    return json({ ok: false, error: "unknown op" }, 400);
  } catch (e) {
    console.error("customer-portal", e);
    return json({ ok: false, error: "Something went wrong. Try again." }, 500);
  }
});
