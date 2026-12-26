// The main roads of data/roads.bin.gz as js/data.js unpacks it, ready for the cars of fleet.js. No imports, so that Node can run it.
export function mainRoads(D, shift = 0) {
  const s = D.p, N = s.length / 4, P = new Int32Array(N), out = []; for (let i = 0; i < N; i++) P[i] = s[i] | s[i + N] << 8 | s[i + 2 * N] << 16 | s[i + 3 * N] << 24; const n = N / 3; let o = 0;
  for (let k = 0; k < D.n.length; k++) {
    const m = D.n[k], p = new Float32Array(m * 3), fast = D.k[k] & 1, one = !!(D.k[k] >> 1), w = D.w[k] / 10; let x = 0, y = 0, z = 0, L = 0; for (let i = 0; i < m; i++, o++) { p[i * 3] = (x += P[o]) / 4; p[i * 3 + 1] = (y += P[o + n]) / 4; p[i * 3 + 2] = (z += P[o + 2 * n]) / 32 + .04; if (i) L += Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 1] - p[i * 3 - 2]); }
    // A lane that runs on from a two-way road into a carriageway, or back: `o` goes from 0 on the two-way road to 255 on the carriageway. One lane does for both, the right one of the carriageway.
    const mid = one && w > 6.4 && D.o ? D.o.subarray(o - m, o) : null; if (mid?.some((v) => v < 255)) { const q = p.slice(); for (let i = 0; i < m; i++) { const a = Math.max(0, i - 1) * 3, b = Math.min(m - 1, i + 1) * 3, dx = q[b] - q[a], dy = q[b + 1] - q[a + 1], l = Math.hypot(dx, dy) || 1, r = w / 4 * mid[i] / 255; p[i * 3] += dy / l * r; p[i * 3 + 1] -= dx / l * r; } if (L > 40) out.push({ p, fast, one, w, v: fast ? 18 : 11, gap: fast ? 95 : 170, lanes: [0] }); continue; }
    // one-way roads have two lanes where there is room for them
    if (L > 40) out.push({ p, fast, one, w, v: fast ? one ? 22 : 18 : 11, gap: fast ? 95 : 170, lanes: one ? w > 6.4 ? [-w / 4, w / 4] : [0] : [Math.max(1.3, w / 4)] });
  }
  return out;
}
