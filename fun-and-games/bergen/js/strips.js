// The raised kerbs around the camera. The outlines of the roads come in blocks of 1 km (experiments/bergen/pipeline/kerbs.py), and a block can lie on the ground of more than one area:
// the detailed square of the town or of Flatøy, and the squares of cells.js around it. Each area gets strips of its own in a block. A worker makes them from the outlines and from the triangles
// of that ground (cellwork.js), and they are drawn with that ground's material.
import * as T from "../vendor/three-lite.js";
import { scene, stripMat, riseU } from "./world.js";
import { squares, lift } from "../../shared/raised.js";
const C = 1000, H = C / 2, NEAR = 70, gap = (i, j, x, y) => Math.hypot(Math.max(i * C - x, 0, x - i * C - C), Math.max(j * C - y, 0, y - j * C - C)), attr = (a, n, norm = false) => new T.BufferAttribute(a, n, norm);
export class Strips {
  // lines: the outlines (shared/edges.js); kerbs: the names of the blocks that have a kerb; stands: things that stood on the ground before a kerb rose under them, as instanced meshes
  constructor({ crew, lines, kerbs, stands, log }) { Object.assign(this, { crew, lines, kerbs: new Set(kerbs), stands, log, all: new Map(), busy: 0, on: false, eye: null }); }
  // areas: [{ id, of: the thing whose ground it is, boxes: [west, south, east, north], sheets: () => the drawn ground in pieces { p, ix, n, x, y, z, s }, mat: its material }]
  // `on` says whether the outlines that the kerbs follow are drawn.
  update(p, on, dt, areas) {
    const far = riseU.uRise.value.y, bi = Math.floor(p.x / C), bj = Math.floor(p.y / C); this.on = on; this.eye = p; if (on) for (let i = bi - 1; i <= bi + 1; i++) for (let j = bj - 1; j <= bj + 1; j++) {
      const k = i + "_" + j; if (!this.kerbs.has(k) || gap(i, j, p.x, p.y) > far + 150) continue; for (const a of areas) if (a.boxes.some((b) => b[0] < i * C + C && b[2] > i * C && b[1] < j * C + C && b[3] > j * C)) { const id = k + " " + a.id; if (!this.all.has(id)) this.make(id, k, i, j, a); }
    }
    const U = riseU.uUps.value; U.fill(0); riseU.uUpB.value.set(bi - 1, bj - 1); for (const [id, u] of this.all) {
      const d = gap(u.i, u.j, p.x, p.y); if (d > far + 700 || !areas.some((a) => a.of === u.of)) { this.drop(id, u); continue; } if (!u.K) continue; this.sight(u, p, on && d < far + 12, dt); const c = u.i - bi + 1, r = u.j - bj + 1; if (on && c >= 0 && c < 3 && r >= 0 && r < 3) U[c * 3 + r] = Math.max(U[c * 3 + r], u.up);
    }
  }
  make(id, k, i, j, a) {
    const u = { i, j, k, of: a.of, K: null, m: null, up: 0, at: null }, t = performance.now(), x = i * C + H, y = j * C + H; this.all.set(id, u); this.busy++;
    const sheets = a.sheets(i * C, j * C, i * C + C, j * C + C).map((q) => ({ p: q.p, ix: q.ix, n: q.n || null, x: q.x - x, y: q.y - y, z: q.z, s: q.s }));
    this.crew.ask("kerb", { url: `${this.lines.base}${k}-${this.lines.cells[k]}.bin.gz`, sheets }).then((K) => { if (u.gone) return; u.K = K; if (!K) return; this.raise(u, K, a.mat); this.settle(u); this.stat = { k: id, ms: Math.round(performance.now() - t), work: K.ms, km: +K.km.toFixed(1), points: K.p.length / 4 }; })
      .catch((e) => { this.log?.("kerbs failed", { id, e: String(e?.message || e).slice(0, 200) }); setTimeout(() => { if (this.all.get(id) === u) this.all.delete(id); }, 15000); }).finally(() => { this.busy--; });
  }
  raise(u, K, land) {
    const g = new T.BufferGeometry(); for (const [n, a, norm] of [["position", K.p], ["nrm", K.nr, true], ["up", K.up, true]]) g.setAttribute(n, attr(a, 4, norm)); g.setIndex(attr(K.ix, 1)); g.boundingSphere = new T.Sphere(new T.Vector3(), 1e6);
    const m = u.m = new T.Mesh(g, [stripMat(land)]); m.position.set(u.i * C + H, u.j * C + H, K.mid); m.scale.set(1 / 64, 1 / 64, 1 / 128); m.updateMatrixWorld(true); m.matrixAutoUpdate = false; m.renderOrder = -1; m.visible = false; scene.add(m);
  }
  drop(id, u) { u.gone = true; this.all.delete(id); if (u.m) { scene.remove(u.m); u.m.geometry.dispose(); u.m.material[0].dispose(); } }
  // Draw only the squares in sight of the camera. The strips rise once, when they arrive.
  sight(u, p, on, dt) {
    const m = u.m, x = p.x - u.i * C - H, y = p.y - u.j * C - H; m.visible = on; if (!on) return; if (u.up < 1) { u.up = Math.min(1, u.up + dt * 3); m.material[0].uniforms.uUp.value = u.up; } const G = m.geometry; if (!u.at || Math.hypot(x - u.at[0], y - u.at[1]) >= 10) {
      const { sq, each } = u.K; u.at = [x, y]; G.clearGroups(); squares(x, y, riseU.uRise.value.y + 12, (a, b) => { if (sq[b + 1] > sq[a]) G.addGroup(sq[a] * each, (sq[b + 1] - sq[a]) * each, 0); }); } m.visible = G.groups.length > 0;
  }
  // How far a kerb lifts someone at a place above the ground. Farther away than NEAR nobody can tell.
  lift(x, y) {
    const e = this.eye; if (!this.on || Math.abs(x - e.x) > NEAR || Math.abs(y - e.y) > NEAR) return 0; let h = 0; const i = Math.floor(x / C), j = Math.floor(y / C); for (const u of this.all.values()) if (u.K && u.i === i && u.j === j) h = Math.max(h, lift(u.K, x - i * C - H, y - j * C - H) * u.up); return h;
  }
  // Parked cars come up with the ground under them. Lamp posts that would stand in the road, or right at its edge, step back from it. Both stay so: from afar nobody can tell.
  settle(u) {
    const x0 = u.i * C, y0 = u.j * C, o = {}; for (const [kind, meshes] of Object.entries(this.stands())) for (const m of meshes) {
      const s = m.boundingSphere; if (s && (s.center.x + s.radius < x0 || s.center.x - s.radius > x0 + C || s.center.y + s.radius < y0 || s.center.y - s.radius > y0 + C)) continue; const A = m.instanceMatrix.array; if (!A.length) continue; const base = m.stood ||= A.slice(); let any = false;
      for (let i = 0; i < m.count; i++) { const a = i * 16, x = base[a + 12], y = base[a + 13]; if (x < x0 || x >= x0 + C || y < y0 || y >= y0 + C) continue;
        if (kind === "cars") { const h = lift(u.K, x - x0 - H, y - y0 - H); if (h > .01) { A[a + 14] = base[a + 14] + h; any = true; } } else { const d = this.lines.inside(x, y, o); if (d === null || d < -.4) continue; const l = Math.abs(d) || 1, f = d < 0 ? -1 : 1, q = .55 * f / l; A[a + 12] = o.x + (o.x - x) * q; A[a + 13] = o.y + (o.y - y) * q; any = true; } }
      if (any) m.instanceMatrix.needsUpdate = true;
    }
  }
}
