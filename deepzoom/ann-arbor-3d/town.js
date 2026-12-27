// The 3D view of the Ann Arbor property map. The engine (blocks, houses, trees, light, flying) is the one of fun-and-games/moco; this file starts it on Ann Arbor's data and
// translates between it and the map: longitude and latitude, clicks on houses, outlines of lots. Data: oaustegard/experiments, annarbor/.
import * as T from "../../fun-and-games/moco/vendor/three-lite.js";
import { U, mat } from "../../fun-and-games/moco/js/glsl.js";
import { unpack, bitmap } from "../../fun-and-games/moco/js/data.js";
import { scene, shadowScene, texture, kerbU, edgeU, riseU, turfU } from "../../fun-and-games/moco/js/world.js";
import { Turf } from "../../fun-and-games/moco/js/turf.js";
import { nearby } from "../../fun-and-games/moco/js/props.js";
import { Crew, Region } from "../../fun-and-games/moco/js/cells.js";
import { Kerbs } from "../../fun-and-games/shared/kerbs.js";
import { Edges } from "../../fun-and-games/shared/edges.js";
import { Ways } from "../../fun-and-games/shared/ways.js";
import { sight } from "../../fun-and-games/shared/fleet.js";
import * as Sky from "../../fun-and-games/moco/js/sky.js";
import { Nav, EYE } from "../../fun-and-games/moco/js/nav.js";
import { landmarks, floor, bowl } from "./landmarks.js";

const DATA = new URL("./data/", import.meta.url).href, RAD = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// ---- longitude and latitude ↔ metres in the scene: UTM zone 17N, counted from a corner south-west of the city ----
const E0 = 273000 - 500000, N0 = 4684000, n = 1 / (2 * 298.257222101 - 1), S = .9996 * 6378137 / (1 + n) * (1 + n * n / 4 + n ** 4 / 64), ecc = 2 * Math.sqrt(n) / (1 + n);
const AL = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240], BE = [n / 2 - 2 * n * n / 3 + 37 * n ** 3 / 96, n * n / 48 + n ** 3 / 15, 17 * n ** 3 / 480], DE = [2 * n - 2 * n * n / 3 - 2 * n ** 3, 7 * n * n / 3 - 8 * n ** 3 / 5, 56 * n ** 3 / 15];
export function toXY(lon, lat) {
  const s = Math.sin(lat * RAD), l = (lon + 81) * RAD, t = Math.sinh(Math.atanh(s) - ecc * Math.atanh(ecc * s)), xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.hypot(1, t)); let a = xi, b = eta;
  AL.forEach((v, j) => { const k = 2 * j + 2; a += v * Math.sin(k * xi) * Math.cosh(k * eta); b += v * Math.cos(k * xi) * Math.sinh(k * eta); }); return [S * b - E0, S * a - N0];
}
export function toLL(x, y) {
  const xi = (y + N0) / S, eta = (x + E0) / S; let a = xi, b = eta; BE.forEach((v, j) => { const k = 2 * j + 2; a -= v * Math.sin(k * xi) * Math.cosh(k * eta); b -= v * Math.cos(k * xi) * Math.sinh(k * eta); });
  const c = Math.asin(Math.sin(a) / Math.cosh(b)); return [-81 + Math.atan2(Math.sinh(b), Math.cos(a)) / RAD, (c + DE.reduce((q, v, j) => q + v * Math.sin((2 * j + 2) * c), 0)) / RAD];
}

