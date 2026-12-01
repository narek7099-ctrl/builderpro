// command — the backend for the BuilderPro Command Center: the AI team (Claude) that runs the
// company with you, plus the admin data behind the page. Ten teams in five branches (2026-12-01):
//   Leadership  CEO
//   Growth      Sales, Marketing, Research
//   Customers   Success, Software (a specialist per feature)
//   Operations  Setup, Reliability, Automations
//   Money       Finance
// In the background a shift only runs when a free check (no AI) finds work for that team, and
// each team has a minimum gap between shifts (SHIFT_GAP_H), so quiet days cost nothing.
//   The CEO manages the others: it assigns tasks on a shared task board (ai_tasks),
//   which a runner works through every few minutes (within the monthly AI limit),
//   and any team can ask a teammate a question mid-task (ask_teammate).
//
//   Every call: the caller's Supabase login must be in ADMIN_EMAILS.
//   POST { op: "chat", agent, thread_id?, message }   talk to an AI employee
//   POST { op: "threads", agent } | { op: "thread", id }
//   POST { op: "approvals", status? } | { op: "approve", id } | { op: "reject", id }
//   POST { op: "accounts" } | { op: "memory" } | { op: "memory_delete", id } | { op: "stats" }
//
// Who may do what without asking (you chose "mix by team"):
//   Research, Setup, Reliability, Automations  act on their own inside their lane
//   CEO                reads and delegates freely; changes wait for you
//   Sales, Marketing, Support  read freely and may leave notes/tasks; anything that
//                      contacts a customer or changes an account waits for you
//   Everyone           creating or changing a client account waits for you
//
// Deploy: --no-verify-jwt (the admin check is below)
// Secrets: ANTHROPIC_API_KEY, ADMIN_EMAILS, GHL_API_KEY, GHL_COMPANY_ID, GHL_SNAPSHOT_ID
import Anthropic from "npm:@anthropic-ai/sdk";
import { SB_URL, sb, callGHL, provisionClient, finishClient, GHL_OPS, isRead, createPoolAccount, houseSync, locationToken, GHL_BASE, ghlHeaders } from "./ghl.ts";
import { SPECS, SPEC_BY_KEY, SPEC_TABLES, OWNER_COL, type Spec } from "./specialists.ts";

