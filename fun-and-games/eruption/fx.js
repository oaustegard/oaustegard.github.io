// Eruption: lava bombs and lightning.
//
// The bombs are a TSL compute pass over a storage buffer: each one is thrown from the vent, falls
// under gravity and the drag of the simulated gas, and cools. One that lands still hot adds itself,
// with an atomic increment, to a counter per cell of the lava grid, which the lava kernel drains.
// Lightning is a branching path built in JavaScript between two points in the ash column.
import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, float, int, uint, vec2, vec3, vec4, uniform, texture, texture3D, screenUV, uv, instancedArray, instanceIndex,
  attribute, positionGeometry, varying, hash, atomicAdd, normalize, length, dot, mix, smoothstep, clamp, max, min, abs, exp, sqrt,
  sin, cos, select, step,
} from 'three/tsl';
import { WORLD } from './sim.js';
import { U, glowColor } from './scene.js';

const BOX_MIN = vec3(...WORLD.boxMin);
const BOX_SIZE = vec3(...WORLD.boxSize);
const VENT = vec3(...WORLD.vent);
const TERR = WORLD.terrHalf;

// how much light gets from point p to the camera through the ash
const towardCamera = (tex, p, kappa, steps) => {
  const d = U.camPos.sub(p);
  const tau = float(0).toVar();
  Loop(steps, ({ i }) => {
    const q = p.add(d.mul(float(i).add(0.5).div(steps)));
    const s = texture3D(tex.sca, q.sub(BOX_MIN).div(BOX_SIZE)).level(0);
    tau.addAssign(smoothstep(0.035, 0.16, s.x).add(min(s.z.mul(0.3), 0.3)));
  });
  return exp(tau.mul(length(d)).mul(-kappa * 1.5 / steps));
};

