// game.js: Lantern Maze. A maze in the dark, lit by Reciprocal HRC (engine/, vendored from oaustegard/experiments
// reciprocal-hrc-wgsl/web). The write-up, tests and stills live in oaustegard/experiments lantern-maze/.
//
// Each frame: shapes (player's flashlight, dropped lamps, exit, pickups) + the maze's walls as a paint layer ->
// scene buffers -> HRC fluence on an N x N grid. Then a `lift` pass adds the light of lamps raised on poles, which
// the 2D engine cannot carry: a raised lamp sits at height h above walls of height H, so a floor point is lit
// unless a wall lies within d * H / h of it along the line to the lamp (d the floor distance), and every wall top
// in reach is lit. The same pass keeps `seen`, the brightest light each cell has had, which the display draws
// as a faint map of where you have been. The display pass redraws the shapes at screen resolution.
import { HRC } from "./engine/hrc.js";
import { MATERIAL, SCENE } from "./engine/raster.js";
import { PAINT_N, encodeShapes, circle, ring, lamp, wall } from "./engine/scenes.js";
import { rng, makeMaze } from "./maze.js";
import * as MON from "./monsters.js";

const BUILD = "2026-12-21-a";   // keep equal to build.json
const relay = window.Relay?.start?.({ page: "lantern-maze", build: BUILD }) ?? null;
const log = (m, a) => { try { relay?.log?.(m, a); } catch {} };
fetch("build.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((b) => {
  if (b?.build && b.build !== BUILD) location.reload();
}).catch(() => {});

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const STILL = qs.get("still") === "1";
const OFFSCREEN = STILL || qs.get("offscreen") === "1";
const MAX_RAISED = 16;
const OPEN = qs.get("open") === "1";
let MONSTERS = qs.get("mode") === "monsters";   // the monsters variant: see README, "Monsters"

// ------------------------------------------------------------------------------------------------ tuning

const T = {
  exposure: +(qs.get("exp") || 0.55),
  flash: { rgb: [1, 0.9, 0.74], k: 420, gap: 0.55 },    // gap: the hood's opening, radians
  lampRGB: [1, 0.66, 0.32], lampK: 170,
  poleRGB: [0.75, 0.85, 1],                            // a raised lamp burns cooler, so you can tell them apart
  lift: +(qs.get("lift") || 1.0),                      // raised-lamp brightness, relative
  fog: +(qs.get("fog") || 0.3),                        // absorption of the air, per cell: light dies out in a few cells
  speed: 2.6,                                          // cells a second
};

// ------------------------------------------------------------------------------------------------ shaders

// game uniform, shared by the lift pass and the display. info: torch on, item count, won, -
// marks: raised lamps (position, colour) from 0, items (position + size + kind, colour) from 2 * MAX_RAISED.
// Item kinds (.w): 0 pickup, 1 exit, 2 monster, 3 hole
const MAX_ITEMS = 64;   // pickups, the exit, and in monsters mode the monsters and holes
const GSTRUCT = /* wgsl */ `
struct G { N: f32, PN: f32, nRaised: f32, H: f32, h: f32, reach: f32, liftK: f32, cell: f32, player: vec4f, info: vec4f }
const ITEMS = ${2 * MAX_RAISED};
`;

const LIFT = GSTRUCT + /* wgsl */ `
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var<storage, read> paintE: array<vec4f>;
@group(0) @binding(2) var<storage, read> raised: array<vec4f>;
@group(0) @binding(3) var<storage, read> grad: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> lift: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> seen: array<vec4f>;

fn isWall(p: vec2f) -> bool {
  let n = i32(g.PN);
  let q = clamp(vec2i(floor(p * g.PN)), vec2i(0), vec2i(n - 1));
  return paintE[q.y * n + q.x].w > 0.5;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let N = u32(g.N);
  if (id.x >= N || id.y >= N) { return; }
  let p = (vec2f(id.xy) + 0.5) / g.N;
  let k = id.y * N + id.x;
  let top = isWall(p);
  let z = select(0.0, g.H, top);
  let stepw = 0.75 / g.PN;
  var acc = vec3f(0.0);
  for (var i = 0; i < i32(g.nRaised); i++) {
    let L = raised[2 * i].xy;
    let v = L - p; let d = length(v);
    if (d > g.reach) { continue; }
    var vis = 1.0;
    if (!top && d > 1e-5) {
      // a wall at floor distance w from p blocks the ray up to the lamp when h * w / d < H
      let wmax = d * g.H / g.h;
      let dir = v / d;
      var w = 0.5 * stepw;
      loop {
        if (w > wmax) { break; }
        if (isWall(p + dir * w)) { vis = 0.0; break; }
        w += stepw;
      }
    }
    let dh = g.h - z;
    let r2 = d * d + dh * dh;
    let fade = 1.0 - smoothstep(0.65 * g.reach, g.reach, d);
    acc += raised[2 * i + 1].xyz * (vis * fade * g.liftK * dh / (r2 * sqrt(r2)));
  }
  lift[k] = vec4f(acc, 0.0);
  let tot = max(grad[k].xyz, vec3f(0.0)) / (2.0 * 3.14159265) + acc;
  let l = max(tot.x, max(tot.y, tot.z));
  // the floor you stand on counts as seen, even where your own torch's hood kept it dark
  let here = select(0.0, 0.5, length(p - g.player.xy) < 1.6 * g.player.w);
  seen[k] = vec4f(max(seen[k].x, max(l, here)), 0.0, 0.0, 0.0);
}
`;

