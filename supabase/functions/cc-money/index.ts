// cc-money: the Command Center's Money page (an ADMIN_EMAILS login).
//   { op: "get" }   this month: revenue, what it costs (per-use + fixed), profit, each plan's worst-case
//                   margin, the Twilio bill vs our estimate, warnings, and the before-launch checklist
//   { op: "home" }  the first page in one answer: the money above plus rpc cc_home (customers, requests,
//                   errors, checks) and rpc cc_charts (sign-ups, visitors, saved months); Twilio's own bill is skipped so it stays quick
//   { op: "save", unit?, fixed?, checklist? }   change the per-use prices, the fixed costs, or tick checklist items
//
// Why: launch risks 13 (fixed costs aren't in the per-plan numbers) and 14 (Twilio or AI prices go up).
// The prices live in ai_config (unit_costs, fixed_costs) so a price change is one edit here, and every
// plan's margin is re-checked against it. When Twilio is connected, its own usage records for the month
// are read (a free GET) and compared with what our prices predict, so a quiet price rise shows up.
// Deploy: --no-verify-jwt (the admin check is below)
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "", SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ADMINS = (Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
const TW_SID = (Deno.env.get("TWILIO_ACCOUNT_SID") ?? "").trim(), TW_TOKEN = (Deno.env.get("TWILIO_AUTH_TOKEN") ?? "").trim();
const TAX_ON = (Deno.env.get("STRIPE_TAX") ?? "").trim().toLowerCase() === "on";
const sb = (p: string, i: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${p}`, { ...i, headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", ...(i.headers ?? {}) } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
const rows = async (p: string): Promise<Row[]> => { try { const r = await sb(p); const d = r.ok ? await r.json() : []; return Array.isArray(d) ? d : []; } catch { return []; } };
async function admin(req: Request) {
  const tok = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!tok || !ADMINS.length) return "";
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${tok}`, apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "" } });
  const e = r.ok ? String((await r.json())?.email ?? "").toLowerCase() : "";
  return ADMINS.includes(e) ? e : "";
}

