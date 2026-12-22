# Bergen and Alver

This page shows Bergen, Norway, and the coast north of it, with the municipality of Alver as far as Mongstad, in 3D, to walk or fly
through. The ground, roofs and trees come from Kartverket's national laser survey, the streets and building outlines from OpenStreetMap, and the weather from MET Norway. Live at https://austegard.com/fun-and-games/bergen/

It needs a browser with WebGL 2. W, A, S and D move, E and Q go up and down, dragging looks around, and F switches between
walking and flying. A touch screen gets an on-screen stick. The Tours and Ride menus have runs down Ulriken, Fløyen and Håøy on Telemark skis or a snowboard.

The write-up and the scripts that build `data/` are in the
[experiments repository](https://github.com/oaustegard/experiments/tree/main/bergen), where the page started. Its README
lists the [URL parameters](https://github.com/oaustegard/experiments#bergen--bergen-and-alver-from-open-survey-data-to-walk-and-fly-through).
Sources and licences are in [`data/LICENSE.md`](data/LICENSE.md).

`build.json` and the two build ids in `index.html` must change together. A cached copy of the page reloads itself when its build id
differs from the one in `build.json`.
