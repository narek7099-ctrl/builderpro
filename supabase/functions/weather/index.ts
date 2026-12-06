// weather: today's weather for the greeting on the app's home (owner, 2026-12-06: "add the weather next to
// the good morning"). Free US government services, no account and no key, fine for a paid product:
//   address -> map point: the Census Bureau geocoder (a bare ZIP or town: Zippopotam);  point -> forecast: the
//   National Weather Service.
//   POST { address }  or  { lat, lon }   ->  { ok, temp, text, kind, day, hi, lo, rain, place }
// Points are cached for a day and forecasts for 20 minutes, per instance. US addresses only (the
// weather service covers the US). Deploy: --no-verify-jwt (public; it only reads public weather).
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "private, max-age=600" } });
const UA = { "User-Agent": "BuilderPro weather (builderpro-os.com)", Accept: "application/geo+json" };
const geoCache = new Map<string, { lat: number; lon: number; at: number } | null>();
const wxCache = new Map<string, { at: number; v: Record<string, unknown> }>();
const hits = new Map<string, number[]>();

async function geocode(address: string) {
  const k = address.toLowerCase().replace(/\s+/g, " ").trim();
  const c = geoCache.get(k); if (c !== undefined && (!c || Date.now() - c.at < 864e5)) return c;
  const u = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=" + encodeURIComponent(address);
  let pt: { lat: number; lon: number; at: number } | null = null;
  try {
    const d = await (await fetch(u, { signal: AbortSignal.timeout(8000) })).json();
    const m = d?.result?.addressMatches?.[0]?.coordinates;
    if (m && isFinite(m.y) && isFinite(m.x)) pt = { lat: +m.y, lon: +m.x, at: Date.now() };
  } catch { /* below */ }
  // a ZIP or "City, ST" alone does not match a street address: the ZIP's or the town's centre (Zippopotam, free)
  if (!pt) {
    const zip = (address.match(/\b(\d{5})(?:-\d{4})?\b/) || [])[1];
    const cs = address.match(/([A-Za-z .'-]+),\s*([A-Za-z]{2})\b(?!.*,\s*[A-Za-z]{2}\b)/);
    const urls = [zip ? "https://api.zippopotam.us/us/" + zip : "", cs ? "https://api.zippopotam.us/us/" + cs[2].toLowerCase() + "/" + encodeURIComponent(cs[1].trim().toLowerCase()) : ""].filter(Boolean);
    for (const u of urls) {
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(6000) }); if (!r.ok) continue;
        const pl = (await r.json())?.places?.[0];
        if (pl && isFinite(+pl.latitude) && isFinite(+pl.longitude)) { pt = { lat: +pl.latitude, lon: +pl.longitude, at: Date.now() }; break; }
      } catch { /* next */ }
    }
  }
  geoCache.set(k, pt); return pt;
}
function kindOf(t: string, day: boolean) {
  const s = t.toLowerCase();
  if (/thunder/.test(s)) return "thunderstorm";
  if (/snow|flurr|sleet|ice/.test(s)) return "snow";
  if (/rain|shower|drizzle/.test(s)) return "rain";
  if (/fog|haze|smoke/.test(s)) return "fog";
  if (/wind|breez/.test(s)) return "wind";
  if (/partly|mostly sunny|mostly clear|few/.test(s)) return day ? "partly_day" : "partly_night";
  if (/cloud|overcast/.test(s)) return "cloud";
  return day ? "sun" : "moon";
}
async function forecast(lat: number, lon: number) {
  const k = lat.toFixed(2) + "," + lon.toFixed(2);
  const c = wxCache.get(k); if (c && Date.now() - c.at < 20 * 6e4) return c.v;
  const pts = await (await fetch(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`, { headers: UA, signal: AbortSignal.timeout(8000) })).json();
  const p = pts?.properties; if (!p?.forecastHourly) throw new Error("outside the US weather service");
  const [hr, dy] = await Promise.all([
    fetch(p.forecastHourly, { headers: UA, signal: AbortSignal.timeout(8000) }).then((r) => r.json()),
    fetch(p.forecast, { headers: UA, signal: AbortSignal.timeout(8000) }).then((r) => r.json()),
  ]);
  const h = (hr?.properties?.periods ?? []), now = h[0]; if (!now) throw new Error("no forecast");
  const today = (dy?.properties?.periods ?? []).slice(0, 2);
  const hi = today.find((x: { isDaytime: boolean }) => x.isDaytime)?.temperature ?? null, lo = today.find((x: { isDaytime: boolean }) => !x.isDaytime)?.temperature ?? null;
  const next12 = h.slice(0, 12), rain = Math.max(0, ...next12.map((x: { probabilityOfPrecipitation?: { value?: number } }) => +(x.probabilityOfPrecipitation?.value ?? 0)));
  const wet = next12.find((x: { probabilityOfPrecipitation?: { value?: number } }) => +(x.probabilityOfPrecipitation?.value ?? 0) >= 50);
  const v = { ok: true, temp: now.temperature, unit: now.temperatureUnit, text: now.shortForecast, kind: kindOf(now.shortForecast, !!now.isDaytime), day: !!now.isDaytime,
    hi, lo, rain, rainAt: wet ? wet.startTime : null, place: p.relativeLocation?.properties?.city || "" };
  wxCache.set(k, { at: Date.now(), v }); return v;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  // a light guard: 30 asks a minute per caller is far more than one screen needs
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "?";
  const t = Date.now(), list = (hits.get(ip) ?? []).filter((x) => t - x < 6e4); list.push(t); hits.set(ip, list);
  if (list.length > 30) return json({ ok: false, error: "slow down" }, 429);
  const b = await req.json().catch(() => ({})) as { address?: string; lat?: number; lon?: number };
  try {
    let lat = Number(b.lat), lon = Number(b.lon);
    if (!isFinite(lat) || !isFinite(lon) || (!lat && !lon)) {
      const a = String(b.address ?? "").trim().slice(0, 200);
      if (a.length < 3) return json({ ok: false, error: "no address" }, 400);
      const pt = await geocode(a); if (!pt) return json({ ok: false, error: "address not found" }, 404);
      lat = pt.lat; lon = pt.lon;
    }
    return json(await forecast(lat, lon));
  } catch (e) { return json({ ok: false, error: String((e as Error).message).slice(0, 120) }, 502); }
});
