// Eruption: the page around the canvas. Starts the simulation, draws the control bar (Preact),
// makes the sound (Web Audio) and reports what happened through the relay.
import { h, render } from 'preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import htm from 'htm';

const html = htm.bind(h);
const relay = window.relay;
const query = new URLSearchParams(location.search);
const canvas = document.getElementById('stage');

function log(level, msg, attrs) {
  const fn = level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'log';
  console[fn]('[eruption] ' + msg, attrs ? JSON.stringify(attrs) : '');
  relay[fn](msg, attrs);
}

function fail(reason, detail) {
  document.getElementById('fail').hidden = false;
  if (reason !== 'no-webgpu') {
    document.getElementById('failmsg').textContent = 'Eruption started but could not finish setting up its simulation on this device (' + detail + '). It needs WebGPU with compute shaders and float textures.';
  }
  document.getElementById('ui').hidden = true;
  document.querySelector('header').hidden = true;
  log('error', 'cannot run: ' + reason, { detail });
}

// ---------------------------------------------------------------- sound
// Everything is synthesized: a rumble and a roar that follow the eruption, a thump for each burst and
// thunder for each bolt, delayed by its distance.
class Sound {
  constructor() { this.ctx = null; this.on = false; }
  _noise(seconds, brown) {
    const c = this.ctx, n = Math.floor(c.sampleRate * seconds), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return buf;
  }
  _loop(buf) { const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; }
  enable() {
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return false;
      const c = this.ctx = new C();
      this.white = this._noise(3, false); this.brown = this._noise(4, true);
      this.master = c.createGain(); this.master.gain.value = 0;
      const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5;
      this.master.connect(comp).connect(c.destination);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 95;
      this.rumble = c.createGain(); this.rumble.gain.value = 0.3;
      this._loop(this.brown).connect(lp).connect(this.rumble).connect(this.master);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 340; bp.Q.value = 0.5;
      this.roar = c.createGain(); this.roar.gain.value = 0.03;
      this._loop(this.white).connect(bp).connect(this.roar).connect(this.master);
    }
    // iOS mutes Web Audio when the ring switch is on silent unless the page declares itself as playback.
    // Safari has an API for that; elsewhere on iOS a silent looping <audio> element has the same effect.
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* not supported */ }
    if (!this.keep) {
      const n = 8000, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
      b.set([82, 73, 70, 70], 0); v.setUint32(4, 36 + n, true); b.set([87, 65, 86, 69, 102, 109, 116, 32], 8);
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
      v.setUint16(32, 1, true); v.setUint16(34, 8, true); b.set([100, 97, 116, 97], 36); v.setUint32(40, n, true); b.fill(128, 44);
      this.keep = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' })));
      this.keep.loop = true; this.keep.setAttribute('playsinline', '');
    }
    this.keep.play().catch(e => log('warn', 'silent audio element did not play', { error: String(e) }));
    this.ctx.resume().then(() => log('info', 'audio context', { state: this.ctx.state, rate: this.ctx.sampleRate, session: navigator.audioSession ? navigator.audioSession.type : 'none' }),
      e => log('warn', 'audio context did not resume', { error: String(e) }));
    this.on = true;
    this.master.gain.setTargetAtTime(0.9, this.ctx.currentTime, 0.4);
    return true;
  }
  disable() { if (this.ctx) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15); if (this.keep) this.keep.pause(); this.on = false; }
  follow(intensity) {
    if (!this.on) return;
    const t = this.ctx.currentTime;
    this.rumble.gain.setTargetAtTime(0.22 + 0.5 * intensity, t, 0.4);
    this.roar.gain.setTargetAtTime(0.012 + 0.11 * intensity * intensity, t, 0.25);
  }
  // Thunder is a roll, not a hit: several soft-edged bursts of low noise from along the bolt arrive one
  // after another and blur together. Only a near bolt adds a short crack at the start.
  thunder(amp, distance) {
    if (!this.on) return;
    const c = this.ctx, t0 = c.currentTime + 0.15 + distance * 0.11;
    const loud = Math.min(1, 0.4 + 0.5 * amp) / (1 + distance * 0.06);
    const claps = 4 + Math.floor(Math.random() * 3);
    for (let k = 0; k < claps; k++) {
      const t = t0 + k * (0.16 + Math.random() * 0.3), len = 2.2 + Math.random() * 2.2;
      const s = c.createBufferSource(); s.buffer = this.brown; s.playbackRate.value = 0.6 + Math.random() * 0.5;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.2;
      lp.frequency.setValueAtTime(420 - k * 40, t); lp.frequency.exponentialRampToValueAtTime(70, t + len);
      const g = c.createGain(), a = loud * (k === 0 ? 1 : 0.75 - k * 0.08);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(a, t + 0.09 + k * 0.03);
      g.gain.exponentialRampToValueAtTime(a * 0.4, t + len * 0.35); g.gain.exponentialRampToValueAtTime(0.0006, t + len);
      s.connect(lp).connect(g).connect(this.master);
      s.start(t, Math.random() * 2); s.stop(t + len + 0.1);
    }
    if (distance < 7.5) {
      const s = c.createBufferSource(); s.buffer = this.white;
      const bp = c.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = 1400; bp.Q.value = 0.2;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(loud * 0.28, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0006, t0 + 0.28);
      s.connect(bp).connect(g).connect(this.master); s.start(t0, Math.random() * 2); s.stop(t0 + 0.3);
    }
  }
  thump() {
    if (!this.on) return;
    const c = this.ctx, t = c.currentTime + 0.05;
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(62, t); o.frequency.exponentialRampToValueAtTime(24, t + 0.7);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 1.2);
    const s = c.createBufferSource(); s.buffer = this.brown;
    const g2 = c.createGain(); g2.gain.setValueAtTime(0.0001, t); g2.gain.exponentialRampToValueAtTime(0.8, t + 0.03); g2.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
    s.connect(g2).connect(this.master); s.start(t, Math.random() * 2); s.stop(t + 1.9);
  }
}
const sound = new Sound();

