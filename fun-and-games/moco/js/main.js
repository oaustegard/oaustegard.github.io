// Loads the land, runs the frame loop, and hands state to the interface.
import * as T from "../vendor/three-lite.js";
import { U } from "./glsl.js";
import { unpack, bitmap } from "./data.js";
import { scene, shadowScene, texture, kerbU, edgeU, riseU, turfU } from "./world.js";
import { Turf } from "./turf.js";
import { rainfall, snowfall, nearby } from "./props.js";
import { C, Crew, Region } from "./cells.js";
import { Kerbs } from "../../shared/kerbs.js";
import { Edges } from "../../shared/edges.js";
import { Ways } from "../../shared/ways.js";
import { sight } from "../../shared/fleet.js";
import { landmarks } from "./landmarks.js";
import { Ferry } from "./ferry.js";
import { weatherNow } from "./weather.js";
import { setSky, sunDir, flagTime, noiseTexture, skyDome } from "./sky.js";
import { Nav, EYE } from "./nav.js";
import { PLACES } from "./places.js";
import { Rider } from "./ride.js";
import { fromLink, Route } from "./rides.js";
import { Streets } from "./streets.js";
import { Lookup } from "./find.js";
import { mountUI, state, say, fail, refresh, addRide } from "./ui.js";
import { Q, readSettings, readView, sync } from "./share.js";
const log = (m, a) => globalThis.Relay?.log?.(m, a), canvas = document.querySelector("canvas"), touch = matchMedia("(pointer: coarse)").matches, DATA = "data/";

