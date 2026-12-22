# Snooker Break Simulator

Plays the two ways to break off in snooker, the traditional break off the end red and Shaun Murphy's break off the third red, and counts what each one leaves the opponent. In 100,000 simulated breaks of each at a professional's cueing error, a professional opponent would pot the next ball 4.5% of the time after the end-red break and 28% after the third-red break.

**[Live page](https://austegard.com/fun-and-games/snooker-break.html)** | **[Source](https://github.com/oaustegard/oaustegard.github.io/tree/main/fun-and-games/snooker-break)** | **[Study and checks](https://github.com/oaustegard/experiments/blob/main/snooker-break/RESULTS.md)**

## Controls

- **Break off** plays the chosen break. Slow motion shows the forces running through the pack while the balls touch, which takes a few thousandths of a second.
- **Play it 2,000 times** repeats the break with a fresh cueing error and a fresh rack each time, and draws where the white and the reds stop.
- **Your own** takes a white placed on the baulk line, an aim dragged on the cloth, and sliders for speed and spin.
- **The best break off each red** loads the best break found for any of the five reds down the side of the pack.
- **Draw the map** plays about 35,000 breaks to show which contacts and speeds are safe.
- **Start the search** looks for a better break from random starting shots.
- **TV, Overhead, Breaker and Opponent** set the camera. Drag to look around, and scroll or pinch to zoom. Without WebGPU the table is flat, seen from above, and plays at normal speed.
- **Players and table** sets the cueing errors of both players and how tightly the reds are racked.
- `Space` breaks off.

## Model

| Part | Value | Source |
|---|---|---|
| Sliding friction | 0.212 | [Mathavan, Jackson and Parkin 2009](https://drdavepoolinfo.com/physics_articles/ajp_09_hsv_article.pdf) |
| Rolling deceleration | 0.125 m/s² | the same |
| Cushion restitution and friction | 0.98 and 0.14 | [the same authors, 2010](https://drdavepoolinfo.com/physics_articles/Mathavan_IMechE_2010.pdf) |
| Extra cushion loss above 2 m/s | 0.08 per m/s | fitted to the 2009 rebound curve |
| Ball-on-ball restitution and friction | 0.89 and 0.05 | [the same authors, 2014](https://drdavepoolinfo.com/physics_articles/Mathavan_Sports_2014.pdf) |
| Aiming error | 0.5 mrad (0.03°) | makes the model pot 57% of long reds, against 62% and 57% for the players in the 2018 World Championship final ([Collingwood 2022](https://eprints.lancs.ac.uk/id/eprint/172438/1/2022CollingwoodPhD.pdf)) |
| Speed error | 5% | one professional's cue speed, 2.99 ± 0.15 m/s ([Kong et al. 2021](https://doi.org/10.5334/paah.111)) |
| Tip position error | 4% of the ball's radius, 1 mm | assumed |
| Gaps in the rack | 0.06 mm | assumed |
| Pocket shape | 86 mm corner and 96 mm middle throats with round jaws | assumed |

Between contacts, each ball follows an exact path, and the clock jumps from one contact to the next. Two balls that meet on their own bounce by a closed formula. Balls that meet while others are close, as in the pack, are followed through the contact force in steps of 12.5 µs.

The opponent's chance after a break is the best direct pot on offer, for any red into any pocket, given the distance, the cut, the balls in the way and a cushion behind the white. Doubles and plants are not counted.

## Limits

- The break shots are the best that a search found for each first red. Murphy's exact contact, speed and spin are not published.
- In [734 professional frames](https://eprints.lancs.ac.uk/id/eprint/172438/1/2022CollingwoodPhD.pdf) the next player potted a ball 20% of the time, against 4.5% for the end-red break here.
- In Murphy's 2026 semi-final, John Higgins had [five pot attempts from Murphy's 16 breaks and Murphy had ten from Higgins's](https://www.snookerwins.co.uk/news/murphys-third-red-break-off-the-tactical-masterstroke-behind-his-world-final-run). That does not fit the model.
- Only the next shot counts. What a loose pack is worth later in the frame is left out.
- The break decides little on its own. By the estimate in the study of those 734 frames, raising the opponent's chance from 20% to 30% costs the breaker about one frame in a hundred.

## Files

| File | Contents |
|---|---|
| `snooker-break.html` | The page |
| `snooker-break/engine.js` | The physics in double precision, used for single breaks and as the reference |
| `snooker-break/gpu-engine.js` | The same physics in WGSL, thousands of breaks at a time |
| `snooker-break/judge.js` | The opponent's pot chance |
| `snooker-break/batch.js`, `worker.js` | Many breaks on the GPU, or on all CPU cores without WebGPU |
| `snooker-break/scene.js`, `flat.js` | The 3D table in WebGPU, and a flat one for browsers without it |
| `snooker-break/playback.js`, `sound.js` | Playback of one break, and its clicks |
| `snooker-break/breaks.js` | The two shots, the error model and the study's results |

At start-up the page plays the same 32 breaks on the GPU and the CPU. If fewer than 80% end within 2 cm of each other, it uses the CPU.

## Credits

- **Creator**: Oskar Austegard ([@oaustegard](https://github.com/oaustegard))
- **Co-author**: Claude (Anthropic)
- **Inspired by**: NRK's article on Murphy's break at the 2026 World Championship