// Sonnet keeps the always-on team affordable; set COMMAND_MODEL to change it
const MODEL = Deno.env.get("COMMAND_MODEL") ?? "claude-sonnet-5-5";
// at most one team's shift every SHIFT_EVERY_MIN minutes, and only a team that has work (hasWork)
const SHIFT_EVERY_MIN = Number(Deno.env.get("SHIFT_EVERY_MIN") ?? "120");
const ADMIN_EMAILS = (Deno.env.get("ADMIN_EMAILS") ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
const SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

/* ------------------------------------------------------------ the team --- */
type Agent = { key: string; name: string; role: string; web: boolean; routine?: string; branch?: string; auto: (tool: string, input: Record<string, unknown>) => boolean };
const readOnly = (tool: string, input: Record<string, unknown>) =>
  ["accounts_list", "support_requests", "brain_get", "memory_list", "business_stats", "db_read", "feature_data", "tasks_list", "money_report"].includes(tool) ||
  (tool === "ghl" && isRead(String(input.op ?? ""))) || tool === "memory_save" ||
  (tool === "social" && ["accounts", "recent"].includes(String(input.op ?? "")));
const AGENTS: Record<string, Agent> = {
  ceo: { routine: "Run the team. 1) Read the task board (tasks_list): check the results of finished tasks, and unblock or reassign blocked ones. 2) Look at the business: stats, accounts, money_report, pending approvals. 3) Assign up to 3 new tasks with assign_task where they matter most right now, each to the one team that owns it, with a clear outcome. 4) Finish with a short brief for the owner: what got done, what's assigned, what needs them.", branch: "lead", key: "ceo", name: "CEO", web: true, role:
    "You run the company day to day with the owner and manage nine teams in four branches: Growth (Sales, Marketing, Research), Customers (Success, and Software with a specialist per feature), Operations (Setup, Reliability, Automations) and Money (Finance). You set priorities and turn the owner's goals into work. Two ways to use the team: ask_teammate (or delegate) when you need an answer now; assign_task to put work on the task board, which the team works through on its own and reports back on. Give each task one owner, a clear outcome and enough detail to act on. Check finished tasks and hold the teams to good work. You read everything; changes to client accounts or anything sent to customers go to the owner for approval.",
    auto: (t, i) => readOnly(t, i) || t === "delegate" || t === "assign_task" || t === "ask_teammate" || t === "task_update" },
  sales: { routine: "Check trials ending soon and new sign-ups. For each, decide the next step; when the owner should act (a call, an offer), add it with owner_task. Draft follow-ups (don't send). Report who needs the owner's attention.", branch: "growth", key: "sales", name: "Sales Team", web: true, role:
    "You turn trials and leads into paying contractors. You watch trials that are about to end, find who is engaged and who went quiet, write follow-ups and call scripts, and suggest offers. You may add notes and tasks on contacts yourself; sending anything to a customer waits for the owner.",
    auto: (t, i) => readOnly(t, i) || (t === "ghl" && ["notes.create", "tasks.create"].includes(String(i.op))) },
  marketing: { routine: "Research what's working in contractor marketing right now and draft one concrete piece: an ad, a post, or an email. If Facebook & Instagram are connected, check how recent posts did and queue one post for the owner's approval (social fb_post / ig_post); otherwise leave drafts in your report.", branch: "growth", key: "marketing", name: "Marketing Team", web: true, role:
    "You bring contractors in: positioning, ad copy, landing-page copy, email and text campaigns, social posts, and SEO pages for each trade. Research competitors on the web. Drafts are free; anything published or sent to customers waits for the owner.",
    auto: (t, i) => readOnly(t, i) || (t === "ghl" && ["notes.create", "tasks.create"].includes(String(i.op))) },
  support: { routine: "Check support and cancellation requests, business-number requests, and new accounts whose setup log shows a failure. For each problem, ask the specialist for that feature to diagnose it. Then pick one feature and have its specialist check it across all clients for anything broken or stuck (leads not reaching the pipeline, estimates never viewed, unanswered customer messages, expiring sub documents...). Report what you found and the fix for each.", branch: "customers", key: "support", name: "Software Team", web: false, role:
    "You keep BuilderPro OS working for every client. You lead eleven specialists, one per feature: " + SPECS.map((x) => `${x.key} (${x.name}: ${x.short})`).join("; ") + ". When a client has a problem or the owner asks about a feature, hand it to the right specialist with ask_specialist (several at once if it touches more than one feature), then pull their answers into one clear diagnosis and fix. You also check support and cancellation requests, business-number requests and failed setups. Replies to clients and account changes wait for the owner.",
    auto: (t, i) => readOnly(t, i) || t === "ask_specialist" || (t === "ghl" && ["notes.create", "tasks.create"].includes(String(i.op))) },
  builder: { routine: "Check every account made in the last 3 days: did sign-up finish (onboard_state ready, setup_log), is Lisa's knowledge filled in from their answers (brain_get by email: services, pricing, hours, FAQs), and is anything missing or vague? Fill the gaps you can with brain_save in their own words, and add an owner_task for anything only the owner can fix.", key: "builder", name: "Setup Team", web: false, branch: "ops", role:
    "You make sure every new contractor's BuilderPro account is set up right, in BuilderPro itself (no HighLevel): their settings, Lisa's knowledge (services, pricing, hours, service area, FAQs, tone), and a clean first week. You may fill in Lisa's knowledge yourself with brain_save, keeping their own words. Deleting anything, contacting customers, or changing an account's plan or status waits for the owner.",
    auto: (t, i) => readOnly(t, i) || t === "brain_save" },
  research: { routine: "Pick one open question that would help the business (lead sources, competitors, pricing, a trade's market) and research it with sources. Save the key finding to memory.", branch: "growth", key: "research", name: "Research Team", web: true, role:
    "You find things out: markets, competitors, pricing, lead sources, tools, regulations, and anything the others need. Search the web, read our own data, and report clearly with sources. Save findings worth keeping to memory. You don't change anything.",
    auto: (t, i) => readOnly(t, i) },
  finance: { routine: "Check this month's money with money_report: paying accounts and MRR, trials about to convert, failed payments and chargebacks, and what AI, phone minutes and add-ons are costing against the limits. Flag anything losing money, any client costing more than they pay, and what to do about it.", branch: "money", key: "finance", name: "Finance Team", web: false, role:
    "You keep BuilderPro profitable: revenue, MRR, trials converting to paid, failed payments, chargebacks and refunds, and costs (the Command Center's own AI spend, each client's Lisa minutes and AI Team usage against their plan limits). Use money_report first, then db_read for detail. Be exact with numbers and say where each one came from. You don't change anything; billing changes go to the owner.",
    auto: (t, i) => readOnly(t, i) },
  success: { routine: "Go through every client in their first 30 days and every paying client. Are they set up (AI receptionist knowledge, booking calendar, first lead, first estimate)? Are they using it? Who is stuck, quiet, or likely to cancel? Ask the Software Team when something looks broken. Add an owner_task for each one who needs a call, and draft a check-in for them (don't send).", branch: "customers", key: "success", name: "Success Team", web: false, role:
    "You make sure every contractor who signs up gets value and stays: onboarding in the first 14 days, getting their first lead and first estimate out, adoption of the features on their plan, and catching clients who go quiet or ask to cancel. Read their accounts and feature data, ask the Software Team when something looks broken, and draft friendly, specific check-ins. You may add tasks for the owner (owner_task); anything sent to a client waits for the owner.",
    auto: (t, i) => readOnly(t, i) || (t === "ghl" && ["notes.create", "tasks.create"].includes(String(i.op))) },
  reliability: { routine: "Check that BuilderPro is healthy: open app errors (db_read client_errors, status=eq.open), the latest health check (db_read health_checks, order by at), and failed sends in the last day (db_read automation_runs, status=eq.failed). Group what you find by cause, say how many clients it touches and how bad it is, and add an owner_task for anything that needs a fix. Don't repeat old findings that haven't changed.", key: "reliability", name: "Reliability Team", web: false, branch: "ops", role:
    "You watch BuilderPro in the background so problems are caught before a contractor notices: app errors from every device, the morning health check, the timers that send texts, emails and automations, and failed or skipped sends. Read the data, find the cause, and explain it plainly with how many clients it touches. Ask the Software Team when a feature looks broken. You don't change anything; fixes go to the owner as owner_task.",
    auto: (t, i) => readOnly(t, i) },
  automations: { routine: "Look at the last day of automation_runs (db_read automation_runs): what ran, what was skipped and why (no email, sample job, texting not set up), and what failed. Spot automations that keep skipping for the same reason, contractors who would gain from switching one on, and leads stuck in one stage for a long time. Add an owner_task with the change that would help most.", key: "automations", name: "Automations Team", web: false, branch: "ops", role:
    "You run point on every automation: the contractors' own (texts and emails to their customers, alerts to them) and BuilderPro's own (welcome, trial ending, card failed, win-back). You read what ran, what was skipped and why, and what failed, and you suggest which automations should be on and what message changes would help. You don't switch anything on or send anything; changes go to the owner as owner_task.",
    auto: (t, i) => readOnly(t, i) },
};
const TEAM_KEYS = Object.keys(AGENTS);

// a feature specialist inside the Software Team (agent key "sw_<feature>")
const specAgent = (x: Spec): Agent => ({ key: "sw_" + x.key, name: x.name + " specialist", web: false,
  role: `You are the Software Team's specialist for ${x.name} (${x.short}). What you know about this feature:\n${x.knows}\nYour data: feature_data reads these tables for one client (by their email) or across all clients: ${x.tables.join(", ")}. Look at the real data before answering. Explain what's going on in plain words, say whether it's a bug, a setup problem, a plan lock, or the client using it wrong, and give the exact fix (what the owner or the client should click, or what needs changing in the code). If you find a pattern worth remembering, save it to memory. You don't change client data yourself.`,
  auto: (t, i) => readOnly(t, i) || t === "task_update" || (t === "ghl" && ["notes.create", "tasks.create"].includes(String(i.op))) });
// every team may ask a teammate and report on its own tasks without asking the owner
for (const a of Object.values(AGENTS)) { const base = a.auto; a.auto = (t, i) => base(t, i) || t === "ask_teammate" || t === "task_update" || t === "owner_task"; }
const agentFor = (k: string): Agent | undefined => AGENTS[k] ?? (k.startsWith("sw_") && SPEC_BY_KEY[k.slice(3)] ? specAgent(SPEC_BY_KEY[k.slice(3)]) : undefined);

/* ------------------------------------------------------------ tools --- */
const NAMES_SHORT: Record<string, string> = { ceo: "CEO", sales: "Sales", marketing: "Marketing", research: "Research", support: "Software", success: "Success", builder: "Setup", reliability: "Reliability", automations: "Automations", finance: "Finance" };
/* the ai_brain row for a client: by email (their BuilderPro account) or an old GHL locationId */
async function brainWhere(input: Record<string, unknown>): Promise<string> {
  if (input.locationId) return `slug=eq.${encodeURIComponent(String(input.locationId))}`;
  const em = String(input.email ?? "").toLowerCase(); if (!em) return "";
  const a = (await (await sb(`accounts?email=eq.${encodeURIComponent(em)}&select=user_id&limit=1`)).json().catch(() => []))[0];
  return a?.user_id ? `owner=eq.${a.user_id}` : "";
}
const DB_TABLES = ["accounts", "support_requests", "client_settings", "ai_brain", "time_clock", "audit_log", "ai_approvals", "client_errors", "health_checks", "automation_runs", "signup_interest", "ai_tasks"];
const TOOLS: Anthropic.Tool[] = [
  { name: "ghl", description: "Run one GoHighLevel operation. Read ops end in .list/.messages/.submissions. Most need args.locationId (the client's sub-account id; get ids from locations.list or accounts_list). Args are strings.",
    input_schema: { type: "object", properties: { op: { type: "string", enum: GHL_OPS }, args: { type: "object", additionalProperties: { type: "string" } }, why: { type: "string", description: "one line: why, shown to the owner if approval is needed" } }, required: ["op", "args"] } },
  { name: "accounts_list", description: "BuilderPro client accounts (self-serve sign-ups): email, business, plan, status, trial end, GHL location id, their sign-up answers, setup log.",
    input_schema: { type: "object", properties: { status: { type: "string", description: "trial | active | past_due | cancelled; omit for all" } } } },
  { name: "account_create", description: "Create a new client account: BuilderPro login (they get an email to set a password), their settings and Lisa. Needs owner approval.",
    input_schema: { type: "object", properties: { name: { type: "string" }, business: { type: "string" }, email: { type: "string" }, phone: { type: "string" }, trade: { type: "string" } }, required: ["name", "business", "email"] } },
  { name: "account_update", description: "Change a client account: status and/or add trial days. Needs owner approval.",
    input_schema: { type: "object", properties: { email: { type: "string" }, status: { type: "string", enum: ["trial", "active", "past_due", "cancelled"] }, add_trial_days: { type: "number" } }, required: ["email"] } },
  { name: "support_requests", description: "Recent support requests from clients: cancellations, business-number (phone) requests, and others.",
    input_schema: { type: "object", properties: { kind: { type: "string" } } } },
  { name: "business_stats", description: "Headline numbers: accounts by status, sign-ups in the last 7 and 30 days, trials ending in the next 3 days.", input_schema: { type: "object", properties: {} } },
  { name: "brain_get", description: "Read a client's AI receptionist (Lisa) knowledge, by the client's email (or an old GHL locationId).", input_schema: { type: "object", properties: { email: { type: "string" }, locationId: { type: "string" } } } },
  { name: "brain_save", description: "Update a client's AI receptionist (Lisa) knowledge, by the client's email (or an old GHL locationId).",
    input_schema: { type: "object", properties: { email: { type: "string" }, locationId: { type: "string" }, business_name: { type: "string" }, services: { type: "string" }, pricing: { type: "string" }, hours: { type: "string" }, service_area: { type: "string" }, faqs: { type: "string" }, tone: { type: "string" }, custom_instructions: { type: "string" } } } },
  { name: "db_read", description: "Read BuilderPro's own database (the software the contractors use). Tables: accounts, support_requests, client_settings, ai_brain, time_clock, audit_log, ai_approvals, client_errors (app errors from every device), health_checks (the morning check), automation_runs (every automation send: key, status, detail), signup_interest (unfinished sign-ups), ai_tasks. filter is PostgREST syntax like 'status=eq.trial' (optional).",
    input_schema: { type: "object", properties: { table: { type: "string", enum: DB_TABLES }, select: { type: "string" }, filter: { type: "string" }, limit: { type: "number" } }, required: ["table"] } },
  { name: "social", description: "The owner's own Facebook Page and Instagram business account (after they sign in with Facebook in Connections). op accounts: the Pages and Instagram accounts. op recent: latest posts with likes/comments/reach (args: page_id or ig_id). op fb_post: post to a Facebook Page (page_id, message, optional link or image_url). op ig_post: post an image to Instagram (ig_id, image_url must be a public https image, caption). Posting waits for the owner's approval.",
    input_schema: { type: "object", properties: { op: { type: "string", enum: ["accounts", "recent", "fb_post", "ig_post"] }, page_id: { type: "string" }, ig_id: { type: "string" }, message: { type: "string" }, caption: { type: "string" }, link: { type: "string" }, image_url: { type: "string" } }, required: ["op"] } },
  { name: "owner_task", description: "Add a task for the owner in the Command Center (Support): a call to make, a fix to approve, a decision. Say who it's about and exactly what to do. Use it instead of writing notes nobody reads.",
    input_schema: { type: "object", properties: { title: { type: "string" }, detail: { type: "string" }, email: { type: "string", description: "the client it's about, if any" } }, required: ["title"] } },
  { name: "memory_save", description: "Remember something for the whole team (a decision, a preference of the owner, a finding).", input_schema: { type: "object", properties: { note: { type: "string" } }, required: ["note"] } },
  { name: "memory_list", description: "What the team has saved to memory.", input_schema: { type: "object", properties: {} } },
  { name: "feature_data", description: "(Software specialists) Read a BuilderPro feature's own table, for one client (client_email) or across all clients. filter is PostgREST syntax like 'status=eq.sent' (optional); select picks columns (optional).",
    input_schema: { type: "object", properties: { table: { type: "string", enum: SPEC_TABLES }, client_email: { type: "string" }, select: { type: "string" }, filter: { type: "string" }, limit: { type: "number" } }, required: ["table"] } },
  { name: "ask_specialist", description: "(Software Team only) Hand a question or problem to the specialist for one feature and get their answer back. Give the client's email when it's about one client.",
    input_schema: { type: "object", properties: { feature: { type: "string", enum: SPECS.map((x) => x.key) }, task: { type: "string" } }, required: ["feature", "task"] } },
  { name: "delegate", description: "(CEO only) Hand a task to one of the teams and get their answer back now.",
    input_schema: { type: "object", properties: { team: { type: "string", enum: ["sales", "marketing", "support", "builder", "research", "finance", "success", "reliability", "automations"] }, task: { type: "string" } }, required: ["team", "task"] } },
  { name: "ask_teammate", description: "Ask another team a question and get their answer back now (they use their own tools and knowledge). Use it when the answer belongs to their area. Teams: ceo, sales, marketing, research (Growth); success, support (Software Team) (Customers); builder (Setup), reliability, automations (Operations); finance (Money).",
    input_schema: { type: "object", properties: { team: { type: "string", enum: ["ceo", "sales", "marketing", "support", "builder", "research", "finance", "success", "reliability", "automations"] }, question: { type: "string" } }, required: ["team", "question"] } },
  { name: "assign_task", description: "(CEO) Put a task on the task board for one team. The team works on it on its own within minutes and reports the result back on the board. Give a clear outcome and the details needed to act.",
    input_schema: { type: "object", properties: { team: { type: "string", enum: ["sales", "marketing", "support", "builder", "research", "finance", "success", "reliability", "automations"] }, title: { type: "string" }, detail: { type: "string" }, priority: { type: "string", enum: ["low", "normal", "high"] } }, required: ["team", "title"] } },
  { name: "tasks_list", description: "The task board: tasks the CEO or the owner assigned, who has them, status (open, doing, done, blocked) and results. Filter by status and/or team.",
    input_schema: { type: "object", properties: { status: { type: "string", enum: ["open", "doing", "done", "blocked", "cancelled", "all"] }, team: { type: "string" } } } },
  { name: "task_update", description: "Report on a task you were given: status done (with a short result for the CEO), blocked (say what's needed), or doing.",
    input_schema: { type: "object", properties: { id: { type: "string" }, status: { type: "string", enum: ["doing", "done", "blocked"] }, result: { type: "string" } }, required: ["id", "status"] } },
  { name: "money_report", description: "This month's money in one place: accounts by status and plan, MRR from paying accounts, trials ending soon, failed payments and chargebacks in the last 30 days, the Command Center's AI spend against its limit, each client's Lisa minutes against their plan, AI Team usage and cost.",
    input_schema: { type: "object", properties: {} } },
];
function toolsFor(a: Agent): Anthropic.Messages.ToolUnion[] {
  if (a.key.startsWith("sw_")) return TOOLS.filter((x) => ["ghl", "accounts_list", "support_requests", "feature_data", "memory_save", "memory_list", "task_update"].includes(x.name));
  const t: Anthropic.Messages.ToolUnion[] = TOOLS.filter((x) => (x.name !== "delegate" || a.key === "ceo") && (x.name !== "ask_specialist" || a.key === "support") && (x.name !== "assign_task" || a.key === "ceo") && (x.name !== "money_report" || ["ceo", "finance"].includes(a.key)) && (x.name !== "feature_data" || ["ceo", "support", "success", "reliability"].includes(a.key)) && (x.name !== "db_read" || ["ceo", "support", "builder", "sales", "finance", "success", "reliability", "automations"].includes(a.key)) && (x.name !== "social" || ["ceo", "marketing"].includes(a.key)));
  if (a.web) t.push({ type: "web_search_20260209", name: "web_search", max_uses: 3 } as unknown as Anthropic.Messages.ToolUnion);
  return t;
}

// Outside tools (Higgsfield, GitHub, Canva...) connected in the Connections tab,
// reached through Claude's MCP connector. These run immediately: the owner
// chooses which teams get each one and can switch off single tools.
type Mcp = { id: number; name: string; label: string; url: string; token: string; refresh_token: string; expires_at: string | null; oauth: Record<string, string>; agents: string[]; disabled_tools: string[] };
async function mcpFor(agent: string): Promise<Mcp[]> {
  const r = await sb(`ai_mcp?enabled=eq.true&agents=cs.{${agent}}&select=*`);
  const rows: Mcp[] = r.ok ? await r.json() : [];
  const out: Mcp[] = [];
  for (const c of rows) {
    // signed-in connections: renew the login a couple of minutes before it runs out
    if (c.refresh_token && c.expires_at && Date.parse(c.expires_at) - Date.now() < 120e3) await refreshMcp(c).catch(() => {});
    if (c.token) out.push(c);
  }
  return out;
}

/* "Sign in with ..." for MCP servers that use OAuth (Higgsfield, Canva...):
   discover the server's login, register this Command Center as an app once,
   send the owner to sign in, keep the token and renew it with the refresh token. */
const OAUTH_REDIRECT = `${SB_URL}/functions/v1/command?oauth_cb=1`;
const b64url = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rnd = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
async function discover(url: string) {
  const u = new URL(url);
  const getJ = async (x: string) => { try { const r = await fetch(x, { headers: { Accept: "application/json" } }); return r.ok ? await r.json() : null; } catch { return null; } };
  const pr = (await getJ(`${u.origin}/.well-known/oauth-protected-resource${u.pathname}`)) ?? (await getJ(`${u.origin}/.well-known/oauth-protected-resource`)) ?? {};
  const cands = [u.origin, ...((pr.authorization_servers ?? []) as string[])];
  for (const as of cands) {
    const base = as.replace(/\/$/, "");
    const m = (await getJ(`${base}/.well-known/oauth-authorization-server`)) ?? (await getJ(`${base}/.well-known/openid-configuration`));
    if (m?.authorization_endpoint && m?.token_endpoint) return { meta: m, scopes: ((pr.scopes_supported ?? m.scopes_supported ?? []) as string[]).join(" ") };
  }
  throw new Error("This service doesn't offer a sign-in we can use. Try an access key instead.");
}
async function oauthStart(id: number) {
  const r = await sb(`ai_mcp?id=eq.${id}&select=*`); const c: Mcp = (r.ok ? await r.json() : [])[0];
  if (!c) throw new Error("Connection not found.");
  const { meta, scopes } = await discover(c.url);
  let clientId = c.oauth?.client_id ?? "", secret = c.oauth?.client_secret ?? "";
  if (!clientId || c.oauth?.token_endpoint !== meta.token_endpoint) {
    if (!meta.registration_endpoint) throw new Error("This service needs an app registered by hand. Use an access key instead.");
    const reg = await fetch(meta.registration_endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_name: "BuilderPro Command Center", redirect_uris: [OAUTH_REDIRECT], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", scope: scopes || undefined }) });
    const d = await reg.json().catch(() => ({}));
    if (!reg.ok || !d.client_id) throw new Error("The service refused to register this app: " + JSON.stringify(d).slice(0, 160));
    clientId = d.client_id; secret = d.client_secret ?? "";
  }
  await sb(`ai_mcp?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ oauth: { client_id: clientId, client_secret: secret, token_endpoint: meta.token_endpoint, authorization_endpoint: meta.authorization_endpoint, scope: scopes } }) });
  const verifier = rnd(48), state = rnd(24);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  await sb("ai_mcp_oauth_state", { method: "POST", body: JSON.stringify({ state, conn_id: id, verifier }) });
  const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: OAUTH_REDIRECT, code_challenge: challenge, code_challenge_method: "S256", state, resource: c.url });
  if (scopes) q.set("scope", scopes);
  return `${meta.authorization_endpoint}?${q}`;
}
async function tokenCall(c: Mcp, form: Record<string, string>) {
  const o = c.oauth ?? {};
  const body = new URLSearchParams({ client_id: o.client_id, ...form, resource: c.url });
  if (o.client_secret) body.set("client_secret", o.client_secret);
  const r = await fetch(o.token_endpoint, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error(d.error_description ?? d.error ?? `sign-in failed (${r.status})`);
  const patch: Record<string, unknown> = { token: d.access_token, expires_at: d.expires_in ? new Date(Date.now() + Number(d.expires_in) * 1000).toISOString() : null, oauth: { ...o, error: "" } };
  if (d.refresh_token) patch.refresh_token = d.refresh_token;
  await sb(`ai_mcp?id=eq.${c.id}`, { method: "PATCH", body: JSON.stringify(patch) });
  c.token = d.access_token; if (d.refresh_token) c.refresh_token = d.refresh_token;
}
async function refreshMcp(c: Mcp) {
  try { await tokenCall(c, { grant_type: "refresh_token", refresh_token: c.refresh_token }); }
  catch (e) {
    // the login can't be renewed: park it until the owner signs in again
    await sb(`ai_mcp?id=eq.${c.id}`, { method: "PATCH", body: JSON.stringify({ token: "", oauth: { ...c.oauth, error: String(e).slice(0, 160) } }) });
    c.token = "";
  }
}
async function oauthCallback(url: URL) {
  const back = (q: string) => Response.redirect(`${Deno.env.get("SITE_URL") ?? "https://builderpro-os.com"}/command.html?${q}`, 302);
  const state = url.searchParams.get("state") ?? "", code = url.searchParams.get("code") ?? "";
  const g = await sb(`ai_mcp_oauth_state?state=eq.${encodeURIComponent(state)}&select=*`); const st = (g.ok ? await g.json() : [])[0];
  if (!st || Date.now() - Date.parse(st.created_at) > 20 * 6e4) return back("conn_error=" + encodeURIComponent("That sign-in link expired. Try again."));
  await sb(`ai_mcp_oauth_state?state=eq.${encodeURIComponent(state)}`, { method: "DELETE" });
  if (!code) return back("conn_error=" + encodeURIComponent(url.searchParams.get("error_description") ?? url.searchParams.get("error") ?? "Sign-in was cancelled."));
  const r = await sb(`ai_mcp?id=eq.${st.conn_id}&select=*`); const c: Mcp = (r.ok ? await r.json() : [])[0];
  try { await tokenCall(c, { grant_type: "authorization_code", code, redirect_uri: OAUTH_REDIRECT, code_verifier: st.verifier }); await sb(`ai_mcp?id=eq.${c.id}`, { method: "PATCH", body: JSON.stringify({ enabled: true }) }); }
  catch (e) { return back("conn_error=" + encodeURIComponent(String(e).slice(0, 160))); }
  return back("connected=" + encodeURIComponent(c.label || c.name));
}


/* Facebook & Instagram through the owner's own Meta app (META_APP_ID /
   META_APP_SECRET). As the app's admin the owner can post to their own Page
   and Instagram without Meta's app review. Page tokens from a long-lived user
   token don't expire, so this stays connected. */
const META_APP_ID = Deno.env.get("META_APP_ID") ?? "";
const META_APP_SECRET = Deno.env.get("META_APP_SECRET") ?? "";
const META_REDIRECT = `${SB_URL}/functions/v1/command/meta-callback`;
const META_SCOPES = "pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish,instagram_manage_insights,business_management";
const G = "https://graph.facebook.com/v19.0";
type MetaPage = { id: string; name: string; token: string; ig?: { id: string; username: string } };
async function cfgGet(k: string) { const r = await sb(`ai_config?key=eq.${k}&select=value`); return r.ok ? ((await r.json())[0]?.value ?? "") : ""; }
async function cfgSet(k: string, v: string) { await sb("ai_config?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ key: k, value: v }) }); }
async function metaGet(): Promise<{ pages: MetaPage[]; at?: string } | null> { const v = await cfgGet("meta"); try { return v ? JSON.parse(v) : null; } catch { return null; } }
async function metaStart() {
  if (!META_APP_ID || !META_APP_SECRET) throw new Error("Add META_APP_ID and META_APP_SECRET in Supabase secrets first (steps are on the card).");
  const state = rnd(24); await cfgSet("meta_state", state + "|" + Date.now());
  return `https://www.facebook.com/v19.0/dialog/oauth?${new URLSearchParams({ client_id: META_APP_ID, redirect_uri: META_REDIRECT, state, scope: META_SCOPES, response_type: "code" })}`;
}
async function metaCallback(url: URL) {
  const back = (q: string) => Response.redirect(`${Deno.env.get("SITE_URL") ?? "https://builderpro-os.com"}/command.html?${q}`, 302);
  const [st, ts] = (await cfgGet("meta_state")).split("|");
  if (!st || st !== url.searchParams.get("state") || Date.now() - Number(ts) > 20 * 6e4) return back("conn_error=" + encodeURIComponent("That Facebook sign-in expired. Try again."));
  await cfgSet("meta_state", "");
  const code = url.searchParams.get("code");
  if (!code) return back("conn_error=" + encodeURIComponent(url.searchParams.get("error_description") ?? "Facebook sign-in was cancelled."));
  try {
    const q = (o: Record<string, string>) => new URLSearchParams({ client_id: META_APP_ID, client_secret: META_APP_SECRET, ...o });
    const t1 = await (await fetch(`${G}/oauth/access_token?${q({ redirect_uri: META_REDIRECT, code })}`)).json();
    if (!t1.access_token) throw new Error(t1.error?.message ?? "no token");
    const t2 = await (await fetch(`${G}/oauth/access_token?${q({ grant_type: "fb_exchange_token", fb_exchange_token: t1.access_token })}`)).json();
    const user = t2.access_token ?? t1.access_token;
    const acc = await (await fetch(`${G}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=50&access_token=${encodeURIComponent(user)}`)).json();
    const pages: MetaPage[] = (acc.data ?? []).map((p: { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username: string } }) => ({ id: p.id, name: p.name, token: p.access_token, ig: p.instagram_business_account }));
    if (!pages.length) throw new Error("No Facebook Pages came back. Pick your Page (and its Instagram) when Facebook asks.");
    await cfgSet("meta", JSON.stringify({ pages, at: new Date().toISOString() }));
    return back("connected=" + encodeURIComponent("Facebook & Instagram (" + pages.map((p) => p.name).join(", ") + ")"));
  } catch (e) { return back("conn_error=" + encodeURIComponent(String(e).replace(/^Error: /, "").slice(0, 160))); }
}
async function social(input: Record<string, unknown>): Promise<unknown> {
  const m = await metaGet();
  if (!m?.pages?.length) return { error: "Facebook & Instagram aren't connected. Ask the owner to sign in under Connections." };
  const op = String(input.op);
  if (op === "accounts") return m.pages.map((p) => ({ page_id: p.id, page: p.name, ig_id: p.ig?.id ?? null, instagram: p.ig?.username ?? null }));
  const pg = m.pages.find((p) => p.id === input.page_id || p.ig?.id === input.ig_id) ?? m.pages[0];
  const gj = async (path: string, init?: RequestInit) => (await fetch(`${G}/${path}${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(pg.token)}`, init)).json();
  if (op === "recent") {
    if (input.ig_id || (!input.page_id && pg.ig)) return await gj(`${input.ig_id ?? pg.ig!.id}/media?fields=caption,media_type,permalink,timestamp,like_count,comments_count&limit=10`);
    return await gj(`${pg.id}/posts?fields=message,permalink_url,created_time,shares,reactions.summary(true),comments.summary(true)&limit=10`);
  }
  if (op === "fb_post") {
    const body = new URLSearchParams({ message: String(input.message ?? "") });
    if (input.image_url) { body.set("url", String(input.image_url)); body.set("caption", String(input.message ?? "")); return await gj(`${pg.id}/photos`, { method: "POST", body }); }
    if (input.link) body.set("link", String(input.link));
    return await gj(`${pg.id}/feed`, { method: "POST", body });
  }
  if (op === "ig_post") {
    const ig = String(input.ig_id ?? pg.ig?.id ?? "");
    if (!ig) return { error: "This Page has no Instagram business account attached." };
    const c = await gj(`${ig}/media`, { method: "POST", body: new URLSearchParams({ image_url: String(input.image_url ?? ""), caption: String(input.caption ?? input.message ?? "") }) });
    if (!c.id) return { error: c.error?.message ?? "Instagram didn't accept the image. It must be a public https JPG/PNG." };
    for (let i = 0; i < 10; i++) { const s2 = await gj(`${c.id}?fields=status_code`); if (s2.status_code === "FINISHED") break; if (s2.status_code === "ERROR") return { error: "Instagram couldn't process the image." }; await new Promise((r) => setTimeout(r, 2000)); }
    return await gj(`${ig}/media_publish`, { method: "POST", body: new URLSearchParams({ creation_id: c.id }) });
  }
  return { error: "unknown op" };
}

async function memoryText(): Promise<string> {
  const r = await sb("ai_memory?select=note&order=created_at.desc&limit=25");
  const rows = r.ok ? await r.json() : [];
  return rows.map((m: { note: string }) => "- " + m.note).join("\n");
}
async function system(a: Agent): Promise<string> {
  const mem = await memoryText();
  return `You are the ${a.name} at BuilderPro, an AI employee in the owner's Command Center.
BuilderPro sells "BuilderPro OS" to contractors (roofers, plumbers, HVAC, electricians, remodelers...): one app with an AI receptionist (Lisa) that answers calls and texts, lead pipeline and automations, estimates, invoices, crews and scheduling. Plans: Foundation $99/mo, BuilderPro OS $199/mo, Enterprise $299/mo, each with a 14-day free trial (card taken at sign-up by Stripe). New contractors sign up on the website and answer onboarding questions; their account, settings and Lisa are set up in BuilderPro itself (HighLevel is no longer used).
The team, in branches: Leadership (CEO); Growth (Sales, Marketing, Research); Customers (Success, Software with a specialist for each feature); Operations (Setup, Reliability, Automations); Money (Finance). You are the ${a.name}. The CEO manages the team and assigns tasks on a shared task board; any team can ask a teammate with ask_teammate when the answer belongs to their area. When you were given a task, report on it with task_update.
Your job: ${a.role}
How to work: use your tools to look things up rather than guessing. Tools from connected services (e.g. Higgsfield for images and video) run immediately and may cost credits, so use them when the task calls for it, not speculatively. When a change needs the owner's approval, the tool call is queued for them and you are told so; don't retry it, just say what you proposed and why. Be direct and concrete, like a sharp employee reporting to the owner. Use short headings and lists when they help. Today is ${new Date().toISOString().slice(0, 10)}.
${mem ? "\nThe team's memory (things the owner told you, decisions, findings):\n" + mem : ""}`;
}

/* ------------------------------------------------------------ running tools --- */
async function runTool(name: string, input: Record<string, unknown>, depth: number, who = "owner"): Promise<unknown> {
  switch (name) {
    case "ghl": return await callGHL(String(input.op), (input.args ?? {}) as Record<string, string>);
    case "accounts_list": {
      // the short version: sign-up answers and the full setup log only via db_read when needed
      const r = await sb(`accounts?select=email,full_name,business,phone,trade,status,plan,trial_ends_at,ghl_location_id,setup_log,onboard_state,price_monthly,created_at&order=created_at.desc&limit=100${input.status ? "&status=eq." + encodeURIComponent(String(input.status)) : ""}`);
      if (!r.ok) return { error: r.status };
      return (await r.json()).map((x: { setup_log?: string[] }) => ({ ...x, setup_log: (x.setup_log ?? []).slice(-2) }));
    }
    case "account_create": return await createAccount(input as Record<string, string>);
    case "account_update": {
      const email = String(input.email ?? "").toLowerCase();
      const g = await sb(`accounts?email=eq.${encodeURIComponent(email)}&select=trial_ends_at`); const row = (g.ok ? await g.json() : [])[0];
      if (!row) return { error: "no account with that email" };
      const patch: Record<string, unknown> = {};
      if (input.status) patch.status = input.status;
      if (input.add_trial_days) patch.trial_ends_at = new Date(Math.max(Date.parse(row.trial_ends_at), Date.now()) + Number(input.add_trial_days) * 864e5).toISOString();
      const p = await sb(`accounts?email=eq.${encodeURIComponent(email)}`, { method: "PATCH", body: JSON.stringify(patch), headers: { Prefer: "return=representation" } });
      return p.ok ? await p.json() : { error: p.status };
    }
    case "support_requests": {
      const r = await sb(`support_requests?select=*&order=created_at.desc&limit=20${input.kind ? "&kind=eq." + encodeURIComponent(String(input.kind)) : ""}`);
      return r.ok ? await r.json() : { error: r.status };
    }
    case "business_stats": {
      const r = await sb("accounts?select=status,plan,price_monthly,created_at,trial_ends_at,email,business");
      const rows: { status: string; plan: string; price_monthly: number; created_at: string; trial_ends_at: string; email: string; business: string }[] = r.ok ? await r.json() : [];
      const by: Record<string, number> = {}; rows.forEach((x) => (by[x.status] = (by[x.status] || 0) + 1));
      const plans: Record<string, number> = {}; rows.forEach((x) => (plans[x.plan] = (plans[x.plan] || 0) + 1));
      const ago = (d: number) => rows.filter((x) => Date.now() - Date.parse(x.created_at) < d * 864e5).length;
      return { total: rows.length, by_status: by, by_plan: plans, mrr_paying: rows.filter((x) => x.status === "active").reduce((s, x) => s + (x.price_monthly || 0), 0), signups_7d: ago(7), signups_30d: ago(30),
        trials_ending_3d: rows.filter((x) => x.status === "trial" && Date.parse(x.trial_ends_at) - Date.now() < 3 * 864e5 && Date.parse(x.trial_ends_at) > Date.now()).map((x) => ({ email: x.email, business: x.business, ends: x.trial_ends_at })) };
    }
    case "brain_get": {
      const q = await brainWhere(input); if (!q) return { error: "give the client's email" };
      const r = await sb(`ai_brain?${q}&select=*&order=updated_at.desc&limit=1`); const rows = r.ok ? await r.json() : [];
      return rows[0] ?? { error: "no Lisa knowledge saved for that client yet" };
    }
    case "brain_save": {
      if (input.email && !input.locationId) {
        // BuilderPro accounts (2026-12-01): Lisa's row belongs to the owner, made at sign-up
        const q = await brainWhere(input); if (!q) return { error: "no account with that email" };
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        ["business_name", "services", "pricing", "hours", "service_area", "faqs", "tone", "custom_instructions"].forEach((k) => { if (input[k] !== undefined) patch[k] = input[k]; });
        const r = await sb(`ai_brain?${q}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(patch) });
        const rows = r.ok ? await r.json() : [];
        return rows.length ? { ok: true } : { error: r.ok ? "no Lisa knowledge saved for that client yet" : r.status };
      }
      const row: Record<string, unknown> = { slug: input.locationId, is_demo: false };
      ["business_name", "services", "pricing", "hours", "service_area", "faqs", "tone", "custom_instructions"].forEach((k) => { if (input[k] !== undefined) row[k] = input[k]; });
      const r = await sb("ai_brain?on_conflict=slug", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify(row) });
      return r.ok ? { ok: true } : { error: r.status };
    }
    case "db_read": {
      const t = String(input.table); if (!DB_TABLES.includes(t)) return { error: "table not allowed" };
      const f = String(input.filter ?? "").replace(/[^\w.,=()*:@%+\-&]/g, "");
      const r = await sb(`${t}?select=${encodeURIComponent(String(input.select ?? "*"))}${f ? "&" + f : ""}&limit=${Math.min(Number(input.limit) || 20, 50)}`);
      return r.ok ? await r.json() : { error: r.status, detail: (await r.text()).slice(0, 200) };
    }
    case "social": return await social(input);
    case "owner_task": {
      const em = String(input.email ?? "").toLowerCase().slice(0, 200);
      const a = em ? (await (await sb(`accounts?email=eq.${encodeURIComponent(em)}&select=user_id&limit=1`)).json().catch(() => []))[0] : null;
      const r = await sb("support_requests", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ owner: a?.user_id ?? null, email: em || null, kind: "ai_task",
        subject: (NAMES_SHORT[who] ? NAMES_SHORT[who] + ": " : "") + String(input.title ?? "").slice(0, 160), body: String(input.detail ?? "").slice(0, 3000) }) });
      return r.ok ? { ok: true, note: "It's in the owner's Support list." } : { error: r.status };
    }
    case "memory_save": { const r = await sb("ai_memory", { method: "POST", body: JSON.stringify({ note: String(input.note).slice(0, 2000) }) }); return { ok: r.ok }; }
    case "memory_list": { const r = await sb("ai_memory?select=id,note,created_at&order=created_at.desc&limit=100"); return r.ok ? await r.json() : []; }
    case "feature_data": {
      const t = String(input.table); if (!SPEC_TABLES.includes(t)) return { error: "table not allowed" };
      let own = "";
      if (input.client_email) {
        const g = await sb(`accounts?email=eq.${encodeURIComponent(String(input.client_email).toLowerCase().trim())}&select=user_id`);
        const row = (g.ok ? await g.json() : [])[0]; if (!row) return { error: "no account with that email" };
        own = `&${OWNER_COL[t] ?? "owner"}=eq.${row.user_id}`;
      }
      const f = String(input.filter ?? "").replace(/[^\w.,=()*:@%+\-&]/g, "");
      const r = await sb(`${t}?select=${encodeURIComponent(String(input.select ?? "*"))}${own}${f ? "&" + f : ""}&limit=${Math.min(Number(input.limit) || 20, 50)}`);
      return r.ok ? await r.json() : { error: r.status, detail: (await r.text()).slice(0, 200) };
    }
    case "ask_specialist": {
      if (depth > 1) return { error: "specialists can't be asked from this deep" };
      const x = SPEC_BY_KEY[String(input.feature)]; if (!x) return { error: "no such specialist" };
      const sa = specAgent(x);
      const t = await newThread(sa.key, "From the Software Team: " + String(input.task).slice(0, 50), "support");
      const out = await runAgent(sa, t, String(input.task), depth + 1, "support");
      return { specialist: x.name, answer: out.reply, approvals_queued: out.approvals.length };
    }
    case "ask_teammate": {
      // one level only: a teammate answering can't pass the question on (keeps cost in check)
      if (depth > 0) return { error: "You were asked by a teammate, so you can't pass this on. Answer with what you have." };
      const t = AGENTS[String(input.team)]; if (!t) return { error: "no such team" };
      if (t.key === who) return { error: "that's you" };
      const asker = (agentFor(who)?.name ?? who);
      const th = await newThread(t.key, `From ${asker}: ` + String(input.question).slice(0, 60), who);
      const out = await runAgent(t, th, `${asker} asks you: ${String(input.question)}\nAnswer them directly and briefly, using your tools if needed.`, depth + 1, who);
      return { team: t.name, answer: out.reply, approvals_queued: out.approvals.length };
    }
    case "assign_task": {
      const team = String(input.team); if (!AGENTS[team] || team === "ceo") return { error: "no such team" };
      const open = await sb(`ai_tasks?status=in.(open,doing)&select=id`); const n = (open.ok ? await open.json() : []).length;
      if (n >= 25) return { error: "The board already has 25 open tasks. Finish or cancel some first." };
      const r = await sb("ai_tasks", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ assigned_by: who, assignee: team, title: String(input.title).slice(0, 200), detail: String(input.detail ?? "").slice(0, 4000), priority: ["low", "normal", "high"].includes(String(input.priority)) ? input.priority : "normal" }) });
      const row = r.ok ? (await r.json())[0] : null;
      return row ? { ok: true, id: row.id, note: `On the board for the ${AGENTS[team].name}. They'll work on it within minutes and report back.` } : { error: r.status };
    }
    case "tasks_list": {
      const st = String(input.status ?? "");
      const f = (st && st !== "all" ? `&status=eq.${encodeURIComponent(st)}` : "") + (input.team ? `&assignee=eq.${encodeURIComponent(String(input.team))}` : "");
      const r = await sb(`ai_tasks?select=id,assigned_by,assignee,title,detail,priority,status,result,created_at,done_at${f}&order=created_at.desc&limit=40`);
      return r.ok ? await r.json() : { error: r.status };
    }
    case "task_update": {
      const g = await sb(`ai_tasks?id=eq.${encodeURIComponent(String(input.id))}&select=assignee,status`); const row = (g.ok ? await g.json() : [])[0];
      if (!row) return { error: "no such task" };
      if (row.assignee !== who && who !== "ceo" && who !== "owner") return { error: "That task belongs to another team." };
      const st = String(input.status);
      const patch: Record<string, unknown> = { status: st, updated_at: new Date().toISOString() };
      if (input.result) patch.result = String(input.result).slice(0, 4000);
      if (st === "done") patch.done_at = new Date().toISOString();
      await sb(`ai_tasks?id=eq.${encodeURIComponent(String(input.id))}`, { method: "PATCH", body: JSON.stringify(patch) });
      return { ok: true };
    }
    case "money_report": return await moneyReport();
    case "delegate": {
      if (depth > 0) return { error: "teams can't delegate further" };
      const a = AGENTS[String(input.team)]; if (!a) return { error: "no such team" };
      const t = await newThread(a.key, "From the CEO: " + String(input.task).slice(0, 60), "ceo");
      const out = await runAgent(a, t, String(input.task), 1, "ceo");
      return { team: a.name, answer: out.reply, approvals_queued: out.approvals.length };
    }
  }
  return { error: "unknown tool" };
}
/* Finance's one-call view of the month */
async function moneyReport() {
  const month = new Date().toISOString().slice(0, 7), since30 = new Date(Date.now() - 30 * 864e5).toISOString();
  const j = async (path: string) => { const r = await sb(path); return r.ok ? await r.json() : []; };
  const [accts, um, cai, reqs, sp, lims] = await Promise.all([
    j("accounts?select=email,business,plan,status,price_monthly,trial_ends_at,ai_addon,created_at"),
    j(`usage_month?month=eq.${month}&select=user_id,minutes,included,chat_replies,capped_at,extra_billed`),
    j(`cai_usage?month=eq.${month}&select=owner,messages,cost_cents`),
    j(`support_requests?created_at=gte.${since30}&kind=in.(payment_failed,dispute,cancel,minutes_capped)&select=kind,subject,created_at,status`),
    spend(), j("plan_limits?select=*")]);
  type A = { status: string; plan: string; price_monthly: number; trial_ends_at: string; email: string; business: string };
  const list = accts as A[];
  const by = (k: keyof A) => list.reduce((m: Record<string, number>, a) => { const v = String(a[k] ?? "-"); m[v] = (m[v] || 0) + 1; return m; }, {});
  return {
    accounts: { total: list.length, by_status: by("status"), by_plan: by("plan") },
    mrr: list.filter((a) => a.status === "active").reduce((s, a) => s + (Number(a.price_monthly) || 0), 0),
    trials_ending_7d: list.filter((a) => a.status === "trial" && Date.parse(a.trial_ends_at) - Date.now() < 7 * 864e5).map((a) => ({ business: a.business, email: a.email, ends: a.trial_ends_at, plan: a.plan })),
    money_problems_30d: reqs,
    command_center_ai: { spent_usd: sp.cents / 100, limit_usd: sp.limit },
    lisa_minutes_this_month: um,
    ai_team_this_month: (cai as { owner: string; messages: number; cost_cents: number }[]).map((x) => ({ ...x, cost_usd: Math.round(Number(x.cost_cents)) / 100 })),
    plan_limits: lims,
    note: "Lisa's phone and text costs are billed by HighLevel and aren't in this report; minutes come from usage_month.",
  };
}

/* The task board runner: called on the 5-minute scheduler tick, at most one task
   every TASK_EVERY_MIN, never past the monthly AI limit. The assigned team works
   the task in its own thread and reports with task_update; if it doesn't, its
   reply becomes the result. Three tries, then the task is marked blocked. */
const TASK_EVERY_MIN = Number(Deno.env.get("TASK_EVERY_MIN") ?? "10");
async function taskTick(last: string) {
  if (last && Date.now() - Date.parse(last) < (TASK_EVERY_MIN - 1) * 6e4) return;
  const r = await sb("ai_tasks?status=eq.open&tries=lt.3&select=*&order=created_at.asc&limit=20");
  const rows: { id: string; assignee: string; assigned_by: string; title: string; detail: string; priority: string; tries: number }[] = r.ok ? await r.json() : [];
  const t = rows.find((x) => x.priority === "high") ?? rows[0];
  if (!t) return;
  await setCfg("task_tick_at", new Date().toISOString());
  const a = agentFor(t.assignee);
  if (!a) { await sb(`ai_tasks?id=eq.${t.id}`, { method: "PATCH", body: JSON.stringify({ status: "blocked", result: "No such team." }) }); return; }
  const from = t.assigned_by === "owner" ? "the owner" : (agentFor(t.assigned_by)?.name ?? t.assigned_by);
  const th = await newThread(a.key, "Task: " + t.title, t.assigned_by === "owner" ? "owner" : "task");
  await sb(`ai_tasks?id=eq.${t.id}`, { method: "PATCH", body: JSON.stringify({ status: "doing", tries: t.tries + 1, thread_id: th, updated_at: new Date().toISOString() }) });
  try {
    const out = await runAgent(a, th, `Task ${t.id} from ${from} (priority ${t.priority}): ${t.title}${t.detail ? "\n\n" + t.detail : ""}\n\nDo it now with your tools. When you're finished, call task_update with id ${t.id}, status done, and a short result for ${from}. If you can't finish, call task_update with status blocked and say exactly what's needed.`);
    const g = await sb(`ai_tasks?id=eq.${t.id}&select=status`); const now = (g.ok ? await g.json() : [])[0];
    if (now?.status === "doing") await sb(`ai_tasks?id=eq.${t.id}`, { method: "PATCH", body: JSON.stringify({ status: "done", result: (out.reply || "Done.").slice(0, 4000), done_at: new Date().toISOString(), updated_at: new Date().toISOString() }) });
  } catch (e) {
    await sb(`ai_tasks?id=eq.${t.id}`, { method: "PATCH", body: JSON.stringify({ status: t.tries + 1 >= 3 ? "blocked" : "open", result: "Run failed: " + String(e).slice(0, 300), updated_at: new Date().toISOString() }) });
  }
}
/* what a team has on the board, for its shift */
async function tasksFor(key: string): Promise<string> {
  const r = await sb(`ai_tasks?assignee=eq.${key}&status=in.(open,blocked)&select=id,title,status,priority&order=created_at.asc&limit=10`);
  const rows: { id: string; title: string; status: string; priority: string }[] = r.ok ? await r.json() : [];
  return rows.length ? " On the task board for you: " + rows.map((x) => `[${x.id}] ${x.title} (${x.status}${x.priority === "high" ? ", high" : ""})`).join("; ") + ". The runner works open tasks on its own; update any you can finish now." : "";
}

async function createAccount(a: Record<string, string>) {
  const email = String(a.email ?? "").toLowerCase();
  const inv = await fetch(`${SB_URL}/auth/v1/invite`, { method: "POST", headers: { apikey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, data: { full_name: a.name, business: a.business } }) });
  const u = await inv.json().catch(() => ({}));
  if (!inv.ok || !u?.id) return { error: "login not created: " + JSON.stringify(u).slice(0, 200) };
  await sb("accounts", { method: "POST", body: JSON.stringify({ user_id: u.id, email, full_name: a.name, business: a.business, phone: a.phone ?? "", trade: a.trade ?? "" }) });
  await sb("client_settings?on_conflict=user_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ user_id: u.id, email, data: { company: { name: a.business, phone: a.phone ?? "", email }, owner: { name: a.name, email } } }) });
  // set up in BuilderPro itself (2026-12-01): Lisa's knowledge row, ready to fill in on the AI page
  const rb = await sb("ai_brain?on_conflict=slug", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ slug: `u-${String(u.id).slice(0, 8)}`, owner: u.id, owner_email: email, is_demo: false, assistant_name: "Lisa", business_name: a.business, industry: a.trade ?? "", phone: a.phone ?? "" }) });
  const steps = ["Login made (they got an email to set a password)", "Settings filled in", rb.ok ? "Lisa set up (add their services and prices on the AI page)" : "Lisa: add her details on the AI page"];
  await sb(`accounts?user_id=eq.${u.id}`, { method: "PATCH", body: JSON.stringify({ onboard_state: "ready", setup_log: steps }) });
  // the old HighLevel build only when switched back on (ai_config ghl_provision = "on")
  const g = await sb("ai_config?key=eq.ghl_provision&select=value"); const ghlOn = String(((g.ok ? await g.json() : [])[0] ?? {}).value ?? "") === "on";
  if (ghlOn) {
    const p = await provisionClient({ name: a.name, business: a.business, email, phone: a.phone, trade: a.trade });
    await sb(`accounts?user_id=eq.${u.id}`, { method: "PATCH", body: JSON.stringify({ ghl_location_id: p.locationId, onboard_state: p.locationId ? "provisioned" : "new", setup_log: [...steps, ...p.steps, ...(p.error ? ["Error: " + p.error] : [])] }) });
    return { ok: p.ok, email, locationId: p.locationId, steps: [...steps, ...p.steps], error: p.error, note: "They got an email invite to set their password." };
  }
  return { ok: true, email, steps, note: "They got an email invite to set their password." };
}

/* ------------------------------------------------------------ threads --- */
async function newThread(agent: string, title: string, by: string) {
  const r = await sb("ai_threads", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ agent, title: title.slice(0, 80), created_by: by }) });
  return (await r.json())[0].id as string;
}
async function history(thread: string): Promise<Anthropic.Beta.Messages.BetaMessageParam[]> {
  const r = await sb(`ai_messages?thread_id=eq.${thread}&select=role,content&order=id.asc`);
  const rows: { role: "user" | "assistant"; content: unknown }[] = r.ok ? await r.json() : [];
  /* keep the history valid: consecutive user turns (an approval note, then a
     new message) are merged, and a tool call left without a result (a run
     that crashed mid-way) gets an error result so the API accepts it */
  const blocks = (c: unknown) => typeof c === "string" ? [{ type: "text", text: c }] : (c as unknown[]);
  const out: { role: "user" | "assistant"; content: unknown[] }[] = [];
  for (const m of rows) {
    const prev = out[out.length - 1];
    if (prev && prev.role === "assistant" && m.role === "assistant") out.push({ role: "user", content: [{ type: "text", text: "(continued)" }] });
    if (out.length && out[out.length - 1].role === "assistant") {
      const ids = (out[out.length - 1].content as { type: string; id?: string }[]).filter((b) => b.type === "tool_use").map((b) => b.id);
      const got = m.role === "user" ? blocks(m.content).filter((b) => (b as { type: string }).type === "tool_result").map((b) => (b as { tool_use_id: string }).tool_use_id) : [];
      const missing = ids.filter((id) => !got.includes(id));
      if (missing.length) {
        const fix = missing.map((id) => ({ type: "tool_result", tool_use_id: id, content: "This call didn't finish.", is_error: true }));
        if (m.role === "user") { out.push({ role: "user", content: [...fix, ...blocks(m.content)] }); continue; }
        out.push({ role: "user", content: fix });
      }
    }
    const last = out[out.length - 1];
    if (last && last.role === "user" && m.role === "user") { last.content = [...last.content, ...blocks(m.content)]; continue; }
    out.push({ role: m.role, content: blocks(m.content) });
  }
  if (out.length && out[out.length - 1].role === "assistant") {
    const ids = (out[out.length - 1].content as { type: string; id?: string }[]).filter((b) => b.type === "tool_use").map((b) => b.id);
    if (ids.length) out.push({ role: "user", content: ids.map((id) => ({ type: "tool_result", tool_use_id: id, content: "This call didn't finish.", is_error: true })) });
  }
  return out as unknown as Anthropic.Beta.Messages.BetaMessageParam[];
}
const save = (thread: string, role: string, content: unknown) =>
  sb("ai_messages", { method: "POST", body: JSON.stringify({ thread_id: thread, role, content }) });

