// One way to play many breaks, whether the GPU or a pool of workers does it.
import { PHYS, BAULK } from "./engine.js";
import { GpuEngine, BIN_X, BIN_Y } from "./gpu-engine.js";

const stopped = () => new DOMException("stopped", "AbortError");
const orStop = (p, signal) => !signal ? p : Promise.race([p, new Promise((_, no) => { if (signal.aborted) no(stopped()); else signal.addEventListener("abort", () => no(stopped()), { once: true }); })]);

export class Batch {
  static async create(device) {
    const b = new Batch();
    if (device) try { b.gpu = await GpuEngine.create(device, 4096); } catch (e) { console.warn(e); b.gpuError = String(e.message ?? e); }
    return b;
  }
  get kind() { return this.gpu ? "gpu" : "cpu"; }
  async run(o) { await orStop(Promise.resolve(this.checked), o.signal); return this.gpu ? this.gpu.run(o) : this.#workers(o); }
  // Play the two published breaks on the GPU and on the CPU. Single precision moves their white by more than
  // 2 cm in under one break in a hundred (harder breaks drift more, with the same averages); a GPU that differs on many of them, or that never answers, is not used.
  // If the CPU side cannot run, there is nothing to compare with and the GPU stays.
  check(shots, skill) {
    if (!this.gpu) return Promise.resolve(null);
    const o = { shots, reps: Math.ceil(32 / shots.length), seed: 77, skill }, stop = new AbortController(), t0 = performance.now(); let timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => { stop.abort(); no(new Error("no answer from the GPU in 20 s")); }, 20000); });
    const p = (async () => {
      let same = 0, n = 0, why = "", alone = false;
      try {
        const [a, b] = await Promise.all([Promise.race([this.gpu.run({ ...o, signal: stop.signal }), late]), this.#workers(o).catch((e) => { why = String(e.message ?? e); return null; })]); alone = !b; n = b ? a.count : 0;
        for (let i = 0; i < n; i++) { const k = i * 8, fa = a.data[k + 2] < 0, fb = b.data[k + 2] < 0; if (fa === fb && (fa || Math.hypot(a.data[k] - b.data[k], a.data[k + 1] - b.data[k + 1]) < 0.02)) same++; }
      } catch (e) { why = String(e.message ?? e); }
      clearTimeout(timer); const ok = alone || (n > 0 && same >= 0.8 * n); if (!ok) this.gpu = null;
      return { ok, same, n, why, ms: Math.round(performance.now() - t0) };
    })();
    this.checked = p; return p;
  }
  #workers({ shots, reps = 1, seed = 1, phys = PHYS, skill, opp = 0.0005, gap = 6e-5, bins = false, onProgress, onPart, signal }) {
    const go = async () => {
      if (signal?.aborted) throw stopped();
      this.pool ??= Array.from({ length: Math.max(1, Math.min(12, (navigator.hardwareConcurrency || 4) - 1)) }, () => new Worker(new URL("./worker.js", import.meta.url), { type: "module" }));
      const count = shots.length * reps, data = new Float32Array(count * 8), all = bins ? new Uint32Array(BIN_X * BIN_Y) : null, t0 = performance.now(), chunk = Math.max(4, Math.min(24, Math.ceil(count / this.pool.length / 6)));
      let next = 0, finished = 0;
      await new Promise((done, no) => {
        // workers still hold chunks when a run is cut short, and their answers would land in the next run: start with new ones
        const end = (e) => { signal?.removeEventListener("abort", cut); this.pool?.forEach(w => w.terminate()); this.pool = null; no(e); }, cut = () => end(stopped());
        const ok = () => { signal?.removeEventListener("abort", cut); done(); }; signal?.addEventListener("abort", cut);
        const give = (w) => {
          if (next >= count) { if (finished >= count) ok(); return; }
          const from = next, n = Math.min(chunk, count - from); next += n;
          w.onmessage = ({ data: r }) => { data.set(r.f, r.from * 8); if (all) r.bins.forEach((v, i) => { all[i] += v; }); finished += r.f.length / 8; onProgress?.({ finished, count, seconds: (performance.now() - t0) / 1000 }); onPart?.(data); give(w); };
          w.onerror = (e) => end(new Error(e.message || "the simulation could not be loaded"));
          w.postMessage({ shots, reps, seed, phys, skill, opp, gap, bins, from, n });
        };
        this.pool.forEach(give);
      });
      return { data, u32: new Uint32Array(data.buffer), count, reps, seconds: (performance.now() - t0) / 1000, bins: all };
    };
    const p = (this.busy ?? Promise.resolve()).then(go); this.busy = p.catch(() => {}); return p;
  }
}
// What happened over breaks [a, b): shares of all breaks, except `pot` and `easy`, which are shares of the legal ones.
export function tally(r, a = 0, b = r.count) {
  let foul = 0, inoff = 0, pot = 0, easy = 0, short = 0, loose = 0, wrong = 0, blue = 0;
  for (let i = a; i < b; i++) {
    const o = i * 8, p = r.data[o + 2], gone = r.u32[o + 6] & 1;
    if (p < 0) { foul++; if (gone) inoff++; wrong++; } else { pot += p; if (p >= 0.5) easy++; if (r.data[o] > BAULK) { short++; wrong++; } else wrong += p; }
    loose += r.u32[o + 7] & 255; if (r.u32[o + 5] >>> 19 & 1) blue++;
  }
  const n = b - a, legal = Math.max(1, n - foul);
  return { n, foul: foul / n, inoff: inoff / n, pot: pot / legal, easy: easy / legal, short: short / n, loose: loose / n, wrong: wrong / n, blue: blue / n };
}