const fetchFn = (fn, buf) => /* wgsl */ `
fn ${fn}(x: i32, y: i32) -> vec3f { let n = i32(u.N); return ${buf}[clamp(y, 0, n - 1) * n + clamp(x, 0, n - 1)].xyz; }
fn ${fn}B(p: vec2f) -> vec3f {
  let gp = p * u.N - 0.5; let g0 = floor(gp); let f = gp - g0; let i = vec2i(g0);
  return mix(mix(${fn}(i.x, i.y), ${fn}(i.x + 1, i.y), f.x), mix(${fn}(i.x, i.y + 1), ${fn}(i.x + 1, i.y + 1), f.x), f.y);
}`;

const DISPLAY = MATERIAL + GSTRUCT + /* wgsl */ `
@group(0) @binding(4) var<storage, read> grad: array<vec4f>;
@group(0) @binding(5) var<storage, read> lift: array<vec4f>;
@group(0) @binding(6) var<storage, read> seen: array<vec4f>;
@group(0) @binding(7) var<uniform> g: G;
@group(0) @binding(8) var<storage, read> raised: array<vec4f>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
` + fetchFn("gradAt", "grad") + fetchFn("liftAt", "lift") + fetchFn("seenAt", "seen") + /* wgsl */ `
fn aces1(x: f32) -> f32 { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
fn tonemap(x: vec3f) -> vec3f {
  let L = max(x.x, max(x.y, x.z));
  if (L <= 1e-6) { return vec3f(0.0); }
  let t = aces1(L);
  return mix(x * (t / L), vec3f(t), 0.55 * smoothstep(2.0, 16.0, L));
}
fn srgb(c: vec3f) -> vec3f { return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, 12.92 * c, c <= vec3f(0.0031308)); }
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453); }
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = pos.xy / u.res;
  let m = material(p, 1.0 / u.res);
  let fl = max(gradAtB(p), vec3f(0.0)) / (2.0 * PI) + max(liftAtB(p), vec3f(0.0));
  let op = 1.0 - m.T;
  let opa = max(op.x, max(op.y, op.z));
  var col = op * (m.e + u.albedo * fl) + (1.0 - op) * fl;
  col = tonemap(col * u.exposure);
  // where light has been: floor a breath above black, walls a little more, so the explored maze reads as a map
  let mem = sqrt(clamp(seenAtB(p).x * u.exposure * 4.0, 0.0, 1.0));
  col = max(col, mem * mix(vec3f(0.0035, 0.0045, 0.007), vec3f(0.02, 0.026, 0.04), opa));
  // things on the floor (pickups, the exit) give no light of their own: they show where light falls on them
  let lum = max(fl.x, max(fl.y, fl.z));
  for (var i = 0; i < i32(g.info.y); i++) {
    let it = raised[ITEMS + 2 * i]; let ic = raised[ITEMS + 2 * i + 1].xyz;
    let q = abs(p - it.xy);
    let kind = i32(it.w + 0.5);
    let aa = 1.5 / u.res;
    if (kind == 3) {        // a hole: black, with a faint rim; it shows only where light reaches it
      let d = length(p - it.xy);
      let seenHere = smoothstep(0.0, 0.004, lum);
      let disc = 1.0 - smoothstep(it.z - aa, it.z, d);
      let rim = (1.0 - smoothstep(0.0, 2.0 * aa, abs(d - it.z))) * 0.35;
      col = mix(col, vec3f(0.0), disc * seenHere);
      col += tonemap(vec3f(0.55, 0.5, 0.44) * lum * 2.0 * u.exposure) * rim * seenHere;
      continue;
    }
    if (kind == 2) {        // a monster: a dark rounded body whose two eyes catch the light
      let r = (p - it.xy) / it.z;
      let body = 1.0 - smoothstep(1.0 - aa / it.z, 1.0, length(vec2f(r.x, r.y * 1.15)));
      // two narrow, slanted slits that catch the light; the body itself drinks it
      let ex = vec2f(abs(r.x) - 0.34, r.y + 0.2 + 0.25 * (abs(r.x) - 0.34));
      let eye = 1.0 - smoothstep(0.1 - aa / it.z, 0.1, length(vec2f(ex.x * 0.75, ex.y * 2.2)));
      let seenHere = smoothstep(0.0, 0.004, lum);
      let edge = smoothstep(0.55, 1.0, length(vec2f(r.x, r.y * 1.15)));
      col = mix(col, tonemap(ic * lum * (0.04 + 0.1 * edge) * u.exposure), body * seenHere);
      col = mix(col, tonemap(vec3f(1.0, 0.62, 0.25) * (0.02 + lum) * 6.0 * u.exposure), eye * seenHere);
      continue;
    }
    var a = 0.0;
    if (kind == 1) {        // the exit: a framed square
      let s = max(q.x, q.y);
      a = (1.0 - smoothstep(it.z - aa, it.z, s)) * select(0.45, 1.0, s > 0.72 * it.z);
    } else {                // a pickup: a small diamond
      a = 1.0 - smoothstep(it.z - aa, it.z, q.x + q.y);
    }
    let v = tonemap(ic * lum * 2.5 * u.exposure);
    col = mix(col, v, a);
  }
  // lamps on poles: a point of light above the walls
  for (var i = 0; i < i32(g.nRaised); i++) {
    let d = length(p - raised[2 * i].xy) / g.cell;
    col += raised[2 * i + 1].xyz * (0.9 * smoothstep(0.1, 0.06, d) + 0.18 * exp(-d * d * 40.0));
  }
  // the player: a thin ring, always drawn, so you know where you stand in the dark
  let dp = length(p - g.player.xy);
  let rim = 1.0 - smoothstep(0.0, 1.5 / u.res, abs(dp - g.player.w));
  col = mix(col, vec3f(1.0, 0.78, 0.42), 0.55 * rim);
  col = srgb(clamp(col, vec3f(0.0), vec3f(1.0)));
  col += (hash(pos.xy) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}
`;