// ---------------------------------------------------------------- controls
const QUALITY = [['', 'Automatic'], ['low', 'Low'], ['phone', 'Medium'], ['mid', 'High'], ['high', 'Very high'], ['ultra', 'Ultra']];
const STATUS = { compile: 'Compiling shaders', warm: 'Waking the mountain', run: '', lost: 'The GPU device was lost. Reload to start again.' };

function App({ bus }) {
  const [status, setStatus] = useState('compile');
  const [api, setApi] = useState(null);
  const [stats, setStats] = useState(null);
  const [level, setLevel] = useState(1);
  const [snd, setSnd] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const apiRef = useRef(null);
  useEffect(() => { bus.status = setStatus; bus.stats = setStats; bus.api = a => { apiRef.current = a; setApi(a); }; bus.ready(); }, []);
  useEffect(() => { document.body.classList.toggle('quiet', quiet); }, [quiet]);
  useEffect(() => { if (status === 'run') document.getElementById('still').classList.add('gone'); }, [status]);
  useEffect(() => {
    const key = e => {
      if (e.target.closest && e.target.closest('input, select, button, summary')) return;
      if (e.key === ' ') { e.preventDefault(); erupt(); }
      if (e.key === 'h' || e.key === 'H') setQuiet(v => !v);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  const erupt = () => { const a = apiRef.current; if (a) { a.erupt(); sound.thump(); } };
  bus.erupt = erupt;
  bus.wake = () => setQuiet(false);
  const toggleSound = () => {
    if (snd) { sound.disable(); setSnd(false); } else if (sound.enable()) { setSnd(true); log('info', 'sound on'); }
  };
  const pickQuality = e => { const u = new URL(location.href); if (e.target.value) u.searchParams.set('q', e.target.value); else u.searchParams.delete('q'); location.href = u.href; };
  const tierLabel = api ? (QUALITY.find(([k]) => k === api.tierName) || ['', api.tierName])[1] : '';
  return html`
    <div class=${'veil' + (status === 'run' ? ' gone' : '')} aria-live="polite"><div>${STATUS[status] || ''}</div></div>
    ${api && html`<div class="bar" role="group" aria-label="Eruption controls">
      <button class="primary" onClick=${erupt}>Erupt</button>
      <label><span class="lbl">Strength</span>
        <input type="range" min="0.25" max="1.6" step="0.01" value=${level} aria-label="Strength of the eruption"
          onInput=${e => { const v = +e.target.value; setLevel(v); api.setIntensity(v); }} /></label>
      <button aria-pressed=${snd} onClick=${toggleSound}>Sound</button>
      <details class="more">
        <summary aria-label="More settings">⋯</summary>
        <div class="sheet">
          <label>Quality
            <select onChange=${pickQuality} value=${query.get('q') || ''}>${QUALITY.map(([k, n]) => html`<option value=${k}>${n}</option>`)}</select></label>
          <p>${tierLabel} detail: ${api.sim.grid.join(' × ')} cells of air, ${api.tier.lavaN}² of lava, ${api.tier.bombs.toLocaleString()} lava bombs.${stats ? ` ${Math.round(stats.fps)} frames a second.` : ''}</p>
          <button onClick=${() => setQuiet(true)}>Hide the controls</button>
          <p>Space erupts. H hides or shows the controls; so does a double tap.</p>
        </div>
      </details>
    </div>`}`;
}

// ---------------------------------------------------------------- start
const bus = { ready: () => {} };
const uiReady = new Promise(r => { bus.ready = r; });
render(html`<${App} bus=${bus} />`, document.getElementById('ui'));

async function main() {
  await uiReady;
  if (!navigator.gpu) return fail('no-webgpu', 'navigator.gpu is missing');
  let api;
  try {
    const { start } = await import('./app.js');
    api = await start({ canvas, log, query, onStatus: s => bus.status(s), onStats: s => { bus.stats(s); sound.follow(s.intensity); } });
  } catch (e) {
    const msg = String(e && e.message || e);
    return fail(msg === 'no-webgpu' || /adapter|WebGPU is not|not supported/i.test(msg) ? 'no-webgpu' : 'setup', msg.slice(0, 160));
  }
  window.eruption = api;
  bus.api(api);
  api.onBolt = b => sound.thunder(b.amp, Math.hypot(b.pos[0] - api.camera.position.x, b.pos[1] - api.camera.position.y, b.pos[2] - api.camera.position.z));

  // a tap that is not a drag sets off a burst; a double tap brings hidden controls back
  let down = null, lastTap = 0;
  canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', e => {
    if (!down) return;
    const still = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 7 && performance.now() - down.t < 320;
    down = null;
    if (!still) return;
    const now = performance.now();
    if (now - lastTap < 350) bus.wake(); else bus.erupt();
    lastTap = now;
  });
  // an audio context that was running when the page went to the background can come back silent
  document.addEventListener('visibilitychange', () => { if (!document.hidden && sound.on && sound.ctx) sound.ctx.resume(); });
  // the title steps back after a while
  setTimeout(() => { document.querySelector('header').style.opacity = 0.0; }, 14000);
}
main();