async function start() {
  let simT = readSettings(); const t0 = performance.now();
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance", stencil: false }); if (!gl) throw new Error("This page needs WebGL 2, which this browser did not provide.");
  const R = new T.WebGLRenderer({ canvas, context: gl, antialias: true }); U.uAA.value = +(gl.getParameter(gl.SAMPLES) > 1); R.autoClear = false; R.info.autoReset = false; R.debug.checkShaderErrors = Q.has("check"); const dbg = gl.getExtension("WEBGL_debug_renderer_info"); log("gpu", { name: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "?", maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE) });
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); fail("The graphics driver dropped this page. Reload to start again."); });
  // ---- the land around, then the blocks of the first view ----
  const small = touch || Q.get("detail") === "low", crew = new Crew(small ? 1 : Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 2))), index = await fetch(DATA + "index.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("index.json: HTTP " + r.status); return r.json(); }), part = (k) => () => { state.progress.value += k; };
  const wide = crew.ask("wide", { url: `${DATA}wide.bin.gz?${index.tag}` }).then((w) => { part(.25)(); return w; }); wide.catch(() => {}); let got = 0; const sat = texture(await bitmap(`${DATA}sat.webp?${index.tag}`, (n) => { got += n; state.progress.value = Math.max(state.progress.value, Math.min(.3, got / 2.6e6 * .3)); }, small ? 1600 : 0));
  U.uNoise.value = noiseTexture(); const dot = (v) => Object.assign(new T.DataTexture(new Uint8Array(v), 1, 1, T.RGBAFormat), { needsUpdate: true }); U.uGB.value = dot([0, 0, 255, 255]); U.uLamp.value = dot([0, 0, 0, 0]);
  const region = new Region({ index, crew, sat, small, log, base: index.base || DATA }), ground = region, kerbs = region.kerbs = new Kerbs(T, small ? { half: 128, size: 1024 } : { half: 256, size: 2048 }); for (const k in kerbU) kerbU[k].value = kerbs.uniforms[k].value; const edges = region.edges = new Edges(T, { ...(small ? { half: 128, size: 1024 } : { half: 256, size: 2048 }), base: (index.base || DATA) + "edges/", cells: index.edges, load: unpack, log }); for (const k in edgeU) edgeU[k].value = edges.uniforms[k].value; if (small) riseU.uRise.value.set(60, 105); const ways = region.ways = new Ways({ base: DATA + "ways/", load: unpack, kerbs, reach: small ? 700 : 1200, log }); region.covers = ([x, y]) => `${Math.floor(x / C)}_${Math.floor(y / C)}` in index.cells; state.region3d = region; state.stage.value = "Laying out the hills"; region.setWide(await wide); landmarks(); const ferry = new Ferry(); scene.add(skyDome()); const rain = rainfall(), snow = snowfall();

  // ---- light and time ----
  let night = 0; const DAYS = { spring: [3, 12, -240], summer: [5, 21, -240], autumn: [9, 26, -240], winter: [0, 20, -300] };   // month, day and minutes ahead of UTC
  // The weather outside: fetched at the start and every half hour while the page follows it. Snow brings winter with it, unless the calendar already decides.
  let real = null, asked = 0, leaves = ""; const observe = async () => { asked = performance.now(); const w = await weatherNow(); if (!w) { state.report.value = "No report right now"; return; } real = w; state.report.value = `Bethesda: ${w.text}`; log("weather", { text: w.text, kind: w.kind }); if (state.real.value) relight(); };
  const relight = () => {
    if (state.real.value) { if (!asked) observe(); if (real) { state.weather.value = real.kind; if (real.kind === 3 && !state.live.value) state.season.value = "winter"; } } const w = state.weather.value, [mo, da, off] = DAYS[state.season.value], d = state.live.value ? new Date() : new Date(Date.UTC(2026, mo, da, 0, Math.round(state.hour.value * 60) - off)); night = (state.real.value && real ? setSky(sunDir(d), w, real.cloud, real.mist) : setSky(sunDir(d), w)).night; sm2 = null; U.uFlag.value = flagTime(d); rain.visible = w === 2; snow.visible = w === 3; season(d);
    if (state.live.value) { const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value])); state.clock.value = `${p.hour}:${p.minute}`; } else { const m = Math.round(state.hour.value * 60) % 1440; state.clock.value = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; }
  };
  // Leaves by the calendar here: out in early April with the blossom, turning from early October, down by late November.
  const season = (d) => { const k = (d.getUTCMonth() + 1) * 100 + d.getUTCDate(), s = k < 402 || k > 1120 ? "winter" : k < 505 ? "spring" : k < 1005 ? "summer" : "autumn"; U.uWinter.value = +(s === "winter"); U.uFall.value = +(s === "autumn"); U.uSpring.value = +(s === "spring"); if (s !== leaves) { leaves = s; region.grove.season(s); } };

  // ---- shadows: three nested maps ----
  const SM = [[85, 700, 2048], [420, 1500, 2048], [2200, 4600, touch ? 2048 : 4096]].map(([half, back, n], i) => { if (small) n = [1536, 1536, 1024][i]; const dt = new T.DepthTexture(n, n, T.FloatType); dt.format = T.DepthFormat; dt.compareFunction = T.LessEqualCompare; dt.minFilter = dt.magFilter = T.LinearFilter; const rt = new T.WebGLRenderTarget(n, n, { depthTexture: dt, format: T.RedFormat, minFilter: T.NearestFilter, magFilter: T.NearestFilter, generateMipmaps: false }), cam = new T.OrthographicCamera(-half, half, half, -half, 1, back * 2); cam.up.set(0, 0, 1); return { half, back, n, rt, cam, u: U["uM" + i], s: U["uS" + i] }; }), sun = U.uSun.value, q = new T.Vector3(), BIAS = new T.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1); let sm2 = null;
  // A map that has never been drawn to cannot be sampled, and then a page opened at night or in rain stays blank.
  SM.forEach((m) => { m.s.value = m.rt.depthTexture; R.setRenderTarget(m.rt); R.clear(); }); R.setRenderTarget(null);
  const shade = (m, cx, cy, cz) => { const L = m.cam, top = Math.abs(sun.z) > .98; L.position.copy(sun); L.up.set(top ? 1 : 0, 0, top ? 0 : 1); L.lookAt(0, 0, 0); L.updateMatrixWorld(true); q.set(cx, cy, cz).applyQuaternion(L.quaternion.clone().invert()); const t = 2 * m.half / m.n; q.x = Math.round(q.x / t) * t; q.y = Math.round(q.y / t) * t; q.applyQuaternion(L.quaternion); L.position.copy(q).addScaledVector(sun, m.back); L.updateMatrixWorld(true); L.updateProjectionMatrix(); m.u.value.copy(BIAS).multiply(L.projectionMatrix).multiply(L.matrixWorldInverse); R.setRenderTarget(m.rt); R.clear(); R.render(shadowScene, L); };

  // ---- the camera and the bike ----
  const cam = new T.PerspectiveCamera(62, 1, .3, 90000); cam.layers.enable(1);
  const ui = () => { state.mode.value = nav.ride ? "ride" : nav.mode; state.ride.value = nav.ride ? { name: nav.ride.name, chase: nav.chase } : null; state.at.value = nav.at; };
  const nav = new Nav(cam, canvas, ground, { change: ui, say, glide: () => state.free(), going: (p, dur) => region.head(p, dur), has: (p) => region.has(p), fetch: (p) => region.settle({ x: p[0], y: p[1], z: p[2] }, 500) }), bike = state.bike = new Rider({ ground, nav, state, say, log });
  const mount = async (name, p, go) => { if (nav.ride) nav.leave(true); const n = nav.asked = (nav.asked || 0) + 1; if (!region.has(p) || Math.hypot(p[0] - cam.position.x, p[1] - cam.position.y) > 900) { state.toast.value = "Fetching the start…"; await region.settle({ x: p[0], y: p[1], z: 100 }, 450); state.toast.value = ""; } if (n !== nav.asked) return; go(); nav.board({ id: "bike", name, run: bike }); log("ride", { route: !!bike.route }); };
  // What only rides need, fetched with the first one: the streets with their names, and the satellite picture for the map of the whole ride.
  let maps = null; const fetchMaps = () => { if (maps) return maps; const bad = (e) => { maps = null; log("maps failed", { e: String(e).slice(0, 200) }); }; bitmap(`${DATA}sat.webp?${index.tag}`, undefined, small ? 1600 : 0).then((b) => { state.sat.value = b; }, bad); return maps = unpack(`${DATA}streets.bin.gz?${index.tag}`).then((d) => { state.streets.value = new Streets(d); }, bad); };
  // The map for looking things up needs those two and the list of addresses and places.
  let list = null; state.seek = () => { state.lost.value = false; const m = fetchMaps(); list ||= unpack(`${DATA}find.bin.gz?${index.find}`).catch((e) => { list = null; log("find failed", { e: String(e).slice(0, 200) }); }); Promise.all([m, list]).then(([, d]) => { if (d && state.streets.value) state.look.value ||= new Lookup(d, state.streets.value, index.places, (x, y) => region.name(x, y)); else state.lost.value = true; }); };
  // Go to a place that was picked on the map: from the air, on foot, or on the bike.
  state.visit = (q, how) => { log("map", { how, kind: q.kind || "spot" }); state.mark.value = q; const a = state.look.value?.kerb(q.x, q.y, q.street); if (how === "ride") state.free(a?.road || q); else if (how === "fly" && q.id) nav.place(q.id); else nav.visit({ ...q, stand: a, view: q.kind === "Town" || q.lines ? [340, 210] : q.kind === "Neighborhood" ? [240, 170] : q.kind === "Crossing" ? [50, 35] : ["Park", "Golf course", "Water", "Mountain", "Airport"].includes(q.kind) ? [120, 80] : null }, how); };
  // A ride begins on the bike at its start, with the map of the whole ride open. The bike waits until that is closed. First the line of the ride is put on the roads.
  state.follow = async (r) => {
    const plan = { name: r.name, route: r.route, fresh: true, ready: false }; if (nav.ride) nav.leave(true); state.plan.value = plan; if (!state.streets.value) await fetchMaps(); if (state.plan.value !== plan) return; state.streets.value?.fit(r.route);
    await mount(r.name, [r.route.X[0], r.route.Y[0]], () => bike.start({ route: r.route })); if (state.plan.value === plan) state.plan.value = bike.on && bike.route === r.route ? { ...plan, ready: true } : null;
  };
  // From where you stand, on the nearest road and along it.
  state.free = async (to) => { fetchMaps(); const { x, y } = to || nav.p, a = Math.PI / 2 - (to?.yaw ?? nav.yaw); await mount("Free ride", [x, y], () => { const z = to ? ground.at(x, y) + 3 : nav.p.z, w = ground.way(x, y, 0, 0, 120, 4.7) || ground.way(x, y, 0, 0, 120), s = nav.spot(x, y, z) || [x, y, ground.at(x, y)]; let from = [s[0], s[1], a, s[2]]; if (w) { const h = Math.cos(w.a - a) < 0 && !w.one ? w.a + Math.PI : w.a, e = w.w > 4.6 ? w.w / 2 - 1.2 : w.w / 4; from = [w.x + Math.sin(h) * e, w.y - Math.cos(h) * e, h, ground.top(w.x, w.y, Math.min(z, ground.at(w.x, w.y) + 3))]; } bike.start({ from }); }); };

  // ---- detail follows the frame rate ----
  const turf = new Turf(small); turfU.uLawn.value = 1; const tiers = [{ dpr: .75, tree: .6, turf: 0 }, { dpr: 1, tree: .8, turf: .6 }, { dpr: 1.25, tree: 1, turf: 1 }, { dpr: 2, tree: 1.3, turf: 1 }], set = Q.get("detail"); let tier = set === "low" ? 0 : set === "high" ? 3 : touch ? 1 : 2, auto = !set, size = "";
  const resize = () => { const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight, d = Math.min(devicePixelRatio || 1, tiers[tier].dpr), k = w + "x" + h + "@" + d; if (k === size) return; size = k; R.setPixelRatio(d); R.setSize(w, h, false); cam.aspect = w / h; cam.fov = nav.fov = w < h ? 74 : 62; cam.updateProjectionMatrix(); };
  // Where a spot on the ground is on the screen, a little above its roof; null when it is behind you or far away.
  const see = (x, y) => { q.set(x, y, ground.at(x, y) + 11); if (q.distanceTo(cam.position) > 6000) return null; q.project(cam); return q.z < 1 && Math.abs(q.x) < 1.1 && Math.abs(q.y) < 1.1 ? [(q.x + 1) / 2 * canvas.clientWidth, (1 - q.y) / 2 * canvas.clientHeight] : null; };
  let last = 0, frames = 0, acc = 0, slowN = 0, fastN = 0, uiT = 0, live = 0; const pf = { n: 0 };
  function frame(now, dtFix) {
    const dt = dtFix ?? Math.min(.1, (now - last) / 1000 || .016); last = now; if (!state.paused.value) simT += dt; U.uTime.value = simT; resize(); region.riders = nav.ride ? bike.riders : nav.mode === "walk" ? [nav.p] : null; nav.update(dt);
    if (region.update(cam.position, simT, tiers[tier].tree, now)) sm2 = null; ferry.update(cam.position, simT); nearby(cam.position, tiers[tier].tree); const p = cam.position, clr = Math.max(.5, p.z - ground.at(p.x, p.y)); cam.near = nav.mode === "walk" || nav.ride ? .2 : Math.max(.3, Math.min(6, clr * .08)); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true); sight.look(cam); ways.update(p.x, p.y); { const low = clr < 220 && !Q.has("plain"), known = edges.update(R, p.x, p.y, low); region.raise(p, known, dt); kerbs.update(R, p.x, p.y, low && !known); turf.update(R, p, cam, clr, p.z - clr, tiers[tier].turf, `${edges.n} ${region.looks} ${leaves}`); }
    R.info.reset(); const day = sun.z > .004 && state.weather.value < 2; U.uShadowOn.value = day ? 1 : 0;
    if (day) {
      const e = cam.matrixWorld.elements, fx = -e[8], fy = -e[9], gz = ground.at(p.x, p.y); if (clr < 160) shade(SM[0], p.x + fx * 55, p.y + fy * 55, gz + 6); else if (frames < 2 || SM[0].u.value.elements[15] !== 0) SM[0].u.value.set(0, 0, 0, 9, 0, 0, 0, 9, 0, 0, 0, 0, 0, 0, 0, 0);
      if (frames % 3 === 0 || dtFix) { const w = Math.min(800, 260 + clr), gx = p.x + fx * w * .9, gy = p.y + fy * w * .9; shade(SM[1], gx, gy, ground.at(gx, gy)); } const k = [Math.round(p.x / 400), Math.round(p.y / 400)]; if (!sm2 || sm2[0] !== k[0] || sm2[1] !== k[1]) { sm2 = k; const x = k[0] * 400 + fx * 600, y = k[1] * 400 + fy * 600; shade(SM[2], x, y, ground.at(x, y)); }
    }
    state.onframe?.(see); R.setRenderTarget(null); R.clear(); R.render(scene, cam); frames++; pf.tris = R.info.render.triangles; pf.calls = R.info.render.calls;
    if (dtFix === undefined) { acc += dt; if (frames % 40 === 0) { const ms = acc / 40 * 1000; acc = 0; pf.ms = ms; if (auto && frames > 80 && document.visibilityState === "visible") { slowN = ms > 27 ? slowN + 1 : 0; fastN = ms < 17.6 ? fastN + 1 : 0; if (slowN > 1 && tier > 0) { tier--; slowN = 0; fastN = -8; log("detail down", { tier, ms: +ms.toFixed(1) }); } else if (fastN > 5 && tier < (touch ? 2 : 3)) { tier++; fastN = -6; log("detail up", { tier, ms: +ms.toFixed(1) }); } } if (frames % 400 === 0) log("frame", { ms: +ms.toFixed(1), tier, calls: pf.calls, mtris: +(pf.tris / 1e6).toFixed(2), blocks: region.all.size }); } }
    if (now - uiT > 200 || dtFix) { uiT = now; state.heading.value = Math.round(nav.heading); state.height.value = Math.round(p.z); state.region.value = region.name(p.x, p.y) || ""; sync(now); } if (state.live.value && now - live > 30000) { live = now; relight(); } if (state.real.value && now - asked > 18e5) observe();
  }
  state.relight = relight; state.nav = nav; state.now = () => simT; nav.speed = state.speed.value; relight(); refresh();
  // Open on what the address asks for.
  let ride = null; if (globalThis.rideLink) try { const q = await fromLink(globalThis.rideLink); if (q) { addRide(q); ride = state.rides.value.find((x) => x.name === q.name) || { name: q.name, route: new Route(q) }; fetchMaps(); } } catch (e) { log("ride link failed", { e: String(e?.message || e).slice(0, 100) }); say("The ride in this link could not be read."); }
  const late = (n, f) => unpack(`${DATA}${n}.bin.gz?${index.tag}`).then((d) => region[f](d)).catch((e) => log(n + " failed", { e: String(e).slice(0, 200) }));     // the cars' roads come with the first view, so that no car appears in it later
  const v = readView(), at = ride ? [...ride.route.pose(0).slice(0, 2), 100] : v.cam ? v.cam.p : PLACES.find((x) => x.id === v.at).p; state.stage.value = "Fetching streets and houses"; const p0 = state.progress.value; const lines = Promise.all([late("roads", "setRoads"), ways.ready.then(() => Promise.all(ways.update(at[0], at[1]))), ...edges.fetch(at[0], at[1])]); await region.settle({ x: at[0], y: at[1], z: at[2] ?? 100 }, small ? 500 : ride ? 900 : 1300, (k) => { state.progress.value = Math.max(state.progress.value, p0 + (1 - p0) * k); }); await lines;
  if (ride) nav.fly({ p: [at[0], at[1], ground.at(at[0], at[1]) + 40], yaw: 0, pitch: -.3 }, 0); else if (v.cam) { nav.mode = v.cam.walk ? "walk" : "fly"; nav.fly(v.cam, 0); if (v.cam.walk) { const s = nav.spot(...v.cam.p); if (s) { nav.foot = s[2]; nav.p.set(s[0], s[1], s[2] + EYE); } else nav.mode = "fly"; } } else nav.place(v.at, true);
  globalThis.moco = { turf, region, R, scene, shadowScene, cam, nav, bike, state, frame, U, pf, ground, relight, T, SM, setT: (t) => { simT = t; }, get t() { return simT; }, tier: (n) => { tier = n; auto = false; size = ""; } };
  frame(performance.now(), .016); if (ride) { await maps; state.follow(ride); frame(performance.now(), .016); } state.progress.value = 1; state.ready.value = true; ui(); log("ready", { ms: Math.round(performance.now() - t0), calls: pf.calls, mtris: +(pf.tris / 1e6).toFixed(2) });
  late("homes", "setHomes");     // houses in the distance come last
  if (!Q.has("still")) R.setAnimationLoop((t) => { try { frame(t); } catch (e) { R.setAnimationLoop(null); fail(e); } });
}
mountUI(PLACES); start().catch(fail);
