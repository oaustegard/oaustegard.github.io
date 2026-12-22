import { N, L, W, R, D, BAULK, D_RADIUS, JAWS, GONE, rackHome, setup, newTable, placeWhite, PLACE } from "./engine.js";
import { potOptions, pocketWindow } from "./judge.js";
import { Batch, tally } from "./batch.js";
import { record, Player, paths, chains, segment } from "./playback.js";
import { Sound } from "./sound.js";
import { BREAKS, STUDY, PRO, aimAt } from "./breaks.js";

const $ = (s) => document.querySelector(s), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), log = window.relay;
const pct = (v, n = 1e9) => v === 0 ? "0%" : v < 0.0005 && n > 2000 ? "<0.1%" : v < 0.0995 ? (v * 100).toFixed(1) + "%" : Math.round(v * 100) + "%";
const POCKETS = ["bottom right", "middle right", "top right", "bottom left", "middle left", "top left"];
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const sound = new Sound(), player = new Player();

// ---- state
const own = { ...BREAKS.end.shot, v: 3.04, side: 0, vert: 0 };
const st = { pick: "end", mode: "ready", view: "tv", seed: 1 + Math.floor(Math.random() * 1e6), rec: null, t: 0, cueT: 0, live: {}, map: null };
const current = () => st.pick === "own" ? own : BREAKS[st.pick].shot;
const label = () => st.pick === "own" ? "Your break" : BREAKS[st.pick].name;
const skill = () => { const m = +$("#s-skill").value; return m ? { aim: PRO.aim * m, speed: PRO.speed * m, tip: PRO.tip * m } : undefined; };
const table = () => ({ skill: skill(), opp: +$("#s-opp").value, gap: +$("#s-gap").value });
const isDefault = () => $("#s-skill").value === "1" && $("#s-opp").value === "0.0005" && $("#s-gap").value === "0.00006";

// ---- graphics
const canvas = $("#table"); let scene = null, flat = null, batch = null, device = null;
async function start() {
  try {
    const ad = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
    if (ad) {
      device = await ad.requestDevice(); const { Scene } = await import("./scene.js"); scene = await Scene.create(device, canvas);
      log.log("webgpu", { vendor: ad.info?.vendor, arch: ad.info?.architecture, desc: ad.info?.description });
      device.addEventListener("uncapturederror", (e) => log.error("gpu", { m: String(e.error.message).slice(0, 400) }));
      device.lost.then((i) => { if (i.reason !== "destroyed") { log.error("device lost", { m: i.message }); say("The browser took the graphics card away. Reload the page to go on."); } });
    }
  } catch (e) { log.error("webgpu start", { m: String(e.message ?? e).slice(0, 600) }); scene = null; device = null; }
  if (!scene) { const { Flat } = await import("./flat.js"); flat = scene = new Flat(freshCanvas()); log.warn("no webgpu: 2D table, CPU breaks"); }
  batch = await Batch.create(device); if (batch.gpuError) log.error("engine", { m: batch.gpuError.slice(0, 400) });
  for (const b of document.querySelectorAll(".views button")) if (flat && b.dataset.view !== "top") b.hidden = true; if (flat) st.view = "top";
  ready(); lock(false); requestAnimationFrame(tick); document.documentElement.dataset.ready = "1";
  st.checking = batch.kind === "gpu"; const c = await batch.check([BREAKS.end.shot, BREAKS.third.shot], PRO); st.checking = false; if (c) log[c.ok ? "log" : "error"]("gpu against cpu", c);
}
// nothing can be pressed before there is a table to show it on
const lock = (v) => { for (const e of document.querySelectorAll("#breaks input, #play, #many, #draw, #hunt, .views button:not([data-view=next]), details select")) e.disabled = v; };
function freshCanvas() { const c = canvas.cloneNode(); canvas.replaceWith(c); listen(c); return c; }

// ---- cameras: a point looked at, a direction, a distance
const cam = { at: [L / 2, W / 2, 0], az: 0, el: 0.7, dist: 4, fov: 0.6 }, goal = { ...cam }; let snap = true, orbit = null, scale = Math.min(2, devicePixelRatio || 1);
const eyeOf = (c) => [c.at[0] - c.dist * Math.cos(c.el) * Math.cos(c.az), c.at[1] - c.dist * Math.cos(c.el) * Math.sin(c.az), c.at[2] + c.dist * Math.sin(c.el)];
const upOf = (c) => [Math.sin(c.el) * Math.cos(c.az), Math.sin(c.el) * Math.sin(c.az), Math.cos(c.el)];
const aspect = () => (scene.canvas.clientWidth || 1) / (scene.canvas.clientHeight || 1);
// the distance at which the whole table fits between the top edge and the camera buttons
function fit(c, o = 0.16) {
  const a = aspect(), th = Math.tan(c.fov / 2), z = [Math.cos(c.el) * Math.cos(c.az), Math.cos(c.el) * Math.sin(c.az), -Math.sin(c.el)], u = upOf(c), x = [z[1] * u[2] - z[2] * u[1], z[2] * u[0] - z[0] * u[2], z[0] * u[1] - z[1] * u[0]]; let d = 1;
  const h = scene.canvas.clientHeight || 600, top = 1 - 2 * 14 / h, low = 1 - 2 * 74 / h;
  for (const px of [-o, L + o]) for (const py of [-o, W + o]) { const q = [px - c.at[0], py - c.at[1], 0.04 - c.at[2]], dot = (v) => v[0] * q[0] + v[1] * q[1] + v[2] * q[2], v = dot(u) / th; d = Math.max(d, Math.abs(dot(x)) * 1.02 / (th * a) - dot(z), (v > 0 ? v / top : -v / low) - dot(z)); }
  return d;
}
function view(name) {
  const c = { at: [L / 2, W / 2, 0], az: 0, el: 0.66, dist: 4, fov: 0.6 }, tall = aspect() < 1.05, s = current();
  if (name === "top") { c.az = tall ? 0 : Math.PI / 2; c.el = 1.5706; c.fov = 0.42; if (tall) c.at[0] -= 0.12; else c.at[1] -= 0.09; c.dist = fit(c); }
  else if (name === "tv") { c.el = tall ? 0.80 : 0.60; c.fov = tall ? 0.72 : 0.55; c.at = [L * (tall ? 0.40 : 0.33), W / 2, 0]; c.dist = fit(c, 0.13); }
  else if (name === "white") { const w = st.rec && st.mode !== "ready" ? st.rec.shot : s; c.at = [BAULK + 0.8 * Math.cos(w.aim), w.y0 + 0.8 * Math.sin(w.aim), 0]; c.az = w.aim; c.el = 0.23; c.dist = 1.75; c.fov = tall ? 0.8 : 0.62; }
  else if (name === "next" && st.next) { const q = st.next; c.az = Math.atan2(q.gy - q.wy, q.gx - q.wx); c.at = [q.wx + 0.5 * Math.min(q.d, 1.5) * Math.cos(c.az), q.wy + 0.5 * Math.min(q.d, 1.5) * Math.sin(c.az), 0]; c.el = 0.25; c.dist = 0.5 * Math.min(q.d, 1.5) + 0.75; c.fov = tall ? 0.8 : 0.62; }
  return c;
}
function look(name, jump = false) {
  st.view = name; orbit = null; for (const b of document.querySelectorAll(".views button")) b.setAttribute("aria-pressed", String(b.dataset.view === name)); snap ||= jump || calm.matches; Object.assign(goal, view(name));
}
const near = (a, b, k) => a + (b - a) * k;
function moveCamera(dt, closeUp) {
  let g = orbit ?? view(st.view);
  if (closeUp > 0 && !calm.matches && st.view !== "top") {
    const [rx, ry] = rackHome(8), h = st.rec.shot, c = { at: [near(rackHome(st.rec.out.first || 8)[0], rx, 0.6), near(rackHome(st.rec.out.first || 8)[1], ry, 0.6), 0.02], az: h.aim + (h.y0 < W / 2 ? 0.62 : -0.62), el: 0.62, dist: aspect() < 1.05 ? 1.15 : 0.92, fov: 0.55 };
    const e = closeUp * closeUp * (3 - 2 * closeUp); g = { at: g.at.map((v, k) => near(v, c.at[k], e)), az: near(g.az, c.az, e), el: near(g.el, c.el, e), dist: Math.exp(near(Math.log(g.dist), Math.log(c.dist), e)), fov: near(g.fov, c.fov, e) };
  }
  const k = snap ? 1 : 1 - Math.exp(-dt * (closeUp > 0 ? 9 : 5)); snap = false;
  cam.at = cam.at.map((v, i) => near(v, g.at[i], k)); let da = g.az - cam.az; da -= 2 * Math.PI * Math.round(da / (2 * Math.PI)); cam.az += da * k; cam.el = near(cam.el, g.el, k); cam.dist = near(cam.dist, g.dist, k); cam.fov = near(cam.fov, g.fov, k);
}

