import { h, render } from 'preact';
import { useState, useEffect, useRef, useCallback } from 'preact/hooks';
import htm from 'htm';
import { createStrikk } from './app.js';
import { PATTERNS } from './patterns.js';

const html = htm.bind(h);
const relay = window.relay;
const q = new URLSearchParams(location.search);
const small = matchMedia('(max-width: 640px), (pointer: coarse)').matches;
const W = Math.max(16, Math.min(96, +(q.get('w') || (small ? 40 : 64))));
const H = Math.max(16, Math.min(110, +(q.get('h') || (small ? 52 : 76))));

// ---------------------------------------------------------------- sound
// The machine's voice: a tick per stitch, a clack when the carriage turns, and a held chord
// when the piece comes off the needles. Made in Web Audio, started by the Sound switch.
const sound = {
  ctx: null, out: null, noise: null, last: 0,
  start() {
    if (this.ctx) return this.ctx.resume();
    const c = this.ctx = new AudioContext();
    this.out = c.createGain(); this.out.gain.value = 0.5;
    const comp = c.createDynamicsCompressor(); this.out.connect(comp).connect(c.destination);
    const len = c.sampleRate * 0.5, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = b;
  },
  stop() { if (this.ctx) this.ctx.suspend(); },
  burst(freq, qv, dur, gain, when = 0) {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const t = c.currentTime + when, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.playbackRate.value = 0.7 + Math.random() * 0.6;
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = qv;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f).connect(g).connect(this.out); s.start(t, Math.random() * 0.3, dur + 0.02);
  },
  stitch(n) {
    const c = this.ctx; if (!c) return;
    if (c.currentTime - this.last < 0.028) return;   // at most ~35 ticks a second
    this.last = c.currentTime;
    this.burst(2600 + Math.random() * 1400, 6, 0.03, 0.22 * Math.min(1, 0.5 + n * 0.2));
  },
  row() { this.burst(420, 2.5, 0.12, 0.6); this.burst(1500, 4, 0.05, 0.3, 0.035); },
  done() {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    [220, 277.18, 329.63, 440].forEach((f, k) => {
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + k * 0.09;
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0008, t + 2.6);
      o.connect(g).connect(this.out); o.start(t); o.stop(t + 2.7);
    });
  },
};

// ---------------------------------------------------------------- chart (the pattern, editable)
function Chart({ cells, colours, brush, onPaint }) {
  const ref = useRef(null);
  useEffect(() => {
    const x = ref.current.getContext('2d');
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { x.fillStyle = colours[cells[j * W + i] | 0]; x.fillRect(i, H - 1 - j, 1, 1); }
  }, [cells, colours]);
  const paint = (e) => {
    if (!(e.buttons & 1) && e.type !== 'pointerdown') return;
    const r = ref.current.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left) / r.width * W), j = H - 1 - Math.floor((e.clientY - r.top) / r.height * H);
    if (i >= 0 && i < W && j >= 0 && j < H) onPaint(i, j, brush);
  };
  return html`<canvas ref=${ref} class="chart" width=${W} height=${H} style=${{ aspectRatio: `${W} / ${H * 0.76}` }}
    aria-label="Pattern chart: drag to paint stitches"
    onPointerDown=${(e) => { e.currentTarget.setPointerCapture(e.pointerId); paint(e); }} onPointerMove=${paint}></canvas>`;
}

