# Data and methodology

The openly licensed data sources below remain separate from the application code. Embedded metadata contains direct source links for the places. Run `python3 build.py --extract extracted-data` to obtain the separate datasets.

## Police records

- [Police.uk data downloads](https://data.police.uk/data/) and [publication methods](https://data.police.uk/about/). Street-level files retrieved on 15 December 2026. The data covers the Metropolitan Police and City of London Police for November 2023 through October 2026. The British Transport Police series was incomplete and is excluded.
- [MPS recorded crime by geography](https://data.london.gov.uk/dataset/mps-recorded-crime-geographic-breakdown-exy3m) supplies the independent borough and ward summaries. Personal property robbery by borough covers 32 boroughs from December 2024 through November 2026. Grey indicates unavailable coverage in the City of London. Colour bands use monthly reports per square kilometre. The ward table uses two fixed rolling years ending in October and November 2026.
- Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).

Within each force and month, duplicate non-empty crime IDs with the same month, category, coordinates and LSOA code were removed. Blank IDs were retained. The included rows have London LSOA names and usable coordinates. Public positions are anonymised. No attempt is made to infer exact incident locations.

The 36-month street snapshot contains 3,388,194 records including antisocial behaviour. The default view shows 30,495 robbery records in November 2025 through October 2026. Street robbery includes business and personal property. The 13-category crime total excludes antisocial behaviour. The published category for criminal damage and arson shows a discontinuity from May 2026. Interpret trend changes carefully.

## Interpretation

Month columns show counts for the current category and area. Bars start at zero. Comparisons use one common scale for all four counts. The 1 km circle includes the 500 m circle. Circles can overlap, and records in an overlap appear in both place counts. Overlap labels show the number of records meeting both radius tests for the active months and category. For an overlapping pair, the distinct count is the sum of the two bars minus this overlap, at the same radius. Point statistics use a WGS84 local tangent-plane approximation. Borough filters apply to the area overview. Point statistics cross borough boundaries within Greater London.

The donut displays up to four leading categories plus the remainder. Shares use all 13 crime categories at the selected radius or borough. A zero total is shown as an empty state. Year-over-year changes require the same months in the previous year, up to 12 months. A zero starting count is reported as a count instead of a percentage.

The heatmap uses a compact smoothing kernel with an approximately 185 m radius constrained to 9–135 display pixels. Grid cells measure about 250 m. Opacity is a linear display control. The tone curve compresses large values and applies the same transform across the viewport. Colour thresholds vary with period, category and zoom. Use the numeric bars to compare counts.

[London Councils, page 111](https://www.londoncouncils.gov.uk/sites/default/files/2025-12/leaders_committee_-_9_december_2025_-_agenda_and_papers_1_0.pdf#page=111) provides rounded 2024 resident population estimates. Approximate [borough areas](https://en.wikipedia.org/wiki/List_of_London_boroughs) are rounded to 0.1 km². Visitor volume and trip frequency are not measured.

## Geography

- [London boroughs via Vega](https://vega.github.io/vega-datasets/datasets/london_boroughs/) under OGL v3.0, with simplified boundaries. Contains National Statistics data and Ordnance Survey data © Crown copyright and database right 2015.
- [London Tube lines via Vega](https://vega.github.io/vega-datasets/datasets/london_tube_lines/) are selected lines from OpenStreetMap. They provide orientation and do not cover the entire network.
- © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The OpenStreetMap extracts and derived geographic database are provided under the [Open Database Licence 1.0](https://opendatacommons.org/licenses/odbl/1-0/). [Geofabrik London](https://download.geofabrik.de/europe/united-kingdom/england/greater-london.html), 17 December 2026, SHA256 `96565153484e5edea32963aaa8d456659ead510ad022364a27bb24dbcf78c74a`. The coverage outline uses [Greater London relation 175342](https://www.openstreetmap.org/relation/175342), version 218.
- 602 public rail station features within the outer boundary. Selected tagged station nodes and ways for Underground, DLR, Overground, Elizabeth line and National Rail. Multiple features can represent one interchange. Stations use mapped points or building bounds centres rather than individual exits. Coverage is a snapshot.
- 32 indoor climbing gyms, 42 parks and 70 landmarks or neighbourhood reference points. Version 0.9.2 adds 64 searchable landmarks from the same Geofabrik snapshot. Each additional point links to its OSM node, way or relation. Ways use the bounds centre and relations use the centre of the combined outer-way bounds. These are location references, not entrances. Chinese search aliases include translations. Per-place attribution is available in the map and extracted JSON. Venue names and addresses were checked against operator pages. Sources include OpenStreetMap, Mapcarta, venue directions, park management pages and [Postcodes.io](https://postcodes.io/docs/licences/). Rhino Boulder and Yellow Spider use postcode centres. Each is labelled on the map. White Spider and Yellow Spider have 1 km circles extending beyond the coverage boundary.
- Great Britain postcode information includes Ordnance Survey and National Statistics data © Crown copyright and database right 2025, and Royal Mail data © Royal Mail copyright and database right 2025.

## Online services

[GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) records the IP address of website visitors for security. Language and saved place names, types and coordinates use the current browser’s local storage. The app does not synchronise them across visitors or devices. A new route does not trigger a request until the user asks for directions.

- [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) 5.6.2 is loaded with SHA-384 subresource integrity via jsDelivr for the vector map. Map tiles from [OpenFreeMap](https://openfreemap.org/) with [OpenMapTiles](https://openmaptiles.org/) and OpenStreetMap attribution. The map requests visible tiles over the network. Basemap tiles are not bundled.
- Built-in names are searched locally. Online lookup and unmatched submissions may send search text to [Photon](https://github.com/komoot/photon) or a postcode to [Postcodes.io](https://postcodes.io/). These are shared services. Review their current policies and provide suitable capacity before high-volume use.
- Powered by TfL Open Data. [Terms](https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service) and [developer portal](https://api-portal.tfl.gov.uk/). When the visitor requests a journey, the start and destination coordinates are sent to TfL. Travel time uses London time. The Google Maps directions link sends coordinates when opened. Current journey results vary. Never commit a private API key to a public client.

## Data format

The HTML stores one shared coordinate table for 60,152 unique borough/coordinate combinations. Each entry in the base64 locations block starts with a borough byte followed by signed, zigzag-coded latitude and longitude deltas in millionths of a degree, using unsigned base-128 varints. The points, middle and early blocks follow this order. Each starts a point with its record count as an unsigned varint, including zero for absent points. Tokens 0–167 are deltas from the preceding month/category code, initialised to zero for each point. Tokens 168–255 repeat the last code another 2–89 times. The Python extractor restores and validates the original yearly binary blocks without changing a record. Their digests match the 0.9.1 extracts.

Extracted `early.bin`, `middle.bin` and `points.bin` contain consecutive 12-month blocks starting in November 2023, 2024 and 2025. Each little-endian record group starts with latitude and longitude in millionths of a degree (two signed 32-bit values), a zero-based borough index (one byte) and a count (unsigned 16-bit). The following bytes encode incident records. Divide each by 14 using integer division for the zero-based month within the block. The remainder is the category index. Refer to `names.json`, `cats.json` and `history.json` for labels and monthly totals. Geographic locations are in `pois.json` and `parks.json`. The outer boundary, illustrative tube lines and borough graphics are in `outer.json`, `tube.json` and `bor.json`.