// ---- playing one break
const IN = 0.0035, OUT = 0.006, RATE = () => clamp((st.rec.t1 - st.rec.t0) / 3.4, 1 / 2500, 1 / 300);   // the impact lasts about 3.4 s on screen
const slow = () => $("#s-slow").checked && !flat && Number.isFinite(st.rec?.t0);
function rateAt(t) {                                          // how fast the film runs at time t
  const r = st.rec; if (!slow()) return 1; const a = r.t0 - 0.0003, b = r.t1 + 0.0002;
  if (t < a - IN || t > b + OUT) return 1; const q = Math.log(RATE()); if (t < a) return Math.exp(q * (t - a + IN) / IN); if (t <= b) return Math.exp(q); return Math.exp(q * (1 - (t - b) / OUT));
}
function breakOff() {
  sound.wake(); stopRun(); scene.setResults?.(null, 0); scene.setBins(null); clearSay(); st.rec = record(current(), { ...table(), seed: ++st.seed });
  for (const d of st.rec.drops) { const J = [JAWS[2 * d.k], JAWS[2 * d.k + 1]], k = d.k % 3; d.hx = k === 1 ? L / 2 : (J[0][0] + J[1][0]) / 2 + (d.k % 3 ? 0.02 : -0.02); d.hy = k === 1 ? (d.k < 3 ? -0.05 : W + 0.05) : (J[0][1] + J[1][1]) / 2 + (d.k < 3 ? -0.02 : 0.02); }
  scene.setPaths(paths(st.rec)); st.t = 0; st.cueT = 0; st.ev = 0; st.next = null; st.mode = "cue"; st.close = 0; $("[data-view=next]").disabled = true; if (st.view === "next") look("tv");
  player.rest(st.rec.start ? setup(st.rec.shot, { seed: st.seed, gap: table().gap }) : st.rec.end); $("#own").inert = true; $("#play").textContent = "Skip to the end"; $("#play").classList.remove("go");
  log.log("break", { pick: st.pick, seed: st.seed, first: st.rec.out.first, p: st.rec.verdict.best, foul: st.rec.verdict.foul, slow: slow() });
}
function finish() {
  const r = st.rec, v = r.verdict, s = r.end; st.t = r.duration; st.mode = "over"; st.close = 0; scene.setGlow(new Float32Array(0)); hud(""); player.pose(r, r.duration);
  for (const d of r.drops) player.balls[d.i * 4 + 3] = 0; const lines = [...paths(r, { reds: false })]; const o = v.options[0];
  if (o) {
    const J = [JAWS[2 * o.pocket], JAWS[2 * o.pocket + 1]], px = (J[0][0] + J[1][0]) / 2, py = (J[0][1] + J[1][1]) / 2; st.next = { ...o, wx: s.x[0], wy: s.y[0], px, py };
    lines.length = 0; const c = [0.36, 0.80, 1.0]; dashes(lines, s.x[0], s.y[0], o.gx, o.gy, c); dashes(lines, s.x[o.red], s.y[o.red], px, py, c); ring(lines, o.gx, o.gy, R, c);
  }
  $("[data-view=next]").disabled = !o || !!flat; scene.setPaths(new Float32Array(lines));
  const reds = r.drops.filter(d => d.i > 0 && d.i < 16).length, where = place(s.x[0], s.y[0]); let m;
  if (v.foul) m = s.st[0] === GONE ? "<b>In-off.</b> The white went down, so the opponent has it in hand." : r.out.first < 1 ? "<b>Foul.</b> The white missed everything." : `<b>Foul.</b>`;
  else if (!o || v.best < 0.02) m = `<b>Safe.</b> The white stops ${where} and there is no red to go for.`;
  else m = `The white stops ${where}. The best pot left is a red to the ${POCKETS[o.pocket]} pocket, ${Math.round(o.d * 100)} cm away: <b>${pct(v.best)}</b> for the opponent.`;
  if (reds) m += ` ${reds === 1 ? "A red" : reds + " reds"} went in.`; say(m); ready(true);
}
const place = (x, y) => { const c = x < 0.09 ? "on the baulk cushion" : x < BAULK ? "in baulk" : x > L - 0.09 ? "on the top cushion" : y < 0.09 || y > W - 0.09 ? "on a side cushion" : x < L / 2 ? "short of baulk" : "among the reds"; return c; };
function dashes(out, x0, y0, x1, y1, c, w = 0.0024) { const d = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(d / 0.05)); for (let k = 0; k < n; k++) { const a = k / n, b = (k + 0.55) / n; out.push(...segment(x0 + (x1 - x0) * a, y0 + (y1 - y0) * a, x0 + (x1 - x0) * b, y0 + (y1 - y0) * b, w, c, 0.95)); } }
function ring(out, x, y, r, c, w = 0.0018) { for (let k = 0; k < 28; k++) { const a = k / 28 * 2 * Math.PI, b = (k + 1) / 28 * 2 * Math.PI; out.push(...segment(x + r * Math.cos(a), y + r * Math.sin(a), x + r * Math.cos(b), y + r * Math.sin(b), w, c, 0.9)); } }

