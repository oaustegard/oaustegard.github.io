// Eruption: a volcano at night, simulated and drawn on the GPU with three.js r187 (WebGPURenderer, TSL)
// and hand-written WGSL compute kernels. This file owns the renderer, the frame loop and the eruption's
// behaviour over time; sim.js holds the simulations, scene.js the materials, fx.js the bombs and lightning.
import * as THREE from 'three/webgpu';
import { texture, screenUV, vec4, float, vec2, smoothstep, length, mix, vec3 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Sim, WORLD } from './sim.js';
import { U, buildScene, buildVolume, buildComposite } from './scene.js';
import { Bombs, Lightning } from './fx.js';

export const TIERS = {
  tiny:  { n: 32,  lavaN: 256,  jacobi: 8, lavaSteps: 2, terrSeg: 128, marchSteps: 44,  marchFine: 0.080, marchCoarse: 0.22, volScale: 0.50, bombs: 8000,   dpr: 1, detail: 0 },
  low:   { n: 48,  lavaN: 512,  jacobi: 9, lavaSteps: 2, terrSeg: 192, marchSteps: 56,  marchFine: 0.068, marchCoarse: 0.20, volScale: 0.40, bombs: 30000,  dpr: 1.5, detail: 1 },
  phone: { n: 64,  lavaN: 512,  jacobi: 10, lavaSteps: 2, terrSeg: 256, marchSteps: 72,  marchFine: 0.056, marchCoarse: 0.18, volScale: 0.42, bombs: 60000,  dpr: 2, detail: 1 },
  mid:   { n: 96,  lavaN: 1024, jacobi: 12, lavaSteps: 4, terrSeg: 384, marchSteps: 88,  marchFine: 0.046, marchCoarse: 0.16, volScale: 0.50, bombs: 160000, dpr: 2, detail: 2 },
  high:  { n: 128, lavaN: 1024, jacobi: 14, lavaSteps: 4, terrSeg: 512, marchSteps: 104,  marchFine: 0.038, marchCoarse: 0.15, volScale: 0.50, bombs: 320000, dpr: 2, detail: 2 },
  ultra: { n: 160, lavaN: 1024, jacobi: 16, lavaSteps: 4, terrSeg: 640, marchSteps: 124, marchFine: 0.031, marchCoarse: 0.14, volScale: 0.60, bombs: 640000, dpr: 2, detail: 2 },
};
const ORDER = ['tiny', 'low', 'phone', 'mid', 'high', 'ultra'];

