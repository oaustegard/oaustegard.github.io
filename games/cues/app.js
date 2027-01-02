// The game on the page: cameras, aiming, the two loupes, whose turn it is, and playing each stroke back.
// Rules live in rules.js, physics in physics.js, the picture in scene.js (or flat.js), the buttons in ui.js.
import { MISCUE, GONE, rng, squirt } from "./physics.js";
import * as R from "./rules.js";
import { engineOf, nearPocket, openingShot, potOptions, solveContact, think } from "./ai.js";
import { Scene, CLOTHS, marksFor, pocketHoles, linear } from "./scene.js";
import { FlatScene } from "./flat.js";
import { Pose, record, poseAt, ballAt, fate, preview, contacts, polyline, circle } from "./stroke.js";
import { Sound } from "./sound.js";

const KEY = "cues-v1", relay = () => window.relay ?? { log() {}, warn() {}, error() {} };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, u) => a + (b - a) * u, smooth = (u) => u * u * (3 - 2 * u), wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI)), now = () => performance.now() / 1000;
const STAND = { az: null, el: 0.95, z: 1, at: null };   // where the standing player looks from: round the table, how steeply, how near, at what
const GOLD = [1.0, 0.62, 0.10], CHALK = [0.90, 0.95, 1.0];
export const DEFAULTS = { game: "eight", who: "computer", level: "easy", guide: "long", over: true, sound: true, cloth: null, reds: 15, points: 100, cushions: 3, caroms: 10, calls: false, marks: false, first: 0 };
export const clothOf = (set) => set.cloth ?? (R.GAMES[set.game].table === "snooker" ? "green" : "blue");

// A view as a point on the table, and the distance, direction and height it is seen from.
function orbit({ eye, at, up }) {
  const f = at.map((v, i) => v - eye[i]), l = Math.hypot(...f), el = Math.asin(clamp(-f[2] / l, -1, 1)), flat = Math.hypot(f[0], f[1]) / l, d = Math.min(4, eye[2] / Math.max(0.05, -f[2] / l));
  return { at: eye.map((v, i) => v + f[i] / l * d), d, el, az: flat > 1e-3 ? Math.atan2(f[1], f[0]) : Math.atan2(up[1], up[0]) };
}

const short = (q) => Array.from(q, v => +v.toFixed(5));

