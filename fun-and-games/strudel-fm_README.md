# Strudel FM

A generative radio station. A small program writes the music four bars at a time as [Strudel](https://strudel.cc) code, and Strudel plays it with sampled drum machines, a sampled piano, and instruments synthesized for this page.

![Strudel FM](https://austegard.com/images/strudel-fm-og.png)

**[Live](https://austegard.com/fun-and-games/strudel-fm.html)** | **[Source](https://github.com/oaustegard/oaustegard.github.io/blob/main/fun-and-games/strudel-fm.html)**

## Controls

- **Station presets 1–7** (or keys 1–7): House 122, Techno 128, Lo-fi 84, Ambient 74, Synthwave 104, Dub 76 BPM, and Sleep 60 BPM.
- **Tempo** ±4 BPM, from 56 to 180.
- **Energy**: Chill, Flow, Hype. Shifts every section's energy by −1, 0 or +1 and tilts the arc toward calmer or bigger sections.
- **Mood**: Dark (aeolian, phrygian), Deep (dorian), Bright (ionian, mixolydian, lydian). A new mood picks a new key.
- **Cue**: Build & drop, Breakdown, New key, Surprise (another station), and More cowbell (each press adds a level; the fourth takes it away).
- **Volume**: a fader, remembered in this browser.
- **Sleep timer**: Off, 15, 30, 45, 60 or 90 minutes. In the last 30% (at most ten minutes) the energy drops to Chill, over the last 20% (at most four minutes) the volume fades, and then POWER switches off.
- **Sleep station**: no drums and no builds or drops. A slow choir, a low drone, sparse bells or piano and soft rain; it starts a 45-minute sleep timer.

Every control rewrites the music from the next bar, and keeps the current section running.

## Preset links

The address bar tracks the controls, and **Copy station link** copies it. Parameters left at the station's default are omitted:

```
strudel-fm.html?station=techno&bpm=130&mood=bright&energy=hype&key=fs-dorian
```

`station`: house, techno, lofi, ambient, synthwave, dub, sleep. `bpm`: 56–180. `mood`: dark, deep, bright. `energy`: chill, flow, hype. `key`: tonic (`s` for sharp, `b` for flat) and mode (ionian, dorian, phrygian, lydian, mixolydian, aeolian, or major/minor). `sleep`: timer minutes (0, 15, 30, 45, 60, 90). `cowbell`: 1–3. Invalid values fall back to the defaults. Browsers need a click before playing sound, so a link loads the preset and waits for POWER.

## How the music is written

- **Arc.** Sections follow a weighted chain (intro, groove, lift, build, drop, breakdown). Each section runs a drawn number of four-bar phrases, 8 to 32 bars in all; a build always resolves into a drop; energy tilts the weights. A breakdown keeps a pad, a held bass, a sparse melody, offbeat hats and one clap per bar.
- **Harmony.** Chords are the mode's own diatonic triads or sevenths. Each mode has a list of four-chord loops, and a list of two-chord vamps for the stations that change slowly (techno, ambient, dub, sleep). A phrase that leads into a drop ends on the dominant or on the chord a step below the tonic. Progressions repeat for a few phrases before changing.
- **Voicing.** Each chord takes the voicing with the least total movement from the previous one, chosen from close inversions, drop-2 spreads and, for seventh chords, the rootless 3-5-7-9 shell, which it prefers. Voicings with a semitone or minor-ninth rub are ruled out, which matters most for major sevenths: in close position the seventh would sit a semitone under the root.
- **Bass.** Style and energy pick a 16-step rhythm. Its notes are the chord's root, third, fifth, seventh or octave, plus an approach from the scale step next to the next chord's root. Every bass note stays in the key.
- **Melody.** The station keeps two tunes per style: a hook (A) and a contrasting line (B). A tune is a two-bar motif: a rhythm assembled from one-beat cells weighted by style (syncopated eighths for house and techno, dotted figures for lo-fi, long held notes for ambient and sleep) and a contour in scale degrees with an arch, rise, fall or wave shape, mostly stepwise, where a leap is followed by a step back. Grooves and drops play the hook; it comes back plain every other phrase, and in between it is ornamented with passing notes, restated a third higher, or answered by B in the second half of the phrase. Lifts play B; breakdowns and Chill-energy grooves play the hook thinned to its main notes. Each bar of the tune is shifted along the scale to the position where its on-beat and held notes land on chord tones without a semitone or minor-ninth rub against the voicing; any note still on a non-chord tone on the beat moves one step in the direction the line is going. The fourth bar ends on a held chord tone, preferably the root. The tune sits above the chord voicings (dub keeps it low, under the skank). Degrees are relative to the key, so the tune survives a key change; after about ten phrases of the hook, B may become the new hook and a new B is written.
- **Chords.** Each style has a library of comping rhythms per energy level (sustained pads, stabs, offbeat pushes). A phrase picks one, and its fourth bar may switch to a sibling.
- **Drums.** Layers enter with energy. Hats sit on the offbeat until energy 3, straight eighths with accents at 3, sixteenths only at the peak; half the phrases swap in a sibling hat pattern, and the fourth bar leaves the last beat open. The bar before a bigger section gets a snare roll or a tom fill.

The page shows the code for the bar that is playing, with a link that opens it in strudel.cc.

## Instruments

`strudel-fm/` holds 9 MB of sounds computed by `make_instruments.py`, and `strudel.json`, a sample map that also works in strudel.cc:

```js
samples('https://austegard.com/fun-and-games/strudel-fm/strudel.json')
note("c4 e4 g4 b4").s("fm_ep").room(.4).ir("fm_hall").roomsize(4)
```

- `fm_ep`, `fm_vibes`, `fm_bass`, `fm_organ`, `fm_tree`: sums of partials. The struck and plucked ones let each partial decay at its own rate.
- `fm_tree`: the overtones are those of branches of the seed-2026 fir in [Eigentree 2026](eigentree-2026_README.md), exported by `tree_partials.mjs`.
- `fm_strings`, `fm_choir`: PADsynth. Each harmonic is spread over a few cents, which sounds like many players at once.
- `fm_rain`, `fm_vinyl`: textures for Sleep and Lo-fi.
- `fm_room`, `fm_plate`, `fm_hall`, `fm_spring`: impulse responses for Strudel's `ir`.

## Mix

- Each layer has its own orbit, so its own reverb and echo, and a level per station in the `MIX` table. The levels were set from recordings of each layer alone.
- The kick ducks the bass and chords in house, techno, lo-fi and synthwave.
- The off sixteenths are late by 12% of a sixteenth in house, 24% in lo-fi and 16% in dub.
- Everything passes through one output chain: high-pass at 28 Hz, compressor, two EQ bands, limiter and a soft ceiling at 0.97.
- The page writes two phrases, fetches their sounds and opens the reverbs before the clock starts. Strudel skips a note whose sample has not loaded.
- Strudel's clock drops notes when the page is blocked for more than about 0.1 s. The page gives it a clock that catches up in small steps, and hands notes over 0.3 s early.

Recorded in headless Chromium with a fixed seed, the previous version peaked at 1.7 to 1.8 times full scale in house, techno and synthwave. This one stays below 1 on every station.

Add `?log=1` to the URL to send the page's own log.

## Credits

Strudel 1.2.6 (AGPL-3.0), loaded from jsDelivr. Drum samples from [tidal-drum-machines](https://github.com/ritchse/tidal-drum-machines), piano samples from [dough-samples](https://github.com/felixroos/dough-samples). Both load from GitHub when you press POWER. The other instruments were made for this page.