// probe: the light at up to MAX_PROBES points (the monsters), read back to the CPU. pos[i].z > 0.5 marks a used
// slot; out[i].x is the brightest channel of HRC fluence / 2pi plus lift, the same total the lift pass keeps
const MAX_PROBES = 32;
const PROBE = GSTRUCT + /* wgsl */ `
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var<storage, read> grad: array<vec4f>;
@group(0) @binding(2) var<storage, read> lift: array<vec4f>;
@group(0) @binding(3) var<storage, read> pos: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> out: array<vec4f>;

@compute @workgroup_size(${MAX_PROBES})
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= ${MAX_PROBES}u) { return; }
  let q = pos[i];
  if (q.z < 0.5) { out[i] = vec4f(-1.0, 0.0, 0.0, 0.0); return; }
  let n = i32(g.N);
  let c = clamp(vec2i(floor(q.xy * g.N)), vec2i(0), vec2i(n - 1));
  let k = c.y * n + c.x;
  let tot = max(grad[k].xyz, vec3f(0.0)) / (2.0 * 3.14159265) + lift[k].xyz;
  out[i] = vec4f(max(tot.x, max(tot.y, tot.z)), 0.0, 0.0, 1.0);
}
`;

// ------------------------------------------------------------------------------------------------ the maze

function paintWalls(maze, pe, ps) {
  pe.fill(0); ps.fill(0);
  for (const [x0, y0, x1, y1] of maze.rects) {
    const X0 = Math.max(0, Math.round(x0 * PAINT_N)), X1 = Math.min(PAINT_N, Math.round(x1 * PAINT_N));
    const Y0 = Math.max(0, Math.round(y0 * PAINT_N)), Y1 = Math.min(PAINT_N, Math.round(y1 * PAINT_N));
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
      const k = (y * PAINT_N + x) * 4; pe[k + 3] = 1; ps[k] = ps[k + 1] = ps[k + 2] = 1e9;
    }
  }
}

// ------------------------------------------------------------------------------------------------ state

const LEVELS = [7, 9, 11, 13, 15, 17];
// rows [x, y, size, kind] drawn after the pickups and the exit: holes (3), then monsters (2), in monsters mode
let extraItems = [];
// light readback for the monsters: setProbes() says where to measure, probeLight() returns the last values
// measured (undefined for a point with no reading yet). gen changes when the points are re-placed, so a
// readback that was in flight for an older set is dropped
const probe = { pos: new Float32Array(MAX_PROBES * 4), n: 0, busy: false, light: [], gen: 0 };
function setProbes(points, fresh = false) {
  probe.pos.fill(0);
  probe.n = Math.min(points.length, MAX_PROBES);
  for (let i = 0; i < probe.n; i++) probe.pos.set([points[i].x, points[i].y, 1, 0], i * 4);
  if (fresh) { probe.gen++; probe.light = []; }
}
const probeLight = () => probe.light;
// monsters mode: dens, pits (holes = pits + dens), the monsters, lives. grace: seconds after a respawn in which
// nothing can catch you, so a monster that followed you to the start does not take two lives at once
const mon = { dens: [], holes: [], monsters: [], lives: 3, over: false, grace: 0, R: Math.random };
const LIVES = 3;

function monItems() {
  const c = state.maze.cell;
  extraItems = MONSTERS ? [
    ...mon.holes.map((h) => [h.x, h.y, h.r, 3]),
    ...mon.monsters.map((m) => [m.x, m.y, 0.3 * c, 2]),
  ] : [];
}

