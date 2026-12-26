// What a passenger sees on board: the inside of a funicular car, a cable-car cabin and a bus. While someone rides in one,
// its outside model, which is a closed shell with painted-on windows, is hidden and the inside takes its place.
import { Builder, M } from "./build.js";
import { prop } from "./props.js";
const PALE = 0xd8dbda, DARK = 0x34393d, STEEL = 0xb4babd, FLOOR = 0x5b6064, WOOD = 0xb98a58, SCREEN = 0x15191d;
// A straight bar with a rectangular section: `u` is the direction of its width, `s` its width and depth.
function bar(b, p, q, s, u = [0, 1, 0]) { const d = [0, 1, 2].map((i) => q[i] - p[i]), L = Math.hypot(...d) || 1, w = d.map((v) => v / L), n = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]], e = (o) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => [0, 1, 2].map((k) => o[k] + u[k] * i * s[0] / 2 + n[k] * j * s[1] / 2)); return b.loft([e(p), e(q)], { close: true, flat: true }); }
const mirror = (f) => { for (const s of [1, -1]) f(s); };

// Fløibanen. x runs along the track, so level floors are steps that lean against the slope. TILT is the middle of the line's gradient.
const TILT = .36, RISE = .413, RUN = 1.105, STEP = 1.18;
function funicular(hex) {
  const b = new Builder(), E = 6.5, n = 11, x0 = -E + .02;
  for (let i = 0; i < n; i++) {
    b.push(x0 + (i + 1) * STEP, 0, .7, 0, 0, TILT); const last = i === n - 1, stand = i === 0 || i === 5 || last;
    b.color(FLOOR, M.cab).quad([-RUN, -1.2, 0], [0, -1.2, 0], [0, 1.2, 0], [-RUN, 1.2, 0]);
    if (!last) { b.color(0x7d8386, M.cab).quad([0, 1.2, 0], [0, -1.2, 0], [0, -1.2, RISE], [0, 1.2, RISE]); b.color(FLOOR, M.cab).box(-.15, 0, 0, .3, .72, RISE / 2); b.color(0xe2c35a, M.cab); b.box(-.28, 0, RISE / 2, .045, .72, .006).box(.025, 0, RISE, .05, .72, .006); }
    if (!stand) mirror((s) => { const y = s * .77; b.color(WOOD, M.cab).box(-.27, y, .42, .44, .8, .045).box(-.035, y, .5, .04, .8, .46); b.color(hex, M.cab).box(-.27, y, .465, .4, .74, .03).box(-.07, y, .58, .03, .74, .32); b.color(STEEL, M.cab).box(-.3, s * .42, 0, .05, .04, .42); b.tube([-.03, s * .38, .3], [-.03, s * .38, 1.02], .016, .016, 6); });
    if (stand) { b.color(STEEL, M.cab); for (const y of i === 5 ? [-.62, .62] : i ? [-.7] : [.7]) b.tube([-.55, y, 0], [-.55, y, 2.02], .019, .019, 8); }
    b.pop();
  }
  // walls to the sill, a rail, and glass from there to the ridge between slim ribs
  mirror((s) => {
    const y = s * 1.2; b.color(PALE, M.cab).quad([-E, y, .6], [E, y, .6], [E, y, 1.26], [-E, y, 1.26]); b.color(hex, M.cab).box(0, s * 1.17, 1.22, 2 * E, .09, .07); b.color(STEEL, M.cab).tube([-E + .1, s * 1.1, 1.42], [E - .1, s * 1.1, 1.42], .018, .018, 8);
    for (let i = 0; i < 6; i++) { const x = -E + 1.6 + i * 1.95, t = .324; b.color(PALE, M.cab); bar(b, [x - .22, y, 1.26], [x + .27, y, 2.77], [.07, .11]); bar(b, [x + .27, y, 2.77], [x + .3, s * 1, 3.12], [.07, .09]); bar(b, [x + .3, s * 1, 3.12], [x + .3, 0, 3.24], [.07, .09], [1, 0, 0]); }
    b.color(PALE, M.cab).box(0, s * 1.19, 2.74, 2 * E, .06, .08); b.box(0, s * .98, 3.08, 2 * E, .13, .06); b.color(0xfff0d4, M.strip).box(0, s * .98, 3.065, 2 * E - 1, .05, .015);
    b.color(STEEL, M.cab).tube([-E + .6, s * .62, 2.86], [E - .6, s * .62, 2.86], .017, .017, 8); for (let i = 0; i < 6; i++) { const x = -E + 1.9 + i * 1.95; b.tube([x, s * .62, 2.86], [x, s * .7, 3.17], .012, .012, 6); }
  });
  // both ends: a panel, posts and a header round one large pane, with the attendant's desk on one side
  mirror((e) => { const x = e * E; b.color(PALE, M.cab).box(x, 0, .5, .06, 2.4, .62); b.color(hex, M.cab).box(x - e * .03, 0, 1.1, .1, 2.4, .06); b.color(PALE, M.cab); mirror((s) => { bar(b, [x, s * 1.16, 1.1], [x, s * 1.16, 2.76], [.09, .09]); bar(b, [x, s * 1.16, 2.76], [x, s * .98, 3.1], [.09, .09]); bar(b, [x, s * .98, 3.1], [x, 0, 3.22], [.09, .07], [1, 0, 0]); });
    const u = x - e * .3; b.color(DARK, M.cab).box(u, e * .78, .55, .42, .7, .74); b.color(SCREEN, M.cab).box(u + e * .06, e * .78, 1.29, .26, .5, .03); b.color(0x7fc4e8, M.hall).box(u + e * .06, e * .68, 1.32, .12, .16, .004); b.color(0x58c46a, M.strip).box(u - e * .06, e * .92, 1.32, .03, .03, .008); b.color(0xe0483a, M.strip).box(u - e * .06, e * .99, 1.32, .03, .03, .008); });
  return b;
}

