# Sources and licences of the files in this folder and of the blocks

The blocks are the detailed squares of 1 km² that the page loads from a public bucket; `index.json` lists them.

| Source | Licence | Used in |
|---|---|---|
| [USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program), 1 m and 1/3 arc-second elevation | public domain | the ground in the blocks; `wide.bin.gz` |
| Montgomery County lidar of 2018, from [NOAA Digital Coast](https://coast.noaa.gov/digitalcoast/) | public domain | roofs and trees in the blocks in Maryland; `homes.bin.gz` |
| [District of Columbia](https://opendata.dc.gov), surface and terrain models from the laser survey of 2024 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | roofs and trees in the blocks in Washington; `homes.bin.gz` |
| [High Resolution Canopy Height Maps](https://registry.opendata.aws/dataforgood-fb-forests/) by Meta and the World Resources Institute | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | trees where no laser survey was used |
| © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and [Overture Maps Foundation](https://overturemaps.org) | [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | building outlines, roads, paths, water, land cover, lamps, signals and lane markings in the blocks; `roads.bin.gz`; `streets.bin.gz`; `homes.bin.gz`; `ways/` (middle lines, widths and types of roads and footpaths, from [Layercake](https://openstreetmap.us/our-work/layercake/), a copy of the map's data by OpenStreetMap US); the names of towns and neighbourhoods in `index.json` |
| [National Address Database](https://www.transportation.gov/gis/national-address-database) of the U.S. Department of Transportation, from the addresses dataset of Overture Maps | public domain | the addresses in `find.bin.gz`, the list that the page's map searches |
| The places dataset of [Overture Maps](https://overturemaps.org), with data from Meta, Microsoft, BrightQuery, Uberall, DAC, PinMeTo, OpenTravel Alliance, Birdeye and RenderSEO | [CDLA Permissive 2.0](https://cdla.dev/permissive-2-0/) | the shops, schools, parks and other places in `find.bin.gz` |
| Foursquare, from the same places dataset. Its notice: “Copyright 2024 Foursquare Labs, Inc. All rights reserved.” Overture changed the data to its own format | [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) | the same places |
| AllThePlaces, from the same places dataset | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | the same places |
| [Maryland Real Property Assessments](https://opendata.maryland.gov/resource/ed4q-f8tm), Maryland Department of Planning and State Department of Assessments and Taxation (SDAT) | public domain | wall material and storeys of the houses in the blocks `13_-4`, `14_-4`, `13_-5` and `14_-5`, between Bethesda and Kensington |
| [MD iMAP](https://imap.maryland.gov), the map service of Maryland's Department of Information Technology (DoIT), with the Department of Planning and SDAT: the assessors' lists of porches and garages, lot outlines, and the aerial photo of 2023 | no licence named; offered to the public "as is" | the same houses: porches and garages, and the colours of roofs and driveways. The photo itself is not included |
| [Montgomery County Planning Department](https://montgomeryplanning.org): driveways, sidewalks, patios, pools and road surfaces | free to copy, modify and distribute with this credit | paved ground in the same four blocks |
| Contains modified Copernicus Sentinel data 2024–2026 | [Copernicus Sentinel terms](https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice): free use with this credit | `sat.webp`; ground colours and tree types in the blocks |

A block combines several sources. Anyone reusing one should credit every source that the table lists for blocks. The OpenStreetMap-derived data in the blocks is a derived database, shared under the ODbL.

The page fetches the weather from [MET Norway](https://www.met.no), which publishes its forecasts under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

`bodies/`: the riders' body, derived from [GNM Body v4.0](https://github.com/google/GNM) by Google, Apache License 2.0. The licence is in [`bodies/LICENSE`](bodies/LICENSE) and the changes in [`bodies/NOTICE`](bodies/NOTICE).
