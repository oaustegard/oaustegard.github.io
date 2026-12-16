// Strikk: a knitting machine on WebGPU, built with three.js r187 and its shading language (TSL).
//
// The fabric is one GPU cloth: a W x H grid of nodes, one per stitch, stepped by a compute
// shader (springs, gravity, a grab force). Stitches the carriage has not reached yet are held
// in a rigid lattice above the needles, so "knitting a stitch" is only the moment a node is
// let go. The yarn is never simulated on its own. Every stitch is one instance of a tube whose
// vertex shader bends the classic knitted-loop curve through the cloth grid around it.
import * as THREE from 'three/webgpu';
import {
  Fn, If, instancedArray, storage, instanceIndex, attribute, uniform, uniformArray, varyingProperty,
  float, int, uint, vec2, vec3, vec4, floor, clamp, mix, sin, cos, normalize, cross, length, max, min,
  smoothstep, exp, dot, abs, pow, transformNormalToView, mx_noise_float, pass, screenUV, color, time,
  positionWorld, cameraPosition, normalWorld, fract, step,
} from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/RoomEnvironment.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';

const TAU = Math.PI * 2;
export const SW = 1.0;      // stitch width, world units
export const SH = 0.76;     // row height
const YARN_R = 0.175;        // yarn radius
const SUB_DT = 0.0011;      // cloth step, seconds: the springs are explicit, so this is fixed

