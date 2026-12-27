// Landmarks of Ann Arbor drawn from models made by hand, where the shapes of the laser survey are too coarse to know them by. Positions, outlines and heights are the survey's
// (data/landmarks.json and the numbers below, in metres on the map's grid, heights above the sea); the patterns of the fronts follow the city's aerial photographs.
import * as T from "../../fun-and-games/moco/vendor/three-lite.js";
import { Builder, M, printMat } from "../../fun-and-games/moco/js/build.js";
import { mat, depthMat } from "../../fun-and-games/moco/js/glsl.js";
import { prop } from "../../fun-and-games/moco/js/props.js";
import { scene, texture, cast } from "../../fun-and-games/moco/js/world.js";
import { ring, rect, block, holes, turn, dome, column, gable, spike } from "../../fun-and-games/moco/js/landmarks.js";

// The bowl of Michigan Stadium, for the game day that gameday.js puts into it: its uniforms, its rows and its screens.
export const bowl = { u: { uGame: { value: 0 }, uFans: { value: null }, uSeats: { value: new T.Vector2(1, 1) }, uRow: { value: new Float32Array(96).fill(1) }, uEye: { value: new T.Vector3(0, 0, 0) } } };
// Steps between the blocks of seats, as rays up the stands: every other one ends half way.
export function steps(R) { const Q = [], at = (r, s) => [r[0] + r[2] * s, r[1] + r[3] * s]; let run = 0; R.forEach((r, i) => { const q = R[(i + 1) % R.length], a = at(r, 24), b = at(q, 24), L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (; run < L; run += 6.6) { const t = run / L; Q.push(r.map((v, k) => v + (q[k] - v) * t)); } run -= L; }); return Q; }
const BRICK = [0x86604f, M.brick], STONE = [0xd9cfbb, M.plaster], WHITE = [0xe8e7e2, M.plaster], DARK = [0x1b2027, M.glass], GLASS = [0x3a4854, M.glass], BLUE = "#1d3a6e", MAIZE = "#f3c63a", NAVY = 0x14264a, tau = Math.PI * 2;
const put = (b, x, y, z, a = 0) => { const m = prop(b, [1, 1, 1], 0); for (const q of [m, m.twin]) if (q) { q.position.set(x, y, z); q.rotation.z = a; q.updateMatrixWorld(true); } return m; };
const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; };
// The block letter M in a box 14 wide and 10 high.
const LETTER = [[0, 0], [4.7, 0], [4.7, 2.5], [3.7, 2.5], [3.7, 5.9], [7, 1.6], [10.3, 5.9], [10.3, 2.5], [9.3, 2.5], [9.3, 0], [14, 0], [14, 2.5], [12.9, 2.5], [12.9, 7.5], [14, 7.5], [14, 10], [10.2, 10], [7, 5.6], [3.8, 10], [0, 10], [0, 7.5], [1.1, 7.5], [1.1, 2.5], [0, 2.5]];

