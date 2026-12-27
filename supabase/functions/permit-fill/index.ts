// permit-fill: suggests what goes in each box of a city's fillable permit PDF
// (portal/permit-kit.js, a job's Permits tab → "Fill the city's form").
//
//   { op:"fill", form, fields:[{name, kind:"text"|"checkbox"|"choice", options:[], page, box:[x,y,w,h]}],
//     facts:{label: value}, pdf_b64? }
//   box is the field's spot on its page in percent from the top-left corner. When the PDF itself
//   comes along (up to 6 MB), the model reads the printed labels and section headings around each
//   box, which is what makes forms with names like "Name_2" or "Text14" fill properly.
//     -> { ok, values:{fieldName: value} }
//
// The browser reads the PDF's boxes and fills the PDF itself; the box names and
// spots, the job/company facts and the blank form come here. The model may use nothing but
// those facts: a box it cannot answer from them stays empty, signatures and
// initials stay empty, and a choice box gets one of its own options or
// nothing. The contractor checks every box before downloading.
//
// Same key and model family as blueprint-ai (Gemini with a response schema),
// behind the signed-in user's JWT, with a per-user hourly limit.
// Deploy: supabase functions deploy permit-fill
// Secrets: GEMINI_API_KEY (already set). PERMIT_MODEL optional.