export class Bombs {
  constructor({ renderer, sim, tier, rtScene, log }) {
    this.renderer = renderer; this.sim = sim; this.tier = tier; this.log = log;
    const N = this.count = tier.bombs, tex = sim.tex, LN = tier.lavaN;
    const pos = this.pos = instancedArray(N, 'vec4');     // position, temperature (0 = not in flight)
    const vel = this.vel = instancedArray(N, 'vec4');     // velocity, a fixed random number per bomb
    const seen = this.seen = instancedArray(N, 'float');  // light that reaches the camera from it
    const landed = this.landed = instancedArray(LN * LN, 'int').toAtomic();
    const u = this.u = { dt: uniform(1 / 60), emit: uniform(0.02), salt: uniform(0), speed: uniform(1), lean: uniform(new THREE.Vector2()) };

    this.initNode = Fn(() => {
      pos.element(instanceIndex).assign(vec4(0, -10, 0, 0));
      vel.element(instanceIndex).assign(vec4(0, 0, 0, hash(instanceIndex.add(uint(977)))));
      seen.element(instanceIndex).assign(1);
    })().compute(N);

    this.updateNode = Fn(() => {
      const P = pos.element(instanceIndex), V = vel.element(instanceIndex);
      const p = P.xyz.toVar(), temp = P.w.toVar(), v = V.xyz.toVar();
      const seed = V.w;
      const ember = step(0.74, seed);      // a quarter are light embers that ride the gas; the rest are bombs
      const salt = uint(u.salt);
      If(temp.lessThanEqual(0), () => {
        If(hash(instanceIndex.add(salt.mul(uint(7919)))).lessThan(u.emit), () => {
          const r1 = hash(instanceIndex.mul(uint(3)).add(salt.mul(uint(104729))));
          const r2 = hash(instanceIndex.mul(uint(5)).add(salt.mul(uint(1299709))).add(uint(11)));
          const r3 = hash(instanceIndex.mul(uint(7)).add(salt.mul(uint(15485863))).add(uint(23)));
          const r4 = hash(instanceIndex.mul(uint(11)).add(salt.mul(uint(32452843))).add(uint(31)));
          const a = r1.mul(6.2831853);
          const rad = sqrt(r2).mul(0.045);
          p.assign(VENT.add(vec3(cos(a).mul(rad), 0.012, sin(a).mul(rad))));
          // a third of the bombs form a fast, narrow jet up the middle; the rest fan out more slowly around it
          const jet = step(r1, 0.33);
          const spread = mix(mix(0.05, 0.46, r3.mul(r3)), mix(0.01, 0.11, r3), jet).mul(mix(1.0, 1.5, ember));
          const a2 = r4.mul(6.2831853);
          const r5 = hash(instanceIndex.add(salt.mul(uint(49979687))).add(uint(47)));
          const sp = mix(mix(0.40, 0.92, r5), mix(0.85, 1.35, r5), jet).mul(u.speed).mul(mix(1.0, 0.8, ember));
          v.assign(normalize(vec3(cos(a2).mul(spread).add(u.lean.x), 1, sin(a2).mul(spread).add(u.lean.y))).mul(sp));
          temp.assign(mix(0.8, 1.0, r2));
        });
      }).Else(() => {
        const dt = u.dt;
        const gas = texture3D(tex.vel, p.sub(BOX_MIN).div(BOX_SIZE)).level(0).xyz;
        v.addAssign(gas.sub(v).mul(mix(0.10, 2.6, ember)).mul(dt));
        v.y.subAssign(mix(0.92, 0.22, ember).mul(dt));
        p.addAssign(v.mul(dt));
        temp.subAssign(dt.mul(mix(0.15, 0.42, ember)).mul(seed.mul(0.9).add(0.55)));
        const uvT = p.xz.div(2 * TERR).add(0.5);
        const ground = texture(tex.terr, uvT).level(0).r.add(texture(tex.lava, uvT).level(0).r);
        If(p.y.lessThan(max(ground, 0)), () => {
          const onMap = abs(p.x).lessThan(TERR - 0.01).and(abs(p.z).lessThan(TERR - 0.01));
          If(onMap.and(ground.greaterThan(0.002)).and(temp.greaterThan(0.3)).and(ember.lessThan(0.5)), () => {
            const c = uvT.mul(LN).toInt();
            atomicAdd(landed.element(c.y.mul(LN).add(c.x)), int(1));
          });
          temp.assign(0);
        });
        If(p.y.greaterThan(9).or(abs(p.x).greaterThan(8)).or(abs(p.z).greaterThan(8)), () => { temp.assign(0); });
      });
      P.assign(vec4(p, temp));
      V.assign(vec4(v, seed));
      If(temp.greaterThan(0), () => { seen.element(instanceIndex).assign(towardCamera(tex, p, tier.kappa, 6)); });
    })().compute(N);

    // each bomb is a quad stretched along its motion on screen, as a long exposure would draw it
    const mat = new THREE.NodeMaterial();
    mat.transparent = true; mat.blending = THREE.AdditiveBlending; mat.depthTest = false; mat.depthWrite = false; mat.side = THREE.DoubleSide;
    const P = pos.element(instanceIndex), V = vel.element(instanceIndex);
    const ember = step(0.74, V.w);
    const head = U.viewProj.mul(vec4(P.xyz, 1));
    const dist = length(P.xyz.sub(U.camPos));
    mat.vertexNode = Fn(() => {
      const tail = U.viewProj.mul(vec4(P.xyz.sub(V.xyz.mul(mix(0.085, 0.05, ember))), 1));
      const a = head.xy.div(head.w), b = tail.xy.div(max(tail.w, 1e-3));
      const d0 = a.sub(b).mul(vec2(U.aspect, 1));
      const len = length(d0);
      const dir = select(len.greaterThan(1e-5), d0.div(max(len, 1e-5)), vec2(0, 1));
      const nrm = vec2(dir.y.negate(), dir.x);
      const world = mix(0.0085, 0.0034, ember).mul(V.w.mul(0.9).add(0.55));
      const wNdc = max(world.mul(U.projY).div(head.w), U.pixel.y.mul(2.4));
      const c = positionGeometry.xy;
      const along = mix(b, a, c.y.add(0.5));
      const off = dir.mul(c.y.mul(2).mul(wNdc)).add(nrm.mul(c.x.mul(2).mul(wNdc)));
      const ndc = along.add(vec2(off.x.div(U.aspect), off.y));
      const ok = P.w.greaterThan(0).and(head.w.greaterThan(0.06)).and(tail.w.greaterThan(0.03));
      return select(ok, vec4(ndc.mul(head.w), head.z, head.w), vec4(2, 2, 2, 1));
    })();
    const vTemp = varying(P.w), vDist = varying(dist), vSeen = varying(seen.element(instanceIndex)), vEmber = varying(ember);
    // small bombs far away would be thinner than a pixel: they keep one pixel of width and lose brightness instead
    const vThin = varying(clamp(mix(0.0085, 0.0034, ember).mul(V.w.mul(0.9).add(0.55)).mul(U.projY).div(head.w).div(U.pixel.y.mul(2.4)), 0.15, 1));
    mat.fragmentNode = Fn(() => {
      const x = uv().x.sub(0.5).mul(2);
      const prof = exp(x.mul(x).mul(-5)).mul(mix(0.3, 1.0, uv().y));
      const sd = texture(rtScene.texture, screenUV).a;
      const vis = select(sd.greaterThan(0.02).and(vDist.greaterThan(sd.add(0.012))), float(0), float(1));
      const c = glowColor(vTemp).mul(prof).mul(vSeen).mul(vis).mul(vThin).mul(mix(0.6, 0.42, vEmber)).mul(Math.min(1, Math.max(0.25, Math.sqrt(30000 / N))));
      return vec4(c, 1);
    })();
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    this.mesh.count = N;
    this.mesh.frustumCulled = false;
  }

