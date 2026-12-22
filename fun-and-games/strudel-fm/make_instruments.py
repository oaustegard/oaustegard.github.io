#!/usr/bin/env python3
"""Synthesizes the Strudel FM instruments and rooms: every .flac here, and strudel.json, which maps notes to them.

    node tree_partials.mjs > tree-partials.json
    python3 make_instruments.py            # needs numpy and soundfile; about 5 s

Struck and plucked sounds are sums of damped modes. Pads use the PADsynth method (Nasca Octavian Paul):
each harmonic is smeared over a few cents in the spectrum, which sounds like many players at once.
"""
import json, pathlib, numpy as np, soundfile as sf
HERE = pathlib.Path(__file__).parent
TAU = 2 * np.pi
rng = np.random.default_rng(2026)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
NAMES = "c cs d ds e f fs g gs a as b".split()
name = lambda m: f"{NAMES[m % 12]}{m // 12 - 1}"
bank = {}

def fade(x, sr, head=.0008, tail=.08):
    n, t = max(2, int(head * sr)), int(tail * sr); w = np.ones(len(x)); w[:n] = np.linspace(0, 1, n); w[-t:] *= .5 + .5 * np.cos(np.linspace(0, np.pi, t))
    return x * (w[:, None] if x.ndim == 2 else w)

def loud(x, sr, level):
    """Scale so the loudest 300 ms has the given RMS: notes across an instrument then sit at one level."""
    p = (x ** 2).mean(1) if x.ndim == 2 else x ** 2; n = min(len(p), int(.3 * sr)); c = np.concatenate([[0], np.cumsum(p)])
    return x * level / np.sqrt((c[n:] - c[:-n]).max() / n)

def save(sound, x, sr, note=None):
    pk = np.abs(x).max()
    if pk > .97: x = x * .97 / pk
    f = f"{sound}{'_' + name(note) if note is not None else ''}.flac"; sf.write(HERE / f, x, sr, subtype="PCM_16")
    if note is None: bank[sound] = [f]
    else: bank.setdefault(sound, {})[name(note).replace("s", "#")] = [f]

def modes(t, parts):
    """Sum of [Hz, strength, decay time, phase]."""
    y = np.zeros_like(t)
    for f, a, tau, ph in parts: y += a * np.exp(-t / tau) * np.sin(TAU * f * t + ph)
    return y

def onepole(x, fc, sr):
    from numpy.fft import rfft, irfft, rfftfreq
    n = len(x); return irfft(rfft(x, 2 * n) / (1 + 1j * rfftfreq(2 * n, 1 / sr) / fc), 2 * n)[:n]

# ------------------------------------------------------------------ struck and plucked
def tree():
    """The branches of Eigentree 2026, plucked at the tip. One branch per ear, from opposite sides of the trunk."""
    sr = 32000; P = json.loads((HERE / "tree-partials.json").read_text())
    for m in (53, 57, 60, 64, 67, 70, 74, 77, 82):
        f0 = hz(m); dur = float(np.clip(5.2 * (175 / f0) ** .4, 2.6, 5)); t = np.arange(int(sr * dur)) / sr; ears = []
        for part in P[str(m)]:
            y = modes(t, [(f, a, dur / 5.6 * (f0 / f) ** .85, 0) for f, a in part])
            tick = onepole(rng.standard_normal(len(t)), 5000, sr) * np.exp(-t * 300); ears.append(y + .10 * tick)
        save("fm_tree", loud(fade(np.stack(ears, 1), sr), sr, .16), sr, m)

def epiano():
    """Tine electric piano: a tone bar and a tine beside a magnetic pickup, whose curved field makes the bark."""
    sr = 32000
    for m in range(40, 85, 5):
        f0 = hz(m); dur = float(np.clip(4.4 * (130 / f0) ** .3, 2.2, 4.4)); t = np.arange(int(sr * dur)) / sr; ears = []
        for side in (-1, 1):
            det = 2 ** (side * .9 / 1200)
            bar = .62 * np.exp(-t / (dur * .11)) + .38 * np.exp(-t / (dur * .42))
            x = bar * np.sin(TAU * f0 * det * t) + .035 * np.exp(-t / .10) * np.sin(TAU * f0 * 6.27 * t) * (f0 * 6.27 < 7000)
            off, w = .30 + .03 * side, 1.45                                          # where the tine rests in the pickup's field
            y = np.gradient(1 / (1 + ((x + off) / w) ** 2)) * sr / (TAU * f0)
            thump = onepole(rng.standard_normal(len(t)), 500, sr) * np.exp(-t * 70); ears.append(y + .12 * thump)
        save("fm_ep", loud(fade(np.stack(ears, 1), sr), sr, .16), sr, m)