const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const MODEL = Deno.env.get("PERMIT_MODEL") ?? Deno.env.get("BLUEPRINT_MODEL") ?? "gemini-3.1-pro-preview";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
/* Free plan (2026-12-02): nothing that costs BuilderPro per use */
async function onFree(owner: string): Promise<boolean> {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/accounts?user_id=eq.${encodeURIComponent(owner)}&select=plan&limit=1`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
    return r.ok ? (await r.json())[0]?.plan === "free" : false;
  } catch { return false; }
}
/* a team member works on their owner's account */
async function ownerOf(uid: string): Promise<string> {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/team_members?member=eq.${encodeURIComponent(uid)}&accepted_at=not.is.null&select=owner&limit=1`, { headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` } });
    return (r.ok ? (await r.json())[0]?.owner : "") || uid;
  } catch { return uid; }
}
const clip = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);

const hits = new Map<string, { n: number; at: number }>();
function allow(id: string): boolean {
  const now = Date.now(), h = hits.get(id);
  if (!h || now - h.at > 3600_000) { hits.set(id, { n: 1, at: now }); return true; }
  h.n += 1; return h.n <= 20;
}

async function userFromJwt(req: Request): Promise<{ id: string } | null> {
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return null;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_ANON, Authorization: auth } });
  if (!r.ok) return null;
  const u = await r.json();
  return u?.id ? { id: u.id } : null;
}

const SCHEMA = {
  type: "OBJECT",
  properties: {
    values: {
      type: "ARRAY",
      items: { type: "OBJECT", properties: { field: { type: "STRING" }, value: { type: "STRING" } }, required: ["field", "value"] },
    },
  },
  required: ["values"],
};

const PROMPT = `You fill in a US building permit application for a contractor.
You get the form's fill-in boxes (their PDF names are often cryptic, like "Name_2" or "Text14"), each with its page and its position on the page in percent from the top-left corner, and a list of facts about the job and the contractor's company. Usually the PDF of the form itself is attached too.
Look at the form: for each box, read the printed label next to it or above it and the section heading it sits under (for example OWNER, APPLICANT, CONTRACTOR, ARCHITECT, ENGINEER, TENANT), and decide which fact belongs there. Fill every box a fact answers. Rules:
- Use ONLY the facts given. Never invent or guess a value, a number, a date, a name or an amount. If no fact fits a box, leave it out.
- Never fill signature, initials, "for office use", "staff use", fee, receipt, plan check or approval boxes.
- Checkbox boxes: answer "true" only when a fact clearly says so (for example the kind of work), otherwise leave it out.
- Choice boxes: answer with one of the listed options exactly, or leave it out.
- Dates as MM/DD/YYYY. Money as digits only (no $ or commas). Phone numbers as written in the facts.
- A box asking for the owner gets the property owner; a box asking for the applicant, contractor or company gets the contractor. The contractor is the applicant: tick the applicant-type box for Contractor when there is one.
- Boxes in the architect, engineer, tenant, agent or owner-builder sections stay empty unless a fact is clearly about them.
- Addresses: when the form splits street, city, state and ZIP into separate boxes, put each part in its own box. "City Zip Code" style boxes get "City ZIP".
- Job site boxes get the job address; owner mailing address boxes get the owner's mailing address.
- A description-of-work box gets a short, plain description (one or two sentences) built from the facts.
- Return each box's name exactly as given.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (!GEMINI_API_KEY) return json({ ok: false, error: "not_configured", reason: "Form filling isn't set up yet." });
  let b: { op?: string; form?: string; fields?: unknown; facts?: unknown; pdf_b64?: unknown } = {};
  try { b = await req.json(); } catch { /* none */ }
  if (b.op !== "fill") return json({ ok: false, error: "unknown op" }, 400);
  const user = await userFromJwt(req);
  if (!user) return json({ ok: false, error: "sign in required", reason: "Sign in to use this." }, 401);
  if (await onFree(await ownerOf(user.id))) return json({ ok: false, upgrade: true, error: "This is on paid plans. Upgrade to Solo ($49 a month) in Settings > Plan & billing." }, 402);
  if (!allow(user.id)) return json({ ok: false, error: "slow_down", reason: "That's a lot of forms in an hour. Try again a bit later." }, 429);

  const fields = (Array.isArray(b.fields) ? b.fields : []).slice(0, 300).map((f: Record<string, unknown>) => ({
    name: clip(f?.name, 160), kind: ["text", "checkbox", "choice"].includes(String(f?.kind)) ? String(f?.kind) : "text",
    options: (Array.isArray(f?.options) ? f.options : []).slice(0, 40).map((o: unknown) => clip(o, 80)),
    page: Number.isFinite(+(f?.page as number)) ? Math.max(1, Math.round(+(f?.page as number))) : 0,
    box: (Array.isArray(f?.box) ? f.box : []).slice(0, 4).map((n: unknown) => Math.round(Math.max(0, Math.min(100, +(n as number) || 0)))),
  })).filter((f) => f.name);
  const pdf = typeof b.pdf_b64 === "string" && b.pdf_b64.length < 8_200_000 && /^[A-Za-z0-9+/=]+$/.test(b.pdf_b64.slice(0, 200)) ? b.pdf_b64 : "";
  if (!fields.length) return json({ ok: false, error: "no_fields", reason: "That form has no fill-in boxes." });
  const facts: Record<string, string> = {};
  if (b.facts && typeof b.facts === "object") {
    for (const [k, v] of Object.entries(b.facts as Record<string, unknown>).slice(0, 60)) { const s = clip(v, 600); if (s) facts[clip(k, 80)] = s; }
  }

  const user_text = "Form: " + clip(b.form, 120) + "\n\nFacts:\n" + Object.entries(facts).map(([k, v]) => `- ${k}: ${v}`).join("\n")
    + "\n\nBoxes:\n" + fields.map((f) => `- ${JSON.stringify(f.name)} (${f.kind}${f.page ? `; page ${f.page}` : ""}${f.box.length === 4 ? `; at ${f.box[0]}% from left, ${f.box[1]}% from top, ${f.box[2]}% wide` : ""}${f.options.length ? "; options: " + f.options.map((o) => JSON.stringify(o)).join(", ") : ""})`).join("\n");

  let r: Response;
  try {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_API_KEY}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: PROMPT }] },
        contents: [{ role: "user", parts: [...(pdf ? [{ inline_data: { mime_type: "application/pdf", data: pdf } }] : []), { text: user_text }] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: SCHEMA, maxOutputTokens: 16384 },
      }),
    });
  } catch (e) { return json({ ok: false, error: "unreachable", reason: "Couldn't reach the form filler. Try again." }); }
  if (!r.ok) return json({ ok: false, error: "fill_failed", reason: "The form filler returned " + r.status + ". Try again." });
  const out = await r.json();
  const text = out?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
  let a: { values?: { field?: string; value?: string }[] } = {};
  try { a = JSON.parse(text); } catch { return json({ ok: false, error: "unparsable", reason: "The form filler didn't return a clean answer. Try again." }); }

  // keep only real boxes, legal choices, and never signature-like boxes
  const byName = new Map(fields.map((f) => [f.name, f]));
  const values: Record<string, string> = {};
  for (const v of Array.isArray(a.values) ? a.values : []) {
    const f = byName.get(String(v?.field ?? "")); const val = clip(v?.value, 600);
    if (!f || !val || /sign|initial|office use|staff/i.test(f.name)) continue;
    if (f.kind === "choice" && f.options.length && !f.options.includes(val)) continue;
    if (f.kind === "checkbox" && !/^(true|yes)$/i.test(val)) continue;
    values[f.name] = f.kind === "checkbox" ? "true" : val;
  }
  return json({ ok: true, values, read_form: !!pdf, model: MODEL });
});
