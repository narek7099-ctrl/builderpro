// place-rating — Google's rating for one licensed California contractor, for the report page.
//
//   POST { lic: "695542" }  ->  { rating, count, url }   when Google has a listing whose phone number matches
//                               {}                       when it doesn't, or today's allowance is used up
//                               { off: true }            until the GOOGLE_PLACES_KEY secret is saved
//
// Rules this keeps (2026-12-18):
//  - Off until the owner saves a Google Maps Platform key as the GOOGLE_PLACES_KEY secret. No key, no calls.
//  - Costs: each Google call here is in Google's "Enterprise" tier, with 1,000 free calls a month for search
//    and 1,000 for details. PLACES_DAILY_CAP (default 30 a day, about 900 a month) stops the function before
//    the free allowance runs out. Raising it can cost money.
//  - A rating is shown only when Google's phone number for the listing equals the phone on the state license,
//    so a homeowner never sees another business's stars.
//  - Google's terms: only the place ID may be kept (public.ca_place). The rating is fetched fresh and returned,
//    never stored. The page shows it with "Google Maps" on it and keeps it out of the BuilderPro Score.
//  - Google is sent the business name and its city, both from the public license list. No street address.

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const KEY = Deno.env.get("GOOGLE_PLACES_KEY") ?? "";
const CAP = Math.max(0, Math.min(1000, Number(Deno.env.get("PLACES_DAILY_CAP") ?? "30") || 0));
const RECHECK_MS = 30 * 864e5; // look again for a listing after 30 days

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const sbH = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" };
const rest = (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...sbH, ...(init.headers ?? {}) } });

type Row = Record<string, unknown>;
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "").slice(-10);
const FIELDS = ["id", "displayName", "rating", "userRatingCount", "nationalPhoneNumber", "googleMapsUri"];

// the answer for the page, from one Google place
export function answer(p: Row | null | undefined): Row {
  const rating = Number(p?.rating), count = Number(p?.userRatingCount), url = String(p?.googleMapsUri ?? "");
  if (!(rating > 0 && rating <= 5 && count > 0)) return {};
  return { rating: Math.round(rating * 10) / 10, count: Math.round(count), url: /^https:\/\/([a-z0-9-]+\.)*google\.com\//i.test(url) ? url : "" };
}
// the listing whose phone is the license's phone
export function pick(places: Row[], phone: string): Row | null {
  if (phone.length !== 10) return null;
  return places.find((p) => digits(p?.nationalPhoneNumber) === phone) ?? null;
}
async function take(): Promise<boolean> {
  const r = await rest("rpc/place_usage_take", { method: "POST", body: JSON.stringify({ p_cap: CAP }) });
  return r.ok && (await r.json().catch(() => false)) === true;
}
const remember = (lic: string, place_id: string | null, matched: boolean) =>
  rest("ca_place?on_conflict=lic", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify([{ lic, place_id, matched, checked_at: new Date().toISOString() }]) }).catch(() => null);

if (import.meta.main) Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!KEY) return json({ off: true });
  const body = await req.json().catch(() => null);
  const lic = String(body?.lic ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (!/^\d{3,8}$/.test(lic)) return json({});
  try {
    const rows: Row[] = await rest(`ca_license_detail?lic=eq.${lic}&select=name,city,phone`).then((r) => r.ok ? r.json() : []);
    const d = rows[0];
    const phone = digits(d?.phone), name = String(d?.name ?? "").trim(), city = String(d?.city ?? "").trim();
    if (!d || phone.length !== 10 || name.length < 2) return json({});
    const saved: Row[] = await rest(`ca_place?lic=eq.${lic}&select=place_id,matched,checked_at`).then((r) => r.ok ? r.json() : []);
    const s = saved[0];
    const fresh = s && Date.now() - new Date(String(s.checked_at)).getTime() < RECHECK_MS;
    if (s && !s.matched && fresh) return json({});           // looked recently, no matching listing
    if (!(await take())) return json({});                    // today's allowance is used up

    if (s?.matched && /^[A-Za-z0-9_-]{10,200}$/.test(String(s.place_id ?? ""))) {
      const r = await fetch(`https://places.googleapis.com/v1/places/${s.place_id}`, { headers: { "X-Goog-Api-Key": KEY, "X-Goog-FieldMask": FIELDS.join(",") } });
      if (r.ok) {
        const p: Row = await r.json();
        if (digits(p.nationalPhoneNumber) === phone) return json(answer(p));
      }
      if (r.ok || r.status === 404) await remember(lic, null, false);   // the listing changed or is gone: search again next month
      return json({});
    }
    const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": KEY, "X-Goog-FieldMask": FIELDS.map((f) => "places." + f).join(",") },
      body: JSON.stringify({ textQuery: `${name} ${city} CA`.replace(/\s+/g, " ").slice(0, 200), pageSize: 5, regionCode: "US" }),
    });
    if (!r.ok) { console.error("places search", r.status); return json({}); }
    const out: { places?: Row[] } = await r.json();
    const hit = pick(Array.isArray(out.places) ? out.places : [], phone);
    await remember(lic, hit ? String(hit.id ?? "") || null : null, !!hit);
    return json(hit ? answer(hit) : {});
  } catch (e) {
    console.error("place-rating", String((e as Error)?.message ?? e));
    return json({});
  }
});
