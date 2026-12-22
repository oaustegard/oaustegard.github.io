# Sources and licences of the files in this folder

| Source | Licence | Used in |
|---|---|---|
| © [Kartverket](https://hoydedata.no), terrain and surface models | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | `terrain.bin.gz` (ground mesh), `height.bin.gz` (ground heights for walking), `trees.bin.gz`; roof shapes in `buildings.bin.gz`; parked cars, moored boats and heights in `scene.json` |
| © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) | [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | `groundA.webp`, `groundB.webp` and `flatoy/hill.webp` (roads, paving, lawns, footpaths); footprints and some colours in `buildings.bin.gz`; tracks, roads, piers, lakes and lamps in `scene.json` |
| [Entur](https://developer.entur.org), national journey planner | Norwegian Licence for Open Government Data (NLOD) | bus routes in `scene.json` |
| Contains modified Copernicus Sentinel data 2019–2025 | [Copernicus Sentinel terms](https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice): free use with this credit | `mid.jpg` and `far.jpg` (ground colours around the centre and out to the horizon); tree types in `flatoy/trees.bin.gz` |
| ["Brygge Norway 2005-08-18"](https://commons.wikimedia.org/wiki/File:Brygge_Norway_2005-08-18.jpg) by Gerd A.T. Mueller, cropped and straightened | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | `bryggen.webp`, which is shared under the same licence |
| ["View of Bergen from Fløyen"](https://commons.wikimedia.org/wiki/File:2023-07-01-View_of_Bergen_from_Fl%C3%B8yen-6713.jpg) by Superbass | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | sampled wall and roof colours in `buildings.bin.gz` |

`buildings.bin.gz` and `scene.json` combine several sources. Anyone reusing one of them whole should credit every source listed for
it. The OpenStreetMap-derived data in them is a derived database, shared under the ODbL.

The folder `flatoy/` has the files for Flatøy, an island north of Bergen, and the floating bridge that leads there. Each has the same
sources from Kartverket, OpenStreetMap and Copernicus Sentinel as the Bergen file of the same name, and `hill.webp` exists only there.
The paragraph above applies to them too. They contain nothing from the two photographs.
