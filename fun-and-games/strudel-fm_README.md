# Strudel FM

A generative radio station. A small program writes the music four bars at a time as [Strudel](https://strudel.cc) code, and Strudel plays it with sampled drum machines, a sampled piano, and instruments synthesized for this page.

![Strudel FM](https://austegard.com/images/strudel-fm-og.png)

**[Live](https://austegard.com/fun-and-games/strudel-fm.html)** | **[Source](https://github.com/oaustegard/oaustegard.github.io/blob/main/fun-and-games/strudel-fm.html)**

## Controls

- **Station presets 1–7** (or keys 1–7): House 122, Techno 128, Lo-fi 84, Ambient 74, Synthwave 104, Dub 76 BPM, and Sleep 60 BPM.
- **Tempo** ±4 BPM, from 56 to 180.
- **Energy**: Chill, Flow, Hype. Each section has an energy from 1 to 4: intro and breakdown 1, groove 2, lift and build 3, drop 4. Chill lowers it by one and Hype raises it by one, within that range, and both change which section is likely to come next.
- **Mood**: Dark (aeolian, phrygian), Deep (dorian), Bright (ionian, mixolydian, lydian). A new mood picks a new key.
- **Cue**: Build & drop, Breakdown, New key, Surprise (another station), and More cowbell (each press adds a level; the fourth takes it away).
- **Volume**: a fader, remembered in this browser.
- **Sleep timer**: Off, 15, 30, 45, 60 or 90 minutes. In the last 30% (at most ten minutes) the energy drops to Chill, over the last 20% (at most four minutes) the volume fades, and then POWER switches off.
- **Sleep station**: no drums and no builds or drops. A slow choir, a low drone, sparse bells or piano and soft rain; it starts a 45-minute sleep timer.

A new station, mood or energy is heard from the next bar, and the current section keeps running. Cues also start at the next bar.

## Preset links

The address bar tracks the controls, and **Copy station link** copies it. Parameters left at the station's default are omitted:

```
strudel-fm.html?station=techno&bpm=130&mood=bright&energy=hype&key=fs-dorian
```

`station`: house, techno, lofi, ambient, synthwave, dub, sleep. `bpm`: 56–180. `mood`: dark, deep, bright. `energy`: chill, flow, hype. `key`: tonic (`s` for sharp, `b` for flat) and mode (ionian, dorian, phrygian, lydian, mixolydian, aeolian, or major/minor). `sleep`: timer minutes (0, 15, 30, 45, 60, 90). `cowbell`: 1–3. Invalid values fall back to the defaults. Browsers need a click before playing sound, so a link loads the preset and waits for POWER.

## How the music is written

- **Arc.** Sections follow a weighted chain (intro, groove, lift, build, drop, breakdown). Each section runs a drawn number of four-bar phrases, 8 to 32 bars in all; a build always resolves into a drop; energy tilts the weights. A breakdown keeps a pad, a long bass note, a sparse melody, offbeat hats and one clap per bar.
- **Harmony.** Chords are the mode's own diatonic triads or sevenths. Each mode has a list of four-chord loops, and a list of two-chord vamps for the stations that change slowly (techno, ambient, dub, sleep). A phrase that leads into a drop ends on the dominant or on the chord a step below the tonic. Progressions repeat for a few phrases before changing.
- **Voicing.** Each chord takes the voicing with the least total movement from the previous one, chosen from close inversions, drop-2 spreads and, for seventh chords, the rootless 3-5-7-9 shell, which it prefers. Voicings with a semitone or minor-ninth rub are ruled out, which matters most for major sevenths: in close position the seventh would sit a semitone under the root.
- **Bass.** Style and energy pick a 16-step rhythm. Its notes are the chord's root, third, fifth, seventh or octave, plus an approach from the scale step next to the next chord's root. Every bass note stays in the key.
- **Tunes.** The station keeps two tunes per style: a hook (A) and a contrasting line (B). A tune is a two-bar motif. Its rhythm is assembled from one-beat cells weighted by style: syncopated eighths for house and techno, dotted figures for lo-fi, long notes for ambient and sleep. Its contour is an arch, rise, fall or wave in scale degrees, mostly stepwise, and a leap is followed by a step back. Degrees are relative to the key, so the tune survives a key change.
- **When a tune plays.** Grooves and drops play the hook. It comes back plain every other phrase, and in between it is ornamented with passing notes, restated a third higher, or answered by B in the second half of the phrase. Lifts play B. Breakdowns and Chill grooves thin the hook to its main notes. After about ten phrases of the hook, B may become the new hook, and the station writes a new B.
- **Fitting a tune to the chords.** Each bar of the tune is shifted along the scale so that its on-beat and long notes land on chord tones without a semitone or minor-ninth clash. A note still off the chord on the beat moves one step in the direction the line is going. The fourth bar ends on a long chord tone, preferably the root. The tune sits above the chords, except in dub, where it sits below them.
- **Chords.** Each style has a library of comping rhythms per energy level (sustained pads, stabs, offbeat pushes). A phrase picks one, and its fourth bar may switch to another one from the same level.
- **Drums.** Layers enter with energy. Hats sit on the offbeat until energy 3, straight eighths with accents at 3, sixteenths only at the peak; half the phrases use a second hat pattern, and the fourth bar leaves the last beat open. The bar before a bigger section gets a snare roll or a tom fill.

The page shows the code for the bar that is playing, with a link that opens it in strudel.cc. The code loads the same instruments there. The page's final compressor, EQ and limiter are not part of it, so the levels differ.

## Instruments

| Station | Drums | Bass | Chords | Lead | Background |
|---|---|---|---|---|---|
| House | TR-909 | organ or saw | piano, organ or electric piano; strings | bells, vibraphone or piano | noise sweep in builds |
| Techno | TR-909 | saw | saws, strings | bells or saw | noise sweep in builds |
| Lo-fi | SP-12 | plucked bass | piano or electric piano | piano, vibraphone or bells | record crackle |
| Ambient | TR-808 | triangle wave | choir, saws | bells or vibraphone | filtered noise |
| Synthwave | LinnDrum | saw | saws, strings | saws | high arpeggio in lifts, builds and drops |
| Dub | TR-808, SP-12 | plucked bass | organ or electric piano | pulse wave or vibraphone | siren |
| Sleep | none | triangle wave | choir | bells or piano | rain |

The drum machines and the piano are recordings, and the waves come from Strudel. The rest are 9 MB of FLAC files in [`strudel-fm/`](https://github.com/oaustegard/oaustegard.github.io/tree/main/fun-and-games/strudel-fm), under this repository's Apache 2.0 license. The page downloads the notes it needs. The set also works in strudel.cc:

```js
samples('https://austegard.com/fun-and-games/strudel-fm/strudel.json')
note("c4 e4 g4 b4").s("fm_ep").room(.4).ir("fm_hall").roomsize(4)
```

- `fm_ep` (electric piano), `fm_vibes`, `fm_bass`, `fm_organ`: sums of partials. In the struck and plucked ones each partial decays at a different rate.
- `fm_tree` (the bells): the same method, with the overtones of the branches in [Eigentree 2026](eigentree-2026_README.md), a simulated spruce tuned to a scale.
- `fm_strings`, `fm_choir`: PADsynth. Each harmonic is spread over a few cents, which sounds like many players at once.
- `fm_rain`, `fm_vinyl`: rain and record crackle.
- `fm_room`, `fm_plate`, `fm_hall`, `fm_spring`: reverbs, as impulse responses for Strudel's `ir`.

To make the files again (Node, and Python with numpy and soundfile):

```bash
cd fun-and-games/strudel-fm
node tree_partials.mjs > tree-partials.json
python3 make_instruments.py
```

## Mix

- Drums, bass, chords, lead and background each have a separate reverb and echo (a Strudel "orbit"). Their levels per station are in the `MIX` table in `strudel-fm.html`.
- The kick turns the bass and chords down for a moment in house, techno and synthwave, and the chords in lo-fi.
- Swing delays every second sixteenth by 12% of a sixteenth in house, 24% in lo-fi and 16% in dub.
- The sum goes through a 28 Hz high-pass, a compressor, two EQ bands and a limiter. In test recordings of every station the peaks stay below full scale.

## Playback

Strudel skips a note if its sample has not loaded or if the page was too busy to schedule it in time. The page writes eight bars and loads their sounds before it starts, and schedules notes 0.3 s ahead.

Add `?log=1` to the URL to open a log of what the page is doing, with a button that copies it.

## Credits

Strudel 1.2.6 (AGPL-3.0), loaded from jsDelivr. Drum samples from [tidal-drum-machines](https://github.com/ritchse/tidal-drum-machines), piano samples from [dough-samples](https://github.com/felixroos/dough-samples). Both load from GitHub when you press POWER.
