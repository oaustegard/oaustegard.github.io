# Eruption

Eruption is a volcano erupting at night, simulated and drawn live in the browser on the GPU.
An ash column climbs from the crater and spreads into an umbrella cloud where the simulated
atmosphere stops it. Lightning runs over the column and lights it. A fountain throws lava bombs
onto the flanks, and lava flows down two sides of the mountain to the sea, where it raises steam.
Live at https://austegard.com/fun-and-games/eruption/

It needs WebGPU: current Chrome or Edge, Safari 26 or later on Mac, iPhone and iPad, or Firefox
on Windows and Mac. It is built with three.js r187 (`WebGPURenderer` and its shading language,
TSL) and compute kernels written by hand in WGSL.

## Using it

- **Look around.** Drag to orbit the mountain. Pinch or scroll to zoom. Left alone, the camera
  drifts slowly.
- **Set it off.** Tap or click the scene, press Space or press Erupt for a burst: a taller
  fountain, more ash and more lightning for a few seconds.
- **Strength.** The slider scales the whole eruption, from a glowing vent to a paroxysm.
- **Sound.** One button turns on a rumble that follows the eruption, a thump for each
  burst and thunder for each bolt. All of it is synthesized in the page.
- **More (⋯).** Choose a quality level, which reloads the page, or hide the controls. H hides
  and shows them, and a double tap brings them back.

URL parameters:

| Parameter | Meaning |
|---|---|
| `q` | Quality: `low`, `phone`, `mid`, `high` or `ultra`. Without it the page times the air solver and chooses |
| `n` | Width of the air grid in cells, in place of the level's own |
| `bombs` | Number of lava bombs |
| `seed` | Seed for the eruption's bursts and lightning |
| `log=1` | Sends the page's log to the GPU Bridge, on a browser that holds its token |

## The simulations

Distances are in kilometres, and time runs several times faster than life: the column climbs
four kilometres in about eight seconds.

- **Air.** A box of air 4.8 km square and 7.2 km tall stands over the island as a 3D grid
  (table below). Each cell holds velocity, ash, heat, steam and a glow that fades in half a
  second. A step moves all of them along the flow, adds buoyancy (hot gas rises, ash weighs it
  down), restores small eddies with vorticity confinement, and makes the flow incompressible
  with a pressure solve: red-black successive over-relaxation, 8 to 16 sweeps on the previous
  frame's pressure. Rising air cools against a stratified atmosphere that is much more stable
  above 4.4 km, which is what stops the column and spreads it sideways. The mountain is a
  solid boundary and the sides and top of the box are open.
- **Light in the ash.** A second grid, half the resolution, holds how much light reaches each
  cell from four sources: the moon, the glowing summit, the current lightning bolt and the open
  sky. Each is a march through the ash toward the source.
- **Lava.** A 2D grid over the terrain holds the thickness of molten lava, its temperature and
  the rock it has frozen into. Lava moves to a lower neighbour only where it is thicker than a
  yield thickness that grows as it cools, so a flow stalls at its edges and keeps a hot channel.
  It cools by radiation and by conduction, fastest where thin, and the sea quenches it. Lava
  comes from a lake in the crater and two fissures on the flanks.
- **Lava bombs.** Each bomb is thrown from the vent, falls under gravity and the drag of the
  simulated gas, and cools. A quarter of them are light embers that ride the gas. A bomb that
  lands hot adds itself, with an atomic increment, to a counter in its cell of the lava grid,
  and the lava step turns the counters into fresh lava.
- **Lightning.** Every second or two at full strength the page takes the latest coarse copy of the
  ash grid that it has read back from the GPU, picks a point on the surface of the column and builds a branching path from it to
  the crater rim, the flank or another point on the column.
- **Terrain.** The island is a height field generated once by a kernel: a cone with a crater,
  gullies from ridged noise, a gap in the rim, and a baked moon shadow.

## Rendering

A frame is five passes. The island and sea go into a float target whose alpha channel holds the
distance from the camera. The ash is raymarched at reduced resolution and stops at that distance:
noise carried along by the simulated flow pushes its surface into billows, and the gradient of
the ash field gives the direction each piece of surface faces. Bombs and lightning go into a third
target, each dimmed by the ash between it and the camera. The three are combined over a sky with
stars and a moon, and bloom and tone mapping finish the frame. The sea mirrors the ash column by
looking the reflected ray up in the previous frame's ash pass.

## Quality levels

| Level | Air grid | Cells | Lava grid | Bombs |
|---|---|---:|---|---:|
| Low | 48 × 72 × 48 | 165,888 | 512² | 30,000 |
| Medium (`phone`) | 64 × 96 × 64 | 393,216 | 512² | 60,000 |
| High (`mid`) | 96 × 144 × 96 | 1,327,104 | 1024² | 160,000 |
| Very high (`high`) | 128 × 192 × 128 | 3,145,728 | 1024² | 320,000 |
| Ultra | 160 × 240 × 160 | 6,144,000 | 1024² | 640,000 |

A phone starts at Medium and a computer at High. The page then times four steps of the air
solver and moves up or down from there; a phone never moves up. While it runs, the resolution of
the ash pass falls when the frame rate drops below 44 frames a second and recovers when it holds
above 57.

## Files

- `index.html`: the page. There is no build step; serve the directory and open it.
- `ui.js`: start-up, the control bar (Preact) and the sound.
- `app.js`: renderer, quality levels, the frame loop and the course of the eruption.
- `sim.js`: the WGSL kernels for terrain, air, light and lava, and the code that runs them.
- `scene.js`: the materials for island, sea, ash, sky and the final composite, in TSL.
- `fx.js`: lava bombs (a TSL compute pass) and lightning.
- `vendor/`: three.js r187 and the two addons the page imports, minified with esbuild, Preact 11
  and HTM.

## Testing

Up to 2026-12-15 it has run only on the software GPU (SwiftShader) of a development container,
in Chromium, at the Low, Medium and High levels and at a smaller one used for tests. There the
shaders compile, the console stays free of errors and the simulation is stable. The WGSL was also
compiled with naga, the shader compiler of wgpu, as a second check. None of that says anything
about speed or appearance on real hardware, or about Safari.
