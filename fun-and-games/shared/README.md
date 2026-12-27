# Code shared by the 3D maps of Bergen and Montgomery County

The pages in [`../bergen/`](../bergen/README.md) and [`../moco/`](../moco/README.md) load these modules. A change to one of them needs a new build id on both pages.

## Road edges

Each page has pictures of the ground with one pixel per metre, which is too coarse for the edge of a road seen from a bike. Near the camera the pages therefore draw the edges themselves, in one of two ways:

- **From outlines** (`edges.js`), lines that run along the edge of the asphalt or concrete. Both pages have them for their whole area. Those of `moco` come from surveys by Montgomery County and Washington, and outside those two from OpenStreetMap. Those of `bergen` are the roads of OpenStreetMap, moved to the surveyed kerbs of the national road database NVDB wherever it has them.
- **From middle lines** (`ways.js` and `kerbs.js`), with the width of each road and footpath, from OpenStreetMap. The pages use these until the outlines have loaded, and `bergen` also for the edges of its footpaths.

The files:

- `edges.js` draws the outlines of roads, driveways and sidewalks into a texture that reaches 256 m from the camera, or 128 m on a phone. Each point of an outline says whether the stretch up to the next point has a kerb. The outlines are files of 1 km². Those of `moco` are in the same bucket as its map blocks and are listed under `edges` in `moco/data/index.json`. Those of `bergen` are in `bergen/data/region/edges/`, listed in `bergen/data/region/index.json`.
- `raised.js` builds the kerbs near the camera from the same outlines, as strips of ground that rise 15 cm and slope back down behind the kerb. It also says how high the ground is lifted at a point, for whoever walks or rides there.
- `ways.js` loads the middle lines around the camera. They were taken from OpenStreetMap in advance and are stored as files, one for each square of 4 km, in `bergen/data/region/ways/` and `moco/data/ways/`. Those of `moco` are shifted to the middle of the surveyed roads.
- `kerbs.js` draws edges from those middle lines into a texture of the same kind, with a kerb and gutter where a street has a sidewalk. Such an edge lies at most 1.1 m from its place in the ground picture, so that a wrong width on the map cannot do much harm. Edges from outlines have no such limit.

With `?plain` in the page's address the road edges come from the ground pictures alone, for comparison.

## Cars

- `roads.js` reads the main roads from the page's `roads.bin.gz`.
- `fleet.js` moves the cars. They follow the main roads within 1,000 m of the camera, or 600 m on a phone, and turn into side streets where a main road ends. They keep their distance from each other, give way to cyclists and overtake them when the other lane is free. A car is added or removed only while it is out of the visitor's sight. Those near the limit of the distance are drawn smaller and smaller until they are gone.
- `cars.js` draws the cars and buses that `fleet.js` moves.

## Scripts

The scripts that make the files, and two checks of the traffic, are in the [experiments repository](https://github.com/oaustegard/experiments/tree/main/bergen/pipeline): `ways.py`, `check_fleet.mjs` and `check_page.cjs`. The outlines of `moco` come from `edges.py`, and their kerbs from `kerbs.py`, in [`moco/pipeline/`](https://github.com/oaustegard/experiments/tree/main/moco/pipeline). Those of `bergen` come from `kerbs.py` in [`bergen/pipeline/`](https://github.com/oaustegard/experiments/tree/main/bergen/pipeline).