// ---- Michigan Stadium ------------------------------------------------------------------------------------------------
// Field, lines and stands seen from above, painted on one sheet that is laid over field and stands. Metres from the middle of the field, y to the north.
const HALF = [102, 128];
function sheet(S, size) {
  const [c, g] = canvas(size, size), kx = size / 2 / HALF[0], ky = size / 2 / HALF[1]; g.setTransform(kx, 0, 0, -ky, size / 2, size / 2); const R = S.rays, at = (r, s) => [r[0] + r[2] * s, r[1] + r[3] * s];
  const path = (P) => { g.beginPath(); P.forEach((p, i) => g[i ? "lineTo" : "moveTo"](...p)); g.closePath(); }, fill = (k, P) => { g.fillStyle = k; path(P); g.fill(); }, box = (k, x, y, w, h) => { g.fillStyle = k; g.fillRect(x - w / 2, y - h / 2, w, h); }, line = (k, w, ...P) => { g.strokeStyle = k; g.lineWidth = w; g.beginPath(); P.forEach((p, i) => g[i ? "lineTo" : "moveTo"](...p)); g.stroke(); };
  // the stands: benches in blue, a walkway two thirds of the way up, lighter benches above it
  g.fillStyle = "#9ba6b9"; g.fillRect(-HALF[0], -HALF[1], 2 * HALF[0], 2 * HALF[1]); const walk = 46.5; fill("#646f8c", R.map((r) => at(r, walk))); g.strokeStyle = "#d8d5cc"; g.lineWidth = 2.1; path(R.map((r) => at(r, walk))); g.stroke();
  steps(R).forEach((r, i) => { line("#c9c8c4", .95, at(r, i % 2 ? 21 : .6), at(r, walk)); if (i % 2) { line("#c9d3e2", .8, at(r, walk), at(r, 70)); line("#23272f", 2.4, at(r, walk + .4), at(r, walk + 3.2)); } });
  // the letter in maize seats on the east side, read from across the field
  const E = (u, v) => [48.6 + v * 1.85, 9.6 - u * 1.79]; g.strokeStyle = "#efdc8c"; g.lineWidth = 4.4; g.strokeRect(41.4, -30, 32.4, 50); fill("#efdc8c", LETTER.map(([u, v]) => E(u, v)));
  // the ground round the field, the turf and its lines; a yard is .9144 m
  const y = .9144, W = 26.667 * y; fill("#8b5a4a", R.map((r) => at(r, 0))); box("#ffffff", 0, 0, 2 * W + 3.6, 120 * y + 3.6);
  for (let i = -12; i < 12; i++) box(Math.abs(i + .5) > 10 ? BLUE : i & 1 ? "#2d5937" : "#31623c", 0, (i * 5 + 2.5) * y, 2 * W, 5 * y + .05);
  for (let i = -10; i <= 10; i++) box("#f4f6f2", 0, i * 5 * y, 2 * W, .16); for (let i = -49; i < 50; i++) if (i % 5) for (const x of [-W + .5, -6.1, 6.1, W - .5]) box("#e6ebe4", x, i * y, .62, .12);
  const text = (s, x, yy, h, a, wide) => { g.save(); g.translate(x, yy); g.rotate(a); g.scale(1, -1); g.font = `900 ${h * 1.36}px "Arial Black", Impact, "Helvetica Neue", Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; if (wide) g.scale(wide / g.measureText(s).width, 1); g.fillText(s, 0, h * .06); g.restore(); };
  g.fillStyle = MAIZE; text("MICHIGAN", 0, 55 * y, 6.2, 0, 44); text("MICHIGAN", 0, -55 * y, 6.2, Math.PI, 44);
  g.fillStyle = "#f4f6f2"; for (let i = -40; i <= 40; i += 10) { const s = String(50 - Math.abs(i)); text(s, -W + 8.2, i * y, 1.9, -Math.PI / 2); text(s, W - 8.2, i * y, 1.9, Math.PI / 2); }
  const O = (u, v) => [-4 + v * .8, 5.6 - u * .8]; g.strokeStyle = BLUE; g.lineWidth = 1; path(LETTER.map(([u, v]) => O(u, v))); g.stroke(); fill(MAIZE, LETTER.map(([u, v]) => O(u, v))); return c;
}
const SVS = /* glsl */`in vec3 position; in vec3 nrm; in vec3 uv; in float seat; out vec3 vR, vN, vU; out float vS; void main(){ vS = seat; vec4 w = modelMatrix * vec4(position, 1.); vR = w.xyz - cameraPosition; vN = nrm; vU = uv; gl_Position = project(vR); }`;
// The third number of vU is the way up the stands in metres: a bench every 66 cm, its front in shade and its seat in light.
// On game day a person stands at every seat: vS is the way along the row as a share of it, uRow the number of seats in each row, and uFans holds the clothes: a line for each row, stretched to the same length.
// Far away the dots melt into their mean. Inside the circle uEye the painted people give way to solid ones.
const SFS = /* glsl */`in vec3 vR, vN, vU; in float vS; uniform sampler2D uMap, uFans; uniform float uGame, uRow[96]; uniform vec2 uSeats; uniform vec3 uEye;
vec3 fans(vec3 a, vec2 q, float f){ vec2 c = floor(q), e = fract(q); float h = hash(c), w = pow(max(cos(6.2832 * (vS - uTime * .055)), 0.), 40.); vec4 m = texture(uFans, vec2(vS, q.y / uSeats.y)), n = texelFetch(uFans, ivec2((c.x + .5) / uRow[int(c.y)] * uSeats.x, c.y), 0); vec3 far = lin(m.rgb / max(m.a, .02)) * .8, skin = mix(vec3(.12, .06, .035), vec3(.55, .34, .24), fract(h * 7.));
  vec2 p = vec2((e.x - .5) * .5, e.y * .66 + .03 * sin(uTime * (3. + 3. * h) + h * 40.)); float body = smoothstep(.23, .19, abs(p.x)) * smoothstep(.44, .38, p.y), head = smoothstep(.115, .085, length(p - vec2(0., .47))), arm = w * smoothstep(.2, .3, p.y) * smoothstep(.05, .03, abs(abs(p.x) - .17));
  vec3 near = a * .35; near = mix(near, lin(n.rgb) * (.62 + .5 * smoothstep(0., .4, p.y)), body); near = mix(near, skin, arm); near = mix(near, p.y > .5 && h > .35 ? skin * .25 : skin, head); near = mix(a, near, step(.5, n.a));
  float k = smoothstep(.3, .9, f); vec3 r = mix(near, mix(a, far * (1. + (.5 * hash(c + floor(uTime * 2. + h * 9.)) - .25) * smoothstep(2.5, 1., f)), m.a), k); return mix(r, r * 1.5 + .05, w * .6 * m.a); }
void main(){ float seatr = clamp(vU.z / .66, 0., 95.), seatn = uRow[int(seatr)], seatf = max(fwidth(vS) * seatn, fwidth(seatr)); vec2 seatq = vec2(vS * seatn, seatr); vec3 V = -normalize(vR), N = normalize(vN), a = lin(texture(uMap, vU.xy).rgb); noSnow = 1.; if (vU.z > .3) { float r = vU.z / .66, f = fwidth(r), k = 1. - smoothstep(.12, .55, f), t = fract(r); a *= mix(1., t < .5 ? 1.22 : .72, k); if (uGame > .5 && distance((vR + cameraPosition).xy, uEye.xy) > uEye.z) a = fans(a, seatq, seatf); } else a *= .92 + .16 * texture(uNoise, vU.xy * 9.).r; outC = finish(lit(a, N, vR + cameraPosition, V, .8 + .2 * N.z, 0., 1.), vR); }`;
function stadium(S, small) {
  const [cx, cy] = S.centre, F = S.field, R = S.rays, map = texture(sheet(S, small ? 1024 : 2048), { aniso: 8 }), J = S.rays[0].length - 6, P = [], N = [], uv = [], ix = [];
  const uvOf = (x, y) => [(x + HALF[0]) / 2 / HALF[0], (HALF[1] - y) / 2 / HALF[1]], put3 = (x, y, z, n, s) => { P.push(x, y, z); N.push(...n); uv.push(...uvOf(x, y), s); return P.length / 3 - 1; };
  // the field and the ground round it: a fan
  const mid = put3(0, 0, .1, [0, 0, 1], 0), rim = R.map((r) => put3(r[0], r[1], .02, [0, 0, 1], 0)); rim.forEach((a, i) => ix.push(mid, a, rim[(i + 1) % rim.length]));
  // the stands
  const V = R.map((r) => Array.from({ length: J + 1 }, (_, j) => { const s = r[4] * j / J; return [r[0] + r[2] * s, r[1] + r[3] * s, r[5 + j] - F, s]; }));
  const rows = V.map((v, i) => v.map((p, j) => { const a = v[Math.max(0, j - 1)], b = v[Math.min(J, j + 1)], t = (b[2] - a[2]) / Math.max(b[3] - a[3], .1), l = Math.hypot(1, t); return put3(p[0], p[1], p[2], [-R[i][2] * t / l, -R[i][3] * t / l, 1 / l], Math.max(p[3], .31)); }));
  // the way along each row, from the first ray round to it again
  const seat = new Array(P.length / 3).fill(0), arc = [Array(J + 1).fill(0)]; for (let i = 0; i < R.length; i++) { const a = V[i], b = V[(i + 1) % R.length]; arc.push(arc[i].map((d, j) => d + Math.hypot(b[j][0] - a[j][0], b[j][1] - a[j][1]))); }
  const whole = arc[R.length], mark = (r, i) => r.forEach((q, j) => { seat[q] = arc[i][j] / whole[j]; }); rows.push(V[0].map((p, j) => { const q = rows[0][j]; return put3(p[0], p[1], p[2], N.slice(3 * q, 3 * q + 3), Math.max(p[3], .31)); })); rows.forEach(mark);
  Object.assign(bowl, { S, V, arc, J });
  rows.slice(0, -1).forEach((a, i) => { const b = rows[i + 1]; for (let j = 0; j < J; j++) ix.push(a[j], a[j + 1], b[j + 1], a[j], b[j + 1], b[j]); });
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(P, 3)); g.setAttribute("nrm", new T.Float32BufferAttribute(N, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 3)); g.setAttribute("seat", new T.Float32BufferAttribute(seat, 1)); g.setIndex(ix); g.computeBoundingSphere();
  const m = new T.Mesh(g, mat(SVS, SFS, { uMap: { value: map }, ...bowl.u }, { side: T.DoubleSide })); m.position.set(cx, cy, F); m.updateMatrixWorld(true); scene.add(m); cast(m, depthMat(/* glsl */`in vec3 position; void main(){ vec4 w = modelMatrix * vec4(position, 1.); gl_Position = project(w.xyz - cameraPosition); }`));

  // walls: round the field, and outside the rim where no building stands
  const b = new Builder(), next = (i) => (i + 1) % R.length; b.color(...BRICK); R.forEach((r, i) => { const q = R[next(i)]; b.quad([r[0], r[1], -.6], [q[0], q[1], -.6], [q[0], q[1], q[5] - F], [r[0], r[1], r[5] - F]); });
  const top = (i) => V[i][J]; R.forEach((r, i) => { const p = top(i), q = top(next(i)), face = Math.abs(p[1]) > 72 || Math.abs(q[1]) > 72; b.color(...(face ? BRICK : STONE)).quad([q[0], q[1], -4], [p[0], p[1], -4], [p[0], p[1], p[2] - 1.5], [q[0], q[1], q[2] - 1.5]); b.color(NAVY, M.plaster).quad([q[0], q[1], q[2] - 1.5], [p[0], p[1], p[2] - 1.5], [p[0], p[1], p[2] + 1.25], [q[0], q[1], q[2] + 1.25]); if (face) { b.color(...STONE); holes(b, [q[0], q[1]], [p[0], p[1]], 1, 6.4, [[14.8, 15.3]], 0, .12); b.color(...DARK); holes(b, [q[0], q[1]], [p[0], p[1]], 1, 4.2, [[14.2 - 2, 14.7 + 3.2]], .3, .08); } });
  // goal posts
  b.color(0xf3c63a, M.gloss); for (const s of [1, -1]) { const y = 54.86 * s; b.tube([0, y + 1.9 * s, 0], [0, y + 1.9 * s, 3.05], .09, .09, 8).tube([0, y + 1.9 * s, 3.05], [0, y, 3.05], .08, .08, 6).tube([-2.82, y, 3.05], [2.82, y, 3.05], .07, .07, 6); for (const x of [-2.82, 2.82]) b.tube([x, y, 3.05], [x, y, 13.7], .05, .05, 6); }
  for (const s of [1, -1]) for (const y of [-16, 0, 16]) b.color(NAVY, M.gloss).box(28.2 * s, y, .05, .9, 14, .8);

  // the buildings beside the stands. Corners from the survey, against the clock; the side to the field is glass between white frames, the side to the street brick piers with tall arches
  const L = (x, y) => [x - cx, y - cy], H = (z) => z - F;
  const west = { out: [[196.5, -948], [193, -952], [191.5, -961], [186, -987], [185.4, -1044], [185, -1099.5], [188, -1124.5], [190.3, -1131.5], [195, -1138.5]], field: [[203.5, -1131.5], [212.5, -1121], [208.5, -1107], [206.6, -1085], [207, -1060], [208, -1040], [208, -1018], [209.4, -1001], [212, -982], [215, -968.5], [213.5, -959], [205.5, -951]] };
  const east = { field: [[405, -951.5], [395.5, -954.5], [384.5, -968], [387.5, -978], [390.6, -991], [391.6, -1008], [390.6, -1026], [390.4, -1066], [390.6, -1097], [385.5, -1114], [381, -1127], [391.8, -1134.5], [400.5, -1142.5]], out: [[405.2, -1134], [407.5, -1127.5], [411, -1106], [414, -1097], [414.6, -1046], [415.4, -1004], [414.6, -986], [412, -972], [409, -962.5], [407.4, -955.5]] };
  const roof = 295.6, wall = (p, q, f) => { const L_ = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L_ > 1.5) f(p, q, L_); };
  for (const [side, order] of [[west, ["out", "field"]], [east, ["field", "out"]]]) {
    const A = side[order[0]].map((p) => L(...p)), B = side[order[1]].map((p) => L(...p)), P2 = [...A, ...B]; b.color(...BRICK).prism(P2, -4, H(roof)); b.color(...WHITE).prism(P2.map(([x, y]) => [x, y]), H(roof), H(roof) + .05);
    const street = side.out.map((p) => L(...p)), field = side.field.map((p) => L(...p));
    for (let i = 1; i < street.length; i++) wall(street[i - 1], street[i], (p, q, l) => {
      const n = Math.max(1, Math.round(l / 8.6)), u = [(q[0] - p[0]) / l, (q[1] - p[1]) / l], o = [u[1], -u[0]]; b.color(...STONE); holes(b, p, q, 1, l, [[H(277.2), H(277.9)], [H(290.4), H(291.3)], [H(roof) - 1, H(roof) + .3]], 0, .14);
      b.color(...STONE); holes(b, p, q, n, 6.1, [[H(272.5), H(284.5)]], .34, .1); b.color(...GLASS); holes(b, p, q, n, 5.2, [[H(272.5), H(284.3)]], .34, .18); holes(b, p, q, n * 2, 2.5, [[H(292), H(294.4)]], 0, .12); b.color(...STONE); holes(b, p, q, n, 6.1, [[H(276.9), H(277.5)]], 0, .24);
      b.color(...BRICK); for (let k = 0; k <= n; k++) { const x = p[0] + u[0] * l * k / n + o[0] * .4, y = p[1] + u[1] * l * k / n + o[1] * .4; b.push(x, y, 0, Math.atan2(u[1], u[0])); b.box(0, 0, -4, 1.5, 1.1, H(roof) + 4.9, "b"); b.color(...STONE).box(0, 0, H(roof) + .9, 1.8, 1.4, .5); b.color(...BRICK); b.pop(); }
    });
    for (let i = 1; i < field.length; i++) wall(field[i - 1], field[i], (p, q, l) => {
      const n = Math.max(1, Math.round(l / 6.5)); b.color(...WHITE); holes(b, p, q, 1, l, [[8, H(roof) + .4]], 0, .1); b.color(...DARK); holes(b, p, q, n, l / n - .7, [[H(279.6), H(282.6)]], 0, .2); b.color(...GLASS); holes(b, p, q, n, l / n - .5, [[H(284.2), H(287.4)], [H(288.4), H(291)], [H(291.9), H(294.6)]], 0, .2); b.color(...STONE); holes(b, p, q, 1, l, [[H(283), H(284)]], 0, .8); b.color(NAVY, M.plaster); holes(b, p, q, 1, l, [[H(277.8), H(279.2)]], 0, .5);
    });
  }
  // what stands on their roofs: end towers, press box, lift shafts
  const tower = (Q, z, arches = true) => { const K = Q.map((p) => L(...p)); b.color(...BRICK).prism(K, H(287), H(z)); K.forEach((p, i) => wall(p, K[(i + 1) % K.length], (p, q, l) => { b.color(...STONE); holes(b, p, q, 1, l + .3, [[H(z) - 1, H(z) + .2]], 0, .16); if (arches) { b.color(...GLASS); holes(b, p, q, Math.max(1, Math.round(l / 5)), 2.6, [[H(z) - 4, H(z) - 1.9]], .3, .12); } })); };
  tower([[195.9, -947.6], [205.4, -951.2], [201.5, -961.3], [192, -958.5]], 300.4); tower([[190, -962], [200.4, -964.5], [197.6, -987], [186.1, -987]], 300.5); tower([[185.2, -1099.5], [197.6, -1098.6], [197.6, -1123.5], [188.2, -1125]], 300.5); tower([[190, -1127.5], [201, -1126], [202.8, -1132], [194.6, -1138.6]], 300.4);
  tower([[395.6, -954.5], [405, -951.6], [407.8, -960], [398, -964.2]], 300.5); tower([[400.6, -967], [409.6, -964.2], [413, -990], [403.6, -991.8]], 300.5); tower([[403.6, -1004.4], [416, -1004.4], [416, -1016.4], [403.6, -1016.4]], 300.6); tower([[400, -1103], [410, -1103.4], [407, -1129.8], [397.4, -1125.6]], 300.5); tower([[391.6, -1134], [397, -1128.6], [405, -1133], [400.6, -1142.2]], 300.4);
  const pb = [[208.3, -1024.6], [191.6, -1024.6], [191, -1061], [207.4, -1061]].map((p) => L(...p)); b.color(...WHITE).prism(pb, H(roof), H(298.7)); b.color(...GLASS); holes(b, pb[3], pb[0], 9, 3.6, [[H(roof) + .5, H(298.1)]], 0, .1); b.color(0xc4c5c3, M.plaster); for (const [x, y, w, d, z] of [[199, -998, 4, 15, 297.8], [199, -1082, 4.6, 15, 298.8], [398, -1042, 7, 3, 299], [398, -1057, 7, 3, 298.9], [398.4, -1086, 4, 12, 298.7], [396.6, -1004, 5, 13, 298.7]]) { const [u, v] = L(x, y); block(b, u - w / 2, v - d / 2, u + w / 2, v + d / 2, H(roof), H(z)); }
  // the two screens over the ends
  const [sc, sg] = canvas(1024, 384); sg.fillStyle = "#0b1a38"; sg.fillRect(0, 0, 1024, 384); sg.fillStyle = MAIZE; sg.beginPath(); LETTER.forEach(([u, v], i) => sg[i ? "lineTo" : "moveTo"](372 + u * 20, 230 - v * 20)); sg.fill(); sg.font = '900 74px "Arial Black", Impact, Arial, sans-serif'; sg.textAlign = "center"; sg.fillText("THE BIG HOUSE", 512, 326, 900); const screen = printMat(texture(sc), { gloss: .2, glow: 1.6 }), plain = sg.getImageData(0, 0, 1024, 384);
  bowl.screen = (score) => { const [c, g] = canvas(1024, 384); g.putImageData(plain, 0, 0); if (score) { g.fillStyle = "#0b1a38"; g.fillRect(0, 0, 1024, 384); g.textAlign = "center"; [["MICHIGAN", score[0], 290, MAIZE], ["VISITORS", score[1], 750, "#e8e7e2"]].forEach(([name, n, x, k]) => { g.fillStyle = k; g.font = '900 72px "Arial Black", Impact, Arial, sans-serif'; g.fillText(name, x, 110, 420); g.font = '900 170px "Arial Black", Impact, Arial, sans-serif'; g.fillText(n, x, 300); }); } const old = screen.uniforms.uMap.value; screen.uniforms.uMap.value = texture(c); old.dispose(); };       // an uploaded canvas is emptied, so each picture gets its own
  for (const [y, s] of [[-919.5, 1], [-1172.5, -1]]) {
    const v = y - cy, z0 = H(281.2), z1 = z0 + 18.9; b.color(NAVY, M.plaster); block(b, -27.6, v - 1.3, 27.6, v + 1.3, z0 - 1, z1 + 1); b.box(0, v, z1 + 1, 18, 1.6, 2.2); b.color(0xb9c3cf, M.plaster); for (let x = -24; x <= 24; x += 5.33) b.tube([x, v + .9 * s, 0], [x, v + .9 * s, z0 - .9], .75, .75, 12);
    b.color(0xf3c63a, M.plaster); { const k = 1.5, q = LETTER.map(([u, w]) => [(u - 7) * k * -s, z0 + 1.9 + w * k]), f = T.ShapeUtils.triangulateShape(q.map((p) => new T.Vector2(...p)), []); for (const t of f) b.tri(...t.map((i) => [q[i][0], v + 1.36 * s, q[i][1]])); }
    const G = new T.BufferGeometry(), w = 26.35, yy = v - 1.36 * s; G.setAttribute("position", new T.Float32BufferAttribute([-w * s, yy, z0, w * s, yy, z0, w * s, yy, z1, -w * s, yy, z1], 3)); G.setAttribute("nrm", new T.Float32BufferAttribute([0, -s, 0, 0, -s, 0, 0, -s, 0, 0, -s, 0], 3)); G.setAttribute("uv", new T.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2)); G.setIndex([0, 1, 2, 0, 2, 3]); G.computeBoundingSphere(); const p = new T.Mesh(G, screen); p.position.set(cx, cy, F); p.updateMatrixWorld(true); scene.add(p);
  }
  put(b, cx, cy, F);
}
// Height of the field or of the stands at a place, null outside the stadium.
export function floor(D) {
  const S = D.stadium, [cx, cy] = S.centre, [hx, hy] = S.half, R = S.corner, J = S.rays[0].length - 6;
  return (x, y) => {
    x -= cx; y -= cy; if (Math.abs(x) > 105 || Math.abs(y) > 130) return null; const a = Math.abs(x) - hx + R, b = Math.abs(y) - hy + R, out = a > 0 && b > 0 ? Math.hypot(a, b) - R : Math.max(a, b) - R; if (out <= 0) return S.field + .02;
    let best = 0, near = 1e9; for (let i = 0; i < S.rays.length; i++) { const r = S.rays[i], d = Math.abs((x - r[0]) * r[3] - (y - r[1]) * r[2]) + ((x - r[0]) * r[2] + (y - r[1]) * r[3] < 0 ? 1e6 : 0); if (d < near) { near = d; best = i; } }
    const r = S.rays[best]; if (out > r[4]) return null; const j = out / r[4] * J, k = Math.min(J - 1, Math.floor(j)); return r[5 + k] + (r[6 + k] - r[5 + k]) * (j - k);
  };
}

// ---- the rest of the campus -------------------------------------------------------------------------------------------
const LIME = [0xd8cdb8, M.plaster], SHADE = [0xb9ae99, M.plaster], RED = [0x644738, M.brick], SALMON = [0xa9705a, M.brick], ROCK = [0xb3a68f, M.stone], SLATE = [0x7b8582, M.roof], VERDE = [0x7f9f93, M.copper], TILE = [0xa0644c, M.roof], TAR = [0x4a4a4c, M.matte], PANE = [0x2c3640, M.pane];
// The same front on all four sides of a square: f draws the one that looks south, at y = -w.
const four = (b, f) => { for (let k = 0; k < 4; k++) { b.push(0, 0, 0, k * Math.PI / 2); f(k); b.pop(); } };
const teeth = (b, p, q, z, w = 1.1, h = 1, d = .5) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(2, Math.round(L / w / 2)), a = Math.atan2(q[1] - p[1], q[0] - p[0]); for (let i = 0; i <= n; i++) { b.push(p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n, z, a); b.box(0, 0, 0, L / n * .5, d, h, "b"); b.pop(); } };
const crown = (b, x0, y0, x1, y1, z, w, h, d) => { const R = rect(x0, y0, x1, y1); R.forEach((p, i) => teeth(b, p, R[(i + 1) % 4], z, w, h, d)); };
const octagon = (x, y, r) => ring(x, y, r, 8, tau / 16, tau / 16 + tau);

// Burton Memorial Tower: ten floors of narrow windows between shallow piers, the bells behind stone grilles, a stepped crown, a copper roof.
function burton(b) {
  const w = 6.2, X = [-6.2, -4.75, -3.15, -1.05, 1.05, 3.15, 4.75, 6.2]; b.color(...LIME); block(b, -w, -w, w, w, -3, 43.6); block(b, -5.75, -5.75, 5.75, 5.75, 43.5, 49.5); block(b, -5.45, -5.45, 5.45, 5.45, 49.4, 55); block(b, -5.7, -5.7, 5.7, 5.7, 54.9, 55.7); block(b, -7, -7, 7, 7, -3, 1); four(b, () => {
    b.color(...LIME); for (const x of X) if (Math.abs(x) < 6) { b.box(x, -w, 1, .5, .5, 43.4, "b"); if (Math.abs(x) < 4) { b.box(x, -5.75, 43.5, .62, .55, 6.6, "b"); b.box(x, -5.45, 49.4, .55, .5, 5.2, "b"); } } for (const s of [1, -1]) { b.box(6.05 * s, -6.05, 1, 1, 1, 43.6, "b"); b.box(5.6 * s, -5.6, 43.5, .9, .9, 6.6, "b"); }
    b.color(...PANE); for (let k = 0; k < 10; k++) { const z = 3 + k * 3.2; for (const x of [-.42, .42]) holes(b, [x - .5, -w], [x + .5, -w], 1, .6, [[z, z + 1.5]], 0, .05); for (const x of [-3.95, 3.95]) holes(b, [x - .6, -w], [x + .6, -w], 1, .6, [[z, z + 1.1]], 0, .05); }
    b.color(...DARK); for (const x of [-2.1, 0, 2.1]) { holes(b, [x - 1, -w], [x + 1, -w], 1, 1.45, [[36.6, 42.4]], 0, .06); holes(b, [x - 1, -5.75], [x + 1, -5.75], 1, 1.1, [[46, 48.6]], 0, .06); } for (const x of [-3.95, 3.95]) holes(b, [x - .6, -w], [x + .6, -w], 1, .8, [[36.6, 38.6], [39.6, 41]], 0, .06);
    b.color(...LIME); for (const x of [-2.1, 0, 2.1]) for (const u of [-.36, 0, .36]) b.box(x + u, -w - .12, 36.6, .1, .12, 5.8, "b"); for (const x of [-2.1, 0, 2.1]) for (const z of [38.4, 40.3]) b.box(x, -w - .12, z, 1.45, .14, .2);
    b.color(...SHADE); for (const x of [-2.1, 0, 2.1]) holes(b, [x - 1, -5.45], [x + 1, -5.45], 1, 1.2, [[50, 54.3]], 0, .05); });
  b.color(...VERDE); const e = 5.15, z = 55.6, t = 59; for (let k = 0; k < 4; k++) { const q = rect(-e, -e, e, e), u = q[k], v = q[(k + 1) % 4]; b.tri([...u, z], [...v, z], [0, 0, t]); for (let i = 1; i < 12; i++) { const s = i / 12, p = [u[0] + (v[0] - u[0]) * s, u[1] + (v[1] - u[1]) * s], m = 1 - Math.abs(2 * s - 1); b.tube([...p, z + .05], [p[0] * (1 - m), p[1] * (1 - m), z + (t - z) * m + .05], .06, .06, 3); } b.tube([...u, z], [0, 0, t + .05], .1, .1, 4); }
}
// Lurie Tower on North Campus: a brick shaft that widens in stone fins round the bells, under a low copper roof, on a brick base with two copper-roofed huts.
function lurie(b) {
  const w = 4.2; b.color(...SALMON); block(b, -w, -w, w, w, -3, 44); block(b, -1.4, -7.4, 11, 7.4, -3, 3.4); b.color(...LIME); block(b, -1.7, -7.7, 11.3, 7.7, 3.3, 3.8);
  four(b, () => { b.color(...DARK); for (const x of [-1.5, 1.5]) holes(b, [x - 1, -w], [x + 1, -w], 1, 1, [[6, 27]], 0, .06); holes(b, [-3.6, -w], [3.6, -w], 3, 1.5, [[31.5, 42.5]], 0, .06); b.color(...LIME); for (const x of [-3.6, -1.2, 1.2, 3.6]) { b.box(x, -w - .55, 27, .62, 1.1, 17, ""); b.box(x, -w - 1.35, 30.5, .62, .9, 13.5, ""); b.box(x, -w - 2, 34.5, .62, .7, 8.6, ""); } b.box(0, -w - .4, 27.6, 8.4, .9, .7); b.box(0, -w - .3, 43.6, 8.8, .9, 1); });
  b.color(...LIME); block(b, -4.6, -4.6, 4.6, 4.6, 44, 45.4); b.color(...VERDE); const e = 5.1, i = 1.5; for (let k = 0; k < 4; k++) { const Q = rect(-e, -e, e, e), q = rect(-i, -i, i, i); b.quad([...Q[k], 45.3], [...Q[(k + 1) % 4], 45.3], [...q[(k + 1) % 4], 50], [...q[k], 50]); for (let j = 1; j < 14; j++) { const s = j / 14, m = Math.min(1, Math.min(s, 1 - s) * e * 2 / (e - i)), p = [Q[k][0] + (Q[(k + 1) % 4][0] - Q[k][0]) * s, Q[k][1] + (Q[(k + 1) % 4][1] - Q[k][1]) * s], n = [Math.sign(Math.abs(Q[k][0] + Q[(k + 1) % 4][0]) > 1 ? Q[k][0] : 0), Math.sign(Math.abs(Q[k][1] + Q[(k + 1) % 4][1]) > 1 ? Q[k][1] : 0)]; b.tube([...p, 45.36], [p[0] - n[0] * (e - i) * m, p[1] - n[1] * (e - i) * m, 45.36 + 4.7 * m], .06, .06, 3); } } b.color(0xb9c4c2, M.pane); block(b, -i, -i, i, i, 49.6, 50.4);
  for (const y of [-5, 5.4]) { b.color(...SALMON); block(b, 6, y - 2.2, 10.6, y + 2.2, 3, 11.4); b.color(...DARK); holes(b, [6.6, y - 2.2], [10, y - 2.2], 1, 2, [[4, 9.4]], 0, .05); gable(b, 5.7, y - 2.5, 10.9, y + 2.5, 11.3, 13.4, "x", VERDE, SALMON); }
}
// Hill Auditorium: dark red brick, a tiled roof round a flat middle, and to the south five tall bays between limestone columns.
function hill(b) {        // the middle of the house at (0, 0), its front at y = -18.5
  const X = 22.4, S = -18.5, N = 19; b.color(...RED); block(b, -X, S, X, N, -2, 17); block(b, -17, N - .2, 18, 36.4, -2, 15.2); b.color(...TAR); b.quad([-16.6, N, 18.6], [17.6, N, 18.6], [17.6, 36, 15.25], [-16.6, 36, 15.25]); b.color(...RED); b.quad([-17, 36.4, 15.2], [-17, N, 18.7], [-17, N, 10], [-17, 36.4, 10]).quad([18, N, 18.7], [18, 36.4, 15.2], [18, 36.4, 10], [18, N, 10]);
  block(b, -26.5, 5, -17, 35, -2, 4.6); for (const s of [1, -1]) { b.color(...RED); block(b, Math.min(s * X, s * 25.8), -16, Math.max(s * X, s * 25.8), 4, -2, 15.6); b.color(...LIME); block(b, Math.min(s * X, s * 26), -16.2, Math.max(s * X, s * 26), 4.2, 15.5, 16.2); b.color(...PANE); s > 0 ? holes(b, [25.8, -14], [25.8, 2], 3, 1.5, [[2, 5], [7.5, 11.5]]) : holes(b, [-25.8, 2], [-25.8, -14], 3, 1.5, [[2, 5], [7.5, 11.5]]); }
  // cornice and roof
  b.color(0x8b5a44, M.plaster); block(b, -X - 1.1, S - 1.1, X + 1.1, N + 1.1, 16.9, 17.6); b.color(0x5b3a2e, M.plaster); for (let x = -X - .4; x <= X + .5; x += 1.3) { b.box(x, S - .7, 16.2, .4, 1, .7); b.box(x, N + .7, 16.2, .4, 1, .7); }
  b.color(...TILE); const o = [-X - 1.4, S - 1.4, X + 1.4, N + 1.4], n = [-15.6, -11.6, 15.6, 12.4], z0 = 17.5, z1 = 24.6, Q = rect(...o), q = rect(...n); for (let k = 0; k < 4; k++) b.quad([...Q[k], z0], [...Q[(k + 1) % 4], z0], [...q[(k + 1) % 4], z1], [...q[k], z1]); b.color(...TAR); b.quad(...rect(...n).map((p) => [...p, z1 - .1])); { const r = rect(-5, -9, 5.4, 7.4), a = [.2, -4, 26.4], c = [.2, 2.4, 26.4]; b.quad([...r[1], z1], [...r[2], z1], c, a).quad([...r[3], z1], [...r[0], z1], a, c).tri([...r[0], z1], [...r[1], z1], a).tri([...r[2], z1], [...r[3], z1], c); } b.color(...VERDE); for (const x of [-10.4, 9.8]) block(b, x - 2.1, -7, x + 2.1, -1.4, z1, z1 + 1.4);
  // the front
  const y = S, W = 17.2, top = 14.4, step = (W * 2 - 3.2) / 5; b.color(...LIME); block(b, -W, y - .55, W, y + .1, 0, top); b.color(0x6d5b4c, M.plaster).quad([-W + 1.6, y - .6, 1], [W - 1.6, y - .6, 1], [W - 1.6, y - .6, 12.4], [-W + 1.6, y - .6, 12.4]); for (let i = 0; i < 5; i++) { const x = -W + 1.6 + step * (i + .5); b.color(...DARK); holes(b, [x - 2.2, y - .6], [x + 2.2, y - .6], 1, 3.6, [[1, 4.6]], 0, .05); b.color(...PANE); holes(b, [x - 2.2, y - .6], [x + 2.2, y - .6], 2, 1.6, [[6, 10.4]], 0, .05); b.color(...LIME); b.box(x, y - .75, 10.8, 2.4, .5, 1.5); b.box(x, y - .8, 4.9, step - .8, .6, .6); }
  b.color(...LIME); for (let i = 1; i < 5; i++) column(b, -W + 1.6 + step * i, y - 1.2, .9, 12.5, .72, 12); block(b, -W, y - 1.9, W, y, 12.4, top); block(b, -W - .3, y - 2.2, W + .3, y, top, top + .5); for (const s of [1, -1]) { b.box(s * (W - .7), y - 1, 0, 1.8, 1.9, top, "b"); b.box(s * 19.9, y - .1, 4.4, 4.9, .5, .7); b.box(s * 19.9, y - .1, 13, 4.9, .5, .7); } b.color(0xcfc6b5, M.plaster); for (let i = 0; i < 5; i++) block(b, -W, y - 2.4 - i * .5, W, y, -1, .9 - i * .2);
  b.color(...PANE); for (const s of [1, -1]) { s > 0 ? holes(b, [X, 5], [X, 17], 3, 1.6, [[2, 5], [7.5, 11.5]]) : holes(b, [-X, 17], [-X, 5], 3, 1.6, [[7.5, 11.5]]); s > 0 ? holes(b, [18, 21], [18, 35], 4, 1.3, [[3, 5], [7, 10]]) : 0; } holes(b, [16, 36.4], [-15, 36.4], 7, 1.3, [[3, 5], [7, 10]]);
}
// The middle of Angell Hall: eight Doric columns on a broad flight of steps, a closed attic behind, the small dome of its observatory on the roof.
function angell(b) {      // (0, 0) at the foot of the wall behind the columns
  const h = 17.8, Y = 20.4; b.color(...LIME); block(b, 0, -21, 22.4, 21, -2, 23.4); block(b, -.35, -21.3, 22.7, 21.3, 23.3, 24.2); block(b, 11, -3, 22, 19, 24, 25.6); b.color(0xdadad6, M.matte); b.quad([.8, -20, 24.25], [21.6, -20, 24.25], [21.6, 20, 24.25], [.8, 20, 24.25]);
  b.color(...LIME); block(b, -5.2, -Y, 0, Y, -2, 1.5); for (const s of [1, -1]) block(b, -5, Math.min(s * 17.2, s * Y), 0, Math.max(s * 17.2, s * Y), 0, h); for (let i = 0; i < 8; i++) column(b, -3.8, -15.7 + i * 4.486, 1.5, h - 2.6, .95, 16); block(b, -5, -Y, 0, Y, h - 2.6, h - .2); block(b, -5.7, -Y - .6, 0, Y + .6, h - .3, h + .5); block(b, -5, -Y, 0, Y, h + .4, h + 1.8); b.color(...SHADE); for (let y = -Y + .8; y < Y; y += 1.12) b.box(-5.05, y, h - 1.5, .14, .5, 1.1); 
  b.color(0xcfc6b5, M.plaster); for (let i = 0; i < 8; i++) block(b, -5.6 - i * .55, -17, -5, 17, -2, 1.3 - i * .19); b.color(...DARK); holes(b, [0, 17], [0, -17], 7, 2.5, [[1.6, 6.8]], 0, .08); b.color(...PANE); holes(b, [0, 17], [0, -17], 7, 2.2, [[8.4, 13.6]], 0, .08); b.color(...SHADE); holes(b, [0, 19], [0, -19], 9, 2.6, [[19.6, 22.4]], 0, .06); b.color(0xe4e5e3, M.gloss); turn(b, 7.2, 1, [[2.9, 24], [2.9, 26.6]], 20); dome(b, 7.2, 1, 26.6, 2.9, 3, 20, 6); b.color(...PANE); for (const s of [1, -1]) s > 0 ? holes(b, [22, 21], [1, 21], 5, 1.4, [[19.5, 22]]) : holes(b, [1, -21], [22, -21], 5, 1.4, [[19.5, 22]]); holes(b, [22.4, -20], [22.4, 20], 11, 1.5, [[2, 4.4], [6, 8.4], [10, 12.4], [14, 16.4], [18, 20.4]]);
}
// What the survey's shapes lack: turrets, pinnacles, columns, domes and gates, set on the surveyed buildings.
function lawgate(b) {     // the gate tower of the Law Quadrangle on South University Avenue, four turrets with leaden caps
  b.color(...ROCK); block(b, -4.8, -5.4, 4.8, 5.4, -2, 18.6); b.color(...LIME); block(b, -5, -5.6, 5, 5.6, 17.4, 17.9); crown(b, -4.8, -5.4, 4.8, 5.4, 18.5, 1, 1.1, .5); for (const x of [-4.6, 4.6]) for (const y of [-5.2, 5.2]) { b.color(...ROCK).prism(octagon(x, y, 1.75), -2, 20.6); b.color(...LIME).prism(octagon(x, y, 1.95), 20.4, 21.1).prism(octagon(x, y, 1.9), 13.4, 13.8); b.color(0x9fa9ad, M.gloss); turn(b, x, y, [[1.85, 21.1], [1.9, 21.7], [1.55, 22.5], [.8, 23.2], [.25, 23.8], [.12, 24.8]], 8); }
  for (const s of [1, -1]) { b.push(0, 0, 0, s > 0 ? 0 : Math.PI); b.color(...LIME); holes(b, [-2.7, -5.4], [2.7, -5.4], 1, 5, [[0, 5.4]], .75, .1); b.color(0x15161a, M.matte); holes(b, [-2.4, -5.4], [2.4, -5.4], 1, 4, [[0, 5]], .75, .16); b.color(...LIME); holes(b, [-2.6, -5.4], [2.6, -5.4], 1, 4.7, [[9, 15.6]], 0, .1); b.color(...PANE); holes(b, [-2.2, -5.4], [2.2, -5.4], 3, 1.15, [[9.4, 12], [12.5, 15.2]], 0, .16); b.pop(); }
}
function lawlibrary(b) {  // the reading room of the Legal Research Building: tall windows between buttresses, pinnacles on its corner towers. (0, 0) in the middle of its north wall
  const T = [[-37.6, -2.4], [31.2, -2.4], [-37.6, -19], [31.2, -19]]; for (const [x, y] of T) { b.color(...LIME); crown(b, x, y, x + 6.6, y + 7, 25.6, 1, 1.2, .5); for (const [u, v] of rect(x, y, x + 6.6, y + 7)) { b.color(...ROCK).prism(octagon(u, v, 1.05), -2, 27.4); b.color(...LIME).prism(octagon(u, v, 1.2), 24.6, 25.1); spike(b, u, v, 27.4, 1.2, 3.6, 8, tau / 16); } }
  for (let i = 0; i <= 8; i++) { const x = -30.4 + i * 7.6; b.color(...ROCK); b.box(x, .5, -2, 1.2, 2.6, 17, "b"); b.box(x, .1, 15, 1.1, 1.7, 5, "b"); b.color(...LIME); b.box(x, .1, 20, 1.2, 1.8, .5); spike(b, x, 0, 20.5, .8, 3.6); if (i < 8) { holes(b, [x + 6.6, 0], [x + 1, 0], 1, 4.9, [[7.4, 15.6]], .8, .12); b.color(...PANE); holes(b, [x + 6.4, 0], [x + 1.2, 0], 3, 1.25, [[7.8, 15.6]], .8, .2); } } b.color(...LIME); teeth(b, [-30, .2], [30, .2], 20.9, 1.2, .9, .4);
}
function union(b) {       // the tower of the Michigan Union: (0, 0) in its middle
  b.color(...LIME); crown(b, -4.5, -4.9, 4.5, 4.9, 31.4, .9, 1.4, .6); block(b, -4.75, -5.15, 4.75, 5.15, 30.4, 31.4); block(b, -4.7, -5.1, 4.7, 5.1, 21.4, 21.9); for (const x of [-4.5, 4.5]) for (const y of [-4.9, 4.9]) { b.box(x, y, 0, 1.3, 1.3, 32.4, "b"); spike(b, x, y, 32.4, .95, 1.6); }
  const W = (p, q) => { b.color(...LIME); holes(b, p, q, 3, 2.1, [[22.6, 29.4]], 0, .1); b.color(...PANE); holes(b, p, q, 3, 1.35, [[23, 26], [26.5, 29]], 0, .17); }; W([-3.6, -4.9], [3.6, -4.9]); W([4.5, -4], [4.5, 4]); W([3.6, 4.9], [-3.6, 4.9]); W([-4.5, 4], [-4.5, -4]);
  b.color(...LIME); holes(b, [4.5, -4], [4.5, 4], 1, 6.6, [[0, 7]], .6, .12); block(b, 4.5, -3.6, 5.2, 3.6, 8.6, 9.2); b.color(0x15161a, M.matte); holes(b, [4.5, -3.4], [4.5, 3.4], 1, 4, [[0, 5.4]], .7, .2); b.color(...PANE); holes(b, [4.5, -3.4], [4.5, 3.4], 3, 1.4, [[10, 12.6], [14, 16.6], [17.6, 20]], 0, .12);
}
function westhall(b) {    // the Engineering Arch and the two copper-domed stair turrets behind it. (0, 0) in the middle of the arch, to the south-east
  b.push(0, 0, 0, Math.PI / 4); b.color(...LIME); holes(b, [-4.4, 0], [4.4, 0], 1, 8.4, [[0, 6]], .7, .12); b.color(0x15161a, M.matte); holes(b, [-3.6, 0], [3.6, 0], 1, 6.4, [[0, 5.4]], .7, .2); b.color(...LIME); b.box(0, -.1, 11.4, 19, .4, .5); for (const x of [-6.6, 6.6]) b.box(x, -.2, 0, 1.1, .8, 11.4, "b"); b.pop(); b.push(-14.4, 14.4, 0, Math.PI * 1.25); b.color(0x15161a, M.matte); holes(b, [-3, 0], [3, 0], 1, 5.4, [[0, 5]], .7, .12); b.pop();
  for (const [x, y] of [[-18.6, 12.1], [-9, 21.5]]) { b.color(0xa0604a, M.brick).prism(octagon(x, y, 2.75), -2, 20.6); b.color(...LIME).prism(octagon(x, y, 3), 20.4, 21); b.color(...PANE); const P = octagon(x, y, 2.75); for (let i = 0; i < 8; i++) holes(b, P[i], P[(i + 1) % 8], 1, 1, [[16.6, 19.6]], .5, .05); b.color(...VERDE); turn(b, x, y, [[3.05, 21], [2.9, 22.4], [2.3, 23.9], [1.3, 25], [.4, 25.5], [.3, 26.4], [.05, 27.6]], 16); }
}
function observatory(b) { // Detroit Observatory of 1854: the round room and the white dome over the square house
  b.color(0xcdbd9d, M.plaster); turn(b, 0, 0, [[4.05, 6], [4.05, 8.6], [4.25, 8.7], [4.25, 9]], 28); b.color(0xe9e9e6, M.plaster); dome(b, 0, 0, 9, 4.05, 4.1, 28, 8); b.color(0xcfd0ce, M.plaster); b.box(0, 0, 9, .9, 8.3, 3.6, "tb"); b.color(0xe9e4d6, M.plaster); b.box(0, 6.3, 0, 3.6, 1.6, .5); for (const x of [-1.4, 1.4]) b.tube([x, 6.7, .4], [x, 6.7, 3.4], .2, .17, 10); b.box(0, 6.3, 3.4, 3.8, 1.8, .5);
}
function cube(b) {        // Tony Rosenthal's Cube on Regents Plaza: black steel on one corner, and it turns
  const s = 4.57, C = s * Math.sqrt(3) / 2; b.color(0x1d1e21, M.gloss); b.push(0, 0, C + .15, .4); b.push(0, 0, 0, 0, Math.atan(Math.SQRT2), 0); b.push(0, 0, 0, Math.PI / 4); b.box(0, 0, -s / 2, s, s, s); b.color(0x2b2c30, M.gloss); for (const k of [0, 1, 2]) { b.push(0, 0, 0, 0, k === 1 ? Math.PI / 2 : 0, k === 2 ? Math.PI / 2 : 0); for (const u of [1, -1]) { b.box(s * .22, s * .2, u * s / 2 - .16, s * .42, s * .38, .34); b.box(-s * .25, -s * .22, u * s / 2 - .12, s * .3, s * .42, .28); } b.pop(); } b.pop(); b.pop(); b.pop(); b.color(0x2b2c30, M.gloss).tube([0, 0, -.2], [0, 0, .7], .28, .16, 10);
}
function fountain(b) {    // Cooley Fountain on Ingalls Mall: Triton and his children in a round pool
  b.color(0xc9bfae, M.plaster); turn(b, 0, 0, [[6.6, -.4], [6.6, .55], [6, .55], [6, .1]], 40); b.color(0x4f7f8b, M.gloss); b.prism(ring(0, 0, 6, 40), .1, .32); b.color(0x4b6f60, M.bronze); turn(b, 0, 0, [[1.5, .2], [1.1, .9], [.6, 1.2]], 14); b.tube([0, 0, 1], [0, 0, 2.6], .42, .3, 8, true).tube([0, 0, 2.6], [0, 0, 3.2], .22, .2, 8, true).tube([.2, 0, 2.4], [1, .4, 3.2], .13, .1, 6, true).tube([-.2, 0, 2.4], [-1, .1, 2.2], .13, .1, 6, true); for (let i = 0; i < 4; i++) { const a = i * tau / 4 + .5, x = Math.cos(a) * 3.2, y = Math.sin(a) * 3.2; b.tube([x, y, .2], [x * .95, y * .95, 1.2], .3, .2, 7, true); }
}
const sign = (words, w, h, { bg = "#16181d", fg = "#fff4d2", edge = "#d9a63a", up = false, size = .7 } = {}) => { const k = 512 / Math.max(w, h), [c, g] = canvas(Math.round(w * k), Math.round(h * k)); g.fillStyle = edge; g.fillRect(0, 0, c.width, c.height); const e = Math.max(4, c.width * .02); g.fillStyle = bg; g.fillRect(e, e, c.width - 2 * e, c.height - 2 * e); g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle"; if (up) { const n = words.length, s = c.height / (n + .5); g.font = `900 ${s * .86}px "Arial Black", Impact, Arial, sans-serif`; [...words].forEach((q, i) => g.fillText(q, c.width / 2, s * (i + .8), c.width * .8)); } else words.split("\n").forEach((t, i, L) => { g.font = `900 ${c.height * size / L.length}px "Arial Black", Impact, Arial, sans-serif`; g.fillText(t, c.width / 2, c.height * (i + .54) / L.length, c.width * .92); }); return printMat(texture(c), { gloss: .15, glow: 1.4 }); };
// A flat picture with its foot from p to q (outside on the right), z0 to z1.
const panel = (m, p, q, z0, z1) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [(q[1] - p[1]) / L, -(q[0] - p[0]) / L, 0], G = new T.BufferGeometry(); G.setAttribute("position", new T.Float32BufferAttribute([...p, z0, ...q, z0, ...q, z1, ...p, z1], 3)); G.setAttribute("nrm", new T.Float32BufferAttribute([...n, ...n, ...n, ...n], 3)); G.setAttribute("uv", new T.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2)); G.setIndex([0, 1, 2, 0, 2, 3]); G.computeBoundingSphere(); const o = new T.Mesh(G, m); o.updateMatrixWorld(true); scene.add(o); };
function theatres(at) {   // the two signs that light up Liberty and State Street
  { const x = 922.4, y = 446.1, z = at(x, y - 3), b = new Builder(), m = sign("MICHIGAN", 7.6, 1.7), v = sign("MICHIGAN", 1.3, 9, { up: true, bg: "#7c1f1c" }); b.color(0x7c1f1c, M.gloss); block(b, -3.9, -3.2, 3.9, 0, 3.6, 5.5); b.color(0xd9a63a, M.gloss); block(b, -4, -3.3, 4, 0, 5.5, 5.75); block(b, -4, -3.3, 4, 0, 3.4, 3.62); b.color(0x7c1f1c, M.gloss); block(b, -.35, -1.9, .35, -.2, 6.4, 15.6); put(b, x, y, z); panel(m, [x - 3.8, y - 3.25], [x + 3.8, y - 3.25], z + 3.7, z + 5.4); panel(sign("ON SCREEN\nON STAGE", 3.1, 1.7), [x + 3.95, y - 3.15], [x + 3.95, y - .05], z + 3.7, z + 5.4); panel(sign("ON SCREEN\nON STAGE", 3.1, 1.7), [x - 3.95, y - .05], [x - 3.95, y - 3.15], z + 3.7, z + 5.4); for (const s of [1, -1]) s > 0 ? panel(v, [x + .4, y - 1.8], [x + .4, y - .3], z + 6.5, z + 15.5) : panel(v, [x - .4, y - .3], [x - .4, y - 1.8], z + 6.5, z + 15.5); }
  { const x = 1009.6, y = 441.2, z = at(x - 3, y), b = new Builder(), v = sign("STATE", 1.5, 8.4, { up: true, bg: "#e9dfc3", fg: "#a3252c", edge: "#7fb8a6" }), m = sign("STATE", 5, 1.6, { bg: "#f2ecd8", fg: "#a3252c", edge: "#7fb8a6" }); b.color(0xa3252c, M.gloss); b.prism([[0, -5], [0, 5], [-2, 4.4], [-3.4, 2.6], [-3.4, -2.6], [-2, -4.4]], 3.6, 3.85); b.prism([[0, -5], [0, 5], [-2, 4.4], [-3.4, 2.6], [-3.4, -2.6], [-2, -4.4]], 5.5, 5.8); b.color(0x7fb8a6, M.gloss); b.prism([[0, -4.8], [0, 4.8], [-1.9, 4.2], [-3.2, 2.5], [-3.2, -2.5], [-1.9, -4.2]], 3.8, 5.6); block(b, -2.1, -.4, -.3, .4, 6.4, 15); put(b, x, y, z); panel(m, [x - 3.28, y + 2.45], [x - 3.28, y - 2.45], z + 3.9, z + 5.45); panel(v, [x - 1.95, y - .45], [x - .45, y - .45], z + 6.5, z + 14.9); panel(v, [x - .45, y + .45], [x - 1.95, y + .45], z + 6.5, z + 14.9); }
}
// The brick square in front of the Hatcher Library, higher along its middle, with pale strips across it and the brass M. (0, 0) is the M, heights above the sea.
function diag(b) {
  const W = -13.8, E = 14.3, S = -24.6, N = 13.7, top = (x) => 268.05 - .18 * Math.abs(x) / 14, bar = (x0, y0, x1, y1, h) => { for (const [a, c] of [[x0, Math.min(x1, 0)], [Math.max(x0, 0), x1]]) if (c > a) b.quad([a, y0, top(a) + h], [c, y0, top(c) + h], [c, y1, top(c) + h], [a, y1, top(a) + h]); };
  b.color(0x7d5a50, M.brick); bar(W, S, E, N, 0); b.color(0xc9c2b4, M.plaster); for (const x of [W, -4.6, 4.6, E - .4]) bar(x, S, x + .4, N, .02); for (let y = S; y < N; y += 7.58) bar(W, y, E, y + .4, .02);
  b.color(0xb79a58, M.bronze); b.prism(ring(0, 0, 1.9, 32), 267.9, 268.11); b.color(0x6a5a38, M.bronze); const q = LETTER.map(([u, v]) => [(u - 7) * .2, (v - 5) * .2]); b.prism(q, 268, 268.14);
}
const ALL = [[burton, 1173.4, 435.3, 268.1], [lurie, 3073, 1769.7, 258.5], [hill, 1144.6, 395.6, 268.4], [angell, 1047, 142.5, 268], [lawgate, 1099.6, -86.3, 267], [lawlibrary, 1098.8, -174.1, 267.2], [union, 960.15, -28.1, 267], [westhall, 1367.8, -26.9, 266.6], [observatory, 1762.2, 698.2, 279.4], [hatcher, 1205.5, 116.3, 268.2], [crisler, 466, -1142.4, 0], [cube, 898, 50.7], [fountain, 1261.3, 416.8], [diag, 1205.4, 156.7, 0]];
// at(x, y): height of the ground, for the small things that stand on it.
// The front of the Hatcher Graduate Library on the Diag: nine tall windows between brown brick piers, a carved band, a green cornice. (0, 0) in the middle of the front, y to the Diag.
function hatcher(b) {
  const X = 27.3, BROWN = [0x6b5145, M.brick], step = 5.9; b.color(...BROWN); block(b, -X, -1.2, X, .3, -1, 20.6); b.color(...LIME); block(b, -X, 0, X, .42, 2.1, 2.5); block(b, -X, 0, X, .42, 7.2, 7.6); b.color(0xb9a68c, M.stone); block(b, -X, 0, X, .4, 17.3, 18.5);
  for (let i = -4; i <= 4; i++) { const x = i * step; b.color(...PANE); holes(b, [x + 2.1, .3], [x - 2.1, .3], 3, 1.25, [[8.2, 16.4]], 0, .06); holes(b, [x + 2, .3], [x - 2, .3], 2, 1.5, [[2.9, 6.6]], 0, .06); b.color(...LIME); b.prism(rect(x + step / 2 - .55, .3, x + step / 2 + .55, .5), 7.6, 8); }
  b.color(...DARK); for (const x of [-step, 0, step]) holes(b, [x + 1.7, .3], [x - 1.7, .3], 1, 2.6, [[1.2, 6.8]], 0, .12); b.color(...VERDE); block(b, -X - 1, -1, X + 1, 1.3, 20.2, 21); b.color(0x5b4438, M.plaster); for (let x = -X; x <= X; x += 1.2) b.box(x, .8, 19.5, .4, .9, .7);
  b.color(0xc2bbae, M.plaster); for (let i = 0; i < 7; i++) block(b, -11, 0, 11, 3 + i * .55, -1, 1.15 - i * .17);
}
// Crisler Center beside the stadium: a cream band over brick, a ring of pale metal round the dark roof. (0, 0) in the middle of the hall, heights above the sea.
function crisler(b) {
  const X = 45.5, Y = 54.8, R = 38, out = (d, z) => { const x = X - d, y = Y - d, r = Math.max(R - d, 1), P = []; for (const [a, c, t] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= 11; i++) { const g = (t + i / 11) * Math.PI / 2; P.push([a * (x - r) + r * Math.cos(g), c * (y - r) + r * Math.sin(g), z]); } return P; };
  b.color(...SALMON); b.loft([out(3.4, 258), out(3.4, 271)], { close: true }); b.color(...PANE); b.loft([out(3.3, 266.2), out(3.3, 269.4)], { close: true }); b.color(0xd9ceb4, M.plaster); b.loft([out(3.4, 270.6), out(.9, 271.2), out(.6, 278.6), out(0, 279), out(0, 279.7)], { close: true });
  b.color(0xb4b7ba, M.metal ?? M.matte); b.loft([out(0, 279.7), out(8.2, 282)], { close: true }); b.color(0x3d4046, M.matte); b.loft([out(8.2, 281.9), out(16, 284.4), out(26, 286.8), out(36, 288.4)], { close: true }); b.prism(out(36, 0).map((p) => p.slice(0, 2)), 288.2, 288.4); b.color(0xc4c7c9, M.matte); for (const y of [18.7, -18.7]) block(b, -.9, y - 13.8, .9, y + 13.8, 288, 289.6);
}
// Wolverine Village, five halls of 2026: the blocks hold their brick bodies and roofs. Here come the pale stone and the grey top floors that the photographs of August 2026 show.
// V: walls [x0, y0, x1, y1, height it starts from, eave, ground, kind], outside on the right; kind 0 wing, 1 gabled end, 2 tower, 3 low hall, 4 long side of a gabled house.
function village(V) {
  const b = new Builder(), O = [590, -530], BODY = [0x80644f, M.brick], STONE = [0xd3cab6, M.plaster], METAL = [0x9aa0a8, M.matte], bay = (x, w, z0, z1, d, floors) => {
    b.color(...STONE); block(b, x - w / 2, -d, x + w / 2, .1, z0, z1); block(b, x - w / 2 + .5, -d * .55, x + w / 2 - .5, .1, z0 - .7, z0); b.color(...PANE); const h = (z1 - z0) / floors; for (let k = 0; k < floors; k++) holes(b, [x - w / 2 + .15, -d], [x + w / 2 - .15, -d], 3, (w - .3) / 3 * .74, [[z0 + k * h + .85, z0 + k * h + h - .45]], 0, .04);
  };
  for (const [x0, y0, x1, y1, z0, z1, zb, kind] of V) {
    const L = Math.hypot(x1 - x0, y1 - y0), low = z0 < zb + 1.5, all = (y, a, c, e = 0) => block(b, -e, -y, L + e, .05, a, c); b.push(x0 - O[0], y0 - O[1], 0, Math.atan2(y1 - y0, x1 - x0));
    if (kind !== 1 && kind !== 4) { b.color(...STONE); all(.24, z1 - .15, z1 + .4, .2); }
    if (low && kind !== 3 && L > 7) {       // the ground floor: arches of stone in a wall of brick, a string course over it
      b.color(...BODY); all(.1, zb - 1, zb + 4.5); b.color(...STONE); all(.2, zb - 1, zb + .7); all(.2, zb + 4.45, zb + 4.85);
      if (kind === 2) { holes(b, [L / 2 - 3, -.1], [L / 2 + 3, -.1], 1, 5.2, [[zb + .2, zb + 3]], .3, .14); b.color(...DARK); holes(b, [L / 2 - 3, -.1], [L / 2 + 3, -.1], 1, 3.8, [[zb + .1, zb + 2.8]], .34, .2); }
      else { const n = Math.max(1, Math.round(L / 4.4)), w = Math.min(L / n * .72, 3.2); holes(b, [0, -.1], [L, -.1], n, w, [[zb + .7, zb + 2.95]], .32, .06); b.color(...PANE); holes(b, [0, -.1], [L, -.1], n, w - .6, [[zb + 1, zb + 2.8]], .34, .12); }
    }
    if (kind === 0 && L > 9 && z1 - z0 > 9) {       // grey panels between piers of brick under the roof, and a bay of stone in every long front
      const n = Math.round(L / 3.7), w = L / n; b.color(...BODY); all(.08, z1 - 3.5, z1 - .1); b.color(...STONE); all(.18, z1 - 3.75, z1 - 3.45); for (let k = 0; k < n; k++) { const x = (k + .5) * w; b.color(...METAL); block(b, x - w * .37, -.16, x + w * .37, .05, z1 - 3.4, z1 - .3); b.color(...PANE); holes(b, [x - w * .3, -.16], [x + w * .3, -.16], 2, w * .24, [[z1 - 2.75, z1 - .95]], 0, .05); b.color(...STONE); block(b, k * w - .3, -.3, k * w + .3, .05, z1 + .3, z1 + .85); }
      if (low && L > 16) { const m = Math.max(1, Math.round(L / 26)); for (let k = 0; k < m; k++) bay(L * (k + .5) / m, 4.4, zb + 5.5, z1 - 3.6, .75, 3); }
    }
    if (kind === 1 && low && L > 8) { bay(L / 2, Math.min(5, L * .46), zb + 5.6, Math.min(z1 - 1.6, zb + 15.6), .6, 3); b.color(...STONE); all(.15, z1 - .7, z1 - .4); }
    if (kind === 2 && L > 8) { const t = z1 - 8; if (t - z0 > 6) bay(L / 2, 5, low ? zb + 6.6 : z0 + 1, t, .8, Math.max(2, Math.round((t - z0) / 3.6))); if (z1 - 8 > z0) { b.color(...STONE); holes(b, [L / 2 - 3, 0], [L / 2 + 3, 0], 1, 5, [[z1 - 7.6, z1 - 4.2]], .4, .12); b.color(...PANE); holes(b, [L / 2 - 3, 0], [L / 2 + 3, 0], 1, 3.9, [[z1 - 7.2, z1 - 4.3]], .42, .18); b.color(...STONE); all(.2, z1 - 2, z1 - 1.6); } }
    if (kind === 3 && L > 8) { const n = Math.max(1, Math.round(L / 4)); b.color(...BODY); all(.08, Math.max(z0, zb) - .5, z1 - .1); b.color(...STONE); if (low) all(.18, zb - 1, zb + .8); if (z1 - Math.max(z0, zb) > 4) { b.color(...PANE); holes(b, [0, -.08], [L, -.08], n, 2.3, [[Math.max(z0, zb) + 1.2, z1 - 1.3]], 0, .05); } }
    b.pop();
  }
  put(b, ...O, 0).name = "village";
}
export function landmarks(D, small, at) {
  const go = (f) => { try { f(); } catch (e) { console.error(e); } }; go(() => stadium(D.stadium, small)); for (const [f, x, y, z] of ALL) go(() => { const b = new Builder(); f(b); put(b, x, y, z ?? at(x, y)).name = f.name; }); go(() => theatres(at)); go(() => village(D.village || []));
}
