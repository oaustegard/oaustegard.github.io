// The weather now, from MET Norway's forecast for Flatøy, the same one that the front page of austegard.com shows.
// The reply is kept until it expires, about half an hour, and a fresh copy that the front page left behind is used as it is.
const API = "https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=60.5377&lon=5.2608", OWN = "bergen:weather", FRONT = "wx2";
const stored = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
function pick(j) {
  const ts = j.properties.timeseries, now = Date.now(); let e = ts[0]; for (const t of ts) { if (Date.parse(t.time) > now) break; e = t; }
  const x = e.data.instant.details, n = e.data.next_1_hours || e.data.next_6_hours; return { t: x.air_temperature, cl: x.cloud_area_fraction, fog: x.fog_area_fraction || 0, sym: n?.summary?.symbol_code || "" };
}
const NAMES = { clearsky: "clear sky", fair: "fair", partlycloudy: "partly cloudy", cloudy: "cloudy", fog: "fog" };
const words = (s) => NAMES[s] || s.replace(/^lights?(?=s(now|leet))/, "light ").replace(/^light(?! )/, "light ").replace(/^heavy/, "heavy ").replace("andthunder", " and thunder").replace("showers", " showers");
// What the scene can show: 0 fair, 1 overcast, 2 rain, 3 snow; `cloud` is the share of cloud in a fair sky, `mist` 0 to 1.
export function read(w) {
  const s = (w.sym || "").replace(/_(day|night|polartwilight)$/, ""), kind = /snow/.test(s) || /sleet/.test(s) && w.t < .5 ? 3 : /rain|sleet/.test(s) ? 2 : s === "fog" || s === "cloudy" || !s && w.cl > 85 ? 1 : 0;
  return { kind, cloud: Math.max(.12, Math.min(.9, (w.cl ?? 50) / 100)), mist: s === "fog" ? 1 : Math.min(1, (w.fog || 0) / 100), text: `${s ? words(s) + ", " : ""}${Math.round(w.t)} °C`.replace("-", "−") };
}
// Resolves to the weather, or to null when it cannot be had.
export async function weatherNow() {
  const t = Date.now(), mine = stored(OWN); for (const c of [stored(FRONT), mine]) if (c?.exp > t && c.w && Number.isFinite(c.w.t)) return read(c.w);
  try { const r = await fetch(API, { priority: "low", signal: AbortSignal.timeout(9000) }); if (!r.ok) throw new Error("HTTP " + r.status); const w = pick(await r.json()), exp = Date.parse(r.headers.get("Expires")) || t + 18e5; try { localStorage.setItem(OWN, JSON.stringify({ exp, w })); } catch { } return read(w); }
  catch (e) { globalThis.Relay?.log?.("weather failed", { e: String(e?.message || e).slice(0, 200) }); return mine?.w && t - mine.exp < 6 * 36e5 ? read(mine.w) : null; }
}
