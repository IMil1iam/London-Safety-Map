# Data and methodology

The openly licensed data sources below remain separate from the application code. Embedded metadata contains direct source links for the places. Run `python3 build.py --extract extracted-data` to obtain the separate datasets.

## Police records

- [Police.uk data downloads](https://data.police.uk/data/) and [publication methods](https://data.police.uk/about/). Street-level files retrieved on 15 December 2026. The data covers the Metropolitan Police and City of London Police for November 2023 through October 2026. The British Transport Police series was incomplete and is excluded.
- [MPS recorded crime by geography](https://data.london.gov.uk/dataset/mps-recorded-crime-geographic-breakdown-exy3m) supplies the independent borough and ward summaries. Personal property robbery by borough covers 32 boroughs from December 2024 through November 2026. Grey indicates unavailable coverage in the City of London. Colour bands use monthly reports per square kilometre. The ward table uses two fixed rolling years ending in October and November 2026.
- Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).

Within each force and month, duplicate non-empty crime IDs with the same month, category, coordinates and LSOA code were removed. Blank IDs were retained. The included rows have London LSOA names and usable coordinates. Public positions are anonymised. No attempt is made to infer exact incident locations.

The 36-month street snapshot contains 3,388,194 records including antisocial behaviour. The default view shows 30,495 robbery records in November 2025 through October 2026. Street robbery includes business and personal property. The 13-category crime total excludes antisocial behaviour. The published category for criminal damage and arson shows a discontinuity from May 2026. Interpret trend changes carefully.

## Interpretation

In the filtered Police.uk series, criminal damage and arson reports fell from 4,327 in April 2026 to 243 in May and were 230 in October. The underlying files show the same break after filtering. The cause has not been established. The preview retains the observed counts and flags the affected category. It hides year-on-year percentages for that category when the comparison straddles May 2026. Counts from a separate source should not be used to fill the series.

The embedded `months` array identifies the latest 12 street months. The preceding two blocks each cover 12 consecutive months. The separate `mpsMonths` array lists all 24 borough months in order. Ward columns are rolling 12-month totals ending in the final two MPS months. They stay fixed when the user filters the map. The table covers active ward codes and excludes entries marked inactive or outside the force. It is not a reconciliation of the borough total.

Street-map playback is opt-in. Each frame uses the police records for one calendar month from the selected category and area. It does not interpolate incident times. Comparisons across the monthly preview frames use the one-month colour scale at a fixed zoom. The full-period heatmap may have a different scale.

Each point or pair has 16 cumulative counts, from 250 m to 1,000 m inclusive in steps of 50 m. The lines connect those observations. The control snaps to the measured distances, and counts include points exactly on the boundary. A pair uses the same radius, period, category and common scale throughout. The scale runs from zero to the larger 1 km total. Anonymisation limits the precision of small-radius comparisons. The 50 m step refers to the control and does not describe the accuracy of the incident locations.

Month columns show counts for the current category and area. Bars start at zero. Comparisons use one common scale for all four counts. The 1 km circle includes the 500 m circle. Circles can overlap, and records in an overlap appear in both place counts. Overlap labels show the number of records meeting both radius tests for the active months and category. For an overlapping pair, the distinct count is the sum of the two bars minus this overlap, at the same radius. Point statistics use a WGS84 local tangent-plane approximation. Borough filters apply to the area overview. Point statistics cross borough boundaries within Greater London.

The donut displays up to four leading categories plus the remainder. Shares use all 13 crime categories at the selected radius or borough. A zero total is shown as an empty state. Year-over-year changes require the same months in the previous year, up to 12 months. A zero starting count is reported as a count instead of a percentage.

The heatmap uses a compact smoothing kernel with an approximately 185 m radius constrained to 9–135 display pixels. Grid cells measure about 250 m. Opacity is a linear display control. The tone curve compresses large values and applies the same transform across the viewport. Colour thresholds vary with period, category and zoom. Use the numeric bars to compare counts.

[London Councils, page 111](https://www.londoncouncils.gov.uk/sites/default/files/2025-12/leaders_committee_-_9_december_2025_-_agenda_and_papers_1_0.pdf#page=111) provides rounded 2024 resident population estimates. Approximate [borough areas](https://en.wikipedia.org/wiki/List_of_London_boroughs) are rounded to 0.1 km². Visitor volume and trip frequency are not measured.

## Geography

- [London boroughs via Vega](https://vega.github.io/vega-datasets/datasets/london_boroughs/) under OGL v3.0, with simplified boundaries. Contains National Statistics data and Ordnance Survey data © Crown copyright and database right 2015.
- [London Tube lines via Vega](https://vega.github.io/vega-datasets/datasets/london_tube_lines/) are selected lines from OpenStreetMap. They provide orientation and do not cover the entire network.
- © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The OpenStreetMap extracts and derived geographic database are provided under the [Open Database Licence 1.0](https://opendatacommons.org/licenses/odbl/1-0/). [Geofabrik London](https://download.geofabrik.de/europe/united-kingdom/england/greater-london.html), 17 December 2026, SHA256 `96565153484e5edea32963aaa8d456659ead510ad022364a27bb24dbcf78c74a`. The coverage outline uses [Greater London relation 175342](https://www.openstreetmap.org/relation/175342), version 218.
- 602 public rail station features within the outer boundary. Selected tagged station nodes and ways for Underground, DLR, Overground, Elizabeth line and National Rail. Multiple features can represent one interchange. Stations use mapped points or building bounds centres rather than individual exits. Coverage is a snapshot.
- 32 indoor climbing gyms, 42 parks and 75 landmarks, bridges or neighbourhood reference points. Version 0.9.2 adds 64 searchable landmarks from the same Geofabrik snapshot. Each of those 64 points links to its OSM node, way or relation. Ways use the bounds centre and relations use the centre of the combined outer-way bounds. These are location references, not entrances. Chinese search aliases include translations. Per-place attribution is available in the map and extracted JSON. Venue names and addresses were checked against operator pages. Sources include OpenStreetMap, Mapcarta, venue directions, park management pages and [Postcodes.io](https://postcodes.io/docs/licences/). Rhino Boulder and Yellow Spider use postcode centres. Each is labelled on the map. White Spider and Yellow Spider have 1 km circles extending beyond the coverage boundary.
- Great Britain postcode information includes Ordnance Survey and National Statistics data © Crown copyright and database right 2025, and Royal Mail data © Royal Mail copyright and database right 2025.

## Illustrated edition

The 24 SVG illustrations are embedded in the application. Their size and artwork are illustrative. The map dots, search results and counts use the same existing place coordinates. Labels and illustrations are moved or suppressed to reduce overlap. The illustrations are hidden during monthly preview, on the grid, in borough mode and when exploring a point. The London clock reflects the local device clock converted to Europe/London.

The nearby lens totals filtered records within 500 m of its crosshair on the Greater London street map. The lens and point details use the same distance test. When monthly preview is active, the lens uses that month. A warning appears when the circle extends past the coverage boundary. No additional external services are used for the illustrations or these counts.

The [London Stadium](https://www.london-stadium.com/about.html) point represents Stratford in the gallery. The station, area and stadium should not be treated as interchangeable. Canary Wharf uses the existing area reference point. Park scenes are decorative. The calculations use the existing point for each park, including Greenwich Park, even when a specific park feature is depicted. Directory markers can be grouped or spread slightly for visibility. Open a place to see the centre used for the count.

## Map tours and reference points

Version 0.9.7 retains every existing catalogue entry. It adds the following five reference points using coordinates displayed by Mapcarta for the cited OpenStreetMap features. They are approximate centres. The exact values used by the site are in the embedded `pois` array. The Cutty Sark, Trafalgar Square and Covent Garden Market illustrations use the existing catalogue points. The station at Piccadilly Circus keeps its own coordinates and the station coverage note.

| Location | Latitude | Longitude | Centre used for counts |
| --- | ---: | ---: | --- |
| Piccadilly Circus | 51.50990 | −0.13449 | [Shaftesbury Memorial Fountain](https://mapcarta.com/W583928480) |
| Butler’s Wharf | 51.50369 | −0.07391 | [Wharf reference on Shad Thames](https://mapcarta.com/N288848078) |
| Brunel Museum | 51.50164 | −0.05286 | [Museum building](https://mapcarta.com/W998729298) |
| Canada Water Library | 51.49767 | −0.04911 | [Library building](https://mapcarta.com/W157137089) |
| Greenland Dock | 51.49371 | −0.03945 | [Surrey Docks Fitness & Water Sports Centre, Rope Street](https://mapcarta.com/N8448788713) on the south shore |

The two collections show an editorial sequence of points. Distances between neighbouring stops are straight-line estimates rounded to the nearest ten metres below one kilometre, or to tenths of a kilometre thereafter. The line between the illustrations indicates progress, and does not describe a street-level path. Counts are independent per stop. Adjacent stops can include the same records. The shared count uses the same inclusion test as the main point comparison for the current category, dates and radius. Adding up all the stop counts would double-count reports. The number of reports does not indicate an individual's personal risk.

The West End notes draw on [Visit London's guide to Piccadilly Circus](https://www.visitlondon.com/things-to-do/place/77552-piccadilly-circus), [London City Hall on Trafalgar Square](https://www.london.gov.uk/who-we-are/city-halls-buildings-and-squares/trafalgar-square) and [Covent Garden's markets](https://www.coventgarden.london/Shop/Markets).

The Thames notes refer to [the Shard](https://www.the-shard.com/viewing-gallery), [Tower Bridge's lifting mechanism](https://www.towerbridge.org.uk/stories/how-does-tower-bridge-work), [Butler's Wharf](https://historicengland.org.uk/listing/the-list/list-entry/1385896), [the Brunel engine house](https://historicengland.org.uk/listing/the-list/list-entry/1005556), [the Brunel Museum](https://thebrunelmuseum.com/), [CZWG's design for Canada Water Library](https://czwg.com/projects/community-and-public-use/canada-water-library/), [Southwark's account of sailing on Greenland Dock](https://services.southwark.gov.uk/assets/attach/4080/Canada_Water_Regeneration_Magazine_Issue_2_WEB.pdf#page=4), [Cutty Sark at Greenwich](https://www.rmg.co.uk/whats-on/cutty-sark/talk-70-years-cutty-sark-greenwich) and [the views from Greenwich Park](https://www.royalparks.org.uk/read-watch-listen/turner-greenwich-park).

## Place symbols

The gym directory uses 17 operator or venue groups. [London Climbing Centres](https://londonclimbingcentres.co.uk/our-centres/) lists eight London sites. [Climbing Co Fulham](https://www.citybouldering.co.uk/locations/climbing-co-fulham) keeps its own venue name within the City Bouldering group. [Westway](https://www.everyoneactive.com/westway-climbing/) has an original W symbol for this map. The crown filter covers seven of the [Royal Parks](https://www.royalparks.org.uk/visit/parks) in the 42-entry directory. Bushy Park is outside this catalogue. The park symbols are original illustrations and motifs.

The following website icons and logos were taken from the respective public operator sites to identify climbing gyms on the map. The icon files are embedded for offline display. They are third-party materials outside the project MIT licence. Their use does not imply endorsement or a relationship with any operator. Review the relevant permissions before redistributing the marks.

- [London Climbing Centres](https://londonclimbingcentres.co.uk/app/uploads/Add-a-heading-300x300.png)
- [City Bouldering](https://cdn.prod.website-files.com/63a026cf49f5b171d260017d/63b44d92b616c337e06ff6bc_CB%20webclip.png)
- [Climbing District](https://climbingdistrict.uk/app/themes/pitch-theme-sage-10/resources/images/favicon-96x96.png)
- [Climbing Gym Sen](https://images.squarespace-cdn.com/content/v1/67da760d2181fd659bacda06/f04b1f48-71bc-48ad-b78b-cb7a48ee162c/Sen+Logo.png?format=300w)
- [Gantry Climbing](https://gantryclimbing.com/favicon/apple-touch-icon.png)
- [Mile End Climbing Wall](https://www.mileendwall.org.uk/assets/images/sticker-logo.png)
- [Rhino Boulder](https://rhinoboulder.co.uk/wp-content/uploads/2025/07/cropped-Rhino-Logo-3-192x192.png)
- [Romford Rock & Boulder](https://images.squarespace-cdn.com/content/v1/62ad99664e4a0776fc740314/711c2d6e-a4b3-44a6-9216-ba322f70d068/favicon.ico?format=100w)
- [Substation](https://cdn.prod.website-files.com/669e393c1a02bcfc6985ac9e/66bdc2259a75dbe04b58c906_SS-Favicon%20_new.png)
- [The Castle](https://www.castle-climbing.co.uk/dist/images/logo.png)
- [The Font](https://cdn.prod.website-files.com/5f99de1a6f64129317fd451c/5fa9a58b6876c63d39ef4bc0_Webclip.png)
- [The Nest](https://cdn.prod.website-files.com/6a303f0bbe26a5115da20a50/6ada021b241abed0536d85e9_Nest%20Logo%20Black%20on%20White-01.jpg)
- [The Reach](https://thereach.org.uk/themes/custom/the_reach_v2/images/apple-touch-icon.png)
- [Spider Climbing](https://spiderclimbing.com/wp-content/uploads/2019/01/spider-icon.jpg)
- [Yonder](https://images.squarespace-cdn.com/content/v1/5f35301faed3a85bf80f77ed/1597663621244-LVRK6T30NT1OPBAQA29R/favicon.ico?format=100w)
- [BlocFit](https://images.squarespace-cdn.com/content/v1/675fd9533e62034b9ed15f78/cd94d109-e8e9-4081-9e50-9199cb760fa0/241115-Blocfit+Impossible+Graphic-%28back%29-black-270x170mm.png?format=300w)

## Online services

On a phone, **Use my location** requests a single position from the browser, with a ten-second timeout. No location is requested on page load. The map checks the reported coordinates against its London boundary and counts nearby records on the device. Accuracy varies. Saving the pin is optional. Online map tiles, a route request and opening an external map may reveal the viewed area or selected point to those services.

[GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) records the IP address of website visitors for security. Language and saved place names, types and coordinates use the current browser’s local storage. The app does not synchronise them across visitors or devices. A new route does not trigger a request until the user asks for directions.

- [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) 5.6.2 is loaded with SHA-384 subresource integrity via jsDelivr for the vector map. The default Positron style uses local colour overrides for water, woodland, park, residential and background layers. Map tiles from [OpenFreeMap](https://openfreemap.org/) with [OpenMapTiles](https://openmaptiles.org/) and OpenStreetMap attribution. The map requests visible tiles over the network. Basemap tiles are not bundled.
- Built-in names are searched locally. Online lookup and unmatched submissions may send search text to [Photon](https://github.com/komoot/photon) or a postcode to [Postcodes.io](https://postcodes.io/). These are shared services. Review their current policies and provide suitable capacity before high-volume use.
- Powered by TfL Open Data. [Terms](https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service) and [developer portal](https://api-portal.tfl.gov.uk/). When the visitor requests a journey, the start and destination coordinates are sent to TfL. Travel time uses London time. The Google Maps directions link sends coordinates when opened. Current journey results vary. Never commit a private API key to a public client.

## Data format

The HTML stores one shared coordinate table for 60,152 unique borough/coordinate combinations. Each entry in the base64 locations block starts with a borough byte followed by signed, zigzag-coded latitude and longitude deltas in millionths of a degree, using unsigned base-128 varints. The points, middle and early blocks follow this order. Each starts a point with its record count as an unsigned varint, including zero for absent points. Tokens 0–167 are deltas from the preceding month/category code, initialised to zero for each point. Tokens 168–255 repeat the last code another 2–89 times. The Python extractor restores and validates the original yearly binary blocks without changing a record. Their digests match the 0.9.1 extracts.

Extracted `early.bin`, `middle.bin` and `points.bin` contain consecutive 12-month blocks starting in November 2023, 2024 and 2025. Each little-endian record group starts with latitude and longitude in millionths of a degree (two signed 32-bit values), a zero-based borough index (one byte) and a count (unsigned 16-bit). The following bytes encode incident records. Divide each by 14 using integer division for the zero-based month within the block. The remainder is the category index. Refer to `names.json`, `cats.json` and `history.json` for labels and monthly totals. Geographic locations are in `pois.json` and `parks.json`. The outer boundary, illustrative tube lines and borough graphics are in `outer.json`, `tube.json` and `bor.json`.