// Ulriksbanen. The cabin's section is a rounded box; `side` gives the wall at a height between -1 (bottom) and 1 (top).
function cabin(hex) {
  const b = new Builder(), W = 1.55, side = (h) => (1 - Math.abs(h) ** 5.26) ** .19, at = (x, k, h, s = 1, d = 0) => [x, s * (W * k * side(h) - d), 1.35 + 1.35 * k * h], ends = [[-3.9, .72], [-3.4, .965], [3.4, .965], [3.9, .72]], band = (hs) => mirror((s) => b.loft(ends.map(([x, k]) => hs.map((h) => at(x, k, h, s))), { flat: true })), SILL = -.36, HEAD = .9;
  b.push(0, 0, -9.6); b.color(FLOOR, M.cab).loft(ends.map(([x, k]) => [at(x, k, -.93, -1), at(x, k, -.93, 1)]), { flat: true }); b.color(PALE, M.cab); band([-.93, -.8, -.6, SILL]); b.loft(ends.map(([x, k]) => [HEAD, .95, .985].map((h) => at(x, k, h, 1)).concat([.985, .95, HEAD].map((h) => at(x, k, h, -1)))), { flat: true });
  mirror((s) => { for (const x of [-1.7, 0, 1.7]) { b.color(PALE, M.cab); for (let i = 0; i < 6; i++) { const h = SILL + (HEAD - SILL) * i / 6, g = SILL + (HEAD - SILL) * (i + 1) / 6; bar(b, at(x, .965, h, s), at(x, .965, g, s), [.07, .08]); } } for (const x of [-3.4, 3.4]) bar(b, at(x, .965, SILL, s), at(x, .965, HEAD, s), [.07, .1]);
    b.color(hex, M.cab).box(0, s * 1.47, .84, 6.8, .1, .06); b.color(STEEL, M.cab).tube([-3.3, s * 1.36, 1.06], [3.3, s * 1.36, 1.06], .02, .02, 8); for (const x of [-3, -1.7, 0, 1.7, 3]) b.tube([x, s * 1.36, 1.06], [x, s * 1.48, .92], .012, .012, 6);
    b.color(0xfff0d4, M.strip).box(0, s * .62, 2.535, 5.6, .09, .02); b.color(STEEL, M.cab).tube([s * 1.1, 0, .1], [s * 1.1, 0, 2.55], .021, .021, 8); b.tube([-2.6, s * .62, 2.24], [2.6, s * .62, 2.24], .017, .017, 8); for (const x of [-2.4, -.8, .8, 2.4]) b.tube([x, s * .62, 2.24], [x, s * .62, 2.54], .012, .012, 6);
    // the two ends: panel below, posts and header round the window
    const x = s * 3.9, k = .72; b.color(PALE, M.cab).loft([-.93, -.8, -.6, SILL].map((h) => [at(x, k, h, -1), at(x, k, h, 1)]), { flat: true }); mirror((y) => bar(b, at(x, k, SILL, y, .03), at(x, k, HEAD, y, .03), [.08, .08])); b.box(x, 0, 1.35 + 1.35 * k * HEAD - .05, .07, 2, .1); b.color(hex, M.cab).box(x - s * .03, 0, 1.35 + 1.35 * k * SILL - .02, .1, 2.2, .06); b.color(STEEL, M.cab).tube([x - s * .2, -.95, 1.12], [x - s * .2, .95, 1.12], .02, .02, 8); });
  b.pop(); return b;
}

