// Breaks on the CPU, for browsers without WebGPU. Results use the same 8-word layout as gpu-engine.js.
import { setup, perturb, simulate, L, W, GONE } from "./engine.js";
import { judge } from "./judge.js";
import { BIN_X, BIN_Y } from "./gpu-engine.js";
self.onmessage = ({ data: j }) => {
  const f = new Float32Array(j.n * 8), u = new Uint32Array(f.buffer), bins = j.bins ? new Uint32Array(BIN_X * BIN_Y) : null;
  for (let k = 0; k < j.n; k++) {
    const id = j.from + k, shot = j.shots[Math.floor(id / j.reps)], seed = j.seed + id % j.reps;
    const s = setup(perturb(shot, j.skill, seed), { seed, gap: j.gap }), o = simulate(s, j.phys), q = judge(s, o, j.opp), b = q.options[0];
    f.set([s.x[0], s.y[0], q.foul ? -1 : q.best, s.t], k * 8);
    let potted = 0; for (const i of o.potted) potted |= 1 << i;
    u.set([Math.max(0, o.first), o.whiteHits, potted, q.loose | Math.min(255, o.whiteCushions) << 8 | (b ? b.red | b.pocket << 4 : 0) << 16], k * 8 + 4);
    if (bins) for (let i = 1; i <= 15; i++) if (s.st[i] !== GONE) bins[Math.min(BIN_X - 1, s.x[i] / L * BIN_X | 0) + BIN_X * Math.min(BIN_Y - 1, s.y[i] / W * BIN_Y | 0)]++;
  }
  self.postMessage({ from: j.from, f, bins }, [f.buffer]);
};
