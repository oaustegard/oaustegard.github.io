// The address bar always describes the view: where you are, the light, the speed, the ride or tour. A copied link opens on the same scene.
import { state } from "./ui.js";
import { REACH } from "./nav.js";
export const SEASONS = ["spring", "summer", "autumn", "winter"], WEATHER = ["fair", "overcast", "rain", "snow"], SPEEDS = [.5, 1, 2, 4, 8], GEAR = ["ski", "board"], BIKES = ["mtb", "road"];
export const Q = new URLSearchParams(location.search);
const OWN = new Set(["at", "cam", "walk", "glide", "ride", "outside", "look", "run", "tour", "stop", "hour", "season", "weather", "live", "speed", "paused", "ui", "t", "on", "km", "year"]), start = [...Q].filter(([k]) => !OWN.has(k)), deg = 180 / Math.PI, r1 = (v) => Math.round(v * 10) / 10, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const num = (k, lo, hi) => { const v = Q.get(k), n = Number(v); return v === null || v.trim() === "" || !Number.isFinite(n) ? null : clamp(n, lo, hi); }, list = (k, n) => { const a = (Q.get(k) || "").split(",").map(Number); return a.length === n && a.every(Number.isFinite) ? a : null; }, one = (k, of) => { const v = Q.get(k); return of.includes(v) ? v : null; };
// Settings that need no scene: read before the first light is computed. Anything malformed keeps its default.
export function readSettings() {
  const s = state, h = num("hour", 0, 23.99), w = Q.get("weather"); if (h !== null) s.hour.value = h; s.season.value = one("season", SEASONS) || (one("on", GEAR) && !/^down-(ulriken|floyen)$/.test(Q.get("ride")) ? "winter" : s.season.value); s.weather.value = /^[0-3]$/.test(w || "") ? +w : Math.max(0, WEATHER.indexOf(w)); s.live.value = Q.get("live") === "1"; s.real.value = w === "now" || w === null && (s.live.value || h === null && !Q.has("season")); s.paused.value = Q.get("paused") === "1";     // links from before the page knew the weather meant fair
  const v = num("speed", SPEEDS[0], SPEEDS.at(-1)); if (v !== null) s.speed.value = SPEEDS.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a); if (Q.get("ui") === "0" && !matchMedia("(pointer: coarse)").matches) { s.bare.value = true; s.toast.value = "The controls are hidden. Press H to show them."; setTimeout(() => { s.toast.value = ""; }, 6000); }
  for (const [k, of] of [["gear", GEAR], ["bike", BIKES]]) s[k].value = one("on", of) || (() => { try { const v = localStorage.getItem("bergen." + k); return of.includes(v) ? v : of[0]; } catch { return of[0]; } })();
  return num("t", 0, 1e9) ?? 40;
}
// Where to begin: a tour, a ride, a free camera, or a named place.
export function readView() { const cam = list("cam", 5), look = list("look", 2); return { year: num("year", 0, 9999), tour: Q.get("tour"), stop: Math.round(num("stop", 1, 99) ?? 1) - 1, ride: Q.get("ride"), outside: Q.get("outside") === "1", inside: Q.get("outside") === "0", look: look && look.map((v) => v / deg), run: num("run", 0, 1e4), km: num("km", 0, 100), cam: cam && { p: [clamp(cam[0], ...REACH.x), clamp(cam[1], ...REACH.y), clamp(cam[2], .5, REACH.z)], yaw: cam[3] / deg, pitch: clamp(cam[4], -86, 83) / deg, walk: Q.get("walk") === "1", glide: Q.get("glide") === "1" }, at: Q.get("at") || "vagen" }; }
function params(moment) {
  const s = state, n = s.nav, o = [], add = (k, v) => o.push([k, String(v)]);
  if (s.tour.value) { add("tour", s.tour.value.id); if (s.tour.value.n) add("stop", s.tour.value.n + 1); }
  else if (n.ride) { const h = n.ride.run; if (n.ride.id === "free") { add("cam", [h.x, h.y, h.z + 1.7, ((90 - h.h * deg) % 360 + 360) % 360, 0].map(r1).join(",")); add("glide", 1); } else add("ride", n.ride.id); if (n.ride.race && h.run) { const k = s.run.value?.done ? 0 : r1(h.run.piste.hit.r / 500); if (k > .1) add("km", k); if (!n.chase) add("outside", 0); return light(); } if (h) { add("on", h.run ? h.kind() : s.gear.value); if (!n.chase) add("outside", 0); return light(); } if (n.chase) add("outside", 1); const y = Math.round(Math.atan2(Math.sin(n.yaw), Math.cos(n.yaw)) * deg), p = Math.round(n.pitch * deg); if (y || p !== -3) add("look", y + "," + p); const run = moment && s.runs?.(n.ride); if (run !== null && run !== undefined && run !== false) add("run", r1(run)); }
  else if (n.at) { if (n.at !== "vagen") add("at", n.at); }
  else { add("cam", [n.p.x, n.p.y, n.p.z, n.heading ?? 0, n.pitch * deg].map(r1).join(",")); if (n.mode === "walk") add("walk", 1); }
  return light();
  function light() {
  if (s.year.value) add("year", s.year.value);
  if (s.live.value) add("live", 1); else { if (s.hour.value !== 17) add("hour", Math.round(s.hour.value * 100) / 100); if (s.season.value !== "summer") add("season", s.season.value); }
  if (!s.real.value) add("weather", WEATHER[s.weather.value]); else if (!s.live.value && o.some(([k]) => k === "hour" || k === "season")) add("weather", "now"); if (s.speed.value !== 1) add("speed", s.speed.value); if (s.paused.value) add("paused", 1); if (s.bare.value && !moment) add("ui", 0); if (moment || s.paused.value) add("t", Math.round(s.now()));
  return o; }
}
const text = (o) => o.map(([k, v]) => k + "=" + encodeURIComponent(v).replace(/%2C/g, ",")).join("&");
// Rewrite the address once the view has settled, or every three seconds while it keeps changing: browsers refuse more than about three rewrites a second.
let shown = null, seen = "", at = 0; export function sync(now) { const q = text([...start, ...params(false)]); if (shown === null) { shown = seen = q; if (!location.search) return; } if (q === shown) { seen = q; return; } if (q !== seen && now - at < 3000) { seen = q; return; } seen = shown = q; at = now; try { history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + location.hash); } catch { } }
export function link() { const q = text(params(true)); return location.origin + location.pathname + (q ? "?" + q : ""); }
export async function share() {
  const url = link(); globalThis.Relay?.log?.("share", { q: url.split("?")[1] || "" });
  if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ title: "Bergen and Alver in 3D", url }); return null; } catch (e) { if (e?.name === "AbortError") return null; } }
  try { await navigator.clipboard.writeText(url); return "Link copied. It opens on this view, at this moment."; } catch { return "This browser blocked copying. The address bar holds the same link."; }
}
