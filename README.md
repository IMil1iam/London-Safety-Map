# London Safety Map

**[Open the interactive map · 打开伦敦安全地图](https://imil1iam.github.io/London-Safety-Map/)**

Explore the recent geography of recorded crime in Greater London. Search for a destination or tap the map, then compare two places using the same time period, category and distances. Available in English and Simplified Chinese.

**Version 0.9.2 · 17 December 2026**  
Street records cover November 2023 to October 2026. The separate borough series covers December 2024 to November 2026.

## Using the map

Follow the website link above on a phone or computer. No account is needed. For a portable desktop copy, open **index.html** in a modern browser. Select the logo to return to the initial map. The upper-right language button keeps the selection in place.

- Tap a column to read the monthly count. The total covers the entire time shown.
- Choose **Compare places** on the map. Pick A and B by name or on the map. Both bars start at zero and use the same scale. Click either name to change it. If the circles intersect, each row shows how many reports count towards both locations for that radius. Those records are already included in both bars.
- Choose a place to view records within 500 m and 1 km. The 1 km count includes the inner circle. The ring summarises the 13 crime categories. Antisocial behaviour is counted separately.
- Browse 32 climbing gyms or 42 parks, or search for places such as the British Museum in English or Chinese. Select **Routes** to supply your own endpoints. The live journey planner contacts Transport for London only when requested.

Recorded incidents depend on footfall, reporting and policing. Locations are anonymised. A count around a venue can include nearby streets and activity predating the venue. The map cannot tell you the chance of harm on a particular trip.

## Website maintenance

Keep the **eight files** at the top level of the repository. Update the prepared files together on the publishing branch. In **Settings → Pages**, select **Deploy from a branch**, choose the branch containing the files and **/(root)**, then save. Use **Visit site** when deployment completes. [GitHub Pages documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)

## Development

The working website is one file. **index.html** holds the HTML shell, data snapshot and inline copies of **app.js** and **style.css**. The latter two are the readable editing sources. The Python utility reads the shell and embedded data from the existing index. Keep the index when editing. No build step is required for the supplied release.

Run from this directory using Python 3.10 or newer. The utility uses the standard library.

```sh
python3 build.py --check
python3 build.py --extract extracted-data
```

Use a new directory for extraction. Edit the JS and CSS, then rebuild and check.

```sh
python3 build.py
python3 build.py --check
```

The checks validate the place inventory, public data schema and all 36 monthly category totals. The checks target this release. The three annual blocks are stored using shared coordinates and compressed codes. Extraction verifies their SHA-256 digests. The script does not fetch new police data. Updating the snapshot requires new inputs, reconciled month ranges and updated test values. See [data and methodology](SOURCES.md).

## Privacy and availability

No sign-in, site analytics or automatic location request. GitHub Pages logs IP addresses. The map renderer uses a pinned integrity hash. If street tiles fail, the local outline still supports point selection and comparisons. Select Retry to attempt loading the street layer again. Language and saved places use browser storage when available. A fresh browser starts with empty favourites and route fields. Reset clears the current selection, filters and route, and leaves language and saved places intact.

Counts, comparison, place directories and a simplified map can work from the downloaded file. Online street maps, geocoding and journey planning use external services. Opening the hosted page and loading map tiles generates standard network requests. External providers can see the requested map area. See [online services](SOURCES.md#online-services) before deploying at scale.

## 中文使用

打开地图后，点左上角标志可返回首页。点「地点对比」选择两个地点。横条比较同一时段、同一类别下两个半径内的记录。点某个地点可用环形图查看刑事犯罪构成。月度柱状图支持点选。公园、车站和攀岩馆的统计范围包含周边街道。1 公里包含 500 米。重叠范围内的记录同时计入两处。

浏览器仅在本机保存语言与收藏。基础数据为历史快照，出行时还需结合当时人流、交通和现场情况。在线底图、外部搜索和实时路线需要联网。

Please follow the [security reporting policy](SECURITY.md) to report a security concern.

## Licence

The application code is licensed under [MIT](LICENSE). The datasets, basemap and external services have separate [credits and terms](SOURCES.md). This independent project has no official affiliation with the data providers.
