# Cues

Five cue games in the browser: 8-ball, 9-ball, snooker, English billiards and carom billiards. Play the computer at three levels, a friend on the same device, or play on your own. Free, no account, no build step.

Play it at <https://austegard.com/games/cues/>. Links can pick a game: `?game=snooker&play=computer&level=medium`. The options are `game` (`eight`, `nine`, `snooker`, `english`, `carom`), `play` (`computer`, `friend`, `solo`; skips the menu), `level` (`easy`, `medium`, `hard`), `guide` (`long`, `short`, `off`) and `view` (`cue` from behind the cue, `top` from above). The table is drawn with WebGPU, and with Canvas 2D in browsers that lack it; `?flat` forces Canvas 2D.

## Aiming

Tap a ball to aim at it, then drag on the table to turn the cue. Drag the white to place it when it is in hand. The slider raises the cue, which makes the ball swerve (curve) or jump, and the Cue and Top buttons change the view.

Three round magnifiers, the loupes, show the stroke up close:

- **Left loupe: where the tip lands.** It looks along the cue at the cue ball. The blue disc is the cue tip at its true size, and the white dot is the point where its curved end touches the ball. Past the dashed ring, half a ball radius from the centre, a real tip would slip, so the game lets you go no further. Drag in the loupe to move the tip, and tap twice to centre it.
- **Right loupe: where the balls meet.** It looks along the cue ball's path at the ball it will hit. The white circle is the cue ball at the moment of contact and the white dot is the contact point. Drag sideways for the finest aim. The caption gives how much of the ball is hit and the cut angle. Gold rings mark the contacts that send the ball to an open pocket, corrected for throw (friction between the balls pulling the object ball off the line of centres), and turn green when the aim is good enough.
- **Overhead loupe: where the ball goes.** It looks straight down on the ball you are aiming at and the stretch to the pocket or cushion ahead of it, with the white's direction of travel pointing up. Drag sideways in it to swing the ball's path. The Overhead button hides it.
- **Guide.** The physics engine plays the stroke ahead of time to draw it, so the line bends when the ball will swerve and the object ball's line includes throw. The Guide button on the table switches it between long, short (up to the contact and 20 cm beyond) and off. Off also removes the gold rings and the cut angle; the right loupe still shows where the balls meet.
- **Power.** Pull the cue down at the right and let go. The number shows the cue's speed.

## Physics

There are three tables: a snooker table, also used for English billiards, a pool table for 8-ball and 9-ball, and a carom table without pockets.

The engine works in metres, kilograms and seconds, in double precision. Between contacts, a ball's motion is solved exactly (sliding, rolling or flying), so the clock jumps from one event to the next. Contacts are followed in steps of 12.5 microseconds with an elastic force, because in a rack many contacts overlap in time.

| what | how | source |
| --- | --- | --- |
| snooker table: cloth friction, bounce of balls and cushions | measured values | Mathavan, Jackson and Parkin: *Application of high-speed imaging to determine the dynamics of billiards* (2009) and *Numerical simulations of the frictional collisions of solid balls on a rough surface* (2014) |
| all tables: how a ball leaves a cushion | impulse equations, with the cushion touching the ball above its middle | the same authors: *A theoretical analysis of billiard ball dynamics under cushion impacts* (2010) |
| pool table: cloth, and cushions fitted so that a ball travels as many table lengths as in his note TP B.6, within 4% from 1.5 to 20 mph; all tables: throw and squirt (side spin pushing the cue ball off the cue's line) | measured values and formulas | Dave Alciatore, <https://billiards.colostate.edu> |
| carom table | pool values, adjusted by hand to run faster, as on a heated table | estimate |

Two things were set by hand to match typical table speeds: the cue speed at full power, and, on the snooker and carom tables, how much speed a cushion takes from a fast ball.

Not modelled: cloth nap and wear, dirty or unequal balls, chalk, a bending cue, and balls bouncing off the top of the cushion back onto the table.

## Keeping it smooth

The page draws only when something changes. The loupes are redrawn when the aim changes, and each pixel of the cloth looks only at the balls near enough to shade it. If a quarter of the frames arrive late, the picture drops to fewer pixels and the loupes are redrawn one per frame. With `?log=1` in the address the page shows its log, including how many frames came late in each stroke.

## Rules

Simplified from the usual published rules:

- **8-ball**: call only the 8. The first ball potted after the break decides the groups.
- **9-ball**: you may push out after the break; three fouls in a row lose.
- **Snooker**: free balls and the miss rule are in. A miss is called on every foul where the wrong ball, or none, was hit first, unless more points separate the players than are left on the table.
- **English billiards**: 15 hazards or 75 cannons in a row end a visit.
- **Carom**: three-cushion, one-cushion or straight rail, without the balk areas of championship straight rail.

## The computer player

It lists strokes, plays each one in the same engine, asks the same rules for the result, and scores the table it leaves. The best few are replayed with random cueing errors, and the best average is the stroke it attempts, with an error of its own. Levels differ in the size of that error and in how much it considers. Playing itself, it makes about 50% (easy), 70% (medium) and 80% (hard) of the pots it attempts.

## Files

| file | what it holds |
| --- | --- |
| `physics.js` | tables and the engine |
| `rules.js` | racks, rulings and turns for the five games |
| `ai.js`, `ai-worker.js` | the computer player, and the search for the aim that pots a ball |
| `stroke.js` | recording and playback of a stroke, the guide |
| `scene.js` | the WebGPU picture: lamps, soft shadows, reflections, numbered balls |
| `flat.js` | the same views in Canvas 2D, for browsers without WebGPU |
| `app.js`, `ui.js`, `style.css` | turn flow, cameras, loupes, buttons |
| `index.html`, `build.json`, `sw.js` | the page, its build number and offline play |
| `sound.js` | synthesized sounds |

The engine and the picture grew out of the [snooker break simulator](../../fun-and-games/snooker-break.html).

Serve the repository with any local web server to run it. Tests, from the top of the repository (the last one needs Playwright):

```
node tests/cues-physics.mjs
node tests/cues-rules.mjs
node tests/pages/run.cjs games/cues/index.html
```

When you publish a change, raise the build number in both `index.html` and `build.json`, so that phones holding an old copy reload.