function placeMonsters(level, seed) {
  const maze = state.maze, c = maze.cell;
  if (!MONSTERS) { mon.dens = []; mon.holes = []; mon.monsters = []; setProbes([], true); monItems(); return; }
  const R = rng((seed ^ 0x5bd1e995) >>> 0);
  mon.dens = MON.placeDens(maze, level, R);
  const pits = MON.placePits(maze, R, mon.dens);
  const centre = (k) => ({ x: ((k % maze.n) + 0.5) * c, y: (Math.floor(k / maze.n) + 0.5) * c });
  mon.holes = pits.concat(mon.dens.map((k) => ({ k, ...centre(k), r: 0.22 * c })));
  mon.monsters = MON.makeMonsters(maze, mon.dens);
  mon.R = rng((seed + 1) >>> 0);
  mon.lives = LIVES; mon.over = false; mon.grace = 0;
  setProbes(mon.monsters, true);   // no reading yet: every monster starts frozen
  monItems();
  log("monsters", { dens: mon.dens.length, pits: pits.length });
}

function stepMonsters(dt) {
  const maze = state.maze, p = state.player, c = maze.cell;
  const playerK = Math.min(maze.n - 1, Math.floor(p.y / c)) * maze.n + Math.min(maze.n - 1, Math.floor(p.x / c));
  MON.stepMonsters(mon.monsters, maze, playerK, probeLight(), dt, state.level, mon.R);
  setProbes(mon.monsters);
  monItems();
  mon.grace = Math.max(0, mon.grace - dt);
  if (mon.grace > 0) return;
  const game = { player: p, lives: mon.lives };
  const hit = MON.checkCaught(game, maze, mon.monsters, mon.holes);
  if (!hit.caught) return;
  mon.lives = game.lives; mon.grace = 1.5;
  log("caught", { reason: hit.reason, lives: mon.lives, level: state.level });
  if (mon.lives <= 0) caught();
  else flashMsg(hit.reason === "pit" ? "You fell into a hole. Back to the start." : "Something in the dark caught you. Back to the start.");
  hud();
}

function caught() {
  mon.over = true; state.tEnd = performance.now();
  $("msg").innerHTML = `<b>Caught</b><br>No lives left.<br><button id="again">Try again (Enter)</button>`;
  $("msg").hidden = false;
  $("again").onclick = () => startLevel(state.level, state.seed);
}

function toggleMonsters() {
  MONSTERS = !MONSTERS;
  startLevel(state.level, state.seed);
}
const state = {
  N: +(qs.get("N") || (/iPhone|iPad|Android/.test(navigator.userAgent) ? 256 : 512)),
  level: Math.max(1, +(qs.get("level") || 1)),
  seed: +(qs.get("seed") || Math.floor(Math.random() * 1e9)),
  maze: null, player: { x: 0, y: 0, aim: 0, r: 0.01 }, lamps: 3, poles: 0, placed: [],
  flash: true, won: false, t0: 0, tEnd: 0, dropped: 0,
  keys: new Set(), pointer: null, pointerIn: false, touching: false, aimTo: null,
  resetSeen: true,
};
const pe = new Float32Array(PAINT_N * PAINT_N * 4), ps = new Float32Array(PAINT_N * PAINT_N * 4);
let device, ctx = null, format, hrc, bufs = {}, pipes = {}, groups = {}, offTex = null, busy = false, paintDirty = true;

function startLevel(level, seed) {
  state.level = level; state.seed = seed;
  const n = LEVELS[Math.min(level - 1, LEVELS.length - 1)];
  const maze = state.maze = makeMaze(n, seed, OPEN);
  paintWalls(maze, pe, ps); paintDirty = true;
  const c = maze.cell;
  Object.assign(state.player, { x: maze.start.x, y: maze.start.y, aim: 0, r: Math.min(0.012, 0.2 * c) });
  state.lamps = 3; state.poles = 0; state.placed = []; state.won = false; state.dropped = 0;
  state.t0 = performance.now(); state.tEnd = 0; state.resetSeen = true;
  $("msg").hidden = true;
  placeMonsters(level, seed);
  const url = new URL(location.href); url.searchParams.set("level", level); url.searchParams.set("seed", seed);
  if (MONSTERS) url.searchParams.set("mode", "monsters"); else url.searchParams.delete("mode");
  history.replaceState(null, "", url);
  $("monsters").setAttribute("aria-pressed", MONSTERS ? "true" : "false");
  log("level", { level, n, seed, far: maze.far });
  hud();
}

// ------------------------------------------------------------------------------------------------ actions

const near = (a, b, r) => Math.hypot(a.x - b.x, a.y - b.y) < r;

function nearestPlaced() {
  const c = state.maze.cell, p = state.player;
  let best = null, bd = 0.45 * c;
  for (const l of state.placed) { const d = Math.hypot(l.x - p.x, l.y - p.y); if (d < bd) { bd = d; best = l; } }
  return best;
}

// Space: pick up a lamp you stand by, else put one down
function dropOrTake() {
  if (state.won) return;
  const l = nearestPlaced(), p = state.player;
  if (l) {
    state.placed.splice(state.placed.indexOf(l), 1);
    state.lamps++; if (l.raised) state.poles++;
    log("take", { raised: l.raised });
  } else if (state.lamps > 0) {
    state.placed.push({ x: p.x, y: p.y, raised: false }); state.lamps--; state.dropped++;
    log("drop", { x: +p.x.toFixed(3), y: +p.y.toFixed(3) });
  }
  hud();
}

