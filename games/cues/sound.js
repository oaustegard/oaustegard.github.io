// The sounds of a stroke, synthesized. Nothing plays until the first press on the page.
// Solid balls do not ring at a pitch anyone can hear: what reaches the ear is one short knock. So each sound is the
// push of the contact itself (shorter means brighter) and a body whose tones die out within a few thousandths of a second.
const P = 2 * Math.PI, TAKES = 4, VOICES = 16;
// push: contact time in s; body: [Hz, level, decay in s]; air: [level, decay in s, low-pass in Hz] of the noise around it
const KINDS = {
  ball: { len: 0.05, push: [0.00034, 1.0], body: [[780, 0.42, 0.0030], [1240, 0.50, 0.0022], [1870, 0.34, 0.0014], [260, 0.16, 0.006]], air: [0.20, 0.005, 1800] },
  cue: { len: 0.07, push: [0.0011, 0.8], body: [[380, 0.50, 0.0060], [640, 0.45, 0.0038], [170, 0.28, 0.009]], air: [0.28, 0.006, 1100] },
  miscue: { len: 0.10, push: [0.0009, 0.4], body: [[420, 0.35, 0.006], [700, 0.25, 0.004]], air: [1.0, 0.020, 1900] },
  cushion: { len: 0.20, push: [0.0060, 0.5], body: [[92, 0.80, 0.030], [205, 0.45, 0.016], [330, 0.18, 0.009]], air: [0.40, 0.020, 420] },
  pocket: { len: 0.45, push: [0.0030, 0.5], body: [[125, 0.70, 0.030], [270, 0.50, 0.016], [430, 0.22, 0.009]], air: [0.70, 0.030, 600], again: [[0.105, 0.42], [0.180, 0.20]] },
};
// One take of a sound as samples, peak 1. `vary` shifts the tones a little, so that no two knocks are the same.
export function knock(kind, rate, rand = Math.random) {
  const K = KINDS[kind], n = Math.round(K.len * rate), one = new Float32Array(n), [T, push] = K.push, vary = () => 1 + 0.05 * (rand() * 2 - 1), tones = K.body.map(([f, a, d]) => [f * vary(), a * vary(), d]), [air, fade, cut] = K.air, k = 1 - Math.exp(-P * cut / rate); let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate, rise = 1 - Math.exp(-t / (T * 0.35)); a += k * (rand() * 2 - 1 - a); b += k * (a - b);
    one[i] = (t < T ? push * Math.sin(P * t / T) : 0) + rise * (tones.reduce((s, [f, l, d]) => s + l * Math.sin(P * f * t) * Math.exp(-t / d), 0) + air * b * Math.sqrt(rate / cut) * 0.5 * Math.exp(-t / fade));
  }
  const out = one.slice(); for (const [at, l] of K.again ?? []) for (let i = Math.round(at * rate), j = 0; i < n; i++, j++) out[i] += l * one[j];
  let top = 0; for (const v of out) top = Math.max(top, Math.abs(v)); const tail = Math.round(0.01 * rate); for (let i = 0; i < n; i++) out[i] *= Math.min(1, (n - i) / tail) / top; return out;
}

export class Sound {
  on = true;
  wake() {
    if (!this.on) return; try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch { /* only Safari has it */ }
    if (!this.ac) { const AC = window.AudioContext ?? window.webkitAudioContext; if (!AC) return; this.ac = new AC(); this.out = this.ac.createDynamicsCompressor(); this.out.threshold.value = -9; this.out.ratio.value = 8; this.out.attack.value = 0.001; this.out.release.value = 0.08; this.out.connect(this.ac.destination); this.#make(); }
    if (this.ac.state !== "running") this.ac.resume().catch(() => {});
  }
  #make() { const r = this.ac.sampleRate; this.b = {}; for (const k in KINDS) this.b[k] = Array.from({ length: TAKES }, () => { const d = knock(k, r), b = this.ac.createBuffer(1, d.length, r); b.getChannelData(0).set(d); return b; });
    // A fixed set of voices, used in turn: a filter and a gain made for every knock would stay in the audio graph long after it.
    this.voices = Array.from({ length: VOICES }, () => { const f = this.ac.createBiquadFilter(), g = this.ac.createGain(); f.type = "lowpass"; f.Q.value = 0.5; f.connect(g).connect(this.out); return { f, g, until: 0 }; });
  }
  // v: loudness, 0 to 1. Softer is duller too, as the contact lasts longer. wait: seconds from now.
  play(kind, v = 1, rate = 1, wait = 0) {
    if (!this.on || this.ac?.state !== "running" || !(v >= 0.004)) return; const { ac } = this, s = ac.createBufferSource(), l = Math.min(1, v), at = ac.currentTime + wait, q = this.voices.reduce((a, b) => (b.until < a.until ? b : a));
    s.buffer = this.b[kind][Math.random() * TAKES | 0]; s.playbackRate.value = rate * (0.97 + Math.random() * 0.06); q.f.frequency.value = 900 + 4600 * l; q.g.gain.value = 0.8 * l; q.until = at + s.buffer.duration / s.playbackRate.value; s.connect(q.f); s.onended = () => s.disconnect(); s.start(at);
  }
  // the sounds of one event of a stroke; bigger balls knock lower
  event(e, T, wait = 0) { try { this.#event(e, T, wait); } catch (err) { window.relay?.error("sound", { message: err.message, event: JSON.stringify(e) }); } }   // a sound that fails must not stop the game
  #event(e, T, wait) {
    if (e.hit) this.play("ball", 0.9 * (e.v / 4) ** 0.7, 0.02625 / T.R * 0.5 + 0.5, wait); else if (e.wall !== undefined) this.play("cushion", 0.75 * (e.v / 4) ** 0.8, 1, wait); else if (e.drop !== undefined) this.play("pocket", 0.6, 1, wait); else if (e.off !== undefined) this.play("cushion", 0.9, 0.7, wait);
  }
}
