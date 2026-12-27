// The second detailed area: Flatøy and its bridges, 15 km north of the city. Nothing here is fetched until someone goes there.
import * as T from "../vendor/three-lite.js";
import { U } from "./glsl.js";
import { unpack, bitmap, bytes, free, Ground, Path } from "./data.js";
import { scene, shadowScene, terrain, buildings, texture, grounds } from "./world.js";
import { YEARS, dated } from "./past.js";
import { Trees, aside, sownWoods, structures, parked, lampPosts, moored, instanced, kerbs, lanes, fine } from "./props.js";
import { liner, network, bnrBus, busGeo } from "./movers.js";
import { routes } from "./routes.js";
import { ferries } from "./ferries.js";
import { shore, BOATHOUSES } from "./shore.js";
import { rocks } from "./rocks.js";
import { farmhouse, FARMHOUSE, SHED } from "./farmhouse.js";
import { barn, BARN } from "./barn.js";
import { bridges } from "./bridges.js";
import { summit } from "./summit.js";
import { Pond } from "./pond.js";
import { folk } from "./folk.js";
import { Scrub, plots } from "./scrub.js";
export const FLATOY = { id: "flatoy", mid: [-5300, 11960, 2700, 19460], core: [-3300, 13960, -100, 17160], centre: [-1700, 15560], boxes: [[-3300, 13960, -100, 17160], [-4060, 16620, -2540, 17560]] }, TOWN = { core: [-1500, -1700, 1700, 1500] };
const inBox = (b, x, y) => x > b[0] && x < b[2] && y > b[1] && y < b[3], gap = (b, x, y) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3]));
export const nearFlatoy = (x, y) => gap(FLATOY.core, x, y), nearTown = (x, y) => gap(TOWN.core, x, y);