// R: hoist the lamp you stand by onto a pole, else plant a new lamp on a pole
function raise() {
  if (state.won || state.poles < 1) return;
  const l = nearestPlaced(), p = state.player;
  if (l && !l.raised) { l.raised = true; state.poles--; log("raise", { hoisted: true }); }
  else if (!l && state.lamps > 0 && state.placed.filter((x) => x.raised).length < MAX_RAISED) {
    state.placed.push({ x: p.x, y: p.y, raised: true }); state.lamps--; state.poles--; state.dropped++;
    log("raise", { hoisted: false });
  }
  hud();
}

function toggleFlash() { state.flash = !state.flash; hud(); }

// ------------------------------------------------------------------------------------------------ movement

function collide(p) {
  const r = p.r;
  for (let it = 0; it < 3; it++) {
    for (const [x0, y0, x1, y1] of state.maze.rects) {
      const qx = Math.min(Math.max(p.x, x0), x1), qy = Math.min(Math.max(p.y, y0), y1);
      const dx = p.x - qx, dy = p.y - qy, d = Math.hypot(dx, dy);
      if (d >= r) continue;
      if (d > 1e-9) { p.x = qx + (dx / d) * r; p.y = qy + (dy / d) * r; }
      else {   // centre inside the rectangle: leave by the nearest side
        const o = [p.x - x0, x1 - p.x, p.y - y0, y1 - p.y], m = Math.min(...o), i = o.indexOf(m);
        if (i === 0) p.x = x0 - r; else if (i === 1) p.x = x1 + r; else if (i === 2) p.y = y0 - r; else p.y = y1 + r;
      }
    }
  }
}

const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

function update(dt) {
  if (!state.maze) return;
  const p = state.player, c = state.maze.cell, K = state.keys;
  let mx = (K.has("ArrowRight") || K.has("KeyD") ? 1 : 0) - (K.has("ArrowLeft") || K.has("KeyA") ? 1 : 0);
  let my = (K.has("ArrowDown") || K.has("KeyS") ? 1 : 0) - (K.has("ArrowUp") || K.has("KeyW") ? 1 : 0);
  if (state.touching && state.pointer) {   // touch or mouse held: walk toward the pointer
    const dx = state.pointer.x - p.x, dy = state.pointer.y - p.y, d = Math.hypot(dx, dy);
    if (d > p.r * 0.8) { mx = dx / d; my = dy / d; }
  }
  const len = Math.hypot(mx, my);
  if (len > 0 && !state.won && !mon.over) {
    const v = (T.speed * c * Math.min(dt, 0.05)) / len;
    const steps = Math.max(1, Math.ceil((v * len) / (0.4 * p.r)));
    for (let i = 0; i < steps; i++) { p.x += (mx * v) / steps; p.y += (my * v) / steps; collide(p); }
  }
  // aim: at the pointer while it is over the maze, else the way you walk
  let target = null;
  if (state.pointer && (state.pointerIn || state.touching)) {
    const dx = state.pointer.x - p.x, dy = state.pointer.y - p.y;
    if (Math.hypot(dx, dy) > 1e-4) target = Math.atan2(dy, dx);
  } else if (len > 0) target = Math.atan2(my, mx);
  if (target !== null) p.aim += angDiff(target, p.aim) * Math.min(1, dt * 14);
  if (state.won || mon.over) return;
  if (MONSTERS) stepMonsters(Math.min(dt, 0.05));
  for (const pk of state.maze.pickups) {
    if (pk.got || !near(p, pk, p.r + 0.15 * c)) continue;
    pk.got = true;
    if (pk.kind === "pole") state.poles++; else state.lamps++;
    log("pickup", { kind: pk.kind });
    flashMsg(pk.kind === "pole" ? "Found a pole. R hoists a lamp above the walls." : "Found a lamp.");
    hud();
  }
  if (near(p, state.maze.exit, 0.3 * c)) win();
}

function win() {
  state.won = true; state.tEnd = performance.now();
  const s = ((state.tEnd - state.t0) / 1000).toFixed(1);
  $("msg").innerHTML = `<b>Out in ${s} s</b>, ${state.dropped} lamp${state.dropped === 1 ? "" : "s"} placed.<br><button id="next">Next maze (Enter)</button>`;
  $("msg").hidden = false;
  $("next").onclick = nextLevel;
  log("win", { level: state.level, seconds: +s, dropped: state.dropped, seed: state.seed });
  hud();
}
function nextLevel() { startLevel(state.level + 1, Math.floor(Math.random() * 1e9)); }

let msgTimer = 0;
function flashMsg(text) {
  if (state.won) return;
  $("toast").textContent = text; $("toast").hidden = false;
  clearTimeout(msgTimer); msgTimer = setTimeout(() => { $("toast").hidden = true; }, 2600);
}

