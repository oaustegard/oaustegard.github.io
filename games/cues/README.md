# Cues

Five cue games in the browser: 8-ball, 9-ball, snooker, English billiards and carom billiards. Play the computer at three levels, a friend on the same device, or practise alone. Free, no account.

Play it at <https://austegard.com/games/cues/>. A link can choose the game and skip the menu: `?game=snooker&play=computer&level=medium`. The options, all of them optional:

- `game`: `eight`, `nine`, `snooker`, `english` or `carom`
- `play`: `computer`, `friend` or `solo`; without it the menu opens, or the game you left
- `level`, for the computer: `easy`, `medium` or `hard`
- `guide`, how much of the stroke is drawn ahead (see Aiming aids): `long`, `short` or `off`

## Playing a turn

**Standing.** Each turn starts with a view over the whole table. Drag anywhere but on your cue ball to walk round it or to look from higher up, and pinch or scroll to come closer. To aim, tap a ball, or start a drag on your cue ball and pull towards where it should go.

**Calling a shot.** In the games with pockets you can name the ball you want to pot and its pocket: tap the ball, which also aims at its middle, then the pocket. Both get a gold ring, and a dashed gold line shows the way between them. Lining up the cut is up to you. Tap the pocket again to take the call back. Calls are optional, except that in 8-ball the 8 has to go in the pocket you call. A menu setting for 8-ball and 9-ball makes every pot count only if you called it.

**Placing the cue ball.** When you may place it yourself, as on the break and after many fouls, drag it. The view goes straight overhead while you hold it. When you let go, the camera moves down behind the cue.

**Down behind the cue.** The button "Get down to shoot" takes you there and "Stand up" takes you back. Drag left or right to turn the aim, and up or down to raise your eye. The slider marked Cue, with an angle beside it, raises the back of the cue, which makes the cue ball curve or jump. To shoot, pull down the cue in the strip at the right edge and let go; slide it back to the top to cancel. The further you pull, the harder the stroke; the number shows the cue's speed in metres per second.

**After the stroke.** The camera rises and goes with the ball you called until it drops or stops. If you called none, or the called ball is not hit, it goes with the first ball your cue ball hit. When the ball moves fast, the camera draws back to keep it in the picture. Then it shows the whole table. It goes straight to the whole table on a break, in carom, and when your cue ball hits nothing. Drag to look elsewhere, or tap to make the balls roll faster.

## Aiming aids

When you are down behind the cue, three round magnifiers, called loupes, show close-ups of the stroke. With a phone held upright, Cue tip and Contact are at the bottom; in a wide window they are at the left, one above the other. Overhead is at the top right.

- **Cue tip: where the tip lands on the cue ball.** The large ball is your cue ball and the blue disc is the tip, to the same scale; the small dot in the disc is the point that touches. Drag to move the tip off centre, which gives the ball spin, and tap twice to return to the centre. Past the dashed ring a real tip would slip off, so the disc cannot go further.
- **Contact: where the cue ball meets the ball you are aiming at.** The coloured ball is the one you are aiming at, the white circle is the cue ball at the moment they meet, and the dot is where they touch. Drag sideways for a finer aim than dragging on the table gives. The caption says how much of the ball is hit, and the cut: the angle between the cue ball's path and the way the other ball leaves. If the cue ball would stop before it reaches the ball, the circle shows where the two would meet if you hit harder, and the caption says how far short it stops. If the cue ball would pass the ball, the caption gives the gap.
- **Overhead: where the ball you are aiming at goes.** It looks straight down on that ball and the stretch to the pocket or cushion ahead of it. The top of the picture is the way the cue ball travels, and the lines of the guide (below) show in it. Drag sideways to turn the aim. Tap the loupe to make it large, and again to make it small. While it is large, pinch to zoom and move two fingers to shift the picture, or use the scroll wheel. The Overhead button hides this loupe and brings it back.