// One ground for the camera and the walker: each question goes to the detailed square it falls in, to the cell loaded there, or to the coarse hills.
export class Lands {
  constructor(first, region, low) { this.strips = null; this.low = low; this.all = [[first, [TOWN.core]]]; this.first = first; this.region = region; }
  // The ground of an area; another one for the same boxes takes its place.
  add(g, boxes) { const e = this.all.find((q) => q[1] === boxes); if (e) e[0] = g; else this.all.push([g, boxes]); }
  remove(g) { this.all = this.all.filter((q) => q[0] !== g); }
  of(x, y) { for (const [g, B] of this.all) if (B.some((b) => inBox(b, x, y))) return g; return this.region.cell(x, y)?.ground || this.all.find(([g]) => inBox(g.m.mid.box, x, y))?.[0]; }
  // The height of ice that bears, or a very low number.
  ice(x, y) { const p = this.of(x, y)?.pond; return p?.frozen && p.has(x, y) ? p.z : -1e9; }
  hills(x, y) { return this.region.hill(x, y); }
  at(x, y) { const g = this.of(x, y); return g ? g.at(x, y) : this.hills(x, y); }
  top(x, y, z) { const f = this.low.find(x, y, z); if (f?.o > 0) return f.z; const g = this.of(x, y); let d = g ? g.top(x, y, z) : this.hills(x, y); for (const [h] of this.all) if (h !== g && h.out.size) { const q = h.outer(x, y); if (q > d && q < z + 2) d = q; } return d; }
  roof(x, y) { const g = this.of(x, y); return g ? g.roof(x, y) : Math.max(0, this.hills(x, y)) + 25; }
  isLand(x, y) { const g = this.of(x, y); return g ? g.isLand(x, y) : this.hills(x, y) > .5; }
  wet(x, y) { const g = this.of(x, y); return !this.isLand(x, y) || !!g?.lake?.(x, y); }
  over(x, y, z) { const f = this.low.floor(x, y, z); if (f !== null) return f; const g = this.of(x, y); return g?.over(x, y, z) ?? this.beyond(x, y, z, g); }
  // The decks of one detailed square that reach out over its edge, or lie outside it: the quays of earlier years. Where the ground is higher, it covers the deck.
  beyond(x, y, z, g) { for (const [h] of this.all) if (h !== g && h.out.size) { const d = h.beyond(x, y, z); if (d !== null) return this.at(x, y) > d + .02 ? null : d; } return null; }
  tube(x, y, z) { const f = this.low.find(x, y, z); if (f && Math.abs(f.z - z) < 1.6 && this.at(x, y) - f.z > 1.2) return f.o; for (const [g] of this.all) { const d = g.tube(x, y, z); if (d !== null) return d; } return null; }
  // The deck of a bridge that carries a road.
  lane(x, y, z) { const d = this.over(x, y, z); return d === null || this.low.footway(x, y, z) || this.of(x, y)?.footway(x, y) || this.all.some(([g]) => g.footway(x, y)) ? null : d; }
  // How far a raised kerb lifts the feet above the ground here.
  lift(x, y) { return this.strips ? this.strips.lift(x, y) : 0; }
  step(x, y, z) { const h = this.foot(x, y, z), k = h === null ? 0 : this.lift(x, y); return k && this.over(x, y, h) === null ? h + k : h; }
  foot(x, y, z) { const g = this.of(x, y), f = this.low.find(x, y, z); if (f && Math.abs(f.z - z) < 1.6) { if (f.o > 0) return f.z; if (this.at(x, y) - z > 1.2) return null; } const d = this.beyond(x, y, z, g); if (d !== null) return d; if (g) return g.step(x, y, z); const h = this.hills(x, y); return h > .5 ? h : null; }
}
// Run a builder and gather everything it put into the scene, so that the whole lot can be shown or hidden at once.
export function gather(f) {
  const n = scene.children.length, k = shadowScene.children.length, out = f(), g = new T.Group(), s = new T.Group(); for (const [from, i, to] of [[scene, n, g], [shadowScene, k, s]]) { const list = from.children.slice(i); for (const m of list) to.add(m); from.add(to); to.matrixAutoUpdate = false; } let on = true;
  return { out, g, s, show(v) { if (v !== on) { on = v; g.visible = s.visible = v; } } };
}
// What a detailed area keeps on the graphics card. A phone cannot hold both areas at once, so there each is put away while the camera is far from it: its
// pictures are let go and fetched again (from the browser's cache) on the way back, and its meshes go from the card and into a Blob, which the browser keeps outside the page.
export class Store {
  constructor(parts, pics, plain = []) { Object.assign(this, { parts, pics, plain, awake: true, asked: null, box: null }); }
  // The large vertex arrays that only these parts use.
  arrays() {
    const mine = new Set(this.parts.flatMap((q) => [q.g, q.s])), all = (root, f) => root.traverse((m) => { if (m.geometry) for (const a of [...Object.values(m.geometry.attributes), m.geometry.index]) if (a) f(a.data || a); }), own = new Set(), other = new Set();
    for (const g of mine) all(g, (a) => own.add(a)); for (const root of [scene, shadowScene]) for (const c of root.children) if (!mine.has(c)) all(c, (a) => other.add(a)); return [...own].filter((a) => !other.has(a) && a.array?.byteLength > 2e4 && a.usage !== T.DynamicDrawUsage);
  }
  rest() {
    if (!this.awake || this.asked) return; this.awake = false; for (const q of this.parts) { q.show(false); q.g.traverse((m) => { m.geometry?.dispose(); if (m.isInstancedMesh) { m.dispose(); m.twin?.dispose(); } }); }
    const A = this.arrays(), as = A.map((a) => a.array); this.box = { A, as: as.map((v) => [v.constructor, v.byteLength]), blob: new Blob(as) }; for (const a of A) a.array = new a.array.constructor(0); free(...as);
    for (const [t] of this.pics) { t.image?.close?.(); t.image = new ImageData(1, 1); t.dispose(); } for (const t of this.plain) t.dispose();
  }
  wake() {
    return this.awake ? Promise.resolve(true) : this.asked ||= (async () => { try { if (this.box) { const { A, as, blob } = this.box; let o = 0; for (let i = 0; i < A.length;) { let k = i, n = 0; while (k < A.length && (k === i || n + as[k][1] < 6e6)) n += as[k++][1]; const b = await blob.slice(o, o += n).arrayBuffer(); for (let q = 0; i < k; i++) { const [K, m] = as[i]; A[i].array = new K(b.slice(q, q += m)); } } this.box = null; } for (const [t, url, width] of this.pics) { const b = await bitmap(url, null, width); t.dispose(); t.image = b; t.needsUpdate = true; } this.awake = true; } finally { this.asked = null; } return true; })();
  }
}
const SIZE = { "pond.bin.gz": 12, "../bodies/folk.bin.gz": 343, "relief.webp": 557, "rough.webp": 290, "buildings.bin.gz": 1017, "terrain.bin.gz": 2392, "height.bin.gz": 1753, "trees.bin.gz": 390, "scene.json": 268, "hill.webp": 105, "groundA.webp": 295, "groundB.webp": 300, "mid.jpg": 214 };
const SPANS = 4;     // which of the parts below holds the bridges
// Fetch and build. `far` is the satellite picture that every area shares; `year` asks for the area as it was then (past.js).
export async function flatoy({ far, small, progress, log, rides, trees: moved, year = 0 }) {
  const era = YEARS.find((q) => q.year === year), old = !!era?.old; let got = 0; const total = [...Object.values(SIZE), ...(era?.kb || [])].reduce((a, b) => a + b) * 1000, on = (n) => { got += n; progress(Math.min(.8, got / total * .8)); }, D = (n) => "data/flatoy/" + n, t0 = performance.now();
  const half = small ? 1600 : 0, pics = [...(era ? [[`past/${year}a.webp`, half], [`past/${year}b.webp`, half], [`past/${year}m.jpg`]] : [["groundA.webp", half], ["groundB.webp", half], ["mid.jpg"]]), ["hill.webp"], ["relief.webp", half], ["rough.webp"]].map(([n, w]) => [D(n), w]);
  let [PD, F, P, B, G, H, tr, S, ...img] = await Promise.all([unpack(D("pond.bin.gz"), on), folk(on), era && unpack(D(`past/${year}.bin.gz`), on), ...["buildings", "terrain", "height", "trees"].map((n) => unpack(D(n + ".bin.gz"), on)), bytes(D("scene.json"), on).then((b) => JSON.parse(new TextDecoder().decode(b))), ...pics.map(([u, w]) => bitmap(u, on, w))]), ga = img[0]; const plot = plots({ a: img[0], b: img[1], rough: img[5], relief: img[4], hill: img[3] }, S.core, S.hill.box), [tA, tB, tM, tH, tR, tW] = img.map((q) => texture(q));
  log("flatoy downloaded", { ms: Math.round(performance.now() - t0), mb: +(got / 1e6).toFixed(1) }); const parts = []; let p = .8, slow = 0;
  const uni = { uCore: { value: new T.Vector3(S.core[0], S.core[3], S.core[2] - S.core[0]) }, uGB: { value: tB }, uLamp: { value: null }, uGravel: { value: old ? 1 : year ? .5 : .2 }, uShore: { value: null }, uShoreOn: { value: 0 }, uRelief: { value: tR }, uRough: { value: tW }, uRoughOn: { value: 1 } }, then = era && dated({ B, G, H, tr, S }, P), pond = new Pond(PD, year), step = async (name, f) => { progress(p += .025); await new Promise((r) => setTimeout(r, 0)); const t = performance.now(), q = gather(f); q.show(false); parts.push(q); slow = Math.max(slow, performance.now() - t); log("flatoy " + name, { ms: Math.round(performance.now() - t) }); return q.out; };
  const ground = await step("ground", () => { const g = new Ground(H, S, FLATOY.centre); then?.after(g); pond.after(g); S.stone = true; return g; }), n0 = grounds.length, tiles = await step("terrain", () => { pond.shape(G, S); terrain(G, { ga: tA, mid: tM, far, hill: tH }, [], [], S.pic || S.mid, uni, S.hill.box); return grounds.splice(n0); }); log("flatoy shore", await step("rocks", () => rocks(G.coast, S, ground, ga, { ga: tA, mid: tM, far, hill: tH }, S.pic || S.mid, uni, small)));
  await step("buildings", () => { ground.tall = buildings(B, [], [], [...FARMHOUSE, ...!year || year > 1990 ? BOATHOUSES : []], [], FLATOY.centre, uni); if (then?.more) buildings(then.more, [], [], [...BARN, ...SHED], [], FLATOY.centre, uni).forEach((z, i) => { if (z > ground.tall[i]) ground.tall[i] = z; }); }); const spans = await step("bridges", () => bridges(S.spans, ground));
  // street lamps stay off the bridges, which have their own
  const over = (q) => spans.some((b) => { const n = b.near ||= new Path(b.l.p); return n.near(q[0], q[1]).d < 16; }), split = (P) => { const out = [[]]; for (const q of P) if (over(q)) { if (out.at(-1).length) out.push([]); } else out.at(-1).push(q); return out.filter((r) => r.length > 1); };
  if (!era) aside(tr, moved); let cars2 = []; const trees = await step("trees", () => new Trees(tr, S, sownWoods(tr.woods, S.mid, [S.core, S.hill.box], ground, 14000, FLATOY.centre), [(x, y) => pond.has(x, y)], FLATOY.boxes));
  const lamp = await step("lamps", () => { structures(S, ground); pond.build(ground, F); cars2 = parked(S); return lampPosts({ ...S, roads: old ? [] : S.roads.flatMap((r) => split(r.p).map((p) => ({ ...r, p }))), walk: S.walk.flatMap(split) }, ground, ((k, l) => (x, y) => Math.max(k(x, y), l(x, y)))(kerbs(ga, S.core), lanes(rides, S.core)), spans.flatMap((b) => b.lamps)); });
  const top = await step("summit", () => summit(S.hill, ground, F, year)), boats = await step("boats", () => { const m = moored(S, ground), f = ferries(year, ground); shore(year, ground); farmhouse(year, ground); if (year) barn(year); return { f, update(t) { m.update(t); f?.update(t); } }; }), cars = await step("traffic", () => { if (S.traffic === 0) return { slots: [], roads: null, update() {} }; const R = routes([...S.roads, ...(S.links || [])]).map((r) => { for (const q of r.p) if (Math.hypot(q[0] + 2585, q[1] - 15228) < 14) q[2] = ground.top(q[0], q[1], q[2] + 1.5); const path = new Path(r.p), n = path.near(-1636, 13888); return { ...r, path, lead: n.d < 9 && path.at(n.s + 60).y > 13900, from: n.s }; }).filter((r) => r.path.L > 40), first = R.find((r) => r.fast && r.lead && r.path.L > 90), coach = () => (year ? bnrBus(11.6, year > 1990) : busGeo(12.2)).geo();
    // the bus that can be ridden keeps a timetable; everything else is driven by the cars of the whole region (shared/fleet.js)
    const c = first ? liner(first, coach()) : { slots: [], update() {} }; c.roads = network(R, { pace: [18, 11], gap: [105, 150], side: 1.85, bus: year ? year === 1984 ? .22 : .12 : .09 }); c.max = S.traffic; c.body = year ? instanced(coach(), 8, (i) => [1, 1, 1, i / 8]) : undefined; return c; });
  P = B = G = H = tr = ga = img = null; const own = uni; uni.uLamp.value = lamp; log("flatoy ready", { ms: Math.round(performance.now() - t0), slow: Math.round(slow), trees: trees.n, spans: spans.map((b) => Math.round(b.end)) });
  const bus = cars.slots.find((q) => q.bus && q.r.lead && !q.back);
  const scrub = await step("undergrowth", () => new Scrub(plot, ground, S, pond, small)); const store = new Store(parts, [tA, tB, tM, tH, tR, tW].map((t, i) => [t, ...pics[i]]), [lamp, uni.uShore.value]); parts[SPANS].show(true); return { year, tiles, stands: { cars: cars2, lamps: lamp.userData.posts }, get shown() { return parts[1].g.visible; }, pic: pics[0][0], store, ground, trees, own, S, cars, spans, bus, top, pond, scrub, ferries: boats.f, board(t) { bus.s = bus.r.from + 30 - t * 18; }, 
    // The bridges stand on their own from afar; the rest appears together with the cells around it.
    show(v, spans) { if (!store.awake) v = spans = false; parts.forEach((q, i) => q.show(i === SPANS ? spans : v)); }, update(t) { cars.update(t); boats.update(t); top.update(t); pond.update(t); },
    // Let go of everything for good. The tree shapes belong to all areas and stay.
    drop() { const mine = new Set(), mats = new Set(); store.awake = false; for (const q of parts) { scene.remove(q.g); shadowScene.remove(q.s); q.g.traverse((m) => { mine.add(m); const g = m.geometry; if (!g) return; if (g.attributes.tA) { for (const k of ["position", "nrm", "uv"]) g.deleteAttribute(k); g.index = null; } g.dispose(); if (m.isInstancedMesh) { m.dispose(); m.twin?.dispose(); } const u = m.material?.uniforms; u?.uB?.value?.dispose(); u?.uPlate?.value?.dispose(); if (u?.uCore === own.uCore) mats.add(m.material); }); } for (const m of mats) m.dispose(); for (let i = fine.length - 1; i >= 0; i--) if (mine.has(fine[i][0])) fine.splice(i, 1); for (const t of [tA, tB, tM, tH, tR, tW, lamp, own.uShore.value]) { t.image?.close?.(); t.dispose(); } } };
}
// Point the shared shader uniforms (street light, ground cover, position in the detailed square) at one area.
export function use(own) { U.uCore.value.copy(own.uCore.value); U.uGB.value = own.uGB.value; U.uLamp.value = own.uLamp.value; }