function ready(after = false) {                                // the rack is set, or the last break is still on the table
  $("#own").inert = false; $("#play").textContent = "Break off"; $("#play").classList.add("go"); if (after) return;
  st.mode = "ready"; noNext(); hud("");
  const s = setup(current(), { seed: st.seed, gap: 6e-5 }); player.rest(s); scene.setResults?.(null, 0); scene.setBins(null); scene.setGlow(new Float32Array(0)); preview(); look(st.view);
}
const noNext = () => { st.next = null; $("[data-view=next]").disabled = true; if (st.view === "next") st.view = "tv"; };
let previewDue = false;
function preview() {
  const s = current(), lines = []; if (st.mode !== "ready") return;
  if (st.pick === "own") { const r = record(s, { seed: 1, gap: 6e-5 }), all = paths(r, { reds: false }); for (let i = 0; i < all.length; i += 12) { all[i + 7] = 0; all[i + 11] = 0.5; } lines.push(...all); }
  const f = firstTouch(s); lines.push(...segment(BAULK, s.y0, f.x, f.y, 0.0026, [1, 0.97, 0.86], 0.95)); if (f.hit) ring(lines, f.x, f.y, R, [1, 0.97, 0.86]);
  scene.setPaths(new Float32Array(lines));
}
function firstTouch(s) {                                       // where the white is when it first meets a ball, going straight
  const t = setup(s, { seed: 1 }), c = Math.cos(s.aim), n = Math.sin(s.aim); let best = 9, hit = 0;
  for (let i = 1; i < N; i++) { const dx = t.x[i] - BAULK, dy = t.y[i] - s.y0, b = dx * c + dy * n, q = b * b - dx * dx - dy * dy + D * D; if (b > 0 && q > 0 && b - Math.sqrt(q) < best) { best = b - Math.sqrt(q); hit = i; } }
  if (!hit) best = Math.min(c > 0 ? (L - R - BAULK) / c : 9, n > 0 ? (W - R - s.y0) / n : n < 0 ? (R - s.y0) / n : 9); return { x: BAULK + best * c, y: s.y0 + best * n, hit };
}
const cuePose = (s, back) => { const e = 0.055, c = Math.cos(s.aim), n = Math.sin(s.aim), d = R + 0.004 + back; return { tip: [BAULK - c * d + n * s.side * R, s.y0 - n * d - c * s.side * R, R + s.vert * R + d * Math.sin(e)], dir: [c * Math.cos(e), n * Math.cos(e), -Math.sin(e)] }; };

// ---- each frame
let last = 0, drawn = 0, frameMs = 0, slowFrames = 0, frames = 0, sumMs = 0;
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; let close = 0; const s = current();
  if (st.mode === "cue") {
    st.cueT += dt; const t = st.cueT, back = t < 0.55 ? 0.13 * Math.sin(t / 0.55 * Math.PI / 2) ** 2 : 0.13 * (1 - ((t - 0.55) / 0.12) ** 2); scene.cue = cuePose(st.rec.shot, Math.max(0, back));
    if (t >= 0.67) { st.mode = "play"; sound.play("cue", 0.7); }
  } else if (st.mode === "play") {
    const r = st.rec; let left = dt; const t0 = st.t;
    for (let k = 0; k < 400 && left > 0; k++) { const q = rateAt(st.t), h = Math.min(left, 0.0004 / q, 0.02); st.t += h * q; left -= h; }
    const q = rateAt(st.t); while (st.ev < r.sounds.length && r.sounds[st.ev].t <= st.t) { const e = r.sounds[st.ev++], g = e.kind === "ball" ? 0.05 + (e.v / 3.2) ** 1.3 : e.kind === "cushion" ? 0.1 + e.v / 3 : 0.9; if (e.t > t0 - 0.02) sound.play(e.kind, g, q < 0.05 ? 0.55 : 1); }
    player.pose(r, st.t); if (slow()) { const a = r.t0 - 0.35, b = r.t1 + 0.05; close = st.t < a || st.t > b + 0.5 ? 0 : st.t < r.t0 - 0.01 ? (st.t - a) / (0.34) : st.t < b ? 1 : 1 - (st.t - b) / 0.5; }
    if (q < 0.1 && st.t > r.t0 - 0.002) { const c = chains(r, st.t, player.balls); scene.setGlow(c.lines); const ms = Math.max(0, (st.t - r.t0) * 1000); hud(`<b>${(Math.round(1 / q / 10) * 10).toLocaleString("en")}× slower</b> · ${ms.toFixed(2)} ms after impact${c.force > 5 ? ` · largest force now ${force(c.force)}` : ""}`); } else { scene.setGlow(new Float32Array(0)); hud(""); }
    if (scene.cue) { const e = Math.min(1, st.t / 0.5); scene.cue = e < 1 ? cuePose(r.shot, 0.02 + 0.5 * e * e) : null; }
    if (st.t >= r.duration) finish();
  } else scene.cue = st.mode === "ready" && !flat ? cuePose(s, 0.012) : null;
  scene.pathTime = st.mode === "play" || st.mode === "cue" ? st.t : 1e9;
  moveCamera(dt, close); // while breaks are being simulated, drawing gets at most a third of a slow GPU's time
  if (!(st.run || st.checking) || now - drawn > (frameMs > 60 ? 3 * frameMs : 45)) {
    drawn = now; scene.resize(scale);
    if (!st.hold) { scene.draw({ eye: eyeOf(cam), at: cam.at, fov: cam.fov, up: upOf(cam), az: cam.az }, player.balls, player.rot, now / 1000); const t = performance.now(); scene.device?.queue.onSubmittedWorkDone().then(() => { frameMs = performance.now() - t; }, () => {}); }
    tag();
  }
  // give up sharpness before giving up frames
  frames++; sumMs += dt * 1000; if (frames === 40) { const ms = sumMs / 40; if (ms > 27 && !st.run && scale > 0.75) scale = Math.max(0.75, scale * 0.82); if (++slowFrames % 25 === 1) log.log("frame", { ms: +ms.toFixed(1), scale: +scale.toFixed(2), w: scene.canvas.width, h: scene.canvas.height }); frames = 0; sumMs = 0; }
  requestAnimationFrame(tick);
}
const force = (n) => n >= 950 ? (n / 1000).toFixed(1) + " kN" : Math.round(n / 10) * 10 + " N";
let hudText = ""; const hud = (h) => { if (h !== hudText) { hudText = h; $("#hud").innerHTML = h; } };
const say = (h) => { $("#say").innerHTML = h; }, clearSay = () => say("");
function tag() {                                              // the opponent's chance, written beside the red
  const el = $("#tag"), q = st.mode === "over" ? st.next : null; if (!q || q.p < 0.02) { el.hidden = true; return; }
  const p = scene.place?.([q.px * 0.35 + st.rec.end.x[q.red] * 0.65, q.py * 0.35 + st.rec.end.y[q.red] * 0.65, 0.05]); if (!p) { el.hidden = true; return; }
  el.hidden = false; el.textContent = pct(q.p); const w = scene.canvas.clientWidth, h = scene.canvas.clientHeight; el.style.transform = `translate(${clamp(p[0] + 12, 4, w - 60)}px, ${clamp(p[1] - 12, 4, h - 80)}px)`;
}

