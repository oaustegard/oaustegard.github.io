// Signs at the roadside for the turns of a ride: one well before the turn and one behind the corner, both facing the rider.
import * as T from "../vendor/three-lite.js";
import { Builder, printMat, propDepth, M } from "./build.js";
import { scene, cast } from "./world.js";
import { prop } from "./props.js";
import { arrow } from "./streets.js";
const W = 1.8, H = 1.32, LOW = .95, BEFORE = 90, SHORT = { Road: "Rd", Street: "St", Avenue: "Ave", Drive: "Dr", Lane: "Ln", Boulevard: "Blvd", Parkway: "Pkwy", Place: "Pl", Court: "Ct", Highway: "Hwy", Terrace: "Ter", Circle: "Cir", Northwest: "NW", Northeast: "NE", Southwest: "SW", Southeast: "SE" }, short = (n) => n.split(" ").map((w, i) => i && SHORT[w] || w).join(" ");
const m4 = new T.Matrix4(), X = new T.Vector3(), Y = new T.Vector3(), UP = new T.Vector3(0, 0, 1);
class Board {
  constructor() {
    const g = new T.BufferGeometry(), w = W / 2; g.setAttribute("position", new T.Float32BufferAttribute([-.012, w, LOW, -.012, -w, LOW, -.012, -w, LOW + H, -.012, w, LOW + H], 3)); g.setAttribute("nrm", new T.Float32BufferAttribute([-1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0], 3)); g.setAttribute("uv", new T.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.cv = Object.assign(document.createElement("canvas"), { width: 480, height: 352 }); this.map = new T.Texture(this.cv); Object.assign(this.map, { colorSpace: T.NoColorSpace, flipY: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, anisotropy: 8 }); this.face = cast(new T.Mesh(g, printMat(this.map, { glow: .5 })), propDepth); scene.add(this.face);
    const b = new Builder(); b.color(0x9aa0a4, M.gloss).box(.012, 0, LOW, .02, W, H); for (const s of [-1, 1]) b.box(.03, s * .65, -.6, .05, .05, LOW + H + .55); this.back = prop(b, [1, 1, 1], 99); this.all = [this.face, this.back]; for (const m of this.all) { m.matrixAutoUpdate = false; m.frustumCulled = m.twin.frustumCulled = false; } this.show(false);
  }
  show(v) { for (const m of this.all) m.visible = m.twin.visible = v; }
  // At (x, y, z), read by someone who moves along (dx, dy).
  put(x, y, z, dx, dy) { X.set(dx, dy, 0).normalize(); Y.copy(UP).cross(X); m4.makeBasis(X, Y, UP).setPosition(x, y, z); for (const m of this.all) { m.matrix.copy(m4); m.matrixWorld.copy(m4); } this.show(true); }
  paint(t, note) {
    const c = this.cv.getContext("2d"), w = 480, h = 352; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = "#14171a"; c.fillRect(0, 0, w, h); c.fillStyle = "#f7c325"; c.beginPath(); c.roundRect(9, 9, w - 18, h - 18, 20); c.fill(); c.fillStyle = c.strokeStyle = "#14171a"; const name = short(t.name || ""), big = name ? 96 : 118; c.save(); c.translate(note ? w * .36 : w / 2, name ? 118 : h / 2); arrow(c, t.a, big, .3); c.restore(); c.textAlign = "center"; c.textBaseline = "middle";
    if (note) { c.font = "700 52px system-ui, sans-serif"; c.fillText(note, w * .74, name ? 118 : h / 2); } if (name) { let f = 62; do c.font = `700 ${f}px system-ui, sans-serif`; while (c.measureText(name).width > w - 50 && (f -= 3) > 20); c.fillText(name, w / 2, 282); } this.map.needsUpdate = true;
  }
}
export class Signs {
  constructor(ground) { this.ground = ground; this.sets = [0, 1, 2].map(() => ({ t: null, a: new Board(), b: new Board() })); }
  hide() { for (const q of this.sets) { q.t = null; q.a.show(false); q.b.show(false); } }
  // The first of the places offered that is clear of roads, houses and water, and that no tree or post hides from [ex, ey]; else the first that is only clear.
  spot(L, [ex, ey]) { const P = this.ground.posts(L[0][0], L[0][1], 60), hid = ([x, y]) => { const u = ex - x, v = ey - y, l = Math.hypot(u, v); return P.some(([a, b]) => { const t = ((a - x) * u + (b - y) * v) / l, d = Math.abs((a - x) * v - (b - y) * u) / l; return t > -1 && t < l && d < 1.1 * (1 - t / l) + .25; }); }; return this.clear(L.filter((q) => !hid(q))) || this.clear(L); }
  clear(L) { const g = this.ground; for (const [x, y] of L) { const w = g.way(x, y, 0, 0, 14); if (w && w.d < w.w / 2 + .35 || g.water(x, y) !== null) continue; const z = g.at(x, y); if (g.step(x, y, z) !== null) return [x, y, z]; } return null; }
  update(route, turns, s, miles) {
    const near = turns.filter((t) => t.s > s - 25 && t.s < s + 420).slice(0, 3); for (const q of this.sets) if (q.t && !near.includes(q.t)) { q.t = null; q.a.show(false); q.b.show(false); }
    for (const t of near) {
      let q = this.sets.find((x) => x.t === t); if (q) continue; const [x, y, dx, dy] = route.pose(Math.max(0, t.s - 14)), [cx, cy] = route.pose(t.s); if (!this.ground.cell(cx, cy)) continue; q = this.sets.find((x) => !x.t); q.t = t;
      // behind the corner, straight ahead of someone who has yet to turn; else at its outer edge
      const o = t.a > 0 ? 1 : -1, C = []; for (const d of [7, 9, 11, 14, 17, 20]) for (const e of [0, 2, -2, 4, 6, 8, -4, 10]) C.push([cx + dx * d + dy * e * o, cy + dy * d - dx * e * o]); const c = this.spot(C, route.pose(Math.max(0, t.s - 32))); if (c) { q.b.paint(t); q.b.put(...c, c[0] - x, c[1] - y); } else q.b.show(false);
      const i = turns.indexOf(t), gap = i ? t.s - turns[i - 1].s : t.s, d = Math.min(BEFORE, gap - 30); if (d < 35) { q.a.show(false); continue; } const D = []; for (const k of [0, 8, -8, 16, -16, 24]) { const [px, py, ex, ey] = route.pose(t.s - d + k), w = this.ground.way(px, py, ex, ey), r = w ? w.w / 2 - w.left + 1.15 : 3; for (const e of [0, .8, 1.8, 3]) D.push([px + ey * (r + e), py - ex * (r + e), ex, ey]); } const p = this.spot(D, route.pose(t.s - d - 35)); if (!p) { q.a.show(false); continue; } const [, , ex, ey] = D.find((v) => v[0] === p[0] && v[1] === p[1]); q.a.paint(t, miles ? `${Math.round(d * 3.28084 / 50) * 50} ft` : `${Math.round(d / 10) * 10} m`); q.a.put(...p, ex, ey);
    }
  }
}
