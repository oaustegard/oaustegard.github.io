# Lantern Maze

A maze in the dark with a torch and three lamps to put down and pick up. Light does not bounce, so a corridor you
have not looked down stays black. Find a pole and you can hoist a lamp above the walls to see over them. The exit is
a green square you see only once your light reaches it. Play at https://austegard.com/games/lantern-maze/.

Walk with `W` `A` `S` `D` or the arrows, aim the torch with the mouse; on a phone, hold a finger where you want to go.
`Space` puts a lamp down or picks one up, `R` hoists a lamp onto a pole, `F` switches the torch off, `Enter` goes on
to the next, bigger maze.

The light is Orion Reed's Reciprocal Holographic Radiance Cascades, from the WGSL port in
[Light & Shadow](https://experiments.austegard.com/reciprocal-hrc-wgsl/web/); `engine/` is a copy of that port's
`hrc.js`, `raster.js` and `scenes.js`. The write-up (how the torch, fog and raised lamps are lit), the headless
tests and the stills are in [oaustegard/experiments `lantern-maze/`](https://github.com/oaustegard/experiments/tree/main/lantern-maze).
Needs WebGPU: a recent Chrome or Edge, or Safari 26 and later.