// ---- thousands of breaks
let ctl = null; const stopRun = () => { ctl?.abort(); ctl = null; };
async function job(name, button, work) {                       // one long computation at a time; its button turns into Stop
  if (st.run === name) { stopRun(); return; } stopRun(); const c = ctl = new AbortController(); await st.idle; if (c.signal.aborted) return; const was = button.textContent; let done; st.idle = new Promise(r => { done = r; }); st.run = name; button.textContent = "Stop"; $("#bar").classList.add("on");
  try { await work(c.signal); } catch (e) { if (e.name !== "AbortError") { log.error(name, { m: String(e.message ?? e).slice(0, 400) }); say("That went wrong: " + (e.message ?? e)); } }
  finally { button.textContent = was; st.run = null; hud(""); $("#bar").classList.remove("on"); $("#bar").value = 0; done(); }
}
const many = () => job("many", $("#many"), async (signal) => {
  sound.wake(); if (st.mode === "play" || st.mode === "cue") ready(); st.mode = "cloud"; noNext(); const key = st.pick, s = { ...current() }, n = 2000, name = label(); clearSay();
  const show = newTable(); show.st.fill(GONE); const base = setup(s, {}); for (let i = 16; i < N; i++) { show.x[i] = base.x[i]; show.y[i] = base.y[i]; show.st[i] = 0; } player.rest(show); scene.setPaths(new Float32Array(0)); scene.setBins(null); scene.setGlow(new Float32Array(0));
  $("#own").inert = false; look(flat || aspect() > 1.05 ? "top" : "top");
  const r = await batch.run({ shots: [s], reps: n, seed: 1 + Math.floor(Math.random() * 1e8), ...table(), bins: true, signal, onBuffer: (b, k) => scene.setResults(b, k), onPart: (d) => scene.setResults(d, n), onProgress: (p) => { if (signal.aborted) return; $("#bar").value = p.finished / p.count; hud(`${p.finished.toLocaleString("en")} breaks`); } });
  scene.setBins(r.bins, 420 / n); if (batch.kind === "cpu") scene.setResults(r.data, n); const t = tally(r); if (signal.aborted) return; st.live[key] = { ...t, live: true }; score(); hud("");
  const worst = t.pot > 0.25 ? "often" : t.pot > 0.08 ? "sometimes" : "rarely";
  say(`<b>${name}, ${n.toLocaleString("en")} times</b> in ${r.seconds.toFixed(1)} s. Each dot is where the white stopped: cream if it left nothing, orange to red if it left a pot. It ${worst} leaves one: <b>${pct(t.pot)}</b> on average. The red haze is where the reds end up.`);
  log.log("many", { key, kind: batch.kind, n, seconds: +r.seconds.toFixed(2), foul: t.foul, pot: t.pot, loose: t.loose, iters: r.iterations });
});

function score() {
  const rows = [["end", BREAKS.end.name], ["third", BREAKS.third.name]]; if (st.live.own) rows.push(["own", "Your break"]); const body = $("#score tbody"); body.replaceChildren(); let study = false, live = false;
  for (const [k, name] of rows) {
    const r = st.live[k] ?? STUDY?.[k]; if (!r) continue; if (r.live) live = true; else study = true; const tr = document.createElement("tr"), th = document.createElement("th"); th.scope = "row"; th.append(name, Object.assign(document.createElement("small"), { textContent: ` ${r.n.toLocaleString("en")} breaks`, className: "dim" })); tr.append(th);
    for (const v of [pct(r.foul, r.n), r.foul < 1 ? pct(r.pot, r.n) : "–", r.loose.toFixed(1)]) tr.append(Object.assign(document.createElement("td"), { textContent: v })); body.append(tr);
  }
  $("#score-note").textContent = (study ? "The 100,000-break rows were run in advance with the best shot a search found for each. " : "") + (live ? "Rows with 2,000 breaks are the ones you just ran." : "Press “Play it 2,000 times” to check them yourself.");
}