// A bus: x points forwards, y to the left, with the driver on the left.
function bus() {
  const b = new Builder(), F = 6.02, R = -6.05, W = 1.24, seat = 0x2f5f8a;
  b.color(FLOOR, M.cab).quad([R, -W, .38], [F, -W, .38], [F, W, .38], [R, W, .38]); b.color(PALE, M.cab).loft([R, F].map((x) => [[x, -W, 2.68], [x, -1, 3.02], [x, 1, 3.02], [x, W, 2.68]]), { flat: true });
  mirror((s) => { b.color(PALE, M.cab).quad([R, s * W, .38], [F, s * W, .38], [F, s * W, 1.12], [R, s * W, 1.12]); b.color(DARK, M.cab).box(0, s * 1.22, 1.1, 12, .07, .05); for (const x of [-4.6, -3.1, -1.6, -.45, .95, 2.1, 3.2, 4.6]) bar(b, [x, s * W, 1.12], [x, s * W, 2.7], [.06, .1]); b.color(0xfff0d4, M.strip).box(-.6, s * .74, 2.995, 9.6, .1, .02); b.color(0xe8b730, M.cab).tube([-5.4, s * .52, 2.24], [3.6, s * .52, 2.24], .017, .017, 8); for (const x of [-5, -3.4, -1.8, .2, 1.8, 3.4]) b.tube([x, s * .52, 2.24], [x, s * .52, 3.01], .012, .012, 6); });
  // two doors on the right, kept clear of seats
  for (const x of [.24, 3.9]) { b.color(DARK, M.cab); for (const o of [-.6, 0, .6]) b.box(x + o, -1.2, .38, .05, .05, 2.3); b.box(x, -1.2, 2.62, 1.24, .06, .1).box(x, -1.2, .38, 1.24, .06, .1); b.color(0xe8b730, M.cab); for (const o of [-.72, .72]) b.tube([x + o, -.72, .38], [x + o, -.72, 3], .019, .019, 8); }
  for (let i = 0; i < 10; i++) { const x = -5.3 + i * .82; mirror((s) => { if (s < 0 && Math.abs(x + .1 - .24) < 1.05) return; for (const y of [.46, .92]) { b.color(seat, M.cab).box(x + .1, s * (y + .02), .8, .42, .42, .07).box(x - .12, s * (y + .02), .84, .07, .42, .66); b.color(DARK, M.cab).box(x - .165, s * (y + .02), .82, .025, .43, .7); } b.color(STEEL, M.cab).box(x + .05, s * .7, .38, .06, .06, .42); b.color(0xe8b730, M.cab).tube([x - .14, s * .27, 1.46], [x - .14, s * .5, 1.52], .016, .016, 6); }); }
  // rear wall with its window
  b.color(PALE, M.cab).quad([R, W, .38], [R, -W, .38], [R, -W, 1.6], [R, W, 1.6]).quad([R, W, 2.6], [R, -W, 2.6], [R, -W, 3.02], [R, W, 3.02]); mirror((s) => b.box(R, s * 1.12, 1.6, .05, .24, 1));
  // front: windscreen frame, dashboard, wheel, and the driver behind a half partition
  b.color(DARK, M.cab).box(F - .02, 0, .38, .08, 2.46, .7); mirror((s) => bar(b, [F, s * 1.18, 1.05], [F - .03, s * 1.16, 2.72], [.1, .1])); b.color(PALE, M.cab).box(F - .12, 0, 2.7, .28, 2.4, .32); b.color(DARK, M.cab).loft([[F - .02, 1.1], [F - .36, 1.06], [F - .5, .86], [F - .5, .38]].map(([x, z]) => [[x, -1.2, z], [x, 1.2, z]]), { flat: true });
  b.color(SCREEN, M.cab).box(F - .5, .62, .96, .1, .62, .2); b.color(0x8fd0ef, M.hall).box(F - .555, .62, 1.0, .004, .4, .1); b.color(SCREEN, M.cab).box(F - .52, .02, 1.02, .05, .3, .22); b.color(0x9fe0b0, M.hall).box(F - .55, .02, 1.05, .004, .25, .16);
  const c = [F - .82, .62, 1.12], ring = Array.from({ length: 21 }, (_, i) => { const a = i / 20 * Math.PI * 2; return [c[0] + Math.sin(a) * .23 * .5, c[1] + Math.cos(a) * .23, c[2] + Math.sin(a) * .23 * .86]; }); b.color(0x17191b, M.cab); for (let i = 0; i < 20; i++) b.tube(ring[i], ring[i + 1], .016, .016, 6); b.tube(c, [F - .5, .62, .8], .03, .04, 6); bar(b, ring[0], ring[10], [.03, .02], [1, 0, 0]);
  const d = 4.62; b.color(0x24303c, M.cab).box(d, .62, .78, .5, .5, .1).box(d - .26, .62, .84, .1, .5, .74).box(d - .28, .62, 1.6, .09, .28, .2); b.color(DARK, M.cab).box(d, .62, .38, .3, .3, .4);
  const ell = (x, y, z, r, h, k = 10) => b.loft([-1, -.8, -.4, 0, .4, .8, 1].map((t) => { const q = Math.sqrt(1 - t * t * .98); return Array.from({ length: k }, (_, i) => [x + Math.cos(i / k * 6.2832) * r[0] * q, y + Math.sin(i / k * 6.2832) * r[1] * q, z + t * h]); }), { close: true });
  b.color(0x1f2c4a, M.cab); ell(d - .06, .62, 1.18, [.14, .22], .34); mirror((s) => { b.color(0x1f2c4a, M.cab).tube([d - .05, .62 + s * .21, 1.4], [d + .12, .62 + s * .27, 1.12], .055, .045, 7).tube([d + .12, .62 + s * .27, 1.12], [c[0] - .02, .62 + s * .2, 1.16], .045, .035, 7); b.color(0xd3a283, M.cab); ell(c[0] - .02, .62 + s * .2, 1.17, [.05, .04], .05, 7); }); b.color(0xd3a283, M.cab).tube([d - .04, .62, 1.46], [d - .03, .62, 1.6], .055, .055, 8); ell(d - .02, .62, 1.67, [.1, .08], .125); b.color(0x33261c, M.cab); ell(d - .045, .62, 1.72, [.1, .086], .1);
  b.color(DARK, M.cab).box(d - .62, .72, .38, .04, 1, 1.05); b.color(STEEL, M.cab).tube([d - .62, .22, .38], [d - .62, .22, 3], .019, .019, 8);
  return b;
}