/* what each thing costs us (defaults = the estimates the plans were priced on, 2026-12) */
const UNIT0 = { call_min: 0.12, text: 0.011, number_month: 3, a2p_once: 19, ai_msg: 0.1, stripe_pct: 3.6, stripe_fixed: 0.3, tax_pct: 0.5, checked_at: "" };
type Unit = typeof UNIT0;
type Fixed = { name: string; usd: number; every: "month" | "year" | "once" };
/* the plans' monthly prices (the pricing switch updates these) */
const PRICES: Record<string, number> = { foundation: 49, os: 129, enterprise: 249 };
const NAMES: Record<string, string> = { foundation: "Solo", os: "Crew", enterprise: "Unlimited" };
/* the before-launch checklist: accounts that have to be in the LLC's (or an adult's) name */
const CHECKLIST = [
  ["llc", "LLC formed and EIN issued", "Everything below goes in its name."],
  ["bank", "Business bank account", "Stripe pays out here."],
  ["stripe", "Stripe account owned by the LLC", "Business details, bank and tax ID updated in Stripe."],
  ["twilio", "Twilio account owned by the LLC", "Needed for texting registration (A2P brand uses the EIN)."],
  ["anthropic", "Anthropic account billed to the LLC", "Lisa and the AI team."],
  ["supabase", "Supabase organization billed to the LLC", ""],
  ["domain", "Domain and email (Resend) in the LLC's name", ""],
  ["apple", "Apple developer account as the LLC", "Needs a D-U-N-S number."],
  ["google", "Google Play developer account as the LLC", ""],
  ["github", "GitHub organization for the code", ""],
  ["tax", "Sales tax: Stripe Tax on and states registered", "Then set the STRIPE_TAX secret to on."],
  ["insurance", "Business insurance (general + cyber)", ""],
  ["terms", "Terms and privacy name the LLC", ""],
];
const num = (v: unknown, lo = 0, hi = 100000) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo; };
const round = (n: number) => Math.round(n * 100) / 100;
async function cfg(key: string): Promise<string> { return String((await rows(`ai_config?key=eq.${key}&select=value`))[0]?.value ?? ""); }
async function cfgSet(key: string, value: string) {
  await sb("ai_config?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ key, value }) });
}
const parse = <T>(s: string, d: T): T => { try { const v = JSON.parse(s); return v ?? d; } catch { return d; } };

/* Twilio's own numbers for this month (GET, free) */
async function twilioMonth(): Promise<Row | null> {
  if (!TW_SID || !TW_TOKEN) return null;
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TW_SID}/Usage/Records/ThisMonth.json?PageSize=200`, { headers: { Authorization: "Basic " + btoa(`${TW_SID}:${TW_TOKEN}`) }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return { error: "Twilio said " + r.status };
    const recs: Row[] = (await r.json())?.usage_records ?? [];
    const get = (c: string) => recs.find((x) => x.category === c) ?? {};
    const usd = (c: string) => Math.abs(Number(get(c).price) || 0), qty = (c: string) => Number(get(c).usage) || 0;
    return {
      total: usd("totalprice"),
      calls: { usd: usd("calls"), minutes: qty("calls") },
      sms: { usd: usd("sms"), count: qty("sms") },
      numbers: { usd: usd("phonenumbers") },
      speech: { usd: usd("speech-recognition") + usd("calls-text-to-speech") },
    };
  } catch { return { error: "Couldn't reach Twilio" }; }
}

async function report(quick = false) {
  const month = new Date().toISOString().slice(0, 7);
  const [unitS, fixedS, checkS, accts, um, cai, cc, nums, lims, tw] = await Promise.all([
    cfg("unit_costs"), cfg("fixed_costs"), cfg("launch_checklist"),
    rows("accounts?kind=eq.customer&select=status,plan,price_monthly,email,stripe_subscription_id"),
    rows(`usage_month?month=eq.${month}&select=user_id,lisa_minutes,minutes,texts`),
    rows(`cai_usage?month=eq.${month}&select=cost_cents`),
    rows(`cc_usage?month=eq.${month}&select=cost_cents`),
    rows("text_numbers?live=is.true&select=number,texts_ok"),
    rows("plan_limits?select=*"),
    quick ? null : twilioMonth(),
  ]);
  const unit: Unit = { ...UNIT0, ...parse<Partial<Unit>>(unitS, {}) };
  const fixed: Fixed[] = parse<Fixed[]>(fixedS, []);
  const checked: Record<string, string> = parse<Record<string, string>>(checkS, {});

  // our own and demo accounts (accounts.kind) are never revenue
  const paying = accts.filter((a) => a.status === "active" && a.plan !== "free" && !/\+test|@example\./i.test(String(a.email ?? "")));
  const freeCount = accts.filter((a) => a.plan === "free").length;
  const mrr = paying.reduce((s, a) => s + (Number(a.price_monthly) || 0), 0);
  const minutes = um.reduce((s, u) => s + (Number(u.lisa_minutes) || 0), 0), texts = um.reduce((s, u) => s + (Number(u.texts) || 0), 0);
  const aiTeam = cai.reduce((s, x) => s + (Number(x.cost_cents) || 0), 0) / 100, ccAi = cc.reduce((s, x) => s + (Number(x.cost_cents) || 0), 0) / 100;
  const varCost = {
    calls: round(minutes * unit.call_min), texts: round(texts * unit.text), numbers: round(nums.length * unit.number_month),
    stripe: round(mrr * unit.stripe_pct / 100 + paying.length * unit.stripe_fixed), tax: TAX_ON ? round(mrr * unit.tax_pct / 100) : 0,
    ai_team: round(aiTeam), command_center_ai: round(ccAi),
  };
  const variable = round(Object.values(varCost).reduce((s, v) => s + v, 0));
  const perMonth = (f: Fixed) => f.every === "month" ? f.usd : f.every === "year" ? f.usd / 12 : 0;
  const fixedMonth = round(fixed.reduce((s, f) => s + perMonth(f), 0));
  const oneTime = round(fixed.filter((f) => f.every === "once").reduce((s, f) => s + f.usd, 0));
  const profit = round(mrr - variable - fixedMonth);

  /* every plan used to the limit: still worth it at today's prices? */
  const plans = lims.filter((l) => PRICES[l.plan]).map((l) => {
    const price = PRICES[l.plan];
    const cost = round(Number(l.call_minutes) * unit.call_min + Number(l.texts) * unit.text + unit.number_month
      + (l.plan === "enterprise" ? Number(l.ai_team_msgs) * unit.ai_msg : 0)
      + price * unit.stripe_pct / 100 + unit.stripe_fixed + (TAX_ON ? price * unit.tax_pct / 100 : 0));
    return { plan: l.plan, name: NAMES[l.plan], price, minutes: Number(l.call_minutes), texts: Number(l.texts), worst_cost: cost, margin: Math.round((price - cost) / price * 100) };
  });
  // how many customers cover the fixed costs (on the cheapest plan's worst case)
  const cheapest = plans.slice().sort((a, b) => a.price - b.price)[0];
  const breakEven = cheapest && cheapest.price > cheapest.worst_cost ? Math.ceil(fixedMonth / (cheapest.price - cheapest.worst_cost)) : null;

  /* Twilio's real bill vs what our per-minute and per-text prices predict */
  let twilio: Row | null = null;
  if (tw && !tw.error) {
    const r3 = (n: number) => Math.round(n * 1000) / 1000;
    twilio = { ...tw, per_text: tw.sms.count ? r3(tw.sms.usd / tw.sms.count) : null, per_min: tw.calls.minutes ? r3((tw.calls.usd + tw.speech.usd) / tw.calls.minutes) : null };
  } else if (tw?.error) twilio = { error: tw.error };

  const warnings: { level: string; text: string }[] = [];
  for (const p of plans) if (p.margin < 30) warnings.push({ level: p.margin < 10 ? "high" : "warn", text: `${p.name} keeps only ${p.margin}% if a customer uses every minute and text ($${p.worst_cost.toFixed(2)} of $${p.price}). Raise the price, lower the allowance, or check the per-use prices.` });
  if (twilio?.per_text && twilio.per_text > unit.text * 1.2) warnings.push({ level: "warn", text: `Texts are costing $${twilio.per_text} each on the Twilio bill, more than the $${unit.text} we plan on. Update the price below.` });
  if (twilio?.per_min && twilio.per_min > unit.call_min) warnings.push({ level: "warn", text: `Twilio's part of a call minute is $${twilio.per_min}, above the $${unit.call_min} we plan for the whole minute (AI included). Update the price below.` });
  if (paying.length && profit < 0) warnings.push({ level: "high", text: `This month is running at a loss: $${profit.toFixed(2)}.` });
  const age = unit.checked_at ? (Date.now() - Date.parse(unit.checked_at)) / 864e5 : 999;
  if (age > 90) warnings.push({ level: "info", text: "The per-use prices haven't been checked in 3 months. Compare them with Twilio's and Anthropic's price pages, then press Save." });

  return {
    ok: true, month, unit, fixed, tax_on: TAX_ON,
    revenue: { mrr, paying: paying.length, free: freeCount, no_card: paying.filter((a) => !a.stripe_subscription_id).length },
    usage: { minutes, texts, numbers: nums.length, texting_pending: nums.filter((n) => n.texts_ok === false).length },
    variable: varCost, variable_total: variable, fixed_month: fixedMonth, one_time: oneTime, profit, break_even: breakEven,
    plans, twilio, warnings,
    checklist: CHECKLIST.map(([key, title, note]) => ({ key, title, note, done: checked[key] || "" })),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const who = await admin(req);
  if (!who) return json({ ok: false, error: "not authorized" }, 403);
  const b: Row = await req.json().catch(() => ({}));
  if (b.op === "save") {
    if (b.unit && typeof b.unit === "object") {
      const cur = { ...UNIT0, ...parse<Partial<Unit>>(await cfg("unit_costs"), {}) };
      const u = b.unit as Row;
      const next = { call_min: num(u.call_min ?? cur.call_min, 0, 5), text: num(u.text ?? cur.text, 0, 1), number_month: num(u.number_month ?? cur.number_month, 0, 100),
        a2p_once: num(u.a2p_once ?? cur.a2p_once, 0, 500), ai_msg: num(u.ai_msg ?? cur.ai_msg, 0, 5), stripe_pct: num(u.stripe_pct ?? cur.stripe_pct, 0, 20),
        stripe_fixed: num(u.stripe_fixed ?? cur.stripe_fixed, 0, 5), tax_pct: num(u.tax_pct ?? cur.tax_pct, 0, 5), checked_at: new Date().toISOString() };
      await cfgSet("unit_costs", JSON.stringify(next));
    }
    if (Array.isArray(b.fixed)) {
      const f = (b.fixed as Row[]).slice(0, 40).map((x) => ({ name: String(x.name ?? "").trim().slice(0, 60), usd: num(x.usd, 0, 100000), every: ["month", "year", "once"].includes(x.every) ? x.every : "month" })).filter((x) => x.name);
      await cfgSet("fixed_costs", JSON.stringify(f));
    }
    if (b.checklist && typeof b.checklist === "object") {
      const cur = parse<Record<string, string>>(await cfg("launch_checklist"), {});
      for (const [k, v] of Object.entries(b.checklist as Row)) if (CHECKLIST.some((c) => c[0] === k)) { if (v) cur[k] = new Date().toISOString().slice(0, 10); else delete cur[k]; }
      await cfgSet("launch_checklist", JSON.stringify(cur));
    }
    sb("audit_log", { method: "POST", body: JSON.stringify({ actor: who, op: "money.save", args: { unit: !!b.unit, fixed: Array.isArray(b.fixed), checklist: !!b.checklist }, ok: true, status: 200 }) }).catch(() => {});
    return json({ ok: true });
  }
  if (b.op === "home") {
    const rpc = (n: string) => sb("rpc/" + n, { method: "POST", body: "{}" }).then((r) => r.ok ? r.json() : null).catch(() => null);
    const [money, h, charts] = await Promise.all([report(true), rpc("cc_home"), rpc("cc_charts")]);
    if (!h) return json({ ok: false, error: "Couldn't read the numbers. Try again in a moment." }, 500);
    return json({ ...money, email: who, home: h, charts });
  }
  return json(await report());
});