export async function start({ canvas, log, query, onStatus = () => {}, onStats = () => {} }) {
  const q = k => query.get(k);
  const isPhone = /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900);

  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  await renderer.init();
  if (!renderer.backend.isWebGPUBackend) throw new Error('no-webgpu');
  const device = renderer.backend.device;
  const info = device.adapterInfo || {};
  log('info', 'adapter', { vendor: info.vendor, architecture: info.architecture, device: info.device, description: info.description,
    maxBuffer: device.limits.maxStorageBufferBindingSize, max3D: device.limits.maxTextureDimension3D, isPhone });
  device.addEventListener('uncapturederror', e => log('error', 'gpu error: ' + (e.error && e.error.message || e)));
  device.lost.then(i => { log('error', 'gpu device lost: ' + i.reason + ' ' + i.message); onStatus('lost'); });

  // ---- pick a quality tier: by request, or by timing a few steps of the air solver
  let tierName = q('q') && TIERS[q('q')] ? q('q') : null;
  const fixed = !!tierName;
  if (!tierName) tierName = isPhone ? 'phone' : 'mid';
  let tier = { ...TIERS[tierName] };
  for (const k of ['n', 'lavaN', 'jacobi', 'bombs', 'marchSteps', 'detail', 'volScale']) if (q(k)) tier[k] = +q(k);
  tier.kappa = 15;

  const aspect0 = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  const portrait = aspect0 < 0.9;
  // the moon sits behind the mountain and a little to the left of where the camera starts
  // the moon stands to the left of where the camera starts, so the column is lit from the side
  const moonAz = portrait ? -0.85 : -1.0, moonEl = 0.56;
  WORLD.moonDir.set(Math.sin(moonAz) * Math.cos(moonEl), Math.sin(moonEl), -Math.cos(moonAz) * Math.cos(moonEl)).normalize();

  onStatus('compile');
  let sim = new Sim(renderer, tier, log);
  await sim.init();
  log('info', 'kernels compiled', { ms: sim.compileMs, tier: tierName });

  if (!fixed && !q('n')) {
    // three steps, timed to completion, decide whether this GPU wants a finer or coarser grid
    sim.p.intensity = 0;   // timed with the vent shut, so the air is still clear when the eruption starts
    for (let i = 0; i < 2; i++) sim.step({ lava: false });
    await device.queue.onSubmittedWorkDone();
    const t0 = performance.now();
    for (let i = 0; i < 4; i++) sim.step({ lava: false });
    await device.queue.onSubmittedWorkDone();
    const ms = (performance.now() - t0) / 4;
    let want = tierName;
    const i = ORDER.indexOf(tierName);
    if (ms < 2.2 && !isPhone) want = ORDER[Math.min(i + 2, ORDER.length - 1)];
    else if (ms < 4.5 && !isPhone) want = ORDER[i + 1] || tierName;
    else if (ms > 60) want = 'tiny';
    else if (ms > 20) want = ORDER[Math.max(i - 2, 0)];
    else if (ms > 11) want = ORDER[Math.max(i - 1, 0)];
    log('info', 'solver timing', { msPerStep: +ms.toFixed(2), from: tierName, to: want });
    if (want !== tierName) {
      tierName = want; tier = { ...TIERS[tierName], kappa: 15 };
      await device.queue.onSubmittedWorkDone();
      sim.destroy();
      sim = new Sim(renderer, tier, log);
      await sim.init();
    }
  }
  const tex = sim.tex;
  // ?p=name:value,... overrides simulation constants, for tuning
  if (q('p')) for (const kv of q('p').split(',')) { const [k, v] = kv.split(':'); if (k in sim.p) sim.p[k] = +v; }

  // ---- targets
  const size = new THREE.Vector2();
  const rtOpts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false };
  // nearest sampling: its alpha is a distance, and a distance blended with the empty sky beside it means nothing
  const rtScene = new THREE.RenderTarget(4, 4, { ...rtOpts, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter, depthBuffer: true });
  const rtVol = new THREE.RenderTarget(4, 4, { ...rtOpts, depthBuffer: false });
  const rtOver = new THREE.RenderTarget(4, 4, { ...rtOpts, depthBuffer: false });
  const rtComp = new THREE.RenderTarget(4, 4, { ...rtOpts, depthBuffer: false });
  let volScale = tier.volScale;

  const camera = new THREE.PerspectiveCamera(portrait ? 60 : 50, aspect0, 0.05, 200);
  const target = new THREE.Vector3(0, portrait ? 2.7 : 2.55, 0);
  const home = portrait ? new THREE.Vector3(-1.0, 0.6, 8.6) : new THREE.Vector3(-1.9, 0.5, 6.9);
  camera.position.copy(home);
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(target);
  controls.enableDamping = true; controls.dampingFactor = 0.06;
  controls.minDistance = 2.2; controls.maxDistance = 16;
  controls.minPolarAngle = 0.5; controls.maxPolarAngle = 1.56;
  controls.enablePan = false; controls.rotateSpeed = 0.55; controls.zoomSpeed = 0.7;
  let lastTouch = -1e9;
  const pre = !!q('pre');   // draws the mountain before the eruption and holds it: how the loading picture is made
  controls.addEventListener('start', () => { lastTouch = performance.now(); });
  controls.addEventListener('end', () => { lastTouch = performance.now(); });
  if (q('cam')) { const c = q('cam').split(',').map(Number); camera.position.set(c[0], c[1], c[2]); if (c.length >= 6) controls.target.set(c[3], c[4], c[5]); if (c[6]) { camera.fov = c[6]; camera.updateProjectionMatrix(); } }
  controls.update();

  const { scene } = buildScene({ tex, tier, rtVol });
  const volQuad = buildVolume({ tex, tier, rtScene });
  const bombs = new Bombs({ renderer, sim, tier, rtScene, log });
  await bombs.init();
  sim.setDepositBuffer(bombs.depositBuffer());
  const lightning = new Lightning({ sim, rtScene, tier });
  lightning.hold = !!q('flash');
  const overScene = new THREE.Scene();
  overScene.add(bombs.mesh, lightning.mesh);
  const compQuad = buildComposite({ rtScene, rtVol, rtOver });

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  U.exposure.value = 1.3;
  const pipeline = new THREE.RenderPipeline(renderer);
  const comp = texture(rtComp.texture, screenUV);
  const glow = bloom(comp, 0.42, 0.5, 1.15);
  const vig = float(1).sub(smoothstep(0.35, 1.25, length(screenUV.sub(0.5))));
  pipeline.outputNode = vec4(comp.rgb.add(glow.rgb).mul(mix(0.55, 1.0, vig)).mul(U.exposure), 1);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, tier.dpr);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    renderer.getDrawingBufferSize(size);
    rtScene.setSize(size.x, size.y); rtOver.setSize(size.x, size.y); rtComp.setSize(size.x, size.y);
    rtVol.setSize(Math.max(8, Math.round(size.x * volScale)), Math.max(8, Math.round(size.y * volScale)));
    camera.aspect = w / h; camera.updateProjectionMatrix();
    U.aspect.value = w / h; U.pixel.value.set(1 / size.x, 1 / size.y);
  }
  resize();
  new ResizeObserver(resize).observe(canvas);

  // ---- the eruption over time: a few minutes of paroxysm and lull, on a loop
  const T0 = 12;
  const state = { intensity: 1, user: 1, burst: 1, shake: 0, t: 12, phase: 0, paused: false, nextBolt: 0.4, lastBolt: -9 };
  const rand = (() => { let s = (+q('seed') || 20261216) >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
  function conduct(dt) {
    state.t += dt;
    const T = state.t;
    // long swell, a faster pulse, and bursts that decay
    const swell = 0.62 + 0.38 * Math.sin(T * 0.085 - 0.6);
    const pulse = 0.82 + 0.18 * Math.sin(T * 0.9) * Math.sin(T * 0.37 + 1.3);
    state.burst = Math.max(0, state.burst - dt * 0.35);
    if (rand() < dt * 0.12 * swell) state.burst = Math.max(state.burst, 0.35 + 0.4 * rand());
    state.intensity = Math.min(1.6, (swell * pulse + state.burst) * state.user);
  }
  const api = {
    tierName, tier,
    erupt() { state.burst = 1.0; state.shake = 1; state.nextBolt = Math.min(state.nextBolt, state.t + 0.25); log('info', 'erupt'); },
    setIntensity(v) { state.user = v; },
    setPaused(v) { state.paused = v; },
    onBolt: null, onBurst: null,
    get intensity() { return state.intensity; },
    resetCamera() { camera.position.copy(home); controls.target.copy(target); },
    state, sim, lightning, bombs, camera, controls, rand,
  };

  // ---- prewarm so the first frame already has lava on the flanks and a column in the air
  // The page opens on the quiet mountain, the same view as its loading picture, and erupts from there.
  // ?lwarm and ?warm run the lava and the air ahead first, for tests.
  const lavaWarm = +q('lwarm') || 0;
  const airWarm = +q('warm') || 0;
  {
    const t0 = performance.now();
    const keep = sim.p.rate;
    for (let done = 0; done < lavaWarm; done += 200) { sim.lavaOnly(Math.min(200, lavaWarm - done)); if (done % 1000 === 800) await device.queue.onSubmittedWorkDone(); }
    sim.p.rate = keep;
    for (let i = 0; i < airWarm; i++) {
      conduct(1 / 45); sim.p.dt = 1 / 45; sim.p.intensity = state.intensity; sim.step({ lava: false, light: i === airWarm - 1 });
      if (i % 25 === 24) await device.queue.onSubmittedWorkDone();
    }
    await device.queue.onSubmittedWorkDone();
    log('info', 'prewarm', { lavaSteps: lavaWarm, airSteps: airWarm, ms: Math.round(performance.now() - t0) });
  }

  // ---- frame loop
  const fixedDt = q('fix') ? 1 / 60 : 0;
  const skip = +q('skip') || 1;   // simulation steps per drawn frame, for time-lapse in tests
  const viewProj = new THREE.Matrix4();
  const shake = new THREE.Vector3();
  let last = performance.now(), frames = 0, acc = 0, slow = 0, fast = 0, fpsEma = 60, statT = 0, simEvery = 1, simPhase = 0, settle = 0;
  const sway = { az: Math.atan2(home.x - target.x, home.z - target.z), r: 0 };
  function frame(now) {
    const real = Math.min(0.1, Math.max(0.001, (now - last) / 1000)); last = now;
    const dt = fixedDt || Math.min(1 / 30, real);
    if (!state.paused) conduct(dt);

    // a slow drift round the mountain until someone takes the camera
    if (now - lastTouch > 6000 && !q('still')) {
      const a = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
      const d = Math.hypot(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
      const na = a + dt * 0.022 * Math.cos(state.t * 0.05);
      camera.position.x = controls.target.x + Math.sin(na) * d; camera.position.z = controls.target.z + Math.cos(na) * d;
    }
    camera.position.sub(shake);        // take last frame's shake back out before the controls read the camera
    controls.update();
    // a burst shakes the camera for half a second
    state.shake = Math.max(0, state.shake - dt * 2.2);
    const sh = 0.035 * state.shake * state.shake;
    shake.set(Math.sin(state.t * 71) * sh, Math.sin(state.t * 93 + 1.7) * sh, Math.sin(state.t * 57 + 0.6) * sh);
    camera.position.add(shake);
    camera.updateMatrixWorld();
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    U.viewProj.value.copy(viewProj);
    U.invViewProj.value.copy(viewProj).invert();
    U.camPos.value.copy(camera.position);
    U.projY.value = camera.projectionMatrix.elements[5];
    U.time.value = state.t; U.frame.value = frames;

    // lightning
    const col = sim.column();
    if (!state.paused && state.t >= state.nextBolt && col && col.cells.length > 3) {
      const b = lightning.strike(col, rand, state.intensity, camera.position);
      if (b) { state.lastBolt = state.t; if (api.onBolt) api.onBolt(b); }
      const rate = 0.16 + 1.1 * Math.max(0, state.intensity - 0.35) ** 1.5;
      state.nextBolt = state.t + (0.25 + rand() * 1.6) / rate;
    }
    lightning.update(state.t, dt * skip, U);
    sim.p.bolt = lightning.lightPos; sim.p.boltOn = U.flash.value > 0.02 ? 1 : 0;
    U.ventGlow.value = Math.min(1, (state.t - T0) / 1.2) * (0.35 + 1.25 * Math.min(1.3, state.intensity) * (0.9 + 0.1 * Math.sin(state.t * 23) * Math.sin(state.t * 7.1)));
    U.fountain.value = 0.25 + 0.75 * Math.min(1.4, state.intensity);
    // the veil builds over about four minutes of strong eruption and thins very slowly in a lull
    if (!state.paused) U.veil.value = Math.min(1, Math.max(0, U.veil.value + dt * (state.intensity - 0.3) / 170));
    U.windDir.value.set(sim.p.windX, sim.p.windZ).normalize();
    if (q('flash')) { U.flash.value = +q('flash'); sim.p.boltOn = 1; }

    if (!state.paused) {
      // The grids are stepped 60 times a second whatever the display's rate, so a 120 Hz screen does not
      // pay for the solver twice; on a GPU that cannot keep up, 30 times a second with twice the time step.
      simPhase += dt;
      if (simPhase >= simEvery / 60 - 0.003) {
        const sdt = Math.min(simPhase, 1 / 20);
        simPhase = 0;
        sim.p.dt = sdt; sim.p.lavaDt = sdt; sim.p.intensity = state.intensity;
        sim.step();
      }
      bombs.update(dt, state, U);
      for (let k = 1; k < skip; k++) { conduct(dt); sim.p.intensity = state.intensity; sim.step({ light: k === skip - 1 }); bombs.update(dt, state, U); }
    }

    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(rtScene); renderer.render(scene, camera);
    renderer.setRenderTarget(rtVol); volQuad.render(renderer);
    renderer.setRenderTarget(rtOver); renderer.render(overScene, camera);
    renderer.setRenderTarget(rtComp); compQuad.render(renderer);
    renderer.setRenderTarget(null); pipeline.render();

    // keep it smooth: shrink or grow the resolution of the ash pass with the measured frame rate
    frames++; acc += real;
    if (frames === 2) log('info', 'first frames drawn', { msSincePageStart: Math.round(performance.now()) });
    fpsEma += (1 / real - fpsEma) * 0.05;
    if (settle > 0) settle--;
    else if (frames > 90 && !fixedDt) {
      if (fpsEma < 44) slow += real; else slow = 0;
      if (fpsEma > 57.5) fast += real; else fast = 0;
      if (slow > 1.5 && volScale > 0.26) { volScale = Math.max(0.26, volScale * 0.85); slow = 0; settle = 90; resize(); log('info', 'ash pass scaled down', { volScale: +volScale.toFixed(2), fps: Math.round(fpsEma) }); }
      else if (slow > 3 && simEvery === 1) { simEvery = 2; slow = 0; log('info', 'simulation stepped every other frame', { fps: Math.round(fpsEma) }); }
      if (fast > 6 && volScale < tier.volScale) { volScale = Math.min(tier.volScale, volScale * 1.1); fast = 0; settle = 90; resize(); }
    }
    if (now - statT > 1000) { statT = now; onStats({ fps: fpsEma, tier: tierName, volScale, intensity: state.intensity, top: col ? col.top : 0 }); }
    if (q('debug') && col) console.log('col', JSON.stringify({ t: +state.t.toFixed(2), I: +state.intensity.toFixed(2), top: +col.top.toFixed(2), speed: +col.speed.toFixed(2), peak: +col.peak.toFixed(2), cells: col.cells.length }));
    window.__frames = frames;
    if (frames === 3) { lastTouch = now - 3000; onStatus('run'); }   // the loading picture fades once real frames are on screen
  }
  renderer.setAnimationLoop(frame);
  if (pre) state.paused = true;
  log('info', 'running', { tier: tierName, grid: sim.grid.join('x'), cells: sim.grid[0] * sim.grid[1] * sim.grid[2], lava: tier.lavaN, bombs: tier.bombs, size: [size.x, size.y] });
  let n10 = 0;
  setInterval(() => { if (document.hidden) return; n10++; if (n10 <= 3 || n10 % 6 === 0) log('info', 'fps', { fps: Math.round(fpsEma), volScale: +volScale.toFixed(2), tier: tierName }); }, 10000);
  return api;
}