function hud() {
  if (!state.maze) return;
  const t = ((state.won || mon.over ? state.tEnd : performance.now()) - state.t0) / 1000;
  $("hud").innerHTML = `Maze ${state.level} <span>${state.maze.n}&times;${state.maze.n}</span> · ` +
    `Lamps <b>${state.lamps}</b> · Poles <b>${state.poles}</b> · ` + (MONSTERS ? `Lives <b>${mon.lives}</b> · ` : "") +
    `${t.toFixed(0)} s` + (state.flash ? "" : " · <i>torch off</i>");
  $("raise").disabled = state.poles < 1;
}

// ------------------------------------------------------------------------------------------------ GPU

async function init() {
  if (!navigator.gpu) throw new Error("This browser has no WebGPU. Try a recent Chrome, Edge or Safari.");
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw new Error("No WebGPU adapter.");
  device = await adapter.requestDevice();
  device.lost.then((i) => { showError("GPU device lost: " + i.message); log("device lost", { message: i.message }); });
  const info = adapter.info || {};
  log("adapter", { vendor: info.vendor, architecture: info.architecture, N: state.N });
  format = navigator.gpu.getPreferredCanvasFormat();
  if (!OFFSCREEN) { ctx = $("view").getContext("webgpu"); ctx.configure({ device, format, alphaMode: "opaque" }); }
  const S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, U = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
  bufs.uni = device.createBuffer({ size: 64, usage: U });
  bufs.game = device.createBuffer({ size: 64, usage: U });
  bufs.shapes = device.createBuffer({ size: 512 * 64, usage: S });
  bufs.pe = device.createBuffer({ size: pe.byteLength, usage: S });
  bufs.ps = device.createBuffer({ size: ps.byteLength, usage: S });
  bufs.raised = device.createBuffer({ size: (MAX_RAISED + MAX_ITEMS) * 32, usage: S });
  bufs.probePos = device.createBuffer({ size: MAX_PROBES * 16, usage: S });
  bufs.probeOut = device.createBuffer({ size: MAX_PROBES * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  bufs.probeRead = device.createBuffer({ size: MAX_PROBES * 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const V = GPUShaderStage.COMPUTE | GPUShaderStage.FRAGMENT;
  const layout = (types) => device.createBindGroupLayout({
    entries: types.map((t, i) => ({ binding: i, visibility: V, buffer: { type: t } })),
  });
  const R = "read-only-storage", W = "storage";
  pipes.sceneL = layout(["uniform", R, R, R, W, W]);
  pipes.liftL = layout(["uniform", R, R, R, W, W]);
  pipes.dispL = layout(["uniform", R, R, R, R, R, R, "uniform", R]);
  pipes.probeL = layout(["uniform", R, R, R, W]);
  const mod = (code) => device.createShaderModule({ code });
  const cp = (L, code) => device.createComputePipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [L] }), compute: { module: mod(code), entryPoint: "main" } });
  pipes.scene = cp(pipes.sceneL, SCENE);
  pipes.lift = cp(pipes.liftL, LIFT);
  pipes.probe = cp(pipes.probeL, PROBE);
  const dmod = mod(DISPLAY);
  pipes.disp = {};
  pipes.dispFor = (fmt) => pipes.disp[fmt] ||= device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [pipes.dispL] }),
    vertex: { module: dmod, entryPoint: "vs" },
    fragment: { module: dmod, entryPoint: "fs", targets: [{ format: fmt }] },
    primitive: { topology: "triangle-list" },
  });
  makeEngine();
}

function makeEngine() {
  hrc?.destroy(); bufs.lift?.destroy(); bufs.seen?.destroy();
  hrc = new HRC(device, state.N, { mode: 1 });
  const S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
  bufs.lift = device.createBuffer({ size: state.N * state.N * 16, usage: S });
  bufs.seen = device.createBuffer({ size: state.N * state.N * 16, usage: S });
  const bg = (layout, list) => device.createBindGroup({ layout, entries: list.map((b, i) => ({ binding: i, resource: { buffer: b } })) });
  groups.scene = bg(pipes.sceneL, [bufs.uni, bufs.shapes, bufs.pe, bufs.ps, hrc.emis, hrc.trans]);
  groups.lift = bg(pipes.liftL, [bufs.game, bufs.pe, bufs.raised, hrc.grad, bufs.lift, bufs.seen]);
  groups.probe = bg(pipes.probeL, [bufs.game, hrc.grad, bufs.lift, bufs.probePos, bufs.probeOut]);
  groups.disp = bg(pipes.dispL, [bufs.uni, bufs.shapes, bufs.pe, bufs.ps, hrc.grad, bufs.lift, bufs.seen, bufs.game, bufs.raised]);
  state.resetSeen = true;
  log("engine", { N: state.N, mb: Math.round(hrc.bytes / 2 ** 20) });
}

function shapes() {
  const m = state.maze, c = m.cell, p = state.player, N = state.N, out = [];
  const rl = Math.max(0.0045, 1.7 / N);                        // lamp radius: at least ~2 light cells across
  for (const l of state.placed) if (!l.raised) out.push(circle(l.x, l.y, rl, lamp(T.lampRGB, T.lampK)));
  if (state.flash) {
    // the torch: a lamp inside an opaque hood with one opening. The hood sits well out from the lamp, so the beam's
    // spread is the opening plus 2 atan(rl / rs). A part-transparent hood would leak more along the diagonals,
    // where a ray crosses fewer grid cells of it, and draw an X
    const th = Math.max(0.003, 2.4 / N), rs = Math.max(2.6 * rl, rl + 3 / N) + th / 2;
    out.push(ring(p.x, p.y, rs, th, wall(), { start: p.aim + T.flash.gap / 2, span: 2 * Math.PI - T.flash.gap }));
    out.push(circle(p.x, p.y, rl, lamp(T.flash.rgb, T.flash.k)));
  }
  return out;
}