function App({ strikk }) {
  const [pid, setPid] = useState(q.get('pattern') || 'selbu');
  const [text, setText] = useState(q.get('text') || 'Strikk');
  const [colours, setColours] = useState(() => (PATTERNS.find(p => p.id === pid) || PATTERNS[0]).colours.slice());
  const [cells, setCells] = useState(null);
  const [brush, setBrush] = useState(1);
  const [speed, setSpeed] = useState(+(q.get('speed') || 90));
  const [blur, setBlur] = useState(3);
  const [playing, setPlaying] = useState(true);
  const [audio, setAudio] = useState(false);
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState(false);

  // Pattern choice or text changes the chart; the cloth takes the chart's colours at once.
  useEffect(() => {
    const p = PATTERNS.find(x => x.id === pid) || PATTERNS[0];
    setCells(p.make(W, H, text)); setColours(p.colours.slice());
    relay.log('pattern', { id: p.id, W, H });
  }, [pid, text]);
  useEffect(() => { if (cells) strikk.setPattern(cells); }, [cells]);
  useEffect(() => { colours.forEach((c, i) => strikk.setPalette(i, c)); }, [colours]);
  useEffect(() => { strikk.state.speed = speed; }, [speed]);
  useEffect(() => { strikk.uBokeh.value = blur; }, [blur]);
  useEffect(() => { strikk.state.playing = playing; }, [playing]);
  useEffect(() => {
    const s = strikk.state;
    s.onStitch = (n) => sound.stitch(n);
    s.onRow = (r) => { sound.row(); setProgress(r / H); };
    s.onDone = () => { sound.done(); setDone(true); setProgress(1); relay.log('piece finished', { stitches: W * H }); };
  }, []);

  const again = useCallback(() => { strikk.reset(); setDone(false); setProgress(0); setPlaying(true); relay.log('knit again'); }, []);
  const onPaint = useCallback((i, j, c) => setCells((old) => { if (old[j * W + i] === c) return old; const n = old.slice(); n[j * W + i] = c; return n; }), []);
  const toggleAudio = (on) => { setAudio(on); if (on) sound.start(); else sound.stop(); relay.log('sound', { on }); };

  return html`
    <details class="panel" open=${!small}>
      <summary>Pattern and machine</summary>
      <div class="body">
        <progress value=${progress} max="1" aria-label="Rows knitted"></progress>
        <select aria-label="Pattern" value=${pid} onChange=${(e) => setPid(e.currentTarget.value)}>
          ${PATTERNS.map(p => html`<option value=${p.id}>${p.name}</option>`)}
        </select>
        ${pid === 'words' && html`<input type="text" aria-label="Words to knit" maxlength="40" value=${text} onChange=${(e) => setText(e.currentTarget.value)} placeholder="Type, then press Enter" />`}
        ${cells && html`<${Chart} cells=${cells} colours=${colours} brush=${brush} onPaint=${onPaint} />`}
        <div class="swatches" role="radiogroup" aria-label="Yarn to paint with">
          ${colours.map((c, i) => html`<label class=${brush === i ? 'on' : ''} style=${{ background: c }} title="Yarn ${i + 1}">
            <input type="radio" name="yarn" checked=${brush === i} onChange=${() => setBrush(i)} aria-label="Paint with yarn ${i + 1}" />
            <input type="color" value=${c} aria-label="Colour of yarn ${i + 1}" onInput=${(e) => setColours(cs => cs.map((x, k) => k === i ? e.currentTarget.value : x))} />
          </label>`)}
        </div>
        <p class="hint">Paint on the chart with the selected yarn. The small square in a swatch changes its colour.</p>
        <label class="row">Speed <input type="range" min="8" max="600" step="1" value=${speed} onInput=${(e) => setSpeed(+e.currentTarget.value)} /></label>
        <label class="row">Blur <input type="range" min="0" max="8" step="0.1" value=${blur} onInput=${(e) => setBlur(+e.currentTarget.value)} /></label>
        <label class="check"><input type="checkbox" checked=${audio} onChange=${(e) => toggleAudio(e.currentTarget.checked)} /> Sound</label>
        <div class="buttons">
          <button onClick=${() => setPlaying(p => !p)} disabled=${done}>${playing ? 'Pause' : 'Resume'}</button>
          <button class="primary" onClick=${again}>Knit again</button>
        </div>
      </div>
    </details>`;
}

const fail = (msg, err) => {
  document.getElementById('fail').hidden = false;
  if (msg) document.getElementById('failmsg').textContent = msg;
  relay.error('boot failed', { error: String(err && (err.stack || err)) });
};

(async () => {
  if (!navigator.gpu) return fail(null, 'navigator.gpu missing');
  try {
    relay.log('boot', { W, H, small, dpr: devicePixelRatio });
    const strikk = await createStrikk({
      canvas: document.getElementById('stage'), W, H,
      segs: small ? 16 : 22, sides: small ? 6 : 8, dprCap: small ? 2 : 2, post: q.get('post') !== '0',
      log: (m, a) => relay.log(m, a),
    });
    window.__strikk = strikk;
    strikk.renderer.backend.device.lost.then((i) => relay.error('device lost', { reason: i.reason, message: i.message }));
    render(html`<${App} strikk=${strikk} />`, document.getElementById('ui'));
    // Report the frame rate once it has settled, so a slow device shows up in the logs.
    setTimeout(() => { const f0 = strikk.state.frames, t0 = performance.now(); setTimeout(() => relay.log('fps', { fps: Math.round((strikk.state.frames - f0) / ((performance.now() - t0) / 1000)) }), 4000); }, 3000);
  } catch (e) {
    console.error(e);
    fail(e && e.message === 'no-webgpu' ? null : 'Strikk could not start its WebGPU renderer on this device: ' + (e && e.message || e), e);
  }
})();