  async init() {
    this.renderer.compute(this.initNode);
    this.renderer.compute(this.updateNode);   // creates the GPU buffers, including the landing counters
  }
  depositBuffer() { return this.renderer.backend.get(this.landed.value).buffer; }

  update(dt, state, U_) {
    const I = state.intensity, u = this.u;
    u.dt.value = dt; u.salt.value = (u.salt.value + 1) % 65521;
    // a share of the idle bombs leave each frame: more, and faster, when the eruption is strong
    u.emit.value = Math.min(0.5, dt * (0.25 + 2.3 * I * I) * (1 + 2.5 * state.burst));
    u.speed.value = 0.85 + 0.75 * Math.min(1.4, I) + 0.4 * state.burst;
    const t = state.t;
    u.lean.value.set(0.10 * Math.sin(t * 0.7) + 0.05 * Math.sin(t * 2.3), 0.10 * Math.cos(t * 0.53) + 0.05 * Math.sin(t * 1.9 + 1));
    this.renderer.compute(this.updateNode);
  }
}

// ---------------------------------------------------------------- lightning

const MAX_SEG = 640;

export class Lightning {
  constructor({ sim, rtScene, tier }) {
    const tex = sim.tex;
    this.segA = new Float32Array(MAX_SEG * 3); this.segB = new Float32Array(MAX_SEG * 3); this.segW = new Float32Array(MAX_SEG);
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index; geo.setAttribute('position', quad.getAttribute('position')); geo.setAttribute('uv', quad.getAttribute('uv'));
    this.attrA = new THREE.InstancedBufferAttribute(this.segA, 3); this.attrB = new THREE.InstancedBufferAttribute(this.segB, 3); this.attrW = new THREE.InstancedBufferAttribute(this.segW, 1);
    for (const a of [this.attrA, this.attrB, this.attrW]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('segA', this.attrA); geo.setAttribute('segB', this.attrB); geo.setAttribute('segW', this.attrW);
    geo.instanceCount = 0;
    this.geo = geo;

    const mat = new THREE.NodeMaterial();
    mat.transparent = true; mat.blending = THREE.AdditiveBlending; mat.depthTest = false; mat.depthWrite = false; mat.side = THREE.DoubleSide;
    const A = attribute('segA', 'vec3'), B = attribute('segB', 'vec3'), W = attribute('segW', 'float');
    const c = positionGeometry.xy;
    const world = mix(A, B, c.y.add(0.5));
    mat.vertexNode = Fn(() => {
      const ca = U.viewProj.mul(vec4(A, 1)), cb = U.viewProj.mul(vec4(B, 1));
      const a = ca.xy.div(max(ca.w, 1e-3)), b = cb.xy.div(max(cb.w, 1e-3));
      const d0 = b.sub(a).mul(vec2(U.aspect, 1));
      const len = length(d0);
      const dir = select(len.greaterThan(1e-5), d0.div(max(len, 1e-5)), vec2(0, 1));
      const nrm = vec2(dir.y.negate(), dir.x);
      const cc = mix(ca, cb, c.y.add(0.5));
      const wNdc = max(float(0.035).mul(U.projY).div(cc.w), U.pixel.y.mul(7));
      const ndc = mix(a, b, c.y.add(0.5)).add(vec2(nrm.x.div(U.aspect), nrm.y).mul(c.x.mul(2).mul(wNdc))).add(vec2(dir.x.div(U.aspect), dir.y).mul(c.y.mul(2).mul(wNdc).mul(0.25)));
      const ok = ca.w.greaterThan(0.05).and(cb.w.greaterThan(0.05)).and(U.flash.greaterThan(0.004));
      return select(ok, vec4(ndc.mul(cc.w), cc.z, cc.w), vec4(2, 2, 2, 1));
    })();
    const vSeen = varying(Fn(() => towardCamera(tex, world, tier.kappa, 8))());
    const vDist = varying(length(world.sub(U.camPos)));
    const vW = varying(W);
    mat.fragmentNode = Fn(() => {
      const x = uv().x.sub(0.5).mul(2);
      const prof = exp(x.mul(x).mul(-90)).mul(1.0).add(exp(x.mul(x).mul(-7)).mul(0.10));
      const sd = texture(rtScene.texture, screenUV).a;
      const vis = select(sd.greaterThan(0.02).and(vDist.greaterThan(sd.add(0.012))), float(0), float(1));
      // a bolt deep in the ash is seen only as the glow it gives the ash; one near the surface shows itself
      return vec4(vec3(0.80, 0.86, 1.0).mul(prof).mul(vW).mul(U.flash.mul(9)).mul(vSeen.mul(0.97).add(0.03)).mul(vis), 1);
    })();
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.lightPos = [0, 3, 0];
    this.strokes = [];
    this.amp = 0;
  }

  // a jagged path from a to b: split each piece at its middle and push the middle sideways, several times
  _path(a, b, levels, sway, rand) {
    let pts = [a, b];
    let amp = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * sway;
    for (let l = 0; l < levels; l++) {
      const next = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i], q = pts[i + 1];
        next.push([(p[0] + q[0]) / 2 + (rand() - 0.5) * amp, (p[1] + q[1]) / 2 + (rand() - 0.5) * amp * 0.8, (p[2] + q[2]) / 2 + (rand() - 0.5) * amp], q);
      }
      pts = next; amp *= 0.52;
    }
    return pts;
  }

  strike(col, rand, intensity, cam) {
    // Bolts run over the outside of the column, where they can be seen: from a point on its surface either
    // down to the crater rim or the flank, or across to another point on the surface.
    const cells = col.cells, V = WORLD.vent;
    const surface = minY => {
      for (let k = 0; k < 40; k++) {
        const c = cells[(rand() * cells.length) | 0];
        if (c[1] < minY) continue;
        // push the point out from the axis to the edge of the ash, on the side that faces the camera
        let rx = c[0], rz = c[2]; const r = Math.hypot(rx, rz);
        if (r < 0.2) { const an = rand() * 6.283; rx = Math.cos(an); rz = Math.sin(an); } else { rx /= r; rz /= r; }
        if (cam && rx * (cam.x - c[0]) + rz * (cam.z - c[2]) < -0.5 && rand() < 0.8) continue;
        const out = Math.max(r, 0.25) + 0.22 + rand() * 0.2;
        return [rx * out, c[1] + (rand() - 0.5) * 0.4, rz * out];
      }
      return null;
    };
    const a = surface(V[1] + 0.5); if (!a) return null;
    let b;
    const toGround = rand() < 0.45 && a[1] < V[1] + 3.2;
    if (toGround) {
      const an = Math.atan2(a[2], a[0]) + (rand() - 0.5) * 1.2, r = 0.2 + rand() * 0.75;
      b = [Math.cos(an) * r, Math.max(0.02, V[1] + 0.06 - (r - 0.17) * 0.95), Math.sin(an) * r];
    } else {
      for (let k = 0; k < 14 && !b; k++) { const e = surface(V[1] + 0.4); if (e) { const d = Math.hypot(e[0] - a[0], e[1] - a[1], e[2] - a[2]); if (d > 0.7 && d < 3.0) b = e; } }
      if (!b) { const an = rand() * 6.283; b = [a[0] + Math.cos(an) * 0.8, a[1] - 0.6 - rand() * 0.8, a[2] + Math.sin(an) * 0.8]; }
    }
    const main = this._path(a, b, 6, 0.22, rand);
    let n = 0;
    const put = (p, q, w) => { if (n >= MAX_SEG) return; this.segA.set(p, n * 3); this.segB.set(q, n * 3); this.segW[n] = w; n++; };
    for (let i = 0; i < main.length - 1; i++) put(main[i], main[i + 1], 1);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const forks = 3 + ((rand() * 5) | 0);
    for (let f = 0; f < forks; f++) {
      const i = 2 + ((rand() * (main.length * 0.8)) | 0), p = main[Math.min(i, main.length - 2)];
      const l = len * (0.15 + rand() * 0.35), an = rand() * 6.283, down = toGround ? -0.5 - rand() * 0.5 : (rand() - 0.5);
      const q = [p[0] + Math.cos(an) * l * 0.8, p[1] + down * l, p[2] + Math.sin(an) * l * 0.8];
      const br = this._path(p, q, 4, 0.25, rand);
      for (let j = 0; j < br.length - 1; j++) put(br[j], br[j + 1], 0.34 * (1 - j / br.length) + 0.06);
    }
    this.geo.instanceCount = n;
    this.attrA.needsUpdate = this.attrB.needsUpdate = this.attrW.needsUpdate = true;
    this.a = a; this.b = b;
    this.lightPos = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    // one to four return strokes a few hundredths of a second apart
    this.strokes = [{ t: 0, i: 1 }];
    let t = 0;
    const more = (rand() * 4) | 0;
    for (let k = 0; k < more; k++) { t += 0.05 + rand() * 0.09; this.strokes.push({ t, i: 0.35 + rand() * 0.6 }); }
    this.age = 0;
    this.amp = (0.55 + 0.45 * rand()) * (0.7 + 0.3 * Math.min(1.3, intensity)) * Math.min(1.5, 0.6 + len * 0.35);
    return { a, b, len, toGround, amp: this.amp, pos: this.lightPos };
  }

  update(t, dt, U_) {
    let f = 0;
    if (this.strokes.length) {
      this.age += dt;
      for (const s of this.strokes) { const x = this.age - s.t; if (x >= 0) f += s.i * Math.exp(-x / 0.075); }
      if (this.age > 1.2 && !this.hold) { this.strokes = []; this.geo.instanceCount = 0; }
    }
    U_.flash.value = f * this.amp;
    if (this.a) { U_.boltA.value.set(...this.a); U_.boltB.value.set(...this.b); }
  }
}
