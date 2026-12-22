# Bergen and Alver

This page shows Bergen, Norway, and the coast north of it, with the municipality of Alver as far as the refinery at Mongstad, in 3D, to walk or fly
through. The ground, roofs and trees come from the laser survey
by Kartverket, the national mapping authority. The streets and building outlines come from OpenStreetMap, and the weather from MET Norway. Live at https://austegard.com/fun-and-games/bergen/

It needs a browser with WebGL 2. W, A, S and D move, E and Q go up and down, dragging looks around, and F switches between
walking and flying. A touch screen gets an on-screen stick. The Tours menu has guided tours, and the Ride menu has the
funicular, the cable car, boats and buses. Both menus have four bus trips from and to Flatøy, and ski runs down Ulriken, Fløyen and Håøy for Telemark skis or a snowboard.

The write-up and the scripts that build `data/` are in the
[experiments repository](https://github.com/oaustegard/experiments/tree/main/bergen). Its README
lists the [URL parameters](https://github.com/oaustegard/experiments#bergen--bergen-and-alver-from-open-survey-data-to-walk-and-fly-through).
Sources and licences are in [`data/LICENSE.md`](data/LICENSE.md).

To run the page locally, serve the root of this repository (`python3 -m http.server`) and open `/fun-and-games/bergen/`.

Every published change needs a new build id, such as `2026-12-22-h`, in `build.json` and in two places in `index.html`. A cached copy of the page reloads itself when its build id
differs from the one in `build.json`.
