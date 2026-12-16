# Strikk

A knitting machine that runs on the GPU. It knits a patterned piece stitch by stitch in wool
you can grab and pull. Live at https://austegard.com/fun-and-games/strikk/

Needs WebGPU. Built with three.js r187 (`WebGPURenderer`) and its shading language, TSL.

## Using it

- Pick a pattern (Selbu rose, lusekofte, chevrons, hearts) or choose "Your words" and type.
- Paint on the chart with one of the four yarns. The cloth takes the change at once.
- Drag the cloth to pull it; drag anywhere else to orbit; pinch or scroll to zoom in on the yarn.
- Speed sets stitches per second, Blur the depth of field. Sound adds the machine's ticks.

URL parameters: `w` and `h` (stitches and rows, default 64 x 76, 40 x 52 on a phone),
`pattern`, `text`, `speed`, `post=0` (no depth of field or bloom).

## How it works

- **Cloth.** One node per stitch, stepped by a compute shader: structural, shear and bend
  springs, gravity, a draught, and a pull toward the pointer. The springs are explicit, so the
  step is fixed at 1.1 ms and a frame runs up to 30 of them, alternating between two buffers.
- **Knitting.** Stitches the carriage has not reached are held in a rigid lattice above the
  needles. Knitting a stitch is the moment its node is let go, one row height below.
- **Yarn.** The yarn is not simulated on its own. Each stitch is one instance of a tube, and
  the vertex shader bends the Leaf and Glaskin loop curve through the four cloth nodes around
  each point, reading them from the compute buffer. Plies are shaded, not modelled.
- **Picture.** Physical material with sheen for the wool, one shadow-casting light, then depth
  of field, bloom and a vignette in a TSL render pipeline.

## Files

`app.js` scene, simulation and rendering; `ui.js` the Preact panel and the sound;
`patterns.js` the pattern generators; `vendor/` three.js r187 (minified with esbuild),
the three addons it uses, Preact 11 and HTM. `build.json` must equal `BUILD` in `index.html`.

Checked in Chromium on SwiftShader (headful under `xvfb-run`). Not yet tried on a real GPU or on iOS.