export class App {
  constructor({ canvas, tipCanvas, hitCanvas, overCanvas, tipSvg, hitSvg, field, notify }) {
    Object.assign(this, { canvas, tipCanvas, hitCanvas, overCanvas, tipSvg, hitSvg, field, notify });
    const old = this.#read(); this.set = { ...DEFAULTS, ...old.set }; this.stats = old.stats ?? {}; this.saved = old.game ?? null; this.who = this.set.who;   // who plays the game on the table; the menu may already show the next one
    this.phase = "menu"; this.st = null; this.shot = { aim: 0, side: 0, vert: 0, elev: 0 }; this.V = 1.6; this.pull = 0; this.call = {}; this.push = false; this.pose = new Pose(); this.sound = new Sound(); this.sound.on = this.set.sound;
    this.message = null; this.zoom = 0.92; this.tilt = null; this.cam = null; this.blend = null; this.scale = Math.min(2, devicePixelRatio || 1); this.slow = 0; this.beat = 1; this.watchAz = 0; this.low = false; this.high = false; this.stand = true; this.orbit = { ...STAND }; this.placing = null; this.running = false; this.pre = null; this.dirty = true;
    new ResizeObserver(() => this.touch()).observe(canvas); new ResizeObserver(() => this.touch()).observe(field); document.addEventListener("visibilitychange", () => { if (!document.hidden) { this.stale = true; this.touch(); } else this.#leave(); }); addEventListener("pagehide", () => this.#leave());
  }
  #read() { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } }
  store() { try { localStorage.setItem(KEY, JSON.stringify({ set: this.set, stats: this.stats, game: this.saved })); } catch { /* private mode: nothing is kept */ } }
  change(set) { Object.assign(this.set, set); this.sound.on = this.set.sound; if (this.scene) this.scene.setCloth(CLOTHS[clothOf(this.set)]); this.stale = true; this.store(); this.touch(); this.notify(); }

  // ---- getting a table up
  async open() {
    if (!new URLSearchParams(location.search).has("flat") && !sessionStorage.getItem("cues-flat")) try {
      const ad = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" }); this.device = (await ad?.requestDevice()) ?? null;
      this.device?.addEventListener?.("uncapturederror", (e) => relay().error("webgpu", { message: String(e.error?.message).slice(0, 400) }));
      this.device?.lost.then((i) => { relay().error("device lost", { reason: i.reason, message: i.message }); if (i.reason === "destroyed") return; if (sessionStorage.getItem("cues-lost")) sessionStorage.setItem("cues-flat", "1"); sessionStorage.setItem("cues-lost", "1"); location.reload(); });
    } catch (e) { relay().error("no webgpu", { message: e.message }); }
    relay().log("open", { gpu: !!this.device, dpr: devicePixelRatio, w: innerWidth, h: innerHeight, screen: screen.height, app: matchMedia("(display-mode: standalone)").matches });
    if (new URLSearchParams(location.search).get("log") === "1") try { const f = localStorage.getItem("cues-fault"); if (f) { relay().warn("a fault before this log", JSON.parse(f)); localStorage.removeItem("cues-fault"); } } catch { /* nothing kept */ }
  }
  async dress(game) {                                                    // the scene for a game's table
    const g = R.GAMES[game], T = R.TABLES[g.table];
    if (this.scene?.game !== game) {
      this.views?.forEach(v => v.destroy()); this.scene?.destroy(); this.scene = null; let s = null;
      if (this.device) try { const t0 = performance.now(); s = await Scene.create(this.device, T, marksFor(game, T)); relay().log("scene", { game, ms: Math.round(performance.now() - t0) }); } catch (e) { relay().error("scene", { game, message: e.message.slice(0, 600) }); this.device = null; if (this.canvas.dataset.used) { sessionStorage.setItem("cues-flat", "1"); location.reload(); return; } }
      s ??= new FlatScene(T, game); this.canvas.dataset.used = 1; s.game = game; s.setBalls(g.balls); this.scene = s; this.views = [this.canvas, this.tipCanvas, this.hitCanvas, this.overCanvas].map(c => s.view(c)); [this.main, this.tip, this.hit, this.over] = this.views;
    }
    this.T = T; this.scene.setCloth(CLOTHS[clothOf(this.set)]);
  }
  // Before the first game: the table of the game picked in the menu, racked, behind the menu.
  async backdrop(game) { const token = (this.token = (this.token ?? 0) + 1); this.st = null; await this.dress(game); if (token !== this.token) return; const st = R.create(game, {}, 7); this.pose.scatter(st.balls.n, rng(7)).rest(st.balls); this.phase = "menu"; this.cam = null; this.blend = null; this.touch(); this.notify(); }
  // opts: what the menu chose. With `saved`, the game that was left.
  async start(saved = null) {
    const S = this.set, token = (this.token = (this.token ?? 0) + 1); this.#stopThinking(); this.setPhase("load");
    const st = saved ? R.load(saved.st) : R.create(S.game, { first: S.who === "solo" ? 0 : S.first, reds: S.reds, target: S.game === "carom" ? S.caroms : S.points, cushions: S.cushions, call: S.calls && ["eight", "nine"].includes(S.game) }, (Math.random() * 2 ** 31) >>> 0);
    if (saved) Object.assign(S, { game: st.game, who: saved.who, level: saved.level ?? S.level }); else if (S.who !== "solo") S.first = 1 - S.first; const who = S.who;
    await this.dress(st.game); if (token !== this.token) return;
    this.st = st; this.who = who; this.E = engineOf(st); this.holes = pocketHoles(this.T); if (!saved && who === "solo") R.keepTable(st); if (!saved && st.game === "snooker") R.place(st, ...openingShot(st, Math.random, this.E).place); this.pose.scatter(st.balls.n, rng(st.seed)).rest(st.balls); if (saved?.quat?.length === this.pose.quat.length) this.pose.quat.set(saved.quat);
    this.rec = null; this.undo = saved?.undo ?? null; this.message = null; this.cam = null; this.watchAz = 0; this.orbit = { ...STAND }; this.shot = { aim: 0, side: 0, vert: 0, elev: 0 }; this.V = this.T.cue.vMax * 0.34; if (!saved) this.keep(); this.store(); relay().log(saved ? "resume" : "start", { game: st.game, who, level: S.level, guide: S.guide, from: saved?.stroke ? "stroke" : saved?.at ? "aim" : "turn" });
    document.title = `${R.GAMES[st.game].name} · Cues`; if (saved?.stroke) { this.#again(saved.stroke); return; } this.next(); if (saved?.at && this.phase === "aim") this.#pickUp(saved.at);
  }
  // A stroke that was under way when the game was left is played again from its start: the physics gives the same result.
  #again({ shot, call, V }) { Object.assign(this.shot, { aim: shot.aim, side: shot.side, vert: shot.vert, elev: shot.elev }); this.V = V; this.call = {}; this.push = false; this.pre = null; this.placing = null; this.stand = true; this.#strike(shot, call); }
  // The player was lining up: the same aim, spin, call and place at the table.
  #pickUp({ shot, V, call, push, orbit, stand }) { if (!stand) { this.setView("cue"); this.blend = null; } Object.assign(this.shot, shot); this.V = V; this.call = { ...call }; this.push = push && !!this.st.canPush; this.orbit = { ...STAND, ...orbit }; this.turned = false; this.stale = true; this.touch(); this.notify(); }
  // Everything needed to go on later. stroke: the one just played, while its balls still roll (the rest is then as it was before it).
  keep(stroke) {
    const u = !stroke && this.who !== "computer" && this.undo, at = this.phase === "aim" ? { shot: this.shot, V: this.V, call: this.call, push: this.push, orbit: this.orbit, stand: this.stand } : undefined;
    this.saved = this.st.over ? null : structuredClone({ st: R.save(this.st), who: this.who, level: this.set.level, quat: short(stroke ? this.undo.quat : this.pose.quat), undo: u ? { ...u, quat: short(u.quat) } : undefined, at, stroke }); this.store();
  }
  #leave() { clearTimeout(this.keepTimer); if (this.st && this.phase === "aim") this.keep(); }   // in every other phase the last keep() still holds
  get names() { return { computer: ["You", "Computer"], friend: ["Player 1", "Player 2"], solo: ["You", this.strokes ? "Strokes" : "Fouls"] }[this.who]; }
  get strokes() { return ["eight", "nine", "carom"].includes(this.st?.game); }
  get mine() { return this.st && (this.who !== "computer" || this.st.turn === 0); }
  get canAim() { return this.phase === "aim" && !this.placing; }
  setPhase(p) {
    if (this.phase === p) return; this.phase = p; this.pull = 0; const high = this.above, live = p === "strike";
    const from = this.follow?.on; if (!live && p !== "play") this.follow = null;
    if (this.cam) { if (high && !this.high) this.glide(live ? 2.6 : 1.6, live ? this.hold : 0); else if (!high && this.high) this.glide(1.4); else if (from && !this.follow) this.glide(1.8); else if (["aim", "choice", "over"].includes(p)) this.glide(this.blend ? 1.2 : 0.6); }
    this.high = high; this.touch(); this.notify();
  }
  get watching() { return !this.low && !["aim", "menu", "load"].includes(this.phase); }   // seen from up high; low: a short stroke is watched from behind the cue
  get above() { return this.watching || (this.phase === "aim" && this.stand); }
  #side(tall, a = this.orbit.az) { if (a !== null) return a; const q = Math.PI / 2, w = this.watchAz; return tall ? (Math.cos(w) >= 0 ? 0 : Math.PI) : Math.round(w / q) * q; }
  glide(s = 0.9, wait = 0) { const still = matchMedia("(prefers-reduced-motion: reduce)").matches; this.blend = { from: this.cam, t: now() + wait, s: still ? 0.01 : s }; }
  say(text, kind = "", s = 3.2) { clearTimeout(this.sayTimer); this.message = text ? { text, kind, id: (this.message?.id ?? 0) + 1 } : null; if (text) this.sayTimer = setTimeout(() => { this.message = null; this.notify(); }, s * 1000); this.notify(); }

  // ---- whose turn it is
  next() {
    const { st } = this; this.pose.rest(st.balls); this.push = false; this.call = {}; this.pre = null; this.low = false; this.placing = null; this.lens = null; if (this.phase === "aim" && !this.stand && this.cam) { this.glide(1); this.high = true; } this.stand = true; this.touch();
    if (st.over) { this.#tally(); this.setPhase("over"); return; }
    if (st.choice && this.mine) { this.setPhase("choice"); return; }
    if (!this.mine) { this.setPhase("think"); this.#think(); return; }
    Object.assign(this.shot, { side: 0, vert: 0, elev: 0 }); this.#aimSomewhere(); this.stale = true; this.setPhase("aim");
  }
  choose(id) { relay().log("choice", { id }); R.choose(this.st, id); if (this.who === "solo") R.keepTable(this.st); this.keep(); this.next(); }
  #aimSomewhere() {                                                     // at the likeliest ball, full in the face
    const { st, T } = this, s = st.balls, on = R.legal(st), x = s.x[st.cue], y = s.y[st.cue]; let b = potOptions(T, s, st.cue, on, 0.002)[0]?.ball;
    if (st.game === "snooker" && st.shots === 0) { this.shot.aim = solveContact(this.E, st, R.reds(st).at(-(this.set.reds === 15 ? 5 : this.set.reds === 10 ? 4 : 3)), 0.6, this.full()); return; }
    if (st.phase === "break") b = on.reduce((a, i) => (s.x[i] < s.x[a] ? i : a), on[0]);
    const near = [...on].sort((i, j) => Math.hypot(s.x[i] - x, s.y[i] - y) - Math.hypot(s.x[j] - x, s.y[j] - y)), aim = (i) => { this.shot.aim = solveContact(this.E, st, i, 0, this.full()); return preview(this.E, st, this.full(), 0).ball === i; };
    if (b !== undefined && aim(b)) return; if (!near.slice(0, 6).some(aim) && near.length) aim(near[0]);
  }
  #tally() {
    const { st } = this, k = st.game, s = (this.stats[k] ??= { played: 0, won: 0, high: 0 }); if (st.counted) return; st.counted = true;
    if (this.who === "computer") { s.played++; if (st.over.winner === 0) s.won++; } s.high = Math.max(s.high, st.high[0]); this.keep(); relay().log("over", { game: k, winner: st.over.winner, why: st.over.why, scores: st.scores, shots: st.shots });
  }

  // ---- the computer
  #stopThinking() { this.job = (this.job ?? 0) + 1; clearTimeout(this.wait); }
  #think() {
    const id = (this.job = (this.job ?? 0) + 1), { st } = this, ask = { id, state: R.save(st), level: this.set.level, seed: (st.seed + 7919 * st.shots + 13) >>> 0, ms: 1100 }, t0 = performance.now();
    const answer = (a) => { if (id !== this.job) return; clearTimeout(this.wait); relay().log("think", { ms: Math.round(performance.now() - t0), tag: a.tag, sims: a.sims, choice: a.choice }); setTimeout(() => id === this.job && this.#play(a), Math.max(0, 500 - (performance.now() - t0))); };
    const local = (why) => { relay().warn("thinking on the page", { why }); this.worker?.terminate(); this.worker = null; answer(think(R.load(ask.state), ask.level, ask.seed, 500)); };
    try { if (!this.worker) { this.worker = new Worker(new URL("./ai-worker.js", import.meta.url), { type: "module" }); } this.worker.onerror = (e) => id === this.job && local(e.message); this.worker.onmessage = ({ data }) => { if (data.id !== this.job) return; if (data.error) local(data.error); else answer(data.answer); }; this.worker.postMessage(ask); this.wait = setTimeout(() => id === this.job && local("no answer"), 15000); } catch (e) { local(e.message); }
  }
  #play(a) {
    const { st } = this; if (a.choice) { const o = st.choice.options.find(o => o.id === a.choice); this.say(`Computer: ${o.label.toLowerCase()}`); this.choose(a.choice); return; }
    if (a.place) { R.place(st, ...a.place); this.pose.rest(st.balls); }
    this.call = a.call ?? {}; const shot = { ...a.shot }; shot.elev = Math.max(shot.elev ?? 0, this.E.minElev(st.balls, shot.aim, shot.vert, st.cue));
    Object.assign(this.shot, { side: shot.side, vert: shot.vert, elev: shot.elev }); this.show = { t: now(), from: this.shot.aim, by: wrap(shot.aim - this.shot.aim), shot }; const rings = [], k = this.call.pocket, s = st.balls, i = this.call.ball ?? 8; if (k !== undefined) { const [x, y, r] = this.holes[k]; circle(rings, x, y, r + 0.013, 0.004, GOLD, 0.95, this.T.railZ + 0.008, 40); circle(rings, s.x[i], s.y[i], this.T.R * 1.5, 0.0024, GOLD, 0.95, 0.0015, 32); } this.scene.setLines(rings); this.setPhase("show");
  }

  // ---- the stroke
  full(V = this.pull ? this.speed(this.pull) : this.V) { const s = { ...this.shot, V }; s.elev = Math.max(s.elev, this.st ? this.E.minElev(this.st.balls, s.aim, s.vert, this.st.cue) : 0); return s; }
  speed(p) { return this.T.cue.vMax * (0.03 + 0.97 * p ** 1.7); }
  setPull(p) { if (!this.canAim) return; if (this.stand) { this.setView("cue"); return; } this.pull = clamp(p, 0, 1); this.stale = true; this.touch(); this.notify(); }
  release() { if (!this.canAim) return; if (this.pull < 0.04) { this.setPull(0); return; } this.V = this.speed(this.pull); this.#strike(this.full(this.V), { ...this.#called(), push: this.push }); }
  #called() { const { st, pre } = this, c = { ...this.call }; if (st.game === "snooker" && R.mustNominate(st) && pre?.ball > 0) { if (pre.ball > 15) c.ball = pre.ball; else if (st.on === "red") delete c.ball; } if (R.needsPocket(st)) c.ball = 8; if (R.needsPocket(st) || R.mustCall(st)) { c.ball ??= this.target; c.pocket ??= this.autoPocket; } return c; }
  // the ball the stroke is meant for: the one picked, or else the one the white will reach first
  get target() { const { st, pre, call } = this, i = R.needsPocket(st) ? 8 : call.ball ?? (pre?.ball >= 0 ? pre.ball : pre?.near?.ball); return i === undefined || st.balls.st[i] === GONE ? undefined : i; }
  #strike(shot, call) {
    const { st } = this, pull = this.pull || 0.25 + 0.5 * shot.V / this.T.cue.vMax; this.undo = { st: R.save(st), quat: this.pose.quat.slice(), shot: { ...this.shot }, V: this.V }; const t0 = performance.now();
    this.rec = record(this.E, st.balls, shot, st.cue, this.pose); this.rec.quat0 = this.undo.quat; this.rec.call = call; this.rec.kind = "live"; this.hitAt = { t: now(), pull }; relay().log("stroke", { by: st.turn, V: +shot.V.toFixed(2), side: +shot.side.toFixed(2), vert: +shot.vert.toFixed(2), elev: +shot.elev.toFixed(2), ms: Math.round(performance.now() - t0), s: +this.rec.duration.toFixed(1) });
    if (this.mine) { this.watchAz = shot.aim; this.orbit = { ...STAND }; }   // the computer's strokes are watched from where the player last stood
    this.low = this.mine && !this.stand && this.rec.duration < 2.6; this.hold = 0.085 + clamp(this.rec.out.tFirst + 0.3, 0.45, 1.1);   // stay down for the contact, then rise
    this.follow = this.#following(shot, call); if (this.follow) this.low = true;
    this.clock = 0; this.rate = 1; this.nextEvent = 0; this.setPhase("strike"); this.hitAt.pull = pull; this.keep({ shot, call, V: this.V });
  }
  #finish() {
    const { st, rec } = this; if (rec.kind === "replay") { this.pose.quat.set(this.keepQuat); this.pose.rest(st.balls); this.phase = "play"; this.setPhase(this.back); this.stale = true; return; }
    if (this.frames) relay().log("frames", { ...this.frames, worst: Math.round(this.frames.worst * 1000), scale: +this.scale.toFixed(2) }); this.frames = null;
    const who = st.turn, r = R.apply(st, rec.out, rec.end, rec.call); this.ruling = r; if (this.who === "solo") R.keepTable(st);
    const points = r.points && (st.game === "snooker" || st.game === "english"), text = r.text + (r.foul && points ? `. ${r.points} to ${this.who === "solo" ? "fouls" : this.names[r.to] === "You" ? "you" : this.names[r.to]}` : "");
    relay().log("ruling", { by: who, text, points: r.points, again: r.again }); if (text) this.say(text, r.foul ? "foul" : r.again || r.points ? "good" : "", r.foul ? 4.5 : 2.8); this.keep(); this.next();
  }
  replay() { if (!this.rec || !["aim", "choice", "over"].includes(this.phase)) return; this.back = this.phase; this.low = false; this.keepQuat = this.pose.quat.slice(); this.rec.kind = "replay"; this.clock = 0; this.rate = 0.4; this.nextEvent = 0; this.setPhase("play"); }
  takeBack() { const u = this.undo; if (!u || this.who === "computer" || !["aim", "choice", "over"].includes(this.phase)) return; this.st = R.load(u.st); this.pose.quat.set(u.quat); this.undo = null; this.rec = null; this.say(""); this.next(); Object.assign(this.shot, u.shot); this.V = u.V; this.stale = true; this.keep(); this.touch(); this.notify(); }
  togglePush() { if (!this.canAim || !this.st.canPush) return; this.push = !this.push; this.stale = true; this.touch(); this.notify(); }
  // After the player's own stroke the eyes go with the ball it was meant for until it drops or stops: first towards the
  // pocket it drops in or was called for, and after a miss wherever it rolls. Only then do they go to the whole table. Not on the break, in carom, or for a ball that hardly moves.
  #following(shot, call) {
    const { st, rec, T } = this; if (!this.mine || this.stand || !this.cam || !T.pockets || !st.shots || st.phase === "break" || matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
    const first = rec.out.first, i = call?.ball > 0 && fate(rec, call.ball, this.holes) ? call.ball : first, f = i > 0 || i === 0 && st.cue !== 0 ? fate(rec, i, this.holes) : null; if (!f) return null;
    if (f.k === undefined) { const d = (k) => Math.hypot(this.holes[k][0] - f.to[0], this.holes[k][1] - f.to[1]), k = i === call?.ball && call.pocket !== undefined ? call.pocket : this.holes.reduce((b, _, k) => (d(k) < d(b) ? k : b), 0); if (d(k) < 0.35) f.to = this.holes[k].slice(0, 2); }   // a near miss
    const [a, b] = [f.from, f.to], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.3 && f.k === undefined) return null;
    const az = wrap(shot.aim + clamp(0.7 * wrap(Math.atan2(b[1] - a[1], b[0] - a[0]) - shot.aim), -1, 1)); return { ...f, i, az, at: [...a], on: false };
  }
  #keepUp(t, dt) {                                                       // one frame of it
    const f = this.follow; if (!f) return; if (!f.on) { if (this.clock < f.t0 + 0.05) return; f.on = true; f.since = t; this.low = false; this.high = true; this.watchAz = f.az; this.glide(clamp(f.t1 - this.clock + 0.2, 0.7, 1.3)); }   // there by the time the ball is
    const c = this.clock, out = c < f.t1, place = (s) => (f.k !== undefined && c + s >= f.end ? f.to : ballAt(this.rec, f.i, c + s)), b = place(0), to = out ? b.map((v, i) => mix(v, f.to[i], 0.4)) : place(0.25), ease = (r) => 1 - Math.exp(-dt * r); f.at = f.at.map((v, i) => v + (to[i] - v) * ease(5));
    // far enough back to have the ball in the picture now and for the next moments, and on its way out the pocket too
    const F = this.#free(true), cam = (f.cam ??= this.#fit(f.az, 0.62, F, 0.72, [f.from, f.to], 1.7)), d0 = Math.hypot(...cam.eye.map((v, i) => v - cam.at[i])), back = cam.eye.map((v, i) => (v - cam.at[i]) / d0), right = [Math.sin(f.az), -Math.cos(f.az)], g = 1 / Math.tan(cam.fov / 2) / 0.82;
    const reach = (pts) => Math.max(d0, ...pts.map(([x, y]) => { const u = x - f.at[0], v = y - f.at[1]; return u * back[0] + v * back[1] + g * Math.max(Math.abs(u * right[0] + v * right[1]) / F.aspect / F.w, Math.abs(u * cam.up[0] + v * cam.up[1]) / F.h); }));
    const want = reach([b, place(0.25), place(0.5), place(0.75), ...(out ? [f.to] : [])]); f.d = Math.max(reach([b]), f.d === undefined ? want : f.d + (want - f.d) * ease(want > f.d ? 6 : 1.2)); f.back = back;
    if (c > f.end + 0.5 && !this.blend && t - f.since > 1.7) this.#letGo(2.2);
  }
  #letGo(s = 1.2) { if (!this.follow) return; const on = this.follow.on; this.follow = null; if (on) this.glide(s); else if (this.low) { this.low = false; this.high = true; this.glide(s); } }
  hurry() { if (this.phase === "play") { this.#letGo(); this.rate = this.rate > 3 ? this.rate : 6; this.touch(); } }

  // ---- aiming
  turnBy(a) { if (!this.canAim) return; this.shot.aim = wrap(this.shot.aim + a); this.turned = this.stale = true; this.touch(); }
  aimAt(x, y) { const s = this.st.balls, c = this.st.cue; this.shot.aim = Math.atan2(y - s.y[c], x - s.x[c]) - squirt(this.T, this.shot.side); this.turned = this.stale = true; this.touch(); }
  aimBall(i) { if (this.call.ball !== i) this.call = { ball: i }; if (this.stand) { if (this.orbit.z < 1) this.glide(0.5); this.orbit.at = [this.st.balls.x[i], this.st.balls.y[i]]; } this.shot.aim = solveContact(this.E, this.st, i, 0, this.full()); this.turned = false; this.stale = true; this.touch(); this.notify(); }
  get canCall() { return this.canAim && this.T.pockets > 0 && this.st.phase !== "break"; }
  callPocket(k) {                                                       // for the ball picked; the same pocket again takes the call back
    if (!this.canCall) return; const c = this.call; if (c.pocket === k) delete c.pocket; else { const i = this.target; c.pocket = k; if (i !== undefined) c.ball = i; if (!this.set.knowsCalls) { this.set.knowsCalls = true; this.store(); } } this.stale = true; this.touch(); this.notify();
  }
  setTip(side, vert) { if (!this.canAim) return; const l = Math.hypot(side, vert), k = l > MISCUE - 0.01 ? (MISCUE - 0.01) / l : 1; this.shot.side = side * k; this.shot.vert = vert * k; this.stale = true; this.touch(); this.notify(); }
  setElev(a) { if (!this.canAim) return; this.shot.elev = clamp(a, 0, 1.3); this.stale = true; this.touch(); this.notify(); }
  // moves the point of contact sideways on the object ball by d metres, to the right as seen along the path
  slip(d) { const p = this.pre; if (!this.canAim || !p) return; let run = 0; for (let k = 1; k < p.path.length; k++) run += Math.hypot(p.path[k][0] - p.path[k - 1][0], p.path[k][1] - p.path[k - 1][1]); if (p.ball < 0) run += p.near?.short ?? 0; const flips = p.out.events.filter(e => e.wall === this.st.cue && e.t <= p.out.tFirst).length; this.turnBy(-(flips % 2 ? -d : d) / Math.max(0.05, run)); }
  // the guide and the overhead loupe, from the buttons on the table
  nextGuide() { const g = ["long", "short", "off"]; this.change({ guide: g[(g.indexOf(this.set.guide) + 1) % 3] }); }
  toggleOver() { this.lens = null; this.change({ over: !this.set.over }); }
  // the overhead loupe large or small again. lens: how far it is zoomed out of its own picture, and moved from it in metres
  enlarge(on = !this.lens) { if (!this.canAim || !this.set.over) return; this.lens = on ? { z: 1, x: 0, y: 0 } : null; this.looked = true; this.touch(); this.notify(); }
  // f times closer around the point (u, v) of the large loupe, which the fingers also moved by (du, dv); all in shares of its width
  zoomOver(f, u = 0.5, v = 0.5, du = 0, dv = 0) {
    const l = this.lens, o = this.area, { T } = this; if (!l || !o) return; const r = o.r * l.z, r1 = clamp(r / f, 0.08, T.L / 2 + 0.25), a = (2 * u - 1) * (r - r1) - 2 * du * r1, b = (1 - 2 * v) * (r - r1) + 2 * dv * r1, c = Math.cos(o.up), s = Math.sin(o.up);
    l.z = r1 / o.r; l.x = clamp(o.x + l.x + a * s + b * c, 0, T.L) - o.x; l.y = clamp(o.y + l.y - a * c + b * s, 0, T.W) - o.y; (this.due ??= new Set()).add("over"); this.touch();
  }
  // swings the object ball's path by d metres at its far end, to the right as the overhead loupe shows it
  swing(d) { const o = this.area; if (o) this.slip(-d * this.T.D / Math.max(0.2, o.len)); }
  // standing at the table ("stand"), or down behind the cue ("cue")
  setView(v) { const up = v !== "cue"; if (!this.canAim || up === this.stand) return; this.stand = up; this.lens = null; if (up) { this.watchAz = this.shot.aim; this.orbit = { ...STAND }; } this.glide(1.1); this.high = up; this.pull = 0; this.looked = true; this.touch(); this.notify(); }

  // ---- fingers, mouse, keys. p: { x, y } on the canvas
  down(id, x, y) {
    this.fingers ??= new Map(); this.fingers.set(id, [x, y]); if (this.fingers.size === 2) { const [a, b] = this.fingers.values(); this.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), zoom: this.above ? this.orbit.z : this.zoom }; this.drag = null; this.#putDown(); return; }
    const { st } = this; this.drag = { id, x, y, x0: x, y0: y, t: now(), moved: false }; if (!this.canAim || !this.main.vp) return;
    const s = st.balls, q = this.main.place([s.x[st.cue], s.y[st.cue], this.T.R]), on = !!q && Math.hypot(q[0] - x, q[1] - y) < 40; this.drag.hold = on && !!st.inHand; this.drag.point = on && !st.inHand && this.stand;
  }
  zoomTo(z) { this.#letGo(); if (this.above) this.orbit.z = clamp(z, 0.35, 1); else this.zoom = clamp(z, 0.35, 2.2); this.touch(); }
  zoomBy(f) { this.zoomTo((this.above ? this.orbit.z : this.zoom) * f); }
  move(id, x, y) {
    if (!this.fingers?.has(id)) return; this.fingers.set(id, [x, y]);
    if (this.pinch && this.fingers.size === 2) { const [a, b] = this.fingers.values(); this.zoomTo(this.pinch.zoom * this.pinch.d / Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1]))); return; }
    const d = this.drag; if (!d || d.id !== id) return; if (!d.moved && Math.hypot(x - d.x0, y - d.y0) < 6) return; const px = d.x, py = d.y; d.moved = true; d.x = x; d.y = y; if (d.hold) { this.#carry(x - px, y - py); return; }
    if (this.phase === "play") this.#letGo(); if (this.above && !d.point) { const o = this.orbit; o.az = wrap(this.#side(this.#free(true).tall) - (x - px) * 0.008); o.el = clamp(o.el + (y - py) * 0.005, 0.3, Math.PI / 2); this.touch(); return; }   // walk round the table
    if (!this.canAim) return; const { st, main } = this;
    if (d.hold) { const p = main.pick(x, y, this.T.R), q = p && R.nearestPlace(st, clamp(p[0] + d.hold[0], 0, this.T.L), clamp(p[1] + d.hold[1], 0, this.T.W)); if (q && R.place(st, ...q)) { this.pose.rest(st.balls); this.stale = true; this.touch(); } return; }
    if (this.stand) { const p = main.pick(x, y, this.T.R), s = st.balls; if (p && Math.hypot(p[0] - s.x[st.cue], p[1] - s.y[st.cue]) > 0.08) this.aimAt(...p); return; }   // from the white to the finger
    const per = 2 * Math.tan(this.cam.fov / 2) / this.canvas.clientHeight, fast = Math.min(1, Math.abs(x - px) / 14); this.turnBy((px - x) * per * (0.3 + 0.9 * fast)); this.tilt = clamp((this.tilt ?? 0.4) + (y - py) * 0.0022, 0.10, 1.15); this.touch();
  }
  up(id) {
    this.fingers?.delete(id); const d = this.drag; if (this.pinch) { if (!this.fingers.size) this.pinch = null; return; } if (!d || d.id !== id) return; this.drag = null;
    if (this.placing) { this.#putDown(); return; } if (d.moved || now() - d.t > 0.6) return; if (this.phase === "play") { this.hurry(); return; } if (!this.canAim) return;
    const { st, main, T } = this, s = st.balls; if (this.#touched(main, d.x0, d.y0)) return; const p = main.pick(d.x0, d.y0, 0); if (p && p[0] > -0.15 && p[1] > -0.15 && p[0] < T.L + 0.15 && p[1] < T.W + 0.15 && Math.hypot(p[0] - s.x[st.cue], p[1] - s.y[st.cue]) > T.D) this.aimAt(...p);
  }
  // Placing the white: the player stands up and looks straight down. That view holds still, so the ball goes as far over
  // the table as the finger goes over the glass. Then they lean back down behind the cue.
  #carry(dx, dy) {
    const { st, T } = this, s = st.balls, i = st.cue;
    if (!this.placing) {
      if (!this.canAim) return; if (!this.stand) { this.watchAz = this.shot.aim; this.orbit = { ...STAND }; } const F = this.#free(true), az = this.#side(F.tall), cam = this.#fit(az, Math.PI / 2, F), p = this.pre, ball = this.call.ball ?? (p?.ball >= 0 ? p.ball : undefined);
      this.placing = { cam, right: [Math.sin(az), -Math.cos(az)], up: [Math.cos(az), Math.sin(az)], per: 2 * Math.tan(cam.fov / 2) * (cam.eye[2] - T.R) / this.canvas.clientHeight, at: [s.x[i], s.y[i]], ball, off: p && p.ball === ball ? p.off : 0 };
      this.glide(0.6); this.stale = true; this.touch(); this.notify(); return;
    }
    const P = this.placing; P.at = R.zone(st).near(...P.at.map((v, k) => v + P.per * (P.right[k] * dx - P.up[k] * dy))); const q = R.nearestPlace(st, ...P.at); if (!q || !R.place(st, ...q)) return;
    if (P.ball !== undefined) this.shot.aim = Math.atan2(s.y[P.ball] - s.y[i], s.x[P.ball] - s.x[i]) - squirt(T, this.shot.side); this.pose.rest(s); this.stale = true; this.touch();
  }
  #putDown() {
    const P = this.placing; if (!P) return; this.placing = null; if (P.ball !== undefined) this.shot.aim = solveContact(this.E, this.st, P.ball, P.off, this.full());
    this.stand = false; this.high = false; this.glide(1.1); this.looked = true; this.turned = false; this.stale = true; this.keep(); this.touch(); this.notify();
  }
  // a ball or a pocket under the finger
  #touched(view, x, y) {
    const { st, T } = this, s = st.balls; let best = null, hole = null, bd = 30;
    for (let i = 0; i < s.n; i++) { if (i === st.cue || s.st[i] === GONE) continue; const q = view.place([s.x[i], s.y[i], T.R]); if (!q) continue; const l = Math.hypot(q[0] - x, q[1] - y); if (l < bd) { bd = l; best = i; } }
    bd = Math.min(34, best === null ? 34 : bd); if (this.canCall) for (const [k, h] of this.holes.entries()) { const q = view.place([h[0], h[1], 0]), l = q ? Math.hypot(q[0] - x, q[1] - y) : 99; if (l < bd) { bd = l; hole = k; } }
    if (hole !== null) this.callPocket(hole); else if (best !== null) this.aimBall(best); else return false; return true;
  }
  key(e) {
    if (e.key === "v") { this.setView(this.stand ? "cue" : "stand"); return true; } if (this.phase === "play" && e.key === " ") { this.hurry(); return true; } if (this.canAim && e.key === "g") { this.nextGuide(); return true; } if (this.canAim && e.key === "o") { this.toggleOver(); return true; } if (this.canAim && this.lens && ["+", "=", "-", "Escape"].includes(e.key)) { if (e.key === "Escape") this.enlarge(false); else this.zoomOver(e.key === "-" ? 0.8 : 1.25); return true; } if (!this.canAim) return !!this.placing;
    const fine = e.shiftKey ? 0.0002 : 0.002; if (e.key === "ArrowLeft") this.turnBy(fine); else if (e.key === "ArrowRight") this.turnBy(-fine); else if (e.key === "ArrowUp") this.setPull(Math.min(1, (this.pull || 0.3) + 0.02)); else if (e.key === "ArrowDown") this.setPull(Math.max(0, this.pull - 0.02)); else if (e.key === " ") { if (!this.pull) this.setPull(0.3); else this.release(); } else if (e.key === "Escape") this.setPull(0); else return false; return true;
  }

  // ---- cameras
  #free(wide) {                                                         // the part of the window the table may fill, as half screens
    const c = this.canvas.getBoundingClientRect(), f = this.field.getBoundingClientRect(), l = f.left - c.left, t = f.top - c.top, r = wide ? c.width - 8 : f.right - c.left, b = wide ? c.height - (c.height > c.width ? 64 : 12) : f.bottom - c.top, x0 = wide ? 8 : l;
    return { w: (r - x0) / c.width, h: (b - t) / c.height, x: (x0 + r) / c.width - 1, y: 1 - (t + b) / c.height, tall: b - t > r - x0, aspect: c.width / c.height };
  }
  #fit(az, el, F, fov = 0.62, part = null, near = 0.5) {                 // the whole table, or the part between two points, seen from this side and height
    const { T } = this, o = 0.16, ce = Math.cos(el), se = Math.sin(el), ca = Math.cos(az), sa = Math.sin(az), mid = part ? [(part[0][0] + part[1][0]) / 2, (part[0][1] + part[1][1]) / 2, 0] : [T.L / 2, T.W / 2, 0], back = [-ca * ce, -sa * ce, se], up = [ca * se, sa * se, ce], right = [sa, -ca, 0], g = 1 / Math.tan(fov / 2);
    const pts = [], [xs, ys] = part ? [0, 1].map(i => [Math.min(part[0][i], part[1][i]) - o, Math.max(part[0][i], part[1][i]) + o]) : [[-o, T.L + o], [-o, T.W + o]]; for (const x of xs) for (const y of ys) for (const z of [-0.1 * ce, T.railZ]) pts.push([x - mid[0], y - mid[1], z]); const on = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const box = (d) => { let a = 9, b = -9, c = 9, e = -9; for (const p of pts) { const w = d - on(p, back); if (w < 0.1) return null; const x = on(p, right) * g / F.aspect / w, y = on(p, up) * g / w; a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); e = Math.max(e, y); } return [a, b, c, e]; };
    let lo = near, hi = 30; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2, q = box(m); if (!q || q[1] - q[0] > 2 * F.w || q[3] - q[2] > 2 * F.h) lo = m; else hi = m; }
    const q = box(hi); return { eye: mid.map((v, i) => v + back[i] * hi), at: mid, up, fov, shift: [F.x - (q[0] + q[1]) / 2, F.y - (q[2] + q[3]) / 2] };
  }
  #target() {
    if (this.placing) return this.placing.cam; const { st } = this, F = this.#free(this.above && this.phase !== "choice" && this.phase !== "over"); if (!st) return this.#fit(0, 0.9, F);
    if (this.follow?.d && this.above) { const f = this.follow, at = [...f.at, 0]; return { ...f.cam, at, eye: at.map((v, i) => v + f.back[i] * f.d), shift: [F.x, F.y] }; }
    if (this.above) {
      const o = this.orbit, cam = this.#fit(this.#side(F.tall), o.el, F); if (o.z >= 1) return cam; const k = (1 - o.z) / 0.65, c = [...(o.at ?? [st.balls.x[st.cue], st.balls.y[st.cue]]), 0], at = cam.at.map((v, i) => mix(v, c[i], k));
      return { ...cam, at, eye: at.map((v, i) => v + (cam.eye[i] - cam.at[i]) * o.z), shift: [mix(cam.shift[0], F.x, k), mix(cam.shift[1], F.y, k)] };   // closer in, the picked ball or the white moves to the middle
    }
    const s = st.balls, c = [s.x[st.cue], s.y[st.cue]], a = this.shot.aim, ux = Math.cos(a), uy = Math.sin(a), d = this.zoom, want = F.tall ? 0.80 : 0.52, t = Math.min(1.48, Math.max((this.tilt ??= F.tall ? 0.50 : 0.36), this.full().elev + 0.28)), half = Math.tan(want / 2), look = t - Math.atan(0.42 * half);   // the cue ball sits in the lower part of the picture
    const eye = [c[0] - ux * d * Math.cos(t), c[1] - uy * d * Math.cos(t), this.T.R + d * Math.sin(t)]; return { eye, at: [eye[0] + ux * Math.cos(look), eye[1] + uy * Math.cos(look), eye[2] - Math.sin(look)], up: [0, 0, 1], fov: clamp(2 * Math.atan(half / Math.max(0.3, F.h)), 0.3, 1.6), shift: [F.x, F.y] };
  }
  // From one view to the next the camera walks round the table, the short way, instead of passing through it.
  #camera(t) {
    const q = this.#target(), b = this.blend; if (!b) return q; const A = (b.a ??= orbit(b.from)), B = orbit(q); b.turn ??= wrap(B.az - A.az); const by = b.turn + wrap(B.az - A.az - b.turn), u = (t - b.t) / (b.s * (1 + 0.7 * Math.abs(b.turn) / Math.PI)); if (u >= 1) { this.blend = null; return q; }
    const k = smooth(clamp(u, 0, 1)), m = (x, y) => x.map((v, i) => mix(v, y[i], k)), el = mix(A.el, B.el, k), az = A.az + by * k, d = mix(A.d, B.d, k), at = m(A.at, B.at), ce = Math.cos(el), se = Math.sin(el); this.dirty = true;
    return { eye: [at[0] - d * ce * Math.cos(az), at[1] - d * ce * Math.sin(az), at[2] + d * se], at, up: [se * Math.cos(az), se * Math.sin(az), ce], fov: mix(b.from.fov, q.fov, k), shift: m(b.from.shift, q.shift) };
  }

  // ---- drawing
  touch() { this.dirty = true; if (!this.running || now() - this.beatAt > 1) this.#frame(); }   // a phone may drop the frame that was asked for: ask again
  #frame() { this.running = true; this.beatAt = now(); cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(() => this.#tick()); }
  #tick() {
    const t = now(), dt = Math.min(0.05, t - (this.last ?? t)); if (this.last !== undefined && (this.phase === "play" || this.blend)) this.#pace(t - this.last); this.last = t; this.dirty = false;
    try { this.#step(t, dt); if (this.scene) this.#draw(t, dt); this.faults = 0; } catch (e) { this.#fault(e); }
    if (this.dirty) this.#frame(); else { this.running = false; this.last = undefined; clearTimeout(this.keepTimer); if (this.phase === "aim") this.keepTimer = setTimeout(() => this.#leave(), 400); }   // iOS can end the app without a word, so the aim is kept whenever the picture comes to rest
  }
  // One bad frame is skipped. After five in a row the stroke is ruled on without the rest of its playback. The last fault is kept for the next log.
  #fault(e) {
    const f = { message: e.message, stack: String(e.stack).slice(0, 600), phase: this.phase, game: this.st?.game, build: window.BUILD, at: new Date().toISOString() }; this.faults = (this.faults ?? 0) + 1; this.dirty = this.faults < 5; if (this.faults > 1 && this.faults !== 5) return;
    relay().error("frame", f); console.error(e); try { localStorage.setItem("cues-fault", JSON.stringify(f)); } catch { /* private mode */ } if (this.faults === 5 && this.phase === "play") try { this.#finish(); } catch (e) { console.error(e); }
  }
  // Frames that come late, against the shortest recent one: a phone saving power runs at half rate, which is not late. When a
  // quarter of them are, the picture gets fewer pixels, and the loupes are redrawn in turn instead of all in one frame.
  #pace(h) {
    if (h > 0.25 || h < 0.004) return; this.beat = Math.min(this.beat * 1.002, h); const late = h > 1.6 * Math.max(this.beat, 0.0125); this.slow = this.slow * 0.97 + (late ? 0.03 : 0);
    const f = (this.frames ??= { n: 0, late: 0, worst: 0 }); f.n++; f.late += late; f.worst = Math.max(f.worst, h); if (this.slow > 0.25 && (this.scale > 1 || !this.lean)) { this.scale = Math.max(1, this.scale * 0.85); this.lean = true; this.slow = 0; relay().log("fewer pixels", { scale: +this.scale.toFixed(2) }); }
  }
  #step(t, dt) {
    if (this.phase === "show") { const q = this.show, u = clamp((t - q.t) / 0.75, 0, 1); this.shot.aim = q.from + q.by * smooth(u); this.pull = t - q.t > 0.9 ? clamp((t - q.t - 0.9) / 0.45, 0, 1) * (0.2 + 0.6 * q.shot.V / this.T.cue.vMax) : 0; this.dirty = true; if (t - q.t > 1.45) { const p = this.pull; this.shot.aim = q.shot.aim; this.pull = p; this.#strike(q.shot, this.call); } }
    if (this.phase === "strike") { this.dirty = true; if (t - this.hitAt.t > 0.085) { const V = this.rec.shot.V / this.T.cue.vMax; this.sound.play("cue", 0.15 + 0.7 * V); this.setPhase("play"); this.cueGone = t; } return; }
    if (this.phase === "play") {
      const r = this.rec; this.dirty = true; this.clock += dt * this.rate; poseAt(r, this.clock, this.E, this.pose, this.holes);
      while (this.nextEvent < r.out.events.length && r.out.events[this.nextEvent].t <= this.clock) { const e = r.out.events[this.nextEvent++]; if (this.rate < 4 || e.drop !== undefined) this.sound.event(e, this.T, Math.max(0, dt - (this.clock - e.t) / this.rate)); }
      if (this.clock >= r.duration + (r.kind === "replay" ? 0.3 : 0.1)) { if (r.kind !== "replay") poseAt(r, r.duration, this.E, this.pose, this.holes); this.#finish(); }
      if (this.phase === "play") this.#keepUp(t, dt);
    }
  }
  #look() {                                                             // plays the stroke ahead for the guide and the loupe
    if (this.placing) { this.stale = false; this.#lines(this.pre, this.set.guide); return; }
    const { st, E } = this, shot = this.full(), G = this.set.guide, rack = st.phase === "break" || (st.game === "snooker" && !st.shots), after = G === "off" ? 0.02 : rack ? 0.15 : G === "long" ? 3 : 0.35;
    const c = this.call, p = (this.pre = preview(E, st, shot, after, { ball: R.needsPocket(st) ? 8 : c.ball, sure: c.pocket !== undefined, on: R.legal(st, c) })); this.stale = false; this.looked = true;
    if (this.turned && c.pocket === undefined && p.ball >= 0 && p.ball !== c.ball) delete c.ball; this.turned = false;   // aimed at another ball by hand: that one is meant now
    this.spots = G === "off" || !this.set.marks ? [] : contacts(E, st, p).filter(n => c.pocket === undefined || (n.pocket === c.pocket && p.ball === this.target)); const i = R.needsPocket(st) || R.mustCall(st) ? this.target : undefined; this.autoPocket = i === undefined ? undefined : nearPocket(this.T, st.balls, i);
    if (i !== undefined && p.ball === i) { let b = 9; for (let k = 0; k < 6; k++) { const [hx, hy] = this.T.drops[k], a = Math.abs(wrap(Math.atan2(hy - st.balls.y[i], hx - st.balls.x[i]) - p.onDir)); if (a < b) { b = a; this.autoPocket = k; } } }
    this.#lines(p, G); this.notify();
  }
  #lines(p, G) {
    const out = [], up = [], show = () => { this.clothLines = out.length / 12; this.scene.setLines([...out, ...up]); }, { st, T } = this, s = st.balls, c = [s.x[st.cue], s.y[st.cue]], z = T.R, balls = R.GAMES[st.game].balls;
    if (G !== "off" && (st.game === "eight" || st.game === "nine") && st.phase !== "break") for (const i of R.legal(st)) circle(out, s.x[i], s.y[i], T.R * 1.45, 0.0012, CHALK, 0.55, 0.0014, 28);
    if (st.inHand) { circle(out, ...c, T.R * 1.7, 0.0022, GOLD, 0.9, 0.0014, 32); if (st.inHand === "kitchen") polyline(out, Array.from({ length: 31 }, (_, k) => [T.L / 4, T.W * k / 30]), 0.0014, GOLD, 0.6, { dash: 0.03 }); }
    const k = this.call.pocket ?? (R.needsPocket(st) || R.mustCall(st) ? this.autoPocket : undefined), i = this.target, far = (p, q, l) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); return p.map((v, j) => v + (q[j] - v) * l / d); };
    if (k !== undefined) { const [x, y, r] = this.holes[k]; circle(out, x, y, r + 0.013, 0.004, GOLD, 0.95, T.railZ + 0.008, 40); }
    if (i !== undefined && T.pockets && st.phase !== "break" && (k !== undefined || (G !== "off" && this.call.ball === i))) circle(out, s.x[i], s.y[i], T.R * 1.5, 0.0024, GOLD, 0.95, 0.0015, 32);
    if (G !== "off" && i !== undefined && this.call.pocket !== undefined) { const b = [s.x[i], s.y[i]], h = T.drops[k]; polyline(out, Array.from({ length: 81 }, (_, j) => far(b, h, T.R * 1.5 + (Math.hypot(h[0] - b[0], h[1] - b[1]) - T.R * 1.5) * j / 80)), 0.0014, GOLD, 0.7, { dash: 0.02 }); }   // the line the ball has to take
    if (this.placing) { const b = this.placing.ball; if (b !== undefined && G !== "off") polyline(out, [far(c, [s.x[b], s.y[b]], T.R * 1.7), [s.x[b], s.y[b]]], 0.0014, CHALK, 0.6); show(); return; }
    if (G === "off") { show(); return; }
    polyline(out, p.path, 0.0014, CHALK, 0.85); const g = p.ghost;
    if (g) {
      circle(up, ...g, T.R, 0.0011, CHALK, 0.9, z, 36); const css = linear(balls[p.ball].css), m = Math.max(...css), tone = css.map(v => 0.10 + 0.9 * v / Math.max(0.12, m)), short = G === "short";
      polyline(out, p.on, 0.0022, tone, 0.95, short ? { max: 0.22 } : {}); polyline(out, p.then, 0.0012, CHALK, 0.5, short ? { max: 0.14 } : { dash: 0.02 });
      if (!short && this.set.marks && p.pocket >= 0 && (p.pocket !== k || p.ball === i)) { const [x, y, r] = this.holes[p.pocket]; circle(out, x, y, r + 0.011, 0.003, [0.35, 1, 0.45], 0.9, T.railZ + 0.008, 40); } if (!short && p.cueDown >= 0) { const [x, y, r] = this.holes[p.cueDown]; circle(out, x, y, r + 0.018, 0.003, [1, 0.12, 0.08], 0.9, T.railZ + 0.008, 40); }
    } else if (p.path.length) circle(up, ...p.path.at(-1), T.R, 0.0011, CHALK, 0.5, z, 36);
    show();
  }
  // the axis the cue lies on, and the point where its leather meets the ball
  #cue(shot, back) {
    const { T } = this, s = this.st.balls, i = this.st.cue, a = shot.aim, e = shot.elev, ce = Math.cos(e), se = Math.sin(e), dir = [Math.cos(a) * ce, Math.sin(a) * ce, -se], right = [Math.sin(a), -Math.cos(a), 0], up = [Math.cos(a) * se, Math.sin(a) * se, ce], c = [s.x[i], s.y[i], T.R];
    const h = Math.sqrt(1 - shot.side ** 2 - shot.vert ** 2), k = 1 + T.cue.dome / T.R, at = (r, v, d) => c.map((x, j) => x + T.R * (right[j] * r + up[j] * v) + dir[j] * d);
    return { dir, right, up, c, at, touch: at(shot.side, shot.vert, -T.R * h), tip: at(shot.side * k, shot.vert * k, -(T.R + T.cue.dome) * h + T.cue.dome - back) };
  }
  #draw(t, dt) {
    const { phase: P, st, main } = this, aiming = P === "aim"; if (st && aiming && (this.stale || !this.pre)) this.#look();
    main.resize(this.scale); this.cam = this.#camera(t); const opt = { lines: aiming || P === "show" };
    if (st && !this.placing && ["aim", "show", "strike"].includes(P)) { const s = this.full(), back = P === "strike" ? (0.02 + 0.24 * this.hitAt.pull) * (1 - clamp((t - this.hitAt.t) / 0.085, 0, 1) ** 2) : 0.02 + 0.24 * this.pull; opt.cue = this.#cue(P === "aim" ? s : { ...this.shot, elev: s.elev }, back); }
    else if (P === "play" && this.rec.kind === "live" && t - this.cueGone < 0.85) { const q = t - this.cueGone, V = this.rec.shot.V, far = 0.03 + 0.012 * V, back = 1.1 * Math.max(0, (q - 0.25) / 0.6) ** 2 - far * (1 - Math.exp(-q * 0.5 * V / far)); if (back < 0.75 * this.zoom) opt.cue = this.#cue(this.rec.shot, back); }   // the cue follows through, then draws back until it is out of the picture
    main.draw(this.cam, this.pose, opt); if (!aiming || !this.pre || this.placing || this.stand) return;
    const size = this.canvas.clientWidth + this.tipCanvas.clientWidth + this.overCanvas.clientWidth / 1000; if (this.looked || size !== this.loupeSize) this.due = new Set(["tip", "hit", "over"]); this.loupeSize = size; this.looked = false;   // the loupes change only with the aim
    if (!this.set.over) this.due.delete("over"); const order = (this.order ??= ["tip", "hit", "over"]), list = order.filter(k => this.due.has(k)).sort((a, b) => (b === this.held) - (a === this.held));   // the one under the finger first, then the one drawn longest ago
    for (const k of this.lean ? list.slice(0, this.held ? 2 : 1) : list) { order.push(...order.splice(order.indexOf(k), 1)); this.due.delete(k); if (k === "over") this.#overhead(dt); else this.#loupe(k); } if (this.due.size) this.dirty = true;
  }
  get loupeScale() { return this.scale * (devicePixelRatio >= 2 ? 1.2 : 1.6); }
  // From straight above: the object ball and the stretch to the pocket or cushion it is heading for. Up is the way the white travels.
  #overhead(dt) {
    const { T, pre, st } = this, s = st.balls, called = this.call.pocket, i = called !== undefined ? this.target : pre.ball >= 0 ? pre.ball : pre.near?.ball, off = this.set.guide === "off", rack = st.phase === "break" || (st.game === "snooker" && !st.shots); this.overCanvas.parentElement.classList.toggle("none", i === undefined); if (i === undefined) { this.area = null; return; }
    const x = s.x[i], y = s.y[i], th = rack ? pre.dir : called !== undefined && pre.ball !== i ? Math.atan2(T.drops[called][1] - y, T.drops[called][0] - x) : pre.ball >= 0 ? pre.onDir : pre.near.line, ux = Math.cos(th), uy = Math.sin(th), gap = (p, u, a, b) => (u > 1e-9 ? (b - p) / u : u < -1e-9 ? (a - p) / u : Infinity), run = Math.max(0, Math.min(gap(x, ux, T.R, T.L - T.R), gap(y, uy, T.R, T.W - T.R)));
    let hole = null, best = 0.35; for (let k = 0; k < (rack ? 0 : T.pockets); k++) { const [hx, hy] = T.drops[k], a = Math.abs(wrap(Math.atan2(hy - y, hx - x) - th)) ; if (a < best) { best = a; hole = [hx, hy]; } }
    if (called !== undefined) hole = T.drops[called].slice(0, 2); const pts = [[x, y]]; if (hole) pts.push(hole); if (!hole || (!off && called === undefined)) pts.push([x + ux * run, y + uy * run]);   // with the guide off, the picture does not give the direction away when a pocket is near it
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, want = { x: cx, y: cy, r: Math.max(0.2, ...pts.map(p => Math.hypot(p[0] - cx, p[1] - cy) + 0.1)), up: pre.dir };
    const a = this.area, k = a && a.ball === i ? 1 - Math.exp(-10 * dt) : 1, to = { ball: i, len: Math.max(run, 0.1) }; for (const q of ["x", "y", "r"]) to[q] = a ? mix(a[q], want[q], k) : want[q]; to.up = a ? a.up + wrap(want.up - a.up) * k : want.up;
    if (Math.hypot(to.x - want.x, to.y - want.y) + Math.abs(to.r - want.r) > 0.002 || Math.abs(wrap(to.up - want.up)) > 0.003) this.due.add("over"); this.area = to;
    const l = this.lens ?? { z: 1, x: 0, y: 0 }, x0 = to.x + l.x, y0 = to.y + l.y; this.over.resize(this.loupeScale); this.over.draw({ eye: [x0, y0, 4], at: [x0, y0, 0], up: [Math.cos(to.up), Math.sin(to.up), 0], fov: 2 * Math.atan(to.r * l.z / 4) }, this.pose, { lines: true, clear: true, bold: 1.1 });
  }
  #loupe(which) {
    const { st, T, pose, pre } = this, s = st.balls, R0 = T.R, shot = this.full(), q = this.#cue(shot, 0), res = this.loupeScale;
    const room = (x, y, a, far) => { const ux = -Math.cos(a), uy = -Math.sin(a); let d = far; if (ux) d = Math.min(d, ((ux > 0 ? T.L : 0) - x) / ux); if (uy) d = Math.min(d, ((uy > 0 ? T.W : 0) - y) / uy); return Math.max(R0, d); };
    const S = (v, svg, p) => { const a = v.place(p), w = v.canvas.clientWidth || 1, h = v.canvas.clientHeight || 1; return a ? [a[0] / w * 100, a[1] / h * 100] : [-99, -99]; }, A = (svg, id, o) => { const e = svg.querySelector(id); for (const k in o) e.setAttribute(k, typeof o[k] === "number" ? o[k].toFixed(2) : o[k]); };
    if (which === "tip") {                                             // the white from behind the cue
      const far = 0.55, tip = this.tip, behind = []; for (let i = 0; i < s.n; i++) if (i !== st.cue && s.st[i] !== GONE && (s.x[i] - q.c[0]) * Math.cos(shot.aim) + (s.y[i] - q.c[1]) * Math.sin(shot.aim) < 0) behind.push(i);
      tip.resize(res); tip.draw({ eye: q.c.map((v, i) => v - q.dir[i] * far), at: q.c, up: q.up, fov: 2 * Math.atan(1.3 * R0 / far), near: Math.max(0.02, far - room(q.c[0], q.c[1], shot.aim, far) / Math.max(0.2, Math.cos(shot.elev))) }, pose, { hide: behind, clear: true, near: true });
      const g = this.tipSvg, c = S(tip, g, q.at(0, 0, -R0)), m = S(tip, g, q.at(MISCUE, 0, -R0 * 0.866)), d = S(tip, g, q.touch), ax = q.tip.map((v, i) => v + q.dir[i] * 0), a = S(tip, g, ax), e = S(tip, g, ax.map((v, i) => v + q.right[i] * T.cue.tip));
      A(g, ".mis", { cx: c[0], cy: c[1], r: m[0] - c[0] }); A(g, ".tip", { cx: a[0], cy: a[1], r: e[0] - a[0] }); A(g, ".dot", { cx: d[0], cy: d[1] }); A(g, ".vert", { x1: c[0], x2: c[0] }); A(g, ".level", { y1: c[1], y2: c[1] }); return;
    }
    // the object ball from along the white's path
    const hit = pre.ball >= 0, i = hit ? pre.ball : pre.near?.ball, H = this.hitSvg; H.classList.toggle("none", i === undefined); if (i === undefined) { this.hitWidth = 0; return; }
    const o = [s.x[i], s.y[i], R0], dir = hit ? pre.dir : pre.near.dir, gh = hit ? pre.ghost : pre.near.at, back = 0.6, lift = 0.10, v = this.hit, eye = [o[0] - Math.cos(dir) * back * Math.cos(lift), o[1] - Math.sin(dir) * back * Math.cos(lift), R0 + back * Math.sin(lift)], right = [Math.sin(dir), -Math.cos(dir), 0];
    v.resize(res); v.draw({ eye, at: o, up: [0, 0, 1], fov: 2 * Math.atan(2.7 * R0 / back), near: Math.max(0.02, back - room(o[0], o[1], dir, back)) }, pose, { hide: [st.cue], lines: this.set.guide === "off" ? 0 : this.clothLines, clear: true, near: true });
    const G = [...gh, R0], gc = S(v, H, G), ge = S(v, H, G.map((x, k) => x + right[k] * R0)), oc = S(v, H, o), oe = S(v, H, o.map((x, k) => x + right[k] * R0)); this.hitWidth = (oe[0] - oc[0]) / R0; // units per metre
    A(H, ".ghost", { cx: gc[0], cy: gc[1], r: ge[0] - gc[0] }); A(H, ".vert", { x1: oc[0], x2: oc[0], y1: oc[1] - 24, y2: oc[1] + 24 }); const cp = hit ? S(v, H, G.map((x, k) => (x + o[k]) / 2)) : [-99, -99]; A(H, ".dot", { cx: cp[0], cy: cp[1] });
    const list = hit ? this.spots.slice(0, 4) : []; for (let k = 0; k < 4; k++) { const n = list[k], p = n ? S(v, H, [o[0] - R0 * Math.cos(n.line), o[1] - R0 * Math.sin(n.line), R0]) : [-99, -99]; A(H, `.p${k}`, { cx: p[0], cy: p[1], class: `pocket p${k}${n && Math.abs(n.off) < n.half * 0.85 ? " on" : ""}` }); }
  }

  // ---- what the buttons show
  get tipText() { const { side, vert } = this.shot, p = (v) => Math.round(Math.abs(v) / (MISCUE - 0.01) * 100), a = []; if (p(vert) > 1) a.push(`${vert > 0 ? "Top" : "Draw"} ${p(vert)}%`); if (p(side) > 1) a.push(`${side > 0 ? "right" : "left"} ${p(side)}%`); const t = a.join(", "); return t ? t[0].toUpperCase() + t.slice(1) : "Centre ball"; }
  get hitText() {
    const p = this.pre; if (!p) return ""; if (p.ball < 0) { const n = p.near, mm = (d) => (d < 0.1 ? `${(d * 1000).toFixed(d < 0.01 ? 1 : 0)} mm` : `${Math.round(d * 100)} cm`); return !n ? "No ball on this line" : n.miss > 0 ? `Misses by ${mm(n.miss)}` : `Stops ${mm(n.short)} short`; }
    const full = 1 - Math.abs(p.off), name = [[1, "Full ball"], [0.75, "¾ ball"], [0.5, "½ ball"], [0.25, "¼ ball"]].find(([v]) => Math.abs(full - v) < 0.012)?.[1] ?? `${Math.round(full * 100)}% of the ball`, deg = p.cut * 180 / Math.PI; return deg < 0.5 || this.set.guide === "off" ? name : `${name}, cut ${deg < 10 ? deg.toFixed(1) : Math.round(deg)}° ${p.off > 0 ? "left" : "right"}`;
  }
  snapshot() {
    const { st } = this; if (!st) return { phase: this.phase, set: this.set, saved: this.saved }; const call = this.canAim ? this.#called() : this.call, left = (l) => l.filter(i => st.balls.st[i] !== GONE);
    const rows = st.game === "eight" && st.groups ? [0, 1].map(p => { const g = R.groupLeft(st, p); return g.length ? g : [8]; }) : null, common = st.game === "nine" ? left([1, 2, 3, 4, 5, 6, 7, 8, 9]) : null;
    const eight = R.needsPocket(st), named = this.canAim && call.pocket !== undefined && call.ball !== undefined && (this.call.pocket !== undefined || !eight) ? R.nameOf(st, call.ball) : "", aim = named && `${eight ? "The 8" : named[0].toUpperCase() + named.slice(1)} in the ringed pocket`;
    return { lens: !!this.lens, phase: this.placing ? "place" : this.canAim && this.stand ? "stand" : this.phase, set: this.set, saved: this.saved, called: eight ? "" : aim, hint: this.canCall && !st.inHand && !this.set.knowsCalls && !eight, game: st.game, who: this.who, names: this.names, strokes: this.strokes, scores: st.scores, turn: st.turn, brk: st.brk, status: this.phase === "think" ? "Computer is thinking" : this.phase === "show" && call.pocket !== undefined ? `Going for the ${call.ball ?? 8}` : eight && aim ? aim : this.push ? "Push out: anything goes" : R.status(st, call), message: this.message, rows, common, fouls: st.fouls, innings: st.innings, target: st.target,
      inHand: this.phase === "aim" && !!st.inHand, canPush: this.canAim && !!st.canPush, push: this.push, choice: this.phase === "choice" ? st.choice : null, over: this.phase === "over" ? st.over : null, tipText: this.tipText, hitText: this.hitText, V: this.T ? (this.pull ? this.speed(this.pull) : 0) : 0, pull: this.pull, elev: this.full().elev, raised: this.shot.elev, canReplay: !!this.rec && ["aim", "choice", "over"].includes(this.phase), canUndo: !!this.undo && this.who !== "computer" && ["aim", "choice", "over"].includes(this.phase), replaying: this.phase === "play" && this.rec?.kind === "replay", fast: this.phase === "play" && this.rate > 3, stats: this.stats[st.game], high: st.high, shots: st.shots };
  }
}