// ---- the two breaks against cueing error, from the study
const HUE = { end: "#338ced", third: "#e76624" }, REAL = 0.2;       // 20%: Collingwood 2022, section 4.5.1
function curve() {
  const c = STUDY?.curve; if (!c) return; $("#curve").hidden = false;
  const VW = 380, VH = 230, l = 34, r = 72, t = 12, b = 40, top = Math.ceil(Math.max(...c.third, ...c.end) * 10) / 10, X = (m) => l + (VW - l - r) * m / c.error.at(-1), Y = (v) => VH - b - (VH - b - t) * v / top;
  const text = (x, y, s, o = "") => `<text x="${x}" y="${y}" ${o}>${s}</text>`, name = { end: BREAKS.end.name, third: BREAKS.third.name }, word = (m) => m === 0 ? "none" : m === 1 ? "professional" : `${m === 0.5 ? "½" : m}×`; let g = "";
  for (let v = 0; v <= top + 1e-9; v += 0.1) g += `<path d="M${l} ${Y(v)}H${VW - r}" stroke="#2b303d"/>` + text(l - 7, Y(v) + 4, Math.round(v * 100) + "%", 'text-anchor="end" fill="#aaa796"');
  for (const m of [0, 1, 2, 3, 4]) g += text(X(m), VH - b + 17, word(m), 'text-anchor="middle" fill="#aaa796"'); g += text((l + VW - r) / 2, VH - 4, "Cueing error", 'text-anchor="middle" fill="#aaa796"');
  g += `<path d="M${l} ${Y(REAL)}H${VW - r}" stroke="#f3eddf" stroke-opacity=".7" stroke-dasharray="4 4"/>` + text(VW - r + 7, Y(REAL) - 2, "real frames", 'fill="#f3eddf"') + text(VW - r + 7, Y(REAL) + 12, "20%", 'fill="#f3eddf"');
  for (const k of ["end", "third"]) { g += `<polyline points="${c.error.map((m, i) => `${X(m)},${Y(c[k][i])}`).join(" ")}" fill="none" stroke="${HUE[k]}" stroke-width="2" stroke-linejoin="round"/>` + c.error.map((m, i) => `<circle cx="${X(m)}" cy="${Y(c[k][i])}" r="4" fill="${HUE[k]}" stroke="#10131b" stroke-width="2"/>`).join(""); let y = Y(c[k].at(-1)) + 4; if (k === "end" && Math.abs(y - Y(REAL)) < 24) y = Y(REAL) + (y > Y(REAL) ? 30 : -20); g += text(VW - r + 7, y, name[k], 'fill="#f3eddf" font-weight="600"'); }
  $("#curve-plot").innerHTML = `<svg viewBox="0 0 ${VW} ${VH}" role="img" aria-label="${name.third} leaves the opponent more than ${name.end.toLowerCase()} at every level of cueing error"><g>${g}</g><path id="curve-x" stroke="#f3eddf" stroke-opacity=".4" d=""/></svg><div class="bubble" hidden></div>`;
  const svg = $("#curve-plot svg"), tip = $("#curve-plot .bubble"), show = (e) => { const q = svg.getBoundingClientRect(), x = (e.clientX - q.left) / q.width * VW; let i = 0; c.error.forEach((m, j) => { if (Math.abs(X(m) - x) < Math.abs(X(c.error[i]) - x)) i = j; }); const m = c.error[i]; $("#curve-x").setAttribute("d", `M${X(m)} ${t}V${VH - b}`); tip.hidden = false; tip.innerHTML = `Error: <b>${word(m)}</b><br>${name.third} <b>${pct(c.third[i], c.n)}</b><br>${name.end} <b>${pct(c.end[i], c.n)}</b>`; const left = X(m) / VW < 0.5; tip.style.left = left ? (X(m) + 10) / VW * 100 + "%" : "auto"; tip.style.right = left ? "auto" : (1 - (X(m) - 10) / VW) * 100 + "%"; tip.style.top = "4px"; };
  svg.addEventListener("pointermove", show); svg.addEventListener("pointerdown", show); svg.addEventListener("pointerleave", () => { tip.hidden = true; $("#curve-x").setAttribute("d", ""); });
  $("#curve-table").innerHTML = `<thead><tr><th scope="col">Cueing error</th><th scope="col">${name.end}</th><th scope="col">${name.third}</th></tr></thead><tbody>${c.error.map((m, i) => `<tr><th scope="row">${word(m)}</th><td>${pct(c.end[i], c.n)}</td><td>${pct(c.third[i], c.n)}</td></tr>`).join("")}</tbody>`;
}

// ---- the pack from above, with what the best break off each side red leaves
function ladder() {
  const rows = STUDY?.reds; if (!rows) return; $("#ladder").hidden = false; const RB = 13, DX = 28, DY = 26, CX = 74, X0 = 156, S = 122 / Math.max(...rows.map(r => r.pot)); let g = "";
  rows.forEach((q, i) => {                                       // back row first
    const n = 5 - i, y = 16 + i * DY, x = (k) => CX + (k - (n - 1) / 2) * DX; let row = `<rect class="hit" x="2" y="${y - DY / 2 + 1}" width="376" height="${DY - 2}" rx="6" fill="transparent"/>`;
    for (let k = 0; k < n; k++) row += `<circle cx="${x(k)}" cy="${y}" r="${RB}" fill="#c8202b" opacity="${k === n - 1 ? 1 : 0.32}"/>`;
    row += `<path d="M${x(n - 1) + RB + 4} ${y}H${X0 - 4}" stroke="#4a5061" stroke-dasharray="2 3"/><path d="M${X0} ${y - 7}h${q.pot * S - 4}a4 4 0 0 1 4 4v6a4 4 0 0 1 -4 4h${4 - q.pot * S}z" fill="#338ced"/><text x="${X0 + q.pot * S + 8}" y="${y + 4}" fill="#f3eddf"><tspan font-weight="650">${pct(q.pot, q.n)}</tspan><tspan fill="#aaa796"> ${q.name}</tspan></text>`;
    g += `<g class="rung" data-i="${i}" tabindex="0" role="button" aria-label="${q.name}: ${pct(q.pot, q.n)}. Load this break.">${row}</g>`;
  });
  $("#ladder-plot").innerHTML = `<svg viewBox="0 0 380 ${16 + 4 * DY + 46}">${g}<circle cx="${CX}" cy="${16 + 5 * DY + 2}" r="${RB}" fill="#e8909c" opacity=".55"/></svg>`;
  const load = (e) => { const q = rows[e.target.closest(".rung")?.dataset.i]; if (!q || !scene) return; Object.assign(own, q.shot); delete st.live.own; score(); choose("own"); $("#breaks").scrollIntoView({ block: "nearest", behavior: calm.matches ? "auto" : "smooth" }); };
  $("#ladder-plot").addEventListener("click", load); $("#ladder-plot").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); load(e); } });
}