def vibes():
    """Vibraphone: bar modes tuned 1 : 4 : 10, struck with a soft mallet."""
    sr = 32000
    for m in range(53, 89, 5):
        f0 = hz(m); dur = float(np.clip(4.6 * (220 / f0) ** .35, 2.4, 4.6)); t = np.arange(int(sr * dur)) / sr; ears = []
        for side in (-1, 1):
            p = [(f0 * 2 ** (side * .7 / 1200), 1, dur / 4.5, 0), (f0 * 3.98, .17, dur / 11, .3 * side), (f0 * 9.9, .05, dur / 34, 1 * side)]
            y = modes(t, [q for q in p if q[0] < 14000]); mallet = onepole(rng.standard_normal(len(t)), 1400, sr) * np.exp(-t * 160); ears.append(y + .10 * mallet)
        save("fm_vibes", loud(fade(np.stack(ears, 1), sr), sr, .16), sr, m)

def bass():
    """Plucked bass string: 40 slightly stretched harmonics, seen by a pickup, each dying faster than the one below."""
    sr = 22050
    for m in range(28, 57, 4):
        f0 = hz(m); dur = float(np.clip(2.6 * (55 / f0) ** .3, 1.6, 2.8)); t = np.arange(int(sr * dur)) / sr; parts = []
        for n in range(1, 41):
            f = n * f0 * np.sqrt(1 + 1.2e-4 * n * n)
            if f > 5200: break
            a = np.sin(np.pi * n * .19) / n * abs(np.sin(np.pi * n * .29)) * np.exp(-f / 2600); parts.append((f, a, dur / 3.4 / (1 + .32 * (n - 1)), 0))
        y = modes(t, parts); y += .45 * abs(parts[0][1]) * np.exp(-t / (dur / 3)) * np.sin(TAU * f0 * t)
        finger = onepole(rng.standard_normal(len(t)), 700, sr) * np.exp(-t * 90); y = y / np.abs(y).max() + .16 * finger
        save("fm_bass", loud(fade(np.tanh(1.3 * y), sr, .002), sr, .24), sr, m)

def organ():
    """Drawbar organ, 8-foot registration with second-harmonic percussion, through a slow rotor."""
    sr = 32000
    for m in range(36, 85, 6):
        f0 = hz(m); dur = 3.2; t = np.arange(int(sr * dur)) / sr; ears = []
        for side in (-1, 1):
            y = np.zeros_like(t)
            for r, a in ((.5, .34), (1, 1), (1.4983, .30), (2, .55), (2.9966, .22), (4, .16), (6, .06), (8, .05)):
                f = f0 * r
                if 30 < f < 11000: y += a * np.sin(TAU * f * t + side * (.35 + .05 * r) * np.sin(TAU * .9 * t + r) + rng.uniform(0, TAU))
            y *= 1 + .07 * side * np.sin(TAU * .9 * t); y += .8 * np.exp(-t / .11) * np.sin(TAU * f0 * 2 * t) + .35 * np.exp(-t / .07) * np.sin(TAU * f0 * 3 * t)
            click = rng.standard_normal(len(t)) * np.exp(-t * 700); ears.append(y + .25 * onepole(click, 4000, sr))
        save("fm_organ", loud(fade(np.stack(ears, 1), sr, .002), sr, .16), sr, m)

