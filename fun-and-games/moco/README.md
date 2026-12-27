# Montgomery County and Washington

This page shows southern Montgomery County, Maryland, from Silver Spring west to Poolesville and White's Ferry and north to Sugarloaf Mountain, together with Northwest Washington, D.C., in 3D, to walk, fly or cycle
through. Live at https://austegard.com/fun-and-games/moco/

It needs a browser with WebGL 2. W, A, S and D move, E and Q go up and down, dragging looks around, and F switches between walking and flying. On a touch screen, dragging looks around, the stick at the bottom right moves you, and in the air two buttons at the bottom left take you up and down. To swap the sides, tick “Steer with the left thumb” in the Ride menu or in the speed menu (the button that shows the speed, such as 1×). The Map button, or M, opens a map to find an address or a place. The Places menu
jumps to landmarks. The Light menu sets the hour, season and weather. The Ride menu, or G, starts a road bike from where you are.

## Finding a place

The Map button opens a map with a search box. It finds house addresses ("7400 Wisconsin Ave"), streets, intersections ("Connecticut & Knowles"), neighbourhoods, and places such as schools, parks and shops. It also takes coordinates, or a Google Maps link that contains them. A tap on the map picks a spot too.

Three buttons then take you there: Fly here, which stops in the air close in front of the house, Walk, which puts you on the street in front of the place, and Ride, which starts a bike ride there. Outside the area with houses and streets there is only Fly here. A label with the name floats over the place until you press the ✕ on it.

If the search does not know a house number, the closest numbers on that street come up instead, or the whole street. Misspelled street names are not corrected.

The search runs in the browser, so nothing that is typed is sent anywhere.

## Rides

The Ride menu also takes a ride of your own: a GPX, TCX or JSON file (`{"name": ..., "points": [[lat, lon, metres], ...]}`, GeoJSON or Strava streams), a file dropped on the page, or a pasted track (GPX, JSON or an encoded polyline, Google's compact text form of a track). The bike then follows the ride and keeps to the right side of the
road. W pedals, Space keeps pedalling, A and D steer, S brakes, + and − change the power, and C switches between the view from behind and from the saddle. The speed comes from the power setting, the slope, the air and the tyres. Rides are kept in the browser's local storage and are not sent anywhere. `js/rides.js` reads the
formats, and `js/ride.js` moves the bike.

A ride of your own opens on the bike at its start, under a map of the whole route. The bike waits until Start riding is pressed. The ride is moved to the nearest road within 32 m that runs the same way, so a track on a trail close to a road ends up on the road. While riding, a small map in the corner shows the way and names the next turn. M or a click on it opens the large map again. A yellow sign stands on the far side of each turn, and usually another before it. `js/streets.js` finds the turns and draws both maps, and `js/signs.js` places the signs.
Six riders come along on such a ride (`js/peloton.js`). They keep your pace and wait when you stop. Riding close behind one of them takes less power. One of them is the Hulk, on a green bike.

Smart trainers are not supported yet. The `input` function of the class `Rider` in `js/ride.js` returns watts, steering and brake, and is the place to connect one.

A link that ends in `#ride=...` carries a whole ride. Browsers do not send that part of an address to the server, and the page removes it before its logging scripts run, so the ride stays private. `python3 rides.py link NAME` in the experiments repository's `moco/pipeline/` makes one.

## Houses and landmarks

Most houses have the outline and roof that were measured from the air, with made-up walls. In four blocks between Bethesda and Kensington they also follow public records: property assessments for brick or boards, storeys, porches and garages, an aerial photo for the colours of roofs, and county maps for driveways and front walks. Some chimneys were seen by the laser and the rest are guesses.
The blocks are `13_-4`, `14_-4`, `13_-5` and `14_-5`, named by the kilometres east and north of the map's origin.
Owners, prices and addresses are not in the data. The colours of bricks, boards, doors and shutters are made up.

In the code, the function `kit` in `js/cellwork.js` places doors, porches and chimneys, and the shader `WFS` in `js/world.js` draws brick, boards, stone and stucco.

`js/landmarks.js` holds nine landmarks built by hand: the Capitol, the White House, the Washington Monument, the Lincoln Memorial, the Kennedy Center, the National Cathedral, the Basilica of the National Shrine, the Washington D.C. Temple and the tower of the naval hospital in Bethesda. The laser survey leaves out the Capitol and the White House, so their heights and details are approximate.

## Files

`data/index.json` lists the blocks of 1 km² with the hash (a code computed from the contents) in each file name. The blocks themselves are in a public bucket, at the address in the `base` field of `index.json`, and load as the camera comes near.
`data/wide.bin.gz` and `data/sat.webp` are the coarse land outside the blocks, `data/homes.bin.gz` the houses seen from far away, `data/roads.bin.gz` the routes of the moving cars, and `data/streets.bin.gz` the names and middle lines of the streets, fetched with the first ride or the first look at the map. `data/ways/` has the middle lines and widths of all roads and footpaths, for the cars on side streets. The bucket also holds, for each block, the outlines of its roads, driveways and sidewalks, from which the page draws the edges and kerbs near the camera; `edges` in `index.json` lists them. Until they have loaded, the edges come from `data/ways/`. `data/find.bin.gz` (1.1 MB) holds the addresses and named places that the map searches, and is fetched the first time the map opens; the street names in the search come from `streets.bin.gz`. `js/find.js` does the search, `js/map.js` draws the map, and `js/finder.js` puts the two together with the search box and the buttons. `data/bodies/` holds the riders' body, which `js/body.js` draws; it is made in [`rider-bodies`](https://github.com/oaustegard/experiments/tree/main/rider-bodies). Sources and licences are in [`data/LICENSE.md`](data/LICENSE.md).
The scripts that build all of it, and the write-up, are in the [experiments repository](https://github.com/oaustegard/experiments/tree/main/moco).

To run the page locally, serve the root of this repository (`python3 -m http.server 8000`) and open `/fun-and-games/moco/`. Use port 8000: the bucket refuses most others, and then no blocks load.

Every published change needs a new build id, such as `2027-01-15-a`, in `build.json` and in the two places in `index.html` that contain the old one. A cached copy of the page reloads itself when its build id
differs from the one in `build.json`.

The sharp road edges near the camera and the moving cars are drawn by code that this page shares with the map of Bergen, described in [`../shared/README.md`](../shared/README.md).
`js/raised.js` builds the raised kerbs near the camera from the outlines of the roads. `js/turf.js` grows the blades of grass on lawns near the camera. The number of blades follows the level of detail, which the page sets from the frame rate. `?detail=low` in the address fixes the lowest level, with a coarser picture, fewer distant trees and no blades, and `?detail=high` the highest.