// ---- the map: contact across, speed up
const MW = 48, MH = 30, V0 = 1.9, V1 = 5.1, RAMP = [[25, 29, 39], [35, 55, 98], [42, 90, 160], [86, 140, 206], [158, 197, 235], [232, 242, 251]];
const ramp = (t) => { const x = clamp(t, 0, 1) * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(x)); return RAMP[i].map((v, k) => v + (RAMP[i + 1][k] - v) * (x - i)); };
const mapRed = () => st.pick === "third" ? 4 : st.pick === "end" ? 11 : nearestRed(own);
const offOf = (s, red) => { const [rx, ry] = rackHome(red), dx = rx - BAULK, dy = ry - s.y0; return Math.sin(Math.atan2(dy, dx) - s.aim) * Math.hypot(dx, dy) / D; };
function nearestRed(s) { const h = firstTouch(s).hit; return h >= 1 && h <= 15 ? h : 11; }
const cellShot = (m, i, j) => { const off = (i + 0.5) / MW * m.sign, v = V0 + (V1 - V0) * (MH - 0.5 - j) / MH; return { ...m.base, aim: aimAt(m.base.y0, m.red, off), v }; };
const draw = () => job("map", $("#draw"), async (signal) => {
  const s = { ...current() }, red = mapRed(), m = { base: s, red, sign: offOf(s, red) < 0 ? -1 : 1, sum: new Float32Array(MW * MH), n: 0, name: label(), key: st.pick }; st.map = m; $("#plot").hidden = $("#map-key").hidden = false; $("#map").getContext("2d").clearRect(0, 0, MW, MH); $("#map-now").hidden = true; mapText();
  const shots = []; for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) shots.push(cellShot(m, i, j)); const passes = 6, reps = 4, opt = table(), t0 = performance.now();
  for (let p = 0; p < passes; p++) {
    const r = await batch.run({ shots, reps, seed: 1 + p * 1000, ...opt, signal, onProgress: (q) => { $("#bar").value = (p + q.finished / q.count) / passes; } });
    for (let c = 0; c < MW * MH; c++) for (let k = 0; k < reps; k++) { const o = (c * reps + k) * 8, q = r.data[o + 2]; m.sum[c] += q < 0 || r.data[o] > BAULK ? 1 : q; } m.n += reps; paintMap();
  }
  log.log("map", { red, n: m.n * MW * MH, seconds: +((performance.now() - t0) / 1000).toFixed(1), kind: batch.kind });
});
function mapText() {
  const m = st.map; $("#map-say").textContent = m ? `${m.name}: the same cueing place and spin, with every contact and speed. A break goes wrong when it is a foul, when the white fails to get back to baulk, or when the opponent pots. Dark is good. Press a spot to load it as your own.` : "Every contact on the red against every speed, about 35,000 breaks. A break goes wrong when it is a foul, when the white fails to get back to baulk, or when the opponent pots.";
  if (!m) return; $("#map-x").replaceChildren(...["full", "¾", "½", "¼", "edge"].map(t => Object.assign(document.createElement("span"), { textContent: t }))); $("#map-y").replaceChildren(...["5 m/s", "4", "3", "2"].map(t => Object.assign(document.createElement("span"), { textContent: t })));
}
function paintMap() {
  const m = st.map, c = $("#map").getContext("2d"), im = c.createImageData(MW, MH); for (let k = 0; k < MW * MH; k++) { const [r, g, b] = ramp(m.sum[k] / m.n); im.data.set([r, g, b, 255], k * 4); } c.putImageData(im, 0, 0);
  $("#map-key i").style.background = `linear-gradient(90deg, ${RAMP.map(a => `rgb(${a})`).join(",")})`; markMap();
}
function markMap() {
  const m = st.map, el = $("#map-now"); if (!m?.n) return; const s = current(), off = offOf(s, m.red) * m.sign, x = off, y = 1 - (s.v - V0) / (V1 - V0), same = Math.abs(s.y0 - m.base.y0) < 1e-6 && s.side === m.base.side && s.vert === m.base.vert; el.hidden = !(same && x >= 0 && x <= 1 && y >= 0 && y <= 1); el.style.left = x * 100 + "%"; el.style.top = y * 100 + "%";
}
const cellAt = (e) => { const b = $("#map").getBoundingClientRect(); return [clamp(Math.floor((e.clientX - b.left) / b.width * MW), 0, MW - 1), clamp(Math.floor((e.clientY - b.top) / b.height * MH), 0, MH - 1)]; };
$("#map").addEventListener("pointermove", (e) => { const m = st.map, t = $("#map-tip"); if (!m?.n) return; const [i, j] = cellAt(e), s = cellShot(m, i, j); t.hidden = false; t.innerHTML = `Goes wrong <b>${Math.round(m.sum[j * MW + i] / m.n * 100)}%</b> of the time<br>${contact(Math.abs(offOf(s, m.red)))}, ${s.v.toFixed(1)} m/s`; t.style.left = i / MW < 0.5 ? (i + 1.5) / MW * 100 + "%" : "auto"; t.style.right = i / MW < 0.5 ? "auto" : (1 - (i - 0.5) / MW) * 100 + "%"; t.style.top = clamp(j / MH * 100, 0, 75) + "%"; });
$("#map").addEventListener("pointerleave", () => { $("#map-tip").hidden = true; });
$("#map").addEventListener("click", (e) => { const m = st.map; if (!m?.n) return; const [i, j] = cellAt(e); Object.assign(own, cellShot(m, i, j)); delete st.live.own; score(); choose("own"); markMap(); });
const contact = (o) => o < 0.06 ? "dead full" : o > 0.985 ? "misses the red" : `${Math.round((1 - o) * 100)}% of the ball`;

