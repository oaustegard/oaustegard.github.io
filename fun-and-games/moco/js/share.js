// The address bar always describes the view: where you are, the light, the speed. A copied link opens on the same scene. Rides are never part of it.
import { state } from "./ui.js";
import { REACH } from "./nav.js";
import { PLACES } from "./places.js";
export const SEASONS = ["spring", "summer", "autumn", "winter"], WEATHER = ["fair", "overcast", "rain", "snow"], SPEEDS = [.5, 1, 2, 4, 8];
export const Q = new URLSearchParams(location.search);
const OWN = new Set(["at", "cam", "walk", "hour", "season", "weather", "live", "speed", "paused", "ui", "t"]), start = [...Q].filter(([k]) => !OWN.has(k)), deg = 180 / Math.PI, r1 = (v) => Math.round(v * 10) / 10, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const num = (k, lo, hi) => { const v = Q.get(k), n = Number(v); return v === null || v.trim() === "" || !Number.isFinite(n) ? null : clamp(n, lo, hi); }, list = (k, n) => { const a = (Q.get(k) || "").split(",").map(Number); return a.length === n && a.every(Number.isFinite) ? a : null; };
// Settings that need no scene: read before the first light is computed. Anything malformed keeps its default.
export function readSettings() {
  const s = state, h = num("hour", 0, 23.99), w = Q.get("weather"); if (h !== null) s.hour.value = h; if (SEASONS.includes(Q.get("season"))) s.season.value = Q.get("season"); s.weather.value = Math.max(0, WEATHER.indexOf(w)); s.live.value = Q.get("live") === "1"; s.real.value = w === "now" || w === null && (s.live.value || h === null && !Q.has("season")); s.paused.value = Q.get("paused") === "1";
  const v = num("speed", SPEEDS[0], SPEEDS.at(-1)); if (v !== null) s.speed.value = SPEEDS.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a); if (Q.get("ui") === "0" && !matchMedia("(pointer: coarse)").matches) { s.bare.value = true; s.toast.value = "The controls are hidden. Press H to show them."; setTimeout(() => { s.toast.value = ""; }, 6000); }
  return num("t", 0, 1e9) ?? 40;
}
// Where to begin: a free camera or a named place.
export function readView() { const cam = list("cam", 5); return { cam: cam && { p: [clamp(cam[0], ...REACH.x), clamp(cam[1], ...REACH.y), clamp(cam[2], -5, REACH.z)], yaw: cam[3] / deg, pitch: clamp(cam[4], -86, 83) / deg, walk: Q.get("walk") === "1" }, at: PLACES.some((p) => p.id === Q.get("at")) ? Q.get("at") : PLACES[0].id }; }
function params(moment) {
  const s = state, n = s.nav, o = [], add = (k, v) => o.push([k, String(v)]);
  if (n.at) { if (n.at !== PLACES[0].id) add("at", n.at); } else { add("cam", [n.p.x, n.p.y, n.p.z, n.heading ?? 0, n.pitch * deg].map(r1).join(",")); if (n.mode === "walk") add("walk", 1); }
  if (s.live.value) add("live", 1); else { if (s.hour.value !== 17) add("hour", Math.round(s.hour.value * 100) / 100); if (s.season.value !== "summer") add("season", s.season.value); }
  if (!s.real.value) add("weather", WEATHER[s.weather.value]); else if (!s.live.value && o.some(([k]) => k === "hour" || k === "season")) add("weather", "now"); if (s.speed.value !== 1) add("speed", s.speed.value); if (s.paused.value) add("paused", 1); if (s.bare.value && !moment) add("ui", 0); if (moment || s.paused.value) add("t", Math.round(s.now()));
  return o;
}
const text = (o) => o.map(([k, v]) => k + "=" + encodeURIComponent(v).replace(/%2C/g, ",")).join("&");
// Rewrite the address once the view has settled, or every three seconds while it keeps changing: browsers refuse more than about three rewrites a second. While riding it stays as it was.
let shown = null, seen = "", at = 0; export function sync(now) { if (state.nav.ride) return; const q = text([...start, ...params(false)]); if (shown === null) { shown = seen = q; if (!location.search) return; } if (q === shown) { seen = q; return; } if (q !== seen && now - at < 3000) { seen = q; return; } seen = shown = q; at = now; try { history.replaceState(null, "", location.pathname + (q ? "?" + q : "")); } catch { } }
export function link() { const q = text(params(true)); return location.origin + location.pathname + (q ? "?" + q : ""); }
export async function share() {
  const url = link(); globalThis.Relay?.log?.("share", {});
  if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ title: "Montgomery County and Washington in 3D", url }); return null; } catch (e) { if (e?.name === "AbortError") return null; } }
  try { await navigator.clipboard.writeText(url); return "Link copied. It opens on this view, at this moment."; } catch { return "This browser blocked copying. The address bar holds the same link."; }
}
