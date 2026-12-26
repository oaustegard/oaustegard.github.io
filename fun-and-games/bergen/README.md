# Bergen and Alver

This page shows Bergen, Norway, with its seven mountains, and the coast north of it, with the municipality of Alver as far as the refinery at Mongstad, in 3D, to walk, fly, cycle or ski
through. The ground, roofs and trees come from the laser survey
by Kartverket, the national mapping authority. The streets and building outlines come from OpenStreetMap, and the weather from MET Norway. Live at https://austegard.com/fun-and-games/bergen/

It needs a browser with WebGL 2. W, A, S and D move, E and Q go up and down, dragging looks around, and F switches between
walking and flying. A touch screen gets an on-screen stick for the right thumb, or for the left one if that is chosen in the Speed or Bike menu. The Tours menu has guided tours and four bus trips to and from Flatøy, an island 15 km north of the city. The Ride menu has the
funicular Fløibanen, the cable car Ulriksbanen, boats and buses. The Light menu sets the hour, season and weather. The Bike menu, which is called
Ski when the season is winter, starts a ride on Telemark skis or a snowboard in winter, and on a mountain bike or a road bike in the other seasons. The road bike stays on the roads and starts on the nearest one, if there is one within 1.5 km.
The others start where you are, on one of 65 named hilltops, or at the top of a laid-out run: Ulriken and Fløyen for skis and the snowboard, Håøy for the mountain bike too. The Bike menu also has two courses of the 2017 cycling world championships in Bergen, one lap of the road race and the men's time trial. They are ridden on the road bike, with other riders on the road and spectators along it, and choosing one in winter changes the season to summer. G also starts a ride, and the About text on the page lists the keys.

The Bike menu has a riding assist, on by default, for riding outside the race courses. It steers the mountain bike round walls, trees and the water's edge and brakes when there is no way through, and it steers the road bike back when it heads for the edge of the road. Holding the steering fully to one side overrides it. The code is in `js/assist.js`.

Near Flatøy a row of buttons at the top shows the island as it was in 1931, 1947, 1984 or 1996, and the button Today goes back. `js/past.js` makes the changes to today's Flatøy, from the files in `data/flatoy/past/`.

The write-up and the scripts that build `data/` are in the
[experiments repository](https://github.com/oaustegard/experiments/tree/main/bergen). The README at the
root of that repository lists the [URL parameters](https://github.com/oaustegard/experiments#bergen--bergen-and-alver-from-open-survey-data-to-walk-and-fly-through).
Sources and licences are in [`data/LICENSE.md`](data/LICENSE.md).

To run the page locally, serve the root of this repository (`python3 -m http.server`) and open `/fun-and-games/bergen/`.

Every published change needs a new build id, such as `2026-12-23-b`, in `build.json` and in the two places in `index.html` that hold the old one. A cached copy of the page reloads itself when its build id
differs from the one in `build.json`.

## Road edges and moving cars

`../shared/` holds what this page and the page of Montgomery County (`../moco/`) both use. `ways.js` fetches the middle lines and widths of roads and footpaths from OpenStreetMap in tiles of 4 km (`data/region/ways/`). `kerbs.js` draws the edges of the ones near the camera into a small map,
and the ground shader takes the road's edge from it, at most 1.1 m from where the ground picture has it. `?plain` in the address switches this off. `fleet.js` drives every car: it keeps its lane and distance, gives way to cyclists, and drives on into the next road.
A car is added or taken away only where the last picture did not show it, or at the edge of the area with traffic, where it has shrunk to nothing. `cars.js` draws them.