// ---- the search: cross-entropy over five numbers
const hunt = () => job("hunt", $("#hunt"), async (signal) => {
  sound.wake(); if (st.mode === "play" || st.mode === "cue") ready(); st.mode = "cloud"; noNext(); clearSay(); scene.setResults(null, 0); scene.setBins(null); player.rest(setup({ ...current(), v: 0 }, {})); player.balls[3] = 0; look("top");
  // place on the baulk line between yellow and green, where the aim line crosses the middle row of the pack, speed, side, top or back
  const lo = [-0.235, -0.17, 2.2, -0.5, -0.5], hi = [0.235, 0.17, 4.6, 0.5, 0.5], px = rackHome(5)[0], gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()), GEN = 14, POP = 256, REP = 10, opt = table(), t0 = performance.now(); let mu, sd, elite = [], total = 0;
  const mk = (p) => { const dy = placeWhite(p[0]); return { y0: W / 2 + dy, aim: Math.atan2(p[1] - dy, px - BAULK), v: p[2], side: p[3], vert: p[4] }; }, cost = (r, i, reps) => { let c = 0; for (let k = 0; k < reps; k++) { const o = (i * reps + k) * 8, q = r.data[o + 2]; c += q < 0 || r.data[o] > BAULK ? 1 : q; } return c / reps; };
  for (let g = 0; g < GEN; g++) {
    const pop = Array.from({ length: g ? POP : POP * 4 }, () => lo.map((l, k) => g ? clamp(mu[k] + sd[k] * gauss(), l, hi[k]) : l + (hi[k] - l) * Math.random())); if (g) elite.slice(0, 6).forEach((e, i) => { pop[i] = e.p; });
    const r = await batch.run({ shots: pop.map(mk), reps: REP, seed: 1 + g * 1000, ...opt, signal, onProgress: (q) => { $("#bar").value = (g + q.finished / q.count) / (GEN + 1); } }); total += r.count;
    const sc = pop.map((p, i) => ({ p, c: cost(r, i, REP) })).sort((a, b) => a.c - b.c);
    // the first round keeps the neighbourhood of its best break, so that two good but different breaks are not averaged into a bad one
    if (g) elite = sc.slice(0, 26); else { const b = sc[0].p; elite = sc.slice(0, 120).sort((a, z) => dist(a.p, b) - dist(z.p, b)).slice(0, 40); elite.sort((a, z) => a.c - z.c); }
    const m = lo.map((_, k) => elite.reduce((a, e) => a + e.p[k], 0) / elite.length), s = lo.map((_, k) => Math.sqrt(elite.reduce((a, e) => a + (e.p[k] - m[k]) ** 2, 0) / elite.length) + 0.003 * (hi[k] - lo[k])); sd = g ? s.map((x, k) => 0.7 * x + 0.3 * sd[k]) : s; mu = m;
    const lines = []; for (const e of elite.slice(0, 40)) { const q = mk(e.p), f = firstTouch(q); lines.push(...segment(BAULK, q.y0, f.x, f.y, 0.0016, [1, 0.97, 0.86], 0.35)); } scene.setPaths(new Float32Array(lines));
    $("#hunt-say").innerHTML = `Round ${g + 1} of ${GEN}, ${total.toLocaleString("en")} breaks. The best so far goes wrong about <b>${pct(Math.max(0.001, elite[0].c))}</b> of the time.`;
  }
  const last = [mu, ...elite.slice(0, 7).map(e => e.p)], r = await batch.run({ shots: last.map(mk), reps: 400, seed: 700001, ...opt, signal }); let b = 0; last.forEach((_, i) => { if (cost(r, i, 400) < cost(r, b, 400)) b = i; });
  const again = await batch.run({ shots: [mk(last[b])], reps: 2000, seed: 900001, ...opt, signal }), t = tally(again); Object.assign(own, mk(last[b])); st.live.own = { ...t, live: true }; score(); choose("own");
  const red = firstTouch(own).hit; $("#hunt-say").innerHTML = `Found after ${(total + last.length * 400).toLocaleString("en")} breaks in ${Math.round((performance.now() - t0) / 1000)} s: first contact on ${nameRed(red)}, ${own.v.toFixed(2)} m/s. Played 2,000 fresh times, it goes wrong <b>${pct(t.wrong)}</b> of the time. It is loaded as “Your own”.`;
  log.log("hunt", { seconds: +((performance.now() - t0) / 1000).toFixed(1), red, ...own, ...t, kind: batch.kind });
});
const dist = (a, b) => ((a[0] - b[0]) / 0.27) ** 2 + ((a[1] - b[1]) / 0.05) ** 2 + ((a[2] - b[2]) / 1.2) ** 2 + ((a[3] - b[3]) / 0.5) ** 2 + ((a[4] - b[4]) / 0.5) ** 2;
const nameRed = (i) => i < 1 || i > 15 ? "no red" : i === 11 || i === 15 ? "the end red" : i === 7 || i === 10 ? "the fourth red" : i === 4 || i === 6 ? "the third red" : i === 2 || i === 3 ? "the second red" : i === 1 ? "the front red" : "a red inside the pack";

// ---- controls
function choose(k) {
  st.pick = k; for (const r of document.querySelectorAll("#breaks input")) r.checked = r.value === k; $("#own").hidden = k !== "own"; if (k === "own") sliders(); if (st.run === "many") stopRun(); if (st.mode !== "ready" || k) { clearSay(); ready(); } markMap(); canvasMode();
}
const canvasMode = () => scene?.canvas.classList.toggle("aim", st.pick === "own" && st.mode === "ready");
function radios() {
  const f = $("#breaks"); for (const [k, b] of [...Object.entries(BREAKS), ["own", { name: "Your own", by: "", text: "Aim it, cue it and see what happens." }]]) {
    const l = document.createElement("label"); l.className = "pick"; const i = Object.assign(document.createElement("input"), { type: "radio", name: "break", value: k, checked: k === st.pick }), n = document.createElement("span"); n.append(Object.assign(document.createElement("b"), { textContent: b.name })); if (b.by) n.append(Object.assign(document.createElement("span"), { textContent: ", " + b.by, className: "dim" }));
    l.append(i, n, Object.assign(document.createElement("small"), { textContent: b.text })); i.addEventListener("change", () => choose(k)); f.append(l);
  }
}
const spin = (v, a, b) => Math.abs(v) < 0.015 ? "none" : `${Math.round(Math.abs(v) * 100)}% ${v > 0 ? a : b}`;
const aimY = (s) => s.y0 - W / 2 + Math.tan(s.aim) * (rackHome(5)[0] - BAULK);
function sliders() {
  $("#i-v").value = own.v; $("#i-off").value = -aimY(own); $("#i-side").value = own.side; $("#i-vert").value = own.vert; $("#i-y").value = -(own.y0 - W / 2); outs();
}
function outs() {
  const f = firstTouch(own); $("#o-v").value = own.v.toFixed(2) + " m/s"; $("#o-off").value = f.hit >= 1 && f.hit <= 15 ? `${nameRed(f.hit).replace("the ", "")}, ${contact(Math.abs(offOf(own, f.hit)))}` : f.hit ? "a colour first: foul" : "misses the pack"; $("#o-side").value = spin(own.side, "right", "left"); $("#o-vert").value = spin(own.vert, "top", "back");
  const y = Math.round((own.y0 - W / 2) * 100); $("#o-y").value = `${Math.abs(y)} cm to the ${y < 0 ? "yellow" : "green"} side`;
}
function edited() { if (st.run === "many") stopRun(); outs(); if (st.mode !== "ready") { clearSay(); ready(); canvasMode(); } delete st.live.own; score(); markMap(); if (!previewDue) { previewDue = true; requestAnimationFrame(() => { previewDue = false; if (st.mode === "ready") { const s = setup(own, {}); player.rest(s); preview(); } }); } }
$("#i-v").addEventListener("input", (e) => { own.v = +e.target.value; edited(); }); $("#i-side").addEventListener("input", (e) => { own.side = +e.target.value; edited(); }); $("#i-vert").addEventListener("input", (e) => { own.vert = +e.target.value; edited(); });
const aimThrough = (y) => { own.aim = Math.atan2(y - (own.y0 - W / 2), rackHome(5)[0] - BAULK); };
$("#i-off").addEventListener("input", (e) => { aimThrough(-e.target.value); edited(); }); // the brown is in the way: a finger goes past it on its own side, an arrow key jumps over it
let sliding = false; $("#i-y").addEventListener("pointerdown", () => { sliding = true; }); for (const n of ["pointerup", "pointercancel"]) addEventListener(n, () => { sliding = false; });
$("#i-y").addEventListener("input", (e) => { const y = aimY(own), want = -e.target.value, was = own.y0 - W / 2; const dy = !sliding && Math.abs(want) < PLACE[0] ? -Math.sign(was) * PLACE[0] : placeWhite(want); own.y0 = W / 2 + dy; if (!sliding) e.target.value = -dy; aimThrough(y); edited(); });
$("#play").addEventListener("click", () => { if (st.mode === "play" || st.mode === "cue") finish(); else breakOff(); canvasMode(); });
$("#many").addEventListener("click", many); $("#draw").addEventListener("click", draw); $("#hunt").addEventListener("click", hunt);
for (const b of document.querySelectorAll(".views button")) b.addEventListener("click", () => look(b.dataset.view));
for (const id of ["#s-skill", "#s-opp", "#s-gap"]) $(id).addEventListener("change", () => {
  if (st.run) stopRun(); st.live = {}; score(); if (st.map) { st.map = null; $("#plot").hidden = $("#map-key").hidden = true; mapText(); } if (!isDefault()) $("#score-note").textContent = "These rows are for the original players and table. Play a break 2,000 times to see it with your settings.";
});
$("#s-sound").addEventListener("change", (e) => { sound.on = e.target.checked; sound.wake(); });
$("#full").addEventListener("click", async () => {
  const on = !document.body.classList.contains("full"); document.body.classList.toggle("full", on); $("#full").setAttribute("aria-pressed", String(on));
  try { if (on) await document.documentElement.requestFullscreen?.(); else if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* iPhones have no element full screen: hiding the panel does the job */ }
});
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && document.body.classList.contains("full")) { document.body.classList.remove("full"); $("#full").setAttribute("aria-pressed", "false"); } });
addEventListener("keydown", (e) => { if (e.target.closest("input:not([type=radio]), select, button, summary, a")) return; if (e.code === "Space" || e.code === "Enter") { e.preventDefault(); $("#play").click(); } });