// Swaps the outside of the ridden vehicle for its inside. `hide` on a set of vehicles names the one not to draw.
export function insides(movers) {
  const made = {}, get = (k, f) => made[k] ??= prop(f(), [1, 1, 1], 0); let on = null; const show = (m, v) => { if (m) m.visible = m.twin.visible = v; };
  return { hide(ride, chase, north) { const id = ride && !chase ? ride.id : ""; movers.cars.hide = id === "bus" ? ride.key : null; if (north) { north.cars.hide = id === "nhb" ? north.bus : null; north.cars.ride = ride?.id === "nhb"; } }, update(ride, chase) {
    const id = ride && !chase ? ride.trip ? "nhb" : ride.id : "", outer = id === "fun0" ? movers.fun.cars[0] : id === "fun1" ? movers.fun.cars[1] : id === "cab0" ? movers.cable.cars[0] : null;
    const m = outer ? get(id, () => id === "fun0" ? funicular(0x9c2b2e) : id === "fun1" ? funicular(0x2b4d8c) : cabin(0xc98a1e)) : id === "bus" || id === "nhb" ? get("bus", bus) : null;
    if (on && on.m !== m) { show(on.m, false); if (on.outer) show(on.outer, true); } on = m ? { m, outer } : null; if (!m) return; show(m, true); if (outer) { show(outer, false); m.position.copy(outer.position); m.rotation.copy(outer.rotation); } else { const q = ride.get(); m.position.set(q.x, q.y, q.z); m.rotation.set(0, -q.p, q.a, "ZYX"); } m.updateMatrixWorld(true);
    m.material.uniforms.uTint.value.w = id === "fun0" ? movers.fun.q[0].dark : id === "fun1" ? movers.fun.q[1].dark : ride.trip ? ride.get().dark : 0;
  } };
}
