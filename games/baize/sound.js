// Clicks, cushions and pockets, synthesized. Nothing plays until the first press on the page.
export class Sound {
  on = true;
  wake() {
    if (!this.on) return; try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch { /* only Safari has it */ }
    if (!this.ac) { const AC = window.AudioContext ?? window.webkitAudioContext; if (!AC) return; this.ac = new AC(); this.out = this.ac.createGain(); this.out.gain.value = 0.6; this.out.connect(this.ac.destination); this.#make(); }
    if (this.ac.state !== "running") this.ac.resume().catch(() => {});
  }
  #make() {
    const r = this.ac.sampleRate, tone = (len, fn) => { const b = this.ac.createBuffer(1, r * len | 0, r), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = fn(i / r); return b; }, S = Math.sin, E = Math.exp, P = 2 * Math.PI, n = () => Math.random() * 2 - 1;
    this.b = { ball: tone(0.09, t => (S(P * 2650 * t) * 0.6 + S(P * 4180 * t) * 0.42 + S(P * 6900 * t) * 0.22) * E(-t * 210) + n() * 0.55 * E(-t * 1500)), cushion: tone(0.2, t => S(P * (118 - 60 * t) * t) * E(-t * 34) * 0.9 + n() * 0.10 * E(-t * 90)),
      pocket: tone(0.5, t => (n() * 0.35 + S(P * 190 * t) * 0.5) * (E(-t * 26) + 0.55 * E(-Math.abs(t - 0.12) * 60) + 0.3 * E(-Math.abs(t - 0.21) * 60))), cue: tone(0.06, t => S(P * 1050 * t) * E(-t * 120) * 0.8 + n() * 0.3 * E(-t * 700)), miscue: tone(0.12, t => S(P * 620 * t) * E(-t * 60) * 0.5 + n() * 0.5 * E(-t * 200)) };
  }
  play(kind, v = 1, rate = 1) { if (!this.on || this.ac?.state !== "running" || v < 0.004) return; const s = this.ac.createBufferSource(), g = this.ac.createGain(); s.buffer = this.b[kind]; s.playbackRate.value = rate * (0.97 + Math.random() * 0.06); g.gain.value = Math.min(1, v); s.connect(g).connect(this.out); s.start(); }
  // the sounds of one event of a stroke
  event(e, T) {
    if (e.hit) this.play("ball", 0.05 + 0.3 * e.v ** 1.1 * 0.8, T.id === "snooker" ? 1.06 : T.id === "carom" ? 0.9 : 1); else if (e.wall !== undefined) this.play("cushion", 0.03 + 0.22 * e.v); else if (e.drop !== undefined) this.play("pocket", 0.55); else if (e.off !== undefined) this.play("cushion", 0.9, 0.6);
  }
}
