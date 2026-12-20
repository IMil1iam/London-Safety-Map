# London Safety Map

**[Open the interactive map · 打开伦敦安全地图](https://imil1iam.github.io/London-Safety-Map/)**

Explore the recent geography of recorded crime in Greater London. Search for a destination or tap the map, then compare two places using the same time period, category and distances. Available in English and Simplified Chinese.

**Version 1.1.1 · 20 December 2026**  
Street records cover November 2023 to October 2026. The separate borough series covers December 2024 to November 2026.

Open the public map above or use the included **index.html**. Version 1.1.1 uses the same police records as v1.1.

## What this release includes

Each download contains the complete map. On mobile, search a full postcode, tap a street or choose **Use my location**. The location button requests one position and does not save it automatically. A station match refers to the area around the station. Tap **Stats & filters** or expand the bottom sheet for the charts. Swipe the handle down to make room for the map. Use **My London** for saved places and comparisons. On small phones in landscape, tap **Hide panel** for a wider map and the arrow at the left edge to reopen it.

Open **Explore → Landmark tours** to browse 24 illustrated locations. Zoom in for the two West End squares. The library at Canada Water is also visible at the opening scale on larger screens when space permits. The gallery always includes all 24 places.

Select **Down the Thames** to explore eight stops from the Shard to Greenwich Park, or **West End squares** for Piccadilly Circus, Trafalgar Square and Covent Garden Market. Tap a picture in the strip, swipe across the place card or use the arrows. With the strip focused, the left and right arrow keys step through the stops and Home and End reach the first and last stops.

Changing the radius, dates or category updates all the counts together. On small screens, the selected count appears above the category selector. Use **Compare previous** or **Compare next** to see both circles. Shared reports appear in both totals. For two places, subtract the shared count once from the sum to get the distinct total. **End comparison** returns to the selected stop.

A tour is an ordered collection of map locations. It does not specify a walking path. Distances are approximate straight-line separations. Search results for Piccadilly Circus distinguish the square fountain from the station. The Stratford illustration opens London Stadium. The station is a separate search result.

The **Explore → Climbing gyms** menu filters the 32 entries by brand. Choose **LCC** for the eight London Climbing Centres. In **Explore → Parks & gardens**, use the crown to see the seven Royal Parks in this directory. Select the crown again or use **Show all** to restore all 42 parks. Tap a numbered cluster to zoom in. Directory filters do not remove places from search.

| Version | Included changes |
| --- | --- |
| 0.9.2 | Police records, place catalogue, bilingual search, favourites and journey planning |
| 0.9.3 | Separate time ranges for the two data sources, coverage notes and checks for breaks in the series |
| 0.9.4 | Monthly playback, linked radius controls and two-place comparisons |
| 0.9.5 | Illustrated map, landmark navigation and a movable 500 m lens |
| 0.9.6 | Eight more illustrations, a landmark gallery, gym brand filters and park symbols |
| 0.9.7 | Eight more illustrations, two tours, five new map references and shared counts between neighbouring stops |
| 1.0 | Public release of the 0.9.7 map with updated English and Chinese source headings |
| 1.1 | Mobile search and map controls, optional one-time location, Explore, My London and clearer station results |
| 1.1.1 | Landscape layout fixes for small phones and separate positions for the map style control and legend |

The latest 1, 3, 6 and 12 month presets now follow each source's own calendar. When switching sources, manually selected dates stay fixed if both sources cover them. Otherwise the map moves the range into the available months, preserves its length where possible and displays the new dates. The source cutoff appears next to the period control.

The map flags the May 2026 break in criminal damage and arson records. It suppresses year-on-year percentages that would compare across that break. Station views also explain the exclusion of British Transport Police records.

## Using the map

Follow the website link above on a phone or computer. No account is needed. For a portable desktop copy, open **index.html** in a modern browser. Select the logo to return to the initial map. The upper-right language button keeps the selection in place.

- On the street map, tap a column or drag across the chart for a single-month preview. Press play to move through the selected months once. Pause to inspect one month. Use **Full period** or Escape to restore the full map. Picking a point or starting a comparison during preview uses that month. The date controls and detailed breakdown on the overview refer to the complete selected period. Borough columns only display a readout.
- Select an illustration to inspect its surroundings. On a computer, hover first for a quick 500 m count. Use the arrows or swipe across the illustration in the place panel to move between all 24 landmarks outside a tour. On desktop the flag button hides the illustrations. On mobile use the map layers button. The marker dot anchors the drawing to the catalogue location.
- Choose **Scan nearby** on the all-London street map. Pan the map under the circle or use the arrow keys to update the count within 500 m. **Inspect here** opens the point for comparison, and Escape restores the previous view. This tool uses the map position and does not request device location.
- Open **Layers and statistics** for layer visibility, opacity, grid options and breakdowns. Use the expand icon on the map for a Greater London view. The logo returns to the illustrated London view. The all-London headline covers the entire selected area, even when only a few streets are visible.
- Use the radius slider, arrow keys or four labelled shortcuts. When there is room, the map shows a draggable handle on each circle. Both the map and the count change in 50 m steps from 250 m to 1 km. The curve shows the cumulative number of reports as distance increases.
- Choose **Compare places** on the map. Pick A and B by name or on the map. Both bars start at zero and use the same scale. Click either name to change it. If the circles intersect, the overlap label shows how many reports count towards both locations at the selected radius. Those records are already included in both bars.
- Open **500 m and 1 km comparison** for the fixed benchmarks and available year-on-year figures. The 1 km count includes the inner circle. The ring summarises the 13 crime categories. Antisocial behaviour is counted separately.
- Browse 32 climbing gyms or 42 parks, or search for places such as the British Museum in English or Chinese. Select **Routes** to supply your own endpoints. The live journey planner contacts Transport for London only when requested.

Recorded incidents depend on footfall, reporting and policing. Locations are anonymised. A count around a venue can include nearby streets and activity predating the venue. The map cannot tell you the chance of harm on a particular trip.

## Website maintenance

For this repository, the eight files are in the root of **main**. Review any changes made online after preparing your copy. Extract the latest full release, then select **Add file → Upload files** in the publishing folder. Select the eight files inside the folder so that **index.html** stays at the site root. Commit the files together or merge a pull request into the publishing branch. Keep the existing Pages settings. If you need to check the publishing source, see **Settings → Pages**. After deployment, open **Sources** on the public map to confirm the version. [GitHub Pages documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)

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

To create a full archive, run the following command after the rebuild. Choose a fresh filename each time. It checks the standalone page, compares the displayed version with this README, includes only the eight site files and reads each file back from the archive.

```sh
python3 build.py --package ../London-Safety-Map-full.zip
```

The checks validate the place inventory, both calendars, the MPS series structure, the latest borough aggregate, ward codes and all 36 monthly street category totals. The checks target this release. The three annual blocks are stored using shared coordinates and compressed codes. Extraction verifies their SHA-256 digests. The script does not fetch new police data. Updating the snapshot requires new inputs, reconciled month ranges and updated test values. See [data and methodology](SOURCES.md).

## Privacy and availability

No sign-in, site analytics or automatic location request. After a tap on **Use my location**, the browser may request permission. The map checks the position locally against its London boundary. Online tiles reflect the area in view. If you save a location, its coordinates are stored in the current browser. Location requires a supported secure context and can fail or be approximate. GitHub Pages logs IP addresses. The map renderer uses a pinned integrity hash. If street tiles fail, the local outline still supports point selection and comparisons. Select Retry to attempt loading the street layer again. Language and saved places use browser storage when available. A fresh browser starts with empty favourites and route fields. Reset clears the current selection, filters and route, and leaves language and saved places intact.

Counts, comparison, place directories and a simplified map can work from the downloaded file. Online street maps, geocoding and journey planning use external services. Opening the hosted page and loading map tiles generates standard network requests. External providers can see the requested map area. See [online services](SOURCES.md#online-services) before deploying at scale.

## 中文使用

在本机打开同目录的 **index.html** 即可使用。切换数据源时，近期快捷时段会跟随各自的最新月份。手动选定的起止月在两边都可用时保持不变。时间范围超出数据覆盖时，界面会提示调整后的月份。v1.1.1 沿用 v1.1 的警方数据。手机上可输入完整邮编、点地图或主动选择「使用我的位置」。定位点不会自动收藏。点「统计与筛选」查看图表，通过「探索」找地标、攀岩馆和公园。点星标后可在「我的伦敦」切换和对比常用地点。小屏手机横屏时，点「收起面板」可扩大地图，再点左侧箭头即可展开。

在「探索」里点「攀岩馆」后可按品牌筛选。选择 LCC 可查看 8 家场馆。点「公园与花园」里的皇冠可筛出当前目录收录的 7 座皇家公园，再点一次恢复全部 42 座。点地图上的数字可放大查看相邻地点。筛选仅影响当前目录和地图标记，搜索仍能找到其他地点。

点「地标漫游」可查看全部 24 处插画。选择「沿河向东」，从碎片大厦逐站看到格林威治公园。选择「西区广场」，可以对照皮卡迪利广场、特拉法加广场与考文特花园市场。点地图上方的小插画即可跳到任意一站，也可以横滑地点插画或点左右箭头。两座广场在放大后显示。搜索皮卡迪利广场时，请区分广场喷泉和同名地铁站。

各站沿用同一统计时段、类别与半径。拖动半径尺，当前站和相邻一站共同计入的记录数也会变化。点「对比上一站」或「对比下一站」查看两个圈，点「结束比较」回到漫游。计算两圈合计时需扣除一次重叠记录。站间距离为近似直线距离。漫游只展示地点顺序，出行导航请用「路线」。

打开地标后，用卡片上的左右箭头或横滑插画切换。斯特拉特福插画以伦敦体育场为统计中心，车站可单独搜索。电脑端点小旗、手机端点左上方的图层按钮可关闭插画。选择「拖图查周边」，把地图拖到圆圈下方，查看圆心 500 米内的记录。点「查看此处」可选定这个地点并继续比较。此功能不需要设备定位。

首屏按可用空间显示部分地标，侧栏「全伦敦」统计数覆盖整个大伦敦。想看全境请用地图上的四角展开按钮。地图显示、不透明度和明细在「图层与详细统计」里。

打开地图后，点左上角标志可返回首页。点「地点对比」选择两个地点。横条比较同一时段、同一类别下两个半径内的记录。点某个地点可用环形图查看刑事犯罪构成。点选、横滑或播放街道记录柱状图可预览某月的地图。点「全部月份」恢复原时间段。单月预览时选点或开始对比会采用当月。拖动半径尺可同时改变两地范围，曲线显示半径扩大时的累计数。展开「500 米和 1 公里对照」可看固定距离及可用的同比数字。公园、车站和攀岩馆的统计范围包含周边街道。1 公里包含 500 米。重叠范围内的记录同时计入两处。

浏览器仅在本机保存语言与收藏。基础数据为历史快照，出行时还需结合当时人流、交通和现场情况。在线底图、外部搜索和实时路线需要联网。

### 完整更新

最新版已包含前面各版的修改。打开新版文件夹或解压最新的完整 ZIP，然后在 GitHub 仓库中点 **Add file → Upload files**，一次选择文件夹里的 8 个文件。确认 `index.html` 与原来处于同一层，提交到发布分支，或通过合并请求更新。可在 **Settings → Pages** 核对原有发布设置。部署完成后，打开线上地图的「来源」检查版本号。

Please follow the [security reporting policy](SECURITY.md) to report a security concern.

## Licence

The application code is licensed under [MIT](LICENSE). Third-party marks, datasets, the basemap and external services have separate [credits and terms](SOURCES.md). This independent project has no official affiliation with the data providers.
