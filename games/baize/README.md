# Baize

Five cue games in the browser: 8-ball, 9-ball, snooker, English billiards and carom billiards. Play the computer at three levels, a friend on the same device, or play on your own. Free, no account, no build step.

Play it at <https://austegard.com/games/baize/>. Links can pick a game: `?game=snooker&play=computer&level=medium`. The options are `game` (`eight`, `nine`, `snooker`, `english`, `carom`), `play` (`computer`, `friend`, `solo`; starts at once), `level` (`easy`, `medium`, `hard`), `guide` (`long`, `short`, `off`) and `view` (`cue`, `top`). `?flat` draws with Canvas 2D instead of WebGPU.

## Aiming

- **Left loupe: where the tip lands.** It looks along the cue at the cue ball. The blue disc is the cue tip at its true size, and the white dot is the point where its curved end touches the ball. Past the dashed ring, half a ball radius from the centre, a real tip would slip, so the game lets you go no further.
- **Right loupe: where the balls meet.** It looks along the cue ball's path at the ball it will hit. The white circle is the cue ball at the moment of contact and the white dot is the contact point. The caption gives the fullness and the cut angle. Gold rings mark the contacts that send the ball to an open pocket, corrected for throw, and turn green when the aim is good enough.
- **Guide.** It is the same physics engine run ahead of the stroke, so the line bends when the ball will swerve and the object ball's line includes throw. It can be long, short or off.
- **Power.** Pull the cue down at the right and let go. The speed shown is the cue's.

## Physics

The engine works in metres, kilograms and seconds, in double precision. Between contacts, a ball's motion is solved exactly (sliding, rolling or flying), so the clock jumps from one event to the next. Contacts are followed in steps of 12.5 microseconds with an elastic force, because in a rack many contacts overlap in time.

| what | how | source |
| --- | --- | --- |
| cloth friction, ball restitution, cushion on the snooker table | measured values | Mathavan, Jackson and Parkin, 2009, 2010 and 2014 |
| cushions | impulse equations with the nose above the ball's middle | Mathavan, Jackson and Parkin, 2010 |
| pool cloth, cushions, throw, squirt | measured values and formulas | Dave Alciatore, <https://billiards.colostate.edu> |
| carom table | pool values, adjusted by hand to run faster, as on a heated table | estimate |

How far full power carries on the three tables, and the shape of the cushion's loss at high speed, were set by hand to match typical table speeds. They are not measurements.

Not modelled: cloth nap and wear, dirty or unequal balls, chalk, a bending cue, and balls bouncing off the top of the cushion back onto the table.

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
| `ai.js`, `ai-worker.js` | the computer player and the aim solvers |
| `stroke.js` | recording and playback of a stroke, the guide |
| `scene.js` | the WebGPU picture: lamps, soft shadows, reflections, numbered balls |
| `flat.js` | the same views in Canvas 2D, for browsers without WebGPU |
| `app.js`, `ui.js`, `style.css` | turn flow, cameras, loupes, buttons |
| `sound.js` | synthesized sounds |

The engine and the picture grew out of the [snooker break simulator](../../fun-and-games/snooker-break.html).

Tests, from the top of the repository:

```
node tests/baize-physics.mjs
node tests/baize-rules.mjs
node tests/pages/run.cjs games/baize/index.html
```

When you publish a change, raise the build number in both `index.html` and `build.json`.
