# Sources and licenses of the files in this folder and of the blocks

The blocks are the detailed squares of 1 km² that the 3D view loads from a public bucket; `index.json` lists them and has the bucket's address.

The files here: `wide.bin.gz` distant ground, `sat.webp` its picture, `homes.bin.gz` distant buildings, `roads.bin.gz` roads for traffic, `streets.bin.gz` street names and lines, `ways/` roads and paths near the viewer.

| Source | License | Used in |
|---|---|---|
| [USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program): the laser survey of Washtenaw County of 2017, and 1 m and 1/3 arc-second elevation | public domain | ground, roofs, building heights and trees in the blocks; `wide.bin.gz`; `homes.bin.gz` |
| © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and [Overture Maps Foundation](https://overturemaps.org) | [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | building outlines, roads, paths, water, land cover, lamps, signals and lane markings in the blocks; `roads.bin.gz`; `streets.bin.gz`; `homes.bin.gz`; `ways/` |
| [City of Ann Arbor](https://www.a2gov.org) map services: aerial photos of 2015, 2018, 2020, 2023, 2024, 2025 and 2026, the map of paved surfaces, lines along the edges of the pavement, building outlines, and the year built and living space of each lot | no license named; ask the city before reusing its data | colors of roofs and of large buildings, heights of buildings newer than 2017, edges and curbs of streets, driveways, sidewalks, and the ages used to guess the colors of houses without a street photo. The photos are not included, and neither are owners, prices or addresses |
| [Ann Arbor District Library](https://aadl.org): Steve Jensen's street photos of Ann Arbor houses, 2013 to 2026, and the library's [Aerial Updates](https://aadl.org/aerialupdates) of 2023 | photos under [CC BY-NC-SA](https://creativecommons.org/licenses/by-nc-sa/4.0/) | wall colors and materials of houses, and the shapes and colors of the landmarks. The photos are not included |
| [High Resolution Canopy Height Maps](https://registry.opendata.aws/dataforgood-fb-forests/) by Meta and the World Resources Institute | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | trees where no laser survey was used |
| Contains modified Copernicus Sentinel data 2024–2026 | [Copernicus Sentinel terms](https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice): free use with this credit | `sat.webp`; ground colors and tree types in the blocks |

A block combines several sources. Anyone reusing one should credit every source that the table lists for blocks. The OpenStreetMap-derived data in the blocks is a derived database, shared under the ODbL.

The landmark models in `../landmarks.js` and the reading room in `../reading-room.js` were made by hand for this page. They contain no photographs.