function resize() {
  const c = $("view"), r = c.getBoundingClientRect();
  const px = Math.round(Math.min(2048, (+qs.get("res")) || r.width * Math.min(devicePixelRatio, 2)));
  if (c.width !== px) { c.width = c.height = px; }
}

function frame(target) {
  if (!target) {
    resize();
    const px = $("view").width;
    if (ctx) target = { view: ctx.getCurrentTexture().createView(), fmt: format, px };
    else {
      if (!offTex || offTex.width !== px) { offTex?.destroy(); offTex = device.createTexture({ size: [px, px], format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT }); }
      target = { view: offTex.createView(), fmt: "rgba8unorm", px };
    }
  }
  const m = state.maze, c = m.cell, p = state.player;
  const { data, count } = encodeShapes(shapes());
  device.queue.writeBuffer(bufs.shapes, 0, data);
  const fog = T.fog / c;
  device.queue.writeBuffer(bufs.uni, 0, new Float32Array([state.N, target.px, count, T.exposure, 0, 0, 0, 0, fog, fog, fog, 0, 0.55, PAINT_N, 0, 0]));
  const raised = state.placed.filter((l) => l.raised).slice(0, MAX_RAISED);
  const rb = new Float32Array((MAX_RAISED + MAX_ITEMS) * 8);
  raised.forEach((l, i) => rb.set([l.x, l.y, 0, 0, ...T.poleRGB, 0], i * 8));
  const items = [{ x: m.exit.x, y: m.exit.y, r: 0.3 * c, kind: 1, rgb: [0.3, 1, 0.5] },
    ...m.pickups.filter((k) => !k.got).map((k) => ({ x: k.x, y: k.y, r: 0.14 * c, kind: 0, rgb: k.kind === "pole" ? [0.45, 0.75, 1] : [1, 0.7, 0.3] })),
    ...extraItems.map(([x, y, r, kind]) => ({ x, y, r, kind, rgb: kind === 2 ? [0.32, 0.27, 0.24] : [0, 0, 0] }))].slice(0, MAX_ITEMS);
  items.forEach((it, i) => rb.set([it.x, it.y, it.r, it.kind, ...it.rgb, 0], (MAX_RAISED + i) * 8));
  device.queue.writeBuffer(bufs.raised, 0, rb);
  // wall height H = half a cell, pole height h = four walls, reach 3.4 cells. liftK puts a raised lamp's floor
  // light one cell out at about a floor lamp's
  const H = 0.5 * c, h = 2.0 * c;
  device.queue.writeBuffer(bufs.game, 0, new Float32Array([state.N, PAINT_N, raised.length, H, h, 3.4 * c, 0.9 * T.lift * c * c, c,
    p.x, p.y, p.aim, p.r, state.flash ? 1 : 0, items.length, state.won ? 1 : 0, 0]));
  if (paintDirty) { device.queue.writeBuffer(bufs.pe, 0, pe); device.queue.writeBuffer(bufs.ps, 0, ps); paintDirty = false; }
  const enc = device.createCommandEncoder();
  if (state.resetSeen) { enc.clearBuffer(bufs.seen); state.resetSeen = false; }
  let cpass = enc.beginComputePass();
  cpass.setPipeline(pipes.scene); cpass.setBindGroup(0, groups.scene);
  cpass.dispatchWorkgroups(Math.ceil(state.N / 8), Math.ceil(state.N / 8));
  cpass.end();
  hrc.encode(enc);
  cpass = enc.beginComputePass();
  cpass.setPipeline(pipes.lift); cpass.setBindGroup(0, groups.lift);
  cpass.dispatchWorkgroups(Math.ceil(state.N / 8), Math.ceil(state.N / 8));
  const probing = probe.n > 0 && !probe.busy;
  if (probing) {
    device.queue.writeBuffer(bufs.probePos, 0, probe.pos);
    cpass.setPipeline(pipes.probe); cpass.setBindGroup(0, groups.probe);
    cpass.dispatchWorkgroups(1);
  }
  cpass.end();
  if (probing) { enc.copyBufferToBuffer(bufs.probeOut, 0, bufs.probeRead, 0, MAX_PROBES * 16); probe.busy = true; }
  const rp = enc.beginRenderPass({ colorAttachments: [{ view: target.view, loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 1] }] });
  rp.setPipeline(pipes.dispFor(target.fmt)); rp.setBindGroup(0, groups.disp); rp.draw(3); rp.end();
  device.queue.submit([enc.finish()]);
  if (probing) {
    // never waited on: the frame goes on, and the next frames use the last values until this one lands
    const n = probe.n, gen = probe.gen;
    bufs.probeRead.mapAsync(GPUMapMode.READ).then(() => {
      const f = new Float32Array(bufs.probeRead.getMappedRange().slice(0));
      bufs.probeRead.unmap();
      if (gen === probe.gen) probe.light = Array.from({ length: n }, (_, i) => (f[i * 4 + 3] > 0.5 ? f[i * 4] : undefined));
    }).catch(() => {}).finally(() => { probe.busy = false; });
  }
  return device.queue.onSubmittedWorkDone();
}