# ------------------------------------------------------------------ pads
def padsynth(f0, amp, cents, sr, n):
    spec = np.zeros(n // 2 + 1); fr = np.arange(n // 2 + 1) * sr / n
    for h in range(1, int(sr * .46 / f0) + 1):
        f = h * f0; w = max(1.2 * sr / n, f * (2 ** (cents * h ** -.15 / 1200) - 1)); lo, hi = np.searchsorted(fr, [f - 5 * w, f + 5 * w])
        spec[lo:hi] += amp(h, f) * np.exp(-((fr[lo:hi] - f) / w) ** 2) / np.sqrt(w)
    return np.stack([np.fft.irfft(spec * np.exp(1j * rng.uniform(0, TAU, len(spec)))) for _ in range(2)], 1)

peak = lambda f, c, w, g: g * np.exp(-(np.log2(f / c) / w) ** 2)
def pads():
    sr, n = 22050, 2 ** 17
    strings = lambda h, f: h ** -1.05 * (.35 + peak(f, 330, .7, .9) + peak(f, 760, .5, .7) + peak(f, 1500, .6, .8) + peak(f, 2900, .5, .7)) * np.exp(-f / 5200)
    choir = lambda h, f: h ** -.75 * (.10 + peak(f, 380, .55, .55) + peak(f, 780, .32, .55) + peak(f, 1150, .25, .45) + peak(f, 2750, .22, .26) + peak(f, 3400, .2, .14)) * np.exp(-f / 7000)
    for sound, amp, cents, rise in (("fm_strings", strings, 26, .10), ("fm_choir", choir, 34, .22)):
        for m in range(43, 80, 6):
            y = padsynth(hz(m), amp, cents, sr, n); t = np.arange(n) / sr
            y *= (1 - np.exp(-t / rise * 2.2))[:, None]; save(sound, loud(fade(y, sr, .01, 1.0), sr, .13), sr, m)

# ------------------------------------------------------------------ textures
def textures():
    sr = 22050; n = sr * 9; t = np.arange(n) / sr; v = np.zeros((n, 2))          # a worn record
    for _ in range(170):
        i = rng.integers(0, n - 400); a = rng.pareto(2.2) * .05; k = np.arange(300); c = a * np.exp(-k / rng.uniform(3, 14)) * np.sin(TAU * k * rng.uniform(.04, .2)); p = rng.uniform(.25, .75); v[i:i + 300] += np.stack([c * (1 - p), c * p], 1) * 2
    hiss = np.stack([onepole(rng.standard_normal(n), 3500, sr) for _ in range(2)], 1); rumble = np.stack([onepole(onepole(rng.standard_normal(n), 60, sr), 60, sr)] * 2, 1)
    save("fm_vinyl", fade(np.clip(v, -.7, .7) + .016 * hiss + .12 * rumble * (1 + .4 * np.sin(TAU * .555 * t))[:, None], sr, .3, .3), sr)
    n = sr * 12; t = np.arange(n) / sr; r = np.zeros((n, 2))                     # rain on leaves
    for c in range(2):
        w = rng.standard_normal(n); r[:, c] = (onepole(w, 2600, sr) - onepole(w, 350, sr)) * .10 * (1 + .25 * onepole(rng.standard_normal(n), .4, sr) * 120)
    for _ in range(2600):
        i = rng.integers(0, n - 700); f = np.exp(rng.uniform(np.log(700), np.log(5200))); k = np.arange(600); c = min(.35, rng.pareto(2.4) * .035) * np.exp(-k / rng.uniform(20, 110)) * np.sin(TAU * f / sr * k * (1 + k * 1.5e-4)); p = rng.uniform(0, 1); r[i:i + 600] += np.stack([c * np.cos(p * np.pi / 2), c * np.sin(p * np.pi / 2)], 1)
    save("fm_rain", loud(fade(r, sr, .4, .4), sr, .07), sr)

# ------------------------------------------------------------------ rooms (impulse responses)
def room(sound, rt, dur, predelay, dark, low, early, sr=32000):
    """Noise in eight bands with their own decay times, so the top dies first as it does in air; a few early reflections."""
    n = int(sr * dur); t = np.arange(n) / sr; fr = np.fft.rfftfreq(n, 1 / sr); edges = [90, 200, 400, 800, 1600, 3200, 6400, 12000]; out = np.zeros((n, 2))
    for c in range(2):
        for i, f in enumerate(edges):
            W = np.fft.rfft(rng.standard_normal(n)); W *= np.exp(-(np.log2(np.maximum(fr, 1) / f) / .62) ** 2) * (f / 800) ** -.25
            T = rt * (1.05 if f < 300 else 1) * (1 + (f / dark) ** 1.4) ** -.8; out[:, c] += np.fft.irfft(W, n) * 10 ** (-3 * t / T) * (low if f < 250 else .7 if f < 500 else 1)
    out *= (1 - np.exp(-t / .012))[:, None]; out /= np.sqrt((out ** 2).sum() / 2)
    d = int(predelay * sr); out = np.concatenate([np.zeros((d, 2)), out])[:n]
    for _ in range(early): i = int(rng.uniform(.004, .06) * sr); p = rng.uniform(.15, .85); out[i:i + 2] += rng.choice([-1, 1]) * .09 * np.array([np.sqrt(1 - p), np.sqrt(p)]) * (1 - i / sr / .09)
    out = fade(out, sr, .0003, .15); save(sound, out / np.abs(out).max() * .9, sr)

def spring():
    """Spring tank: every round trip is a chirp, because high frequencies travel along the coil more slowly."""
    sr = 32000; n = int(sr * 2.4); fr = np.fft.rfftfreq(n, 1 / sr); out = np.zeros((n, 2)); band = np.exp(-(fr / 3400) ** 6) * (1 - np.exp(-(fr / 220) ** 2))
    for c, trips in enumerate(((.0371, .0433), (.0392, .0411))):
        for base in trips:
            for k in range(1, 34):
                delay = base * k * (1 + .42 * (fr / 3600) ** 2); H = np.exp(-1j * np.cumsum(delay) * (fr[1] - fr[0]) * TAU) * .84 ** k * np.exp(-fr * k / 42000); out[:, c] += np.fft.irfft(H * band, n) * (-1) ** k
    save("fm_spring", fade(out / np.abs(out).max() * .9, sr, .0003, .3), sr)

if __name__ == "__main__":
    for f in HERE.glob("fm_*.flac"): f.unlink()
    tree(); epiano(); vibes(); bass(); organ(); pads(); textures()
    room("fm_hall", 3.4, 4.0, .022, 3400, .25, 14); room("fm_plate", 1.7, 2.2, .008, 5600, .25, 8); room("fm_room", .42, .6, .002, 4200, .6, 18); spring()
    (HERE / "strudel.json").write_text(json.dumps({"_base": "https://austegard.com/fun-and-games/strudel-fm/", **bank}, indent=1) + "\n")
    size = {}
    for f in HERE.glob("fm_*.flac"): k = "_".join(f.name.split(".")[0].split("_")[:2]); size[k] = size.get(k, 0) + f.stat().st_size
    print(", ".join(f"{k} {v // 1024} KB" for k, v in sorted(size.items())), "| total", sum(size.values()) // 1024, "KB")
