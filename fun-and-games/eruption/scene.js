// Eruption: everything drawn, as three.js node materials written in TSL.
//
// A frame is five passes: the island and sea into a float target whose alpha holds distance from the
// camera; the ash raymarched at low resolution, stopping at that distance; bombs and lightning into
// their own target; the three combined over the sky; then bloom and tone mapping to the canvas.
import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, Break, Continue, float, int, vec2, vec3, vec4, uniform, texture, texture3D, screenUV, screenCoordinate,
  positionLocal, positionWorld, normalize, length, dot, cross, reflect, mix, smoothstep, clamp, max, min, abs, exp, pow, sqrt,
  sin, cos, floor, fract, select, step, interleavedGradientNoise,
} from 'three/tsl';
import { WORLD } from './sim.js';

export const U = {
  camPos: uniform(new THREE.Vector3()),
  invViewProj: uniform(new THREE.Matrix4()),
  viewProj: uniform(new THREE.Matrix4()),
  time: uniform(0),
  frame: uniform(0),
  ventGlow: uniform(1),        // brightness of the light the vent throws
  fountain: uniform(0.8),      // height of the lava fountain
  flash: uniform(0),           // brightness of the current lightning bolt
  boltA: uniform(new THREE.Vector3(0, 3, 0)),
  boltB: uniform(new THREE.Vector3(0, 2, 0)),
  moonI: uniform(1),
  veil: uniform(0),            // how much ash the eruption has put into the sky so far, 0 to 1
  windDir: uniform(new THREE.Vector2(0.95, 0.32)),
  exposure: uniform(1),
  aspect: uniform(1),
  projY: uniform(1),            // projection scale: world size at distance 1 to half-screen heights
  pixel: uniform(new THREE.Vector2(1, 1)),   // size of one output pixel in uv
};

const MOON = uniform(WORLD.moonDir);   // the same vector object the simulation reads
const MOON_COL = vec3(0.50, 0.62, 0.95);
const VENT_COL = vec3(1.0, 0.36, 0.07);
const BOLT_COL = vec3(0.72, 0.78, 1.0);
const BOX_MIN = vec3(...WORLD.boxMin);
const BOX_SIZE = vec3(...WORLD.boxSize);
const VENT_LIGHT = vec3(WORLD.vent[0], WORLD.vent[1] + 0.16, WORLD.vent[2]);
const TERR = WORLD.terrHalf;

// colour of something glowing at temperature t in [0, 1]
export const glowColor = Fn(([t]) => {
  const x = clamp(t, 0, 1);
  return vec3(pow(x, 1.4).mul(4.2), pow(x, 3.2).mul(2.3), pow(x, 6.5).mul(1.4));
});

const hash31 = Fn(([p]) => fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453)));

// the night sky in direction rd
export const sky = Fn(([rd]) => {
  const up = rd.y;
  const hz = pow(clamp(float(1).sub(abs(up)), 0, 1), 5);
  const col = mix(vec3(0.005, 0.009, 0.020), vec3(0.024, 0.040, 0.070), hz).toVar();
  // light spilling round the moon
  const md = max(dot(rd, MOON), 0);
  col.addAssign(MOON_COL.mul(pow(md, 18).mul(0.035).add(pow(md, 220).mul(0.22))).mul(U.moonI));
  // stars: one candidate per cell of a grid the view direction passes through
  const p = rd.mul(210);
  const ip = floor(p);
  const h = hash31(ip);
  const c = vec3(hash31(ip.add(7.3)), hash31(ip.add(13.7)), hash31(ip.add(29.1))).mul(0.6).add(0.2);
  const d = length(fract(p).sub(c));
  const tw = sin(U.time.mul(h.mul(9).add(2)).add(h.mul(40))).mul(0.25).add(0.75);
  const star = smoothstep(0.93, 1.0, h).mul(exp(d.mul(d).mul(-90))).mul(tw).mul(smoothstep(-0.02, 0.12, up));
  col.addAssign(mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.86, 0.7), hash31(ip.add(3.1))).mul(star).mul(1.6));
  // the moon
  const disc = smoothstep(0.99962, 0.99972, md);
  const limb = sqrt(clamp(md.sub(0.99962).div(0.00038), 0, 1)).mul(0.35).add(0.65);
  col.addAssign(vec3(1.0, 0.97, 0.88).mul(disc).mul(limb).mul(2.4).mul(U.moonI));
  // ash that has left the simulated air stays up: a veil that spreads downwind from above the mountain
  // and thickens for as long as the eruption goes on, hiding the stars behind it
  const down = dot(normalize(rd.xz.add(vec2(1e-4, 0))), U.windDir).mul(0.5).add(0.5);
  const cover = U.veil.mul(smoothstep(0.02, 0.5, up)).mul(mix(0.45, 1.0, down));
  col.assign(mix(col, vec3(0.013, 0.014, 0.017).add(MOON_COL.mul(pow(md, 6).mul(0.02))), clamp(cover, 0, 0.92)));
  return col;
});