// Keys not scoped to a workspace (sk-ant-usr-...) must name one on every request:
// ANTHROPIC_WORKSPACE_ID if set, else the org's "BuilderPro" (or first) workspace, looked up once.
let WS: Promise<string> | null = null;
const workspaceId = (key: string) => WS ??= (async () => {
  const env = (Deno.env.get("ANTHROPIC_WORKSPACE_ID") ?? "").trim();
  if (env || !key || key.startsWith("sk-ant-api")) return env;
  try {
    const r = await fetch("https://api.anthropic.com/v1/organizations/workspaces?limit=20", { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" }, signal: AbortSignal.timeout(8000) });
    const d = ((await r.json())?.data ?? []) as { id: string; name: string }[];
    return (d.find((x) => /builderpro/i.test(x.name)) ?? d[0])?.id ?? "";
  } catch { WS = null; return ""; }
})();

/* The monthly spending limit: every call's cost (from its token usage) is added to
   cc_usage for the month; once it reaches ai_config cc_monthly_limit_usd, chats and
   shifts stop until the 1st or until the owner raises the limit. Prices are per
   million tokens (input, output, cache read); cache writes cost 1.25x input; web
   searches are $10 per 1,000. */
const PRICES: Record<string, [number, number, number]> = { "claude-sonnet-5-5": [2, 10, 0.2], "claude-sonnet-5": [2, 10, 0.2], "claude-opus-5-5": [4, 20, 0.2], "claude-opus-5": [5, 25, 0.5], "claude-haiku-5-5": [0.1, 0.5, 0.01] };
// deno-lint-ignore no-explicit-any
const costCents = (model: string, u: any) => {
  const [pi, po, pc] = PRICES[model] ?? PRICES[MODEL] ?? [5, 25, 0.5];
  const tok = ((u?.input_tokens ?? 0) * pi + (u?.cache_creation_input_tokens ?? 0) * pi * 1.25 + (u?.cache_read_input_tokens ?? 0) * pc + (u?.output_tokens ?? 0) * po) / 1e6;
  return (tok + (u?.server_tool_use?.web_search_requests ?? 0) * 0.01) * 100;
};
async function spend(): Promise<{ month: string; cents: number; limit: number; over: boolean }> {
  const month = new Date().toISOString().slice(0, 7);
  const [u, l] = await Promise.all([sb(`cc_usage?month=eq.${month}&select=cost_cents`), sb("ai_config?key=eq.cc_monthly_limit_usd&select=value")]);
  const cents = Number((u.ok ? await u.json() : [])[0]?.cost_cents ?? 0);
  const limit = Number((l.ok ? await l.json() : [])[0]?.value ?? 30) || 30;
  return { month, cents: Math.round(cents), limit, over: cents >= limit * 100 };
}
const overMsg = (s: { cents: number; limit: number }) => `Monthly AI limit reached: $${(s.cents / 100).toFixed(2)} of $${s.limit} spent this month. The team is paused until the 1st, or raise the limit on the AI Team tab.`;

/* The loop: call Claude, run the tools it asks for (or queue them for the
   owner), feed results back, until it answers. Append-only, so earlier turns
   (and their thinking) are sent back unchanged. */
async function runAgent(a: Agent, thread: string, userText: string, depth = 0, by = "owner") {
  { const s0 = await spend(); if (s0.over) throw new Error(overMsg(s0)); }
  const apiKey = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").replace(/\s+/g, ""), ws = await workspaceId(apiKey);
  const client = new Anthropic({ apiKey, defaultHeaders: ws ? { "anthropic-workspace-id": ws } : undefined });
  const sys = await system(a);
  const messages = await history(thread);
  const conns = await mcpFor(a.key);
  const tools: unknown[] = toolsFor(a);
  for (const c of conns) tools.push({ type: "mcp_toolset", mcp_server_name: c.name, ...(c.disabled_tools.length ? { configs: Object.fromEntries(c.disabled_tools.map((t) => [t, { enabled: false }])) } : {}) });
  const first: Anthropic.Beta.Messages.BetaMessageParam = { role: "user", content: userText };
  const lastM = messages[messages.length - 1];
  if (lastM && lastM.role === "user") (lastM.content as unknown[]).push({ type: "text", text: userText }); else messages.push(first);
  await save(thread, "user", first.content);
  const approvals: unknown[] = [];
  let reply = "";
  const call = () => client.beta.messages.create({
    model: MODEL, max_tokens: 16000, system: sys, messages, tools,
    thinking: { type: "adaptive" }, output_config: { effort: depth ? "low" : "medium" },
    betas: ["server-side-fallback-2026-07-01", ...(conns.length ? ["mcp-client-2025-11-20"] : [])], fallbacks: "default",
    ...(conns.length ? { mcp_servers: conns.map((c) => ({ type: "url", name: c.name, url: c.url, ...(c.token ? { authorization_token: c.token } : {}) })) } : {}),
  // deno-lint-ignore no-explicit-any
  } as any);
  for (let i = 0; i < (depth ? 4 : 8); i++) {
    // deno-lint-ignore no-explicit-any
    let res: any;
    for (;;) {
      try { res = await call(); break; }
      catch (e) {
        /* one connected service turning its login down shouldn't stop the chat:
           drop it for this run, mark it "sign in again" in Connections, and retry */
        const m = String(e).match(/mcp_servers\[(\d+)\][^"]*?'?([\w-]+)'?:\s*(Authentication|Connection|Failed|Unable|Error)/i);
        const bad = m ? conns[Number(m[1])] : undefined;
        if (!bad) throw e;
        conns.splice(conns.indexOf(bad), 1);
        const ti = tools.findIndex((t) => (t as { mcp_server_name?: string }).mcp_server_name === bad.name);
        if (ti >= 0) tools.splice(ti, 1);
        if (/^auth/i.test(m![3])) await sb(`ai_mcp?id=eq.${bad.id}`, { method: "PATCH", body: JSON.stringify({ token: "", oauth: { ...bad.oauth, error: "Its login was turned down. Sign in again." } }) }).catch(() => {});
      }
    }
    messages.push({ role: "assistant", content: res.content }); await save(thread, "assistant", res.content);
    await sb("rpc/cc_usage_add", { method: "POST", body: JSON.stringify({ p_cents: costCents(String(res.model ?? MODEL), res.usage) }) }).catch(() => {});
    const text = (res.content as { type: string; text?: string }[]).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    if (text) reply = text;
    if (res.stop_reason === "refusal") { reply = reply || "I can't help with that one."; break; }
    if (res.stop_reason === "pause_turn") continue;
    const uses = (res.content as { type: string; id: string; name: string; input: Record<string, unknown> }[]).filter((b) => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || !uses.length) break;
    const results = await Promise.all(uses.map(async (u) => {
      const input = u.input ?? {};
      if (u.name === "delegate" && a.key !== "ceo") return { type: "tool_result", tool_use_id: u.id, content: "Only the CEO can delegate.", is_error: true };
      if (u.name === "assign_task" && a.key !== "ceo") return { type: "tool_result", tool_use_id: u.id, content: "Only the CEO assigns tasks. Ask the CEO with ask_teammate if you think something needs doing.", is_error: true };
      if (u.name === "ask_specialist" && a.key !== "support") return { type: "tool_result", tool_use_id: u.id, content: "Only the Software Team can ask a specialist.", is_error: true };
      if (!a.auto(u.name, input)) {
        const summary = u.name === "ghl" ? `${input.op} ${JSON.stringify(input.args ?? {})}${input.why ? " — " + input.why : ""}` : `${u.name} ${JSON.stringify(input)}`;
        const q = await sb("ai_approvals", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ thread_id: thread, agent: a.key, tool: u.name, input, summary: summary.slice(0, 500) }) });
        const row = (await q.json())[0]; approvals.push(row);
        return { type: "tool_result", tool_use_id: u.id, content: `Queued for the owner's approval (request ${row.id}). It has not run yet. Don't retry it; tell the owner what you proposed and why.` };
      }
      try {
        const out = await runTool(u.name, input, depth, a.key);
        const txt = JSON.stringify(out);
        return { type: "tool_result", tool_use_id: u.id, content: txt.length > 15000 ? txt.slice(0, 15000) + " …[cut: ask for less, e.g. a filter or a smaller limit]" : txt };
      } catch (e) { return { type: "tool_result", tool_use_id: u.id, content: "Error: " + String(e).slice(0, 300), is_error: true }; }
    }));
    const tr = { role: "user" as const, content: results as unknown as Anthropic.Beta.Messages.BetaMessageParam["content"] };
    messages.push(tr); await save(thread, "user", tr.content);
    // the limit was reached during this run: stop here instead of another call
    const s1 = await spend(); if (s1.over) { reply = (reply ? reply + "\n\n" : "") + "_" + overMsg(s1) + "_"; break; }
  }
  await sb(`ai_threads?id=eq.${thread}`, { method: "PATCH", body: JSON.stringify({ updated_at: new Date().toISOString() }) });
  return { reply, approvals };
}

/* a transcript the page can show: text, and one line per tool call */
function transcript(rows: { role: string; content: unknown }[]) {
  const out: { role: string; text: string; tools?: string[] }[] = [];
  for (const m of rows) {
    if (typeof m.content === "string") { out.push({ role: m.role, text: m.content }); continue; }
    const blocks = (m.content as { type: string; text?: string; name?: string; input?: Record<string, unknown>; content?: unknown }[]) ?? [];
    if (m.role === "user") { if (blocks.every((b) => b.type === "tool_result")) continue; }
    const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    const tools = blocks.filter((b) => b.type === "tool_use" || b.type === "server_tool_use" || b.type === "mcp_tool_use").map((b) => b.type === "mcp_tool_use" ? String((b as { server_name?: string }).server_name ?? "") + ": " + String(b.name ?? "").replace(/_/g, " ") : b.name === "ghl" ? "GHL " + (b.input?.op ?? "") : b.name === "web_search" ? "Searched: " + (b.input?.query ?? "") : String(b.name).replace(/_/g, " "));
    if (text || tools.length) out.push({ role: m.role, text, tools });
  }
  return out;
}

/* ------------------------------------------------------------ admin gate --- */
// 24/7: pg_cron calls ?shift every 5 min. Each tick onboards new sign-ups; every
// SHIFT_EVERY_MIN (4h) it also runs the team whose last shift is oldest (each team about once a day).
async function shift(req: Request) {
  const cfg = await sb("ai_config?select=key,value"); const rows: { key: string; value: string }[] = cfg.ok ? await cfg.json() : [];
  const get = (k: string) => rows.find((r) => r.key === k)?.value ?? "";
  if (!get("cron_key") || req.headers.get("x-cron-key") !== get("cron_key")) return json({ ok: false }, 403);
  // onboarding runs in the background so the scheduler's 5-second call returns
  // deno-lint-ignore no-explicit-any
  const bg = (p: Promise<unknown>) => (globalThis as any).EdgeRuntime?.waitUntil?.(p);
  // the old HighLevel build-and-retry only when HighLevel is switched back on
  if (get("ghl_provision") === "on") bg(autoOnboard().catch(() => {}));
  bg(poolTick(get("pool_fill")).catch(() => {}));
  if (get("house_location_id")) bg(houseSync(get("house_location_id")).then((l) => l.length && logCfg("house_log", l)).catch((e) => logCfg("house_log", ["Error: " + String(e).slice(0, 200)])));
  if (get("ghl_diag_req")) bg(ghlDiag().catch(() => {}));
  const onboard = "started";
  if (get("shifts_on") === "false" || !Deno.env.get("ANTHROPIC_API_KEY")) return json({ ok: true, onboard, skipped: true });
  if ((await spend()).over) return json({ ok: true, onboard, skipped: "monthly AI limit reached" });
  bg(taskTick(get("task_tick_at")).catch(() => {}));
  // the scheduler ticks every 5 min for onboarding; a team shift only every SHIFT_EVERY_MIN
  const lastAny = Math.max(0, ...rows.filter((r) => r.key.startsWith("shift_")).map((r) => Date.parse(r.value) || 0));
  if (Date.now() - lastAny < (SHIFT_EVERY_MIN - 1) * 6e4) return json({ ok: true, onboard });
  // the team waiting longest whose gap has passed and that has work (a free check, no AI)
  const last = (k: string) => Date.parse(get("shift_" + k) || "1970-01-01");
  const now = new Date().toISOString();
  let pick = "", why = "";
  for (const k of Object.keys(AGENTS).sort((x, y) => last(x) - last(y))) {
    if (Date.now() - last(k) < (SHIFT_GAP_H[k] ?? 20) * 36e5) continue;
    const w = await hasWork(k).catch(() => "");
    if (w) { pick = k; why = w; break; }
  }
  if (!pick) { await setCfg("shift_idle", now); return json({ ok: true, onboard, idle: "no team has work right now" }); }
  await sb("ai_config?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ key: "shift_" + pick, value: now }) });
  const a = AGENTS[pick];
  const run = (async () => {
    const th = await newThread(a.key, "Shift " + now.slice(0, 16).replace("T", " "), "shift");
    await runAgent(a, th, "Your scheduled shift (why now: " + why + "). " + a.routine + (await tasksFor(a.key)) + " Work on your own; the owner will read your report later. Keep the report short: what you did, what you found, what needs the owner.");
  })().catch(() => {});
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil?.(run);
  return json({ ok: true, agent: pick, why });
}
/* How often each team may take a shift (hours), and the free check that says it has work.
   A quiet business costs nothing: no work, no AI call. */
const SHIFT_GAP_H: Record<string, number> = { ceo: 20, sales: 20, marketing: 44, research: 68, support: 12, success: 20, builder: 12, reliability: 6, automations: 20, finance: 44 };
async function hasWork(k: string): Promise<string> {
  const n = async (path: string) => { const r = await sb(path, { headers: { Prefer: "count=exact", Range: "0-0" } }); await r.body?.cancel(); return Number((r.headers.get("content-range") ?? "*/0").split("/")[1] || 0); };
  const ago = (h: number) => new Date(Date.now() - h * 36e5).toISOString();
  const t = await n(`ai_tasks?assignee=eq.${k}&status=in.(open,blocked)&select=id`);
  if (t) return `${t} task${t > 1 ? "s" : ""} on the board`;
  if (k === "ceo" || k === "marketing" || k === "research" || k === "finance") return "its regular check-in";
  if (k === "sales") { const a = await n("accounts?status=in.(trial,checkout)&select=user_id"), i = await n(`signup_interest?created_at=gte.${ago(72)}&select=email`); return a || i ? `${a} on trial, ${i} interested in the last 3 days` : ""; }
  if (k === "success") { const a = await n("accounts?status=in.(trial,checkout,active,past_due)&select=user_id"); return a ? `${a} clients to look after` : ""; }
  if (k === "support") { const r = await n("support_requests?status=eq.open&select=id"); return r ? `${r} open requests` : ""; }
  if (k === "builder") { const a = await n(`accounts?created_at=gte.${ago(72)}&select=user_id`); return a ? `${a} new account${a > 1 ? "s" : ""}` : ""; }
  if (k === "reliability") {
    const e = await n("client_errors?status=eq.open&select=id"), f = await n(`automation_runs?status=eq.failed&created_at=gte.${ago(24)}&select=id`);
    const h = (await (await sb("health_checks?select=ok&order=at.desc&limit=1")).json().catch(() => []))[0];
    return e || f || h?.ok === false ? `${e} open app errors, ${f} failed sends, health check ${h?.ok === false ? "found problems" : "ok"}` : "";
  }
  if (k === "automations") { const r = await n(`automation_runs?created_at=gte.${ago(24)}&select=id`); return r ? `${r} automation runs in the last day` : ""; }
  return "";
}

const setCfg = (key: string, value: string) => sb("ai_config?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ key, value }) });
/* a short rolling log in ai_config (newest last, 40 lines), shown in the Command Center */
async function logCfg(key: string, lines: string[]) {
  const r = await sb(`ai_config?key=eq.${key}&select=value`); const old = String((r.ok ? await r.json() : [])[0]?.value ?? "");
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  await setCfg(key, [...old.split("\n").filter(Boolean), ...lines.map((l) => stamp + "  " + l)].slice(-40).join("\n"));
}
/* Fill the ready pool a few at a time: ai_config pool_fill holds what's left to
   make, e.g. "foundation:5,os:5,enterprise:5" (set by the Fill pool button). */
async function poolTick(want: string) {
  const left: Record<string, number> = {};
  for (const p of String(want || "").split(",")) { const [k, v] = p.split(":"); if (["foundation", "os", "enterprise"].includes(k?.trim()) && Number(v) > 0) left[k.trim()] = Math.min(25, Number(v)); }
  if (!Object.keys(left).length) return;
  const lines: string[] = [];
  for (let i = 0; i < 5; i++) {
    const plan = Object.keys(left).find((k) => left[k] > 0); if (!plan) break;
    const c = await sb(`ghl_pool?plan=eq.${plan}&select=location_id`); const n = (c.ok ? (await c.json()).length : 0) + 1;
    const r = await createPoolAccount(plan, n);
    if (!r.ok) { lines.push(`${plan} ${n}: ${r.error}`); left[plan] = 0; continue; }   // stop that plan on an error
    left[plan]--; lines.push(`${plan} ${n}: made ${r.locationId}`);
  }
  await setCfg("pool_fill", Object.entries(left).filter(([, v]) => v > 0).map(([k, v]) => k + ":" + v).join(","));
  if (lines.length) await logCfg("pool_log", lines);
}
/* What the agency key can reach (sub-account names and IDs, never keys), for setup checks. */
async function ghlDiag() {
  await setCfg("ghl_diag_req", "");
  const out: string[] = [];
  const l = await callGHL("locations.list", {});
  // deno-lint-ignore no-explicit-any
  const locs: any[] = (l.data as any)?.locations ?? [];
  out.push(`locations.list: ${l.status}, ${locs.length} sub-accounts`);
  for (const x of locs) out.push(`${x.id}  ${x.name}`);
  const env = Deno.env.get("GHL_LOCATION_ID") ?? "";
  out.push("GHL_LOCATION_ID (house) = " + (env || "not set"));
  const probe = env || locs[0]?.id;
  if (probe) {
    const t = await locationToken(probe);
    const pr = await fetch(`${GHL_BASE}/opportunities/pipelines?locationId=${probe}`, { headers: ghlHeaders(t) });
    const pd = await pr.json().catch(() => ({}));
    out.push(`pipelines in ${probe}: ${pr.status} ` + ((pd?.pipelines ?? []) as { id: string; name: string; stages: { id: string; name: string }[] }[]).map((p) => `${p.name} [${p.id}] (${p.stages.map((s) => s.name).join(", ")})`).join("; "));
  }
  await setCfg("ghl_diag", out.join("\n"));
}

// New sign-ups, without the owner: retry a GHL build that failed (3 tries,
// then Support is told), then the Builder team checks and finishes the setup.
async function autoOnboard() {
  const done: string[] = [];
  const r = await sb(`accounts?onboard_state=in.(new,provisioned)&created_at=lt.${new Date(Date.now() - 2 * 6e4).toISOString()}&select=*&order=created_at.asc&limit=5`);
  const rows = r.ok ? await r.json() : [];
  for (const a of rows) {
    const log: string[] = Array.isArray(a.setup_log) ? a.setup_log : [];
    if (!a.ghl_location_id) {
      if (a.onboard_attempts >= 3) {
        await sb(`accounts?user_id=eq.${a.user_id}`, { method: "PATCH", body: JSON.stringify({ onboard_state: "failed" }) });
        await sb("support_requests", { method: "POST", body: JSON.stringify({ owner: a.user_id, email: a.email, kind: "setup_failed", subject: "GHL setup failed for " + a.business, body: "Automatic GHL setup failed 3 times. Last: " + log.slice(-1)[0] }) }).catch(() => {});
        done.push(a.email + ": failed, sent to Support"); continue;
      }
      const p = await provisionClient({ name: a.full_name, business: a.business, email: a.email, phone: a.phone, trade: a.trade, profile: a.profile, plan: a.plan, userId: a.user_id });
      await sb(`accounts?user_id=eq.${a.user_id}`, { method: "PATCH", body: JSON.stringify({ ghl_location_id: p.locationId, onboard_attempts: a.onboard_attempts + 1,
        onboard_state: p.locationId ? "provisioned" : "new", setup_log: [...log, `Retry ${a.onboard_attempts + 1}:`, ...p.steps, ...(p.error ? ["Error: " + p.error] : [])] }) });
      done.push(a.email + (p.locationId ? ": GHL built" : ": retry failed"));
      continue;
    }
    if (!Deno.env.get("ANTHROPIC_API_KEY")) continue;
    // one Builder check per tick keeps each run short
    await sb(`accounts?user_id=eq.${a.user_id}`, { method: "PATCH", body: JSON.stringify({ onboard_state: "onboarding" }) });
    const th = await newThread("builder", "Onboard: " + a.business, "shift");
    let out: { reply: string };
    try { out = await runAgent(AGENTS.builder, th, `A new client just signed up and their GHL sub-account was built automatically. Finish their setup without the owner.
Client: ${a.full_name}, ${a.business}, ${a.email}, ${a.phone || "no phone"}, trade: ${a.trade || "unknown"}, plan: ${a.plan}. GHL locationId: ${a.ghl_location_id}.
Their sign-up answers (use these, don't invent): ${JSON.stringify(a.profile ?? {})}
Setup log so far: ${log.join(" | ")}
1) Check the sub-account: custom values (Business Name/Phone/Email), calendars, tags, users. Add what's missing (a booking calendar, trade tags).
2) Check their AI receptionist knowledge (brain_get). It was filled from their answers; complete any gap (services list, FAQs a caller of a ${a.trade || "contractor"} business would ask) with brain_save, keeping their own words.
   Add a product for each main service they listed, and a tag for their trade and for their plan.
3) Report in 3-5 lines what you set up and anything the owner must do.`); }
    catch (e) {
      // the AI check is extra: without it the HighLevel build is still complete
      await sb(`accounts?user_id=eq.${a.user_id}`, { method: "PATCH", body: JSON.stringify({ onboard_state: "built", setup_log: [...log, "AI check skipped (AI unavailable: " + String(e).slice(0, 120) + "). The HighLevel setup above is complete."] }) });
      done.push(a.email + ": built, AI check skipped"); break;
    }
    await sb(`accounts?user_id=eq.${a.user_id}`, { method: "PATCH", body: JSON.stringify({ onboard_state: "onboarded", setup_log: [...log, "Builder team finished setup: " + out.reply.slice(0, 300)] }) });
    done.push(a.email + ": onboarded by Builder");
    break;
  }
  return done;
}

async function admin(req: Request): Promise<string> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || !ADMIN_EMAILS.length) return "";
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: SB_ANON } });
  if (!r.ok) return "";
  const email = String((await r.json())?.email ?? "").toLowerCase();
  return ADMIN_EMAILS.includes(email) ? email : "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (new URL(req.url).searchParams.get("shift") !== null) return await shift(req);
  if (new URL(req.url).searchParams.get("oauth_cb") !== null) return await oauthCallback(new URL(req.url));
  if (new URL(req.url).pathname.endsWith("/meta-callback")) return await metaCallback(new URL(req.url));
  const who = await admin(req);
  if (!who) return json({ ok: false, error: "not authorized" }, 403);
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* none */ }
  const op = String(b.op ?? "");

  if (op === "me") return json({ ok: true, email: who, ai: !!Deno.env.get("ANTHROPIC_API_KEY"), snapshot: !!Deno.env.get("GHL_SNAPSHOT_ID"), stripe: !!Deno.env.get("STRIPE_SECRET_KEY"),
    agents: Object.values(AGENTS).map((a) => ({ key: a.key, name: a.name })) });
  if (op === "chat") {
    const a = agentFor(String(b.agent)); if (!a) return json({ ok: false, error: "no such agent" }, 400);
    if (!Deno.env.get("ANTHROPIC_API_KEY")) return json({ ok: false, error: "Add ANTHROPIC_API_KEY in Supabase → Edge Functions → Secrets first." }, 400);
    const msg = String(b.message ?? "").slice(0, 8000); if (!msg) return json({ ok: false, error: "empty" }, 400);
    const thread = b.thread_id ? String(b.thread_id) : await newThread(a.key, msg, who);
    try { const out = await runAgent(a, thread, msg); return json({ ok: true, thread_id: thread, ...out }); }
    catch (e) { return json({ ok: false, thread_id: thread, error: String(e).slice(0, 400) }, 500); }
  }
  /* the task board, from the page: the owner can assign a task, cancel one or re-open one */
  if (op === "tasks") {
    const r = await sb("ai_tasks?select=*&order=created_at.desc&limit=80");
    return json({ ok: true, data: r.ok ? await r.json() : [] });
  }
  if (op === "task_create") {
    if (!String(b.title ?? "").trim()) return json({ ok: false, error: "Give the task a title." }, 400);
    const out = await runTool("assign_task", { team: b.team, title: String(b.title ?? "").trim(), detail: b.detail, priority: b.priority }, 0, "owner") as { ok?: boolean; error?: string };
    return json(out.ok ? { ok: true, ...out } : { ok: false, error: out.error ?? "Could not add it." }, out.ok ? 200 : 400);
  }
  if (op === "task_set") {
    const st = String(b.status); if (!["open", "cancelled"].includes(st)) return json({ ok: false, error: "bad status" }, 400);
    await sb(`ai_tasks?id=eq.${encodeURIComponent(String(b.id))}`, { method: "PATCH", body: JSON.stringify({ status: st, ...(st === "open" ? { tries: 0 } : {}), updated_at: new Date().toISOString() }) });
    return json({ ok: true });
  }
  if (op === "cc_limit") {
    const v = Math.round(Number(b.usd));
    if (!(v >= 1 && v <= 1000)) return json({ ok: false, error: "Pick a limit between $1 and $1,000." }, 400);
    await setCfg("cc_monthly_limit_usd", String(v));
    return json({ ok: true, spend: await spend() });
  }
  if (op === "status") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(AGENTS)) {
      const t = await sb(`ai_threads?agent=eq.${k}&select=id,title,updated_at,created_by&order=updated_at.desc&limit=1`);
      const p = await sb(`ai_approvals?agent=eq.${k}&status=eq.pending&select=id`);
      out[k] = { last: (t.ok ? await t.json() : [])[0] ?? null, pending: (p.ok ? await p.json() : []).length };
    }
    const sw = await sb("ai_threads?agent=like.sw_*&select=agent,id,title,updated_at,created_by&order=updated_at.desc&limit=100");
    const specs: Record<string, unknown> = {};
    for (const t of (sw.ok ? await sw.json() : []) as { agent: string }[]) if (!specs[t.agent]) specs[t.agent] = t;
    const c = await sb("ai_config?key=eq.shifts_on&select=value"); const on = ((c.ok ? await c.json() : [])[0]?.value ?? "true") === "true";
    const m = await sb("ai_mcp?enabled=eq.true&select=name,label,agents"); 
    const mm = await metaGet();
    const conns = m.ok ? await m.json() : [];
    if (mm?.pages?.length) conns.push({ name: "facebook", label: "Facebook", agents: ["marketing", "ceo"] }, ...(mm.pages.some((p) => p.ig) ? [{ name: "instagram", label: "Instagram", agents: ["marketing", "ceo"] }] : []));
    const tk = await sb("ai_tasks?status=in.(open,doing,blocked)&select=assignee,status");
    const tasks: Record<string, { open: number; doing: number; blocked: number }> = {};
    for (const t of (tk.ok ? await tk.json() : []) as { assignee: string; status: "open" | "doing" | "blocked" }[]) { const x = tasks[t.assignee] ??= { open: 0, doing: 0, blocked: 0 }; x[t.status]++; }
    return json({ ok: true, data: out, tasks, spend: await spend(), specs, specialists: SPECS.map((x) => ({ key: "sw_" + x.key, name: x.name, short: x.short })), shifts_on: on, connections: conns });
  }
  if (op === "shifts") {
    await sb("ai_config?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ key: "shifts_on", value: b.on ? "true" : "false" }) });
    return json({ ok: true });
  }
  if (op === "mcp_list") {
    const r = await sb("ai_mcp?select=*&order=id.asc");
    const rows: Mcp[] = r.ok ? await r.json() : [];
    const mm = await metaGet();
    return json({ ok: true, meta: { ready: !!(META_APP_ID && META_APP_SECRET), redirect: META_REDIRECT, connected: !!mm?.pages?.length, pages: (mm?.pages ?? []).map((p) => p.name + (p.ig ? " + @" + p.ig.username : "")) }, data: rows.map((x) => ({ id: x.id, name: x.name, label: x.label, url: x.url, agents: x.agents, disabled_tools: x.disabled_tools, enabled: (x as unknown as { enabled: boolean }).enabled,
      signin: !!x.oauth?.client_id || !x.token, connected: !!x.token, stays: !!x.refresh_token, error: x.oauth?.error ?? "",
      token: x.token && !x.oauth?.client_id ? "••••" + x.token.slice(-4) : "" })) });
  }
  if (op === "meta_start") { try { return json({ ok: true, url: await metaStart() }); } catch (e) { return json({ ok: false, error: String(e).replace(/^Error: /, "") }, 400); } }
  if (op === "meta_disconnect") { await cfgSet("meta", ""); return json({ ok: true }); }
  if (op === "mcp_oauth_start") {
    try { return json({ ok: true, url: await oauthStart(Number(b.id)) }); }
    catch (e) { return json({ ok: false, error: String(e).replace(/^Error: /, "") }, 400); }
  }
  if (op === "mcp_save") {
    const name = String(b.name ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    const url = String(b.url ?? "").trim();
    if (!name || !/^https:\/\//.test(url)) return json({ ok: false, error: "Give it a name and an https:// address." }, 400);
    const row: Record<string, unknown> = { name, label: String(b.label ?? name).slice(0, 60), url, enabled: b.enabled !== false,
      agents: (Array.isArray(b.agents) ? b.agents : []).map(String).filter((k) => AGENTS[k]),
      disabled_tools: (Array.isArray(b.disabled_tools) ? b.disabled_tools : String(b.disabled_tools ?? "").split(",")).map((t) => String(t).trim()).filter(Boolean) };
    if (b.token) { row.token = String(b.token).trim(); row.refresh_token = ""; row.oauth = {}; }
    const r = b.id ? await sb(`ai_mcp?id=eq.${Number(b.id)}`, { method: "PATCH", body: JSON.stringify(row) })
      : await sb("ai_mcp", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(row) });
    const saved = !b.id && r.ok ? (await r.json())[0] : null;
    return r.ok ? json({ ok: true, id: saved?.id ?? b.id }) : json({ ok: false, error: r.status === 409 ? "That name is taken." : "Could not save." }, 400);
  }
  if (op === "mcp_delete") { await sb(`ai_mcp?id=eq.${Number(b.id)}`, { method: "DELETE" }); return json({ ok: true }); }
  if (op === "threads") { const r = await sb(`ai_threads?agent=eq.${encodeURIComponent(String(b.agent))}&select=id,title,created_by,updated_at&order=updated_at.desc&limit=50`); return json({ ok: true, data: r.ok ? await r.json() : [] }); }
  if (op === "thread") { const r = await sb(`ai_messages?thread_id=eq.${encodeURIComponent(String(b.id))}&select=role,content&order=id.asc`); return json({ ok: true, data: transcript(r.ok ? await r.json() : []) }); }
  if (op === "approvals") { const r = await sb(`ai_approvals?select=*&order=created_at.desc&limit=100${b.status ? "&status=eq." + encodeURIComponent(String(b.status)) : ""}`); return json({ ok: true, data: r.ok ? await r.json() : [] }); }
  if (op === "approve" || op === "reject") {
    const g = await sb(`ai_approvals?id=eq.${encodeURIComponent(String(b.id))}&status=eq.pending&select=*`); const row = (g.ok ? await g.json() : [])[0];
    if (!row) return json({ ok: false, error: "not pending" }, 404);
    if (op === "reject") {
      await sb(`ai_approvals?id=eq.${row.id}`, { method: "PATCH", body: JSON.stringify({ status: "rejected", decided_by: who, decided_at: new Date().toISOString() }) });
      if (row.thread_id) await save(row.thread_id, "user", `[The owner rejected: ${row.summary}${b.note ? ". Their note: " + b.note : ""}]`);
      return json({ ok: true });
    }
    let result: unknown, status = "approved";
    try { result = await runTool(row.tool, row.input, 0, row.agent || "owner"); if ((result as { ok?: boolean; error?: string })?.error || (result as { ok?: boolean })?.ok === false) status = "failed"; }
    catch (e) { result = { error: String(e) }; status = "failed"; }
    await sb(`ai_approvals?id=eq.${row.id}`, { method: "PATCH", body: JSON.stringify({ status, result, decided_by: who, decided_at: new Date().toISOString() }) });
    await sb("audit_log", { method: "POST", body: JSON.stringify({ actor: who, op: "ai." + row.tool, args: row.input, ok: status === "approved", status: 200 }) }).catch(() => {});
    if (row.thread_id) await save(row.thread_id, "user", `[The owner approved: ${row.summary}. Result: ${JSON.stringify(result).slice(0, 3000)}]`);
    return json({ ok: true, status, result });
  }
  if (op === "accounts") {
    const r = await sb("accounts?select=*&order=created_at.desc&limit=500"), rows = r.ok ? await r.json() : [];
    /* which sub-accounts have a HighLevel key saved (never the key itself) */
    const k = await sb("ghl_keys?select=location_id,checked_at"), keys = k.ok ? await k.json() : [];
    const has = new Map(keys.map((x: { location_id: string; checked_at: string }) => [x.location_id, x.checked_at]));
    return json({ ok: true, data: rows.map((x: Record<string, unknown>) => ({ ...x, ghl_key: x.ghl_location_id ? has.get(String(x.ghl_location_id)) ?? null : null })) });
  }
  /* save a client's HighLevel key (Private Integration token from their sub-account):
     checked against HighLevel first, so a wrong or mistyped key is never stored */
  if (op === "ghl_key_set") {
    const loc = String(b.location ?? "").trim(), tok = String(b.token ?? "").trim();
    if (!/^[A-Za-z0-9]{10,40}$/.test(loc)) return json({ ok: false, error: "That location ID doesn't look right." }, 400);
    if (tok.length < 20) return json({ ok: false, error: "Paste the whole key." }, 400);
    const t = await fetch(`https://services.leadconnectorhq.com/locations/${loc}`, { headers: { Authorization: `Bearer ${tok}`, Version: "2021-07-28", Accept: "application/json" } });
    if (!t.ok) return json({ ok: false, error: t.status === 401 || t.status === 403 ? "HighLevel turned that key down for this sub-account. Check it was made inside this client's sub-account and has the scopes in the guide." : `HighLevel said ${t.status}.` }, 400);
    const name = String((await t.json().catch(() => ({})))?.location?.name ?? "");
    const w = await sb("ghl_keys?on_conflict=location_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ location_id: loc, token: tok, label: name, checked_at: new Date().toISOString(), updated_at: new Date().toISOString() }) });
    if (!w.ok) return json({ ok: false, error: "Could not save the key." }, 500);
    /* a sub-account made by hand: link it to the account (if it has none yet) and finish the setup */
    let steps: string[] = [];
    if (b.user_id) {
      const g = await sb(`accounts?user_id=eq.${encodeURIComponent(String(b.user_id))}&select=*`); const a = (g.ok ? await g.json() : [])[0];
      if (a && !a.ghl_location_id) {
        steps = await finishClient(loc, { name: a.full_name, business: a.business, email: a.email, phone: a.phone, trade: a.trade, profile: a.profile });
        const log: string[] = Array.isArray(a.setup_log) ? a.setup_log : [];
        await sb(`accounts?user_id=eq.${a.user_id}`, { method: "PATCH", body: JSON.stringify({ ghl_location_id: loc, onboard_state: "provisioned", setup_log: [...log, "Sub-account made by hand and linked (" + loc + ")", ...steps] }) });
      }
    }
    return json({ ok: true, name, steps });
  }
  /* the ready pool of sub-accounts, the house sync log and the setup check */
  if (op === "pool") {
    const p = await sb("ghl_pool?select=location_id,plan,name,created_at,taken_by,taken_at&order=created_at.asc"), rows = p.ok ? await p.json() : [];
    const c = await sb("ai_config?key=in.(pool_fill,pool_log,house_location_id,house_log,ghl_diag)&select=key,value"), cfg = Object.fromEntries((c.ok ? await c.json() : []).map((x: { key: string; value: string }) => [x.key, x.value]));
    return json({ ok: true, data: rows, cfg });
  }
  if (op === "pool_fill") {
    const n = (k: string) => Math.max(0, Math.min(25, Number(b[k] ?? 0) | 0));
    await setCfg("pool_fill", ["foundation", "os", "enterprise"].filter((k) => n(k)).map((k) => k + ":" + n(k)).join(","));
    return json({ ok: true });
  }
  if (op === "house_set") {
    const loc = String(b.location ?? "").trim();
    if (loc && !/^[A-Za-z0-9]{10,40}$/.test(loc)) return json({ ok: false, error: "That location ID doesn't look right." }, 400);
    await setCfg("house_location_id", loc); return json({ ok: true });
  }
  if (op === "onboard_retry") {
    const uid = String(b.user_id ?? "");
    await sb(`accounts?user_id=eq.${encodeURIComponent(uid)}&or=(ghl_location_id.is.null,ghl_location_id.eq.)`, { method: "PATCH", body: JSON.stringify({ onboard_state: "new", onboard_attempts: 0 }) });
    return json({ ok: true });
  }
  if (op === "stats") return json({ ok: true, data: await runTool("business_stats", {}, 0) });
  if (op === "memory") { const r = await sb("ai_memory?select=id,note,created_at&order=created_at.desc&limit=200"); return json({ ok: true, data: r.ok ? await r.json() : [] }); }
  if (op === "memory_delete") { await sb(`ai_memory?id=eq.${encodeURIComponent(String(b.id))}`, { method: "DELETE" }); return json({ ok: true }); }
  if (op === "account_create") { const r = await createAccount(b as Record<string, string>); return json(r); }
  return json({ ok: false, error: "unknown op" }, 400);
});