export async function createStrikk({ canvas, W, H, segs = 22, sides = 8, dprCap = 2, post = true, log = () => {} }) {
  const N = W * H;
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: !post, powerPreference: 'high-performance' });
  await renderer.init();
  if (!renderer.backend.isWebGPUBackend) throw new Error('no-webgpu');
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, dprCap));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.85;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  log('renderer', { W, H, segs, sides, dpr: renderer.getPixelRatio() });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 600);
  const fabW = W * SW, fabH = H * SH;

  // ---------------------------------------------------------------- uniforms
  const uHead = uniform(0);                 // stitches knitted so far, fractional
  const uDt = uniform(1 / 600);
  const uGrabOn = uniform(0);
  const uGrabPoint = uniform(new THREE.Vector3());
  const uRayO = uniform(new THREE.Vector3());
  const uRayD = uniform(new THREE.Vector3(0, 0, -1));
  const uBreeze = uniform(0.6);
  const uSimTime = uniform(0);
  const palette = [new THREE.Color('#f3ead8'), new THREE.Color('#1d2233'), new THREE.Color('#a8201a'), new THREE.Color('#2f5d8a')];
  const uPalette = uniformArray(palette);

  // Rows already knitted in column i, fractional while the carriage is over it. The carriage
  // runs left to right on even rows and back on odd ones.
  const colProgress = (iF) => {
    const rows = floor(uHead.div(W));
    const p = uHead.sub(rows.mul(W));
    const odd = rows.mod(2);
    const along = mix(iF, float(W - 1).sub(iF), odd);
    return min(rows.add(clamp(p.sub(along), 0, 1)), float(H));
  };

  // ---------------------------------------------------------------- cloth
  const posA = instancedArray(N, 'vec4'), velA = instancedArray(N, 'vec4');
  const posB = instancedArray(N, 'vec4'), velB = instancedArray(N, 'vec4');
  const K_STRUCT = 9000, K_SHEAR = 2200, K_BEND = 900, C_DAMP = 7, GRAV = 13;

  const makeStep = (sp, sv, dp, dv) => Fn(() => {
    const idx = instanceIndex;
    const i = int(idx.mod(W)), j = int(idx.div(W));
    const iF = float(i), jF = float(j);
    const q = colProgress(iF);
    const held = jF.greaterThanEqual(floor(q).sub(1));
    If(held, () => {
      const target = vec3(iF.sub((W - 1) / 2).mul(SW), jF.sub(q).add(1).mul(SH), 0);
      dp.element(idx).assign(vec4(target, 1));
      dv.element(idx).assign(vec4(0));
    }).Else(() => {
      const p = sp.element(idx).xyz.toVar();
      const v = sv.element(idx).xyz.toVar();
      const f = vec3(0, -GRAV, 0).toVar();
      const spring = (di, dj, rest, k) => {
        const ni = i.add(di), nj = j.add(dj);
        If(ni.greaterThanEqual(0).and(ni.lessThan(W)).and(nj.greaterThanEqual(0)).and(nj.lessThan(H)), () => {
          const n = uint(nj.mul(W).add(ni));
          const d = sp.element(n).xyz.sub(p);
          const L = max(length(d), 1e-5);
          f.addAssign(d.div(L).mul(L.sub(rest).mul(k)));
          f.addAssign(sv.element(n).xyz.sub(v).mul(C_DAMP));
        });
      };
      const diag = Math.hypot(SW, SH);
      spring(1, 0, SW, K_STRUCT); spring(-1, 0, SW, K_STRUCT); spring(0, 1, SH, K_STRUCT); spring(0, -1, SH, K_STRUCT);
      spring(1, 1, diag, K_SHEAR); spring(-1, 1, diag, K_SHEAR); spring(1, -1, diag, K_SHEAR); spring(-1, -1, diag, K_SHEAR);
      spring(2, 0, 2 * SW, K_BEND); spring(-2, 0, 2 * SW, K_BEND); spring(0, 2, 2 * SH, K_BEND); spring(0, -2, 2 * SH, K_BEND);
      // A slow draught, so the cloth is never perfectly still.
      const w = mx_noise_float(vec3(p.x.mul(0.05), p.y.mul(0.05).add(uSimTime.mul(0.25)), uSimTime.mul(0.18)));
      f.z.addAssign(w.mul(uBreeze).mul(9));
      // Grab: nodes near the pointer ray are pulled to the point held under the finger.
      const rel = p.sub(uRayO);
      const perp = rel.sub(uRayD.mul(dot(rel, uRayD)));
      const fall = exp(dot(perp, perp).mul(-0.11)).mul(uGrabOn);
      f.addAssign(uGrabPoint.sub(p).mul(fall.mul(520)));
      v.addAssign(f.mul(uDt));
      v.mulAssign(float(1).sub(uDt.mul(mix(float(1.2), float(14), fall))));
      p.addAssign(v.mul(uDt));
      dp.element(idx).assign(vec4(p, 1));
      dv.element(idx).assign(vec4(v, 0));
    });
  })().compute(N);
  const stepAB = makeStep(posA, velA, posB, velB);
  const stepBA = makeStep(posB, velB, posA, velA);

  // ---------------------------------------------------------------- yarn
  const posR = storage(posA.value, 'vec4', N).toReadOnly();
  const geo = new THREE.BufferGeometry();
  {
    // One extra vertex closes each ring, so the angle runs a full turn without a seam.
    const ring = sides + 1, vcount = (segs + 1) * ring, tp = new Float32Array(vcount * 2), idx = [];
    for (let s = 0; s <= segs; s++) for (let r = 0; r < ring; r++) { tp[(s * ring + r) * 2] = s / segs; tp[(s * ring + r) * 2 + 1] = r / sides * TAU; }
    for (let s = 0; s < segs; s++) for (let r = 0; r < sides; r++) {
      const a = s * ring + r, b = a + 1, c = a + ring, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vcount * 3), 3));
    geo.setAttribute('tp', new THREE.BufferAttribute(tp, 2));
    geo.setIndex(idx);
  }
  const colourIndex = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
  geo.setAttribute('ci', colourIndex);

  // Bilinear lookup into the cloth, in stitch units. Outside the grid it extrapolates, which
  // is what lets the top row's loops stand up above the needles.
  const fabricPos = (u, v) => {
    const i0 = clamp(floor(u), 0, W - 2), j0 = clamp(floor(v), 0, H - 2);
    const fu = u.sub(i0), fv = v.sub(j0);
    const b = uint(j0.mul(W).add(i0));
    const p00 = posR.element(b).xyz, p10 = posR.element(b.add(1)).xyz;
    const p01 = posR.element(b.add(W)).xyz, p11 = posR.element(b.add(W + 1)).xyz;
    return mix(mix(p00, p10, fu), mix(p01, p11, fu), fv);
  };
  // The loop of one stitch (Leaf and Glaskin's curve): it leans out sideways as it rises,
  // and dips behind and in front of the cloth twice per stitch, which is what locks it
  // under the row above.
  const LOOP_A = 0.25, LOOP_H = 1.7, LOOP_D = -0.27;
  const loopPoint = (t, iF, jF, g, nrm) => {
    const th = t.mul(TAU);
    const lx = t.sub(0.5).add(sin(th.mul(2)).mul(LOOP_A));
    const ly = float(1).sub(cos(th)).mul(LOOP_H / 2).mul(g).sub(0.5);
    const lz = cos(th.mul(2)).mul(LOOP_D).mul(g);
    return fabricPos(iF.add(lx), jF.add(ly)).add(nrm.mul(lz));
  };

  const vN = varyingProperty('vec3', 'vYarnN');
  const vInfo = varyingProperty('vec4', 'vYarnInfo');   // t, angle, colour index, growth
  const yarnPosition = Fn(() => {
    const iF = float(instanceIndex.mod(W)), jF = float(instanceIndex.div(W));
    const q = colProgress(iF);
    const g = smoothstep(0, 1, clamp(q.sub(jF), 0, 1));
    const tp = attribute('tp', 'vec2');
    const ci = attribute('ci', 'float');
    const cu = clamp(iF, 1, W - 2), cv = clamp(jF, 1, H - 2);
    const du = fabricPos(cu.add(1), cv).sub(fabricPos(cu.sub(1), cv));
    const dv = fabricPos(cu, cv.add(1)).sub(fabricPos(cu, cv.sub(1)));
    const nrm = normalize(cross(du, dv));
    const c = loopPoint(tp.x, iF, jF, g, nrm);
    const T = normalize(loopPoint(tp.x.add(0.012), iF, jF, g, nrm).sub(loopPoint(tp.x.sub(0.012), iF, jF, g, nrm)));
    const B = normalize(cross(T, nrm));
    const Nn = cross(B, T);
    const n = Nn.mul(cos(tp.y)).add(B.mul(sin(tp.y)));
    vN.assign(n);
    vInfo.assign(vec4(tp.x, tp.y, ci, g));
    return c.add(n.mul(float(YARN_R).mul(smoothstep(0, 0.12, g))));
  });

  const yarnMat = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.92, metalness: 0, sheen: 1, sheenRoughness: 0.55 });
  yarnMat.positionNode = yarnPosition();
  yarnMat.normalNode = transformNormalToView(normalize(vN));
  {
    const base = uPalette.element(int(vInfo.z.add(0.5)));
    // Three plies twisted round each other: darker in the grooves between them.
    const ply = cos(vInfo.y.mul(3).add(vInfo.x.mul(TAU * 5)));
    const groove = smoothstep(-1, 0.4, ply).mul(0.42).add(0.58);
    const fibre = mx_noise_float(positionWorld.mul(vec3(38, 38, 38))).mul(0.12).add(1);
    yarnMat.colorNode = base.mul(groove).mul(fibre);
    yarnMat.sheenColorNode = base.mul(0.55).add(0.12);
  }
  const yarn = new THREE.Mesh(geo, yarnMat);
  yarn.count = N; yarn.frustumCulled = false; yarn.castShadow = true; yarn.receiveShadow = true;
  scene.add(yarn);

  // ---------------------------------------------------------------- machine
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;

  const steel = new THREE.MeshStandardNodeMaterial({ color: 0xc9ccd2, metalness: 1, roughness: 0.28 });
  const dark = new THREE.MeshStandardNodeMaterial({ color: 0x1b1d22, metalness: 0.6, roughness: 0.45 });
  const enamel = new THREE.MeshPhysicalNodeMaterial({ color: 0x7d1712, metalness: 0, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.12 });
  const brass = new THREE.MeshStandardNodeMaterial({ color: 0x9a7a35, metalness: 1, roughness: 0.4 });

  const machine = new THREE.Group(); scene.add(machine);
  const bedY = 1.45 * SH;
  const bed = new THREE.Mesh(new THREE.BoxGeometry(fabW + 8, 1.5, 2.6), dark);
  bed.position.set(0, bedY + 1.55, -2.0); bed.castShadow = true; bed.receiveShadow = true; machine.add(bed);
  for (const y of [bedY + 2.05, bedY + 1.05]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, fabW + 9, 20), steel);
    rail.rotation.z = Math.PI / 2; rail.position.set(0, y, -0.55); rail.castShadow = true; machine.add(rail);
  }
  // Needles: a shank with a hook, raised as the carriage passes over.
  const uCarriageX = uniform(0);
  {
    const shank = new THREE.CylinderGeometry(0.055, 0.055, 2.3, 8); shank.translate(0, 1.15, 0);
    const hook = new THREE.TorusGeometry(0.17, 0.05, 8, 16, Math.PI * 1.25); hook.rotateY(Math.PI / 2); hook.translate(0, -0.02, 0.17);
    const lift = (m) => {
      const x = float(instanceIndex).sub((W - 1) / 2).mul(SW);
      const near = exp(x.sub(uCarriageX).pow(2).mul(-0.09));
      m.positionNode = attribute('position', 'vec3').add(vec3(x, near.mul(0.55), near.mul(0.25)));
    };
    for (const g of [shank, hook]) {
      const m = new THREE.MeshStandardNodeMaterial({ color: 0xd6d9de, metalness: 1, roughness: 0.22 });
      lift(m);
      const mesh = new THREE.Mesh(g, m); mesh.count = W; mesh.frustumCulled = false; mesh.castShadow = true;
      mesh.position.set(0, bedY - 0.25, -0.22); mesh.rotation.x = -0.32; machine.add(mesh);
    }
  }
  const carriage = new THREE.Group(); machine.add(carriage);
  {
    const body = new THREE.Mesh(new THREE.BoxGeometry(7.5, 2.7, 2.3, 4, 4, 4), enamel);
    body.position.set(0, bedY + 1.6, 0.35); body.castShadow = true; carriage.add(body);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.9, 0.12), brass); plate.position.set(0, bedY + 1.9, 1.53); carriage.add(plate);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.5, 28), steel); knob.rotation.x = Math.PI / 2; knob.position.set(2.2, bedY + 0.95, 1.6); carriage.add(knob);
    const feeder = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.2, 1.5, 12), steel); feeder.position.set(0, bedY + 0.1, 0.9); feeder.rotation.x = 0.5; carriage.add(feeder);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.17, 12, 32, Math.PI), steel); handle.position.set(0, bedY + 2.9, 0.4); carriage.add(handle);
  }

  // Backdrop: a wall close behind the cloth, so the cloth's shadow reads as depth.
  const wallMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  {
    const n = mx_noise_float(positionWorld.mul(0.03)).mul(0.012);
    const fallOff = smoothstep(120, 10, length(positionWorld.xy.sub(vec2(0, -fabH * 0.4))));
    wallMat.colorNode = mix(color(0x0b0a0c), color(0x2b2523), fallOff).add(n);
  }
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(900, 600), wallMat);
  wall.position.set(0, -fabH * 0.4, -7); wall.receiveShadow = true; scene.add(wall);

  const key = new THREE.DirectionalLight(0xffe2c4, 2.6);
  key.position.set(fabW * 0.55, fabH * 0.55, fabW * 0.9); key.target.position.set(0, -fabH * 0.45, 0);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0012; key.shadow.normalBias = 0.05; key.shadow.radius = 3;
  const sc = key.shadow.camera, ext = Math.max(fabW, fabH) * 0.72;
  sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = fabW * 4;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(0x8fb4ff, 1.5); rim.position.set(-fabW, fabH * 0.2, -fabW * 0.5); scene.add(rim);
  scene.add(new THREE.HemisphereLight(0xfff1e0, 0x1a1410, 0.45));

  // ---------------------------------------------------------------- camera, post
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.07;
  controls.minDistance = 6; controls.maxDistance = fabW * 5;
  {
    // Frame the whole piece, leaving room for the panel: beside it on a wide screen, below on a narrow one.
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight), wide = aspect > 1.1;
    const half = Math.tan(camera.fov * Math.PI / 360);
    const dist = Math.max((fabH + 9) * 0.6 / half, fabW * (wide ? 0.82 : 0.62) / (half * aspect));
    const tx = wide ? fabW * 0.2 : 0, ty = -fabH * (wide ? 0.4 : 0.55);
    controls.target.set(tx, ty, 0);
    camera.position.set(tx + dist * 0.16, ty + dist * 0.05, dist);
  }

  let pipeline = null;
  const uFocus = uniform(40), uBokeh = uniform(3.0);
  if (post) {
    pipeline = new THREE.RenderPipeline(renderer);
    const scenePass = pass(scene, camera);
    const col = scenePass.getTextureNode('output');
    const viewZ = scenePass.getViewZNode();
    let out = dof(col, viewZ, uFocus, float(14), uBokeh);
    out = out.add(bloom(out, 0.12, 0.5, 0.95));
    const vig = smoothstep(1.25, 0.35, length(screenUV.sub(0.5).mul(vec2(1.15, 1.3))));
    pipeline.outputNode = out.mul(vig.mul(0.55).add(0.45));
  }

  // ---------------------------------------------------------------- state
  const state = { head: 0, speed: 70, playing: true, total: N, simTime: 0, onStitch: null, onRow: null, onDone: null, done: false };
  const reset = () => {
    state.head = 0; state.done = false; uHead.value = 0;
    // All nodes start in the held lattice; one step writes both buffers.
    renderer.compute(stepAB); renderer.compute(stepBA);
  };
  reset();

  const setPattern = (cells) => { colourIndex.array.set(cells); colourIndex.needsUpdate = true; };
  const setPalette = (i, hex) => { palette[i].set(hex); };

  // Pointer: a press that lands on the cloth grabs it, anything else orbits the camera.
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit = new THREE.Vector3();
  let grabbing = false, grabDist = 0;
  const aim = (e) => {
    const r = canvas.getBoundingClientRect();
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height * 2 - 1));
    ray.setFromCamera(ndc, camera);
    uRayO.value.copy(ray.ray.origin); uRayD.value.copy(ray.ray.direction);
  };
  canvas.addEventListener('pointerdown', (e) => {
    aim(e);
    if (!ray.ray.intersectPlane(plane, hit)) return;
    const rows = Math.min(H, state.head / W);
    if (Math.abs(hit.x) < fabW / 2 + 1 && hit.y < 0.5 && hit.y > -rows * SH - 2) {
      grabbing = true; controls.enabled = false; grabDist = ray.ray.origin.distanceTo(hit);
      uGrabPoint.value.copy(hit); uGrabOn.value = 1; canvas.setPointerCapture(e.pointerId);
    }
  }, { capture: true });
  canvas.addEventListener('pointermove', (e) => {
    if (!grabbing) return;
    aim(e);
    // Pulling the pointer toward the screen edge also draws the cloth toward the camera.
    uGrabPoint.value.copy(ray.ray.origin).addScaledVector(ray.ray.direction, grabDist * 0.9);
  });
  const release = () => { if (grabbing) { grabbing = false; uGrabOn.value = 0; controls.enabled = true; } };
  canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas); resize();

  let last = performance.now();
  const frame = () => {
    const now = performance.now();
    const dt = Math.min(0.033, (now - last) / 1000); last = now;
    if (state.playing && !state.done) {
      const before = Math.floor(state.head), rowBefore = Math.floor(state.head / W);
      state.head = Math.min(N, state.head + state.speed * dt);
      const after = Math.floor(state.head);
      if (after !== before && state.onStitch) state.onStitch(after - before);
      if (Math.floor(state.head / W) !== rowBefore && state.onRow) state.onRow(Math.floor(state.head / W));
      if (state.head >= N) { state.done = true; if (state.onDone) state.onDone(); }
    }
    uHead.value = state.head;
    const rows = Math.floor(state.head / W), p = state.head - rows * W;
    const along = state.done ? W + 3 : (rows % 2 ? W - 1 - p : p);
    const cx = (along - (W - 1) / 2) * SW;
    carriage.position.x += (cx - carriage.position.x) * Math.min(1, dt * 30);
    uCarriageX.value = carriage.position.x;
    state.simTime += dt; uSimTime.value = state.simTime;
    const pairs = Math.max(3, Math.min(15, Math.ceil(dt / (SUB_DT * 2))));
    uDt.value = Math.min(SUB_DT, dt / (pairs * 2));
    for (let s = 0; s < pairs; s++) { renderer.compute(stepAB); renderer.compute(stepBA); }
    controls.update();
    uFocus.value = camera.position.distanceTo(controls.target);
    if (pipeline) pipeline.render(); else renderer.render(scene, camera);
    state.frames = (state.frames || 0) + 1;
  };
  renderer.setAnimationLoop(frame);

  return { state, reset, setPattern, setPalette, renderer, camera, controls, scene, uBreeze, uBokeh, W, H, frame };
}