async function snapshot(px) {
  const tex = device.createTexture({ size: [px, px], format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  await frame({ view: tex.createView(), fmt: "rgba8unorm", px });
  const row = Math.ceil((px * 4) / 256) * 256;
  const buf = device.createBuffer({ size: row * px, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const enc = device.createCommandEncoder();
  enc.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: row }, [px, px]);
  device.queue.submit([enc.finish()]);
  await buf.mapAsync(GPUMapMode.READ);
  const src = new Uint8Array(buf.getMappedRange()), img = new ImageData(px, px);
  for (let y = 0; y < px; y++) img.data.set(src.subarray(y * row, y * row + px * 4), y * px * 4);
  buf.unmap(); buf.destroy(); tex.destroy();
  const cv = document.createElement("canvas"); cv.width = cv.height = px;
  cv.getContext("2d").putImageData(img, 0, 0);
  return cv;
}

let lastT = performance.now(), frames = 0, frameMs = 0;
function loop() {
  const now = performance.now(), dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  update(dt);
  if (!busy) {
    busy = true;
    const t0 = performance.now();
    frame().then(() => {
      frameMs = 0.9 * frameMs + 0.1 * (performance.now() - t0); busy = false;
      if (++frames % 30 === 0) hud();
      if (frames === 90) log("timing", { N: state.N, ms: +frameMs.toFixed(2) });
    }, (e) => { busy = false; log("frame error", { error: String(e) }); });
  }
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------------------------------------------ input

function pointerAt(ev) {
  const r = $("view").getBoundingClientRect();
  return { x: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) };
}

function bindInput() {
  const v = $("view");
  v.addEventListener("pointermove", (e) => { state.pointer = pointerAt(e); state.pointerIn = true; });
  v.addEventListener("pointerenter", (e) => { state.pointer = pointerAt(e); state.pointerIn = true; });
  v.addEventListener("pointerleave", () => { state.pointerIn = false; });
  v.addEventListener("pointerdown", (e) => {
    e.preventDefault(); v.setPointerCapture(e.pointerId);
    state.pointer = pointerAt(e); state.touching = true;
  });
  const up = (e) => { state.touching = false; if (e.pointerType !== "mouse") state.pointerIn = false; };
  v.addEventListener("pointerup", up); v.addEventListener("pointercancel", up);
  const GAME = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyW", "KeyA", "KeyS", "KeyD", "KeyR", "KeyF", "KeyM", "Enter"]);
  addEventListener("keydown", (e) => {
    if (!GAME.has(e.code) || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    if (e.repeat) return;
    state.keys.add(e.code);
    if (e.code === "Space") dropOrTake();
    else if (e.code === "KeyR") raise();
    else if (e.code === "KeyF") toggleFlash();
    else if (e.code === "Enter" && state.won) nextLevel();
    else if (e.code === "Enter" && mon.over) startLevel(state.level, state.seed);
    else if (e.code === "KeyM") toggleMonsters();
  });
  addEventListener("keyup", (e) => state.keys.delete(e.code));
  addEventListener("blur", () => state.keys.clear());
  const btn = (id, f) => { $(id).onclick = (e) => { f(); e.currentTarget.blur(); }; };
  btn("drop", dropOrTake); btn("raise", raise); btn("torch", toggleFlash); btn("monsters", toggleMonsters);
  btn("restart", () => startLevel(state.level, Math.floor(Math.random() * 1e9)));
}

function showError(msg) { $("error").textContent = msg; $("error").hidden = false; }

// tests and stills: set the game state directly, then render
window.__game = {
  state, T,
  cellCentre: (x, y) => ({ x: (x + 0.5) * state.maze.cell, y: (y + 0.5) * state.maze.cell }),
  set(o) {
    if (o.player) Object.assign(state.player, o.player);
    if (o.placed) state.placed = o.placed.map((l) => ({ raised: false, ...l }));
    if ("flash" in o) state.flash = o.flash;
    if (o.resetSeen) state.resetSeen = true;
  },
  frame: () => frame(),
  snap: async (px = 512) => (await snapshot(px)).toDataURL("image/png"),
  drop: dropOrTake, raise, update, startLevel, mon, probeLight, toggleMonsters,
};

bindInput();
if ("serviceWorker" in navigator && !OFFSCREEN) navigator.serviceWorker.register("sw.js").catch(() => {});
try {
  await init();
  startLevel(state.level, state.seed);
  if (STILL) { window.__ready = true; }
  else requestAnimationFrame(loop);
  setInterval(hud, 250);
} catch (err) {
  showError(String(err.message || err));
  log("init failed", { error: String(err.stack || err) });
  window.__ready = "error";
}