The **guide** is the set of lines on the table that show where the balls will go. The game plays the stroke ahead of time to draw them, so they include spin, curve and the friction between the balls. Until you pull the cue, the guide and the Contact and Overhead loupes assume the speed of your last stroke. The Guide button switches between three settings:

- **Long**, the setting a new player starts with: the cue ball's path to the first ball it meets, and the paths of both for three seconds after that
- **Short**: the cue ball's path to that ball, and the start of both paths after it: at most about 20 cm
- **Off**: no lines, and no cut angle in the Contact caption; the loupes stay

On the break, the lines of both Long and Short end just after the first contact.

**Show where to hit the ball** is a menu setting for an easier game, off at the start. Rings in the Contact loupe then mark the points to hit for each pocket with a clear path, or for the one you called, and turn green when your aim is good. With the long guide, the pocket on the table gets a green ring too. The setting does nothing while the guide is off.

## Physics

There are three tables: a snooker table, also used for English billiards, a pool table for 8-ball and 9-ball, and a table without pockets for carom billiards.

Between contacts, a ball's motion is solved exactly (sliding, rolling or flying), so the clock jumps from one event to the next. Contacts are followed in steps of 12.5 microseconds with an elastic force, because when the racked balls are broken many contacts overlap in time.

| what | how | source |
| --- | --- | --- |
| snooker table: cloth friction, bounce between balls, and cushions up to 2 m/s | measured values | Mathavan, Jackson and Parkin: *Application of high-speed imaging to determine the dynamics of billiards* (2009) and *Numerical simulations of the frictional collisions of solid balls on a rough surface* (2014) |
| pool table: cloth friction and bounce between balls | measured values | Dave Alciatore, <https://billiards.colostate.edu> |
| pool table: cushions | fitted so that a ball rolls as many table lengths as he calculates, within 4% from 0.7 to 9 m/s | Alciatore, [TP B.6](https://billiards.colostate.edu/technical_proofs/new/TP_B-6.pdf) |
| all tables: how a ball leaves a cushion | impulse equations, with the cushion touching the ball above its middle | Mathavan, Jackson and Parkin: *A theoretical analysis of billiard ball dynamics under cushion impacts* (2010) |
| all tables: throw (friction between two balls turning the struck one slightly off its line) and squirt (side spin pushing the cue ball off the cue's line) | formulas | Alciatore |

The rest is set by hand to match typical tables: the cue speed at full power, how much more a snooker cushion takes from a ball faster than 2 m/s, and the carom table, which starts from the pool values and runs faster, because carom tables are usually heated.

Not modelled: cloth nap and wear, dirty or unequal balls, chalk, and a bending cue. A ball that flies over a cushion always leaves the table.

## Leaving and coming back

The game is saved in the browser as you play: the score, the balls, and your aim and call. The next time the page opens, it skips the menu and shows the table as you left it. You can also take back the last stroke after coming back, except against the computer. If you leave while the balls are rolling, the stroke is played again from its start and ends the same way.

One game is kept. To start another, open the menu with the button at the top left and choose New game; it replaces the saved one. On an iPhone the home-screen app and Safari keep separate games.

## If it stutters

If the phone or computer cannot keep up, the page draws the table less sharply and refreshes the loupes one at a time. Reload the page to get the sharp picture back. The table is drawn with WebGPU, or with the simpler Canvas 2D in browsers that lack it; adding `?flat` to the address (`&flat` after other options) uses Canvas 2D everywhere, which is lighter work.

If it goes on stuttering, tap "Record a log" at the bottom of the menu, or add `?log=1` to the address, and play a few strokes. The log lists the errors and the number of late frames after each stroke. Save it and attach it to a [bug report](https://github.com/oaustegard/oaustegard.github.io/issues).

## Rules

Simplified from the usual published rules:

- **8-ball**: call only the 8, unless the menu says every shot. The first ball potted after the break decides the groups.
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
