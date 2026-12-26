# Sources and licences of the files in this folder

| Source | Licence | Used in |
|---|---|---|
| [GNM Body v4.0](https://github.com/google/GNM) by Google, a statistical model of the human body | [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) | the riders, hikers and skaters in `bodies/`; `bodies/NOTICE` lists the changes |
| © [Kartverket](https://hoydedata.no), terrain and surface models | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | `terrain.bin.gz` (ground mesh), `height.bin.gz` (ground heights for walking), `trees.bin.gz`; roof shapes in `buildings.bin.gz`; parked cars, moored boats and heights in `scene.json`; in `flatoy/`, `relief.webp` (slopes and bare rock), `rough.webp` (undergrowth) and `pond.bin.gz` (the ground around a pond) |
| © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) | [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | `groundA.webp`, `groundB.webp` and `flatoy/hill.webp` (roads, paving, lawns, footpaths); footprints and some colours in `buildings.bin.gz`; tracks, roads, piers, lakes and lamps in `scene.json`; `region/ways/` (middle lines, widths and types of roads and footpaths) |
| [Entur](https://developer.entur.org), national journey planner | Norwegian Licence for Open Government Data (NLOD) | bus routes in `scene.json`; the bus trips in `region/trips.bin.gz` |
| Contains modified Copernicus Sentinel data 2019–2025 | [Copernicus Sentinel terms](https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice): free use with this credit | `mid.jpg` and `region/sat.webp` (ground colours around the centre and out to the horizon); ground colours and tree types in the files of `region/`; tree types in `trees.bin.gz` and `flatoy/trees.bin.gz` |
| ["Brygge Norway 2005-08-18"](https://commons.wikimedia.org/wiki/File:Brygge_Norway_2005-08-18.jpg) by Gerd A.T. Mueller, cropped and straightened | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | `bryggen.webp`, which is shared under the same licence |
| ["View of Bergen from Fløyen"](https://commons.wikimedia.org/wiki/File:2023-07-01-View_of_Bergen_from_Fl%C3%B8yen-6713.jpg) by Superbass | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | sampled wall and roof colours in `buildings.bin.gz`, and of some houses near the centre in the files of `region/` |
| 64 aerial photographs of Flatøy, 21 June 1996 ([one of them](https://www.nb.no/items/URN:NBN:no-nb_digifoto_AE0100049716_1376); the others are listed in [`wideroe.json`](https://github.com/oaustegard/experiments/blob/main/bergen/pipeline/wideroe.json) by the last number in that address), by Fjellanger Widerøe, from the National Library of Norway | public domain, according to the library | sampled wall and roof colours in `flatoy/buildings.bin.gz` and `region/homes.bin.gz` |
| © [Kartverket](https://www.kartverket.no/api-og-data/vilkar-for-bruk), historical maps: the 1:25,000 sheet surveyed 1926 to 1931 and its 1947 revision, and the 1:50,000 sheet field-checked in 1984 (ids 6598, 6599 and 12163) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | houses, roads, woods and shore of earlier years in `flatoy/past/` |
| © [Kartverket](https://www.kartverket.no/api-og-data/vilkar-for-bruk), footpaths and tracks on the topographic map | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | the course of some paths and drives in `flatoy/groundA.webp`, `flatoy/groundB.webp` and `flatoy/past/` |
| © [Kartverket](https://kartkatalog.geonorge.no/metadata/24d7e9d1-87f6-45a0-b38e-3447f8d7f9a1), building register (Matrikkelen - Bygningspunkt) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | which buildings stood in 1984 and 1996 in `flatoy/past/` |
| © Norwegian Institute of Bioeconomy Research (NIBIO), [forest map SR16](https://www.nibio.no/tema/skog/kart-over-skogressurser/skogressurskart-sr16) | [NLOD 1.0](https://data.norge.no/nlod/en/1.0) | which trees are spruces, in `trees.bin.gz`, `flatoy/trees.bin.gz`, `flatoy/past/` and the files of the 2 km squares in `region/` |
| © [Kartverket](https://api.kartverket.no/eiendom/v1/), land register (Matrikkelen) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | the boundary of the farm Austegarden, on Flatøy, whose evergreens are all drawn as spruces by local account, in `flatoy/trees.bin.gz` and `flatoy/past/` |
| Riksantikvaren (Directorate for Cultural Heritage), [SEFRAK register of old buildings](https://kartkatalog.geonorge.no/metadata/93f06149-037c-48cf-b294-d166f65b6838) | [NLOD 2.0](https://data.norge.no/nlod/en/2.0) | old houses that stood in 1931 and 1947, and the size of some that are gone, in `flatoy/past/` |

`buildings.bin.gz` and `scene.json` combine several sources. Anyone reusing one of them whole should credit every source listed for
it. The OpenStreetMap-derived data in them is a derived database, shared under the ODbL.

`uci.json` has the courses of the road race and the men's time trial of the 2017 UCI Road World Championships. It holds the streets of OpenStreetMap that the races followed, at heights from Kartverket's survey, and carries the licences that the table gives for OpenStreetMap and Kartverket.
Which streets those are was found with the traces on cyclingstage.com, which are not in the file.

The folder `flatoy/` has the files for Flatøy, an island north of Bergen, and the floating bridge that leads there. Each file there has the
same sources from Kartverket, OpenStreetMap and Copernicus Sentinel as the file of the same name for the centre of Bergen, listed
above. Which trees in `flatoy/trees.bin.gz` are evergreen comes from Copernicus Sentinel, and which of those are spruces also from the forest map and the land register. The colours of 145 buildings in `flatoy/buildings.bin.gz` come from the aerial photographs of 1996. Neither of the two photographs of Bergen was used for the folder. `hill.webp`, which exists only in `flatoy/`, shows the ground on Håøy, the hill on the island. What is said above about reusing `buildings.bin.gz` and `scene.json` applies to the files of those names in `flatoy/` too.

The folder `flatoy/past/` has what differs from today in 1931, 1947, 1984 and 1996. Its pictures and scenes are the files of `flatoy/` changed by the historical maps, the building register, the SEFRAK register, the forest map and the land register in the table, so they carry the licences of those sources and of the files in `flatoy/`. Which houses stood in 1996 was checked against the aerial photographs by Fjellanger Widerøe in the table. `flatoy/past/cells.json` has one digit for every house in the squares around Flatøy: 1 if it stood in 1931, 2 if by 1947, 3 if by 1984, 4 if by 1996, and 5 if it is newer.

The boats, ferries, steps and boathouses at Flatøy, the white farmhouse, the barn and the rocky shore there are drawn by code in `js/ferries.js`, `js/shore.js`, `js/farmhouse.js`, `js/barn.js` and `js/rocks.js`. Their sizes and routes come from ship lists, newspapers, registers and photographs, which are listed in [`boats.md`](https://github.com/oaustegard/experiments/blob/main/bergen/results/boats.md). None of those pictures is on the page. The outlines of the quays in `flatoy/scene.json` were traced from Kartverket's topographic map, CC BY 4.0.

The folder `region/` has the rest of the land on the page, as far north as Mongstad, cut into squares of 2 km. A file such as `-7_14.bin.gz` holds one
square, named by its column and row counted from the centre of Bergen: ground, roofs, trees, lakes, bridges, street lamps and boats. `wide.bin.gz` has the hills beyond them, `homes.bin.gz` the houses
as seen from far away, `roads.bin.gz` the main roads, `ways/` the lines of all roads and footpaths in squares of 4 km, and `index.json` the list of squares and the place names.
`rail.bin.gz` has the railway and light rail tracks from OpenStreetMap, with the wagons, containers and coaches that the survey shows on them.
`trips.bin.gz` has the roads and stops of four bus trips from Entur, laid on the roads of OpenStreetMap at the heights of the survey.
`runs.json` has the routes of the two ski runs and of the path down Håøy, worked out from the survey and from the buildings, water, paths and railway of OpenStreetMap.
In all the files of `region/`, terrain, roofs and
trees are from Kartverket; footprints, roads, water, lamps and place names are from OpenStreetMap; ground colours are
from Copernicus Sentinel, and so is whether a tree is leafy, spruce or pine, together with the forest map. Each file in `region/` carries the licences that the table gives for its sources. In `region/`, too, the colours of some houses
near the centre of Bergen were sampled from "View of Bergen from Fløyen", and those of the 145 buildings at Flatøy in `homes.bin.gz` from the aerial photographs of 1996.

The page fetches the weather from [MET Norway](https://www.met.no), which publishes its forecasts under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
