# Code shared by the 3D maps of Bergen and Montgomery County

The pages in [`../bergen/`](../bergen/README.md) and [`../moco/`](../moco/README.md) load these modules. A change to one of them needs a new build id on both pages.

## Road edges

Each page has pictures of the ground with one pixel per metre, which is too coarse for the edge of a road seen from a bike. Near the camera the pages therefore draw the edges themselves, from two sources:

- **Outlines** are lines that run along the edge of the asphalt or concrete. The `moco` page has them for roads, driveways and sidewalks, from surveys by Montgomery County and Washington, and outside those two from OpenStreetMap. The 3D view of the [Ann Arbor map](../../deepzoom/ann-arbor-real-estate_README.md), which uses the code of `moco`, has them from the pavement lines and the map of paved surfaces of the City of Ann Arbor. The `bergen` page has them for roads: the lines of OpenStreetMap with a width that follows from the type of road and its lanes, moved to the surveyed kerbs of the national road database NVDB wherever it has them.
- **Middle lines** of roads and footpaths, with their widths, are made from OpenStreetMap. The pages use them until the outlines around the camera have loaded, and `bergen` also uses them for footpaths.

The files:

- `edges.js` draws the outlines into a texture that reaches 256 m from the camera, or 128 m on a phone. Each point of an outline says whether the stretch up to the next point has a kerb. The outlines are files of 1 km². Those of `bergen` are in `bergen/data/region/edges/`, and `edges` in `bergen/data/region/index.json` lists them. Those of `moco` are in a storage bucket outside this repository, described in the [README of that page](../moco/README.md), and `edges` in `moco/data/index.json` lists them. Those of Ann Arbor are in the same bucket, listed in `deepzoom/ann-arbor-3d/data/index.json`.
- `raised.js` makes the kerbs of the outlines stand 15 cm above the road, within about 90 m of the camera, or 60 m on a phone. It builds strips of ground that rise at the kerb and slope back down behind it, and tells how high the ground is lifted at a point, for whoever walks or rides there.
- `ways.js` loads the middle lines around the camera. They were taken from OpenStreetMap in advance and are stored as files, one for each square of 4 km, in `bergen/data/region/ways/` and `moco/data/ways/`. Those of `moco` are shifted to the middle of the surveyed roads.
- `kerbs.js` draws edges from the middle lines into a texture of the same kind. Where a street has a sidewalk it paints a kerb and a gutter, flat on the ground. Such an edge lies at most 1.1 m from its place in the ground picture, so that a wrong width on the map cannot do much harm.

With `?plain` in the page's address the road edges come from the ground pictures alone, which shows what this code adds.

## Cars

- `roads.js` reads the main roads from the page's `roads.bin.gz`.
- `fleet.js` moves the cars. They follow the main roads within 1,000 m of the camera, or 600 m on a phone, and turn into side streets where a main road ends. They keep their distance from each other, give way to cyclists and overtake them when the other lane is free. A car is added or removed only while it is out of the visitor's sight. Those near the limit of the distance are drawn smaller and smaller until they are gone.
- `cars.js` draws the cars and buses that `fleet.js` moves.

## Scripts

The scripts that make the files are in the [experiments repository](https://github.com/oaustegard/experiments):

- In [`bergen/pipeline/`](https://github.com/oaustegard/experiments/tree/main/bergen/pipeline), `ways.py` makes the middle lines and `kerbs.py` the outlines with their kerbs.
- In [`moco/pipeline/`](https://github.com/oaustegard/experiments/tree/main/moco/pipeline), `ways.py` makes the middle lines, `edges.py` the outlines, and `kerbs.py` finds their kerbs.

`check_fleet.mjs` and `check_page.cjs`, both in `bergen/pipeline/`, look for cars that appear, vanish or collide in view.