// ---- fingers and mouse on the table
const touches = new Map(), onTable = (p) => p && p[0] > -0.1 && p[0] < L + 0.1 && p[1] > -0.1 && p[1] < W + 0.1; let grab = null, before = null, tap = null;
const ground = (e) => scene.pick?.(e.offsetX, e.offsetY, eyeOf(cam));
function listen(c) {
  c.addEventListener("pointerdown", (e) => {
    c.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.offsetX, e.offsetY]); sound.wake(); if (!scene) return; const p = ground(e); tap = touches.size === 1 && e.button === 0 ? [e.offsetX, e.offsetY] : null;
    // a second finger means a pinch: what the first one moved goes back
    if (touches.size > 1 && before && grab !== "look") { Object.assign(own, before); sliders(); edited(); } grab = "look"; before = null;
    if (st.pick === "own" && st.mode === "ready" && touches.size === 1 && e.button === 0 && !e.shiftKey && onTable(p)) { before = { ...own }; grab = Math.hypot(p[0] - BAULK, p[1] - own.y0) < 0.13 ? "white" : "aim"; if (grab === "aim") drag(p); }
  });
  c.addEventListener("pointermove", (e) => {
    const was = touches.get(e.pointerId); if (!was) return; if (tap && Math.hypot(e.offsetX - tap[0], e.offsetY - tap[1]) > 6) tap = null; const two = touches.size >= 2; let span = 0; if (two) { const [a, b] = [...touches.values()]; span = Math.hypot(a[0] - b[0], a[1] - b[1]); }
    touches.set(e.pointerId, [e.offsetX, e.offsetY]); if (two) grab = "look"; if (grab !== "look") { const p = ground(e); if (p) drag(p); return; } if (flat) return;
    orbit ??= { ...goalNow() }; const dx = e.offsetX - was[0], dy = e.offsetY - was[1], k = two ? 0.5 : 1; orbit.az -= dx * 0.006 * k; orbit.el = clamp(orbit.el + dy * 0.005 * k, 0.06, 1.5706);
    if (two) { const [a, b] = [...touches.values()], now = Math.hypot(a[0] - b[0], a[1] - b[1]); if (span > 0) orbit.dist = clamp(orbit.dist * span / now, 0.35, 12); }
    for (const b of document.querySelectorAll(".views button")) b.setAttribute("aria-pressed", "false");
  });
  const up = (e) => {
    touches.delete(e.pointerId); if (touches.size) return;
    // after a break, a drag looks around and a tap on the cloth goes back to aiming
    if (tap && e.type === "pointerup" && st.pick === "own" && (st.mode === "over" || st.mode === "cloud") && st.run !== "hunt") { const p = ground(e); if (onTable(p)) { grab = "aim"; drag(p); } } grab = before = tap = null;
  }; c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
  c.addEventListener("wheel", (e) => { if (flat) return; e.preventDefault(); orbit ??= { ...goalNow() }; orbit.dist = clamp(orbit.dist * Math.exp(e.deltaY * 0.0012), 0.35, 12); }, { passive: false }); c.addEventListener("contextmenu", (e) => e.preventDefault());
}
const goalNow = () => ({ at: [...cam.at], az: cam.az, el: cam.el, dist: cam.dist, fov: cam.fov });
function drag(p) { if (grab === "white") { const y = aimY(own); own.y0 = W / 2 + placeWhite(p[1] - W / 2); aimThrough(y); } else if (p[0] > BAULK + 0.15) own.aim = Math.atan2(p[1] - own.y0, p[0] - BAULK); sliders(); edited(); }
listen(canvas); addEventListener("resize", () => { snap = true; });

radios(); lock(true); score(); curve(); ladder(); mapText(); window.app = { st, own, cam, breakOff, finish, many, draw, hunt, look, choose, rateAt, get scene() { return scene; }, get batch() { return batch; } };
start().catch((e) => { log.error("start", { m: String(e.stack ?? e).slice(0, 800) }); say("The table could not be drawn here: " + (e.message ?? e)); });
