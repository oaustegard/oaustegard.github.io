// Patterns are grids of colour indexes (0 ground, 1 main, 2 and 3 accents), row 0 at the
// bottom, because that is the row the machine knits first.

const band = (g, W, y, fn) => { for (let x = 0; x < W; x++) { const c = fn(x); if (c >= 0) g[y * W + x] = c; } };

// The eight-petal rose of Selbu mittens: a square and a diamond overlaid, cut along the
// eight lines that separate the petals.
function rose(x, y, r) {
  const ax = Math.abs(x), ay = Math.abs(y);
  if (ax === 0 || ay === 0 || ax === ay) return ax + ay <= 1 ? 1 : 0;
  const inSquare = ax <= r * 0.62 && ay <= r * 0.62, inDiamond = ax + ay <= r;
  if (!(inSquare || inDiamond)) return 0;
  return (ax + ay <= 3 && Math.max(ax, ay) <= 2) ? 0 : 1;
}

function borders(g, W, y0, flip) {
  if (y0 + 7 > g.length / W) return 0;
  const rows = [
    (x) => 2,
    (x) => -1,
    (x) => ((x + (flip ? 2 : 0)) % 4 === 0 ? 1 : -1),
    (x) => ((x + (flip ? 2 : 0)) % 4 < 3 && (x % 4 !== 1 || true) ? ([1, 0, 1, 0][(x + (flip ? 1 : 0)) % 4] ? 1 : -1) : -1),
    (x) => ((x + (flip ? 0 : 2)) % 4 === 0 ? 1 : -1),
    (x) => -1,
    (x) => 2,
  ];
  rows.forEach((fn, k) => band(g, W, y0 + k, fn));
  return rows.length;
}

export function selbu(W, H) {
  const g = new Float32Array(W * H);
  const tile = Math.max(17, Math.min(25, (Math.floor(W / 3) - 1) | 1)), r = (tile - 3) / 2;
  let y = 1;
  y += borders(g, W, y, false) + 1;
  while (y + tile + 1 <= H) {
    const n = Math.max(1, Math.floor(W / (tile + 1))), pad = Math.floor((W - n * (tile + 1) + 1) / 2);
    for (let k = 0; k < n; k++) {
      const cx = pad + k * (tile + 1) + (tile - 1) / 2, cy = y + (tile - 1) / 2;
      for (let yy = 0; yy < tile; yy++) for (let xx = 0; xx < tile; xx++) {
        const X = pad + k * (tile + 1) + xx;
        if (X >= 0 && X < W) g[(y + yy) * W + X] = rose(X - cx, y + yy - cy, r);
      }
    }
    // Small diamonds between the roses.
    for (let k = 0; k <= n; k++) {
      const cx = pad + k * (tile + 1) - 1, cy = y + (tile - 1) / 2;
      for (let d = -2; d <= 2; d++) for (let e = -2; e <= 2; e++) {
        const X = cx + d, Y = cy + e;
        if (X >= 0 && X < W && Math.abs(d) + Math.abs(e) <= 2) g[Y * W + X] = Math.abs(d) + Math.abs(e) === 2 ? 3 : 2;
      }
    }
    y += tile + 1;
    if (y + 8 <= H) y += borders(g, W, y, true) + 1;
  }
  for (; y < H; y++) band(g, W, y, (x) => ((x + y) % 4 === 0 ? 1 : -1));
  return g;
}

// Lusekofte: a field of single "lice" stitches under a yoke of bands.
export function lice(W, H) {
  const g = new Float32Array(W * H).fill(1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (y % 4 === 1 && (x + (y >> 2) * 2) % 4 === 0) g[y * W + x] = 0;
  const top = H - 22;
  for (let y = Math.max(0, top); y < H; y++) for (let x = 0; x < W; x++) {
    const k = y - top, z = Math.abs(((x + 6) % 12) - 6);
    let c = 1;
    if (k === 0 || k === 21) c = 2;
    else if (k === 1 || k === 20) c = 0;
    else if (k >= 3 && k <= 9) c = z + (k - 3) === 6 || z - (k - 3) === 0 ? 0 : (z + (k - 3) < 6 && z - (k - 3) > 0 ? 2 : 1);
    else if (k >= 11 && k <= 17) c = z === (17 - k) ? 0 : (z < 17 - k ? 3 : 1);
    else if (k === 18 || k === 10 || k === 2) c = x % 2 ? 0 : 1;
    g[y * W + x] = c;
  }
  return g;
}

export function chevrons(W, H) {
  const g = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const z = Math.abs(((x + 8) % 16) - 8), k = (y + z) % 16;
    g[y * W + x] = k < 3 ? 1 : k < 5 ? 0 : k < 7 ? 2 : k === 9 ? 3 : k === 12 ? 1 : 0;
  }
  return g;
}

export function hearts(W, H) {
  const g = new Float32Array(W * H);
  const shape = ['0110110', '1111111', '1111111', '0111110', '0011100', '0001000'];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ty = Math.floor(y / 9), ox = (ty % 2) * 5, cx = (x + ox) % 10, cy = y % 9;
    const row = shape[5 - (cy - 1)];
    if (row && cx < 7 && row[cx] === '1') g[y * W + x] = ty % 3 === 0 ? 2 : 1;
  }
  return g;
}

// Any text, set in the browser's own bold face and thresholded to stitches.
export function words(W, H, text) {
  const g = new Float32Array(W * H);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  const lines = (text || 'STRIKK').toUpperCase().split(/\s+/).filter(Boolean).slice(0, 6);
  const lh = Math.min(Math.floor((H - 8) / lines.length), 18);
  x.fillStyle = '#000'; x.fillRect(0, 0, W, H); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  lines.forEach((ln, k) => {
    let size = lh;
    do { x.font = `900 ${size}px ui-sans-serif, system-ui, "Helvetica Neue", Arial, sans-serif`; size--; } while (x.measureText(ln).width > W - 4 && size > 5);
    x.fillText(ln, W / 2, H / 2 + (k - (lines.length - 1) / 2) * lh + 1);
  });
  const d = x.getImageData(0, 0, W, H).data;
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
    const on = d[((H - 1 - y) * W + xx) * 4] > 110;
    g[y * W + xx] = on ? 1 : ((y < 3 || y >= H - 3) ? (xx % 2 ? 2 : 0) : ((xx + y) % 6 === 0 ? 3 : 0));
  }
  return g;
}

export const PATTERNS = [
  { id: 'selbu', name: 'Selbu rose', make: selbu, colours: ['#f1e8d6', '#1b2030', '#a3211b', '#33608f'] },
  { id: 'lice', name: 'Lusekofte', make: lice, colours: ['#efe6d4', '#16181d', '#a3211b', '#3f6b52'] },
  { id: 'chevrons', name: 'Chevrons', make: chevrons, colours: ['#efe3cf', '#22405e', '#c8752b', '#8f2f2a'] },
  { id: 'hearts', name: 'Hearts', make: hearts, colours: ['#f4ecdf', '#b3231f', '#1f2a44', '#b3231f'] },
  { id: 'words', name: 'Your words', make: words, colours: ['#1c2233', '#f1e8d6', '#a3211b', '#2c3a57'] },
];