const terrUV = xz => xz.div(2 * TERR).add(0.5);

export function buildScene({ tex, tier, rtVol }) {
  const scene = new THREE.Scene();

  // ---- island
  const seg = tier.terrSeg;
  const geo = new THREE.PlaneGeometry(2 * TERR, 2 * TERR, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const land = new THREE.NodeMaterial();
  land.positionNode = Fn(() => {
    const uvT = terrUV(positionLocal.xz);
    const h = texture(tex.terr, uvT).level(0).r.add(texture(tex.lava, uvT).level(0).r);
    return vec3(positionLocal.x, max(h, -0.03), positionLocal.z);
  })();
  land.fragmentNode = Fn(() => {
    const P = positionWorld;
    const uvT = terrUV(P.xz);
    const tg = texture(tex.terr, uvT);
    const lv = texture(tex.lava, uvT);
    const rough = texture3D(tex.noise, vec3(P.xz.mul(1.9), 0.37)).level(0);
    const fine = texture3D(tex.noise, vec3(P.xz.mul(7.3), 0.11)).level(0);
    const n = normalize(vec3(tg.g.add(lv.b).negate().add(fine.r.sub(0.5).mul(0.7)), 1.0, tg.b.add(lv.a).negate().add(fine.g.sub(0.5).mul(0.7))));
    const toCam = U.camPos.sub(P);
    const dist = length(toCam);
    // rock: dark basalt, greyer where ash lies on gentle ground
    const flat = smoothstep(0.55, 0.9, n.y);
    const albedo = mix(vec3(0.020, 0.019, 0.019), vec3(0.052, 0.049, 0.047), flat.mul(rough.b.mul(0.8).add(0.2))).mul(rough.a.mul(0.6).add(0.7));
    const col = vec3(0).toVar();
    col.addAssign(albedo.mul(MOON_COL).mul(max(dot(n, MOON), 0).mul(tg.a).mul(1.6)).mul(U.moonI));
    col.addAssign(albedo.mul(vec3(0.03, 0.045, 0.08)).mul(n.y.mul(0.5).add(0.5)));
    // the vent
    const lvn = VENT_LIGHT.sub(P);
    const d2 = dot(lvn, lvn);
    col.addAssign(albedo.mul(VENT_COL).mul(max(dot(n, normalize(lvn)), 0).add(0.06)).mul(U.ventGlow.mul(0.55)).div(d2.add(0.012)));
    // lightning: the nearest point of the bolt lights the mountain
    const ba = U.boltB.sub(U.boltA);
    const hb = clamp(dot(P.sub(U.boltA), ba).div(dot(ba, ba)), 0, 1);
    const lb = U.boltA.add(ba.mul(hb)).sub(P);
    col.addAssign(albedo.mul(BOLT_COL).mul(max(dot(n, normalize(lb)), 0).mul(0.8).add(0.2)).mul(U.flash.mul(2.2)).div(dot(lb, lb).add(0.25)));
    // lava: bright where hot and thick, with a crust that breaks up as it cools
    const e = lv.g;
    const crust = smoothstep(0.30, 0.62, fine.a.mul(0.65).add(rough.a.mul(0.35)));
    const heat = clamp(e.mul(mix(0.55, 1.15, crust)).add(e.mul(e).mul(0.25)), 0, 1.2);
    col.assign(mix(col, col.mul(0.25), smoothstep(0.0, 0.15, e)));
    col.addAssign(glowColor(heat).mul(1.7));
    // and the light it throws on the ground beside it
    const g = texture(tex.glow, uvT).r;
    col.addAssign(albedo.mul(vec3(1.0, 0.30, 0.05)).mul(g.mul(22)));
    // haze
    col.assign(mix(col, vec3(0.012, 0.02, 0.036), float(1).sub(exp(dist.mul(-0.035)))));
    return vec4(col, dist);
  })();
  const island = new THREE.Mesh(geo, land);
  island.frustumCulled = false;
  scene.add(island);

  // ---- sea
  const seaGeo = new THREE.PlaneGeometry(120, 120, 1, 1);
  seaGeo.rotateX(-Math.PI / 2);
  const water = new THREE.NodeMaterial();
  water.fragmentNode = Fn(() => {
    const P = positionWorld;
    const toCam = U.camPos.sub(P);
    const dist = length(toCam);
    const V = toCam.div(dist).negate();
    // ripples from three scrolling slices of the noise volume, fading with distance
    const t = U.time;
    const n1 = texture3D(tex.noise, vec3(P.xz.mul(0.9).add(vec2(t.mul(0.021), t.mul(0.013))), t.mul(0.017))).level(0);
    const n2 = texture3D(tex.noise, vec3(P.xz.mul(2.7).add(vec2(t.mul(-0.03), t.mul(0.024))), t.mul(0.031).add(0.5))).level(0);
    const amp = float(0.16).div(dist.mul(0.10).add(1));
    const n = normalize(vec3(n1.r.sub(0.5).add(n2.r.sub(0.5).mul(0.6)).mul(amp), 1.0, n1.g.sub(0.5).add(n2.g.sub(0.5).mul(0.6)).mul(amp)));
    const R0 = reflect(V, n);
    const R = normalize(vec3(R0.x, abs(R0.y).add(0.02), R0.z));
    const fres = pow(float(1).sub(max(dot(V.negate(), n), 0)), 5).mul(0.98).add(0.02);
    const refl = sky(R).toVar();
    // moon glitter: a sharp path, and a broad sheen on the side of the sea the moon is on
    refl.addAssign(MOON_COL.mul(pow(max(dot(R, MOON), 0), 420).mul(9).add(pow(max(dot(R, MOON), 0), 14).mul(0.10))).mul(U.moonI));
    // the vent and the lightning, as highlights
    const lvn = VENT_LIGHT.add(vec3(0, 0.25, 0)).sub(P);
    refl.addAssign(VENT_COL.mul(pow(max(dot(R, normalize(lvn)), 0), 34).mul(U.ventGlow).mul(7.5)).div(dot(lvn, lvn).mul(0.12).add(1)));
    const lb = U.boltA.add(U.boltB).mul(0.5).sub(P);
    refl.addAssign(BOLT_COL.mul(pow(max(dot(R, normalize(lb)), 0), 26).mul(U.flash).mul(5)).div(dot(lb, lb).mul(0.05).add(1)));
    // the ash column, mirrored: look the reflected ray up in last frame's volume pass
    const rxz = R.xz;
    const tq = clamp(dot(P.xz.negate(), rxz).div(dot(rxz, rxz).add(1e-4)), 0, 40);
    const Q = U.viewProj.mul(vec4(P.add(R.mul(tq)), 1));
    const quv = vec2(Q.x.div(Q.w).mul(0.5).add(0.5), float(0.5).sub(Q.y.div(Q.w).mul(0.5)));
    const inside = step(0, quv.x).mul(step(quv.x, 1)).mul(step(0, quv.y)).mul(step(quv.y, 1)).mul(step(0, Q.w)).mul(step(0.001, tq));
    const vol = texture(rtVol.texture, quv);
    refl.assign(mix(refl, refl.mul(vol.a).add(vol.rgb), inside));
    const col = vec3(0.0016, 0.0035, 0.006).mul(float(1).sub(fres)).add(refl.mul(fres)).toVar();
    // light from lava near the shore, and a line of foam where the sea meets the rock
    const uvT = terrUV(P.xz);
    const onMap = step(abs(P.x), TERR).mul(step(abs(P.z), TERR));
    const g = texture(tex.glow, uvT).r.mul(onMap);
    col.addAssign(vec3(1.0, 0.28, 0.05).mul(g.mul(2.2)));
    const th = texture(tex.terr, uvT).r.add(texture(tex.lava, uvT).r);
    const foam = smoothstep(-0.006, -0.0006, th).mul(onMap).mul(n2.a.mul(0.8).add(0.2)).mul(0.6);
    col.addAssign(vec3(0.05, 0.065, 0.09).mul(foam).mul(U.moonI.mul(0.7).add(0.3)).add(vec3(1.0, 0.3, 0.06).mul(foam).mul(g.mul(6))));
    // far away the sea takes the colour of the sky at the horizon, so no line shows where its plane ends
    col.assign(mix(col, vec3(0.024, 0.040, 0.070), smoothstep(6, 55, dist)));
    return vec4(col, dist);
  })();
  const sea = new THREE.Mesh(seaGeo, water);
  sea.frustumCulled = false;
  sea.position.y = 0;
  scene.add(sea);

  return { scene, island, sea };
}

// ---- the ash, raymarched
// height of the bare cone at a distance r from the summit, without its gullies: enough to know how far
// above the ground a point in the air is
const coneHeight = r => {
  const x = max(r.sub(0.165), 0);
  return exp(x.div(-0.52)).mul(0.50).add(exp(x.div(-1.18)).mul(0.66)).sub(0.165);
};

export function buildVolume({ tex, tier, rtScene }) {
  const mat = new THREE.NodeMaterial();
  mat.depthTest = false; mat.depthWrite = false;
  const dsSmall = tier.marchFine, dsBig = tier.marchCoarse;
  const flow = tier.detail >= 2;      // noise carried by the simulated flow
  const grad = tier.detail >= 1;      // surface direction from the gradient of the ash field
  const PERIOD = 0.9;          // the noise rides the gas for this long before it is laid down afresh
  const field = uvw => { const s = texture3D(tex.sca, uvw).level(0); return s.x.add(s.z.mul(0.6)); };
  mat.fragmentNode = Fn(() => {
    const ndc = vec2(screenUV.x.mul(2).sub(1), float(1).sub(screenUV.y.mul(2)));
    const far = U.invViewProj.mul(vec4(ndc, 1, 1));
    const ro = U.camPos;
    const rd = normalize(far.xyz.div(far.w).sub(ro));
    const sd = texture(rtScene.texture, screenUV).a;
    const tScene = select(sd.greaterThan(0.02), sd, float(1e4));
    const inv = vec3(1).div(rd);
    const ta = BOX_MIN.sub(ro).mul(inv), tb = BOX_MIN.add(BOX_SIZE).sub(ro).mul(inv);
    const t0 = min(ta, tb), t1 = max(ta, tb);
    const tN = max(max(t0.x, t0.y), max(t0.z, 0));
    const tF = min(min(t1.x, t1.y), min(t1.z, tScene));
    const col = vec3(0).toVar();
    const trans = float(1).toVar();
    If(tF.greaterThan(tN), () => {
      // each ray starts at a different depth, and differently each frame, so the steps average out instead of banding
      const jit = interleavedGradientNoise(screenCoordinate.xy.add(U.frame.mod(32).mul(5.588238))).mul(0.6);
      const t = tN.add(jit.mul(dsSmall)).toVar();
      const cosM = dot(rd, MOON);
      // forward scattering: thin ash in front of the moon lights up
      const g = float(0.7);
      const phaseM = float(1).sub(g.mul(g)).div(pow(float(1).add(g.mul(g)).sub(g.mul(cosM).mul(2)), 1.5));
      const ba = U.boltB.sub(U.boltA);
      const ph = U.time.div(PERIOD);
      const fa = fract(ph), fb = fract(ph.add(0.5));
      const wb = abs(fa.mul(2).sub(1));       // weight of the second layer of noise: 1 when the first is being renewed
      // Three step lengths: long through clear air, medium through the thin haze round the ash (where the
      // noise may still push a billow out), short once ash is found. A long step that lands in haze has
      // skipped its edge, so the march goes back and covers that stretch at the medium length.
      const dsMid = dsSmall * 2.2;
      const backSteps = Math.ceil(dsBig / dsMid) + 1;
      const owed = int(0).toVar();         // medium steps still owed after going back
      const near = int(0).toVar();         // short steps still owed after finding ash
      const prevLong = int(1).toVar();
      Loop(tier.marchSteps, () => {
        const p = ro.add(rd.mul(t));
        const uvw = p.sub(BOX_MIN).div(BOX_SIZE);
        const s = texture3D(tex.sca, uvw).level(0);
        const base = s.x.add(s.z.mul(0.6));
        const hit = base.greaterThan(0.006);
        If(hit.and(prevLong.equal(1)).and(owed.equal(0)), () => { t.subAssign(dsBig - dsMid); owed.assign(backSteps); prevLong.assign(0); Continue(); });
        const ds = float(dsBig).toVar();
        If(owed.greaterThan(0), () => { ds.assign(dsMid); });
        prevLong.assign(select(hit.or(owed.greaterThan(0)), int(0), int(1)));
        If(hit, () => {
          ds.assign(select(base.greaterThan(0.035).or(near.greaterThan(0)), float(dsSmall), float(dsMid)));
          // noise carried along by the gas: two layers, each riding the flow for a while, cross-faded
          const nz = vec4(0).toVar();
          if (flow) {
            const v = texture3D(tex.vel, uvw).level(0).xyz;
            const na = texture3D(tex.noise, p.sub(v.mul(fa.mul(PERIOD))).mul(0.42)).level(0);
            const nb = texture3D(tex.noise, p.sub(v.mul(fb.mul(PERIOD))).mul(0.42).add(vec3(0.37, 0.61, 0.13))).level(0);
            nz.assign(mix(na, nb, wb));
          } else {
            nz.assign(texture3D(tex.noise, p.mul(0.42).sub(vec3(0, U.time.mul(0.16), 0))).level(0));
          }
          // the noise pushes the sample point about, which moves the surface of the ash in and out as billows
          const push = nz.rgb.sub(0.5).mul(0.62);
          const uvp = uvw.add(push.div(BOX_SIZE));
          const sp = texture3D(tex.sca, uvp).level(0);
          const phi = sp.x;
          const small = texture3D(tex.noise, p.mul(1.37).add(push.mul(1.2))).level(0).a;
          const shaped = phi.mul(nz.a.mul(0.55).add(0.62)).sub(float(1).sub(small).mul(0.075));
          // gas fresh from the vent is too hot to be opaque: it glows, and turns to dark ash as it cools
          const fresh = clamp(sp.w, 0, 1);
          const ashD = smoothstep(0.035, 0.20, shaped).mul(1.6).mul(float(1).sub(fresh.mul(0.8)));
          // steam is thin and soft-edged where ash is dense and sharp
          const steamD = clamp(sp.z.mul(small.mul(1.3).add(0.15)).mul(0.65), 0, 0.3);
          // nothing is drawn right at the walls of the simulated box
          const edge = smoothstep(0.0, 0.07, min(uvw.x, float(1).sub(uvw.x))).mul(smoothstep(0.0, 0.07, min(uvw.z, float(1).sub(uvw.z)))).mul(smoothstep(0.0, 0.05, float(1).sub(uvw.y)));
          const dens = ashD.add(steamD).mul(edge);
          const fire = glowColor(fresh.mul(fresh).mul(clamp(sp.y, 0, 1.15)).mul(nz.a.mul(0.5).add(0.62))).mul(smoothstep(0.03, 0.3, phi)).mul(edge);
          col.addAssign(trans.mul(fire).mul(ds.mul(0.42)));
          If(dens.greaterThan(0.002), () => {
            near.assign(4);
            const L = texture3D(tex.light, uvw).level(0);
            // which way the surface faces: against the gradient of the ash field
            const N = vec3(0, 1, 0).toVar();
            if (grad) {
              const e = float(0.035);
              const f0 = phi.add(sp.z.mul(0.6));
              const gx = field(uvp.add(vec3(e, 0, 0).div(BOX_SIZE))).sub(f0);
              const gy = field(uvp.add(vec3(0, e, 0).div(BOX_SIZE))).sub(f0);
              const gz = field(uvp.add(vec3(0, 0, e).div(BOX_SIZE))).sub(f0);
              N.assign(normalize(vec3(gx, gy, gz).negate().add(push.mul(0.02)).add(vec3(0, 1e-4, 0))));
            } else {
              N.assign(normalize(vec3(p.x, 0.12, p.z).mul(0.6).add(push.mul(2.4))));
            }
            const steam = steamD.div(dens.add(1e-4));
            // the creases between billows see less of every light than the lobes do
            const crease = mix(0.42, 1.0, smoothstep(0.22, 0.68, nz.a.mul(0.7).add(small.mul(0.3))));
            const albedo = mix(vec3(0.46, 0.41, 0.38).mul(small.mul(0.3).add(0.85)), vec3(0.90, 0.92, 0.96), steam).mul(crease);
            const lit = vec3(0).toVar();
            // moon: half-lambert on the surface, plus the forward glow through thin edges
            const nm = dot(N, MOON).mul(0.5).add(0.5);
            lit.addAssign(MOON_COL.mul(L.r.mul(nm.mul(nm).mul(2.3).add(phaseM.mul(0.12))).mul(U.moonI)));
            // the vent, from below
            // the fountain is a column of light, not a point: light from its nearest part
            // the summit glows as a disc (crater, fountain, fresh lava): light from its nearest point, shadowed by the ash between
            const rxz = p.xz.sub(VENT_LIGHT.xz);
            const rl = length(rxz);
            const disc = VENT_LIGHT.xz.add(rxz.div(max(rl, 1e-4)).mul(min(rl, 0.42)));
            const dv = vec3(disc.x, VENT_LIGHT.y, disc.y).sub(p);
            const dvl = length(dv);
            const nv = dot(N, dv.div(dvl.add(1e-3))).mul(0.5).add(0.5);
            lit.addAssign(VENT_COL.mul(L.g.mul(nv.mul(nv)).mul(U.ventGlow).mul(2.6)).div(dvl.mul(dvl).mul(0.55).add(dvl.mul(0.9)).add(0.08)));
            // a little of it reaches everywhere below the umbrella, bounced about
            const under = exp(max(p.y.sub(VENT_LIGHT.y), 0).mul(-0.55)).mul(float(0.62).sub(N.y.mul(0.38)));
            lit.addAssign(VENT_COL.mul(under.mul(U.ventGlow).mul(0.10)).mul(L.a.mul(0.3).add(0.7)));
            // lightning
            const pa = p.sub(U.boltA);
            const hb = clamp(dot(pa, ba).div(dot(ba, ba)), 0, 1);
            const db = pa.sub(ba.mul(hb));
            const dbl = length(db);
            const nb2 = dot(N, db.div(dbl.add(1e-3)).negate()).mul(0.4).add(0.6);
            lit.addAssign(BOLT_COL.mul(L.b.mul(nb2).mul(U.flash).mul(2.4)).div(dbl.mul(dbl).add(dbl.mul(0.6)).add(0.05)));
            // the sky above, and lava below
            lit.addAssign(vec3(0.075, 0.105, 0.19).mul(L.a.mul(0.7).add(0.3)).mul(N.y.mul(0.45).add(0.55)).mul(steam.mul(0.8).add(1)));
            const lg = texture(tex.glow, terrUV(p.xz)).level(0).r;
            const above = max(p.y.sub(coneHeight(length(p.xz))), 0);
            lit.addAssign(vec3(1.0, 0.30, 0.05).mul(min(lg.mul(5), 0.6)).mul(exp(above.mul(-4.5))).mul(float(0.7).sub(N.y.mul(0.3))));
            const sigma = dens.mul(tier.kappa);
            const stepT = exp(sigma.mul(ds).negate());
            const S = albedo.mul(lit);
            col.addAssign(trans.mul(S).mul(float(1).sub(stepT)));
            trans.mulAssign(stepT);
          });
        });
        owed.assign(max(owed.sub(1), int(0)));
        near.assign(max(near.sub(1), int(0)));
        t.addAssign(ds);
        If(t.greaterThan(tF).or(trans.lessThan(0.012)), () => { Break(); });
      });
    });
    return vec4(col, trans);
  })();
  return new THREE.QuadMesh(mat);
}

// ---- sky + island + ash + overlay
export function buildComposite({ rtScene, rtVol, rtOver }) {
  const mat = new THREE.NodeMaterial();
  mat.depthTest = false; mat.depthWrite = false;
  mat.fragmentNode = Fn(() => {
    const ndc = vec2(screenUV.x.mul(2).sub(1), float(1).sub(screenUV.y.mul(2)));
    const far = U.invViewProj.mul(vec4(ndc, 1, 1));
    const rd = normalize(far.xyz.div(far.w).sub(U.camPos));
    const sc = texture(rtScene.texture, screenUV);
    const base = select(sc.a.greaterThan(0.02), sc.rgb, sky(rd));
    const vol = texture(rtVol.texture, screenUV);
    const col = base.mul(vol.a).add(vol.rgb).toVar();
    // where thousands of bombs overlap at the vent their sum is capped, so it stays a colour and not a white hole
    if (rtOver) col.addAssign(min(texture(rtOver.texture, screenUV).rgb, vec3(3.4, 1.35, 0.32)));
    return vec4(min(col, vec3(14)), 1);
  })();
  return new THREE.QuadMesh(mat);
}
