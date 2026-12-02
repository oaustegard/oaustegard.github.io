# Self-Painting SVG

Turn any picture into a single animated SVG that sketches itself in charcoal, paints itself in, then falls apart and starts over.

![Self-Painting SVG](https://austegard.com/images/self-painting-og.jpg)

**[Live](https://austegard.com/fun-and-games/self-painting.html)** | **[Source and write-up](https://github.com/oaustegard/experiments/tree/main/svg-timeline)**

## What it does

1. **Traces the picture** into flat patches of color: k-means color clustering (on the GPU through WebGPU when available, plain JavaScript otherwise), then pixel-edge tracing into smooth curves. Neighboring patches share their borders exactly, so no gaps show between them.
2. **Gives every patch a time**: back to front by depth (the default), from the edges toward a focus, or big forms first and then a sweep. The charcoal underdrawing follows the same order: with depth or a focus it outlines the picture's main shapes, far or peripheral ones first; with the sweep it draws soft color edges left to right.

   **Back to front.** A small depth model (Depth Anything V2 Small, 25M parameters, run in the browser by transformers.js) guesses how near each patch is, and the paint goes on far to near: sky first, then hills, the town, and the tree in front last. Within a depth band, larger patches go first. The model downloads once (26–50 MB) and the browser keeps it. Patches that land in the same fifth of a second share one animation.
3. **Writes the timeline as CSS keyframes** inside the SVG. The downloaded file needs no JavaScript and plays in any modern browser, as an image or inline.

The 34-second loop, by default:

| 0–3 s | 2–17 s | 17–24 s | 24–30 s | 31–33 s |
|---|---|---|---|---|
| charcoal underdrawing draws on | paint lands | the finished picture holds | the paint falls off the sketch | the sketch erases itself |

## Controls

- **Choose a picture**, or drop one on the stage. **Starry Night** reloads the sample.
- **Detail**: 24, 40 or 56 colors.
- **Loop**: the loop length in seconds, any whole number from 4 to 120 (34 by default). Every beat scales with it.
- **Order**: back to front by depth (the default), or the original order: large forms first, then a left-to-right sweep. The sweep needs no model download.
- **Ending**: the paint falls off and the whole thing loops (the default), or it plays once and stops on the finished painting. The downloaded animated file does the same. **Replay** starts it again.
- **Focus**: a point (click the picture to place it; **Focus size** sets its radius) or the faces MediaPipe finds (the point is the fallback when there are none). Away from the focus the picture is softened before tracing, so it turns into fewer, larger patches while the focus keeps its detail (**Simplify outside** turns that off). The **edges to the focus** order paints from the periphery inward, so the subject lands last. This is the alternative to depth for pictures where the depth model can't tell front from back, as in many paintings.
- **Shapes**: traced patches (the default), or primitives: every patch as the ellipse, or the rectangle, with the same center, size and slant, or "primitives where they fit", which uses whichever of the three covers a patch best, wherever it covers at least the **Fit ≥** share of it (overlap measured as intersection over union, 0.6 by default; lower it toward 0.1 to turn nearly everything into primitives), and traces the rest. In the all-ellipse, all-rectangle and all-triangle modes a large, sprawling patch stays traced, since its primitive would bury its neighbors; in the fit mode the threshold decides.
- **Layers** (the panel beside the picture): the patches grouped into **shapes**, **depth + color** layers, **depth** layers, or **color families** (4, 6 or 8 groups of similar hue, so one color well turns every blue green), or the picture's single **colors**. The second menu lists the layers far to near or **by color**, around the color wheel with grays last. Shapes join neighboring patches of similar depth and color step by step until 4, 8, 12 or 16 are left, so in Starry Night the cypress is one shape. Each row has a small picture of that layer alone, a box that hides it, a color well that shifts every color in the layer together (it starts at the layer's average color; the shift is made in OKLab, so light and dark patches keep their difference), and ↺ to undo. Click the pictures or names of two or more layers and **Merge** joins them into one layer (say, two shapes that are both the tree); ⤫ splits it again. Hovering a row dims everything else. The downloads include the changes.
- **The address bar** carries every setting and layer change as it happens, so a link reproduces the effect. Layers are numbered far to near, so "shape 7 of 8 in red" means the same thing on any picture: pick another picture and the changes apply to it. **Copy link** copies it. **From a web address** loads a picture whose server allows cross-origin use (Wikimedia's does), and that address goes in the link too; a picture from your computer stays on your computer.
- **Size**: the longest side the picture is traced at (700, 1000 or 1400 px). Larger means more patches, a bigger file and slower playback.
- **Paint it** re-runs with the current settings.
- **Download**: the animated file or just the finished picture, each as `.svg` or `.svgz` (the same file gzipped, about a quarter of the size). The finished picture has no animation and no sketch. **Web Tile .tile** packs the animated painting as a [Web Tile](https://webtil.es/), a small app that runs inside posts and chats without network access; open it at [make.webtil.es](https://make.webtil.es/) to preview it, or publish it at [appmosphe.re](https://appmosphe.re/publish).
- The **scrubber** pauses the animation and jumps to any moment. The labels under it mark the beats.

Nothing is uploaded; the whole thing runs on the page.

## Notes

- A medium-size picture comes out around 0.8–1.1 MB, or 220–300 KB gzipped.
- With "reduce motion" turned on, the file shows the finished picture.
- Inspired by [svjeez](https://github.com/saiashirwad/svjeez) by Sai Ashirwad, which compiles hand-written TSX scenes into animated SVG. This page starts from a picture instead.

## Credits

- Back-to-front order: prompted by [Baidu's Unlimited-SVG](https://huggingface.co/baidu/Unlimited-SVG), whose layer order a small depth model predicts ([write-up](https://github.com/oaustegard/experiments/tree/main/unlimited-svg)).
- Depth: [Depth Anything V2 Small](https://huggingface.co/depth-anything/Depth-Anything-V2-Small-hf) (Apache-2.0) via [Transformers.js](https://huggingface.co/docs/transformers.js) and the [onnx-community export](https://huggingface.co/onnx-community/depth-anything-v2-small).
- Color shifts: [OKLab](https://bottosson.github.io/posts/oklab/) by Björn Ottosson.
- Faces: Google's [MediaPipe face detector](https://ai.google.dev/edge/mediapipe/solutions/vision/face_detector) (Apache-2.0); focus maps after [image-to-wgsl](https://github.com/oaustegard/experiments/tree/main/image-to-wgsl).
- Web Tile format: [Web Tiles](https://webtil.es/) and [DASL](https://dasl.ing/) by Robin Berjon and contributors; the `.tile` writer matches their `@dasl/tile-writer`.
- Primitive drawings: in the spirit of Michael Fogleman's [primitive](https://github.com/fogleman/primitive).
- Inspired by [svjeez](https://github.com/saiashirwad/svjeez) by Sai Ashirwad; tracer from [image-to-svg](https://github.com/oaustegard/claude-skills/tree/main/image-to-svg).
