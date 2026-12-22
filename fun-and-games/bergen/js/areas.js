// The second detailed area: Flatøy and its bridges, 15 km north of the city. Nothing here is fetched until someone goes there.
import * as T from "../vendor/three-lite.js";
import { U } from "./glsl.js";
import { unpack, bitmap, bytes, Ground, Path } from "./data.js";
import { scene, shadowScene, terrain, buildings, texture } from "./world.js";
import { Trees, sownWoods, structures, parked, lampPosts, moored, carGeo, rng, kerbs } from "./props.js";
import { streets } from "./movers.js";
import { bridges } from "./bridges.js";
import { summit } from "./summit.js";
export const FLATOY = { id: "flatoy", mid: [-5300, 11960, 2700, 19460], core: [-3300, 13960, -100, 17160], centre: [-1700, 15560], boxes: [[-3300, 13960, -100, 17160], [-4060, 16620, -2540, 17560], [-1760, 13700, -1350, 13960]] }, TOWN = { core: [-1500, -1700, 1700, 1500] };
const inBox = (b, x, y) => x > b[0] && x < b[2] && y > b[1] && y < b[3], gap = (b, x, y) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3]));
export const nearFlatoy = (x, y) => gap(FLATOY.core, x, y);

// One ground for the camera and the walker: each question goes to the detailed square it falls in, to the cell loaded there, or to the coarse hills.
export class Lands {
  constructor(first, region) { this.all = [[first, [TOWN.core]]]; this.first = first; this.region = region; }
  add(g, boxes) { this.all.push([g, boxes]); }
  of(x, y) { for (const [g, B] of this.all) if (B.some((b) => inBox(b, x, y))) return g; return this.region.cell(x, y)?.ground || this.all.find(([g]) => inBox(g.m.mid.box, x, y))?.[0]; }
  hills(x, y) { return this.region.hill(x, y); }
  at(x, y) { const g = this.of(x, y); return g ? g.at(x, y) : this.hills(x, y); }
  top(x, y, z) { const g = this.of(x, y); return g ? g.top(x, y, z) : this.hills(x, y); }
  roof(x, y) { const g = this.of(x, y); return g ? g.roof(x, y) : Math.max(0, this.hills(x, y)) + 25; }
  isLand(x, y) { const g = this.of(x, y); return g ? g.isLand(x, y) : this.hills(x, y) > .5; }
  step(x, y, z) { const g = this.of(x, y); if (g) return g.step(x, y, z); const h = this.hills(x, y); return h > .5 ? h : null; }
}
// Run a builder and gather everything it put into the scene, so that the whole lot can be shown or hidden at once.
export function gather(f) {
  const n = scene.children.length, k = shadowScene.children.length, out = f(), g = new T.Group(), s = new T.Group(); for (const [from, i, to] of [[scene, n, g], [shadowScene, k, s]]) { const list = from.children.slice(i); for (const m of list) to.add(m); from.add(to); to.matrixAutoUpdate = false; } let on = true;
  return { out, show(v) { if (v !== on) { on = v; g.visible = s.visible = v; } } };
}
const SIZE = { "buildings.bin.gz": 1017, "terrain.bin.gz": 2357, "height.bin.gz": 1732, "trees.bin.gz": 390, "scene.json": 250, "hill.webp": 105, "groundA.webp": 243, "groundB.webp": 236, "mid.jpg": 674 };
const SPANS = 3;     // which of the parts below holds the bridges
// Fetch and build. `far` is the satellite picture that every area shares.
export async function flatoy({ far, progress, log }) {
  let got = 0; const total = Object.values(SIZE).reduce((a, b) => a + b) * 1000, on = (n) => { got += n; progress(Math.min(.8, got / total * .8)); }, D = (n) => "data/flatoy/" + n, t0 = performance.now();
  const [B, G, H, tr, S, ga, gb, mid, cover] = await Promise.all([...["buildings", "terrain", "height", "trees"].map((n) => unpack(D(n + ".bin.gz"), on)), bytes(D("scene.json"), on).then((b) => JSON.parse(new TextDecoder().decode(b))), ...["groundA.webp", "groundB.webp", "mid.jpg", "hill.webp"].map((n) => bitmap(D(n), on))]);
  log("flatoy downloaded", { ms: Math.round(performance.now() - t0), mb: +(got / 1e6).toFixed(1) }); const parts = []; let p = .8, slow = 0;
  const uni = { uCore: { value: new T.Vector3(S.core[0], S.core[3], S.core[2] - S.core[0]) }, uGB: { value: texture(gb) }, uLamp: { value: null } }, step = async (name, f) => { progress(p += .025); await new Promise((r) => setTimeout(r, 0)); const t = performance.now(), q = gather(f); q.show(false); parts.push(q); slow = Math.max(slow, performance.now() - t); log("flatoy " + name, { ms: Math.round(performance.now() - t) }); return q.out; };
  const ground = await step("ground", () => new Ground(H, S, FLATOY.centre)); await step("terrain", () => terrain(G, { ga: texture(ga), mid: texture(mid), far, hill: texture(cover) }, [], [], S.mid, uni, S.hill.box));
  await step("buildings", () => { ground.tall = buildings(B, [], [], [], [], FLATOY.centre, uni); }); const spans = await step("bridges", () => bridges(S.spans, ground));
  // street lamps stay off the bridges, which have their own
  const over = (q) => spans.some((b) => { const n = b.near ||= new Path(b.l.p); return n.near(q[0], q[1]).d < 16; }), split = (P) => { const out = [[]]; for (const q of P) if (over(q)) { if (out.at(-1).length) out.push([]); } else out.at(-1).push(q); return out.filter((r) => r.length > 1); };
  const trees = await step("trees", () => new Trees(tr, S, sownWoods(tr.woods, S.mid, [S.core, S.hill.box], ground, 14000, FLATOY.centre), [], FLATOY.boxes));
  const lamp = await step("lamps", () => { structures(S, ground); parked(S); return lampPosts({ ...S, roads: S.roads.flatMap((r) => split(r.p).map((p) => ({ ...r, p }))), walk: S.walk.flatMap(split) }, ground, kerbs(ga, S.core), spans.flatMap((b) => b.lamps)); });
  const top = await step("summit", () => summit(S.hill, ground)), boats = await step("boats", () => moored(S, ground)), rr = rng(77), cars = await step("traffic", () => streets(S.roads.map((r) => ({ ...r, path: new Path(r.p), lead: Math.hypot(r.p[0][0] + 1636, r.p[0][1] - 13888) < 60 })).filter((r) => r.path.L > 90), carGeo(), rr, { pace: [18, 11], gap: [105, 150], max: 170, side: 1.85, bus: .09 }));
  const own = uni; uni.uLamp.value = lamp; log("flatoy ready", { ms: Math.round(performance.now() - t0), slow: Math.round(slow), trees: trees.n, spans: spans.map((b) => Math.round(b.end)) });
  const bus = cars.slots.find((q) => q.bus && q.r.lead && !q.back);
  parts[SPANS].show(true); return { ground, trees, own, S, cars, spans, bus, top, board(t) { bus.s = 30 - t * 18; }, 
    // The bridges stand on their own from afar; the rest appears together with the cells around it.
    show(v, spans) { parts.forEach((q, i) => q.show(i === SPANS ? spans : v)); }, update(t) { cars.update(t); boats.update(t); top.update(t); } };
}
// Point the shared shader uniforms (street light, ground cover, position in the detailed square) at one area.
export function use(own) { U.uCore.value.copy(own.uCore.value); U.uGB.value = own.uGB.value; U.uLamp.value = own.uLamp.value; }