// The list of blocks, fetched as soon as this file is loaded, and whether a place is in one of them.
export const INDEX = fetch(DATA + "index.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("index.json: HTTP " + r.status); return r.json(); }); INDEX.catch(() => {});
export const inside = (index, lon, lat) => { const [x, y] = toXY(lon, lat); return `${Math.floor(x / 1000)}_${Math.floor(y / 1000)}` in index.cells; };

const DAYS = { spring: [3, 24], summer: [6, 1], autumn: [9, 16], winter: [0, 20] };     // month and day
// hooks: pick(lon, lat) a house or a spot of ground was clicked; moved() the view changed; change() walking or flying; say(text); step(share) loading; fail(error); log(name, data)
export async function build(canvas, hooks, at) {
  const { log } = hooks, touch = matchMedia("(pointer: coarse)").matches, t0 = performance.now(), Q = new URLSearchParams(location.search);
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance", stencil: false }); if (!gl) throw new Error("The 3D view needs WebGL 2, which this browser did not provide.");
  const R = new T.WebGLRenderer({ canvas, context: gl, antialias: true }); U.uAA.value = +(gl.getParameter(gl.SAMPLES) > 1); R.autoClear = false; R.info.autoReset = false; R.debug.checkShaderErrors = Q.has("check"); const dbg = gl.getExtension("WEBGL_debug_renderer_info"); log("gpu", { name: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "?", maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE) });
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); hooks.fail(new Error("The graphics driver dropped the 3D view. Reload the page to start it again.")); });

  // ---- the land around, then the blocks of the first view ----
  const index = await INDEX, small = touch || Q.get("detail") === "low", crew = new Crew(small ? 1 : clamp((navigator.hardwareConcurrency || 4) - 2, 1, 3));
  const wide = crew.ask("wide", { url: `${DATA}wide.bin.gz?${index.tag}` }); wide.catch(() => {}); const sat = texture(await bitmap(`${DATA}sat.webp?${index.tag}`)); hooks.step(.15);
  U.uNoise.value = Sky.noiseTexture(); const dot = (v) => Object.assign(new T.DataTexture(new Uint8Array(v), 1, 1, T.RGBAFormat), { needsUpdate: true }); U.uGB.value = dot([0, 0, 255, 255]); U.uLamp.value = dot([0, 0, 0, 0]);
  const region = new Region({ index, crew, sat, small, log, base: index.base }), kerbs = region.kerbs = new Kerbs(T, small ? { half: 128, size: 1024 } : { half: 256, size: 2048 }); for (const k in kerbU) kerbU[k].value = kerbs.uniforms[k].value;
  // the city's own lines along its streets, and the kerbs that stand up along them; where a block has none, the width in OpenStreetMap decides, as before
  const edges = region.edges = new Edges(T, { ...(small ? { half: 128, size: 1024 } : { half: 256, size: 2048 }), base: index.base + "edges/", cells: index.edges, load: unpack, log }); for (const k in edgeU) edgeU[k].value = edges.uniforms[k].value; if (small) riseU.uRise.value.set(60, 105);
  const ways = region.ways = new Ways({ base: DATA + "ways/", load: unpack, kerbs, reach: small ? 700 : 1200, log }), W = await wide, [bx0, by0, bx1, by1] = W.box; U.uFarB.value.set(bx0, by1, bx1 - bx0, by1 - by0); region.setWide(W); hooks.step(.25); scene.add(Sky.skyDome());

  // The reading room of the Law Library is a scene of its own (reading-room.js). `inner` is that room while the camera is in it.
  const DOOR = [1098.9, -166.5], ROOMS = { x0: 1062.1, x1: 1135.3, y0: -189.9, y1: -176.5, z0: 268.4, z1: 282.4 }, within = (x, y, z) => x > ROOMS.x0 && x < ROOMS.x1 && y > ROOMS.y0 && y < ROOMS.y1 && z > ROOMS.z0 && z < ROOMS.z1; let inner = null, reading = null, game = null;

  // ---- light: the sun over Ann Arbor at an hour of a day in each season ----
  Sky.here?.(42.28, -83.745); let sm2 = null, leaves = "";
  // Skylight alone turns a grey house in the shade navy blue. An eye, or a camera, corrects for most of that, and light from the ground and from other houses fills the shade.
  const fill = () => { for (const [k, up] of [["uAmbU", 1.12], ["uAmbD", 1.3]]) { const v = U[k].value, l = v.x * .2126 + v.y * .7152 + v.z * .0722, n = .6 * (1 - U.uNight.value); v.set(...[v.x, v.y, v.z].map((c) => (c + (l - c) * n) * (1 + (up - 1) * (1 - U.uNight.value)))); } };
  const light = (hour, season) => { const [mo, da] = DAYS[season], off = season === "winter" ? 300 : 240; Sky.setSky(Sky.sunDir(new Date(Date.UTC(2026, mo, da, 0, Math.round(hour * 60) + off))), 0); fill(); sm2 = null; U.uWinter.value = +(season === "winter"); U.uFall.value = +(season === "autumn"); U.uSpring.value = +(season === "spring"); inner?.light(sun); if (season !== leaves) { leaves = season; region.grove.season(season); } };

  // ---- shadows: three nested maps, as in fun-and-games/moco/js/main.js ----
  const SM = [[85, 700, 2048], [420, 1500, 2048], [2200, 4600, touch ? 2048 : 4096]].map(([half, back, size], i) => { if (small) size = [1536, 1536, 1024][i]; const dt = new T.DepthTexture(size, size, T.FloatType); dt.format = T.DepthFormat; dt.compareFunction = T.LessEqualCompare; dt.minFilter = dt.magFilter = T.LinearFilter; const rt = new T.WebGLRenderTarget(size, size, { depthTexture: dt, format: T.RedFormat, minFilter: T.NearestFilter, magFilter: T.NearestFilter, generateMipmaps: false }), cam = new T.OrthographicCamera(-half, half, half, -half, 1, back * 2); return { half, back, n: size, rt, cam, u: U["uM" + i], s: U["uS" + i] }; });
  const sun = U.uSun.value, q = new T.Vector3(), BIAS = new T.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1); SM.forEach((m) => { m.s.value = m.rt.depthTexture; R.setRenderTarget(m.rt); R.clear(); }); R.setRenderTarget(null);
  const shade = (m, cx, cy, cz) => { const L = m.cam, top = Math.abs(sun.z) > .98; L.position.copy(sun); L.up.set(top ? 1 : 0, 0, top ? 0 : 1); L.lookAt(0, 0, 0); L.updateMatrixWorld(true); q.set(cx, cy, cz).applyQuaternion(L.quaternion.clone().invert()); const t = 2 * m.half / m.n; q.x = Math.round(q.x / t) * t; q.y = Math.round(q.y / t) * t; q.applyQuaternion(L.quaternion); L.position.copy(q).addScaledVector(sun, m.back); L.updateMatrixWorld(true); L.updateProjectionMatrix(); m.u.value.copy(BIAS).multiply(L.projectionMatrix).multiply(L.matrixWorldInverse); R.setRenderTarget(m.rt); R.clear(); R.render(shadowScene, L); };

  // ---- the camera ----
  let on = false; const cam = new T.PerspectiveCamera(62, 1, .3, 90000); cam.layers.enable(1);
  const nav = new Nav(cam, canvas, region, { change: hooks.change, say: hooks.say, moved: hooks.moved, glide() {}, asleep: () => !on, going: (p, dur) => region.head(p, dur), has: (p) => region.has(p), fetch: (p) => region.settle({ x: p[0], y: p[1], z: p[2] }, 500) });
  // A single click reads the house or the ground under it; a second one within the time of a double click flies there instead (nav.js).
  const ray = (x, y) => { const r = canvas.getBoundingClientRect(); return new T.Vector3((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2, .5).unproject(cam).sub(cam.position).normalize(); };
  const hit = (d, far = 6000) => { const o = cam.position; for (let t = 1; t < far; t += clamp(t * .003, .4, 3)) { const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t, c = region.cell(x, y); if (z < region.at(x, y)) return [x, y, z]; if (c && c.ground.built(x, y) && z < roof(c, x, y)) return [x, y, z]; } return null; };
  const roof = (c, x, y) => { const g = c.ground, k = g.tall?.[Math.floor((y - g.y) / 8) * 125 + Math.floor((x - g.x) / 8)]; return k === undefined ? 0 : k / 32 + 480; };
  let down = null, wait = 0; canvas.addEventListener("pointerdown", (e) => { clearTimeout(wait); down = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY, performance.now()] : null; });
  canvas.addEventListener("pointerup", (e) => { const a = down, t = performance.now(); down = null; if (!a || t - a[2] > 300 || Math.hypot(e.clientX - a[0], e.clientY - a[1]) > 6) return; if (t - (canvas.last || 0) < 380) { canvas.last = 0; return; } canvas.last = t; wait = setTimeout(() => { const h = hit(ray(a[0], a[1])); if (h && !inner) hooks.pick(...toLL(h[0], h[1])); }, 390); });

  // ---- outlines of lots, as a low glowing fence that follows the ground ----
  const lines = new Map(), fence = (rgb) => mat(/* glsl */`in vec3 position; out vec3 vR; out float vH; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vR = w.xyz - cameraPosition; vH = float(gl_VertexID & 1); gl_Position = project(vR); }`,
    /* glsl */`in vec3 vR; in float vH; uniform vec3 uTint; void main(){ outC = vec4(uTint, mix(.95, .12, pow(vH, .6))); }`, { uTint: { value: new T.Vector3(...rgb) } }, { transparent: true, depthWrite: false, side: T.DoubleSide });
  function outline(id, rings, rgb, high = 1.6) {
    lines.set(id, { ...lines.get(id), rings, rgb, high }); draw(id);
  }
  function draw(id) {
    const o = lines.get(id); if (o.mesh) { scene.remove(o.mesh); o.mesh.geometry.dispose(); o.mesh = null; } if (!o.rings.length) return; const P = [], ix = [];
    for (const ring of o.rings) { let first = true; const L = ring.map(([a, b]) => toXY(a, b)); for (let i = 1; i < L.length; i++) { const [x0, y0] = L[i - 1], [x1, y1] = L[i], m = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2)); for (let k = first ? 0 : 1; k <= m; k++) { const x = x0 + (x1 - x0) * k / m, y = y0 + (y1 - y0) * k / m, z = region.at(x, y), v = P.length / 3; P.push(x, y, z + .05, x, y, z + o.high); if (!first) ix.push(v - 2, v - 1, v, v, v - 1, v + 1); first = false; } } }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(P, 3)); g.setIndex(ix); g.computeBoundingSphere(); o.mesh = new T.Mesh(g, o.mat ||= fence(o.rgb)); o.mesh.renderOrder = 5; scene.add(o.mesh);
  }

  // ---- detail follows the frame rate ----
  const turf = new Turf(small); turfU.uLawn.value = 1; const tiers = [{ dpr: .75, tree: .6, turf: 0 }, { dpr: 1, tree: .8, turf: .6 }, { dpr: 1.25, tree: 1, turf: 1 }, { dpr: 2, tree: 1.3, turf: 1 }], set = Q.get("detail"); let tier = set === "low" ? 0 : set === "high" ? 3 : touch ? 1 : 2, auto = !set, size = "";
  const resize = () => { const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight, d = Math.min(devicePixelRatio || 1, tiers[tier].dpr), k = w + "x" + h + "@" + d; if (k === size) return; size = k; R.setPixelRatio(d); R.setSize(w, h, false); cam.aspect = w / h; cam.fov = nav.fov = w < h ? 74 : 62; cam.updateProjectionMatrix(); };
  let last = 0, frames = 0, acc = 0, slowN = 0, fastN = 0, simT = 40, seen = 0; const pf = {};
  function pace(dt, dtFix) {
    if (dtFix === undefined) { acc += dt; if (frames % 40 === 0) { const ms = pf.ms = acc / 40 * 1000; acc = 0; if (auto && frames > 80 && document.visibilityState === "visible") { slowN = ms > 27 ? slowN + 1 : 0; fastN = ms < 17.6 ? fastN + 1 : 0; if (slowN > 1 && tier > 0) { tier--; slowN = 0; fastN = -8; log("detail down", { tier, ms: +ms.toFixed(1) }); } else if (fastN > 5 && tier < (touch ? 2 : 3)) { tier++; fastN = -6; log("detail up", { tier, ms: +ms.toFixed(1) }); } } if (frames % 400 === 0) log("frame", { ms: +ms.toFixed(1), tier, calls: pf.calls, mtris: +(pf.tris / 1e6).toFixed(2), blocks: region.all.size }); } }
  }
  function frame(now, dtFix) {
    const dt = dtFix ?? Math.min(.1, (now - last) / 1000 || .016); last = now; simT += dt; U.uTime.value = simT; resize();
    if (inner) { nav.update(dt); inner.keep(nav.p); cam.position.copy(nav.p); cam.near = .08; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true); R.info.reset(); R.setRenderTarget(null); R.clear(); R.render(inner.scene, cam); frames++; pf.tris = R.info.render.triangles; pf.calls = R.info.render.calls; hooks.frame?.(); pace(dt, dtFix); if (now - seen > 400) { seen = now; hooks.view?.(); } return; }
    region.riders = nav.mode === "walk" ? [nav.p] : null; nav.update(dt); game?.update(simT, cam.position);
    if (region.update(cam.position, simT, tiers[tier].tree, now)) { sm2 = null; for (const id of lines.keys()) draw(id); } nearby(cam.position, tiers[tier].tree); const p = cam.position, clr = Math.max(.5, p.z - region.at(p.x, p.y)); cam.near = nav.mode === "walk" ? .2 : clamp(clr * .08, .3, 6); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true); sight.look(cam); ways.update(p.x, p.y); { const low = clr < 220 && !Q.has("plain"), known = edges.update(R, p.x, p.y, low); region.raise(p, known, dt); kerbs.update(R, p.x, p.y, low && !known); turf.update(R, p, cam, clr, p.z - clr, tiers[tier].turf, `${edges.n} ${region.looks} ${leaves}`); }
    R.info.reset(); const day = sun.z > .004; U.uShadowOn.value = day ? 1 : 0;
    if (day) {
      const e = cam.matrixWorld.elements, fx = -e[8], fy = -e[9], gz = region.at(p.x, p.y); if (clr < 160) shade(SM[0], p.x + fx * 55, p.y + fy * 55, gz + 6); else if (frames < 2 || SM[0].u.value.elements[15] !== 0) SM[0].u.value.set(0, 0, 0, 9, 0, 0, 0, 9, 0, 0, 0, 0, 0, 0, 0, 0);
      if (frames % 3 === 0 || dtFix) { const w = Math.min(800, 260 + clr), gx = p.x + fx * w * .9, gy = p.y + fy * w * .9; shade(SM[1], gx, gy, region.at(gx, gy)); } const k = [Math.round(p.x / 400), Math.round(p.y / 400)]; if (!sm2 || sm2[0] !== k[0] || sm2[1] !== k[1]) { sm2 = k; const x = k[0] * 400 + fx * 600, y = k[1] * 400 + fy * 600; shade(SM[2], x, y, region.at(x, y)); }
    }
    R.setRenderTarget(null); R.clear(); R.render(scene, cam); frames++; pf.tris = R.info.render.triangles; pf.calls = R.info.render.calls; hooks.frame?.();
    pace(dt, dtFix);
    if (now - seen > 400) { seen = now; hooks.view?.(); }
  }

  // ---- for the map ----
  const town = {
    index, region, nav, cam, R, scene, U, T, pf, frame, light, toXY, toLL, outline, hit, ray,
    covers: (lon, lat) => inside(index, lon, lat),
    // Stand where the map looked: `span` metres of ground from top to bottom of the window, seen from the south, or from straight above with a tilt of -1.5.
    look(lon, lat, span, dur = 0, tilt = 0) { town.out(); resize(); const [x, y] = toXY(lon, lat), d = clamp(span * (tilt ? .5 / Math.tan(cam.fov * RAD / 2) : .85), 70, 3500), pitch = tilt || -clamp(.42 + d / 4000, .42, 1), z = region.at(x, y); nav.mode = "fly"; nav.fly({ p: [x, y - Math.cos(pitch) * d, z - Math.sin(pitch) * d], yaw: 0, pitch }, dur); hooks.change(); },
    set({ lon, lat, z, yaw, pitch, walk }) { const [x, y] = toXY(lon, lat); if (within(x, y, z)) { town.go({ p: [x, y, z], yaw: yaw * RAD, pitch: pitch * RAD, walk }); return; } town.out(); nav.mode = "fly"; nav.fly({ p: [x, y, Math.max(z, region.at(x, y) + 1.5)], yaw: yaw * RAD, pitch: pitch * RAD }, 0); if (walk) { const s = nav.spot(x, y, z); if (s) { nav.mode = "walk"; nav.foot = s[2]; nav.p.set(s[0], s[1], s[2] + EYE); } } hooks.change(); },
    get() { const [lon, lat] = toLL(nav.p.x, nav.p.y); return { lon, lat, z: nav.p.z, yaw: ((nav.yaw / RAD) % 360 + 360) % 360, pitch: nav.pitch / RAD, walk: nav.mode === "walk" }; },
    // What the view is about, for going back to the map: the spot in the middle of the window, and how much ground it shows.
    focus() { if (inner) { const [lon, lat] = toLL(DOOR[0], DOOR[1] - 16); return { lon, lat, span: 150 }; } const d = nav.dir(), h = d.z < -.02 ? hit(d, 5000) : null, x = h ? h[0] : nav.p.x + Math.sin(nav.yaw) * 200, y = h ? h[1] : nav.p.y + Math.cos(nav.yaw) * 200, [lon, lat] = toLL(x, y); return { lon, lat, span: clamp(Math.hypot(x - nav.p.x, y - nav.p.y, (h ? h[2] : nav.p.z) - nav.p.z), 60, 6000) / .85 }; },
    // A step towards what the middle of the window shows, or back from it.
    nudge(s) { if (inner) { const d = nav.dir(), p = nav.p.clone().addScaledVector(d, s * 4); inner.keep(p); nav.mode = "fly"; nav.fly({ p: p.toArray(), yaw: nav.yaw, pitch: nav.pitch }, .35); hooks.change(); return; } const d = nav.dir(), k = s * clamp(nav.above() * .55, 6, 400), p = [nav.p.x + d.x * k, nav.p.y + d.y * k, Math.max(nav.p.z + d.z * k, region.at(nav.p.x + d.x * k, nav.p.y + d.y * k) + 3)]; if (nav.mode === "walk") nav.setMode("fly"); nav.fly({ p, yaw: nav.yaw, pitch: nav.pitch }, .35); },
    // Fly to an address: in front of the house, from the street where one is near.
    sight(lon, lat, heading, away, up, aim) { town.out(); const [x, y] = toXY(lon, lat), a = heading * RAD, px = x - Math.sin(a) * away, py = y - Math.cos(a) * away, z = Math.max(region.hill(x, y) + up, region.hill(px, py) + 3); nav.mode = "fly"; nav.fly({ p: [px, py, z], yaw: a, pitch: Math.atan2(region.hill(x, y) + aim - z, away) }, Math.min(3.2, 1 + nav.p.distanceTo(new T.Vector3(px, py, z)) / 1500)); hooks.change(); },
    visit(lon, lat, spot) { town.out(); const [x, y] = toXY(lon, lat), w = region.way(x, y, 0, 0, 90, 4.7); nav.visit({ x, y, stand: w && { x: w.x, y: w.y }, view: spot ? [170, 120] : null }, nav.mode === "walk" && !spot ? "walk" : "fly"); },
    // Where a spot on the ground shows in the window, a little above the roofs; null when it is behind you or far away.
    screen(lon, lat, up = 9) { if (inner) return null; const [x, y] = toXY(lon, lat); q.set(x, y, region.at(x, y) + up); const d = q.distanceTo(cam.position); if (d > 5000) return null; q.project(cam); return q.z < 1 && Math.abs(q.x) < 1.1 && Math.abs(q.y) < 1.1 ? { x: (q.x + 1) / 2 * canvas.clientWidth, y: (1 - q.y) / 2 * canvas.clientHeight, d } : null; },
    // Fill Michigan Stadium for a game, or empty it.
    get playing() { return !!game?.on; }, nearStadium: () => !inner && !!bowl.S && Math.hypot(nav.p.x - bowl.S.centre[0], nav.p.y - bowl.S.centre[1]) < 480 && nav.p.z < 520,
    async play(on = true) { try { game ||= on ? new (await import("./gameday.js")).Game(small) : null; } catch (e) { log("game failed", { e: String(e.stack || e).slice(0, 300) }); hooks.say("The game could not be started."); return; } game?.set(on, simT); if (on) log("game", { fans: game.fans }); hooks.view?.(); },
    // Into the reading room, at a given spot or inside its west end, and out again in front of its door.
    get indoors() { return !!inner; }, nearDoor: () => !inner && Math.hypot(nav.p.x - DOOR[0], nav.p.y - DOOR[1]) < 45 && nav.p.z < 300,
    async go(at) {
      try { reading ||= (await import("./reading-room.js")).readingRoom(R, ROOMS.z0); } catch (e) { log("room failed", { e: String(e.stack || e).slice(0, 300) }); hooks.say("The reading room could not be opened."); return; }
      if (nav.ride) nav.leave(true); const s = at || reading.start; inner = reading; inner.light(sun); nav.ground = inner.ground; nav.tween = null; nav.v.set(0, 0, 0); nav.p.set(...s.p); nav.yaw = s.yaw; nav.pitch = s.pitch; nav.foot = ROOMS.z0; nav.mode = s.walk === false ? "fly" : "walk"; if (nav.mode === "walk") { const f = nav.spot(s.p[0], s.p[1]); if (f) nav.p.set(f[0], f[1], f[2] + EYE); } log("room", { tris: 0 }); hooks.change();
    },
    out(stay) { if (!inner) return; inner = null; nav.ground = region; nav.mode = "fly"; nav.tween = null; nav.v.set(0, 0, 0); if (!stay) { sm2 = null; nav.p.set(DOOR[0], DOOR[1] + 42, region.hill(DOOR[0], DOOR[1] + 42) + 9); nav.yaw = Math.PI; nav.pitch = .06; } hooks.change(); },
    start() { on = true; last = performance.now(); R.setAnimationLoop((t) => { try { frame(t); } catch (e) { town.stop(); hooks.fail(e); } }); }, stop() { on = false; nav.keys.clear(); R.setAnimationLoop(null); },
  };
  const late = (name, f) => unpack(`${DATA}${name}.bin.gz?${index.tag}`).then((d) => region[f](d)).catch((e) => log(name + " failed", { e: String(e).slice(0, 200) }));
  const marks = fetch(`${DATA}landmarks.json?${index.tag}`).then((r) => r.json()).then((d) => { landmarks(d, small, (x, y) => region.at(x, y)); const h = floor(d), land = region.at.bind(region), foot = region.step.bind(region); region.at = (x, y) => h(x, y) ?? land(x, y); region.step = (x, y, z) => h(x, y) ?? foot(x, y, z); }).catch((e) => log("landmarks failed", { e: String(e.stack || e).slice(0, 300) }));
  const [x, y] = toXY(at.lon, at.lat), linework = Promise.all([late("roads", "setRoads"), ways.ready.then(() => Promise.all(ways.update(x, y))), ...edges.fetch(x, y)]);
  await region.settle({ x, y, z: 100 }, small ? 500 : 1100, (k) => hooks.step(.25 + .75 * k)); await linework; await marks; log("ready", { ms: Math.round(performance.now() - t0), blocks: region.all.size }); late("homes", "setHomes"); return town;
}
