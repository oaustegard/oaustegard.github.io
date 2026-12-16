# Strikk

Strikk (Norwegian for knitting) is a knitting machine that runs on the GPU. A carriage runs
back and forth along a row of needles, and a patterned cloth grows below them stitch by
stitch, in wool you can grab and pull. A panel holds the pattern and the controls.
Live at https://austegard.com/fun-and-games/strikk/

It needs WebGPU: a current Chrome, Edge, Safari or Firefox on a device whose GPU they support.
Built with three.js r187 (`WebGPURenderer`) and its shading language, TSL.

## Using it

- **Pattern.** Choose Selbu rose (the eight-petal star of Norwegian mittens), Lusekofte (a
  cardigan pattern of single dots under bands), Chevrons or Hearts, or choose "Your words"
  and type up to 40 characters.
- **Chart.** The panel shows the pattern as a grid, one cell per stitch. There are four yarns,
  shown as swatches: select one and drag on the chart to paint with it. The small square in a
  swatch opens a colour picker for that yarn. The cloth shows every change at once.
- **Cloth and camera.** Drag the cloth to pull it. Drag anywhere else to orbit, and pinch or
  scroll to zoom in until the twisted plies of the yarn show.
- **Machine.** The Speed slider sets stitches per second and the Blur slider sets how strongly
  things nearer or farther than the cloth go out of focus. The Sound switch adds a tick per
  stitch and a clack per row. Pause stops the carriage. When the last row is done the piece
  stays hanging from the needles; Knit again starts it over with the chart as it stands.

URL parameters:

| Parameter | Meaning |
|---|---|
| `w`, `h` | Stitches per row (16 to 96) and rows (16 to 110). Default 64 x 76, on a phone 40 x 52 |
| `pattern` | `selbu`, `lice`, `chevrons`, `hearts` or `words` |
| `text` | The words to knit, with `pattern=words` |
| `speed` | Stitches per second, 8 to 600 |
| `post=0` | Turns off depth of field and bloom |

## How it works

- **Cloth.** The cloth is a grid of points, one per stitch, joined by springs. A compute
  shader moves every point each step under the springs, gravity, a slight draught and a pull
  toward the pointer. A step is 1.1 ms of simulated time, short enough for stiff springs to
  stay stable, so one frame runs up to 30 steps.
- **Knitting.** Points for stitches the carriage has not reached are fixed in place on the
  needles, where their loops are not drawn. As the carriage passes a needle, that column moves
  down by one row, the new stitch's loop grows, and the stitch under it is released into the
  hanging cloth.
- **Yarn.** The yarn is drawn from the cloth. Each stitch is one copy of a tube, and the
  vertex shader bends that tube into the shape of a knitted loop (the curve Leaf and Glaskin
  published in 1955), placing each point of the loop between the four cloth points nearest
  to it. The three plies of the yarn are a shading pattern on the tube.
- **Rendering.** A physical material with sheen for the wool, one light that casts shadows,
  then depth of field, bloom and a vignette.

## Files

- `index.html`: the page. There is no build step; serve the directory and open it.
- `app.js`: scene, simulation and rendering.
- `ui.js`: the panel (Preact) and the sound.
- `patterns.js`: the pattern generators.
- `vendor/`: three.js r187, minified with esbuild, the three.js addons the page imports,
  Preact 11 and HTM.
- `build.json`: the page fetches it past the cache on load and reloads itself when its value
  differs from `BUILD` in `index.html`, so a phone does not keep running an old copy. Change
  both together with every deploy.

## Testing

As of 2026-12-15 it has run only on a software renderer (Chromium with SwiftShader): knitting a
piece to the end, the words pattern, dragging the cloth, and phone and desktop window sizes.
It has not been run on a real GPU or on iOS.
