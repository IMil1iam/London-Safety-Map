'use strict';
const $ = id => document.getElementById(id),
  M = JSON.parse($('meta').textContent),
  P = M.pois,
  borough = M.names,
  months = M.months,
  labels = ['抢劫', '随身盗窃', '暴力及性犯罪', '反社会行为', '自行车盗窃', '入室盗窃', '刑事毁坏及纵火', '毒品', '其他犯罪', '其他盗窃', '持有武器', '公共秩序', '商店盗窃', '车辆犯罪',
    '全部刑事犯罪'
  ],
  fmt = n => Number(n).toLocaleString('en-GB'),
  esc = s => String(s ?? '').replace(/[&<>"']/g, t => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  } [t])),
  link = (url, t) => '<a target="_blank" rel="noopener noreferrer" href="' + esc(url) + '">' + esc(t) + ' ↗</a>',
  R = Math.PI / 180;
let tt;

function toast(s) {
  $('toast').textContent = s;
  clearTimeout(tt);
  tt = setTimeout(() => $('toast').textContent = '', 5300)
}
const mx = x => (x + 180) / 360,
  my = y => (1 - Math.asinh(Math.tan(y * R)) / Math.PI) / 2,
  fromX = x => 360 * x - 180,
  fromY = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / R;

function delta(y) {
  let c = 1 - .0066943799901413165 * Math.sin(R * y) ** 2,
    k = R * 6378137 / Math.sqrt(c);
  return [Math.cos(R * y) * k, k * (1 - .0066943799901413165) / c]
}

function dist(a, b) {
  let [dx, dy] = delta(b.y);
  return Math.hypot((a.x - b.x) * dx, (a.y - b.y) * dy)
}

// One shared coordinate table, followed by independent 12-month record blocks.
// Decode the current year first. Older years are expanded on demand.
function byteReader(id) {
  const str = atob($(id).textContent.trim());
  let k = 0;
  function byte() {
    if (k >= str.length) throw Error('Truncated data block');
    return str.charCodeAt(k++)
  }
  function size() {
    let x = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const b = byte();
      x += (b & 127) * 2 ** shift;
      if (b < 128) return x
    }
    throw Error('Invalid integer')
  }
  function deltaInt() {
    const x = size();
    return x % 2 ? -(x + 1) / 2 : x / 2
  }
  return {byte, size, deltaInt, more: () => k < str.length}
}

function readLocations() {
  const r = byteReader('locations'), out = [];
  let lat = 0, lon = 0;
  while (r.more()) {
    const b = r.byte();
    lat += r.deltaInt();
    lon += r.deltaInt();
    const x = lon / 1e6, y = lat / 1e6;
    out.push({x, y, b, X: mx(x), Y: my(y)})
  }
  return out
}
const pointIndex = readLocations();

function unpack(id = 'points', shift = 0) {
  const r = byteReader(id), h = [];
  const cnt = M.history.slice(24 + shift, 36 + shift).flat().reduce((a, b) => a + b, 0);
  const codes = new Uint8Array(cnt);
  let pos = 0;
  for (const p of pointIndex) {
    const n = r.size();
    if (!n) continue;
    const start = pos, end = start + n;
    if (end > cnt) throw Error('Invalid record count');
    let value = 0;
    while (pos < end) {
      const token = r.byte();
      if (token < 168) {
        value += token;
        if (value >= 168) throw Error('Invalid category code');
        codes[pos++] = value
      } else {
        const limit = pos + token - 166;
        if (pos === start || limit > end) throw Error('Invalid run');
        codes.fill(value, pos, limit);
        pos = limit
      }
    }
    h.push({x:p.x, y:p.y, b:p.b, X:p.X, Y:p.Y, shift, a:codes.subarray(start, end), k:0})
  }
  if (pos !== cnt || r.more()) throw Error('Data check failed');
  return h
}


const pts = unpack(),
  sets = {
    0: pts
  },
  monthNumber = s => Number(s.slice(0, 4)) * 12 + Number(s.slice(5)) - 1,
  originMonth = monthNumber(months[0]),
  mon = i => new Date(Date.UTC(Math.floor(originMonth / 12), originMonth % 12 + i, 1)).toISOString().slice(0, 7),
  streetMin = months.length - M.history.length,
  streetMax = months.length - 1,
  mpsMin = monthNumber(M.mpsMonths[0]) - originMonth,
  mpsMax = monthNumber(M.mpsMonths.at(-1)) - originMonth;

function dataFor(a, b) {
  let arr = [];
  for (let y of [0, -12, -24])
    if (a <= y + 11 && b >= y) {
      if (!sets[y]) sets[y] = unpack(y === -12 ? 'middle' : 'early', y);
      arr.push(sets[y])
    } return arr
}
let marked = null,
  parkSort = 'az',
  parkOrigin, detailsReturn = 'map',
  settingsOpen = false;

function decode(t) {
  return t.arcs.map(a => {
    let x = 0,
      y = 0;
    return a.map(([i, j]) => [mx((x += i) * t.transform.scale[0] + t.transform.translate[0]), my((y += j) * t.transform.scale[
      1] + t.transform.translate[1])])
  })
}
const B = decode(M.bor),
  T = decode(M.tube),
  arc = (a, i) => i < 0 ? a[~i].slice().reverse() : a[i],
  bounds = M.bor.objects.boroughs.geometries.map(g => (g.type === 'Polygon' ? g.arcs : g.arcs.flat()).map(r => r.flatMap(i => arc(B,
    i))));
const defaults = () => ({
  cat: 0,
  a: 0,
  b: streetMax,
  followLatest: true,
  area: -1,
  opacity: 50,
  heat: true,
  choro: false,
  grid: false,
  parks: true,
  markers: true,
  stations: true,
  rail: false,
  lines: false,
  circles: true,
  base: 0
});
let st = defaults(),
  tab = 'map',
  selected = null,
  focus = false,
  mode = 'transit',
  plans = [],
  active = 0,
  pending = 0;
const parks = M.parks;

// Core
// Display state and language are independent of the selected map data.
const labelsZH = labels.slice(),
  labelsEN = ['Robbery', 'Theft from the person', 'Violence and sexual offences', 'Antisocial behaviour', 'Bicycle theft',
    'Burglary', 'Criminal damage and arson', 'Drugs', 'Other crime', 'Other theft', 'Weapons possession', 'Public order',
    'Shoplifting', 'Vehicle crime', 'All recorded crime'
  ];
const space = 'londonSafety.public.' + (typeof location === 'object' ? location.pathname : 'local');
const savedKey = space + '.places',
  languageKey = space + '.language';

function recall(key) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function keep(key, v) {
  try {
    localStorage.setItem(key, v);
    return localStorage.getItem(key) === v
  } catch {
    return false
  }
}
const firstLang = typeof navigator === 'undefined' ? 'zh' : (navigator.languages?.[0] || navigator.language || 'zh');
let lang = ['zh', 'en'].includes(recall(languageKey)) ? recall(languageKey) : (/^zh/i.test(firstLang) ? 'zh' : 'en');
const L = (zh, en) => lang === 'zh' ? zh : en;

function useLabels() {
  labels.splice(0, labels.length, ...L(labelsZH, labelsEN))
}
useLabels();
const labelType = k => ({
  gym: L('攀岩馆', 'Climbing gym'),
  station: L('车站', 'Station'),
  park: L('公园', 'Park'),
  landmark: L('地标', 'Landmark'),
  area: L('街区参考点', 'Area point'),
  bridge: L('桥体', 'Bridge'),
  point: L('选定位置', 'Dropped pin'),
  postcode: L('邮编中心', 'Postcode centre'),
  borough: L('行政区', 'Borough'),
  place: L('地点', 'Place')
})[k] || L('地点', 'Place');
const monShort = m => mon(m),
  ptName = p => p.kind === 'point' ? p.y.toFixed(5) + ', ' + p.x.toFixed(5) : p.n;
const kindName = p => p.kind === 'point' ? (p.n==='GPS'?L('定位点','Location pin'):labelType('point')) : ptName(p);

function locationTitle(p) {
  let n = ptName(p);
  return (['area', 'bridge'].includes(p.kind) || allPlaces.some(q => q.n === n && q.kind !== p.kind)) ? n + ' · ' + labelType(p
    .kind) : n
}
const keyOf = p => p.kind === 'borough' ? 'borough|' + p.index : p.kind + '|' + p.y.toFixed(6) + '|' + p.x.toFixed(6);
const same = (p, q) => !!p && !!q && keyOf(p) === keyOf(q);
const venues = P.filter(p => p.kind === 'gym');
// Directory identities are display information. The original coordinates and
// the crime records are independent of the artwork and of both filters.
const brands = {
  londonclimbingcentres:'LCC · London Climbing Centres', citybouldering:'City Bouldering', climbingdistrict:'Climbing District',
  'the-font':'The Font', spiderclimbing:'Spider Climbing', blocfit:'BlocFit', climbinggymsen:'Climbing Gym Sen',
  gantryclimbing:'Gantry Climbing', mileendwall:'Mile End Climbing Wall', rhinoboulder:'Rhino Boulder',
  romfordrockandboulder:'Romford Rock & Boulder', brixton:'Substation', 'castle-climbing':'The Castle',
  thenestclimbing:'The Nest', thereach:'The Reach', everyoneactive:'Westway', thisisyonder:'Yonder'
};
const gymBrand = p => new URL(p.url).hostname.replace(/^www\./,'').split('.')[0];
const royalParks = new Set(['Green Park','Greenwich Park','Hyde Park','Kensington Gardens','Richmond Park','St James’s Park','The Regent’s Park']);
let gymFilter='', royalOnly=false, directoryFocus=null;
const visibleGyms=()=> gymFilter ? venues.filter(p=>gymBrand(p)===gymFilter) : venues;
const gymAZ=()=>tab==='places'?visibleGyms():venues;
const visibleParks=()=>royalOnly?parks.filter(p=>royalParks.has(p.n)):parks;
const brandFilter=()=>'<select id="gymFilter" aria-label="'+L('按品牌筛选','Filter by brand')+'"><option value="">'+
  L('全部品牌','All brands')+'</option>'+Object.keys(brands).map(k=>'<option value="'+k+'"'+(k===gymFilter?' selected':'')+'>'+
  esc(brands[k])+' ('+venues.filter(p=>gymBrand(p)===k).length+')</option>').join('')+'</select>';
const storedIcons = {
  "londonclimbingcentres": "data:image/png;base64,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",
  "citybouldering": "data:image/png;base64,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",
  "climbingdistrict": "data:image/png;base64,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9r+A40QknZmJBIEfVyUmmGqQNiXoBDqKlR07gHqFCoQESFLCssuEFV80jZIpll4YBfqKd6D7BHMJdEAJpkTIGWNlk4nKgusW9Nirz9/T+f9/nQbI0D67P1YAAAAldEVYdGRhdGU6Y3JlYXRlADIwMjQtMDQtMDlUMDk6MTc6MDQrMDA6MDA0phyMAAAAJXRFWHRkYXRlOm1vZGlmeQAyMDI0LTA0LTA5VDA5OjE3OjA0KzAwOjAwRfukMAAAABF0RVh0ZXhpZjpDb2xvclNwYWNlADEPmwJJAAAAEnRFWHRleGlmOkV4aWZPZmZzZXQAMjZTG6JlAAAAF3RFWHRleGlmOlBpeGVsWERpbWVuc2lvbgA4NII7G+kAAAAXdEVYdGV4aWY6UGl4ZWxZRGltZW5zaW9uADg0X63CbAAAACB0RVh0c29mdHdhcmUAaHR0cHM6Ly9pbWFnZW1hZ2ljay5vcme8zx2dAAAAGHRFWHRUaHVtYjo6RG9jdW1lbnQ6OlBhZ2VzADGn/7svAAAAGHRFWHRUaHVtYjo6SW1hZ2U6OkhlaWdodAAxOTJAXXFVAAAAF3RFWHRUaHVtYjo6SW1hZ2U6OldpZHRoADE5MtOsIQgAAAAZdEVYdFRodW1iOjpNaW1ldHlwZQBpbWFnZS9wbmc/slZOAAAAF3RFWHRUaHVtYjo6TVRpbWUAMTcxMjY1NDIyNOlF81gAAAAPdEVYdFRodW1iOjpTaXplADBCQpSiPuwAAABWdEVYdFRodW1iOjpVUkkAZmlsZTovLy9tbnRsb2cvZmF2aWNvbnMvMjAyNC0wNC0wOS83MmFiZDc0ZDMyMDc0YTU5NGE5NzgyYjk0NjhlNTNmYS5pY28ucG5njgtO4QAAAABJRU5ErkJggg==",
  "climbinggymsen": "data:image/webp;base64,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",
  "gantryclimbing": "data:image/png;base64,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",
  "mileendwall": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAyAAAAMgCAYAAADbcAZoAAAAGXRFWHRTb2Z0d2FyZQBBZG9iZSBJbWFnZVJlYWR5ccllPAAAAyhpVFh0WE1MOmNvbS5hZG9iZS54bXAAAAAAADw/eHBhY2tldCBiZWdpbj0i77u/IiBpZD0iVzVNME1wQ2VoaUh6cmVTek5UY3prYzlkIj8+IDx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iIHg6eG1wdGs9IkFkb2JlIFhNUCBDb3JlIDEwLjAtYzAwMCA3OS5kMjBlNDY2MzAsIDIwMjUvMTIvMDktMDI6MTE6MjMgICAgICAgICI+IDxyZGY6UkRGIHhtbG5zOnJkZj0iaHR0cDovL3d3dy53My5vcmcvMTk5OS8wMi8yMi1yZGYtc3ludGF4LW5zIyI+IDxyZGY6RGVzY3JpcHRpb24gcmRmOmFib3V0PSIiIHhtbG5zOnhtcE1NPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvbW0vIiB4bWxuczpzdFJlZj0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wL3NUeXBlL1Jlc291cmNlUmVmIyIgeG1sbnM6eG1wPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvIiB4bXBNTTpEb2N1bWVudElEPSJ4bXAuZGlkOkNDNEM0REUwMzg2MTExRjFBNTg1ODVEQjE2Mzk1MEY1IiB4bXBNTTpJbnN0YW5jZUlEPSJ4bXAuaWlkOkNDNEM0RERGMzg2MTExRjFBNTg1ODVEQjE2Mzk1MEY1IiB4bXA6Q3JlYXRvclRvb2w9IkFkb2JlIFBob3Rvc2hvcCBDUzUuMSBNYWNpbnRvc2giPiA8eG1wTU06RGVyaXZlZEZyb20gc3RSZWY6aW5zdGFuY2VJRD0ieG1wLmlpZDpEQTM3NDlENEEzMjUxMUU2QjE0QkM2MUVEM0YxOUU2QyIgc3RSZWY6ZG9jdW1lbnRJRD0ieG1wLmRpZDpEQTM3NDlENUEzMjUxMUU2QjE0QkM2MUVEM0YxOUU2QyIvPiA8L3JkZjpEZXNjcmlwdGlvbj4gPC9yZGY6UkRGPiA8L3g6eG1wbWV0YT4gPD94cGFja2V0IGVuZD0iciI/PmIx5DEAAO+jSURBVHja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",
  "rhinoboulder": "data:image/png;base64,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",
  "romfordrockandboulder": "data:image/jpeg;base64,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",
  "brixton": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAACXBIWXMAAAsTAAALEwEAmpwYAAAF0mlUWHRYTUw6Y29tLmFkb2JlLnhtcAAAAAAAPD94cGFja2V0IGJlZ2luPSLvu78iIGlkPSJXNU0wTXBDZWhpSHpyZVN6TlRjemtjOWQiPz4gPHg6eG1wbWV0YSB4bWxuczp4PSJhZG9iZTpuczptZXRhLyIgeDp4bXB0az0iQWRvYmUgWE1QIENvcmUgOS4xLWMwMDEgNzkuMTQ2Mjg5OTc3NywgMjAyMy8wNi8yNS0yMzo1NzoxNCAgICAgICAgIj4gPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj4gPHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6eG1wPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvIiB4bWxuczpkYz0iaHR0cDovL3B1cmwub3JnL2RjL2VsZW1lbnRzLzEuMS8iIHhtbG5zOnBob3Rvc2hvcD0iaHR0cDovL25zLmFkb2JlLmNvbS9waG90b3Nob3AvMS4wLyIgeG1sbnM6eG1wTU09Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9tbS8iIHhtbG5zOnN0RXZ0PSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvc1R5cGUvUmVzb3VyY2VFdmVudCMiIHhtcDpDcmVhdG9yVG9vbD0iQWRvYmUgUGhvdG9zaG9wIDI1LjAgKE1hY2ludG9zaCkiIHhtcDpDcmVhdGVEYXRlPSIyMDI0LTA4LTA5VDIwOjMwOjAzKzA3OjAwIiB4bXA6TW9kaWZ5RGF0ZT0iMjAyNC0wOC0xNVQxNTo1Mzo0NSswNzowMCIgeG1wOk1ldGFkYXRhRGF0ZT0iMjAyNC0wOC0xNVQxNTo1Mzo0NSswNzowMCIgZGM6Zm9ybWF0PSJpbWFnZS9wbmciIHBob3Rvc2hvcDpDb2xvck1vZGU9IjMiIHhtcE1NOkluc3RhbmNlSUQ9InhtcC5paWQ6ZmViMTBiM2ItNzFhOC00OTZjLTk2OWItODg5ZWI5MDIwYTliIiB4bXBNTTpEb2N1bWVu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",
  "castle-climbing": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIQAAABrCAYAAAC2VirwAAAAGXRFWHRTb2Z0d2FyZQBBZG9iZSBJbWFnZVJlYWR5ccllPAAAAyJpVFh0WE1MOmNvbS5hZG9iZS54bXAAAAAAADw/eHBhY2tldCBiZWdpbj0i77u/IiBpZD0iVzVNME1wQ2VoaUh6cmVTek5UY3prYzlkIj8+IDx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iIHg6eG1wdGs9IkFkb2JlIFhNUCBDb3JlIDUuMy1jMDExIDY2LjE0NTY2MSwgMjAxMi8wMi8wNi0xNDo1NjoyNyAgICAgICAgIj4gPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj4gPHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6eG1wPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvIiB4bWxuczp4bXBNTT0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wL21tLyIgeG1sbnM6c3RSZWY9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9zVHlwZS9SZXNvdXJjZVJlZiMiIHhtcDpDcmVhdG9yVG9vbD0iQWRvYmUgUGhvdG9zaG9wIENTNiAoV2luZG93cykiIHhtcE1NOkluc3RhbmNlSUQ9InhtcC5paWQ6REZGRkMzRUMzOEU1MTFFMkI3MTBEODM4QTEyQTZGOUIiIHhtcE1NOkRvY3VtZW50SUQ9InhtcC5kaWQ6REZGRkMzRUQzOEU1MTFFMkI3MTBEODM4QTEyQTZGOUIiPiA8eG1wTU06RGVyaXZlZEZyb20gc3RSZWY6aW5zdGFuY2VJRD0ieG1wLmlpZDpERkZGQzNFQTM4RTUxMUUyQjcxMEQ4MzhBMTJBNkY5QiIgc3RSZWY6ZG9jdW1lbnRJRD0ieG1wLmRpZDpERkZGQzNFQjM4RTUxMUUyQjcxMEQ4MzhBMTJBNkY5QiIvPiA8L3JkZjpEZXNjcmlwdGlvbj4gPC9yZGY6UkRGPiA8L3g6eG1wbWV0YT4gPD94cGFja2V0IGVuZD0iciI/PjnKpFYAAA5ISURBVHja7F1NjBPJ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",
  "the-font": "data:image/png;base64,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",
  "thenestclimbing": "data:image/png;base64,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",
  "thereach": "data:image/png;base64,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",
  "spiderclimbing": "data:image/jpeg;base64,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",
  "thisisyonder": "data:image/webp;base64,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",
  "blocfit": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASwAAAC9CAMAAAA+7rAVAAAAS1BMVEVHcExMTEwyMjILCwtvb2/39/d2dnYCAgIEBAT9/f1dXV1jY2NWVlYpKSkjIyMaGhpDQ0POzs4TExPj4+O3t7c7OzugoKCMjIwAAABfRqUuAAAAGHRSTlMAqcPxggV3/foClIufztfesinnFD+6U2aiUctXAAAACXBIWXMAAC4jAAAuIwF4pT92AAAat0lEQVR4nO2diWLjKq+AnXhf4j027/+kB7RgbIOx0ybTOVPu/ee0jRf4IoSQBATBb/ktP6/kf7oCf0+J8yCPf3mdKDmgCn5xeQsQiseqrsZfXoclBzhdUgtV6qhTuOIP1yGO/4pvSNVxmJ+ZoJJmz3lQCD9YhZz+c/qdOZS3Vcj52iAfi14xSomV/G9fjPmnhkZSAeU0BGe/Ir7q0/oiD6ZGEdKCJQv80swfoaXanXdRjd/QGYUJpKR+fc5d8FleeZBUUdsriVpgyR+ze1kkb6eVK/Ht5ntGAp3WSRcciheRKhpVz7CV+iL/nMLIg5uoq6SE+gIv9W94k38Rt7e/WyrL6RYqWU5ZAYTt5ARApEAMZV9Q9/Q39+VvqPBNZCJ7lEnVEKlU/nLrpXi9FVaes4RQs0kBqO6I9sum/dDf8jF6ZHQZ3wm8PjL5AFggTG2kEMn/JhGKWXp7YwUkCqmoBIuzWVK2X0xe8GOXPNK1wqD7+2qKP0ALJQsr0MjuWICEgYCJN8LKg/HOI8m+pKA0wX6R1pcywaQUdsl9R4ptHaW/yuH9KpZg0VdUJbI2ZEK8EVYezLeoQtVjaT0xCaF/4XCZ3PkrtZEV4bMob927aS2w1Bct7oX+7b2wItFTv0fBcEBoyk4Nl2Ax7zss/U2O3EkhVdn4UVjpJ2HJ9zS3JGpDBwf6c3p3XoGkHgWM5fLnz0rWZ2GlpCejpzYeLEA0le0H6gYmhZf8vyULUKRLg624nAzTuiDQdOP/HBYLCCgdx1hnIbUSyUXs/vewuLXhU5rFdrvLQQrnaObV/wIsbjMMj82WgIXULYqsw+j/WcGvW5oxh+2sfkc0QqL7EeEfkSx8IXqG5DTC1NpL3QxSmXXs/JdgsfRYhkfQarKXotHv6qV/DSw1gTvvhnPCIl7KflI2uepsIG+o/49Iib9FZ7G38rTX8ggWC9Kd8OCPiO54pPwLJCsHiRqmW3Ley+uBJYyO1zApjw2W/vy5IUbRhrHqBTk5CZ7vrT5YPPjdolPWPYyNPxsWxWWKZSgnr4o35nAClli6naf7sTv67f6/12GhmxfdnUu9dYzm0Ct+EhY88IxFn90h0vPu8iIsZGHEZbhgjCbqFEh3UPs8LB9LcnrpENpbZeslWBDBGmblaNob0uQ7oZiW/Qk7WL4ZoZvUKtgIwv4yL1VbT4e4CgtJTTA7c/nQgdfTHdSzSdZFXDj9piEFXM/wD+RovMRL3+S++yIsityVjtnZUtCUdAX11rBS0UYXHVrgzrkbIWkS9nvUgqRd5UUSUM3VURLBJVhGqN0+O1u1J8u0ut++fQ0rE0VRXXAAphQsUzEfg9TUhqkoHyKrI/8Qs20WRnuzJMOwmp3XeVhG5O60hiH9O25VyVayijuY6eUJM10Yimp5JAe2FSx1wcOXBrBUBQzFGW4HWALCkINtgDoHCw1NjrKcJLXwSmXdtRg4YKXGtMYptqsINGfSqO5DjsAUYaE1kcCQ7KeFIxXOSRMML4sUeV2HxfOZ1uI4OcdLaEuIRi0rLHaYFg6FiLYn5I6ZMhMHqs6Up8GSpd/ptY6Hm+GbTpNM11j0uzQiLyxOoNw5cXdtOfxQUM6Lki+XZKEJ+tCSYvLCJBtb74qDyqgzw6L6pOWxbElYmVFzhiVghKquwsqXwe9QqKBhR0qfcxKUMnDCUlqnifemCboFS2v6lgsWEBZ3L6zQrGWy/CZrdRVW7Erf2IGovdoZ1b3SzbETVqpgxWTKYTwRXO2cWbNv+gEs+ePTAytfwUpXsC5KlmqU10RA70ASGVlLh9eLZ+yWrBQlCwupXsrZytet5LHqGJZHsoIjydqbTh5Y1WHfIkX6jICTylbyjgJSTupTsLC/yeknKKq144eGCTSRvwir/05YHj2k8uAKbXypcMP92BJLvbCWiUdM83FTUfEcnidT74PVfh+sBY66Qyt4FV3G7vgyLKPHKefiSqUbc3gytb8Oy7jhPbDIjQlRvtQYezliZYtmnYElaW+SJNfpf8tAyZMDU1V8EVYqkt6493tgoflI8eOt50FH/xwTIx8shzmlZ3BoUqQC44zKFzT3/KZXYDUmrOibYaXU14qDyBRcEtm7oxcWjhkb/w6S2pnGPL5gkPrrsL5TsjCIt04FtxezO66nLn7JoruhO2JOaW4lZVwrLRc1b/06rOb7YAnM1nMrpG0roDtmmz/7YbGdG9HczkkKrwWrtRyLxetwHlbshrUzaK/BCnUe6KkJdcrd0Ryez8ES3MWmAcJHqTNygbnKz6Is5/SyZEmxrVc6qzm69xKsUCoqBynZP62JtNgd54dZo5Ow2Do5mm7BOylZMozkL1dhBW+D1UTC+gWj8yS1O5qVYXFrvbAcwR4c5FzdLzXTSl+C9S7JShGWtTnhc+6m1uEa9MGSmuapvoVTXdt4qoCxRmvQFyXr8U7JWtcYFAs6JeUcJLLOpP2S9djlh/pI0eiBc1EU6O+AVdZH934JFruM0UeIXkLlV9m02QdL3XAlZVknS7arZMlvkaw3wcJuwA45DLKAQZQ8hNhYjl5YYlkn4eG1ST81nvIarHwNa/ntmyWLg8GmS4Cc0CsnkR+W1nw+nxhPtGzrfl6DFbhhPfZXvwZLXkr5Rdsnor09300Z9MMSHJd9coKti1RpJfU6rLtZtfJNsJIgdsbl8tVzT8JiHmructulLOspqdN7/Q5Y29jwF2Ad1GLtZToNS49z5ORBl4Y2qIqjMeBFnfU0q1aYsOrtBgTvg/WSZGleamFOeQdzAo30in913vaiZB3A2mbH/URYhAQd1uTm8E7e0xct+P8BLGGoc21QuVGh3yHJrrtoTsNShmT8Y2GxOdF63Ryo0cqktbpojvNbN7DKuxUWb//yg2Hh1R5S6Phid6RNsg5zjw5h4RJ1iskl93LMfwKsI5vdsYR6IZUt4cotLLUo/zi3TcEy2l+YsBqdgoLr2VNR3cx2vA5rk4NwFpbx58sFI2/zMOs5+B6WGlcxt83+1eZBa8KqNrAw8Ia+cWnGtN8BS2/pdA0W97Hw1LLMDQPoflGHobCMn72DZaYDW9TXRg1VS6fMQLIonJSiffd1WIioS1byfk6y0kerwnb1VPqWZVpI8dT0IMiKrSYJtOYCOmBh9x5gryydW/dlWPnSp9Pa0A8nYKVKLSu7IKsj0bQHyzK3qMSylCM+jEiveIVPCy8bLM5K2GZafRGWsXQAP6HlArkfVsieu7qI5lld2pwwPek7vxtRxTOw9I27PaT2sJR6qGm+sJb0l2FlJFmrPFPQsZQ/ejg3DIKpJEOTZ32QS8ouQEdSKfr6KVmUG3wWFtttt9VqrHgvWc5g34uw1AYWEpaRuro8Qv7vrnipJtDOTRtYj/V9KCuce3svJ3uWPQdyoik3c3kvwOJXUnJtboFVVE+by+N1WPjC5zTd7G5z6iizXve9hSVfsglP4NQmgs0Kss62fgPzQHD9dENLg/LrsLjCDabn72C188FAcwxr2MPK9JTtYPTipYJ6R4EdrJ2hudzSdKp/r1YG6dwcHgLM/S6vwhJMHlYJm3fTIw7ctAewqlszFTvJguxr33JlDirAXhVWyXLc0t8wzy9f1pyRA9XYOg4vnHA28gIsAbxGhFVsYbnvOYYl2sL8VMKCdRDp8UPN10K46hwsvsXI18cFHdmjiiy7r+CQ+CIsIRywnK1JfZK1giWbMZl5ficKrj6soul5DhY/GrO4YUO2saiSaVIBI22mg+0ux03M6v8ELNID/RVYaX0pEgq3ANvaiPZ4YAnehBO0uOQ1SYPH2L8RdCbkMqXiQ7D08FNOF2Adab+Dd22CXj5YQvDeR4nS9YnAJdBkw8Jml0Au+wgsnWRcp4deBxus18r6GX5YQnAm0TxMoaquQKfVA3ZQBWkV5yTL/aYzsFJhOMuuKHhf605fdwqW4BkdbXWHCaQRWGBoUZzuho6XEazSCYtGZ3g9jMLfBIsXZZ251ICFVfA8N4V4BUYL5ZRbK4JTsJrCuUDyEBYtQePcPXr612Hh99y0tHeM93KCBQZU2lgXpa+uJ6UB19SRWVsvrFQ85wIj2PvpJsGypFHRzGprT34ZFmpvZX3epN7FvA7PHfCSjI1WWSGvMSKfmEWK6nVYsnlGFsnqJS5Ymamodk97GVaacbeGyuiMjeO1dCRZFKVfbPPDQellWBW+y7KZG8FK1sOPqah2Y8XrsIiU3nsODTcvL3gJXMf5H7BSw2PBfQWWzghYv8QKy1RU29q8DCvTaIwJNQX6jkUlFY+ZNkOEZ+skvudRd7TCms5Klg6YmQmGVligqGykxKuw0hUpmxjbPtLPfcx1uvoMfnscbr/5RVj6JTqDIrXAUlXDYcpWhUsTaRNHuHS3/TM33XN7/6LgjT/ySO3y/HwdluBkHNoSwQrrWbrG5ssTaSblVeR6a0hL53cZpWiyt5HdUfkdsPglGbhOEFa+huWyl6Gxz/B5ZSItaDOBh9/1wK7NXVLHgQW/qK/dUPRNsPgloeyPHQYsZi8sDlEG3XgWFrzjfo4U3gBmSrNNgjme7ui0tU2C3zfDyp4zZn34YYFSwUVXR4khBqwVqRNmOj+DHFqJERP0zQ31bsuYOkp//S5Y2DmUU5q34ziEhWB5h5IzsOAO1c+v7q2Nz9G8OHnjhItGmIuq1F++BRY2RIVadWaNT7Iyc6GoH5YZz3M2MoWFTs7pO/KKYGvb1UTavVkSDam8YPELsPRJKuQi4yiYDdZjDaspVnsO+WGFi23iJKU6TrMkzFrbLud3yhcsG0+wuDe7eGn3MYRdvyJZWebcLW4La/X8+jh8vYOVtJF1q+M1qVQ5zbvkWKFBJ3gU0a2QsGjzyefxtJAVgJxsvwprwKNC0K2/3/jsENY2bdADqxknPPLFMdajgcC7WeXIyznHw0XDc4f5Y70yQrwJo6Tu5yl7CZZajdol98qV0pYH00qWyjWs4AqsNNVenX1c1CQFy1BU/yZelh2dUAuREQUzoprtqjvuFLYvJLdtObfiRVi8lbE9+e/bYN1n6CRha5mF4M86Ci5pjSMPMFO5Ww+3nk32t2m61ctj2jGyBSPxQzWQ3hpuzCuSdVS+CZYwRm8lB6tcDrTU9GZvwySljxSorHxdGmeWCGOO1ADgacD8LFbwCsFuWkjfRjVOT91NPw3rkZ+HpSqoj8bpk4HPCsLOo0l1s54BohEje292N6b3xvKkB+R3rreEkl1d/dYb00I0/h/lOMDcjVXAT4bFEWVs9w1V5SJTcHuXYJfDLTxSMI8xEyVkMzbTWx+KkI//Wmcr19GSJYNjlwrkENbErN+HYcVXYJFgwIl+EYbTu1KTivH8PLE6ck/ofBCaIFWGiElYtKnvVrLSZSF90WOCF2FdeQXeDisyb96uR/HBEiwwd/MQ4BzVVGaxwTFoo52SPedFw4chC+ROslL9pr4bcOtJwvpuWKN5wxEsNZ56YeEnnBQFtw+oplyWKicTR2r1kbm5gRUWSRaXrDMXRXwYVuOABVISD3tYR4fotdMQs5pympE4t7iV0dQDrKV4JEvDMhvzSVhpb4OF/alL6ixZ+bMeuL2SI9QAAoMGkXNOQ5MaOQnsRdmcgbWWrPRPwhIbWDA3pF1aVXKF6VaWxRkHMlicIQUJL9EpWD9XspqBcsQoJXgLK8Xx2zX9EE49tSWlfvXBUhKsEnR/qmTB4p1lO+mdZMEfwa2bHojQnhQGAkxSwgeLTfxM7BT8Z2EZZYGVAqwYU7L5TxtYgkc+d1RqTwruUKbnxpnjkSy18BneUpsa7Hth7TYMOwVLR05qYficbLBYk9sD/m5S990Y6YSlpjtSDKXpCrPOZySWTRY/DaszG9Mn1AYVk8Pk8tXTLLDEwtbjTQZ7Qtnpe1IuWHBSRDCST1G9pU0mIx77J2HJGbAAPURB/LUV5YQlUMHvk5QspIwtBfywIHV9LB98y5KIQ4PwH4UVRlAZzsTcNPgAFuNYp78td65kyjp0rmGlOJEGd455yya+GP5RWMkdfR827/gxLEEzY46y6CsRYhlRwNXlQjdgwSjbV92EicabW1Ijfv1HJStNSjNauYNVCd+pSepTjrJwJroUN0Xq+FaGxaHDxLE0Ct9CF0WD6QL+MCyuiINDfSbKjI49zqridIdjUrJ3wXQHZK+u/DtZaF7mgsAPwNqrF1eDUg41CV9epyD1JXtf5d0TDPVQApIFVr2fFN0I+h5dZjFson8Aa/wWWC4lsq8XGhXn8jqxHf7d05CU7FFFJsK5TPbxi+N6qX84aBT/CFg4P9EbYPf2ZKptO9KlOc5rtLMU7Kj2eRRJPHoPHeCQCMOE/hOwdGSc81tWDfSqr4NPEfx66ewL630WXsEsdJX+ACxSC0SmMfOB6heOod88WC/4fe0Zu9IUOojxJlir/Qn3DVqyeThBXs8Cs+M8WHdBTxcsvb8twSvvXZ6POVeLFeUnYfGk13AoaG2s1/OAXX5xvxPOJIw3S7T9N/leoidV6ZtgDVZY7Koqt8kICy+e21oj9u72qH+aZR/O4zmBCaFuz3wpIF62LJrvgdWLbdnktm6rR25OPkpdLAdUeHvKxjCS5rcfFtZGjgPVmTFYff5WWHuzVC/1P0of0m5hCN07jqHfNHqzB4dXsnhdAWJqzn0p74K1PR6Fbe/DA16WS42Aw3IMvfWbh6tbfSqc3hfqEBaR4l7OAu9zMwKs9R683w5LLyrw78RgEtCZkWae9UoiMzp2VWen6hyKA8lCF4aU8O2CH9gpx9iY9E/AYsV90XZa80qXY+j1RlJ6vbchT0GHvhWXZFmXRgmDV2HzTF+CJUkXD5P3KZ2lDrE440hPt46lFS+dzY3DI1r3Ge8kMKI86VOJg3uEO2rZJGuzjGVfG/yC1nld12DhGDXfsF2XYGXCfzwH78Vrz25g+4btwccwzITOSI2EVFL5v7EZ65m2H9vC0ilax9Yuf0F41WYY8sDSta1WvttTsGrD/eTytcEsrnScnG3h1VPEsVmSWXEPtmmEZdlVP2E3XEsWbTlwal6wUN1lsXolS2PG6CXOT7IzOqtpeJ2Yo3LgzXtO2H6H5FONyC1ac7BhCBZVrv6/UhjVBpbZuNNZ6SItZ7UmvFAvZdS8PLCWVQ0pGUDoST8BK54iCCi7LCoYr8suJ+Po+HRMOg01mihLAu4BuQoGKWNjP2ddEDdFSEHBRbIyYSq+8wt+eCQwVYgbVh6Ud7K1eS2FoAnJrT4BS52M7RxYMIRIx6AHnJXtOnc1pa4BqXgkTtQHg6mvgiC6T1KyhnAsSv4MYKFM6V3JTw/FBi/TxeaGpWQDYnxmOBR+btqi3J3Ya4EF2Z6WauKMDLOK9TajePZEbDm2DH6mrOTVsoxB/mWWX5ucNVdVGwRd3wXaa34TnPF4YAvw310fLvEeVNcHsGznNlPNOz8rEheVHbviRZMTy5m5mK/Fe/EZpOoC14/Fiz2lLpQjnxxy1R6Jt6Yf1cHVulYgWWmtc0RcHggQnvpIXWozUT7oCBZoBUx2EQt/2Aj05JHusvkKCu/2SB3Dcr6pcUO+7A6JvQg3al1fLs2E5+0RS00XzpC0UGFt4zEZUIfc+kLb40cDzL2M5P89DxIuaQKiduw5lCzMYhxR9Qqd62zb8vaAmLqY2g9ZnnlwKJfG+fZhO3f6T/yh1FNjEIwCBr4hnCSsYUJLtGvEkzQ8KwCHSAkesNR4Hd5h4PIM3OLeTeIAFn6JAR4OzmcmXQHFLSReobGnoO/6fEy48+kPYuSsdkOLazwYG2Cpqzr5YRHOIz8C1+/YxQqPr6/mZdPUVNq4UfHQ6fRb4VKXR23mg0V4hmnzHb/Ca4jPPoG1U6xlHDh1yahOXVaSpXZ0lf2u7XC604pOmVthFLCTRl4Do+u27bjJkxqKVUaW1o11lD7LhDukqeTUL02RtPy3Y1g8pz/ae/0cryus83jV+yAwHGZSUXWh5HIvilr9SfbBEaKganvrx6Mzq5xjzqopK6neEFp+vtqICTL/lGqSllEmhDFhV5OMBM/EPAXrdZFaP+T1O8dOiVRye8ofpeUpzYQYrK4hmHvZP5tSddk+mhLjJaT9wFeBHhCcfuN2rJvj3B+0HEV5Anl1fwYWXpPEavGkBuSH9SeL7H4PcZf/9kUjmY13iWDCQS+uo0RK2Jh2agp0F/3aqIHeDxqX5uow/cb1APZsZcAQPjtKtFfrOOPcXLvz82FV9eMZqPSJ+wSgYjDeFThRP6U9mtTjXf2GhsP+fvRVhLwHK/3VkQfPyWzDVDWPCeyk1cY6Px3WLQzRXHiMKBfKeq+TIJhEKMpAffMJ+EmHaNjfDsbeWM4Yz1ie6s6Dl1oxphEpj/82WHehzM6RfQpxJNkNyh1TPm9ilsJWjcjqYa88jarrQ9k9a3cAMo3CfxGsIGja/qYOxaTZcylUp5TogrYYn3zYivogra0dEScTW4PIv8KC951w6qzsp8GCA14f2kCVyqppleqSLQqeCVqqsVT7soO1Ijpd96trd/TscYGV/kjJuj/RkRXgCFiXSpurwwJm5WgYVdOUURHc1Prrk+XK2p0uMlyszTJuylmNQ5L/WJGVXaok59DZHfTUTB7kQq2cAnU/9L1v6Yf51LOSBYU9CnjeMOdVfF8j31SGYYLU6zwHu3To1V73St1L26I/5TyCcl6yeAZBk3O8kk6C/VlitStKtGZkdROS0FRHNWowML1O1/6iZOEfJC8lWb1z948fVvKgjchn1YQSVtE+C9mKx97A8j3nvGTRHchrnrZnwfzgAkYCzIGqhxoBG9X3clAfV6b6VyULbyLP9t9BCgrVtOtHSFs7ERCwPuSqZNF9+TXn548o0gQNC9n3uvHV+1+QrL+0qBTfjOPPrz3gNcn6K0s+ROQlffH+f0iygq8OSP+UZF0MMu1v/6ck64vl35KsL5ZfybpQfiXrQvmVrAvlV7IulF/JulB+JetC+ZWsC+VXsi6UX8m6UH4l60L5lawL5VeyLpSjXIfwF9a64J5/Os1fS5b6069kbUoejLcGYvC01kWlLgC7rI5+WlD+J5SBtrFOYT94JPVIxq8lz/4/CwXlZzjt/YHHxG8T73/LUnhlWdk8orCiU5N+SR0WlWOiMnV+MZ0omBVoXU709vIf8aeOEpHNqyYAAAAASUVORK5CYII="
};
const tinyArt = {
  westway:'<path d="M4 33 16 9l8 11 8-7 12 20" fill="#bd2431"/><path d="m10 23 7 15 7-11 7 11 7-15" stroke="#fff" stroke-width="4"/>',
  tree:'<path fill="#67a973" d="M24 5C17 5 12 9 12 15 0 21 9 36 19 34l5 2 5-2c12 1 18-13 7-19 0-6-5-10-12-10Z"/><path d="M24 43V16m-8 6 8 7 7-9M13 43h22"/>',
  flower:'<path d="M24 41v-9M24 39Q5 41 6 28q14 0 18 11 5-11 18-11 0 12-18 11Z" fill="#71b695"/><path d="M24 8C11 0 8 10 12 14 3 19 7 30 17 27c1 9 13 9 14 0 10 2 13-9 5-13 4-6-1-13-12-6Z" fill="#e76451"/><circle cx="24" cy="18" r="6" fill="#ffcf76"/>',
  tower:'<path d="M8 36h32v5H8zm5 0V19h22v17m-15 0V25h8v11M5 19l19-12 19 12Z" fill="#edbb7e"/><path d="M24 7V3M8 22h32M5 42h38"/>',
  pagoda:'<path d="M17 38V14h14v24Zm-8 3h30M24 14V4" fill="#f6bd73"/><path d="M6 32q12-2 18-10 6 8 18 10H6ZM9 22q8-1 15-9 7 8 15 9H9ZM12 13q8 0 12-8 4 8 12 8H12Z" fill="#52a398"/>',
  leaf:'<path d="M12 35C1 10 26 16 39 5q7 36-27 30Z" fill="#7ab976"/><path d="M6 43 32 17M18 30l1-9m2 6h10"/>',
  river:'<path d="m6 27 9-18 9 18H6Zm15 0L31 5l11 22H21Z" fill="#4ba17e"/><path d="M14 27v6m17-6v6"/><path d="M4 34q6-3 12 0t12 0 14 0M6 41q5-3 12 0t12 0 12 0" stroke="#2e88a0"/>',
  heath:'<path d="m25 11 1-6 1 6M5 29q10-17 26-5 7-2 12 6v8H5Z" fill="#9aba69"/><circle cx="26" cy="15" r="7" fill="#fabc50"/><path d="M5 38q17-18 38-8" fill="#449579"/><path d="M8 42h32M7 13h7m22 1h5"/>',
  fountain:'<path fill="#a5d1e4" d="M5 25h38Q25 42 5 25Zm12 17h14l-5-9h-4Z"/><path d="M24 25V5m-17 14Q12 3 24 24 34 3 41 19M12 21q4-7 12 3 7-9 12-3" stroke="#2685a8"/>',
  dino:'<path fill="#82b980" d="m5 17 6-8 11 1 3 7-7 3 5 8q8-4 18-1l4 3-9 6 1 6h-5l-3-6-8 1v5h-5L11 22H5Z"/><circle cx="13" cy="14" r="1"/><path d="m25 26 3-6 5 6 4-5 4 6"/>',
  farm:'<path fill="#ecbe7d" d="M9 40V21L24 9l15 12v19Zm10 0V27h10v13Zm0 0 10-13m-10 0 10 13"/><path d="M5 22 11 12 24 5l13 7 6 10-6 1-13-11-13 11Z" fill="#dc5b40"/>',
  crown:'<path fill="#f4bd5c" d="M11 33 5 13l11 7 8-13 8 13 11-7-6 20Zm0 4h26v4H11Z"/><path d="m24 19-3 5 3 4 3-4Z" fill="#d74e35"/>'
};
const parkMotif = new Map(Object.entries({
  flower:['Allen Gardens','Bermondsey Spa Gardens','Bethnal Green Gardens','Vauxhall Pleasure Gardens','Wapping Gardens','Weavers Fields','Island Gardens'],
  pagoda:['Battersea Park','Victoria Park'],tower:['Gunnersbury Park','Victoria Tower Gardens','King Edward Memorial Park'],
  crown:['Kensington Gardens','Green Park','St James’s Park'], farm:['Mudchute Park and Farm'],dino:['Crystal Palace Park'],
  fountain:['Soho Square','Russell Square','Lincoln’s Inn Fields','Dulwich Park'],
  river:['Mile End Park','Burgess Park','Potters Fields Park','Thames Barrier Park','Southwark Park','Morden Hall Park','Finsbury Park','Sutcliffe Park'],
  heath:['Hampstead Heath','Peckham Rye Park','London Fields','Haggerston Park'],
  leaf:['Altab Ali Park','Shoreditch Park','Tanner Street Park','Walpole Park']
}).flatMap(([k,names])=>names.map(n=>[n,k])));
const iconsByKey=new Map();
function directoryIcon(p) {
  const gym=p.kind==='gym', art=gym?null:folio.find(f=>same(f.p,p));
  const key=gym?gymBrand(p):art?.key||(p.n==='Queen Elizabeth Olympic Park'?'stratford':parkMotif.get(p.n)||'tree');
  if(iconsByKey.has(key))return iconsByKey.get(key);
  const picture=art?.art || (key==='stratford' ? docklandsArt(key) : '');
  const svg=picture || '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><g fill="none" stroke="#173956" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'+tinyArt[gym?'westway':key]+'</g></svg>';
  const image=new Image();
  image.onload=()=>render();
  image.src=storedIcons[key]||'data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(svg);
  const badge={image,bg:key==='castle-climbing'?'#1b3350':'#fffef9',key};
  iconsByKey.set(key,badge);
  return badge
}
function emblem(p){
  if(!['gym','park'].includes(p.kind))return '';
  const {image,bg}=directoryIcon(p);
  return '<span class="placeBadge" style="background:'+bg+'" aria-hidden="true"><img alt="" src="'+esc(image.src)+'"></span>'
}
function directoryHeading(p,address) {
  if(!['gym','park'].includes(p.kind))return '';
  const desc=p.kind==='gym'?brands[gymBrand(p)]:royalParks.has(p.n)?L('皇家公园','Royal Park'):L('公园与花园','Parks & gardens');
  return '<div class="placeIdentity">'+emblem(p)+'<div>'+(desc!==p.n?'<small>'+esc(desc)+'</small>':'')+'<h2>'+esc(p.n)+'</h2></div></div><p class="muted">'+esc(address)+'</p>'
}
// Separate a short filtered list with leaders. Never alter the location
// passed to the query, distance, comparison or journey planner.
function spreadPins(pts,r){
  const gap=r*2+10;
  for (const t of pts){t.px=t.x;t.py=t.y}
  for (let k=0;k<14;k++) for(let i=0;i<pts.length;i++)for(let j=0;j<i;j++){
    const a=pts[i],b=pts[j],dx=a.x-b.x,dy=a.y-b.y,len=Math.hypot(dx,dy)||.1;
    if(len>=gap)continue;
    const scale=(gap-len)/len*.504;
    a.x+=dx*scale;b.x-=dx*scale;a.y+=dy*scale;b.y-=dy*scale
  }
  ctx.save();
  for (const q of pts){
    if(Math.hypot(q.px-q.x,q.py-q.y)<2)continue;
    ctx.beginPath();ctx.moveTo(q.px,q.py);ctx.lineTo(q.x,q.y);
    ctx.strokeStyle='#153755';ctx.lineWidth=1.6;ctx.stroke();
    ctx.beginPath();ctx.arc(q.px,q.py,3,0,2*Math.PI);ctx.fillStyle='#153755';ctx.fill();ctx.lineWidth=1;ctx.strokeStyle='#fff';ctx.stroke()
  }
  ctx.restore()
}
function identityPin(p,x,y,r,group,highlight){
  const park=p.kind==='park', edge=park?'#266d55':'#984326', {image,bg}=directoryIcon(p);
  ctx.save();ctx.translate(x,y);
  const disc=(dx,dy,size,fill,stroke,weight)=>{
    ctx.beginPath();ctx.arc(dx,dy,size,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();ctx.shadowBlur=0;ctx.shadowOffsetY=0;
    ctx.strokeStyle=stroke;ctx.lineWidth=weight;ctx.stroke()
  };
  ctx.shadowColor='#182f4855';ctx.shadowBlur=5;ctx.shadowOffsetY=2;
  if(highlight)disc(0,0,r+5,'#f5ca6b','#173956',1.5);
  disc(0,0,r+1.5,'#fffef5','#ffffff',1);
  disc(0,0,r,bg,highlight?'#173956':edge,1.55);
  // A number represents a collection. A single brand must never
  // appear to identify all the different operators within a cluster.
  if(group && !highlight && (park || group.some(q=>gymBrand(q)!==gymBrand(p)))){
    disc(0,0,r-2,edge,'#fffef8',1);
    ctx.fillStyle='#fffef8';ctx.font='bold '+(r-1)+'px Arial';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(String(group.length),0,1);ctx.restore();return
  }
  if(image.complete && image.naturalWidth){
    const size=(r-2)*2, f=size/Math.max(image.naturalHeight,image.naturalWidth);
    ctx.save();ctx.beginPath();ctx.arc(0,0,r-1.7,0,Math.PI*2);ctx.clip();
    ctx.drawImage(image,-image.naturalWidth*f/2,-image.naturalHeight*f/2,image.naturalWidth*f,image.naturalHeight*f);
    ctx.restore()
  }else{
    ctx.fillStyle=edge;ctx.font='bold 13px Arial';ctx.textAlign='center';ctx.fillText(p.n[0],0,4)
  }
  if(group){
    const dx=r*.73,dy=-r*.78;
    disc(dx,dy,9.5,edge,'#fffef8',1.4);
    ctx.fillStyle='white';ctx.font='bold 11px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(group.length),dx,dy+.6)
  }
  ctx.restore()
}
function directoryHover(p){
  if(p===directoryFocus)return;
  directoryFocus=p;
  const area=$('content');
  area.querySelector('.isLocated')?.classList.remove('isLocated');
  if(p)area.querySelector('[data-a="'+(p.kind==='gym'?'place'+P.indexOf(p):'parkid'+parks.indexOf(p))+'"]')?.classList.add('isLocated');
  render()
}
function hoverRow(e) {
  if(!['places','parks'].includes(tab))return;
  const a=e.target.closest('.pkrow,.listrow')?.dataset.a;
  directoryHover(a?.startsWith('place')?P[+a.slice(5)]:a?.startsWith('parkid')?parks[+a.slice(6)]:null)
}


function frameDirectory() {
  directoryFocus=null;
  const group = tab === 'parks' ? visibleParks() : visibleGyms();
  if (group.length===1) return center(group[0],13.6);
  fit(group.map(p => [mx(p.x), my(p.y)]), wide() ? 94 : Math.min(70, Math.floor(w * .18)))
}
const allPlaces = [...P, ...parks],
  toKnown = p => allPlaces.find(x => same(x, p)) || p;
const coverageCache = new Map();
let saved = [],
  savedOK = true,
  editEnd = -1,
  priorView = null;
try {
  const arr = JSON.parse(recall(savedKey) || '[]');
  if (Array.isArray(arr))
    for (const p of arr) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < -.8 || p.x > .55 || p.y < 51.1 || p.y > 51.9 || typeof p
        .n !== 'string' || !['point', 'station', 'park', 'landmark', 'gym', 'place', 'postcode', 'area', 'bridge'].includes(p.kind))
        continue;
      let q = toKnown({
        n: p.n.slice(0, 200),
        x: p.x,
        y: p.y,
        kind: p.kind
      });
      if (coverage(q).inside && !saved.some(r => same(q, r))) saved.push(q)
    }
} catch {}
const isSaved = p => saved.some(x => same(p, x));

function modifySaved(p) {
  const remove = isSaved(p);
  if(remove && selected && same(p,selected))savedBrowse=false;
  saved = remove ? saved.filter(x => !same(x, p)) : [toKnown(p), ...saved];
  savedOK = keep(savedKey, JSON.stringify(saved.map(({
    n,
    x,
    y,
    kind
  }) => ({
    n,
    x,
    y,
    kind
  }))));
  toast(!savedOK ? L('当前浏览器仅在本次打开时保存', 'Saved for this session only') : remove ? L('已移出收藏', 'Removed from saved places') : L(
    '已收藏在此浏览器', 'Saved in this browser'));
  updateHeader();
  sidebar(true)
}
const starButton = p => '<button class="fav ' + (isSaved(p) ? 'on' : '') + '" data-a="star" aria-label="' + (isSaved(p) ? L('取消收藏',
    'Remove from saved') : L('收藏此处', 'Save this place')) + '" aria-pressed="' + isSaved(p) + '">' + (isSaved(p) ? '★' : '☆') +
  '</button>';

let savedPick=false;
// Shortcuts use the existing map state. Only the person using this device can opt in to location.
const pinGlyph='<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.6"/>';
const gpsGlyph='<path d="M3 11 21 3l-8 18-2-8Z"/>';
const compassGlyph='<circle cx="12" cy="12" r="9"/><path d="m15.8 8.2-2.4 5.2-5.2 2.4 2.4-5.2Z"/>';
const starGlyph='<path d="m12 2 3.05 6.4 7 .94-5.1 5.02 1.26 7L12 18l-6.23 3.36 1.25-7L2 9.34l7-.94Z"/>';
const filterGlyph='<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>';
let locationTicket=0, locating=false, savedBrowse=false;
function drawNavigation(){
  const bar=document.querySelector('nav');
  const items=[['map',navIcons[0],L('地图','Map')],['discover',compassGlyph,L('探索','Explore')],['routes',navIcons[3],L('路线','Routes')]];
  bar.setAttribute('aria-label',L('主导航','Main navigation'));
  items.forEach(([key,shape,name])=>{
    const el=key==='discover'?$('discover'):bar.querySelector('[data-tab="'+key+'"]');
    el.innerHTML=icon(shape,21)+'<span>'+name+'</span>';
  });
  const savedBtn=$('saved');
  savedBtn.classList.toggle('has',!!saved.length);
  const name=L('我的伦敦','My London');
  savedBtn.setAttribute('aria-label',name+' · '+saved.length);
  savedBtn.title=name;
  savedBtn.innerHTML=icon(starGlyph,21)+'<span>'+name+'</span>'
}
function drawContext(){
  const browsing=tab==='places'||tab==='parks'||!!journeyForPlace()||
    (tab==='detail'&&!marked&&['places','parks'].includes(detailsReturn));
  const key=tab==='routes'?'routes':compact()&&savedBrowse&&tab==='detail'&&!marked?'saved':browsing?'discover':'map';
  const bar=document.querySelector('nav');
  for(const b of bar.querySelectorAll('button')){
    const active=(b.dataset.tab||b.id)===key;
    b.classList.toggle('active',active);
    if(active)b.setAttribute('aria-current','page');
    else b.removeAttribute('aria-current')
  }
  $('aside').classList.toggle('startView',tab==='map'&&!st.choro&&st.area<0);
  labelPanel()
}
function labelPanel(){
  const side=sidePanel();
  const name=side?(dock===0?L('展开面板','Show panel'):dock===2&&$('aside').classList.contains('startView')?L('返回','Back'):L('收起面板','Hide panel')):L('调整面板高度','Resize panel');
  $('handle').setAttribute('aria-label',name);
  $('handle').title=name;
  $('handleLabel').textContent=side?name:tab==='detail'&&!marked?kindName(selected):tab==='map'?metric()+' · '+rangeLabel():
    tab==='routes'?L('路线','Routes'):tab==='places'?L('攀岩馆','Climbing gyms'):tab==='parks'?L('公园','Parks'):L('地点对比','Compare places');
}
function miniHome(){
  return '<div class="areaWelcome"><div class="welcomeLine"><h2>'+L('想了解哪个街区？','Where in London?')+'</h2>'+
    '<button class="readGuide" data-a="howTo" aria-label="'+L('如何看这张地图','How to read the map')+'">'+icon('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.55 2.55 0 1 1 4.1 2.07c-1.25.91-1.6 1.15-1.6 2.35M12 16.6v.1"/>',18)+'</button><span>'+busPrint()+'</span></div>'+
    '<p>'+L('搜完整邮编或点地图，查看 '+radiusText(radius)+'内的警方记录。','Search a postcode or tap the map for police reports within '+radiusText(radius)+'.')+'</p>'+
    '<div class="areaActions">'+btn(icon(gpsGlyph,18)+L('使用我的位置','Use my location'),'locateNow','findMe')+
    btn(icon(filterGlyph,18)+L('统计与筛选','Stats & filters'),'showStats','openStats')+'</div></div>'
}
function discoverPlaces(){
  const items=[
    ['browseFolio','tower',L('地标漫游','Landmark tours'),L('24 处地标，逐站看周边记录','Compare the areas around 24 landmarks')],
    ['places','climb',L('攀岩馆','Climbing gyms'),L('按品牌找馆，查看场馆周边','Find gyms by brand and check nearby reports')],
    ['parks','hyde',L('公园与花园','Parks & gardens'),L('查找公园，了解周边街道','Explore parks and the streets around them')]
  ];
  const climb='<svg viewBox="0 0 96 72" aria-hidden="true" fill="none" stroke="#173956" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8"><path fill="#f7d6a0" d="m7 63 12-50 35-6 22 10 13 46Z"/><path fill="#d5744f" d="M54 7 36 36 49 63H7l12-50Z"/><path fill="#98bec2" d="m76 17-16 25 11 21h18Z"/><path d="m18 16 18 20 23 6M7 63h82"/><path d="m28 19 5-2 5 3-5 3-5-1Zm25 11 6-5 4 4-5 4-5 1Z" fill="#368c83"/><path d="m69 49 6-2 3 5-6 1Zm-42 1 4-5 7 1-3 6-5 2Z" fill="#ffdb82"/><circle cx="49" cy="33" r="4.1" fill="#fff0cf"/><path d="m46 38 9-8 2-5m-10 13-8-3-6-14m14 16 4 10 11 2 7-1m-18-1-11 4-7-2" stroke-width="3.8"/><path d="m46 37 4 8" stroke="#d75538" stroke-width="5.3"/><path d="M4 64h88m-76 4h54"/></svg>';
  const rows=items.map(([a,k,title,body])=>{
    const art=k==='climb'?climb:folio.find(d=>d.key===k).art;
    return '<button class="shelfRow" '+(a==='browseFolio'?'data-a="showTours"':'data-tab="'+a+'"')+'><span class="miniPrint">'+art+
      '</span><span><b>'+title+'</b><small>'+body+'</small></span>'+inkArrow(false)+'</button>'
  }).join('');
  openDialog(L('探索伦敦','Explore London'),'<section class="placeShelf">'+rows+
    (draft?'':btn(compareIcon+L('对比任意两个地点','Compare two places'),'startTwo','fullAction'))+'</section>')
}
function guide(){
  openDialog(L('如何看这张地图','Reading the map'),'<section class="introHelp">'+
    '<h3>'+L('先找一个地点','Start with a place')+'</h3><p>'+L('输入完整的伦敦邮编、搜索地名，或直接点地图。选中车站时，圆心在车站。想看住处附近，建议用完整邮编或点选街道。','Search a full London postcode or place name, or tap a street. Selecting a station centres the circle on the station. A full postcode is usually a better starting point for your neighbourhood.')+'</p>'+
    '<h3>'+L('再看范围与时间','Check the distance and dates')+'</h3><p>'+L('颜色越深，所选时段内该类记录越密集。拖动半径，查看 250 米到 1 公里内的记录。人流和报案情况会影响数字，不能据此判断个人风险。','Darker shading means more reports of the selected type in that period. Drag the radius from 250 m to 1 km. Footfall and reporting affect the totals. They cannot predict personal risk.')+'</p>'+
    '<h3>'+L('保存常用地点','Keep your places handy')+'</h3><p>'+L('点地点旁的星标，把它加入「我的伦敦」。收藏留在此浏览器中。用「探索」找地标、攀岩馆和公园，或用「路线」查行程。','Tap the star to save a place to My London in this browser. Explore lists landmarks, climbing gyms and parks. Routes helps plan a journey.')+'</p>'+
    '<p>'+L('只有点「使用我的位置」才会请求定位。位置不会自动收藏。在线底图会请求所查看区域的地图。','Location is requested only when you choose Use my location. It is never saved automatically. Online map tiles reveal the area being viewed to the map provider.')+'</p>'+
    btn(L('查看数据来源','Data sources'),'showSources','fullAction')+'</section>')
}
function londonCollection(){
  const guideText=L('点地点旁的星标，就能在这里快速查看，也能在收藏之间切换。','Star a place to keep it here and switch between your saved places.');
  const rows=saved.map((p,i)=>{
    const mark=folio.find(d=>same(d.p,p));
    const pic=mark?mark.art:emblem(p)||icon(pinGlyph,23);
    return '<div class="savedrow">'+btn('<span class="savedPic">'+pic+'</span><span><strong>'+esc(ptName(p))+'</strong><small>'+labelType(p.kind)+'</small></span>','favgo'+i,'openSaved')+
      btn(L('移除','Remove'),'favremove'+i,'subtle')+'</div>'
  }).join('');
  openDialog(L('我的伦敦','My London'),'<section class="myShelf">'+(rows||'<div class="welcomeLine"><span>'+busPrint()+'</span></div><p>'+guideText+'</p>')+
    (saved.length>=2&&!draft&&editEnd<0&&tab!=='routes'?btn(compareIcon+L('对比收藏地点','Compare saved places'),'savedPair','fullAction'):'')+
    btn(icon(pinGlyph,17)+L('搜索地点或邮编','Find a place or postcode'),'findSaved','fullAction secondaryFind')+
    '<p class="muted">'+(savedOK?L('收藏仅保存在这台设备的当前浏览器中。','Saved only in this browser on this device.'):L('本次打开期间可用。','Available for this session only.'))+'</p></section>')
}
function savedControls(p){
  if(!savedBrowse||saved.length<2||!isSaved(p))return '';
  const i=saved.findIndex(q=>same(q,p));
  return '<div class="savedFlip">'+'<button class="flipSaved" data-a="previousSaved" aria-label="'+L('上一个收藏','Previous saved place')+'">'+inkArrow(true)+'</button>'+
    btn(L('我的伦敦','My London')+' · '+(i+1)+' / '+saved.length,'showSaved','flipLabel')+
    '<button class="flipSaved" data-a="nextSaved" aria-label="'+L('下一个收藏','Next saved place')+'">'+inkArrow(false)+'</button>'+'</div>'
}
function geoState(busy){
  locating=busy;
  for(const b of document.querySelectorAll('[data-a="locateNow"]')){
    b.disabled=busy;
    b.innerHTML=icon(gpsGlyph,18)+(busy?L('正在定位…','Locating…'):L('使用我的位置','Use my location'))
  }
}
function cancelGeo(){
  if(!locating)return;
  locationTicket++;geoState(false)
}
function locateOnce(){
  if(locating||tab!=='map'||draft)return;
  dismissSearch();$('q').blur();
  const id=++locationTicket;
  const fail=()=>{if(id!==locationTicket)return;geoState(false);toast(L('无法定位。可输入完整邮编或点地图选位置。','Location unavailable. Enter a full postcode or tap the map.'))};
  if(!navigator.geolocation||!window.isSecureContext)return fail();
  geoState(true);
  try{
    navigator.geolocation.getCurrentPosition(({coords})=>{
      if(id!==locationTicket)return;
      geoState(false);
      const p={kind:'point',n:'GPS',x:coords.longitude,y:coords.latitude,accuracy:Math.round(coords.accuracy)};
      if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||!coverage(p).inside){
        toast(L('当前位置在覆盖范围外，请输入伦敦邮编。','Outside Greater London. Try a London postcode.'));return
      }
      st.circles=true;$('q').value='';
      selectPlace(p)
    },fail,{timeout:10000,maximumAge:0,enableHighAccuracy:false})
  }catch{fail()}
}
function mobileAction(a){
  if(a==='locateNow'){locateOnce();return true}
  if(a==='showStats'){dismissSearch();$('q').blur();snap(2);$('content').scrollTop=0;return true}
  if(a==='howTo'){dismissSearch();$('q').blur();guide();return true}
  if(a==='showSources'){info();return true}
  if(a==='showTours'){browseFolio();return true}
  if(a==='showSaved'){$('saved').click();return true}
  if(a==='findSaved'){
    $('more').close();$('q').value='';$('q').focus();localSearch();return true
  }
  if(a==='savedPair'||a==='startTwo'){
    $('more').close();
    beginPair(null,a==='savedPair');
    return true
  }
  if(a==='previousSaved'||a==='nextSaved'){
    const i=saved.findIndex(p=>same(p,selected));
    if(i>=0)goSaved((i+(a==='nextSaved'?1:-1)+saved.length)%saved.length);
    return true
  }
  if(a==='hidePrints'){$('more').close();atlasAction('toggleArt');return true}
  return false
}
function goSaved(i){
  const p=saved[i];if(!p)return;
  if(editEnd>=0)return chooseResult(p);
  selectPlace(p,true,null,true)
}

const navIcons = [
  '<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2ZM9 3v16m6 2V5"/>',
  '<path d="M2 19 10 4l4 7 2-3 6 11H2Zm5-9 3 2 2-3m2 2-2 4"/>',
  '<path d="M12 2 5 11h3l-5 6h18l-5-6h3Zm0 15v5"/>',
  '<circle cx="5" cy="6" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M8 6h9a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6h9"/>'
];
function updateHeader() {
  arrangeNav();
  if (typeof window === 'undefined') return;
  document.documentElement.lang = L('zh-CN', 'en-GB');
  document.title = 'London Safety Map';
  const text = {
    about: L('数据来源', 'Sources'),
    base: L('底图', 'Map style'),
    close: L('关闭 ×', 'Close ×'),
    language: L('EN', '中文'),
    mobile: $('aside').classList.contains('collapsed') ? L('展开', 'Show') : L('收起', 'Hide')
  };
  const al = {
    brand: L('回到地图首页', 'Reset to map home'),
    about: L('数据来源', 'Data sources'),
    base: text.base,
    close: text.close,
    language: L('Switch to English', '切换至中文'),
    handle: L('调整面板高度', 'Resize panel'),
    q: L('地点搜索', 'Search places'),
    go: L('搜索', 'Search'),
    cv: L('伦敦地图，方向键平移，加减号缩放', 'Map of London. Arrow keys pan, plus and minus zoom.'),
    zin: L('放大', 'Zoom in'),
    zout: L('缩小', 'Zoom out'),
    home: L('全伦敦', 'All London'),
    center: L('重新居中', 'Re-centre')
  };
  for (let id in text) $(id).textContent = text[id];
  drawFolioControls();
  for (let id in al) {
    $(id).setAttribute('aria-label', al[id]);
    if (!['q', 'cv'].includes(id)) $(id).title = al[id]
  }
  $('about').innerHTML = icon('<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.3"/>',21) + '<span>' + L('来源','Sources') + '</span>';
  $('go').innerHTML = icon('<path d="M4 12h16m-6-6 6 6-6 6"/>',19);
  $('center').innerHTML = icon('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',19);
  $('home').innerHTML = icon('<path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/>',18);
  drawNavigation();
  inputHint()
}

function toggleLang() {
  const visibleMonth = activeFrame() ? frameIndex : -1;
  let open = typeof document.querySelectorAll === 'function' ? Array.from(document.querySelectorAll('#content details'), d => d
    .open) : [];
  clearTimeout(tt);
  $('toast').textContent = '';
  lang = L('en', 'zh');
  keep(languageKey, lang);
  useLabels();
  updateHeader();
  sidebar(true);
  if (visibleMonth >= 0) showFrame(visibleMonth);
  document.querySelectorAll('#content details').forEach((d, i) => d.open = !!open[i]);
  if ($('q').value && $('results').children?.length) localSearch();
  render()
}
const dataTag = () => L('街道记录', 'Street records');

function framePair() {
  if (!marked) return;
  const pts = [marked, selected].flatMap(p => {
    let x = mx(p.x),
      y = my(p.y),
      d = st.circles ? 1000 / (40075017 * Math.cos(p.y * R)) : 0;
    return [
      [x - d, y - d],
      [x + d, y + d]
    ]
  });
  fit(pts, wide() ? 78 : Math.min(58, Math.floor(w * .165)))
}

function viewState() {
  return {
    X,
    Y,
    z,
    area: st.area,
    tab,
    panel: dock,
    scroll: $('content').scrollTop
  }
}

function restoreView(v) {
  if (!v) return setTab('map');
  focus = false;
  X = v.X;
  Y = v.Y;
  z = v.z;
  st.area = v.area;
  tab = v.tab;
  if(compact())snap(v.panel ?? 1);
  recalc();
  sidebar();
  $('content').scrollTop = v.scroll;
  dirty = true;
  render()
}

function rangeLabel() {
  return monShort(st.a) + (st.a === st.b ? '' : ' – ' + monShort(st.b))
}
const earliest = () => st.choro ? mpsMin : streetMin;
const latest = () => st.choro ? mpsMax : streetMax;
const damageBreak = '2026-05';
const affectedDamage = () => !st.choro && st.cat === 6 && mon(st.b) >= damageBreak;
const canCompare = () => st.a - 12 >= earliest() && st.b - st.a < 12 &&
  !(affectedDamage() && mon(st.a - 12) < damageBreak);
const prevSpan = () => dateSpan(st.a - 12, st.b - 12);

function damageNote(show = affectedDamage()) {
  if (!show) return '';
  return '<div class="dataCaution" role="note">' + L(
    '2026 年 5 月起，这类街道记录骤减，原因尚不明确。请谨慎比较前后数字。',
    'Street reports in this category dropped sharply in May 2026. The cause is unclear. Compare across this date with care.'
  ) + '</div>'
}

// Keep trailing presets attached to each source's latest month. A historical
// range stays put when possible, otherwise move it as a single window.
function alignPeriod(wasBorough) {
  if (wasBorough === st.choro) return false;
  const low = earliest(), high = latest();
  const length = st.b - st.a + 1;
  const trailing = st.followLatest && [1, 3, 6, 12].includes(length) && st.b === (wasBorough ? mpsMax : streetMax);
  const width = Math.min(length, high - low + 1);
  const end = trailing ? high : Math.max(low + width - 1, Math.min(st.b, high));
  const changed = end !== st.b || width !== length;
  st.b = end;
  st.a = end - width + 1;
  return changed
}
// London is the coverage boundary, independent of the simplified borough artwork.

function coverage(p) {
  let key = keyOf(p);
  if (coverageCache.has(key)) return coverageCache.get(key);
  let [dx, dy] = delta(p.y), inside = false, near = Infinity;
  for (const ring of M.outer) {
    for (let j = 1; j < ring.length; j++) {
      let [u, v] = ring[j - 1], [a, b] = ring[j];
      if ((v > p.y) !== (b > p.y) && p.x < (a - u) * (p.y - v) / (b - v) + u) inside = !inside;
      if (Math.min(v, b) > p.y + .01 || Math.max(v, b) < p.y - .01 || Math.min(u, a) > p.x + .016 || Math.max(u, a) < p.x - .016)
        continue;
      let x = (p.x - u) * dx,
        y = (p.y - v) * dy,
        m = (a - u) * dx,
        n = (b - v) * dy;
      let t = Math.min(1, Math.max(0, (m * x + n * y) / (m * m + n * n || 1)));
      near = Math.min(near, Math.hypot(x - t * m, y - t * n))
    }
  }
  if (coverageCache.size > 500) coverageCache.clear();
  let result = {
    inside,
    near
  };
  coverageCache.set(key, result);
  return result
}

function radiusNote(p) {
  let notes = [];
  if (p.basis === 'postcode') notes.push(L('以场馆邮编中心为圆心', 'Gym postcode centre'));
  let d = coverage(p).near;
  if (d < 1000) notes.push(d < 500 ? L('仅统计大伦敦境内', 'Greater London records only') : L('1 公里圈仅统计大伦敦境内',
    '1 km counts cover Greater London only'));
  return notes.join(' · ')
}
let cache = new Map();

function countAt(p, prev = false) {
  let a = st.a - (prev ? 12 : 0),
    b = st.b - (prev ? 12 : 0),
    k = keyOf(p) + '/' + a + '/' + b;
  if (!cache.has(k)) {
    if (cache.size > 480) cache.clear();
    cache.set(k, stats(p, [500, 1000], a, b))
  }
  return cache.get(k)
}

function changeValue(v, b) {
  if (b == null) return '';
  if (b === v) return L('持平', 'No change');
  if (!b) return L('去年 0 起', 'From 0');
  let f = 100 * Math.abs(v - b) / b;
  return (v > b ? '↑ ' : '↓ ') + (f < .1 ? '<0.1' : f.toFixed(1)) + '%'
}

function trend(v, b) {
  if (b == null) return '';
  return '<span class="trend ' + (v > b ? 'more' : v < b ? 'less' : '') + '">' + (b === 0 && v > 0 ? '' : L('同比 ', 'YoY ')) + esc(
    changeValue(v, b)) + '</span>'
}

function priorTotal() {
  if (!canCompare()) return null;
  if (st.choro) return M.metFull.reduce((a, row, i) => a + (row && (st.area < 0 || st.area === i) ? row.slice(st.a - mpsMin - 12, st.b - mpsMin - 11)
    .reduce((s, v) => s + v, 0) : 0), 0);
  if (st.area === -1) return M.history.slice(st.a + 12, st.b + 13).reduce((s, r) => s + (st.cat === 14 ? r.reduce((v, x, i) => v + (
    i === 3 ? 0 : x), 0) : r[st.cat]), 0);
  if (previousKey === [st.area, st.a, st.b, st.cat].join(',')) return previousValue;
  let n = 0;
  for (let group of dataFor(st.a - 12, st.b - 12))
    for (let p of group)
      if (p.b === st.area)
        for (let c of p.a) {
          let m = (c / 14 | 0) + p.shift;
          if (m >= st.a - 12 && m <= st.b - 12 && (st.cat === 14 ? c % 14 !== 3 : c % 14 === st.cat)) n++
        }
  previousKey = [st.area, st.a, st.b, st.cat].join(',');
  return previousValue = n
}
let previousKey = '',
  previousValue = 0;

function monthPicker() {
  const min = earliest(), max = latest();
  const opts = v => Array.from({
    length: max - min + 1
  }, (_, i) => max - i).map(n => '<option value="' + n + '" ' + (v === n ? 'selected' : '') + '>' + mon(n) + '</option>').join('');
  return '<div class="seg">' + [1, 3, 6, 12].map(n => btn(n + L(' 个月', ' mo'), 'time' + n, st.b - st.a + 1 === n ? 'chosen' : ''))
    .join('') + '</div>' + '<div class="row calendar"><select aria-label="' + L('开始月', 'From month') + '" id="from">' + opts(st.a) +
    '</select>–<select aria-label="' + L('结束月', 'To month') + '" id="to">' + opts(st.b) + '</select></div>'
}

function categoryPicker(includeArea = true) {
  let opts = labels.map((x, i) => i === 0 && includeArea ? L('抢劫（个人及商户）', 'Robbery · all types') : x);
  let str = options(opts, st.choro ? -1 : st.cat, true);
  if (includeArea) str = '<optgroup label="' + dataTag() + '">' + str + '</optgroup><optgroup label="' + L('行政区统计',
    'Borough data') + '"><option value="15" ' + (st.choro ? 'selected' : '') + '>' + L('个人财物抢劫（分区）',
      'Personal robbery · by borough') + '</option></optgroup>';
  return '<select id="category" aria-label="' + L('查看类别', 'Category') + '">' + str + '</select>'
}

// Compare
// One shared location picker. Endpoint labels use the same colours on the map and in the table.
let draft = null,
  editing = 0,
  pairReturn = null;
const badge = i => '<span class="letter ' + (i ? 'b' : 'a') + '" aria-hidden="true">' + (i ? 'B' : 'A') + '</span>';
const compareIcon =
  '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="M2 6h15m-4-4 4 4-4 4M18 14H3m4-4-4 4 4 4"/></svg>';

function compareButton(action = 'beginpair') {
  return btn(compareIcon + '<span>' + L('地点对比', 'Compare places') + '</span>', action, 'startpair')
}

function editingPair(i) {
  draft = marked ? [marked, selected] : [null, null];
  editing = i;
  openPicker()
}

function beginPair(initial = null, onlySaved = false) {
  savedPick=onlySaved;
  leaveLens();
  usePreviewMonth();
  if (st.choro) {
    street();
    toast(L('周边使用街道抢劫记录', 'Comparing street robbery reports'))
  }
  pairReturn = {
    journey:journeyForPlace()?journey:null,
    place: initial,
    view: viewState(),
    selected,
    focus
  };
  marked = null;
  draft = [initial, null];
  editing = initial ? 1 : 0;
  if (st.area !== -1) {
    st.area = -1;
    recalc()
  }
  openPicker()
}

function openPicker() {
  cancelRequest();
  dismissSearch();
  $('q').value = '';
  inputHint();
  focus = false;
  tab = 'pick';
  snap(1);
  sidebar();
  if (!compact() && !savedPick) $('q').focus?.()
}

function clearPair() {
  savedPick=false;
  draft = null;
  marked = null;
  pairReturn = null;
  editing = 0;
  inputHint()
}

function finishPair() {
  let a = draft[0],
    b = draft[1];
  draft = null;
  marked = a;
  selected = b;
  focus = true;
  tab = 'detail';
  inputHint();
  dismissSearch();
  $('q').value = '';
  $('q').blur?.();
  snap(1);
  framePair();
  sidebar()
}

function acceptPoint(p) {
  p = toKnown(p);
  if (!coverage(p).inside) {
    toast(L('请选择大伦敦范围内的地点', 'Choose a place in Greater London'));
    return
  }
  const q = draft[1 - editing];
  if (q && (same(p, q) || dist(p, q) < 1)) {
    $('q').value = '';
    toast(L('两处位置相同，换一个地点试试', 'Choose two different locations'));
    return
  }
  clearTimeout(tt);
  $('toast').textContent = '';
  draft[editing] = p;
  if (q) return finishPair();
  editing = 1 - editing;
  openPicker()
}

function endPair() {
  const origin = pairReturn;
  clearPair();
  dismissSearch();
  $('q').value = '';
  $('q').blur?.();
  snap(1);
  if (!origin) {
    focusPoint(selected);
    sidebar();
    return
  }
  selected = origin.selected;
  journey=origin.journey||null;
  let v = origin.view;
  X = v.X;
  Y = v.Y;
  z = v.z;
  tab = v.tab;
  if(compact())snap(v.panel ?? 1);
  focus = origin.focus;
  st.area = v.area;
  recalc();
  if (origin.place) {
    $('q').value = ptName(selected)
  }
  sidebar();
  $('content').scrollTop = v.scroll;
  render()
}

function cancelPicking() {
  if (marked) {
    draft = [marked, selected];
    finishPair()
  } else endPair()
}

function promptPair() {
  return L(editing ? '选择第二个地点' : '选择第一个地点', editing ? 'Pick the second place' : 'Pick the first place')
}

function fromGyms() {
  return !savedPick && !!draft && (pairReturn?.view.tab === 'places' || pairReturn?.place?.kind === 'gym')
}

function suggestions() {
  if(savedPick)return saved.filter(p=>!draft.some(q=>same(q,p)));
  if (fromGyms()) {
    const src = gymAZ();
    return src.filter(p => !draft.some(x => same(p, x)))
  }
  const centre = {
    x: fromX(X + atlasOffset()/(256*2**z)),
    y: fromY(Y)
  };
  const nearby = allPlaces.filter(p => !draft.some(q => same(q, p))).sort((a, b) => dist(a, centre) - dist(b, centre));
  return nearby.slice(0, 12)
}
let listedPlaces = [];

function pickPanel() {
  const place = (p, i) => '<button class="pairslot ' + (i === editing ? 'current' : '') + '" data-a="slot' + i + '" ' + (!p && i !==
    editing ? 'disabled' : '') + '>' + badge(i) + '<span>' + (p ? esc(locationTitle(p)) : L(i ? '选择第二个地点' : '选择第一个地点', i ?
    'Choose second place' : 'Choose first place')) + '</span><span class="arrow">' + (i === editing ?
    '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="m13 13 5 5"/></svg>' :
    '›') + '</span></button>';
  const list = listedPlaces = suggestions();
  return '<section class="picking"><div class="topline"><h2>' + L('地点对比', 'Compare places') + '</h2>' + btn(L('取消', 'Cancel'),
      'cancelpick', 'subtle') + '</div>' + draft.map(place).join('') +
    '<div class="hint" role="status">' + L('用顶部搜索框查找，也可以直接点地图。', 'Search above or tap the map.') +
    '</div></section><section class="choices"><h3>' + (savedPick ? L('我的伦敦','My London') : fromGyms() ? L('攀岩馆', 'Climbing gyms') : L('地图中心附近',
    'Near the map centre')) + '</h3>' + list.map((p, i) => btn('<span>' + esc(locationTitle(p)) + '</span><small>' + (isSaved(p) ?
      '★ ' : '') + esc(fromGyms() ? p.area : labelType(p.kind)) + '</small>', 'suggest' + i, 'quickpick')).join('') + '</section>'
}

function periodControls() {
  const source = st.choro ? L('分区数据至 ', 'Borough data to ') : L('街道数据至 ', 'Street data to ');
  return '<div class="periodline"><div class="label">' + L('统计时间', 'Period') +
    '</div><small>' + source + mon(latest()) + '</small></div>' + monthPicker()
}

// A single radius links both pins. On a drag only the lookup index changes.
// Use the same local tangent plane and inclusive boundary as stats().
const distances = Array.from({length:16}, (_, i) => 250 + 50 * i);
const radiusText = r => r === 1000 ? L('1 公里','1 km') : r + L(' 米',' m');
let radius = 500, radiusCache = null, ringDrag = null, grips = [];
function sampleRadii() {
  const sites = marked ? [marked, selected] : [selected];
  const key = [st.a, st.b, st.cat, ...sites.map(keyOf)].join('/');
  if (radiusCache?.key === key) return radiusCache;
  radiusCache = {key, ...radiusSeries(sites)};
  return radiusCache
}
function radiusSeries(sites) {
  const counts = sites.map(() => distances.map(() => 0)), overlap = distances.map(() => 0);
  const factors = sites.map(p => delta(p.y));
  for (const p of choices) {
    let last = 0;
    for (let k=0; k<sites.length; k++) {
      const point = sites[k], [dx,dy] = factors[k];
      const r = Math.hypot((p.x - point.x)*dx, (p.y - point.y)*dy);
      const j = Math.max(0, Math.ceil((r - 250) / 50));
      if (j < distances.length) counts[k][j] += p.k;
      last = Math.max(last, j)
    }
    if (sites.length===2 && last < distances.length) overlap[last] += p.k
  }
  for (const row of [...counts,overlap]) for (let j=1; j<row.length; j++) row[j] += row[j-1];
  return {counts,overlap,max:Math.max(1,...counts.map(r=>r.at(-1))),separation:sites.length===2?dist(...sites):Infinity}
}
function radiusProfile() {
  const {counts,max} = sampleRadii();
  const lines = counts.map((row,site) => {
    const color = marked && !site ? '#57469c' : '#00675e';
    const path = row.map((count,i) => (i ? 'L' : 'M') + i * 20 + ' ' +
      (60 - 54 * count / max).toFixed(2)).join(' ');
    return '<path d="' + path + ' L300 60 H0 Z" fill="' + color + '" opacity=".065"/>' +
      '<path d="' + path + '" fill="none" stroke="' + color + '" vector-effect="non-scaling-stroke" ' +
      'stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>'
  }).join('');
  return '<div class="radiusProfile" aria-hidden="true"><svg width="100%" height="100%" viewBox="0 0 300 60" preserveAspectRatio="none">' +
    '<path d="M0 0V60 M100 0V60 M200 0V60 M300 0V60" stroke="#bbc9c3" stroke-dasharray="2 4"/>' +
    lines + '</svg><span class="sweep"></span>' + counts.map((_,i) => '<i id="sweepDot' + i + '" class="' +
      (marked && !i ? 'purpleDot' : '') + '"></i>').join('') + '</div>'
}
function radiusView() {
  const points = marked ? [marked, selected] : [selected];
  const heading = marked ? L('拖动半径 · 两地累计记录','Drag radius · Counts at both places') : L('拖动半径 · 圈内累计记录','Drag radius · Reports in circle');
  const rows = points.map((point,i) => {
    let label = marked ? '<button class="pairname" data-a="replace' + i + '" aria-label="' +
      esc(L('更换地点 ','Change place ') + (i?'B':'A') + ' · ' + locationTitle(point)) + '">' +
      badge(i) + '<span>' + esc(locationTitle(point)) + '</span>' + icon('<path d="m6 9 6 6 6-6"/>',15) + '</button>' :
      '<span class="withinLabel">' + L('圈内记录','Reports in circle') + '</span>';
    return '<div class="radiusSite ' + (marked && !i ? 'violet' : '') + '"><div class="valueRow">' + label +
      '<strong class="radiusValue" id="radiusValue' + i + '"></strong></div>' +
      '<div class="radiusTrack"><i id="radiusFill' + i + '"></i></div></div>'
  }).join('');
  return '<div class="radiusView"><div class="rHead"><label for="distance">' + heading + '</label>' +
    '<output for="distance" id="radiusRead"></output></div>' +
    '<div class="measure"><div class="scrubProfile">' + radiusProfile() + '<input type="range" min="250" max="1000" step="50" value="' + radius +
    '" id="distance"></div><div class="rTicks">' + [250,500,750,1000].map(n =>
      '<button data-a="radius' + n + '" aria-pressed="' + (radius===n) + '">' + radiusText(n) + '</button>').join('') + '</div></div>' +
    '<div class="rCounts">' + rows + '</div><div id="intersection" class="sharedCount" hidden></div>' +
    '<span class="sr" aria-live="polite" id="radiusSpeak"></span></div>'
}
function setRadius(n) {
  const el = $('distance');
  if (!el || !selected || tab !== 'detail') return;
  radius = Math.max(250,Math.min(1000,Math.round(n/50)*50));
  el.value = radius;
  el.parentElement.style.setProperty('--progress', (radius-250)/7.5 + '%');
  el.setAttribute('aria-valuetext',radiusText(radius));
  $('radiusRead').textContent = radiusText(radius);
  if(journey)updateTrailCounts();
  const c = sampleRadii(), j = distances.indexOf(radius);
  if($('nearRead')) $('nearRead').textContent=radiusText(radius)+L('内 · ',' · ')+fmt(c.counts[0][j])+L(' 起',c.counts[0][j]===1?' report':' reports');
  const spoken = [radiusText(radius)];
  c.counts.forEach((row,i) => {
    const amount = fmt(row[j]);
    $('radiusValue'+i).textContent = amount;
    $('sweepDot'+i).style.bottom = (row[j] * 90 / c.max) + '%';
    $('radiusFill'+i).style.width = pcWidth(row[j],c.max) + '%';
    spoken.push((marked ? (i ? 'B ' : 'A ') : '') + amount + L(' 起',' reports'))
  });
  const common = $('intersection');
  common.hidden = !marked || (c.separation >= radius*2 && !c.overlap[j]);
  common.textContent = common.hidden ? '' : L('范围重叠 · ' + fmt(c.overlap[j]) + ' 条两处均计入',
    'Overlap · ' + fmt(c.overlap[j]) + ' counted in both');
  $('radiusSpeak').textContent = spoken.join(' · ') + ' ' + common.textContent;
  document.querySelectorAll('.rTicks button').forEach(t=>t.setAttribute('aria-pressed', String(t.dataset.a==='radius'+radius)));
  render()
}
function drawRings() {
  grips = [];
  if (!focus || !st.circles || tab !== 'detail') return;
  const places = marked ? [marked,selected] : [selected];
  places.forEach((p,i) => {
    const [x,y] = screen(mx(p.x),my(p.y)), ppm = S / (40075017 * Math.cos(p.y * R));
    const r = radius * ppm, color = marked && !i ? '#57469c' : '#006659';
    if (x+r < 0 || x-r > w || y+r < 0 || y-r > h) return;
    ctx.save();
    ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2);
    ctx.fillStyle = color + '12'; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle='#ffffffdc'; ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle=color; ctx.stroke();
    // Keep the handle on the outside of a pair and away from map controls.
    let sign = marked && p.x < places[1-i].x ? -1 : 1;
    if (!marked && x+r > w-65) sign = -1;
    const gx=x+sign*r;
    if (r >= 30 && gx > 12 && gx < w-12 && y > 12 && y < h-26) {
      grips.push({x:gx,y,cx:x,cy:y,ppm});
      ctx.beginPath();ctx.arc(gx,y,10,0,Math.PI*2);
      ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle=color;ctx.lineWidth=2;ctx.stroke();
      ctx.beginPath();
      for (const dir of [-1,1]) {
        ctx.moveTo(gx+dir*2,y-3);ctx.lineTo(gx+dir*5,y);ctx.lineTo(gx+dir*2,y+3)
      }
      ctx.lineWidth=1.6;ctx.stroke()
    }
    if (r>=52 && y+r<h-30 && x>38 && x<w-38 && (places.length===1 || w>650) && !(y+r>h-100 && x<236)) {
      const msg=radiusText(radius);
      ctx.font='600 12px -apple-system,Arial,sans-serif';
      const width=ctx.measureText(msg).width+18;
      ctx.beginPath();ctx.roundRect(x-width/2,y+r-10,width,20,6);ctx.fillStyle=color;ctx.fill();
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='white';ctx.fillText(msg,x,y+r+0.5)
    }
    ctx.restore()
  })
}
function ringGrip(q) {
  return grips.find(g => Math.hypot(q[0]-g.x,q[1]-g.y) <= 19)
}

function resultPanel() {
  let prior = canCompare();
  const notes = [marked, selected].map((p, j) => radiusNote(p) ? '<div class="basis">' + (j ? 'B' : 'A') + ' · ' + radiusNote(p) +
    '</div>' : '').join('');
  return '<section class="pairresult"><div class="topline"><h2>' + L('地点对比', 'Compare places') + '</h2>' + btn(L('结束比较',
      'End comparison'), 'unmark', 'subtle') + '</div>' +
    '<div class="row space rangehead"><span>' + rangeLabel() + '</span>' + btn(L('查看两处', 'Fit both'), 'both', 'subtle') + '</div>' +
    categoryPicker(false) + damageNote() +
    radiusView() + notes +
    '<div class="row space">' + checks('circles', L('显示范围', 'Show rings')) + '<span class="scopeCaption">' + L('包含附近街道的记录',
      'Includes nearby streets') + '</span></div><p class="interpret">' +
    ([marked, selected].some(p => p.kind === 'station') ?
      L('不含英国交通警察记录。记录数不代表个人风险。', 'Counts exclude British Transport Police reports and do not measure personal risk.') :
      L('人流量会影响记录数，不能据此推算个人风险。', 'Footfall affects counts. They do not measure personal risk.')) +
    '</p>' + '<details class="benchmarks"><summary>' + L('500 米和 1 公里对照','500 m and 1 km comparison') +
    '</summary>' + twoRadii(marked, selected) + '</details>' + periodControls() +
    '</section><section class="quiet"><details id="years"><summary>' + L('过去三年 · ', 'Three years · ') + metric() +
    '</summary><div id="yearRows"></div></details>' +
    (prior ? '<details><summary>' + L('查看去年同期', 'Same period last year') + '</summary><small>' + prevSpan() +
      '</small><table><tr><th>' + L('地点', 'Place') + '</th><th>500 m</th><th>1 km</th></tr>' + [marked, selected].map(p =>
        '<tr><td>' + esc(locationTitle(p)) + '</td>' + countAt(p, true).map(x => '<td>' + fmt(x[st.cat]) + '</td>').join('') +
        '</tr>').join('') + '</table></details>' : '') +
    '<div class="pairlinks">' + [marked, selected].map((p, i) => btn(badge(i) + '<span>' + esc(locationTitle(p)) + '</span>›',
      'seeplace' + i, 'quickpick')).join('') + '</div></section>'
}

let total, by, monthTotals, areaMix, choices, curRamp, dirty = true,
  heatCache;
const cv = $('cv'),
  ctx = cv.getContext('2d'),
  dpi = () => Math.min(devicePixelRatio || 1, 2);
let w, h, X = mx(-.066),
  Y = my(51.508),
  z = 12,
  S = 256 * 2 ** z,
  pins = [],
  raf = 0;

function recalc() {
  clearPreview();
  total = 0;
  by = borough.map(() => 0);
  monthTotals = Array(36).fill(0);
  areaMix = Array(14).fill(0);
  choices = [];
  for (let yr of dataFor(st.a, st.b))
    for (let p of yr) {
      let nn = 0,
        ok = st.area < 0 || p.b === st.area;
      for (let code of p.a) {
        let c = code % 14,
          m = (code / 14 | 0) + p.shift;
        if (m < st.a || m > st.b) continue;
        if (ok) areaMix[c]++;
        if (st.cat === 14 ? c === 3 : c !== st.cat) continue;
        nn++;
        if (ok) monthTotals[m + 24]++
      }
      by[p.b] += nn;
      p.k = ok ? nn : 0;
      if (p.k) {
        choices.push(p);
        total += p.k
      }
    }
  dirty = true
}

// Charts
// All charts derive from the same month, area and radius functions that drive the map.
let mixRadius = 0;
const sumSeries = a => a.reduce((s, n) => s + n, 0);
const pcWidth = (v, max) => max > 0 ? Math.min(100, 100 * v / max).toFixed(4) : '0';

function monthSeries() {
  if (!st.choro) return monthTotals.slice(st.a + 24, st.b + 25);
  if (st.area >= 0 && !M.metFull[st.area]) return [];
  return M.metFull.reduce((agg, r, i) => r && (st.area < 0 || st.area === i) ? agg.map((x, j) => x + r[j]) : agg, Array(M.mpsMonths.length).fill(0))
    .slice(st.a - mpsMin, st.b - mpsMin + 1)
}

// Preview a single month on the map without replacing the active date filters.
// The selected period, A/B comparison and exports remain stable when scrubbing.
let frameIndex = -1, monthTimer = 0, brush = null, frameData = null;
const playPath = '<path d="M7 4L19 12 7 20Z" fill="currentColor" stroke="none"/>';
const pausePath = '<path d="M8 5V19M16 5V19" stroke-width="4"/>';
const restartPath = '<path d="M4 10a8 8 0 1 1 1.8 7M4 4v6h6"/>';
const icon = (path, size = 18) => '<svg aria-hidden="true" width="' + size + '" height="' + size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + path + '</svg>';
const activeFrame = () => frameIndex >= 0 && tab === 'map' && !st.choro;
function columnChart(counts) {
  if (counts.length < 2) return '<div class="heroperiod">' + rangeLabel() + '</div>';
  const peak = Math.max(...counts);
  const tag = i => mon(st.a + i) + ' · ' + fmt(counts[i]) + L(' 起', ' reports');
  const buttons = counts.map((v, i) => '<button type="button" data-month="' + i + '" aria-label="' + tag(i) +
    '" aria-pressed="false" class="monthbar"><i style="height:' + pcWidth(v, peak) + '%"></i></button>').join('');
  const bars = '<div class="histbars">' + buttons + '</div>';
  if (st.choro) return '<div class="hist">' + bars + '<div class="histaxis"><time>' + rangeLabel() +
    '</time><span id="monthread">' + tag(counts.length - 1) + '</span></div></div>';
  return '<div class="hist chronicle" role="group" aria-label="' + L('按月查看地图','Explore the map by month') + '">' +
    '<div class="timecontrols"><button id="timePlay" type="button" data-a="animateMonths" aria-label="' +
    L('逐月播放','Play months') + '">' + icon(playPath) + '</button>' + bars + '</div>' +
    '<div class="histaxis"><time id="monthread">' + rangeLabel() + '</time>' +
    '<button class="periodRestore" data-a="allMonths" id="timeReturn" hidden>' + icon(restartPath,13) + L('全部月份','Full period') +
    '</button><span id="scrubHint">' + L('横滑或点选月份', 'Drag or tap a month') + '</span></div></div>'
}

function clearPreview() {
  pausePreview();
  $('aside').classList.remove('screening');
  if (frameIndex >= 0) {
    frameIndex = -1;
    dirty = true;
    render()
  }
  frameData = null;
  brush = null
}
function pausePreview() {
  clearTimeout(monthTimer);
  monthTimer = 0;
  const el = $('timePlay');
  if (!el) return;
  el.innerHTML = icon(playPath);
  el.setAttribute('aria-label', L('逐月播放', 'Play months'))
}
function leaveMonth() {
  clearPreview();
  if (!$('timeReturn')) return;
  $('timeReturn').hidden = true;
  $('scrubHint').hidden = false;
  $('monthread').textContent = rangeLabel();
  $('aside').classList.remove('screening');
  $('summaryCount').textContent = fmt(total);
  $('summaryTrend').hidden = false;
  $('frameTag').hidden = true;
  for (const b of document.querySelectorAll('[data-month]')) {
    b.classList.remove('read');
    b.setAttribute('aria-pressed', 'false')
  }
}
function showFrame(i) {
  if (!$('timePlay') || st.choro || tab !== 'map' || i < 0 || i > st.b - st.a) return;
  // Bucket only records already retained by this area's active category.
  if (!frameData) {
    frameData = Array.from({length: st.b - st.a + 1}, () => []);
    const tally = new Uint32Array(frameData.length);
    for (const p of choices) {
      for (const code of p.a) {
        const cat = code % 14, j = (code / 14 | 0) + p.shift - st.a;
        if (j >= 0 && j < tally.length && (st.cat === 14 ? cat !== 3 : cat === st.cat)) tally[j]++
      }
      for (let j = 0; j < tally.length; j++) if (tally[j]) {
        frameData[j].push({X:p.X, Y:p.Y, x:p.x, y:p.y, k:tally[j]});
        tally[j] = 0
      }
    }
  }
  frameIndex = i;
  $('aside').classList.add('screening');
  $('aside').style.setProperty('--bus-shift',(-26+26*i/Math.max(1,st.b-st.a))+'px');
  const date = mon(st.a + i);
  for (const t of document.querySelectorAll('[data-month]')) {
    const on = +t.dataset.month === i;
    t.classList.toggle('read', on);
    t.setAttribute('aria-pressed', String(on))
  }
  $('summaryCount').textContent = fmt(monthTotals[st.a + i + 24]);
  $('summaryTrend').hidden = true;
  $('frameTag').hidden = false;
  $('frameTag').textContent = L('单月预览','Month preview');
  $('monthread').textContent = date;
  $('timeReturn').hidden = false;
  $('scrubHint').hidden = true;
  dirty = true;
  render()
}
function playMonths() {
  if (monthTimer) return pausePreview();
  if (frameIndex === st.b - st.a) frameIndex = -1;
  const tick = () => {
    if (!$('timePlay') || tab !== 'map' || document.hidden) return pausePreview();
    showFrame(frameIndex + 1);
    if (frameIndex >= st.b - st.a) return pausePreview();
    monthTimer = setTimeout(tick, 1100);
    $('timePlay').innerHTML = icon(pausePath);
    $('timePlay').setAttribute('aria-label', L('暂停播放', 'Pause playback'))
  };
  tick()
}
function readMonth(b) {
  if (!b?.dataset || b.dataset.month == null) return;
  if ($('timePlay')) {
    pausePreview();
    showFrame(+b.dataset.month);
    return
  }
  for (const t of document.querySelectorAll('[data-month]')) {
    t.classList.toggle('read', t === b);
    t.setAttribute('aria-pressed', String(t === b))
  }
  if ($('monthread')) $('monthread').textContent = b.getAttribute('aria-label')
}
document.addEventListener('visibilitychange', () => { if (document.hidden) pausePreview() });
function brushTo(x) {
  if (!brush) return;
  const i = Math.min(brush.count - 1, Math.max(0, Math.floor((x - brush.left) / brush.width * brush.count)));
  if (i !== frameIndex) showFrame(i)
}
$('content').addEventListener('pointerdown', e => {
  const plot = e.target.closest('.chronicle .histbars');
  if (!plot || e.button !== 0 || !e.isPrimary) return;
  const r = plot.getBoundingClientRect();
  brush = {id:e.pointerId, left:r.left, width:r.width, count:plot.children.length};
  plot.setPointerCapture(e.pointerId);
  pausePreview();
  brushTo(e.clientX)
});
$('content').addEventListener('pointermove', e => { if (brush?.id === e.pointerId) brushTo(e.clientX) });
for (const evt of ['pointerup','pointercancel','lostpointercapture'])
  $('content').addEventListener(evt, e => { if (brush?.id === e.pointerId) brush = null });
$('content').addEventListener('keydown', e => {
  const el = e.target.closest('.chronicle [data-month]');
  if (!el || !['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
  e.preventDefault();
  const children = el.parentElement.children;
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? children.length - 1 :
    Math.max(0,Math.min(children.length - 1,+el.dataset.month + (e.key === 'ArrowLeft' ? -1 : 1)));
  children[next].focus();
  readMonth(children[next])
});
document.addEventListener('keydown', e => {
  if (e.key==='Escape' && lens && !$('more').open) { leaveLens();return }
  if (e.key === 'Escape' && activeFrame() && !$('more').open) leaveMonth()
});

const sliceColours = ['#087773', '#434e93', '#ba581e', '#9a486e', '#c4d0d9'];
const shortLabel = i => L(['抢劫', '随身盗窃', '暴力及性犯罪', '反社会行为', '自行车盗窃', '入室盗窃', '刑事毁坏及纵火', '毒品', '其他犯罪', '其他盗窃', '持有武器', '公共秩序',
    '商店盗窃', '车辆犯罪'
  ][i],
  ['Robbery', 'Theft from person', 'Violence & sexual offences', 'Antisocial behaviour', 'Bicycle theft', 'Burglary',
    'Damage & arson', 'Drugs', 'Other crime', 'Other theft', 'Weapons possession', 'Public order', 'Shoplifting', 'Vehicle crime'
  ][i]);

function slices(values) {
  const sorted = values.slice(0, 14).map((n, i) => ({
    n,
    i
  })).filter(a => a.i !== 3 && a.n > 0).sort((a, b) => b.n - a.n || a.i - b.i);
  const shown = sorted.slice(0, 4);
  if (sorted.length > 4) shown.push({
    n: sumSeries(sorted.slice(4).map(q => q.n)),
    i: -1
  });
  return shown
}

function doughnut(values) {
  const rows = slices(values),
    total = sumSeries(rows.map(r => r.n));
  if (!total) return '<p class="hint">' + L('所选范围内无刑事犯罪记录', 'No recorded offences in this selection') + '</p>';
  let x = 0;
  const stops = rows.map(({
    n
  }, i) => {
    let start = x;
    x += 100 * n / total;
    return sliceColours[i] + ' ' + start + '% ' + x + '%'
  }).join(',');
  let items = rows.map(({
    n,
    i
  }, j) => {
    let title = i === -1 ? L('其余类别', 'Remaining categories') : shortLabel(i),
      share = 100 * n / total;
    return '<li title="' + esc(title) + ' · ' + fmt(n) + '"><i style="background:' + sliceColours[j] + '"></i><span>' + esc(
        title) + '</span><strong>' + (share < .1 ? '&lt;0.1' : share.toFixed(1)) + '%</strong><span class="sr">' + fmt(n) +
      '</span></li>'
  }).join('');
  return '<div class="parts"><div class="ring" style="background:conic-gradient(' + stops + ')"><div><b>' + fmt(total) +
    '</b><small>' + L('总计', 'Total') + '</small></div></div><ul>' + items + '</ul></div>'
}

function composition(place = null) {
  const keys = place ? '<div class="radii" role="group" aria-label="' + L('半径', 'Radius') + '">' + [0, 1].map(k =>
      '<button data-a="mix' + k + '" aria-pressed="' + (mixRadius === k) + '">' + (k ? '1 km' : '500 m') + '</button>').join('') +
    '</div>' : '';
  return '<div class="mixbox"><div class="row space"><h3>' + L('刑事犯罪构成', 'Crime breakdown') + '</h3>' + keys + '</div>' + doughnut(
    place ? countAt(place)[mixRadius] : areaMix) + '<small class="mixfoot">' + L('13 类刑事犯罪 · 反社会行为另计',
    '13 crime categories · Antisocial behaviour separate') + '</small></div>'
}

// Compare using exactly the same point-to-centre tests as stats().
let sharedLast = null;
function sharedRecords(a, b) {
  const d = dist(a, b);
  if (d >= 2000) return [null, null];
  const key = [keyOf(a), keyOf(b), st.a, st.b].join('/');
  if (!sharedLast || sharedLast.key !== key) {
    const rows = [Array(15).fill(0), Array(15).fill(0)];
    const factors = [delta(a.y), delta(b.y)];
    function squared(p, place, scale) {
      return ((p.y - place.y) * scale[1]) ** 2 + ((p.x - place.x) * scale[0]) ** 2
    }
    for (const year of dataFor(st.a, st.b)) {
      for (const p of year) {
        if (Math.abs(p.y - a.y) > .01 || Math.abs(p.y - b.y) > .01) continue;
        const far = Math.max(squared(p, a, factors[0]), squared(p, b, factors[1]));
        if (far > 1000000) continue;
        for (const code of p.a) {
          const month = Math.floor(code / 14) + p.shift, cat = code % 14;
          if (month < st.a || month > st.b) continue;
          for (let j = far <= 250000 ? 0 : 1; j < 2; j++) {
            rows[j][cat]++;
            if (cat !== 3) rows[j][14]++
          }
        }
      }
    }
    sharedLast = {key, rows}
  }
  return sharedLast.rows.map((r,j) => d < (j + 1) * 1000 ? r[st.cat] : null)
}

function radiusHeading(k, shared) {
  const scope = k ? L('1 公里','1 km') : L('500 米','500 m');
  const inner = k ? '<small>' + L('含 500 米','incl. 500 m') + '</small>' : '';
  const overlap = shared == null ? '' : '<span class="sharedCount">' +
    L('范围重叠 · ' + fmt(shared) + ' 条两处均计入', 'Overlap · ' + fmt(shared) + ' counted in both') + '</span>';
  return '<div class="radiuslabel"><span>' + scope + inner + '</span>' + overlap + '</div>'
}

function areaCaption(p) {
  if (p.kind==='landmark' && p.n==='Piccadilly Circus')return L('以广场喷泉为圆心，含周边街道','Around the fountain in the square, including nearby streets');
  if (p.n==='Greenland Dock')return L('以南岸水上运动中心为圆心，含周边街道','Around the watersports centre on the south shore, including nearby streets');
  if (p.kind === 'station') return L('车站标记周边，含附近街道，不含英国交通警察记录', 'Around the station pin, including nearby streets. British Transport Police records excluded.');
  if (p.kind === 'gym') return L('以场馆标记为中心，含周边街道', 'Around the gym pin, including nearby streets');
  if (p.kind === 'park') return L('以公园标记为中心，含周边街道', 'Around the park pin, including nearby streets');
  if (p.n==='London Stadium')return L('以斯特拉特福的伦敦体育场标记为中心，含周边街道','Around the London Stadium pin in Stratford, including nearby streets');
  if (p.kind === 'area')return L('以街区参考点为中心，含周边街道','Around the area reference point, including nearby streets');
  if (p.kind === 'postcode') return L('以邮编中心为圆心，含周边街道', 'Around the postcode centre, including nearby streets');
  return L('以地图标记为中心，含周边街道', 'Around the map pin, including nearby streets')
}


function twoRadii(a, b) {
  const common = sharedRecords(a,b);
  let prior = canCompare(),
    pair = [a, b],
    values = pair.map(p => countAt(p).map(v => v[st.cat])),
    max = Math.max(...values.flat());
  let plot = [0, 1].map(k => {
    let radius = k ? '1 km' : '500 m';
    return '<div class="barpair">' + radiusHeading(k, common[k]) + pair.map((p, i) => {
      let n = values[i][k],
        key = i ? 'b' : 'a';
      return '<div class="comparebar ' + key + '" aria-label="' + esc(locationTitle(p) + ' · ' + radius + ' · ' + fmt(n)) +
        '"><b>' + (i ? 'B' : 'A') + '</b><div class="barline"><i style="width:' + pcWidth(n, max) +
        '%"></i></div><strong>' + fmt(n) + '</strong>' + (prior ? trend(n, countAt(p, true)[k][st.cat]) : '') + '</div>'
    }).join('') + '</div>'
  }).join('');
  return '<div class="barpairs ' + (prior ? 'hasprior' : '') + '">' + plot + '</div>'
}

function annualRows(p) {
  let rows = [0, -12, -24].map(y => [dateSpan(y, y + 11), ...stats(p, [500, 1000], y, y + 11).map(v => v[st.cat])]);
  let max = Math.max(...rows.flatMap(r => r.slice(1)));
  return '<table class="annual"><tr><th>' + L('统计年度', '12-month period') + '</th><th>500 m</th><th>1 km</th></tr>' + rows.map(r =>
    '<tr><th scope="row">' + r[0] + '</th>' + r.slice(1).map(n => '<td>' + fmt(n) + '<div class="barline"><i style="width:' +
      pcWidth(n, max) + '%"></i></div></td>').join('') + '</tr>').join('') + '</table>'
}

function stats(place, radii = [500, 1000], from = st.a, to = st.b) {
  let [dx, dy] = delta(place.y), v = radii.map(() => Array(15).fill(0)), lim = radii.at(-1);
  for (let yr of dataFor(from, to))
    for (let p of yr) {
      let y = (p.y - place.y) * dy;
      if (Math.abs(y) > lim) continue;
      let r = Math.hypot((p.x - place.x) * dx, y);
      if (r > lim) continue;
      for (let code of p.a) {
        let m = (code / 14 | 0) + p.shift,
          c = code % 14;
        if (m < from || m > to) continue;
        for (let j = 0; j < radii.length; j++)
          if (r <= radii[j]) {
            v[j][c]++;
            if (c !== 3) v[j][14]++
          }
      }
    }
  return v
}
const dateSpan = (a, b) => a === b ? mon(a) : mon(a) + ' – ' + mon(b),
  range = () => dateSpan(st.a, st.b),
  metric = () => labels[st.cat],
  areaText = () => st.area < 0 ? L('全伦敦', 'All London') : borough[st.area],
  wide = () => w > 620;

// Original illustrations use a shared ink, stone and sea-glass palette.
const repeatInk = (n,draw) => Array.from({length:n},(_,i)=>draw(i)).join('');
function westArt(key) {
  const repeat=repeatInk;
  let body='';
  if(key==='clock') {
    body=`<path fill="#ecbc78" d="M24 121V95h5v5h6v-5l8 6v-7h6v-8h4V73h3v12h4v-7h4v13h8v30z"/>
    <path fill="#456982" d="M27 120v-10l3-5 3 5v10m5 0v-10l3-5 3 5v10m6 0v-10l3-5 3 5v10"/>
    <path fill="#bc9564" d="M97 120h41v-14h-7v-7l-4 7h-7v-7l-4 7h-7v-9l-7 7z"/>
    <path d="M65 121V63h33v58" fill="#f7d48c"/><path d="M89 121V63h10v58" fill="#ab895e"/>
    <path stroke-width="1.2" d="${repeat(5,i=>'M'+(68+i*4.6)+' 119V76l2-4')} M93 74v45m3-43v43"/>
    <path fill="#f6b94d" d="M62 68h39v-5H62zM62 86h39v-3H62zm0 16h39v-3H62z"/>
    <path d="M64 64V37h34v27z" fill="#f4bd58"/><path d="M89 37v27h9V37" fill="#8f774e"/>
    <path fill="#fffbe7" d="M62 37v-5h38v5zM61 65h39v-3H61z"/>
    <circle cx="76.5" cy="49.7" r="11.4" fill="#fff9d7"/><ellipse cx="93.9" cy="49.7" rx="3.5" ry="10.5" fill="#d5cbac"/>
    <g stroke-width="1.25">${repeat(12,i=>'<path d="M76.5 39.5v1.7" transform="rotate('+i*30+' 76.5 49.7)"/>')}</g>
    <g class="hands"><path class="clockHour" d="M76.5 49.7v-5.8" stroke-width="2.1"/><path class="clockMin" d="M76.5 49.7V41" stroke-width="1.5"/></g>
    <path fill="#398999" d="M63 32l7-10h20l9 10ZM70 21l10-17 10 17z"/><path fill="#456982" d="M80 4l10 17h-6zm3 18h7l9 10H86Z"/>
    <path d="M80 1v6m-18 25v-8m37 8v-8M67 30v-4m25 4v-4"/>
    <path fill="#ffcf76" d="M69 23v-6h22v6z"/><path stroke-width="1.4" d="M73 18v5m4-5v5m4-5v5m4-5v5m3-5v5"/>
    <path d="M21 122h120m-88-3h54" stroke-width="3"/>`
  } else if(key==='wheel') {
    body=`<path d="M22 120h118" stroke-width="4"/><path d="M38 117h85l-6-7H45z" fill="#95b6c5"/>
    <path d="M50 114L79 49l31 65h-8L79 62l-21 52z" fill="#fff9eb"/>
    <g class="ferris">
    <circle cx="79" cy="54" r="48" fill="#e5f6f5" fill-opacity=".53" stroke="#183d62" stroke-width="5"/>
    <circle cx="79" cy="54" r="48" stroke="#fff6df" stroke-width="2"/>
    <circle cx="79" cy="54" r="43" stroke-width="1.3"/>
    <g stroke="#385d77" stroke-width=".8">${repeat(32,i=>'<path transform="rotate('+i*11.25+' 79 54)" d="M79 54L79 6l4.5 5.5 4.9-4.7"/>')}</g>
    ${repeat(16,i=>'<g transform="rotate('+i*22.5+' 79 54)"><rect x="74" y="1.3" rx="3" width="10" height="6.8" fill="'+(i%4===0?'#f36d48':'#fff3ce')+'" stroke-width="1.8"/><path d="M77 2.8v3.7m4-3.7v3.7" stroke-width=".85"/></g>')}
    </g><path d="M47 116l29-62h6l-26 62z" fill="#fff7d6"/><circle cx="79" cy="54" r="6" fill="#f46a41"/><circle cx="79" cy="54" r="2" fill="#173956"/>
    <path d="M37 116h85v6H37z" fill="#77acba"/><path d="M45 118h68" stroke="#ffefd1"/>`
  } else if(key==='shard') {
    body=`<path d="M40 121 74 3l14 118Z" fill="#d3e7e4"/><path fill="#75adb9" d="M74 3 67 120h37L82 21 77 42Z"/>
    <path fill="#456982" d="M89 14 84 67l11 53h20z"/><path fill="#bad9d9" d="M61 120 76 30l-1 90z"/>
    <path stroke-width="1.2" stroke="#fff9e4" d="${repeat(15,i=>'M'+(67-i*1.56)+' '+(35+i*5.6)+'l'+(11+i*1.5)+' 0.8M'+(87+i*.6)+' '+(35+i*5.6)+'l'+(4+i*.54)+' 0.8')}" />
    <path d="M76 35v84m14-92 16 93M46 121h78" stroke-width="1.5"/>
    <path d="M17 122v-12h10V97h21v8h14v-7h17v13h19V96h8v-8h9v11h12v8h14v15z" fill="#f8dfaa"/>
    <path fill="#507693" d="M17 110h12v12H17zm31-5h11v17H48zm79 3h14v14h-14z"/>
    <path stroke-width="2" d="${repeat(3,i=>'M'+(32+i*5)+' 104v4m0 4v4M'+(64+i*5)+' 104v4m0 4v4M'+(108+i*5)+' 105v4m0 4v4')} M14 122h132"/>`
  } else if(key==='palace'){
    const col = repeat(13,i=>{const x=11+i*10.6;return '<g transform="translate('+x+' 0)"><path d="M0 117v-14h4v14zm0-25V80h4v12z" fill="#7397a8" stroke-width="1.4"/><path d="M-2 75h8m-8 20h8" stroke-width="1.5"/></g>'});
    body=`<path d="M81 14v42" stroke-width="2.3"/><path d="M82 15q9-6 17-2t14 0V29q-8 3-14 0t-17 3Z" fill="#e95138"/>
    <path d="M82 17l29 10m-29 2 29-14" stroke="#fff6df" stroke-width="2.2"/>
    <path d="M4 120V62h25v-4h25V51l25-8 28 8v7h24v4h25v58" fill="#f7dba5"/><path d="M7 65h146v8H7zm0 31h148v4H7z" fill="#d4a06d"/>${col}
    <path d="M5 62V51h23v11m103 0V51h22v11M48 67l31-17 31 17z" fill="#fff6df"/>
    <path d="M54 120V69h51v51z" fill="#cf996a"/>
    ${repeat(5,i=>'<path d="M'+(56+i*11)+' 114V70h5v44z" fill="#fff6df" stroke-width="1.7"/>')}
    <path fill="#fff6df" d="M50 68h59v5H50zm0 44h59v5H50zM2 118h156v5H2z"/><circle cx="79" cy="60.7" r="3" fill="#eba447"/>`
  } else if(key==='power'){
    body=`<path fill="#b55434" d="M16 121V61h128v60Z"/>${repeat(4,i=>'<g transform="translate('+[19,40,105,126][i]+' 0)"><path d="M0 73l4-62h8l4 62z" fill="#fff6df"/><path d="M2 13V8h12v5z" fill="#edc486"/><path d="M-2 52h20v69H-2z" fill="#cf6e47"/><path d="M2 61h11v40H2z" fill="#456982"/><path d="M6 61v40m4 0V61" stroke="#edc486" stroke-width="1"/></g>')}
    <path d="M11 122h140M56 71h48m-48 6h48" stroke-width="3"/>${repeat(6,i=>'<path stroke="#ffcf95" stroke-width="2.3" d="M'+(61+i*7)+' 86v29"/>')}`
  }
  if (!body) return "";
  return '<svg viewBox="0 0 160 128" fill="none" stroke="#173956" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.25" aria-hidden="true">'+body+'</svg>'
}
// Small two-colour street engraving on the data panel.
function busPrint(){
  return `<svg class="busPrint" viewBox="0 0 165 95" fill="none" stroke="#123559" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
  <g stroke="#769cae" stroke-width="1.1" opacity=".66">
    <path d="M1 76h156M7 69V47l6-3v-5h8v9h11V25h7v33h6V40l9-4h9v16h6V32h7V19h3v-8h3v9h4v14h8v11h12V33h5V18l6-9 6 9v15h7v26h8V44h4v-8h10v43" fill="#dce6e6"/>
    <path d="M5 74h150M12 52h15M12 57h15M116 5v24m-6-7h13m-13 5h13M78 23h6m-6 4h6M35 18v22M36 18h12l-3-3 3-3H36z"/>
    <path d="M3 29h21m25-7h18m65 5h25m-23 4h13M8 32h6m73-19h14"/>
  </g><path d="M9 83h139m-93 4h42m9 0h18" stroke="#8da9ae" stroke-width="1.6"/>
  <g class="redbus"><path d="M28 76V36q0-7 8-7h77q8 0 11 7l5 28v13z" fill="#e94b33" stroke-width="2.3"/>
  <path d="M102 30v45h27l-4-34q-1-11-12-11Z" fill="#c93f2d" stroke-width="1.8"/>
  <path d="M28 51h74v3H28z" fill="#ffe4a7" stroke-width="1.1"/>
  ${repeatInk(5,i=>'<g transform="translate('+(33+i*13.6)+' 0)" stroke-width="1.7"><rect y="34" width="10" height="12" rx="1.8" fill="#c9e1e5"/><path d="M2 42l4-5" stroke="#fff"/><rect y="58" width="10" height="9" rx="1.3" fill="#d6e6de"/></g>')}
  <path d="M105 35h12q4 0 4 5l1 6h-17zm0 21h17l2 10h-19z" fill="#add3db" stroke-width="1.8"/>
  <path d="M111 36v10m4 11v9M28 73h74m0 3h29" stroke-width="2"/>
  <path fill="#123559" d="M105 49h17v4h-17z"/><path d="M110 51h8" stroke="#ffce7d"/>
  ${[44,89,118].map(x=>'<circle cx="'+x+'" cy="76" r="7" fill="#143450"/><circle cx="'+x+'" cy="76" r="3.2" fill="#f9e5ba"/>').join('')}
  <path d="M126 70h3M24 76h6" stroke-width="3"/><path d="M19 61H8m13 5h-7m8-10h-6" stroke-width="1.5"/></g>
  <path d="M54 9q5-2 7 2 2-5 7-4M6 19q4-2 7 2 2-4 6-3m116-1q4-2 7 2 1-4 6-3" stroke-width="1.5"/></svg>`
}

function eastArt(key) {
  const ink = '#173956';
  const cream = '#fff6df';
  const sand = '#edc486';
  const mist = '#91adc0';
  const slate = '#456982';
  const teal = '#398999';
  const red = '#ea5537';
  const gold = '#ffb643';

  const path = (shape, fill = 'none', weight = 1.35, stroke = ink) =>
    `<path d="${shape}" fill="${fill}" stroke="${stroke}" stroke-width="${weight}"/>`;
  const rect = (x, y, width, height, fill, weight = 1.35) =>
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}" stroke-width="${weight}"/>`;
  const circle = (x, y, radius, fill, weight = 1.35) =>
    `<circle cx="${x}" cy="${y}" r="${radius}" fill="${fill}" stroke-width="${weight}"/>`;
  const translate = (x, y, art) => `<g transform="translate(${x} ${y})">${art}</g>`;
  const repeat = (positions, draw) => positions.map(draw).join('');
  const arch = (x, y, width, height, fill = slate, weight = 1.25) =>
    path(`M${x} ${y + height}v-${height - width / 2}q0 -${width / 2} ${width / 2} -${width / 2}t${width / 2} ${width / 2}v${height - width / 2}z`, fill, weight);
  let artwork;

  if (key === 'tower') {
    const tower = `
      ${path('M-18 121V105l3-5V53l-3-4V38h7l3 4 2-5h12l2 5 3-4h7v11l-3 4v47l3 5v16z', cream, 2.4)}
      ${path('M9 48h9l-3 5v47l3 5v16H9z', mist, 0)}
      ${path('M-17 103h34m-32-5h30m-30-46h30M-18 46h36m-33 33h30m-30 4h30', 'none', 1.5)}
      ${path('M-10 99V61m20 38V61M-14 90h4m20 0h5M-14 72h4m20 0h5m-29 38h6m-6 5h6m17-5h7m-7 5h7', 'none', 0.9, slate)}
      ${arch(-6, 86, 12, 35, slate, 1.7)}
      ${path('M-3 118V93q0-3 3-4', 'none', 1, mist)}
      ${arch(-6, 56, 4.4, 16)}
      ${arch(1.6, 56, 4.4, 16)}
      ${path('M-17 38V31h3l4-11 4 11h2V21l4-9 4 9v10h2l4-11 4 11h3v7z', cream, 2)}
      ${path('M-15 30l5-10 4 10zm11-8 4-10 4 10zm10 8 4-10 5 10z', teal, 1.55)}
      ${path('M1 24h3v13H1zM11 31h4v6h-4z', mist, 0)}
      ${path('M-17 38h34M-16 42h6m7 0h6m7 0h6', 'none', 1.1)}
      ${path('M0 12V3m0 1q5-2 10 2-5 1-10 2', red, 1.25)}
    `;
    artwork = `
      ${path('M6 98h148l-3 12-48 1-23 1-23-1-48-1z', slate, 2.3)}
      ${path('M8 105h144M80 98v13', 'none', 1.25, mist)}
      ${path('M47 56h66v10H47z', mist, 1.7)}
      ${path('M47 57h66v4H47z', cream, 1.2)}
      ${path('M49 64h62m-55-3 6 3 6-3 6 3 6-3 6 3 6-3 6 3 6-3', 'none', 0.9)}
      ${path('M7 97Q19 91 27 65m20 1q33 54 66 0m20-1q8 26 20 32', 'none', 4)}
      ${path('M7 97Q19 91 27 65m20 1q33 54 66 0m20-1q8 26 20 32', 'none', 1.9, mist)}
      ${repeat([[13, 94], [19, 83], [52, 74], [61, 84], [70, 90], [80, 93], [90, 90], [99, 84], [108, 74], [141, 83], [147, 94]], ([x, y]) =>
        path(`M${x} ${y}v${99 - y}`, 'none', 1.15, teal))}
      ${path('M6 98h148v5H6z', teal, 1.65)}
      ${path('M8 99.8h144', 'none', 0.9, mist)}
      ${translate(36, 0, tower)}
      ${translate(124, 0, tower)}
    `;
  } else if (key === 'paul') {
    const steeple = `
      ${path('M-11 98V69l-2-3v-4h3v-9l2-3V43h3v-4h2l3-8 3 8h2v4h3v7l2 3v9h3v4l-2 3v29z', cream, 2)}
      ${path('M5 45h3v5l2 3v9h3v4l-2 3v29H5z', mist, 0)}
      ${path('M-4 40l4-9 4 9z', teal, 1.45)}
      ${path('M0 31v-5m-2 2h4m-10 22H8m-17 4H9m-20 8h22m-22 7h22m-22 18h22m-20 4h20', 'none', 1.25)}
      ${arch(-3.5, 56, 7, 6.5)}
      ${circle(0, 77, 4.5, gold, 1.1)}
      ${path('M0 74v3l2 1', 'none', 1)}
    `;
    artwork = `
      ${path('M43 78h74v22H43z', sand, 2.2)}
      ${path('M49 68c0-20 10-31 24-38h14c14 7 24 18 24 38l5 6H44z', teal, 2.25)}
      ${path('M83 31c15 7 26 19 28 37l5 6H93c0-22-2-33-10-43z', slate, 0)}
      ${path('M52 68c1-16 10-28 24-36C65 45 65 58 64 70z', '#75b4bd', 0)}
      ${path('M56 69c1-15 8-29 20-37m-9 38c0-15 4-29 11-38m2 38V32m12 38c0-15-4-29-10-38m22 37c-1-15-8-29-20-37', 'none', 1.08)}
      ${path('M44 70h72v5H44zm3 7h66v6H47z', cream, 1.55)}
      ${path('M71 31v-4l3-3v-6l6-5 6 5v6l3 3v4z', cream, 1.65)}
      ${path('M80 14v-10m-4 3h8M74 24h12m-6-5v5m-8 3h16', 'none', 1.5)}
      ${repeat([50, 63, 76, 89, 102], x => arch(x, 84, 7.5, 12))}
      ${translate(33, 0, steeple)}
      ${translate(127, 0, steeple)}
      ${path('M14 121V99h5v-5h28v9h66v-9h28v5h5v22z', cream, 2.3)}
      ${path('M136 96h5v4h5v21h-10zm-99 0h10v8H37z', mist, 0)}
      ${path('M13 121h134v-5H13zM13 101h36m62 0h36', cream, 1.65)}
      ${repeat([22, 33, 120, 132], x => arch(x, 104, 6, 11))}
      ${path('M45 115V96l35-14 35 14v19h4v6H41v-6z', sand, 2)}
      ${path('M42 96l38-15 38 15zm4 0h68v5H46z', cream, 1.65)}
      ${path('M58 94l22-9 22 9z', mist, 0.85)}
      ${path('M75 92l5-4 5 4m-16 1 3-2m19 2-3-2', 'none', 1, slate)}
      ${arch(72, 101, 16, 16)}
      ${path('M80 104v12', 'none', 1.1, mist)}
      ${repeat([51, 63, 97, 109], x => path(`M${x - 2.5} 102h5v13h-5z`, cream, 1.1))}
      ${path('M43 116h74m-72 2h70', 'none', 1)}
    `;
  } else if (key === 'museum') {
    const column = x => translate(x, 0, `
      ${path('M-3.4 65h6.8l.9 43h-8.6z', cream, 1.3)}
      ${path('M1 67h2.4l.9 41H1z', mist, 0)}
      ${path('M-1.25 69l-.45 36', 'none', 0.72, '#a58c66')}
      ${rect(-4.6, 63, 9.2, 4, sand, 1.15)}
      ${path('M-3.1 65h6.2', 'none', 0.7, cream)}
      ${rect(-4.65, 107.5, 9.3, 3.5, cream, 1.15)}
    `);
    const relief = (x, y, scale, tilt) => translate(x, y, `<g transform="scale(${scale} 1) rotate(${tilt})">
      ${circle(0, -8.5, 1.65, cream, 0.9)}
      ${path('M-1.3-6.6-3-3.5-5-1l3-.4 2-1.1L2-.5l3-.3-2-2.1-1.8-3.6z', cream, 0.9)}
      ${path('M-1-6-4.5-4m5.5-2 3.5 1', 'none', 0.8)}
    </g>`);
    artwork = `
      ${path('M6 114V71l4-4h27v47zm117 0V67h26l5 4v43z', cream, 2.15)}
      ${path('M6 73v-6h32v6zm116 0v-6h27l5 3v3z', sand, 1.45)}
      ${path('M13 77h24v31H13zm110 0h24v31h-24z', mist, 1.2)}
      ${repeat([16, 28, 132, 144], x => `
        ${rect(x - 2.6, 79, 5.2, 19, slate, 1.05)}
        ${path(`M${x} 80v17m-2-8h4`, 'none', 0.65, mist)}
        ${path(`M${x - 4} 101h8`, 'none', 0.85)}
      `)}
      ${path('M7 108h31m84 0h31', 'none', 1.3)}
      ${path('M25 114V61h110v53z', slate, 2)}
      ${path('M28 71h104v36H28z', mist, 0)}
      ${path('M30 76h100M30 104h100', 'none', 1, slate)}
      ${repeat([46, 63, 80, 97, 114], x => rect(x - 3.8, 83, 7.6, 24, slate, 0.82))}
      ${repeat([29, 43.6, 58.15, 72.7, 87.3, 101.85, 116.4, 131], column)}
      ${path('M20 54 80 21l60 33v9H20z', cream, 2.35)}
      ${path('M23 54 80 23l57 31-8 1-49-26-49 26z', sand, 0)}
      ${path('M34 53 80 28l46 25z', mist, 1.25)}
      ${path('M40 51h80', 'none', 0.85, slate)}
      ${path('M41 50l7-3 3 3zm69 0 3-3 6 3z', cream, 0.75)}
      ${relief(56, 51, 0.9, -18)}
      ${relief(67, 51, 0.9, -10)}
      ${relief(93, 51, -0.9, -10)}
      ${relief(104, 51, -0.9, -18)}
      ${path('M74 50l2-7 3-2h2l3 2 2 7zm5-7-5 3-3-1m10-2 5 3 3-1', cream, 0.92)}
      ${circle(80, 38.3, 2.25, cream, 0.9)}
      ${path('M20 55h120v5H20zm3 5h114v4H23z', cream, 1.4)}
      ${repeat([28, 36, 44, 52, 60, 68, 76, 84, 92, 100, 108, 116, 124, 132], x =>
        path(`M${x} 57h3`, 'none', 1, slate))}
      ${path('M18 111h124v3h5v3h6v4H7v-4h6v-3h5z', sand, 2.1)}
      ${path('M15 115h130M10 118h140', 'none', 1.18)}
      ${path('M26 112.5h108', 'none', 0.85, cream)}
    `;
  } else {
    return '';
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 128" aria-hidden="true" focusable="false"><g stroke="${ink}" stroke-linejoin="round" stroke-linecap="round">${artwork}</g></svg>`;
}

// Landmarks are an interactive overlay on the real map. Every anchor is the
// public reference point in the same catalogue used by search and comparison.
function docklandsArt(key) {
  const ink = '#173956';
  const ivory = '#fff6df';
  const sand = '#edc486';
  const pool = '#a2c8d0';
  const teal = '#398999';
  const slate = '#456982';
  const gold = '#ffc355';
  const red = '#dc513a';

  const path = (shape, fill = 'none', width = 1.3, stroke = ink) =>
    `<path d="${shape}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
  let body;

  if (key === 'wharf') {
    body = `
      ${path('M7 108V78h15l7 4v26zm119 0V72l17-4 8 5v35z', sand, 1.8)}
      ${path('M22 81l7 3v24h-7zm120-12 9 4v35h-9z', slate, 0)}
      ${path('M10 85h8m-8 6h8m-8 6h8m-8 6h8m113-24 8-2m-8 8 8-2m-8 8 8-2m-8 8 8-2', 'none', 1.45)}
      ${path('M93 108V40l23-9 20 7v70z', pool, 2)}
      ${path('M116 31l20 7v70h-20z', slate, 1.45)}
      ${path('M121 40v64m6-61v61m5-59v59M102 47l10-4m-10 10 10-4m-10 10 10-4m-10 10 10-4m-10 10 10-4', 'none', 1.1, ivory)}
      ${path('M26 108V53l13-8 18 3v60z', slate, 2)}
      ${path('M26 53l13-8v63H26z', pool, 1.35)}
      ${path('M29 58l7-4m-7 10 7-4m-7 10 7-4m-7 10 7-4m-7 10 7-4m-7 10 7-4m7-30v50m5-49v49', 'none', 1.05, ivory)}
      ${path('M54 108V31L77 8l25 23v77z', pool, 2.3)}
      ${path('M77 8l25 23H87z', '#a78658', 1.55)}
      ${path('M54 31 77 8l10 23z', ivory, 1.55)}
      ${path('M63 26 77 8l2 20', 'none', 1.1, '#b48c55')}
      ${path('M86 32h16v76H86z', teal, 1.6)}
      ${path('M57 35h42m-42 6h42m-42 9h42m-42 9h42m-42 9h42m-42 9h42m-42 9h42m-42 9h42m-42 9h42', 'none', 1, slate)}
      ${path('M62 34v70m8-70v70m8-70v70m16-70v70', 'none', 1, ivory)}
      ${path('M77 4v5m-23 23h48', 'none', 1.8)}
      ${path('M18 108V91l13-5h21v22zm82 0V94l13-9h15l5 5v18z', ivory, 1.75)}
      ${path('M18 92h34v5H18zm82 2 13-9v23h-13z', sand, 1.15)}
      ${path('M23 101h24m-18-3v8m7-8v8m7-8v8m74-14h12m-12 5h12m-12 5h12m-9-12v16m6-16v16', 'none', 1, slate)}
      ${path('M4 109h151m-143 5h29m22 0h38m17 0h27', 'none', 2.25)}
      ${path('M46 113h48l-10 4h14l-20 3 8 3H62l4-4H48l9-3zM13 120h20l8 2H25zm104-2h28l-13 3h-22z', pool, 0)}
      ${path('M9 117h23m8 0h9m10 1h17m20-1h16m15 6h24m-108 1h18m12 2h23m-75-2h12', 'none', 1.25, teal)}
    `;
  } else if (key === 'o2') {
    body = `
      ${path('M18 92 28 48l13 32m-7 9L47 42l24 42m25 0 16-46 14 45m3 7 10-38 13 47M28 48l25 8m-6-14 27 6m38-10-24 14m51 0-29 8', 'none', 1.15, slate)}
      ${path('M24 77l4-29m15 21 4-27m61 25 4-29m22 41 5-27', 'none', 3.3)}
      ${path('M24 77l4-29m15 21 4-27m61 25 4-29m22 41 5-27', 'none', 1.7, gold)}
      ${path('M9 109c3-18 18-34 41-43 17-7 41-10 61-6 24 4 37 23 42 48-19 10-124 12-144 1z', ivory, 2.3)}
      ${path('M103 61c24 6 38 23 39 47l10-1c-4-24-17-42-39-47z', pool, 0)}
      ${path('M13 99c26 2 46-1 64-5s44-10 65-7m-112-9c18 1 33-1 47-5 14-3 30-7 45-8m-85 43c13-21 30-34 53-47m-22 47c8-21 17-36 27-47m4 48c-1-20-1-36-3-48m28 47c-3-21-11-35-24-47', 'none', 1.05, '#778f9b')}
      ${path('M9 105c38 6 51 4 72 3 31-2 53-5 70-6l3 8c-26 10-117 12-146 3z', slate, 1.85)}
      ${path('M14 110c35 6 98 4 133-3', 'none', 1.05, pool)}
      ${path('M16 111 31 84l17 30M33 113 58 60l21 56m-28-1 22-37 22 39m-10 0 17-34 21 32m-7 0 12-25 21 20M32 83l26-23 24 4 20 19 26 6M58 60l12-13 11 17', 'none', 0.9, ink)}
      ${path('M27 113 33 52m20 65 6-83m11 84 5-70m20 70 6-72m22 70 4-63', 'none', 4.1)}
      ${path('M27 113 33 52m20 65 6-83m11 84 5-70m20 70 6-72m22 70 4-63', 'none', 2.4, gold)}
      ${path('M32 53l7 1m19-19 7 1m9 13 6 1m20-3 6 1m20 5 6 1', 'none', 1.15)}
      ${path('M6 119h148m-135 4h43m15 0h28m14 0h24', 'none', 1.55, slate)}
    `;
  } else if (key === 'stratford') {
    const orbit = 'M124 116c0-17 5-26 14-40 7-11 13-22 10-32-3-12-16-15-23-8-7 6-7 18-1 25 6 7 17 9 21 17 6 10-1 24-12 38m5 0c-7-26-3-58 3-82 1-6 1-12-2-18m-6 100c7-19 18-31 19-46';
    body = `
      ${path('M7 115c17 3 76 4 109 0l11 3h29M15 122h131', 'none', 1.6, slate)}
      ${path(orbit, 'none', 5.2)}
      ${path(orbit, 'none', 3.15, red)}
      ${path('M125 101l13-1m-9-8 12-3m-9-6 13-2m-11-7 9-4m-10-4 7-6m-9-1 7-7m-5-4 8-6m-6-3 7-5m-4-10 4 1', 'none', 1.3, '#f8a57c')}
      ${path('M128 47l17-2 1 7-17 2z', slate, 1.5)}
      ${path('M131 49l11-2', 'none', 1.1, ivory)}
      ${path('M14 89c0-16 25-27 52-27 26 0 52 11 52 27 0 17-25 27-52 28-28 0-52-12-52-28z', ivory, 2.2)}
      ${path('M14 91c4 14 25 19 52 20 25 0 46-7 52-20l-6 16c-13 15-73 18-92 1z', pool, 1.5)}
      ${path('M23 81c7-10 25-15 43-15 19 0 37 5 44 15-23 14-63 14-87 0z', slate, 1.45)}
      ${path('M35 84c10-6 20-9 31-9 12 0 24 4 31 9-18 7-44 7-62 0z', teal, 1.15)}
      ${path('M44 85l12-6h19l13 6m-22-5v7', 'none', 0.85, '#bcd4ae')}
      ${path('M15 87c17 14 81 20 102 0m-98 12c23 14 73 15 94 0', 'none', 1.5)}
      ${path('M21 92l7 14 6-9 6 13 9-9 7 12 10-11 9 11 8-12 9 9 6-13 6 8 7-13', 'none', 1.05, slate)}
      ${path('M20 88 25 78m9 15 6-7m12 11 3-8m15 8v-7m17 5-3-7m17 4-4-7m14 3-5-8', 'none', 1.05, '#9b8e75')}
      ${path('M24 77l-4-10 4-8 7 4 2 9m20-8-1-10 7-6 7 5v9m19 1 2-10 7-3 4 8-1 8m9 6 6-7 7 2v8l-5 5', 'none', 1.55)}
      ${path('M20 66l4-7 7 4zm32-12 7-6 7 5zm35-1 7-3 4 8zm25 12 7 2v7l-8-3z', sand, 1.05)}
    `;
  } else if (key === 'wembley') {
    const arch = 'M14 101C35 58 58 29 85 25c29-4 48 26 60 76';
    body = `
      ${path('M24 85 31 62m6 16 7-31m8 25 6-34m10 34 5-43m10 42 3-46m11 45 2-44m10 46 1-36m10 42 2-30m10 35 1-18', 'none', 0.95, slate)}
      ${path('M20 101C39 65 62 35 86 33c28-3 44 23 55 68', 'none', 1.05, slate)}
      ${path(arch, 'none', 7.3)}
      ${path(arch, 'none', 4.7, ivory)}
      ${path('M26 79l6-2 2-11 6-2 2-9 7-3 3-8 6-1 4-7 6 1 5-7 5 2 7-6 5 4 6-4 5 6 5-2 4 7 5 1 3 8 5 2 2 8 5 4 1 8 5 4', 'none', 0.82, slate)}
      ${path('M9 96c2-15 34-26 73-26 35 0 64 10 69 24l-9 14-121 4z', ivory, 2.05)}
      ${path('M24 88c10-10 36-16 57-16 25 0 46 5 58 12-21 10-87 12-115 4z', pool, 1.15)}
      ${path('M39 86c12-5 24-7 43-7 16 0 27 2 40 6-24 7-61 8-83 1z', slate, 1.45)}
      ${path('M9 95c21 11 108 13 142-2l-5 18c-21 13-111 15-131 2z', slate, 2.15)}
      ${path('M13 100c29 11 105 11 136-2l-2 5c-38 13-100 14-132 3z', pool, 1.2)}
      ${path('M20 102l4 11m7-8 3 12m9-10 2 12m11-11 1 12m12-11v11m11-10v11m13-12-1 12m13-13-1 12m12-14-1 12m11-14-2 12m11-14-2 11m9-13-2 10', 'none', 1.05, ivory)}
      ${path('M9 95c18 12 108 14 142-2', 'none', 1.45)}
      ${path('M28 92l8-4m9 8 6-6m12 7 3-6m14 7 1-6m16 6-2-7m17 5-3-6m17 3-4-5m16 1-4-3', 'none', 1.05, slate)}
      ${path('M6 120h23m10 4h85m12-4h18', 'none', 1.6, slate)}
    `;
  } else {
    return '';
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 128" fill="none" stroke="${ink}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

// Illustrated park vignettes. The dot is the catalogue point, not a gate or the depicted feature.
function parkArt(key) {
  const ink='#173956',paper='#fff6df',jade='#389081',mint='#9ac99c',dark='#1d625b',gold='#f4c878',red='#da513b',lake='#8fc9d6';
  const path=(d,f='none',s=1.8,c=ink)=>'<path d="'+d+'" fill="'+f+'" stroke="'+c+'" stroke-width="'+s+'"/>';
  const dot=(x,y,r,f,s=1.5)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" stroke-width="'+s+'" fill="'+f+'"/>';
  const tree=(x,y,s=1,colour=mint)=>'<g transform="translate('+x+' '+y+') scale('+s+')">'+
    path('M0 -12c-19 2-20-21-12-27-9-8-1-23 5-24-3-15 17-17 17 0 8 2 11 16 4 22 11 7 8 29-14 29Z',colour,2)+
    path('M0 -12q21-2 14-29l-6-2q6 18-8 31',jade,0)+path('M0 0v-53M0-24l10-12M0-34l-10-10','none',2.4)+'</g>';
  const ground=path('M4 112Q31 97 81 104Q128 96 156 112L139 116H20Z',mint)+path('M16 119h73m12 0h28m6 0h7M33 112h24m45 0h29');
  const water=path('M7 99q43-15 145-1l-11 12-124 4Z',lake,0)+path('M9 99h28m-16 10h41m7 0h58m7 0h11m-54 6h36m-99 0h37m-20 5h7m5 0h46M115 99h35','none',2,'#286887');
  const sky=path('M13 39h21q2-7 10-5 6-11 14 0h5M106 27h10q5-8 13-5 4-5 9 1h9','none',1.35,'#5386a1');
  let body='';
  if(key==='hyde'){
    body=sky+tree(25,87,.49)+tree(46,86,.68,jade)+tree(121,83,.85)+tree(139,82,.58,jade)+
      path('M10 75Q67 60 150 71v20h-8q-12-23-26 0h-8q-12-27-27 0h-7q-12-27-28 0h-8q-11-23-20 0h-8Z',gold,2.1)+
      path('M10 79Q73 64 150 75M13 72l-1-6Q67 52 148 63v6','none',1.6)+
      repeatInk(16,i=>path('M'+(18+8*i)+' '+(65-.96*i+.053*i*i)+'v7','none',1.5))+
      water+path('M31 94q15 1 22-3 17-14 32-7 9 3 14-1c8-8-11-21-9-35 0-13 8-20 18-18 9 1 12 8 10 14l-9-1c-6-1-7 4-5 11 3 8 13 21 10 33q-2 17-26 17H56Q41 104 31 94Z',paper,2.6)+
      path('M40 85q11 4 21-4 14-13 28 6c-8 12-25 15-42 6l9-1Z',paper,2.0)+
      path('M52 89q18 3 26-6m-12 11q11-1 16-7M95 80q-13 4-10 10','none',1.45,'#51859b')+
      path('M116 39l10 8-12-2Z',red,1.8)+dot(111,37.5,1.8,ink,0)+path('M7 113l5-13m2 13 6-22m-2 22 7-8m109 4 6-17m0 18 9-24m-4 24 8-8','none',2.5,dark)
  }else if(key==='regent'){
    const rose=(x,y,s)=>'<g transform="translate('+x+' '+y+') scale('+s+')">'+
      path('M-2-9Q5-15 9-7q9 1 4 9 1 9-8 8-4 9-12 2-9 1-7-8-6-8 2-11 1-6 10-2Z',red,2)+
      path('M-6 5C-14-6 7-11 8-1Q8 8-1 7Q-8 4-3-1Q1-5 3 0l-2 2','none',1.8,paper)+'</g>';
    body=tree(22,103,.73)+tree(138,104,.79)+ground+
      path('M38 106V63a42 42 0 0 1 84 0v43h-9V63a33 33 0 0 0-66 0v43Z',gold,2.2)+
      path('M41 100l5-9-5-9 4-9-4-9m74 34 5-8-5-9 5-9-5-9M68 107h24l-5-9H73Zm9-9V82h6v16M65 79h30q-3 8-15 8T65 79Z',paper,1.75)+
      path('M80 78V47M66 68q4-14 14 5 10-19 14-5m-37 4q5-22 23-6 16-16 22 6','none',2.1,'#357fa1')+
      path('M11 104q-10-15 8-17-9-13 10-11-4-12 5-17-16-6-6-18-1-14 14-12 0-15 13-13 3-9 15-4 9-13 20-1 14-6 17 7 19-2 15 15 17-4 11 14 12 10-3 16l-4 16q24-6 16 9 12 4 5 17h-34q-6-19 2-23l-4-28q-7 1-12-11-7-2-9-8-7 5-19-1-6 7-13 7-1 9-11 13l-1 26q11 4 4 25Z',jade,2.3)+
      path('M36 81Q28 50 47 34T81 22Q125 23 125 79M18 92l8 3m113-3-8 3M48 52l-7-6m64-14 8-8','none',2,mint)+
      [[20,98,.7],[38,87,.83],[34,64,.58],[39,41,.85],[59,26,.73],[81,20,.9],[103,26,.69],[122,42,.87],[124,64,.56],[119,88,.8],[140,98,.7]].map(a=>rose(...a)).join('')+
      path('M63 115h34l-8-6H71Z',paper,1.5)
  }else if(key==='greenwich'){
    body=sky+tree(24,105,.77)+tree(138,109,.57,jade)+
      path('M32 100V57h37v43Zm48-40h47v40H80Z','#d78155',2.1)+
      path('M28 58l9-16h26l10 16Zm61 4 8-15h19l16 15Z','#4f8299',2)+
      path('M43 43V30h8v13zm65 7V36h7v14Z',gold)+path('M31 61h96M31 82h95M31 95h97','none',2,paper)+
      repeatInk(6,i=>path('M'+(37+(i%3)*9+(i>2?62:0))+' 68h5v10h-5Zm0 18h5v7h-5Z',paper,1.3))+
      path('M59 101V47h40v54Z','#ed9b64',2.5)+path('M55 48v-6h48v6Zm0 28h48v4H55Z',paper)+
      path('M61 42q0-19 17-19t19 19Z',jade,2.2)+path('M69 41q5-28 10-14 7 2 7 14M78 23V5','none',1.9)+dot(78,15,7,red,1.9)+
      repeatInk(3,i=>path('M'+(64+11*i)+' 55h8v15h-8Zm4 0v15m-4-8h8',paper,1.4))+
      path('M72 101V90q7-13 14 0v11Z',ink)+
      path('M5 110Q62 88 149 105l7 11H10Z',mint,2.2)+path('M25 111l38-6m34 0 35 5m-99 9h92m-114-2h16m111 0h10')+
      path('M68 116l9-17h5l-1 17Z',paper,1.5)
  }else if(key==='richmond'){
    body=sky+tree(26,102,1.04)+tree(137,101,.7,jade)+ground+
      path('M44 103l4-20-12-13 8 1q11-15 40-6 10 4 15-7l3-21 12-5 16 11-4 6-12-1-6 22-10 11 2 23h-6l-8-22-19-1-5 22h-7l2-17-9 17Z','#c68348',2.5)+
      path('M111 37 95 24l-2-16m7 21-13-4-9-13m14 12-5-11m23 23 6-10 2-17m-2 15 10-4 4-10m-15 16-8-9','none',3.3)+
      path('M104 39q-14-2-13-11 10 1 13 11M43 71l8 5 7-8m44 2 6-23 7 2Z',paper,1.6)+dot(115,39,1.9,ink,0)+dot(128,44,1.7,ink,0)+
      repeatInk(6,i=>dot(53+6*i,71+(i%2)*5,1.8,paper,0))
  }else return '';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 128" aria-hidden="true" focusable="false"><g stroke="'+ink+'" stroke-linejoin="round" stroke-linecap="round">'+body+'</g></svg>';
}

function westEndArt(key) {
  let body;

  if (key === 'trafalgar') {
    body = `
      <g stroke-width="1.4">
        <path fill="#f5deab" d="M9 85V68h18v-5h29v-7h14l10-7 10 7h14v7h29v5h18v17z"/>
        <path fill="#d5a971" d="M9 80h142v5H9z"/>
        <path fill="#fff6df" d="M51 69l29-12 29 12v4H51z"/>
        <path fill="#e8bb7c" d="M55 69h50L80 60z"/>
        <path stroke="#a47b51" d="M15 73v5m6-5v5m12-10v10m7-10v10m7-10v10m66-10v10m7-10v10m7-10v10m12-5v5m6-5v5"/>
        <path stroke="#fff6df" stroke-width="2.5" d="M57 74v6m7-6v6m7-6v6m18-6v6m7-6v6m7-6v6"/>
      </g>
      <g stroke-width="1.9">
        <path fill="#efd198" d="M74 31h12l2 62H72z"/>
        <path fill="#c09766" stroke="none" d="M82 33h3l2 58h-5z"/>
        <path stroke="#fff6df" stroke-width="1.3" d="M77 37l-1 52"/>
        <path fill="#fff6df" d="M70 27h20v4l-3 4H73l-3-4z"/>
        <path fill="#ecc181" d="M73 24h14v3H73z"/>
        <path fill="#173956" stroke="none" d="M77 23l.8-7-2-1 .2-4 2.5-2V7a2 2 0 0 1 4 0v2l2.4 1.9 1.2 5.1-2.4.9.5 6.1h-3.1l-.6-6-1 6z"/>
        <path stroke-width="1.2" d="M85 14l2 9"/>
        <path fill="#edc486" d="M69 94h22v4h-2v13H71V98h-2z"/>
        <path fill="#a57d54" stroke="none" d="M82 99h6v11h-6z"/>
        <path fill="#456982" stroke-width="1.2" d="M75 100h10v7H75z"/>
        <path fill="#fff6df" d="M66 111h28v4h5v5H61v-5h5z"/>
        <path d="M67 115h26"/>
      </g>
      <g stroke-width="1.6">
        <path fill="#edc486" d="M5 102h41l-4 7c-7 5-26 5-33 0zM114 102h41l-4 7c-7 5-26 5-33 0z"/>
        <ellipse fill="#a2c8d0" cx="25.5" cy="102" rx="20.5" ry="5"/>
        <ellipse fill="#a2c8d0" cx="134.5" cy="102" rx="20.5" ry="5"/>
        <path fill="#398999" d="M19 96h13l-4 3v4h-5v-4zM128 96h13l-4 3v4h-5v-4z"/>
        <path stroke="#398999" d="M25 95c0-10-9-12-11-4m12 4c0-10 9-12 11-4m97 4c0-10-9-12-11-4m12 4c0-10 9-12 11-4"/>
        <path stroke="#fff6df" d="M10 103h7m16 0h7m79 0h7m16 0h7"/>
      </g>
      <g stroke-width="1.55">
        <path fill="#dfb376" d="M40 117h25v5H40zM95 117h25v5H95z"/>
        <path fill="#456982" d="M42 117c-1-4 1-6 4-6l7 .8 1-3 2-2.8 2-1 3 1 1 3 2 1.4-1.5 2.5-3.5.4-1 1.4h4l2 2.3z"/>
        <path fill="#456982" d="M118 117c1-4-1-6-4-6l-7 .8-1-3-2-2.8-2-1-3 1-1 3-2 1.4 1.5 2.5 3.5.4 1 1.4h-4l-2 2.3z"/>
        <path stroke="#b8c7c4" stroke-width="1.1" d="M46 115c1.5-2 4-2 6-1m4-4 1 2m57 3c-1.5-2-4-2-6-1m-4-4-1 2"/>
      </g>
    `;
  } else if (key === 'piccadilly') {
    body = `
      <g stroke-width="1.8">
        <path fill="#edc486" d="M86 113V44l8-8 18-5 24-1 16 3v80z"/>
        <path fill="#fff6df" d="M88 43c14-12 43-15 64-10v6c-24-5-47-1-64 10z"/>
        <path fill="#b84b43" d="M91 49c16-10 41-13 61-9v37c-23-4-47 1-61 10z"/>
        <path fill="#f6be58" d="M118 43c12-3 25-3 34-1v17c-12-2-24-1-34 2z"/>
        <path fill="#e97751" d="M92 50c8-5 16-7 23-8v20c-9 1-16 5-23 9z"/>
        <path fill="#dc513a" d="M120 64c11-3 22-4 32-2v13c-10-2-21-1-32 2z"/>
        <path stroke="#fff6df" stroke-width="1.5" d="M96 54l14-6m-14 10 14-6m-14 10 14-6m14-10c8-2 16-2 24-1m-24 6c8-2 16-2 24-1m-23 11c7-2 15-3 22-2"/>
        <path stroke="#f8cb72" stroke-width="2" d="M97 73l15-6m-15 11 15-6"/>
        <path fill="#fff6df" d="M89 87c18-10 41-14 63-10v5c-21-4-44 0-63 10z"/>
        <path fill="#456982" stroke-width="1.35" d="M97 108V94l8-3v17zm13 0V90l9-2v20zm15 0V87l9-1v22zm15 0V86l9 1v21z"/>
        <path stroke="#fff6df" stroke-width="1.1" d="M101 96v9m13-13v13m15-16v16m15-16v16"/>
        <path fill="#e1b67a" d="M86 108h66v5H86z"/>
      </g>
      <g stroke-width="1.9">
        <path fill="#fff6df" d="M22 115h65l7 6H15z"/>
        <path fill="#edc486" d="M28 109h54l5 6H22z"/>
        <path fill="#a2c8d0" d="M33 104h44l5 5H28z"/>
        <path fill="#edc486" d="M23 94h64c-3 7-12 12-32 12S26 101 23 94z"/>
        <ellipse fill="#a2c8d0" cx="55" cy="94" rx="32" ry="6"/>
        <path fill="#456982" d="M48 96l3-10-4-5h16l-4 5 3 10c-4 2-10 2-14 0z"/>
        <path fill="#a2c8d0" d="M40 75h30c-1 5-6 8-15 8s-14-3-15-8z"/>
        <path fill="#fff6df" d="M49 75l3-6h6l3 6z"/>
        <path stroke="#398999" stroke-width="1.45" d="M44 82c-3 2-5 6-5 9m27-9c3 2 5 6 5 9"/>
        <path stroke="#fff6df" stroke-width="1.45" d="M27 94c4 2 9 3 15 3m26 0c6 0 11-1 15-3"/>
      </g>
      <g fill="#173956" stroke-width="1.6">
        <path fill="#456982" d="M58 40C62 28 69 18 86 12c-4 11-12 23-24 32z"/>
        <path d="M60 42c-1-10-8-18-22-23 1 11 9 20 18 24z"/>
        <path fill="none" stroke="#a2c8d0" stroke-width="1.15" d="M64 38l16-19m-13 15 10-7m-24 8-11-12"/>
        <path stroke="none" d="M52 40a4 4 0 1 1 0-8 4 4 0 0 1 0 8z"/>
        <path d="M54 40c3-1 6 0 8 3l3 6-3 5-4 6-.5 8h-4l.5-10 2-5-6-1-4 5-11-3 1-3 8 1 4-6z"/>
        <path fill="none" stroke-width="2.7" d="M54 42l-7 1-7 8-6 3m26-10-6 5-9 1"/>
        <path fill="none" stroke="#9e6c42" stroke-width="1.8" d="M33 45c-9 3-13 12-9 20"/>
        <path fill="none" stroke-width="1.15" d="M33 45l1 10-10 10m21-15L19 62"/>
      </g>
    `;
  } else {
    return '';
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 128" aria-hidden="true" fill="none" stroke="#173956" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

// River architecture, rendered in the same 160 by 128 print frame as the rest of the atlas.
function heritageArt(key){
  const ink='#183953',sand='#f1ca90',brick='#ce7751',shade='#9a533a',cream='#fffae7',blue='#78b5c3',dark='#315776',gold='#e4b05f';
  const path=(d,f='none',w=1.7,c=ink)=>'<path d="'+d+'" fill="'+f+'" stroke="'+c+'" stroke-width="'+w+'"/>';
  const dot=(x,y,r,f,w=1.4,c=ink)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+f+'" stroke="'+c+'" stroke-width="'+w+'"/>';
  const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
  const water=path('M4 111h152m-142 5h26m12 0h59m11 0h17m-111 5h38m13 0h48','none',2,'#478699');
  const sky=path('M11 32h9q6-8 12-3 10-10 20 2h9m35-13h12l8-4 5 4h16m-67-5q7-2 11 3 3-6 10-5','none',1.45,'#608eaa');
  let scene;
  if(key==='library'){
    // Cantilever, gold cladding, glazed ground floor and dockside reeds.
    scene=sky+path('M5 108h150l-9 11H24Z','#c0dfd9',0)+water+
      path('M37 80l47 7 37-9v25l-37 7-47-5Z',blue,2.4)+
      path('M44 83v21m9-20v21m10-18v19m11-18v20m10-17v16m7-18v17m9-18v16m10-19v17m6-17v17','none',1.55)+
      path('M37 91l47 5 36-6M58 106V94l10 1v12',dark,1.6)+
      path('M10 36l82-9 58 7-29 51-37 7-47-5Z',gold,2.4)+
      path('M92 27l58 7-29 51-37 7Z','#c48545',2.3)+
      path('M11 37l81-9 57 7-2 6-55-6-77 7Z',cream,1.7)+
      path('M22 56l65-4-2 17-54 1Z',dark,1.8)+
      path('M28 58l54-3-1 5-49 3Z','#96cbd5',0)+
      path('M32 57l6 12m8-13 4 13m9-13 3 13m10-14 1 13','none',1.3,cream)+
      path('M91 52l46-3-8 15-40 4Z',dark,1.5)+
      path('M95 55l37-3-3 4-35 4Z',blue,0)+
      path('M103 53l-3 12m14-13-4 13m15-14-6 13','none',1.45,cream)+
      repeat(11,i=>path('M'+(21+i*6)+' '+(45-i*.43)+'l4 6m-3 0 3-6','none',1.15,'#87532e'))+
      repeat(9,i=>path('M'+(36+i*5.6)+' 73l5 11m-4 0 4-11','none',1.3,'#9b642b'))+
      repeat(6,i=>path('M'+(92+i*5.9)+' '+(71-i*.46)+'l1 10m-3 1 5-11','none',1.2,'#80442f'))+
      path('M9 109h28m84-3h30M22 107l-5-15m10 15 3-23m-8 22-10-9m131 8 4-17m-10 18-3-13m5 11 11-10','none',2.1,'#326753');
  }else if(key==='butlers'){
    // The gantries sit between two receding warehouse facades.
    const facade='<g>'+path('M7 112V26L24 13l40 32v62l-40 9Z',brick,2.2)+
      path('M24 13v103l-17-4V26Z',shade,1.8)+path('M5 26l19-15 43 32-2 5-41-29L6 32Z',sand,2.1)+
      path('M7 109l17 2 40-7m-57-11 17-1 40-2m-57-13 17-3 40 4m-57-17 17-5 40 9M7 45l17-7 40 14','none',1.45,cream)+
      repeat(4,j=>repeat(3,i=>{
        const x=29+i*12,y=29+8.4*i+j*(17-i*2);
        return path('M'+x+' '+y+'l7 '+(4-i*.4-j)+'v'+(11-i*1.5)+'l-7 '+(-3+j)+'Z',dark,1.5)+
          path('M'+(x+3)+' '+(y+3)+'v'+(7-i*1.3),'none',1.15,blue)
      }))+
      repeat(4,i=>path('M12 '+(34+i*17)+'l7-2v11l-7 2Z',ink,1.3))+
      path('M29 110v-9q5-8 11-1v9Zm17-2v-9q5-7 10-1v8Z',dark,1.5)+'</g>';
    const crossing=(y,k)=>'<g transform="translate(80 '+y+') scale('+k+' 1)">'+path('M-33-5h66V6h-66Z',sand,2.3)+
      repeat(6,i=>path('M'+(-33+11*i)+'-5l11 11m-11 0 11-11','none',1.5))+path('M-35 7h70','none',3)+'</g>';
    scene=sky+path('M14 116l53-25h26l51 25Z',sand,1.8)+path('M53 117l20-23m13 0 21 23m-46-12h41m-54 7h61','none',1.35,shade)+
      path('M61 100V76h31l9 6v18Z','#cdaad0',1.7)+path('M71 99v-9a7 7 0 0 1 14 0v9Z',dark,1.75)+
      facade+'<g transform="translate(160 0) scale(-1 1)">'+facade+'</g>'+crossing(48,1.11)+crossing(72,.79)+
      path('M8 118h144m-118 4h98','none',2,ink)
  }else if(key==='brunel'){
    scene=sky+water+
      path('M32 85l4-69h13l4 69Z',brick,2.2)+path('M33 17V9h19v8Zm1 8h16v4H34Z',sand,1.9)+
      path('M43 19l1 39m-8-24h6m2 5h5m-13 4h5','none',1.5,shade)+
      path('M10 106V64l54-14h33l27 21v35Z',shade,2.4)+
      path('M8 64l21-19 61-6 27 23-54 6Z',dark,2.3)+
      path('M19 60l43-4m-38-2 42-4m-35-2 39-4','none',1.3,blue)+
      path('M53 108V64l37-27 34 28v43Z',brick,2.1)+
      path('M49 63l41-31 39 31-3 6-36-27-38 27Z',sand,2.2)+
      dot(90,57,7,cream,2)+dot(90,57,4,blue,1.3)+
      repeat(3,i=>path('M'+(16+i*12)+' 98V78a4 4 0 0 1 8 0v20Z',blue,1.9))+
      repeat(2,i=>path('M'+(60+i*38)+' 99V80a11 11 0 0 1 22 0v19Z',sand,2)+
        path('M'+(64+i*38)+' 98V80a7 7 0 0 1 14 0v18Zm7-25v25m-7-15h14',dark,1.4))+
      path('M10 103h114v6H10Z',sand,1.7)+
      path('M105 83h46v21q-20 9-46 0Z',shade,1.9)+
      '<ellipse cx="128" cy="83" rx="23" ry="8" fill="'+sand+'" stroke-width="2"/><ellipse cx="128" cy="83" rx="16" ry="4" fill="'+dark+'"/>'+
      path('M106 95q23 8 44 0m-36-5v6m12 3v6m12-14v6','none',1.45,sand)
  }else return '';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 128" fill="none" stroke="'+ink+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+scene+'</svg>'
}

function riverArt(key) {
  const ink = '#173956';
  const paper = '#fff6df';
  const sand = '#edc486';
  const gold = '#eeb755';
  const brick = '#c96850';
  const rust = '#a74c40';
  const jade = '#3e7967';
  const mint = '#a7c6ac';
  const pool = '#a3c5ce';
  const teal = '#4e8594';
  const slate = '#456982';

  const path = (shape, fill = 'none', width = 1.25, stroke = ink) =>
    `<path d="${shape}" fill="${fill}" stroke="${width ? stroke : 'none'}" stroke-width="${width}"/>`;

  let body;
  if (key === 'cutty') {
    body = `
      ${path('M10 114h30l-6 3h25l-15 3h30l-9 3h34l8-3h-9l19-4h-13l13-3h28l-14-3H39z', pool, 0)}
      ${path('M8 119h17m14 5h21m25 1h24m9-7h22m2-7h8', 'none', 1.3, teal)}

      ${path('M22 95 45 21 78 10 110 26 145 84M45 21l34 72m-1-83 36 78m-4-62 22 59M45 45l20 48m13-54 24 49m8-36 17 34', 'none', .9, slate)}
      ${path('M20 91l22-48 13 50-13-50m13 50 21-62 13 60-13-60m13 60 19-45 12 43-12-43', 'none', 1.05)}
      ${path('M26 80l26 1m-24-7 23 1m-21-7 19 1m-17-7 16 1m-14-7 12 1m12 25 29 1m-27-7 25 1m-23-8 22 2m-19-9 17 2m-15-8 13 1m11 26 24 1m-21-7 20 1m-17-7 15 1m-12-6h10', 'none', 1.05, slate)}
      ${path('M44 96l1-76m32 75 1-86m30 84 2-68', 'none', 2.1)}
      ${path('M45 21l-13 2 4 3-6 3 15-2M78 10l13-3 5 2-5 5-13 1', brick, 1.05)}

      ${path('M37 34q9 2 18 0l2 11q-12-3-24 0 4-6 4-11zM34 49q12 2 23-1l4 14q-16-4-31 0 4-6 4-13z', paper)}
      ${path('M67 23q12 2 22 0l3 13q-14-4-28 0 3-6 3-13zM64 40q15 2 28-1l4 15q-17-4-36 0 4-6 4-14zM61 58q18 2 33-1l5 15q-21-5-42 0 4-6 4-14z', paper)}
      ${path('M103 39q7 2 14 0l2 10q-10-4-19 1 3-6 3-11zM100 54q10 2 18-1l6 15q-13-5-26-1 3-6 2-13z', paper)}
      ${path('M52 36l3 7-8-1 5-6m2 14 4 10-9-2 5-8m32-25 4 9-12-2 8-7m3 16 5 11-13-2 8-9m3 18 5 11-15-2 10-9m24-4 5 11-10-2 5-9', sand, 0)}
      ${path('M35 34h21m-24 15h26m8-26h24m-28 17h31m-34 18h37m5-19h17m-20 15h22', 'none', 1.4)}

      ${path('M120 53q7 17 19 28l-16 1q0-15-3-29z', sand, 1.1)}
      ${path('M133 91l22-13m-24 17 21-12', 'none', 1.65)}
      ${path('M19 91q11 3 24 2l73-3 24-6-5 13q-5 10-24 14-38 7-77 1-10-2-13-8z', '#192f43', 2)}
      ${path('M23 104q40 7 87-1 14-3 24-9l-3 6q-12 8-32 11-32 5-65 0-9-2-11-7z', gold, 1)}
      ${path('M22 97q18 4 43 2l53-5 19-7M33 104l10 1m6 0 11 1m7-1h11m7-1 11-1m8-1 9-2', 'none', 1.1, sand)}
      ${path('M21 92l-4-7 12 3 8-1 8 6m16-1 2-5 15-1 5 5m25-2 2-5 13-2 4 4', sand, 1.3)}
      ${path('M18 114h17m28 4h25m13-4h23', 'none', 1.2, teal)}
    `;
  } else if (key === 'greenland') {
    const windows = (left, top, columns, rows, stepX, stepY) =>
      Array.from({ length: rows }, (_, row) =>
        Array.from({ length: columns }, (_, col) =>
          path(`M${left + col * stepX} ${top + row * stepY}h3v4h-3z`, paper, .73)
        ).join('')
      ).join('');

    body = `
      ${path('M8 77l137-16 13 7-5 6-8 3 12 3-8 4-16-1 7 5-6 3h-23l18 3-13 4h32l-9 4-24 2 11 4-11 3h22l-8 4-31 2-8 4H59l-9-3 10-3H23l-9-4 14-4-15-4 9-4-14-4 14-3-16-5z', pool, 0)}
      ${path('M7 82l140-15-15 6-35 4 28 1-16 4-31 2 18 2-26 4H34l9-4-22 2 8-4-22 1zm13 15 23-5 33-1-10 4-28 2-7 4zm100-11 28-3-11 4-13 1z', '#bd8e79', 0)}
      ${path('M16 75V48l12-8 13 4V72zM40 72V40l16-8 13 5v33zM68 70V39l18-6 13 5v28zM99 67V44l14-9 15 5v24zM125 64V44l12-6 11 4v19z', brick, 1.4)}
      ${path('M16 48l10-13 17 8-4 4-12-5-11 10zM39 40l16-14 16 10-4 5-11-7-16 9zM67 39l19-13 15 11-3 4-12-6-18 8zM98 44l15-15 17 11-3 4-14-7-14 11zM124 44l13-12 12 10-2 3-9-5-12 7z', rust, 1.38)}
      ${path('M26 41v32m30-39v37m30-36v33m27-30v28m25-26v23M17 59l23-3m1-4 27-3m1 0 29-1m1 5 29-3m1 2 18-2', 'none', .85, '#f0ae82')}
      ${windows(20, 53, 3, 2, 7, 9)}
      ${windows(44, 46, 3, 2, 8, 10)}
      ${windows(72, 45, 3, 2, 9, 10)}
      ${windows(103, 49, 3, 2, 8, 8)}
      ${windows(132, 49, 2, 2, 9, 7)}
      ${path('M8 76 146 61l8 3L9 82z', sand, 1.35)}
      ${path('M13 78v5m17-7v5m20-7v4m24-6v3m23-6v4m29-7v3m19-6v3', 'none', 1.25)}
      ${path('M13 90h20m-15 8h26m67-16h24m-25 8h37m-24 8h18m-22 7h20m-31 10h19m-88 4h19', 'none', 1.25, teal)}
      ${path('M20 87h18m-7 17h27m54 6h24m-18-17h23m-80 27h24', 'none', 1.25, paper)}

      ${path('M116 71v-27m-1 2-16 24h16z', paper, 1.2)}
      ${path('M117 53q4 12 12 17h-12z', gold, 1.05)}
      ${path('M97 71h34l-5 6-22 1z', slate, 1.45)}
      ${path('M105 80h24m-14 4h17', 'none', 1.12, paper)}

      ${path('M66 102 76 49m-2 4q-11 18-32 45l25-3z', paper, 1.65)}
      ${path('M68 91 53 94l10-15 8-2z', gold, 0)}
      ${path('M78 59q6 24 21 35l-28 1z', '#e8ae67', 1.35)}
      ${path('M75 80q6 9 14 12l-16 1z', paper, 0)}
      ${path('M41 100q29 3 62-4l-9 9q-26 8-46 2z', ink, 1.8)}
      ${path('M48 104q26 3 47-5', 'none', 1.1, gold)}
      ${path('M45 110h55l-13 4H69l9 3H52l9-3H41z', '#5f98a1', 0)}
      ${path('M24 111h30m8 2h28m-36 5h47m-6 5h13', 'none', 1.3, paper)}
    `;
  } else if (key === 'covent') {
    body = `
      ${path('M12 86V48l18-12h93v52z', '#ae8862', 1.55)}
      ${path('M17 55l12-7h27v34H17zM30 47v35m-8-28v27m21-29v27', slate, 1)}
      ${path('M8 51C11 33 34 19 64 19h38l22 17-66 9-19 15z', pool, 1.65)}
      ${path('M8 51c15-9 34-14 52-15m-43 0c17-6 32-8 50-8M30 26h51m-64 9 19 12m-6-21 24 14m-9-19 23 15m-6-17 23 15m-6-15 21 13', 'none', 1.1, jade)}
      ${path('M31 65c5-25 28-41 59-41 31 0 55 16 60 41z', jade, 2.1)}
      ${path('M39 61c7-20 27-32 51-32s44 12 52 32z', '#b9d3c5', 1.35)}
      ${path('M43 57q19-20 48-23t47 23M45 56h90M52 47h76m-17-9H67', 'none', 1, '#eef0d6')}
      ${path('M45 60 60 43l6 17 10-28 14 28 15-28 9 28 7-17 16 17M90 30v30m-41-6h83', 'none', 1.22, jade)}
      ${path('M31 65h119v5H31z', mint, 1.55)}
      ${path('M8 51l23 14v6L8 57z', jade, 1.3)}

      ${path('M33 71h113v37H34z', '#c99d6b', 1.5)}
      ${path('M45 104V84q0-11 11-11t11 11v20zm31 0V84q0-11 11-11t11 11v20zm31 0V84q0-11 11-11t12 11v20z', '#42576a', 1.2)}
      ${path('M52 76v22m9-22v24m23-24v24m8-23v23m23-24v24m8-22v22M46 86h19m12 0h20m12 0h20', 'none', .85, mint)}
      ${path('M8 58l9 5v28l-9-4zM27 66l9 4v34l-9-6z', sand, 1.35)}
      ${path('M33 70h9l-1 32 3 3v5H31v-5l3-3zm33 0h10l-1 32 3 3v5H64v-5l3-3zm31 0h10l-1 32 3 3v5H95v-5l3-3zm32 0h11l-1 32 4 3v5h-16v-5l3-3z', sand, 1.2)}
      ${path('M36 77v24m33-23v23m31-23v23m32-23v23M33 73h9m25 0h8m23 0h8m24 0h10', 'none', 1.25, paper)}
      ${path('M9 90l23 19h115l8 7-115 4-27-20z', '#e7bb87', 1.25)}
      ${path('M15 96l24 19 111-2M25 110l13 12h117m-110 2h38m13 0h32', 'none', 1.12, '#a98061')}

      ${path('M45 93l6-7h10l6 7z', brick, 1.15)}
      ${path('M50 90l3-4m5 4 1-4', 'none', 1.15, paper)}
      ${path('M47 93v16m18-16v15m-20-5h22', 'none', 1.3)}
      ${path('M47 99l4-3 3 2 4-2 5 3 1 4H47z', gold, 1.15)}
      ${path('M48 103h15v6H48z', '#b87552', 1)}
      ${path('M107 97l5-6 4 3 3-3 5 2 3 4-1 3h-19z', jade, 1)}
      ${path('M108 99h20l-2 10h-17z', brick, 1.2)}
      ${path('M112 103h12m-11 3h12', 'none', .9, sand)}
      ${path('M112 97h.1m4-2h.1m6 2h.1', 'none', 2.7, gold)}
      ${path('M83 85l4-9 4 9', 'none', .9, sand)}
      ${path('M80 85l4-3 3 2 3-3 5 4-3 4h-10z', jade, 1)}
      ${path('M81 86h13l-3 6h-7z', sand, 1.1)}
      ${path('M84 84h.1m5-1h.1m3 2h.1', 'none', 2.5, '#e38672')}
    `;
  } else {
    return '';
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 128" fill="none" stroke="${ink}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

const folio = [
 ['power','Battersea Power Station','巴特西发电站',114],
 ['palace','Buckingham Palace','白金汉宫',123],
 ['clock','Big Ben','大本钟',150],
 ['wheel','London Eye','伦敦眼',132],
 ['museum','British Museum','大英博物馆',114],
 ['paul',"St Paul's Cathedral",'圣保罗大教堂',112],
 ['shard','The Shard','碎片大厦',103],
 ['tower','Tower Bridge','伦敦塔桥',148],
 ['wharf','Canary Wharf','金丝雀码头',120],
 ['o2','The O2','O₂ 体育馆',128],
 ['greenwich','Greenwich Park','格林威治公园',120],
 ['stratford','London Stadium','斯特拉特福',125],
 ['regent','The Regent’s Park','摄政公园',116],
 ['hyde','Hyde Park','海德公园',121],
 ['richmond','Richmond Park','里士满公园',125],
 ['wembley','Wembley Stadium','温布利球场',125],
 ['piccadilly','Piccadilly Circus','皮卡迪利广场',114],
 ['trafalgar','Trafalgar Square','特拉法加广场',115],
 ['covent','Covent Garden Market','考文特花园市场',115],
 ['butlers','Butler’s Wharf','巴特勒码头',109],
 ['brunel','Brunel Museum','布鲁内尔博物馆',111],
 ['library','Canada Water Library','加拿大水图书馆',118],
 ['greenland','Greenland Dock','格陵兰船坞',113],
 ['cutty','Cutty Sark','卡蒂萨克号',116]
].map(([key,name,zh,size])=>({
  key,en:key==='stratford'?'Stratford':key==='regent'?'Regent’s Park':name,zh,size,
  p:parks.find(p=>p.n===name)||P.find(p=>p.n===name&&p.kind!=='station'),
  art:eastArt(key)||westArt(key)||docklandsArt(key)||parkArt(key)||westEndArt(key)||heritageArt(key)||riverArt(key)
}));
const platesIcon='<path d="M2 5q5-2 10 1v15q-5-3-10-1zm20 0q-5-2-10 1v15q5-3 10-1zM5 9l4 1m6 0 4-1M5 13l4 1m6 0 4-1"/>';
// Stops are a reading order. No suggested streets or paths are inferred from the records.
const journeys=[
 {id:'river',title:['沿河向东','Down the Thames'],line:['碎片大厦至格林威治','The Shard to Greenwich'],cover:['tower','cutty','library'],
  keys:['shard','tower','butlers','brunel','library','greenland','cutty','greenwich']},
 {id:'squares',title:['西区广场','West End squares'],line:['皮卡迪利至考文特花园','Piccadilly to Covent Garden'],cover:['piccadilly','trafalgar','covent'],
  keys:['piccadilly','trafalgar','covent']}
].map(t=>({...t,stops:t.keys.map(key=>folio.find(f=>f.key===key))}));
const captions={
  shard:['从碎片大厦向东看。泰晤士河在塔桥之后拐了一个大弯，环抱着罗瑟希德。','Look east from the Shard. Beyond Tower Bridge, the Thames curls around Rotherhithe.'],
  tower:['留意两座塔之间的桥面。大船经过时，左右两扇桥面会向上抬起。','Look between the towers. The two halves of the road lift to let tall vessels pass.'],
  butlers:['在沙德泰晤士街抬头看，横跨街道的铁桥曾把两侧仓库连在一起。','Look up on Shad Thames. Iron walkways once linked warehouses on opposite sides of the street.'],
  brunel:['这座砖房曾为泰晤士隧道抽水。沿着隧道往北，就是对岸的 Wapping。','This brick engine house pumped water out of the Thames Tunnel. The tunnel runs north to Wapping.'],
  library:['图书馆上宽下窄，像一座倒置的金字塔。临水的小地块也因此容下了一整层阅览空间。','The inverted pyramid gives the library a spacious reading floor on a small site by the water.'],
  greenland:['原来的商船坞如今能看见帆船。地图圆心落在南岸的水上运动中心。','Sails now cross the old commercial dock. The pin marks the watersports centre on the south shore.'],
  cutty:['这艘帆船曾运送茶叶。它的最后一段航程，终点就是格林威治的干船坞。','This sailing ship once carried tea. Its final voyage ended at the dry dock here in Greenwich.'],
  greenwich:['从天文台旁的山坡回望，河对岸的高楼就是金丝雀码头。','Look back from the hillside beside the Observatory. The towers across the river are Canary Wharf.'],
  piccadilly:['灯牌对面，带翅膀的弓箭手立在喷泉上。这里以喷泉为圆心，地铁站可以单独搜索。','Across from the lights, the winged archer stands above the fountain. The pin marks the fountain. Search separately for the Tube station.'],
  trafalgar:['从喷泉望向纳尔逊纪念柱。拖动半径，看看有多少记录也落在皮卡迪利广场的圈内。','Look past the fountains to Nelson’s Column. Drag the radius to see how many reports also fall within the circle at Piccadilly Circus.'],
  covent:['这里曾是果蔬市场。如今走进苹果市场的拱廊，可以看到手工艺摊位。','Fruit and vegetables once filled the market. Today, the Apple Market arcades are home to craft stalls.']
};
let journey=null;
const printNo=n=>String(n).padStart(2,'0');
const folioName=d=>L(d.zh,d.en);
function journeyForPlace(){
  if(!journey||tab!=='detail'||marked||!selected)return null;
  const index=journey.stops.findIndex(d=>same(d.p,selected));
  return index<0?null:{...journey,index}
}
function journeyCover(t) {
  const landscape=t.cover.map((key,i)=>'<span class="scenePart part'+i+'">'+folio.find(d=>d.key===key).art+'</span>').join('');
  return btn('<span class="printScene" aria-hidden="true"><span class="printSun"></span>'+landscape+'</span>'+
    '<span class="tripTitle"><small>'+L(t.stops.length+' 站',''+t.stops.length+' stops')+'</small><b>'+L(...t.title)+'</b>'+
    '<span>'+L(...t.line)+'</span></span><span class="startStamp">'+inkArrow(false)+'</span>','startTrip'+t.id,'tripCover '+t.id)
}
function browseFolio(){
  const sets=[
    [L('西区与白金汉宫','West End & Buckingham Palace'),[16,17,18,1]],
    [L('从旧仓库到船坞','Warehouses & docks'),[19,20,21,22]],
    [L('泰晤士河畔','Beside the Thames'),[6,7,23,10]],
    [L('从威斯敏斯特到圣保罗','Westminster to St Paul’s'),[2,3,4,5]],
    [L('东伦敦与巴特西','East London & Battersea'),[11,8,9,0]],
    [L('公园与温布利','Parks & Wembley'),[12,13,14,15]]
  ];
  openDialog(L('地标漫游','London explorer'),'<section class="atlasBook">'+
    '<div class="coverHead">'+L('选一组地标，逐站看周边记录','Explore nearby reports, one stop at a time')+'</div>'+
    '<div class="tripCovers">'+journeys.map(journeyCover).join('')+'</div>'+
    '<div class="platesTitle"><strong>'+L('地标图鉴','Landmark index')+'</strong><span>'+folio.length+'</span></div>'+
    sets.map(([title,items])=>'<h3>'+title+'</h3><div class="plates">'+items.map(i=>{
      const d=folio[i];
      return btn(d.art+'<span>'+esc(folioName(d))+'</span>'+(d.key==='stratford'?'<small>'+L('伦敦体育场','London Stadium')+'</small>':''),'landmark'+i,'plate')
    }).join('')+'</div>').join('')+'</section>');
  setLondonTime()
}
function visitStop(t,index){
  if(!t?.stops[index])return;
  if($('more').open)$('more').close();
  if(!artwork){artwork=true;drawFolioControls()}
  flyArt(folio.indexOf(t.stops[index]),journeys.find(v=>v.id===t.id))
}
function jumpStop(index,keyboard=false){
  const t=journeyForPlace();
  if(!t?.stops[index])return;
  if(index!==t.index) visitStop(t,index);
  else focusPoint(selected);
  if(keyboard)$('stops').children[index]?.focus({preventScroll:true})
}
function neighbour(t){return t.stops[t.index===0?1:t.index-1]}
function travelNote(d,t){
  if(t){
    const q=neighbour(t), near=dist(d.p,q.p);
    const length=near<1000?Math.round(near/10)*10+L(' 米',' m'):(near/1000).toFixed(1)+' km';
    const compare=L('对比'+(t.index?'上一站':'下一站'),'Compare '+(t.index?'previous':'next'));
    return '<div class="guideText">'+esc(L(...captions[d.key]))+'</div>'+
      '<div class="jumpRow">'+btn(compareIcon+compare,'compareStop','neighbourButton')+
      '<span class="stopInsight"><span>'+L('直线约 ','≈ ')+length+L('',' apart')+'</span><b id="stopOverlap"></b></span></div>'
  }
  const found=journeys.find(tr=>tr.stops.includes(d));
  if(!found)return '';
  return btn(icon(platesIcon,16)+L('从这站开始 · ','Explore · ')+L(...found.title)+inkArrow(false),'joinTrip'+found.id,'joinTrip')
}
// Precompute one matrix per chapter and period. Radius scrubbing just reads a column.
let trailData, neighbourData;
function trailNumbers(t) {
  const key=t.id+'/'+st.a+'/'+st.b;
  if(trailData?.key!==key)trailData={key,rows:t.stops.map(d=>stats(d.p,distances))};
  const j=distances.indexOf(radius);
  return trailData.rows.map(row=>row[j][st.cat])
}
function renderTrail(){
  const t=journeyForPlace(), strip=$('tourStrip');
  strip.hidden=!t;
  $('map').classList.toggle('tourOn',!!t);
  $('aside').classList.toggle('tourOn',!!t);
  if(!t)return;
  const list=$('stops'),signature=t.id+'-'+lang;
  if(list.dataset.signature!==signature) {
    list.dataset.signature=signature;
    list.innerHTML=t.stops.map((d,j)=>'<button class="stopItem" data-a="toStop'+j+'">'+d.art+
      '<span class="stopDot"></span><span class="stopAmount"></span></button>').join('');
    strip.classList.toggle('shortTrail',t.stops.length<5);
    list.style.setProperty('--step',100/t.stops.length+'%')
  }
  list.setAttribute('aria-label',L(...t.title));
  list.style.setProperty('--position',100*t.index/(t.stops.length-1)+'%');
  for(const [j,b] of [...list.children].entries()){
    if(j===t.index)b.setAttribute('aria-current','step');
    else b.removeAttribute('aria-current')
  }
  updateTrailCounts()
}
function updateTrailCounts(){
  const t=journeyForPlace();
  if(!t||$('tourStrip').hidden)return;
  const numbers=trailNumbers(t), list=$('stops');
  $('stripMetric').textContent=metric()+' · '+radiusText(radius)+L(' 内','');
  $('stripPeriod').textContent=rangeLabel();
  const other=neighbour(t).p;
  const key=[keyOf(selected),keyOf(other),st.a,st.b,st.cat].join('/');
  if(neighbourData?.key!==key)neighbourData={key,...radiusSeries([selected,other])};
  const shared=neighbourData.overlap[distances.indexOf(radius)];
  $('stopOverlap').textContent=shared?L('两圈共有 '+fmt(shared)+' 条记录',fmt(shared)+(shared===1?' shared report':' shared reports')):L('两圈无共同记录','No shared reports');
  $('tourReadout').textContent=radiusText(radius)+L(' 内 · ',' · ')+fmt(numbers[t.index])+L(' 起',' reports');
  for(const [j,b] of [...list.children].entries()){
    const amount=fmt(numbers[j]);
    b.querySelector('.stopAmount').textContent=amount;
    b.dataset.place=folioName(t.stops[j]);
    b.setAttribute('aria-label',b.dataset.place+' · '+radiusText(radius)+' · '+amount+L(' 起',' reports'))
  }
}
$('stops').addEventListener('keydown',e=>{
  const t=journeyForPlace();
  if(!t)return;
  const index=Number(e.target.closest('button')?.dataset.a.slice(6));
  const j={ArrowRight:index+1,ArrowLeft:index-1,Home:0,End:t.stops.length-1}[e.key];
  if(j===undefined)return;
  e.preventDefault();
  if(t.stops[j])jumpStop(j,true)
});
let artwork = true, inkBoxes = [], hotInk = null, lens = null, flight = 0, inkSignature = '';
const prefersStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const atlasOffset = () => compact() ? 0 : ($('aside').offsetWidth + 20)/2;
const atlasPoint = () => ({kind:'point',n:'选定位置',x:fromX(X+atlasOffset()/(256*2**z)),y:fromY(Y)});
const atlasZoom = () => {
  const usable = w-2*atlasOffset();
  const span = compact() ? (w<358?.112:.139) : usable<710 ? .142 : .211;
  return Math.max(11.35,Math.min(14.72,Math.log2(Math.min(usable*360/span,h*360/(compact()?.075:usable<710?.102:h<750?.18:.156))/256)))
};
function setLondonTime() {
  const t = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()).split(':').map(Number);
  for (const hand of document.querySelectorAll('.clockHour,.clockMin')) hand.setAttribute('transform','rotate('+
    (hand.classList.contains('clockHour') ? (t[0]%12)*30+t[1]/2 : t[1]*6)+' 76.5 49.7)')
}
const inkArrow = reverse => icon('<path d="'+(reverse?'m14.5 5-7 7 7 7':'m9.5 5 7 7-7 7')+'"/>',16);
function placeEdition(p) {
  const i=folio.findIndex(o=>same(o.p,p));
  if(i<0||!artwork) return '';
  const d=folio[i], t=journeyForPlace();
  return '<div class="edition"><div class="edText"><div class="edIndex">'+(t?L(...t.title):L('伦敦地标','London landmarks'))+
    ' &nbsp; '+printNo((t?t.index:i)+1)+' / '+printNo(t?t.stops.length:folio.length)+
    '</div><h2>'+esc(L(d.zh,d.en))+'</h2>'+(d.key==='stratford'?'<small>'+L('伦敦体育场 · London Stadium','London Stadium')+'</small>':
    lang==='zh'?'<small>'+esc(d.en)+'</small>':'')+
    '<div class="edFlip"><button data-a="artPrev" '+(t&&t.index===0?'disabled':'')+' aria-label="'+L('上一个地标','Previous landmark')+'">'+inkArrow(true)+
    '</button><button data-a="artNext" '+(t&&t.index===t.stops.length-1?'disabled':'')+' aria-label="'+L('下一个地标','Next landmark')+'">'+inkArrow(false)+'</button></div></div>'+
    '<span class="edImage">'+d.art+'</span></div>'+travelNote(d,t)
}
function arrangeNav() {
  const n=document.querySelector('nav'), top=document.querySelector('.topactions');
  if(compact()){
    if(n.parentNode!==$('app'))$('app').append(n);
    if($('saved').parentNode!==n)n.append($('saved'))
  }else{
    if(n.parentNode!==top.parentNode)top.parentNode.insertBefore(n,top);
    if($('saved').parentNode!==top)top.prepend($('saved'));
    $('saved').classList.remove('active');
    $('saved').removeAttribute('aria-current')
  }
}
function drawFolioControls(){
  const graphics = '<path d="m2.5 8 9.5-5 9.5 5-9.5 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>';
  const flag = '<path d="M4 21V4l6-2 5 3 6-2v11l-6 2-5-3-6 2"/><path d="M10 2v11m5-8v11"/>';
  $('base').innerHTML = icon(graphics,19) + '<span>'+L('底图','Style')+'</span>';
  $('artToggle').innerHTML=icon(flag,18)+'<span>'+L('地标','Landmarks')+'</span>';
  $('artToggle').setAttribute('aria-pressed',String(artwork));
  $('artToggle').title = artwork ? L('隐藏地标插画','Hide landmark illustrations') : L('显示地标插画','Show landmark illustrations');
  $('artToggle').setAttribute('aria-label',$('artToggle').title);
  $('lensClose').title = L('退出','Exit');
  $('lensClose').setAttribute('aria-label',$('lensClose').title);
  $('lensClose').innerHTML=icon('<path d="M6 6l12 12M6 18 18 6"/>',18);
  $('lensPick').textContent=L('查看此处','Inspect here');
  $('lensGuide').textContent=L('拖动地图，查看 500 米内记录','Move map to explore within 500 m');
  $('legend').setAttribute('aria-label',L('地图图例','Map legend'));
}
function measuredLabel(d,mobile){
  ctx.save();ctx.font='650 '+(mobile?10:12)+'px -apple-system,Arial,sans-serif';
  const amount=ctx.measureText(L(d.zh,d.en)).width+(mobile?15:23);
  ctx.restore();return amount
}
function artLayer() {
  const deck=$('atlasArt');
  const on=artwork && tab==='map' && !st.choro && st.area<0 && z>=11.0 && z<=15.8 && !lens && !st.grid && !activeFrame();
  inkBoxes=[];
  $('map').classList.toggle('isPlaying',activeFrame());
  if (!on) {
    deck.hidden=true;
    if(hotInk!==null) hoverArt(null);
    return
  }
  deck.hidden=false;
  const nextSignature=lang+compact();
  const fresh=inkSignature!==nextSignature;
  if (fresh) {
    inkSignature=nextSignature;
    deck.innerHTML=folio.map((d,i)=>
      '<button class="landmark" hidden type="button" data-a="landmark'+i+'" aria-label="'+esc(L(d.zh,d.en))+
      '"><span class="stem"></span><span class="inkBody">'+d.art+'<b>'+esc(L(d.zh,d.en))+
      '</b><span class="peek"></span></span></button>').join('');
    setLondonTime()
  }
  const mobile=compact(), span=w-2*atlasOffset(), scale=Math.min(1.1,Math.max(.58,Math.min(span/900,h/650))) * Math.max(.73,Math.min(1.16,2**((z-atlasZoom())*.27)));
  const margin=mobile?3:2*atlasOffset()+9;
  const reserved=mobile?44:65;
  const low=shortLandscape.matches;
  // Leave extra room for the wrapped attribution line on narrow landscape maps.
  const legendClearance=low&&mobile ? (w<=315?98:84) : mobile&&h<310 ? 78 : 105;
  const candidates=mobile ? [7,2,3,8,9,11,10,12,13,5,4,1,6,0,14,15] : [7,2,12,13,8,9,11,10,4,5,3,1,6,0,14,15];
  // Only the library joins the initial city-wide view. Introduce the
  // closer neighbours when there is enough geographic separation.
  const detail=z>=Math.max(13.35,atlasZoom()+.6);
  if(detail)candidates.unshift(16,17,18,19,20,21,22,23);
  else {
    candidates.push(21);
    for(const i of [16,17,18,19,20,22,23])deck.children[i].hidden=true
  }
  const painted=[];
  for(const i of candidates) {
    const d=folio[i], b=deck.children[i];
    const [x,y]=screen(mx(d.p.x),my(d.p.y));
    if(d.p.kind==='park'&&!st.parks){b.hidden=true;continue}
    const width=Math.round(d.size*scale*(mobile?Math.min(1,.90*2**((z-atlasZoom())*.23)):Math.min(1,.77*2**((z-atlasZoom())*.25)))), ht=width*.80+22;
    const tw=Math.max(width*(d.key==='clock'?.60:d.key==='wheel'?.76:.91),
      Math.max(38,b._labelWidth || (b._labelWidth=measuredLabel(d,mobile))));
    let box=null;
    if(x>margin && x<w-12 && y>20 && y<h-24 && h>190) {
      const first=['clock','wharf'].includes(d.key)?-1:d.key==='wheel'?1:0;
      const pos=[[first*width*.34,0],[first*width*.30,18],[first*width*.30,-25],[first*width*.62,0],[0,0],[-width*.54,0],[width*.54,0],[0,ht+20],[-width*.7,ht*.65],[width*.7,ht*.65]];
      for(let [dx,dy] of pos) {
        let cx=Math.max(margin+tw/2,Math.min(w-tw/2-6,x+dx)), by=y-10+dy;
        if (Math.abs(cx-x)>width*.83) continue;
        const top=by-ht, right=cx+tw/2, left=cx-tw/2;
        if (top<5 || by>h-25 || left<margin-1 || right>w-4) continue;
        if (top< (mobile?149:244) && right>w-reserved || top< (mobile?45:65) && left< w/2+atlasOffset()+(mobile?65:106) && right>w/2+atlasOffset()-(mobile?65:106)) continue;
        if (low) {
          if (top<(mobile?51:98) && left<margin+51 || !mobile && by>h-52 && left<margin+107) continue;
          if (!mobile && h<302 && by>h-128 && right>w-242) continue
        } else if (mobile && top<86 && left<45 || !mobile && top<68 && right>w-202) continue;
        if(!$('mapNotice').hidden && top<124 && right>w/2+atlasOffset()-134 && left<w/2+atlasOffset()+134)continue;
        if (by>h-legendClearance && left< (mobile?(low?192:179):margin+10) || by>h-83 && right>w-75) continue;
        if (by>h-146 && !mobile && right>w-265) continue;
        if (painted.some(k=>!(k.right+4<left || k.left-4>right || k.bottom+4<top || k.top-4>by))) continue;
        if (painted.some(k=>k.x>left-4 && k.x<right+4 && k.y>top-5 && k.y<by+4))continue;
        if (painted.some(k=> x>k.left-3 && x<k.right+3 && y>k.top && y<k.bottom+2)) continue;
        box={i,cx,x,y,top,left,right,bottom:by,width,ht};
        break
      }
    }
    if(!box) {b.hidden=true;continue}
    const {cx,top,bottom}=box;
    b.hidden=false;
    b.style.cssText='--sw:'+width+'px;--sh:'+ht+'px;transform:translate3d('+Math.round(cx-width/2)+'px,'+Math.round(top)+'px,0)';
    let sx=Math.min(cx+width*.23,Math.max(cx-width*.23,x)), sy=bottom-3;
    if(y<top+ht*.45) sy=top+ht*.3;
    const len=Math.hypot(x-sx,y-sy);
    b.firstChild.style.cssText='left:'+(width/2+x-cx)+'px;top:'+(y-top)+'px;--l:'+len+'px;--a:'+Math.atan2(sy-y,sx-x)+'rad';
    inkBoxes.push(box);
    painted.push(box)
  }
  if(hotInk!=null && !inkBoxes.some(b=>b.i===hotInk))hoverArt(null)
}
function inkHit(x,y) {
  return inkBoxes.find(b=>(x>=b.left && x<=b.right && y>=b.top && y<=b.bottom+2) || Math.hypot(b.x-x,b.y-y)<11)?.i ?? null
}
function hoverArt(i) {
  if(i===hotInk)return;
  if(hotInk!==null)$('atlasArt').children[hotInk]?.classList.remove('hot');
  hotInk=i;
  if(i===null)return;
  const b=$('atlasArt').children[i], d=folio[i];
  b.classList.add('hot');
  b.querySelector('.peek').textContent='500 m · '+fmt(countAt(d.p)[0][st.cat])+L(' 起',' reports');
}
function stopFlight(){
  if(flight)cancelAnimationFrame(flight);
  flight=0
}
function flyArt(i,chapter=null) {
  const d=folio[i];
  if(!d)return;
  dismissSearch();
  $('q').blur();
  $('q').value=d.p.n;
  hoverArt(null);
  const start=[X,Y,z];
  selectPlace(d.p,true,chapter);
  if(tab!=='detail'||marked||prefersStill())return;
  const end=[X,Y,z], begin=performance.now();
  const shift=Math.log2(1+Math.hypot(end[0]-start[0],end[1]-start[1]) * 256 * 2**start[2]/Math.max(300,w));
  function step(now) {
    if(tab!=='detail'||marked||selected!==d.p){flight=0;return}
    const f=Math.min(1,(now-begin)/560), t=f*f*(3-2*f);
    X=start[0]+(end[0]-start[0])*t;
    Y=start[1]+(end[1]-start[1])*t;
    z=start[2]+(end[2]-start[2])*t-Math.min(1.2,shift)*Math.sin(t*Math.PI);
    dirty=true;render();
    flight=f<1?requestAnimationFrame(step):0
  }
  stopFlight();step(begin)
}
function openLens() {
  if(tab!=='map'||st.choro||st.area!==-1)return;
  pausePreview();dismissSearch();hoverArt(null);
  const p=atlasPoint();
  lens={X,Y,z};
  $('map').classList.add('lensOn');
  const size=Math.min(152,Math.max(57,Math.min(w-2*atlasOffset()-72,h-165)*.36));
  center(p,Math.max(12.6,Math.min(15.3,Math.log2(size*40075017*Math.cos(p.y*R)/(500*256)))));
  cv.focus({preventScroll:true})
}
function leaveLens(restore=true) {
  if(!lens)return;
  const prev=lens;
  lens=null;
  $('map').classList.remove('lensOn');
  if(restore){X=prev.X;Y=prev.Y;z=prev.z;dirty=true;render()}
}
function pointReport(p) {
  const match=coverage(p);
  if(!match.inside)return {n:null,near:false};
  const [fx,fy]=delta(p.y);
  let n=0;
  for(const q of activeFrame()?frameData[frameIndex]:choices){
    const dy=(p.y-q.y)*fy;
    if(Math.abs(dy)>500) continue;
    const dx=(p.x-q.x)*fx;
    if(dx*dx+dy*dy<=250000)n+=q.k
  }
  return {n,near:match.near<500}
}
function drawLens() {
  const p=atlasPoint(),cx=w/2+atlasOffset(),cy=h/2;
  const r=500*S/(40075017*Math.cos(p.y*R)),{n,near}=pointReport(p);
  ctx.save();ctx.fillStyle='rgba(23,49,76,.19)';ctx.beginPath();ctx.rect(0,0,w,h);
  ctx.moveTo(cx+r,cy);ctx.arc(cx,cy,r,0,2*Math.PI);ctx.fill('evenodd');
  ctx.strokeStyle='#fffaf0';ctx.lineWidth=6;ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.stroke();
  ctx.strokeStyle='#173956';ctx.lineWidth=2.2;ctx.stroke();
  ctx.translate(cx,cy);
  if(r>35 && r<Math.max(w,h)*1.4)for(let j=0;j<48;j++){
    ctx.beginPath();ctx.moveTo(r-2,0);ctx.lineTo(r-(j%6===0?12:5),0);
    ctx.strokeStyle=j%6===0?'#183d62':'#183d6280';ctx.lineWidth=j%6===0?1.8:1;ctx.stroke();ctx.rotate(Math.PI/24)
  }
  ctx.beginPath();ctx.arc(0,0,6,0,Math.PI*2);ctx.fillStyle='#ed4b32';ctx.fill();ctx.strokeStyle='white';ctx.lineWidth=2;ctx.stroke();
  for(let j=0;j<4;j++){
    ctx.rotate(Math.PI/2);ctx.beginPath();ctx.moveTo(10,0);ctx.lineTo(18,0);ctx.strokeStyle='#173956';ctx.stroke()
  }
  ctx.restore();
  const when=activeFrame()?mon(st.a+frameIndex):rangeLabel();
  const data=n===null?L('大伦敦范围外','Outside Greater London'):fmt(n)+L(' 起 · ',' · ')+metric();
  $('lensPick').disabled=n===null;
  if($('lensCount').textContent!==data)$('lensCount').textContent=data;
  const label=(near?L('仅大伦敦 · ','London only · '):'')+'500 m  ·  '+when;
  if($('lensWhen').textContent!==label)$('lensWhen').textContent=label
}
function lockLens() {
  if(!lens)return;
  const p=atlasPoint();
  if(!coverage(p).inside)return;
  leaveLens();radius=500;
  st.circles=true;selectPlace(p)
}
function atlasAction(a) {
  if(a==='lensClose'){leaveLens();$('exploreCentre').focus({preventScroll:true});return true}
  if(a==='lensPick'){lockLens();return true}
  if(a==='exploreCentre'){openLens();return true}
  if(a==='toggleArt'){
    artwork=!artwork;hoverArt(null);drawFolioControls();render();return true
  }
  if(a==='browseFolio'){browseFolio();return true}
  if(a?.startsWith('startTrip')||a?.startsWith('joinTrip')){
    const t=journeys.find(q=>a.endsWith(q.id));
    if(t)visitStop(t,a.startsWith('join')?t.stops.findIndex(o=>same(o.p,selected)):0);
    return true
  }
  if(a?.startsWith('toStop')){
    jumpStop(Number(a.slice(6)),true);return true
  }
  if(a==='compareStop'){
    const t=journeyForPlace();
    if(t){const other=neighbour(t).p;beginPair(selected);acceptPoint(other)}
    return true
  }
  if(a?.startsWith('landmark')){
    if($('more').open){$('more').close();artwork=true;drawFolioControls()}
    flyArt(+a.slice(8));return true
  }
  if(a==='artPrev'||a==='artNext'){
    const i=folio.findIndex(d=>same(d.p,selected)), t=journeyForPlace(), step=a==='artNext'?1:-1;
    if(t)jumpStop(t.index+step);
    else flyArt((i+step+folio.length)%folio.length);
    const next=document.querySelector('.edition [data-a="'+a+'"]');
    (next?.disabled?document.querySelector('.edition .edFlip button:enabled'):next)?.focus({preventScroll:true});
    return true
  }
  return false
}


function render() {
  if (!raf) raf = requestAnimationFrame(paint)
}

let previousOffset = null;
function resize() {
  let rect = $('map').getBoundingClientRect();
  const priorWidth = w;
  w = Math.max(0, Number.isFinite(rect.width) ? rect.width : 0);
  h = Math.max(0, Number.isFinite(rect.height) ? rect.height : 0);
  if (!w || !h) {
    dirty = true;
    return
  }
  $('map').classList.toggle('shallow',h < 302);
  $('map').classList.toggle('tiny',h < 197);
  cv.width = Math.round(w * dpi());
  cv.height = Math.round(h * dpi());
  cv.style.width = w + 'px';
  cv.style.height = h + 'px';
  const offset=atlasOffset();
  if (previousOffset!==null && offset!==previousOffset) X+=(previousOffset-offset)/(256*2**z);
  previousOffset=offset;
  $('map').style.setProperty('--map-x',(w/2+offset)+'px');
  if (priorWidth && priorWidth !== w && tab === 'detail' && marked) framePair();
  else if(priorWidth && priorWidth!==w && tab==='detail' && focus && selected) focusPoint(selected);
  dirty = true;
  render()
}

function center(p, zoom, offset = 0) {
  X = mx(p.x) - atlasOffset()/(256 * 2 ** zoom);
  Y = my(p.y) + offset / (256 * 2 ** zoom);
  z = zoom;
  dirty = true;
  render()
}

function fit(coords, padding = 60) {
  let x1 = 1,
    y1 = 1,
    x2 = 0,
    y2 = 0;
  for (let [x, y] of coords) {
    x1 = Math.min(x1, x);
    x2 = Math.max(x2, x);
    y1 = Math.min(y1, y);
    y2 = Math.max(y2, y)
  }
  if (!coords.length) return;
  z = Math.min(16.5, Math.max(8.4, Math.log2(Math.min(Math.max(105, w - 2 * atlasOffset() - 2 * padding) / (x2 - x1 || .00001), Math.max(90, h - 2 *
    padding - 40) / (y2 - y1 || .00001)) / 256)));
  X = (x1 + x2) / 2 - atlasOffset()/(256*2**z);
  Y = (y1 + y2) / 2 + 12 / (256 * 2 ** z);
  dirty = true;
  render()
}

function screen(x, y) {
  return [(x - X) * S + w / 2, (y - Y) * S + h / 2]
}

function path(pts, first = true) {
  for (let i = 0; i < pts.length; i++) {
    let a = screen(...pts[i]);
    if (!i && first) ctx.moveTo(...a);
    else ctx.lineTo(...a)
  }
}
let lastBad = true,
  vector = null,
  vecState = 'wait',
  oldPosition = '',
  oldStyle = -1;
let suppressed = [],
  hideNames = false;

function updateBaseLabels() {
  if (!vector || vecState !== 'ready') return;
  let hide = st.choro && st.opacity > 0 && z >= 9.7 && z < 12.25 ? 'all' :
    (tab==='map' && !st.choro && artwork && st.area<0 && !lens && z>=11.0 && z<=15.8 && !st.grid && !activeFrame()) ? 'atlas' : false;
  if (hide === hideNames) return;
  for (const id of suppressed) if (vector.getLayer(id)) vector.setLayoutProperty(id,'visibility','visible');
  suppressed = [];
  if (hide) {
    suppressed = (vector.getStyle().layers || []).filter(l => l.type === 'symbol' && l.layout?.visibility !== 'none' && (hide === 'atlas' ? ['label_city','label_city_capital','highway-shield-non-us'].includes(l.id) :
      /place|settlement|city|suburb|town|district|borough|village|neighbourhood|hamlet/i.test(l.id) || l['source-layer'] ===
      'place')).map(l => l.id);
    for (let id of suppressed) vector.setLayoutProperty(id, 'visibility', 'none')
  }
  hideNames = hide
}

// Keep the local outline usable when WebGL, the renderer, or tiles fail.
let rendererScript = null, mapTimer = 0, attempt = 0;
function drawBaseNotice() {
  const box = $('mapNotice');
  if (!box) return;
  const visible = st.base !== 2 && (vecState === 'failed' || vecState === 'slow');
  box.hidden = !visible;
  if (visible) {
    $('mapNoticeText').textContent = L('街道底图暂未加载，统计仍可用','Street map unavailable. Counts still work.');
    $('mapRetry').textContent = L('重试','Retry')
  }
}
function stopMapTimer() {
  clearTimeout(mapTimer);
  mapTimer = 0
}
function waitForBase() {
  stopMapTimer();
  const epoch = attempt;
  mapTimer = setTimeout(() => {
    if (epoch !== attempt || vecState === 'ready' || st.base === 2) return;
    vecState = 'slow';
    drawBaseNotice();
    render()
  }, 9500)
}
function startRenderer() {
  if (typeof window === 'undefined' || st.base === 2) return;
  vecState = 'loading';
  drawBaseNotice();
  waitForBase();
  if (window.maplibregl) { render(); return }
  const epoch = attempt;
  const ml = document.createElement('script');
  rendererScript = ml;
  ml.src = 'https://cdn.jsdelivr.net/npm/maplibre-gl@5.6.2/dist/maplibre-gl.js';
  ml.crossOrigin = 'anonymous';
  ml.integrity = 'sha384-1qC0PnXk2fgMDybOtZF1ui4LM5Sxm7o0TbEkwfxTTVdlZvuNENNGCKUub7d644HP';
  ml.onload = () => { if (epoch === attempt) render() };
  ml.onerror = () => {
    if (epoch !== attempt) return;
    stopMapTimer();
    vecState = 'failed';
    drawBaseNotice();
    render()
  };
  document.head.append(ml)
}
function retryMap() {
  if (typeof window === 'undefined' || st.base === 2) return;
  attempt++;
  stopMapTimer();
  const old = vector;
  vector = null;
  try { old?.remove() } catch {}
  rendererScript?.remove();
  rendererScript = null;
  oldStyle = -1;
  oldPosition = '';
  hideNames = false;
  suppressed = [];
  startRenderer();
  render()
}
function observeMap(map) {
  function ready() {
    if (vector !== map || vecState === 'failed' || vecState === 'ready') return;
    if (!map.isStyleLoaded()) return;
    vecState = 'ready';
    // Give the river and green spaces a quiet, consistent colour on Positron.
    if (oldStyle === 0) {
      for (const [id,prop,colour] of [
        ['label_other','text-color','#395369'],['label_other','text-opacity',.85],
        ['label_city','text-opacity',.72],['label_city_capital','text-opacity',.68],
        ['water_name_line_label','text-color','#1a496a'],['water_name_line_label','text-halo-width',.6],
        ['background','background-color','#f7f2e6'],['park','fill-color','#c6dfc6'],
        ['water','fill-color','#84bed4'],['waterway','line-color','#89bdd7'],
        ['highway_minor','line-color','#fffef8'],['highway_major_casing','line-color','#dcd5c1'],
        ['building','fill-color','#eae4d6'],['building','fill-outline-color','#ddd9c9'],
        ['landcover_wood','fill-color','#b6d6b6'],['landuse_residential','fill-color','#efebda']
      ]) {
        try { if (map.getLayer(id)) map.setPaintProperty(id,prop,colour) } catch {}
      }
    }
    stopMapTimer();
    drawBaseNotice();
    render()
  }
  map.on('load',ready);
  map.on('idle',ready);
  map.on('error',() => {
    if (vector !== map || vecState === 'failed') return;
    if (vecState === 'loading') vecState = 'issue';
    if (vecState === 'ready' && !map.isStyleLoaded()) {
      vecState = 'issue';
      waitForBase();
      render()
    }
  });
  map.on('webglcontextlost',() => {
    if (vector !== map) return;
    vecState = 'failed';
    stopMapTimer();
    drawBaseNotice();
    render()
  })
}


function base() {
  const el = $('streetBase');
  ctx.clearRect(0, 0, w, h);
  if (st.base !== 2 && typeof window !== 'undefined' && window.maplibregl && vecState !== 'failed') {
    const style = 'https://tiles.openfreemap.org/styles/' + (st.base ? 'liberty' : 'positron');
    try {
      if (!vector) {
        oldStyle = st.base;
        vecState = 'loading';
        vector = new maplibregl.Map({
          container: el,
          center: [fromX(X), fromY(Y)],
          zoom: z - 1,
          style,
          interactive: false,
          fadeDuration: 0,
          attributionControl: false,
          renderWorldCopies: false,
          trackResize: false,
          maxPitch: 0
        });
        observeMap(vector);
        waitForBase()
      } else if (oldStyle !== st.base) {
        suppressed = [];
        hideNames = false;
        oldStyle = st.base;
        vecState = 'loading';
        waitForBase();
        vector.setStyle(style, {
          diff: false
        })
      }
      updateBaseLabels()
      const key = [X, Y, z, w, h].join(',');
      if (oldPosition !== key) {
        if (oldPosition.split(',').slice(-2).join(',') !== [w, h].join(',')) vector.resize();
        oldPosition = key;
        vector.jumpTo({
          center: [fromX(X), fromY(Y)],
          zoom: z - 1
        })
      }
    } catch (e) {
      vecState = 'failed'
    }
  }
  drawBaseNotice();
  lastBad = st.base === 2 || vecState !== 'ready';
  if (el) el.style.visibility = lastBad ? 'hidden' : 'visible';
  if (lastBad) {
    ctx.fillStyle = '#e6f0f4';
    ctx.fillRect(0, 0, w, h);
    for (let polys of bounds) {
      ctx.beginPath();
      for (let line of polys) path(line);
      ctx.fillStyle = '#fafbf9';
      ctx.fill();
      ctx.strokeStyle = '#c3d1d8';
      ctx.lineWidth = 1;
      ctx.stroke()
    }
  }
  $('tilemsg').textContent = lastBad ? L('简图 · ', 'Outline · ') : '';
}

function lineDraw(a, c, l) {
  ctx.beginPath();
  path(a);
  ctx.strokeStyle = c;
  ctx.lineWidth = l;
  ctx.stroke()
}

function label(s, x, y, colour = '#335064', size = 12) {
  ctx.textAlign = 'center';
  ctx.font = '600 ' + size + 'px -apple-system,Arial,sans-serif';
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffffee';
  ctx.strokeText(s, x, y);
  ctx.fillStyle = colour;
  ctx.fillText(s, x, y)
}

function backLayers() {
  if (['places', 'parks'].includes(tab) && !lastBad) return;
  if (!st.choro && (st.lines || st.area >= 0 || lastBad)) bounds.forEach((poly, i) => {
    ctx.beginPath();
    for (let line of poly) path(line);
    if (st.area === i) {
      ctx.fillStyle = '#0e8c8810';
      ctx.fill();
      ctx.strokeStyle = '#047579';
      ctx.lineWidth = 2.5
    } else {
      ctx.lineWidth = .9;
      ctx.strokeStyle = '#67839786'
    }
    ctx.stroke();
    if ((lastBad || st.lines || st.choro) && z < 12.8) {
      let a = poly[0],
        x = 0,
        y = 0;
      for (let p of a) {
        x += p[0];
        y += p[1]
      }
      label(borough[i], ...screen(x / a.length, y / a.length), '#738594', 11)
    }
  })
  if (!['places', 'parks'].includes(tab) && (st.rail || lastBad))
    for (let a of T) lineDraw(a, st.rail ? '#305b8880' : '#94b0c677', st.rail ? 1.7 : 1)
}
const colours = [
  [255, 238, 170],
  [254, 201, 92],
  [247, 131, 48],
  [221, 59, 41],
  [156, 18, 52]
];

function hue(f) {
  let u = Math.max(0, Math.min(3.999, f * 4)),
    k = Math.floor(u);
  return colours[k].map((a, i) => Math.round(a + (u - k) * (colours[k + 1][i] - a)))
}
const gridDX = Math.cos(51.5 * R) * 111320 / 250,
  gridDY = 111257 / 250;
const cellID = p => [Math.trunc((p.x + .55) * gridDX), Math.trunc((p.y - 51.25) * gridDY)];

function mpsCount(i) {
  return M.metFull[i]?.slice(st.a - mpsMin, st.b - mpsMin + 1).reduce((x, y) => x + y, 0) ?? null
}
const palette = ['#c6e8f6', '#70b8df', '#387cbf', '#3b45a0', '#381268'],
  breaks = [.5, 1.5, 3, 5];

function density(i) {
  let n = mpsCount(i);
  return n === null ? null : n / M.denom[i][1] / (1 + st.b - st.a)
}

function areaColor(i) {
  let v = density(i);
  return v === null ? '#99a3ae' : palette[breaks.filter(k => v >= k).length]
}

function areaAt(x, y) {
  for (let [i, poly] of bounds.entries()) {
    let inside = false;
    for (let line of poly)
      for (let j = 0, t = line.length - 1; j < line.length; t = j++) {
        let [a, b] = line[j], [c, d] = line[t];
        if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) inside = !inside
      }
    if (inside) return i
  }
  return -1
}

function areaPaint() {
  let spots = [];
  for (let [i, poly] of bounds.entries()) {
    ctx.beginPath();
    for (let a of poly) path(a);
    ctx.fillStyle = areaColor(i);
    ctx.globalAlpha = st.opacity / 100;
    ctx.fill('evenodd');
    ctx.globalAlpha = 1;
    ctx.lineWidth = .9;
    ctx.strokeStyle = '#455b817d';
    ctx.stroke();
    if (z >= 9.7 && (z < 12.25 || lastBad)) {
      let pts = poly[0].map(p => screen(...p)),
        xs = pts.map(p => p[0]),
        ys = pts.map(p => p[1]),
        x = (Math.min(...xs) + Math.max(...xs)) / 2,
        y = (Math.min(...ys) + Math.max(...ys)) / 2;
      if (x < 5 || x > w - 5 || y < 10 || y > h - 5 || Math.max(...xs) - Math.min(...xs) < borough[i].length * 5.5 || areaAt(X + (
          x - w / 2) / S, Y + (y - h / 2) / S) !== i || spots.some(a => Math.abs(a.x - x) < 95 && Math.abs(a.y - y) < 19)) continue;
      label(borough[i], x, y, '#243e5d', 11);
      spots.push({
        x,
        y
      })
    }
  }
  if (st.area >= 0) {
    ctx.beginPath();
    for (let a of bounds[st.area]) path(a);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'white';
    ctx.stroke();
    ctx.lineWidth = 2.25;
    ctx.strokeStyle = '#162847';
    ctx.stroke()
  }
}
// Preserve the published time/category thresholds. Use a continuous, monotone tone curve.
function heatTone(k, scale) {
  return Math.asinh(4 * Math.min(1, k / scale)) / Math.asinh(4)
}

function heatAlpha(t) {
  return Math.sqrt(t) * (.88 + .12 * t)
}

function heat() {
  const ppm = S / 40075017 / Math.cos(51.5 * R),
    cell = 250 * ppm;
  if (dirty || !heatCache) {
    let bak = document.createElement('canvas');
    bak.width = Math.ceil(w);
    bak.height = Math.ceil(h);
    let cc = bak.getContext('2d'),
      bins = new Map(),
      isGrid = st.grid,
      sz = isGrid ? cell : Math.max(3, Math.min(16, cell * .3)),
      r = Math.max(9, Math.min(135, ppm * 185)),
      xx = X * S - w / 2,
      yy = Y * S - h / 2;
    for (let p of (activeFrame() ? frameData[frameIndex] : choices)) {
      if (isGrid) {
        let [i, j] = cellID(p), key = i * 1e5 + j, hit = bins.get(key);
        if (hit) {
          hit.k += p.k;
          continue
        }
        let [x0, y0] = screen(mx(i / gridDX - .55), my((j + 1) / gridDY + 51.25)), [x1, y1] = screen(mx((i + 1) / gridDX - .55), my(
          j / gridDY + 51.25));
        if (x1 < 0 || y1 < 0 || x0 > w || y0 > h) continue;
        bins.set(key, {
          a: (x0 + x1) / 2,
          b: (y0 + y1) / 2,
          dx: x1 - x0,
          dy: y1 - y0,
          k: p.k
        });
        continue
      }
      let i = Math.floor(p.X * S / sz),
        j = Math.floor(p.Y * S / sz),
        a = (i + .5) * sz - xx,
        b = (j + .5) * sz - yy;
      if (a < -r - sz || b < -r - sz || a > w + r + sz || b > h + r + sz) continue;
      let key = i * 1e7 + j,
        hit = bins.get(key);
      if (hit) hit.k += p.k;
      else bins.set(key, {
        a,
        b,
        k: p.k
      })
    }
    let q = [20, 50, 75, 80, 10, 20, 20, 25, 8, 60, 8, 20, 50, 30, 250][st.cat];
    q = Math.max(3, Math.round(q * (activeFrame() ? 1 : st.b - st.a + 1) / 12));
    if (isGrid) {
      for (let {
          a,
          b,
          k,
          dx,
          dy
        }
        of bins.values()) {
        let t = heatTone(k, q);
        cc.fillStyle = 'rgba(' + hue(t).join(',') + ',' + heatAlpha(t) + ')';
        cc.fillRect(a - dx / 2, b - dy / 2, Math.max(1, dx - .55), Math.max(1, dy - .55));
        if (sz > 38) {
          cc.textAlign = 'center';
          cc.fillStyle = t > .68 ? 'white' : '#102d43';
          cc.font = 'bold 12px Arial';
          cc.fillText(k, a, b + 4)
        }
      }
    } else {
      let fac = Math.max(2, Math.round(r / 10)),
        W = Math.ceil(w / fac),
        H = Math.ceil(h / fac),
        A = new Float32Array(W * H),
        rad = r / fac;
      for (let v of bins.values()) {
        let x = v.a / fac,
          y = v.b / fac;
        for (let i = Math.max(0, Math.floor(x - rad)); i <= Math.min(W - 1, x + rad); i++)
          for (let j = Math.max(0, Math.floor(y - rad)); j <= Math.min(H - 1, y + rad); j++) {
            let d = ((i + .5 - x) ** 2 + (j + .5 - y) ** 2) / rad ** 2;
            if (d <= 1) A[i + j * W] += v.k * (1 - d) ** 2
          }
      }
      q *= Math.max(1.5, 1.5 * (r / (185 * ppm)) ** 2);
      let tmp = document.createElement('canvas');
      tmp.width = W;
      tmp.height = H;
      let c = tmp.getContext('2d'),
        im = c.createImageData(W, H);
      for (let j = 0; j < A.length; j++) {
        if (!A[j]) continue;
        let v = heatTone(A[j], q),
          rgb = hue(v);
        im.data.set([...rgb, 255 * heatAlpha(v)], 4 * j)
      }
      c.putImageData(im, 0, 0);
      cc.imageSmoothingEnabled = true;
      cc.drawImage(tmp, 0, 0, w, h)
    }
    heatCache = bak;
    dirty = false;
    curRamp = q;
  }
  ctx.globalAlpha = st.opacity / 100;
  ctx.drawImage(heatCache, 0, 0);
  ctx.globalAlpha = 1
}

function paint() {
  raf = 0;
  if (!(w > 0 && h > 0) || !Number.isFinite(w + h)) return;
  S = 256 * 2 ** z;
  ctx.setTransform(dpi(), 0, 0, dpi(), 0, 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  base();
  backLayers();
  if (st.heat && st.opacity > 0 && !['routes', 'parks', 'places'].includes(tab) && !(tab === 'pick' && fromGyms())) {
    if (st.choro) areaPaint();
    else heat()
  };
  let mpp = 40075017 * Math.cos(fromY(Y) * R) / S;
  let d = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].filter(x => x / mpp < 95).at(-1) || 10;
  $('scale').style.width = d / mpp + 'px';
  $('scale').textContent = d < 1000 ? d + ' m' : d / 1000 + ' km';
  artLayer();
  drawRings();
  if (tab === 'routes')
    for (let j of [...plans.keys()].sort((a, b) => (a === active) - (b === active))) {
      for (let leg of plans[j].geo) {
        let on = j === active;
        if (leg.walk) ctx.setLineDash([5, 5]);
        lineDraw(leg.path, '#ffffffe5', on ? 7 : 5);
        lineDraw(leg.path, on ? (leg.walk ? '#096b60' : '#4436a4') : '#7880a7ba', on ? 4.5 : 2.7);
        ctx.setLineDash([])
      }
    }
  pins = [];
  let rect = [],
    hit = [],
    names = tab === 'routes' ? pair.filter(Boolean).map(p => p.n) : [];
  // Keep street-level pins out of the opening illustration on narrow screens.
  const showLocalPins = !compact() || tab!=='map' || st.area>=0 || !artwork || st.grid || z>=13.6;
  let markers = [];
  if (tab === 'places' || (tab === 'pick' && fromGyms())) {
    markers = (tab==='places'?visibleGyms():venues).slice();
    if (tab === 'pick' && draft[1 - editing]) {
      let pin = draft[1 - editing];
      markers = [pin, ...markers.filter(p => !same(p, pin))]
    }
  } else if (tab === 'parks') markers = visibleParks().slice();
  else if (tab === 'routes') markers = pair.filter(Boolean);
  else if (tab === 'detail' && marked) markers = [selected, marked];
  else if (!st.choro) {
    const gymLayer = tab === 'detail' && selected.kind === 'gym';
    const parkLayer = tab === 'detail' && selected.kind === 'park';
    const list = venues;
    if ((gymLayer || st.markers && showLocalPins) && !parkLayer) markers.push(...list);
    if ((parkLayer || st.parks && showLocalPins) && !gymLayer) markers.push(...parks);
    if (!gymLayer && !parkLayer && st.stations) markers.push(...P.filter(p => p.kind === 'station' && z >= ((tab==='map' && artwork && st.area<0) ? Math.max(13.8,atlasZoom()+.33) : 12.65)));
    const first = focus ? selected : tab === 'pick' && draft ? draft[1 - editing] : null;
    if (first) markers = [first, ...markers.filter(p => !same(p, first))]
  }
  if (lens) {markers=[];drawLens()}
  const directory = tab==='places'||tab==='parks', badgeSize=compact()?14:17;
  const directoryGroup = directory || tab==='pick'&&fromGyms();
  const separatePins=directory && markers.length<=8;
  const richPin = p=>directory || (tab==='detail' && !marked && selected===p && ['gym','park'].includes(p.kind));
  for (let p of markers) {
    let [x, y] = screen(mx(p.x), my(p.y)), sel = p === selected && focus, gym = p.kind === 'gym', impt = names.includes(p.n), r =
      p === marked || sel ? 14 : p.kind === 'park' ? (tab === 'parks' || z >= 13 ? 10 : z < 11 ? 6 : 7) : gym ? (z < 11.5 ? 8 :
      11) : impt ? 8 : 6;
    if(richPin(p))r=directory?badgeSize:18;
    if (inkBoxes.some(o=>x>=o.left-9 && x<=o.right+9 && y>=o.top-9 && y<=o.bottom+13 || Math.hypot(x-o.x,y-o.y)<20))continue;
    if(!sel && !impt && !marked && tab==='map' && ((!compact() && (x<2*atlasOffset()+12 || x>w-252 && y>h-150 || x>w-76 && y<270)) || (compact() && x>w-48 && y<163))) continue;
    if (['map', 'pick'].includes(tab) && gym && !sel && p !== marked && z < 13) {
      let sep = (wide() ? 124 : 92) * Math.min(1.35, Math.max(.7, 13 - z));
      if (pins.some(o => o.p.kind === 'gym' && Math.hypot(o.x - x, o.y - y) < sep)) continue
    }
    if (['map', 'pick'].includes(tab) && p.kind === 'park' && !sel && p !== marked && z < 13) {
      let sep = (wide() ? 107 : 86) * Math.min(1.45, Math.max(.76, 12.3 - z + .95));
      if (pins.some(a => Math.hypot(a.x - x, a.y - y) < (a.p.kind === 'park' ? sep : 30))) continue
    }
    if (x < -35 || x > w + 35 || y < -35 || y > h + 35) continue;
    if (directoryGroup && !separatePins && z < 16) {
      let joined = pins.find(o => !(draft && tab === 'pick' && same(draft[1 - editing], o.p)) && Math.hypot(o.x - x, o.y - y) < (
        directory?2*badgeSize+6:wide() ? 24 : 26));
      if (joined) {
        (joined.group ??= [joined.p]).push(p);
        joined.r = directory?badgeSize:13;
        continue
      }
    }
    if (!directoryGroup && p !== marked && !sel && !impt && hit.some(pt => Math.hypot(pt.x - x,
        pt.y - y) < r + pt.r + (gym ? -2 : 2))) continue;
    let entry = {
      x,
      y,
      p,
      r
    };
    pins.push(entry);
    hit.push(entry)
  }
  if (separatePins) spreadPins(pins,badgeSize);
  {
    for (let {
        x,
        y,
        p,
        r,
        group
      }
      of pins) {
      if (group) continue;
      let sel = focus && (p === selected || p === marked),
        gym = p.kind === 'gym',
        park = p.kind === 'park',
        impt = names.includes(p.n);
      if(!sel && (inkBoxes.length && z < atlasZoom()+.58 || (tab==='detail' && z < (compact()?14.6:15))))continue;
      if (!(sel || impt || (gym && (tab === 'places' || z >= 12.85)) || (park && (tab === 'parks' && (royalOnly || z >= 10) || z > 13.1)) || z >=
          14.1 || lastBad && z >= 13.15 && p.kind === 'station')) continue;
      let size = sel ? 14 : park || gym ? 12 : 11;
      ctx.font = '600 ' + size + 'px -apple-system,Arial,sans-serif';
      let mapname = kindName(p);
      if(park&&tab==='parks'&&lang==='zh')mapname=p.alias?.[0]||mapname;
      if (gym && !sel && tab === 'places') mapname = mapname.replace('Climbing District ', '').replace('City Bouldering ',
        'City · ').replace(' Climbing Centre', '').replace(' Climbing Wall', '');
      if (sel && marked && w < 540 && gym) mapname = mapname.replace(/^City Bouldering /, '').replace(/^Climbing District /, '');
      if (sel && marked && w < 540 && p.kind === 'station') mapname = mapname.split(' · ')[0];
      if (mapname.length > 33) mapname = mapname.slice(0, 31) + '…';
      let tw = ctx.measureText(mapname).width + 9,
        tx = Math.min(w - tw / 2 - 5, Math.max(5 + tw / 2, x));
      let tries = [
        [tx, y - r - 7],
        [tx, y + r + 18],
        [x + r + tw / 2 + 3, y + 4],
        [x - r - tw / 2 - 3, y + 4]
      ];
      for (let [px, py] of tries) {
        if (px < tw / 2 + 1 || px > w - tw / 2 - 1 || py < 17 || py > h - 16 || py < 210 && px + tw / 2 > w - 52) continue;
        if(!compact() && (px-tw/2 < atlasOffset()*2+7 || py>h-150 && px+tw/2>w-248))continue;
        if(inkBoxes.some(o=> px+tw/2>o.left-6 && px-tw/2<o.right+6 && py>o.top-10 && py<o.bottom+15))continue;
        if (rect.some(a => Math.abs(a.x - px) < (a.w + tw) / 2 && Math.abs(a.y - py) < 17)) continue;
        if (hit.some(a => Math.abs(a.x - px) < tw / 2 + a.r + 1 && Math.abs(a.y - py + 4) < a.r + 9)) continue;
        if (py > h - (directory?80:wide() ? 152 : 114) && px - tw / 2 < (wide() ? 268 : 211)) continue;
        rect.push({
          x: px,
          y: py,
          w: tw
        });
        label(mapname, px, py, sel ? '#123849' : park ? '#135543' : gym ? '#743812' : '#244860', size);
        break
      }
    }
  }
  for (let {
      x,
      y,
      p,
      r,
      group
    }
    of [...pins].reverse()) {
    let ab = tab === 'detail' && marked ? (same(p, marked) ? 'A' : 'B') : tab === 'pick' && draft && draft[1 - editing] && same(p,
      draft[1 - editing]) ? (editing ? 'A' : 'B') : '';
    if (!ab && richPin(p)) {
      const active=directory && directoryFocus && (group||[p]).includes(directoryFocus);
      identityPin(active?directoryFocus:p,x,y,r,group,active);
      continue
    }
    if (group || ab) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, ab ? 14 : 13, 0, Math.PI * 2);
      ctx.fillStyle = ab ? (ab === 'A' ? '#534296' : '#086966') : '#b84b16';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 13px -apple-system,Arial,sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ab || String(group.length), x, y + 1);
      ctx.restore();
      continue
    }

    let gym = p.kind === 'gym',
      sel = focus && p === selected;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = p.kind === 'park' ? '#176447' : gym ? '#d76126' : p.kind === 'station' ? '#245383' : '#0b7873';
    ctx.shadowColor = '#15334d44';
    ctx.shadowBlur = 5;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 1.8;
    if (p.kind === 'park') {
      let k = r * .59;
      ctx.moveTo(x, y + k);
      ctx.lineTo(x, y + k * .38);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, y - k);
      ctx.lineTo(x + k * .83, y + k * .4);
      ctx.lineTo(x - k * .83, y + k * .4);
      ctx.closePath();
      ctx.fillStyle = '#fff';
      ctx.fill()
    } else if (gym) {
      ctx.moveTo(x - r * .55, y + 3);
      ctx.lineTo(x - 1, y - 5);
      ctx.lineTo(x + r * .5, y + 3);
      ctx.lineTo(x - r * .55, y + 3);
      ctx.stroke()
    } else if (p.kind === 'station') {
      ctx.arc(x, y, r * .43, 0, 7);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - r * .7, y);
      ctx.lineTo(x + r * .7, y);
      ctx.stroke()
    } else {
      ctx.arc(x, y, r * .34, 0, 7);
      ctx.fillStyle = 'white';
      ctx.fill()
    }
  }
  let keys = '<div class="keys">' + (st.markers ? '<span><i class="symbolkey"></i>' + L('攀岩馆', 'Gyms') + '</span>' : '') + (st
    .parks ? '<span><i class="plant"></i>' + L('公园', 'Parks') + '</span>' : '') + (st.stations && z >= ((tab==='map' && artwork && st.area<0) ? Math.max(13.8,atlasZoom()+.33) : 12.65) ?
    '<span><i class="symbolkey s"></i>' + L('车站', 'Stations') + '</span>' : '') + '</div>';
  if (!showLocalPins || tab === 'detail' && marked) keys = '';
  else if (tab === 'detail' && ['gym', 'park'].includes(selected.kind)) keys = '';
  let lg = st.heat && st.opacity > 0 ? '<div class="row space"><b>' + metric() + '</b><small>' + (st.grid ? L('250 米网格',
      '250 m grid') : L('记录密度', 'Density')) + '</small></div><div class="ramp"></div><div class="row space muted"><span>' + L('少',
      'Low') + '</span><span>' + (w < 380 ? rangeLabel().replaceAll(' – ', '–').replace(/20([0-9]{2})\./g, '$1.').replace(
      /20([0-9]{2})-/g, '$1-') : rangeLabel()) + '</span><span>' + (st.grid ? '≥ ' + curRamp : L('多', 'High')) + '</span></div>' +
    keys : '<b>' + L('伦敦街道', 'London') + '</b>' + keys;
  if (st.choro && st.opacity > 0) lg = '<b>' + L('个人财物抢劫', 'Personal robbery') + '</b><div class="muted">' + L('每平方公里 · 月均起数',
      'Monthly reports per km²') + '</div><div class="swatch">' + palette.map(c => '<i style="background:' + c + '"></i>').join(
    '') +
    '</div><div class="ticks"><span>0</span><span>0.5</span><span>1.5</span><span>3</span><span>5</span><span>5+</span></div><div class="muted">' +
    L('灰色 · 暂无数据', 'Grey · no data') + '</div>';
  if (directoryGroup) {
    const isPark=tab==='parks';
    const n=isPark?visibleParks().length:tab==='places'?visibleGyms().length:venues.length;
    lg='<b>'+ (isPark ? L('公园与花园','Parks & gardens') : L('攀岩馆','Climbing gyms'))+' · '+n+'</b>'+
      (pins.some(t=>t.group)?'<div class="muted">'+L('点数字展开相邻地点','Tap a number to zoom in')+'</div>':'');
    if(directoryFocus && directory)lg='<b>'+esc(directoryFocus.n)+'</b><div class="muted">'+esc(directoryFocus.area||directoryFocus.addr)+'</div>'
  }
  if (tab === 'routes') lg = '<b>' + modeName() + '</b><div class="muted">' + (!
    plans.length ? (readyPair() ? L('已标出起终点', 'Start & end shown') : L('搜索或点地图选点', 'Search or tap the map')) : (mode ===
      'transit' ? L('紫色乘车 · 绿虚线步行', 'Purple transit · dashed walk') : L('绿虚线为所选路线', 'Dashed green path')) + (
      plans.length > 1 ? L(' · 灰色备选', ' · grey alternatives') : '')) + '</div>';
  if (activeFrame()) {
    const when = mon(st.a + frameIndex);
    lg = '<b>' + metric() + ' · ' + when + '</b>' +
      (st.heat && st.opacity > 0 ? '<div class="ramp"></div><div class="row space muted"><span>' + L('少','Low') +
      '</span><span>' + (st.grid ? '≥ ' + curRamp : L('多','High')) + '</span></div>' :
        '<div class="muted">' + L('案件图层已隐藏','Report layer hidden') + '</div>')
  }
  if ($('legend').innerHTML !== lg) $('legend').innerHTML = lg;
}

function zoomAt(x, y, dz) {
  stopFlight();
  let a = 256 * 2 ** z;
  z = Math.max(8.4, Math.min(18.7, z + dz));
  let b = 256 * 2 ** z;
  X += (x - w / 2) * (1 / a - 1 / b);
  Y += (y - h / 2) * (1 / a - 1 / b);
  dirty = true;
  render()
}

function pos(e) {
  let r = cv.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top]
}
let pointers = new Map(),
  moved = false,
  startPos;
cv.onpointerdown = e => {
  if (e.button !== 0) return;
  if(editEnd<0 && $('results').childElementCount){
    const typing=!!$('q').value.trim();
    dismissSearch();$('q').blur();
    if(typing)return
  }
  stopFlight();
  hoverArt(null);
  cv.setPointerCapture(e.pointerId);
  if (!pointers.size && st.circles && tab === 'detail') {
    const handle = ringGrip(pos(e));
    if (handle) {
      ringDrag = {...handle, id:e.pointerId};
      return
    }
  }
  if (ringDrag) return;
  pointers.set(e.pointerId, pos(e));
  startPos = pos(e);
  moved = pointers.size > 1
};
cv.onpointermove = e => {
  let q = pos(e),
    p = pointers.get(e.pointerId);
  if (ringDrag?.id === e.pointerId) {
    setRadius(Math.hypot(q[0]-ringDrag.cx,q[1]-ringDrag.cy)/ringDrag.ppm);
    return
  }
  if (!p) {
    hoverArt(e.pointerType==='touch'?null:inkHit(...q));
    if(tab==='places'||tab==='parks') directoryHover(pins.find(t=>!t.group&&Math.hypot(q[0]-t.x,q[1]-t.y)<t.r+3)?.p||null);
    cv.style.cursor = hotInk!==null ? 'pointer' : ringGrip(q) ? 'ew-resize' : st.choro || pins.some(t => Math.hypot(q[0] - t.x, q[1] - t.y) < t.r + 5) ? 'pointer' : 'grab';
    return
  }
  if (Math.hypot(q[0] - startPos[0], q[1] - startPos[1]) > (e.pointerType==='touch'?7:4)) moved = true;
  pointers.set(e.pointerId, q);
  if (pointers.size === 2) {
    // Keep both the scale and the map point between the fingers in sync.
    const [a,b]=pointers.values(), other=a===q?b:a;
    const before=Math.hypot(p[0]-other[0],p[1]-other[1]);
    const after=Math.hypot(q[0]-other[0],q[1]-other[1]);
    X -= (q[0]-p[0])/(512*2**z);
    Y -= (q[1]-p[1])/(512*2**z);
    zoomAt((a[0]+b[0])/2,(a[1]+b[1])/2,before>1 && after>1 ? Math.log2(after/before) : 0);
    X=Math.min(mx(.4),Math.max(mx(-.58),X));
    Y=Math.max(my(51.77),Math.min(my(51.2),Y))
  } else if (moved) {
    X -= (q[0] - p[0]) / (256 * 2 ** z);
    Y -= (q[1] - p[1]) / (256 * 2 ** z);
    X = Math.min(mx(.4), Math.max(mx(-.58), X));
    Y = Math.max(my(51.77), Math.min(my(51.2), Y));
    dirty = true;
    render()
  }
};
cv.onpointercancel = e => {
  if (ringDrag?.id === e.pointerId) ringDrag = null;
  moved = true;
  pointers.delete(e.pointerId)
};
cv.onlostpointercapture = e => { if (ringDrag?.id === e.pointerId) ringDrag = null };
// The next sheet can move under a finger before Chrome dispatches its
// compatibility mouse click. This surface already handles taps on pointerup.
cv.addEventListener('touchend',e=>{if(e.cancelable)e.preventDefault()},{passive:false});
cv.onpointerup = e => {
  if (ringDrag?.id === e.pointerId) { ringDrag = null; return }
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (moved || pointers.size) return;
  let [x, y] = pos(e), p = pins.filter(t => Math.hypot(t.x - x, t.y - y) < t.r + 7 || (t.group && Math.hypot(t.x+t.r*.73-x,t.y-t.r*.78-y)<11)).sort((a, b) => Math.hypot(a.x - x, a.y - y) -
    Math.hypot(b.x - x, b.y - y))[0];
  if (lens) {
    X+=(x-w/2-atlasOffset())/S;Y+=(y-h/2)/S;
    dirty=true;render();return
  }
  const art=inkHit(x,y);
  if(art!==null) return flyArt(art);
  if (p?.group) {
    directoryHover(null);
    let coords = p.group.map(q => [mx(q.x), my(q.y)]);
    let old = z;
    fit(coords, wide() ? 85 : 54);
    z = Math.min(17, Math.max(old + 1.1, z));
    return
  }
  if (st.choro) {
    st.area = areaAt(X + (x - w / 2) / S, Y + (y - h / 2) / S);
    focus = false;
    togglePanel(false);
    sidebar();
    return
  }
  if (editEnd < 0) dismissSearch();
  if (tab === 'detail' && marked && p) {
    const which = same(p.p,marked) ? 0 : 1;
    if (compact()) snap(1);
    $('content').querySelector('[data-a="replace'+which+'"]')?.focus();
    return
  }
  if (p) selectPlace(p.p);
  else {
    selectPlace({
      x: fromX(X + (x - w / 2) / S),
      y: fromY(Y + (y - h / 2) / S),
      n: '选定位置',
      kind: 'point'
    }, true)
  }
};
cv.addEventListener('wheel', e => {
  e.preventDefault();
  zoomAt(...pos(e), Math.min(.8, Math.max(-.8, -e.deltaY * (e.deltaMode ? .16 : .004))))
}, {
  passive: false
});
cv.onkeydown = e => {
  let a = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1]
  } [e.key];
  if (a) {
    e.preventDefault();
    X += a[0] * 95 / S;
    Y += a[1] * 95 / S;
    dirty = true;
    render()
  }
  if (['+', '=', '-'].includes(e.key)) zoomAt(w / 2 + atlasOffset(), h / 2, e.key === '-' ? -1 : 1)
};
$('zin').onclick = () => zoomAt(w / 2 + atlasOffset(), h / 2, 1);
$('zout').onclick = () => zoomAt(w / 2 + atlasOffset(), h / 2, -1);
$('center').onclick = () => {
  if (lens) { leaveLens(); openLens(); return }
  if (tab === 'routes') frameRoutes();
  else if (tab === 'places' || tab === 'parks') frameDirectory();
  else if (st.choro) fit(st.area < 0 ? bounds.flat(2) : bounds[st.area].flat(), 40);
  else if (marked && focus && !same(marked, selected)) framePair();
  else if (focus) focusPoint(selected);
  else city()
};
$('home').onclick = () => {
  st.area = -1;
  focus = false;
  recalc();
  fit(bounds.flat(2), 33);
  setTab('map')
};

function options(arr, val, indices = false) {
  return arr.map((n, i) => '<option value="' + (indices ? i : esc(n)) + '" ' + ((indices ? i : n) === val ? 'selected' : '') + '>' +
    esc(n) + '</option>').join('')
}
const btn = (label, act, cls = '') => '<button class="' + cls + '" data-a="' + esc(act) + '">' + label + '</button>',
  checks = (k, t) => '<label class="chk"><input type="checkbox" data-layer="' + k + '" ' + (st[k] ? 'checked' : '') + '>' + t +
  '</label>';
const totalMPS = () => M.metFull.reduce((n, v, i) => n + (mpsCount(i) || 0), 0);
const nearest = (p, q) => dist(q, p) >= 1000 ? (dist(q, p) / 1000).toFixed(1) + ' km' : Math.round(dist(q, p)) + ' m';
const picked = p => esc(ptName(p));

// Panels
function regionPicker() {
  return '<select id="area" aria-label="' + L('行政区', 'Borough') + '"><option value="-1">' + (st.choro ? L('全部 32 区',
    'All 32 boroughs') : L('全伦敦', 'All London')) + '</option>' + borough.map((n, i) => [n, i]).sort().filter(([n, i]) => !st
    .choro || M.metFull[i] || st.area === i).map(([n, i]) => '<option value="' + i + '" ' + (i === st.area ? 'selected' : '') +
    '>' + n + '</option>').join('') + '</select>'
}

function parkList() {
  let ref = parkOrigin || {
      x: fromX(X + atlasOffset()/(256*2**z)),
      y: fromY(Y)
    },
    arr = visibleParks().map(p => [p, parks.indexOf(p), dist(p, ref)]).sort((a, b) => parkSort === 'az' ? a[0].n.localeCompare(b[0].n) : a[2] - b[2]);
  return '<section><div class="topline"><h2>' + L('公园', 'Parks') + ' <small>' + arr.length + '</small></h2>' + btn(L('查看全图',
      'Show all'), 'parkfit', 'subtle') + '</div><div class="parkOptions"><button class="royals" data-a="royalParks" aria-pressed="'+royalOnly+'">'+
      icon('<path d="m3 7 5 4 4-7 4 7 5-4-2 10H5ZM5 20h14"/>',17)+L('皇家公园','Royal Parks')+'</button><div class="seg">' + btn(L('按距离', 'Distance'), 'parknear', parkSort === 'near' ?
      'chosen' : '') + btn(L('按名称', 'A–Z'), 'parkaz', parkSort === 'az' ? 'chosen' : '') + '</div></div><div class="hint">' + (
      parkSort === 'near' ? L('直线距离 · 从 ', 'Straight line from ') + (ref.n ? picked(ref) : L('所选地图中心', 'selected map centre')) : ''
      ) + '</div>' + arr.map(([p, i]) => btn(emblem(p)+'<div class="grow"><strong>' + esc(p.n) + '</strong><small>' +
      esc(lang==='zh'&&p.alias?.length ? p.alias[0]+' · '+p.addr.split(' · ')[0] : p.addr.split(' · ')[0]) + '</small></div><span class="dist muted">' + (parkSort === 'near' ? nearest(p, ref) : '›') +
      '</span>', 'parkid' + i, 'pkrow')).join('') + '</section>'
}

function changeCat(i) {
  let prior = st.choro;
  st.choro = i === 15;
  st.cat = st.choro ? 0 : i;
  st.heat = true;
  if (st.choro) {
    focus = false;
    clearPair();
    priorView = null;
    if (st.area < 0 && !prior) fit(bounds.flat(2), wide() ? 48 : 26)
  }
  if (alignPeriod(prior)) toast((st.choro ? L('分区数据', 'Borough data') : dataTag()) + ' · ' + range());
  refresh()
}

function street() {
  if (!st.choro) return;
  st.choro = false;
  st.cat = 0;
  alignPeriod(true);
  recalc()
}

let moreMaps = false;
function mapPanel() {
  let ch = st.choro,
    title = ch ? L('个人财物抢劫', 'Personal robbery') : metric(),
    scope = ch && st.area < 0 ? L('32 区合计', '32 boroughs') : st.area<0 ? L('全伦敦','London') : areaText();
  const v = ch ? (st.area < 0 ? totalMPS() : mpsCount(st.area)) : total,
    prev = v === null ? null : priorTotal();
  let den = st.area < 0 ? M.denom.reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]) : M.denom[st.area];
  let s = '<section class="first"><div class="hero">' + (ch || st.area>=0 ? '' : '<div class="capitalPrint">'+busPrint()+'</div>') +
    '<div class="row space scopeTop"><h3>' + esc(scope) +
    '</h3>' + btn(L('重置', 'Reset'), 'reset', 'subtle') + '</div><div class="row space summaryLine"><div>' +
    (v === null ? '<strong>' + L('暂无分区数据', 'No borough data') + '</strong>' :
    '<span class="num" id="summaryCount">' + fmt(v) + '</span><span class="amount">' + esc(title) +
    (st.cat === 14 && !ch ? '' : L('记录',' reports')) + '</span>') +
    '</div><span id="summaryTrend">' + trend(v, prev) + '</span><span id="frameTag" hidden></span></div>' +
    (v === null ? '' : columnChart(monthSeries()));
  if (ch) s += '<p>' + (st.area >= 0 && v !== null ? L('每平方公里月均 ', 'Monthly average per km² · ') + '<b>' + density(st.area).toFixed(
    2) + '</b>' : L('颜色越深，每平方公里月均案件越多。', 'Darker areas have more reports per km² per month.')) + '</p>';
  else s += damageNote() + '<div class="homecompare">' + compareButton() + (st.area<0 ?
    btn(icon(platesIcon,17)+'<span>'+L('地标漫游','Tours')+'</span><small>'+folio.length+'</small>','browseFolio','browseBook'):'') + '</div>';
  s += '</div><label for="category" class="label">' + L('查看类别', 'Category') + '</label>' + categoryPicker();
  if (ch) s += '<div class="hint">' + L('以暴力或威胁夺取个人财物。点选行政区查看数字。',
    'Taking personal property by force or threat. Select a borough for counts.') + '</div>';
  s += periodControls() + '<label for="area" class="label">' + L('区域', 'Borough') + '</label>' + regionPicker() + (ch && st.area >=
    0 && v !== null ? btn(L('查看选区', 'View wards'), 'wards', 'subtle') : '') + '</section>';
  s += '<details class="toolsFold" id="mapTools" '+(moreMaps || st.cat===14 ? 'open':'')+'><summary>' +
    icon('<path d="M3 6h6m4 0h8M3 12h11m4 0h3M3 18h3m4 0h11"/><circle cx="11" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',17) +
    '<span>'+L('图层与详细统计','Layers and statistics')+'</span></summary><section class="layersbox"><div class="row space"><h3 style="margin:0">' + L('地图显示', 'Map layers') + '</h3>' + (ch ? '' :
    checks('heat', L('案件分布', 'Reports'))) + '</div>';
  if (!ch) s += '<div class="markerbar">' + checks('markers', L('攀岩馆', 'Gyms')) + checks('parks', L('公园', 'Parks')) + checks(
    'stations', L('交通站点', 'Stations')) + '</div><small class="pinZoomHint">'+L('放大地图可查看附近的地点标记。','Zoom in to see nearby place markers.')+'</small>';
  if (st.heat) s += '<div class="opacityline"><label for="opacity">' + L('不透明度', 'Opacity') +
    '</label><div class="slider"><input id="opacity" type="range" min="0" max="100" step="1" aria-valuetext="' + st.opacity +
    '%" value="' + st.opacity + '"><span aria-hidden="true" class="rangebar" style="--pct:' + st.opacity +
    '%"></span></div><output id="pct" for="opacity">' + st.opacity + '%</output></div>';
  s += '</section><section class="quiet">';
  if (!ch) s += '<details id="settings" ' + (settingsOpen ? 'open' : '') + '><summary>' + L('图层样式', 'Layer settings') +
    '</summary><div class="seg">' + btn(L('热力图', 'Heatmap'), 'heat', !st.grid ? 'chosen' : '') + btn(L('250 米网格', '250 m grid'),
      'grid', st.grid ? 'chosen' : '') + '</div><div class="layers">' + checks('lines', L('行政区界', 'Boroughs')) + checks('rail', L(
      '轨道线', 'Rail lines')) + checks('circles', L('周边范围', 'Radius rings')) + '</div></details>';
  if (!ch) s += '<details ' + (st.cat === 14 ? 'open' : '') + '><summary>' + L('犯罪构成', 'Crime breakdown') + '</summary>' +
    composition() + '</details>';
  if (v !== null) {
    let m = monthSeries();
    s += '<details><summary>' + L('每月记录与密度', 'Monthly counts & density') + '</summary><b>' + esc(scope) + ' · ' + title + '</b>' + (
        prev === null ? '' : '<p>' + prevSpan() + ' · ' + fmt(prev) + L(' 起', ' reports') + '</p>') + (!ch ? '<p>' + (total / den[
        0] * 1000).toFixed(2) + L(' 起 / 千名居民', ' per 1,000 residents') + ' · ' + (total / den[1]).toFixed(1) + L(' 起 / km²',
        ' per km²') + '</p>' : '') + '<table>' + m.map((n, j) => '<tr><td>' + mon(st.a + j) + '</td><td>' + fmt(n) + '</td></tr>')
      .reverse().join('') + '</table></details>'
  }
  return s + '</section></details>'
}

function usePreviewMonth() {
  if (!activeFrame()) return;
  st.a = st.b = st.a + frameIndex;
  st.followLatest = false;
  recalc()
}
function selectPlace(p, fly = true, chapter = null, fromSaved = false) {
  stopFlight();leaveLens();
  if (tab === 'routes' && (editEnd >= 0 || !readyPair())) {
    let j = editEnd >= 0 ? editEnd : pair[0] ? 1 : 0;
    dismissSearch();
    return routeTo(j, p)
  }
  if (!coverage(p).inside) {
    toast(L('这里超出大伦敦数据范围，请另选地点。', 'Outside Greater London coverage. Choose a place in London.'));
    return
  }
  if (draft) return acceptPoint(p);
  if(p.kind==='point')$('q').value='';
  else $('q').value=p.n;
  usePreviewMonth();
  if (marked) {
    clearPair();
    detailsReturn = 'map';
    priorView = null
  }
  if (tab !== 'detail') {
    detailsReturn = tab;
    priorView = viewState();
    priorView.choro = st.choro;
    priorView.followLatest = st.followLatest;
    priorView.a = st.a;
    priorView.b = st.b;
  }
  let ch = st.choro;
  street();
  cancelRequest();
  mixRadius = 0;
  savedBrowse=fromSaved;
  selected = toKnown(p);
  journey=chapter;
  focus = true;
  if (st.area !== -1) {
    st.area = -1;
    recalc()
  }
  if (ch) toast(L('周边采用街道抢劫记录 · ', 'Street robbery reports · ') + range());
  setTab('detail');
  if (fly) focusPoint(selected)
}

function focusPoint(p) {
  let mw = w,
    mh = h;
  if (typeof window !== 'undefined') {
    let r = $('map').getBoundingClientRect();
    mw = r.width;
    mh = r.height
  }
  const room=journeyForPlace() && $('mapNotice').hidden && mh>155 ? (compact()?44:95):0;
  const usable = Math.max(133, Math.min(mw - 2 * atlasOffset() - (compact() ? 80 : 100), mh - 85 - room));
  center(p, Math.max(12.2, Math.min(15.6, Math.log2(usable * 40075017 * Math.cos(p.y * R) / (2100 * 256)))),
    (compact() ? 13 : 16) - room*.37)
}

function setTab(t) {
  if(t!=='detail')journey=null;
  stopFlight();leaveLens(false);
  if (t === 'map' && draft) {
    openPicker();
    return
  }
  if (t === 'routes' && tab !== 'routes' && focus && !marked) return openTo(selected);
  if (t !== 'detail' && (!draft || t === 'routes')) clearPair();
  if (t !== 'map') street();
  if (t === 'parks' || t === 'places') {
    if (st.area !== -1) {
      st.area = -1;
      recalc()
    }
    if (t === 'parks' && tab !== 'parks') parkOrigin = focus ? selected : {
      x: fromX(X + atlasOffset()/(256*2**z)),
      y: fromY(Y)
    };
    focus = false;
    tab = t;
    togglePanel(false);
    frameDirectory();
    sidebar();
    return
  }
  if (t === 'map' && tab !== 'map') {
    $('q').value='';
    focus = false;
    priorView = null
  }
  tab = t;
  togglePanel(false);
  if (t === 'detail') focus = true;
  if (t === 'routes') return showRoute()
  sidebar();
  render()
}

function backPlace() {
  journey=null;
  let v = priorView;
  priorView = null;

  if (v?.choro) {
    st.choro = true;
    st.followLatest = v.followLatest;
    st.cat = 0;
    st.a = v.a;
    st.b = v.b;
    marked = null
  }
  restoreView(v);
}

function detailsPanel() {
  if (marked) return resultPanel();
  let p = selected,
    v = countAt(p),
    idx = st.cat,
    park = p.kind === 'park',
    prior = canCompare();
  const address = p.kind==='station' ? L('车站周边','Station area')+(p.addr?' · '+p.addr:'') :
    p.kind==='point' && p.n==='GPS' ? (p.accuracy ? L('定位精度约 '+p.accuracy+' 米','Location accuracy about '+p.accuracy+' m') : L('已保存的定位点','Saved location pin')) :
    p.kind==='area'||p.kind==='postcode' ? labelType(p.kind) : p.addr || labelType(p.kind) + ' · ' + p.y.toFixed(5) + ' , ' + p.x.toFixed(5);
  let s = '<section class="detailtitle"><div class="topline">' + btn('‹ ' + ({
      places: L('攀岩馆', 'Gyms'),
      parks: L('公园', 'Parks'),
      map: L('地图', 'Map'),
      routes: L('路线', 'Routes')
    } [detailsReturn] || L('地图', 'Map')), 'back', 'subtle') + (journeyForPlace()?btn(L('换一组','All tours'),'browseFolio','allTours'):'') + starButton(p) + '</div>' + savedControls(p) +
    (placeEdition(p) || directoryHeading(p,address) || '<h2>' + esc(kindName(p)) + '</h2><p class="muted">' + esc(address) + '</p>') + '</section>';
  const note = radiusNote(p);
  if (note) s += '<div class="basis">' + note + '</div>';
  s += '<section class="around"><div class="row space"><strong>' + (journeyForPlace()?'<span class="tourLabel">'+L('周边记录','Nearby reports')+'</span><span id="tourReadout"></span>':'<span class="fullNearby">'+L('周边记录','Nearby reports')+'</span><span id="nearRead"></span>') + '</strong><small>' + rangeLabel() +
    '</small></div>' + categoryPicker(false);
  s += '<p class="scopeCaption">'+areaCaption(p)+'</p><p class="riskNote">'+L('人流和报案情况会影响记录数，不能据此判断个人风险。','Footfall and reporting affect counts. They cannot predict personal risk.')+'</p>';
  s += damageNote() + radiusView();
  s += '<div class="row space compareline">' + compareButton('mark') + checks('circles', L('显示范围', 'Show rings')) +
    '</div><details class="benchmarks"><summary>' + L('500 米和 1 公里对照','500 m and 1 km comparison') + '</summary><div class="metrics">' + v.map((x, j) => '<div><small>' + L(['500 米内', '1 公里内'][j], ['Within 500 m', 'Within 1 km'][j]) +
      (j ? '<span class="included">' + L('含 500 米','incl. 500 m') + '</span>' : '') + '</small><div class="num">' + fmt(x[idx]) + L('<span class="amount">起</span>', '') + '</div>' + trend(x[idx], prior ? countAt(
        p, true)[j][idx] : null) + '</div>').join('') + '</div></details></section>';
  s += '<section class="travelshort"><div class="follow">' + btn(L('从这里出发', 'Start here'), 'origin', 'secondary') + btn(L('去这里',
    'Directions here'), 'plan', 'primary') + '</div></section>';
  s += '<section id="mixsection">' + composition(p) + '</section><section class="detailperiod">' + periodControls() + '</section>';
  s += '<section class="quiet"><details id="years"><summary>' + L('过去三年 · ', 'Three years · ') + metric() +
    '</summary><div id="yearRows"></div></details>';
  if (prior) s += '<details><summary>' + L('查看去年同期', 'Same period last year') + '</summary><small>' + prevSpan() +
    '</small><table><tr><th>' + L('类别', 'Category') + '</th><th>500 m</th><th>1 km</th></tr><tr><td>' + metric() + '</td>' +
    countAt(p, true).map(x => '<td>' + fmt(x[idx]) + '</td>').join('') + '</tr></table></details>';
  s += '<details><summary>' + L('全部类别', 'All categories') + '</summary><table><tr><th>' + L('类别', 'Category') +
    '</th><th>500 m</th><th>1 km</th></tr>' + labels.map((l, j) => '<tr class="' + (idx === j ? 'em' : '') + '"><td>' + btn(l,
      'cat' + j, 'subtle') + '</td><td>' + fmt(v[0][j]) + '</td><td>' + fmt(v[1][j]) + '</td></tr>').join('') +
    '</table></details>';
  s += '<div class="links">' + (p.url ? link(p.url, L('场馆官网', 'Gym website')) : '') + (p.src ? link(p.src, L('坐标来源',
    'Map reference')) : '') + link('https://www.google.com/maps/search/?api=1&query=' + p.y + ',' + p.x, L('打开位置',
    'Open in Google Maps')) + '</div>';
  return s + '</section>'
}

function gymsPanel() {
  let arr = gymAZ();
  let s = '<section class="gymhead"><div class="topline"><h2>' + L('攀岩馆', 'Climbing gyms') + ' <small>' + arr.length +
    '</small></h2>' + btn(L('查看全图', 'Show all'), 'gymfit', 'subtle') + '</div>' + brandFilter() +
    '<div class="row space gymmetric"><div><b>' + metric() + ' · 500 m</b><small>' + rangeLabel() + '</small></div>' + (draft ? '' :
      btn(L('地点对比', 'Compare places'), 'beginpair', 'slim')) + '</div>' + damageNote() + '</section>';
  return s + '<section class="gymlist">' + arr.map(p => {
    let n = countAt(p)[0][st.cat];
    return btn(emblem(p)+'<div class="grow"><strong>' + esc(p.n) + '</strong><small>' + esc(p.area) + (p.basis === 'postcode' ? L(
      ' · 邮编中心', ' · Postcode centre') : '') + '</small></div><div class="gymnumbers"><b>' + fmt(n) + '</b>' + trend(n,
      canCompare() ? countAt(p, true)[0][st.cat] : null) + '</div>', 'place' + P.indexOf(p), 'listrow')
  }).join('') + '</section>'
}

function openDialog(t, body) {
  pausePreview();
  $('dtitle').textContent = t;
  $('dbody').innerHTML = body;
  if (!$('more').open) $('more').showModal();
  $('more').scrollTop = 0
}
$('close').onclick = () => $('more').close();
$('more').addEventListener('click',e=>{
  if(e.target!==$('more'))return;
  const r=$('more').getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('more').close()
});

function sidebar(preserve = false) {
  directoryFocus=null;
  if (tab!=='map'||st.area!==-1||st.choro) leaveLens(false);
  if(lens)leaveLens();
  hoverArt(null);
  clearPreview();
  $('map').dataset.view = tab;
  $('exploreCentre').innerHTML = icon('<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6m-3-3v6"/>',18) +
    '<span>'+L('拖图查周边','Scan nearby')+'</span>';
  $('map').classList.toggle('comparing', !!marked && tab === 'detail');
  $('map').classList.toggle('citymap', tab === 'map' && !st.choro && st.area < 0);
  $('map').classList.toggle('noInk',st.grid);
  $('aside').dataset.view = tab;
  $('aside').classList.toggle('readingPlace', tab === 'detail' && !marked);
  $('aside').classList.toggle('readingPair', tab === 'detail' && !!marked);
  let prev = $('content').scrollTop;
  drawContext();
  let s = '';
  if (tab === 'map') s = (!st.choro && st.area<0 ? miniHome() : '') + mapPanel();
  else if (tab === 'pick') s = pickPanel();
  else if (tab === 'parks') s = parkList();
  else if (tab === 'places') s = gymsPanel();
  else if (tab === 'detail') s = detailsPanel();
  else s = routesPanel();
  if (draft && ['places', 'parks'].includes(tab)) s = '<div class="pinpick"><span>' + promptPair() + '</span>' + btn(L('取消',
    'Cancel'), 'cancelpick', 'subtle') + '</div>' + s;
  $('content').innerHTML = s;
  $('aside').classList.toggle('isOverview',tab==='map'&&!st.choro&&st.area<0);
  if ($('content').querySelector('.edition')) setLondonTime();
  if ($('mapTools')) {
    const fold=$('mapTools');
    fold.ontoggle=()=>{
      if(!fold.isConnected)return;
      moreMaps=fold.open;
      if (fold.open && $('content').scrollHeight > $('content').clientHeight && !preserve)
        $('content').scrollTo({top:Math.max(0,fold.offsetTop-90),behavior:prefersStill()?'instant':'smooth'})
    }
  }
  const clear=$('content').querySelector('.scopeTop button');
  if(clear)clear.title=L('重置','Reset');
  renderTrail();
  if ($('distance')) setRadius(radius);
  $('content').scrollTop = preserve ? prev : 0;
  if ($('years')) $('years').ontoggle = () => {
    if ($('years')?.open && $('yearRows')) $('yearRows').innerHTML = damageNote(st.cat === 6 && mon(streetMax) >= damageBreak && !affectedDamage()) + (marked && !same(marked, selected) ? [marked, selected] : [
      selected
    ]).map(p => '<h4>' + esc(locationTitle(p)) + '</h4>' + annualRows(p)).join('')
  };
  if ($('settings')) $('settings').ontoggle = () => {
    if ($('settings')) settingsOpen = $('settings').open
  };
  render()
}

// Info
function wardList(i) {
  if (!M.metFull[i]) return;
  const rows = M.wards.filter(r => r[0].includes(i));
  let max = Math.max(0, ...rows.flatMap(r => [r[3], r[4]]));
  const cell = n => '<td>' + fmt(n) + '<div class="barline"><i style="width:' + pcWidth(n, max) + '%"></i></div></td>';
  const msg = L('个人财物抢劫 · 两列均为截至所示月份的 12 个月合计，不随地图时间筛选变化。', 'Personal robbery in the 12 months ending in each column’s month. These totals are independent of the map period.');
  openDialog(borough[i] + ' · ' + L('选区', 'Wards'), '<section><p>' + msg + '</p><table class="annual"><tr><th>' + L('选区', 'Ward') +
    '</th><th>' + mon(mpsMax - 1) + '</th><th>' + mon(mpsMax) + '</th></tr>' + rows.map(r => '<tr><td>' + esc(r[1]) + (r[0].length > 1 ? ' *' : '') +
      '</td>' + cell(r[3]) + cell(r[4]) + '</tr>').join('') + '</table>' + (rows.some(r => r[0].length > 1) ? '<p>' + L(
      '* 区域调整涉及多个区，按选区代码汇总。', '* Combined by ward code when listed in multiple boroughs.') + '</p>' : '') + '</section>')
}

function info() {
  const block = (t, s) => '<details><summary>' + t + '</summary><p>' + s + '</p></details>';
  const data = link('https://data.police.uk/about/', 'Police.uk'),
    met = link('https://data.london.gov.uk/dataset/mps-recorded-crime-geographic-breakdown-exy3m', L('伦敦大都会警察局',
      'Metropolitan Police'));
  const count = fmt(M.history.flat().reduce((a, b) => a + b, 0)),
    stations = P.filter(p => p.kind === 'station').length;
  const sources = [
    link('https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/', 'OGL v3.0'),
    link('https://www.openstreetmap.org/copyright', '© OpenStreetMap contributors · ODbL'),
    link('https://vega.github.io/vega-datasets/datasets/london_boroughs/', 'Vega · Boroughs'),
    link('https://vega.github.io/vega-datasets/datasets/london_tube_lines/', 'Vega · Rail'),
    link('https://openfreemap.org/', 'OpenFreeMap'), link('https://openmaptiles.org/', 'OpenMapTiles'),
    link('https://postcodes.io/docs/licences/', 'Postcodes.io'), link(
      'https://www.londoncouncils.gov.uk/sites/default/files/2025-12/leaders_committee_-_9_december_2025_-_agenda_and_papers_1_0.pdf#page=111',
      L('常住人口', 'Resident population')), link('https://en.wikipedia.org/wiki/List_of_London_boroughs', L('区域面积', 'Areas')), link(
      'https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service', 'Powered by TfL Open Data')
  ].join(' · ');
  openDialog(L('数据来源', 'Sources') + ' · v1.1.1', '<section><h3>' + L('伦敦街道记录', 'Street reports') + ' · ' + dateSpan(streetMin, streetMax) + '</h3><p>' +
    data + ' · ' + L('伦敦大都会与伦敦金融城两支警队共 ' + count + ' 条记录，含反社会行为。记录地点经过匿名处理。人流量也会影响记录数，不能把它换算成个人遇险概率。',
      'Metropolitan and City of London police. ' + count +
      ' records including antisocial behaviour, with anonymised locations. Counts reflect footfall as well as reported incidents. They do not measure individual risk.'
      ) + '</p><p>' + L('抢劫包括个人和商户。刑事犯罪合计 13 类。车站、公园和场馆统计以标记为中心，包含周边街道。',
      'Robbery includes individuals and businesses. All recorded crime covers 13 categories. Counts around stations, parks and gyms include surrounding streets.'
      ) + '</p>' + btn(L('如何看这张地图','How to read the map'),'howTo','fullAction secondaryFind') + '</section><section>' +
    block(L('图表与口径', 'Reading the charts'), L(
      '可点选或拖动月份预览街道记录分布，也可逐月播放。预览时选点按当月统计。拖动半径尺或圆边手柄可同步调整两地范围。点位经过匿名处理，圆边附近的数字只供参考。两地横条以零为起点，共用两地 1 公里内较大的记录数作为上限。1 公里已含 500 米范围。两地圈选重叠时，共同记录会分别计入 A 和 B。环形图按全部刑事犯罪计算，反社会行为另计。同比采用去年相同月份、范围和类别。',
      'Tap, scrub or play street months to preview the map. Selecting a point uses the previewed month. Drag the radius control or a circle handle to change both places together. Locations are approximate. The bars share one scale from zero to the largest 1 km count. The 1 km count includes the inner 500 m. Reports in overlapping circles count towards both places. The ring shows the crime mix excluding antisocial behaviour. YoY compares the same months, radius and category one year earlier.'
      )) +
    block(L('行政区与时间范围', 'Boroughs and dates'), met + ' · ' + dateSpan(mpsMin, mpsMax) + ' · ' + L(
      '个人财物抢劫按 32 区单独发布，着色按每平方公里月均记录。伦敦金融城为灰色。周边统计使用街道记录并跨行政区计算。',
      'Personal robbery is a separate series covering 32 boroughs. Colour indicates monthly reports per km². The City of London is grey. Point searches use street records across borough boundaries.'
      )) +
    block(L('地图与覆盖范围', 'Map and coverage'), L('热力图平滑半径约 185 米，受缩放影响。固定网格约 250 米。' + stations +
      ' 个轨道站点使用地图参考点。铁路警察月度数据不全，未计入。2026 年 5 月起刑事毁坏及纵火记录出现突变，解读趋势时请留意。',
      'Heat uses a zoom-limited radius of about 185 m. Grid cells are about 250 m wide. ' + stations +
      ' rail station points are mapped. British Transport Police coverage is incomplete and excluded. Damage and arson figures show a break in May 2026.'
      )) +
    block(L('地标漫游', 'Landmark tours'),L(
      '漫游展示地标顺序，不提供步行导航。各站独立统计同一时段、类别和半径内的警方记录，圆圈可能重叠，数字不可直接相加。皮卡迪利广场按喷泉定位，格陵兰船坞按南岸水上运动中心定位。',
      'Tours show places in sequence and do not provide walking directions. Counts use the same period, category and radius at each stop. Circles may overlap, so do not add the counts. Piccadilly Circus uses the fountain and Greenland Dock uses the south shore watersports centre.')) +
    block(L('地图标识', 'Map symbols'),L(
      '攀岩馆使用品牌官网图标或本图绘制的标记，便于辨认。公园插画为示意，圆点是统计中心。斯特拉特福插画以伦敦体育场为中心。标识不代表合作或背书。',
      'Gym icons come from operator websites or are map symbols. Park illustrations are decorative. Counts use the reference dot. Stratford uses London Stadium. No affiliation or endorsement is implied.')) +
    block(L('联网与隐私', 'Connections and privacy'), L(
      '仅在点「使用我的位置」后请求定位，定位点不会自动收藏。本机保存语言和收藏。OpenFreeMap 会收到当前区域的底图请求。联网查找会向 Photon 或 Postcodes.io 发送查询内容。路线查询向伦敦交通局发送起终点坐标。打开 Google 地图会发送相应位置。GitHub Pages 会记录访问 IP。',
      'Location is requested only when you choose Use my location. Saving a pin is optional. Language and saved places stay in this browser. OpenFreeMap receives tile requests for the visible area. Online searches send the query to Photon or Postcodes.io. Route searches send start and destination coordinates to TfL. Google Maps receives locations when opened. GitHub Pages logs visitor IP addresses.'
      )) +
    block(L('来源及许可', 'Attribution'), sources +
      '<br>Contains public sector information licensed under the Open Government Licence v3.0. Contains National Statistics and Ordnance Survey data © Crown copyright and database right 2015, 2025. Royal Mail data © Royal Mail copyright and database right 2025.'
      ) + '</section>')
}

// Route Ui
// Public route planner. Empty until the visitor supplies endpoints.
let pair = [null, null],
  working = false,
  journeyError = false;
const ends = () => pair.slice(),
  readyPair = () => pair.every(Boolean) && !same(...pair);

function setPair(a, b) {
  if (a && b && (same(a, b) || dist(a, b) < 1)) {
    toast(L('起终点相同，请另选地点', 'Choose two different locations'));
    return
  }
  pair = [a, b];
  showRoute()
}

function openTo(p) {
  setPair(null, p)
}

function routeTo(j, p) {
  if (!coverage(p).inside) {
    toast(L('请在大伦敦区域内选点', 'Choose a place in Greater London'));
    return
  }
  let q = ends();
  q[j] = toKnown(p);
  setPair(...q)
}

function routePicker(j) {
  editEnd = j;
  inputHint();
  $('q').value = '';
  sidebar(true);
  $('q').focus?.();
  localSearch()
}

function cancelRequest() {
  pending++;
  working = false;
  journeyError = false
}

function showRoute() {
  cancelRequest();
  dismissSearch();
  $('q').value = '';
  $('q').blur?.();
  street();
  clearPair();
  tab = 'routes';
  focus = false;
  priorView = null;
  active = 0;
  plans = [];
  if (st.area !== -1) {
    st.area = -1;
    recalc()
  }
  snap(1);
  frameRoutes();
  sidebar()
}

function frameRoutes() {
  let geo = plans.flatMap(r => r.geo.flatMap(l => l.path)),
    pts = pair.filter(Boolean);
  if (!geo.length && pts.length === 1) {
    center(pts[0], 13.5);
    return
  }
  let coords = geo.concat(pts.map(p => [mx(p.x), my(p.y)]));
  if (coords.length) fit(coords, wide() ? 85 : 44);
  else city()
}

function gmap(a, b, m) {
  return 'https://www.google.com/maps/dir/?api=1&origin=' + a.y + ',' + a.x + '&destination=' + b.y + ',' + b.x + '&travelmode=' + m
}

function clockLondon(s) {
  if (!s || typeof s !== 'string') return '';
  if (/(?:Z|[+-]\d\d:\d\d)$/.test(s)) {
    let v = new Date(s);
    if (isNaN(v)) return '';
    return v.toLocaleTimeString('en-GB', {
      timeZone: 'Europe/London',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    })
  }
  return s.match(/T([0-2]\d:[0-5]\d)/)?.[1] || ''
}

function tripSpan(r) {
  return r.start && r.end ? r.start + '–' + r.end : ''
}

function routeTitle(r) {
  return r.minutes ? r.minutes + L(' 分钟', ' min') : L('短程', 'Short trip')
}

function legShort(txt) {
  return txt.split(' → ').map(s => s.split(' to ')[0].replace(' line', '').replace(' bus', L(' 路', ' bus'))).join(' → ')
}
const modeName = () => mode === 'transit' ? L('公共交通', 'Transit') : mode === 'walking' ? L('步行', 'Walk') : L('骑行', 'Cycle');

function routeCard(i) {
  const r = plans[i], trans = mode === 'transit';
  const meta = trans ? L('步行 ' + r.walking + ' 分钟', r.walking + ' min walk') : '';
  const label = legShort(r.legText) || (trans ? L('步行直达', 'Walk all the way') : modeName());
  const time = tripSpan(r);
  return btn((meta ? '<em>' + esc(meta) + '</em>' : '') + '<b>' + esc(routeTitle(r)) + '</b>' +
    '<span class="pathtext">' + (time ? '<span class="journeytime">' + esc(time) + '</span>' : '') +
    esc(label) + '</span>', 'selectroute' + i, 'route ' + (active === i ? 'active' : ''))
}

function routesPanel() {
  const [a, b] = ends(), r = plans[active];
  let choose = (p, j) => btn('<small>' + [L('从', 'From'), L('到', 'To')][j] + '</small><span>' + (p ? esc(locationTitle(p)) : j ? L(
    '选择目的地', 'Choose destination') : L('选择出发地', 'Choose start')) + '</span><i>⌄</i>', 'endpoint' + j, 'endpoint' + (editEnd ===
    j ? ' editing' : '') + (p ? '' : ' empty'));
  let s = '<section class="routehead">';
  s += '<div class="row"><div class="pair">' + choose(a, 0) + choose(b, 1) + '</div><button class="reverse" data-a="swap" ' + (!
    a && !b ? 'disabled ' : '') + 'aria-label="' + L('交换起终点', 'Swap endpoints') + '">⇅</button></div>';
  s += '<div class="seg spaceup">' + L(['公共交通', '步行', '骑行'], ['Transit', 'Walk', 'Cycle']).map((t, i) => btn(t, 'mode' + i,
    mode === ['transit', 'walking', 'bicycling'][i] ? 'chosen' : '')).join('') + '</div>';
  if (!readyPair()) s += '<p class="hint">' + L('点起点或终点后，可以搜索或直接点地图。', 'Choose a field, then search or tap the map.') + '</p>';
  else {
    s += '<button data-a="live" class="primary lookupjourney" ' + (working ? 'disabled' : '') + '>' + (working ? L('查询中…',
      'Searching…') : r ? L('刷新路线', 'Refresh routes') : L('查询现在出发的路线', 'Find routes now')) + '</button>';
    s += journeyError ? '<p class="hint" role="status">' + L('暂时没有新方案，可在 Google Maps 查看。',
      'No new routes available. Try Google Maps.') + '</p>' : '';
    if (r) s += '<p class="hint">' + L('伦敦当地时间 · 伦敦交通局', 'London time · TfL') + '</p>'
  }
  if (r) {
    let order = [active, ...plans.map((_, i) => i).filter(i => i !== active)],
      alt = order.find(i => plans[i].legText !== r.legText);
    if (alt !== undefined) order = [active, alt, ...order.slice(1).filter(i => i !== alt)];
    s += '<div class="routegroup">' + order.slice(0, 2).map(routeCard).join('') + '</div>';
    if (order.length > 2) s += '<details><summary>' + L('其余方案', 'Other options') + ' · ' + (order.length - 2) + '</summary>' + order
      .slice(2).map(routeCard).join('') + '</details>'
  }
  if (a || b) s += '<div class="row space spaceup">' + (readyPair() ? link(gmap(a, b, mode), L('Google Maps 导航',
    'Google Maps')) : '') + btn(L('清空', 'Clear'), 'cleartrip', 'subtle') + '</div>';
  if (r) s += '<div class="row space">' + btn(L('显示全程', 'Fit route'), 'fit', 'subtle') + '</div>';
  return s + '</section>'
}

function toPath(points) {
  if (!Array.isArray(points) || points.length < 2 || points.length > 25000) return [];
  let out = [];
  for (let a of points) {
    let x = Number(a[1]),
      y = Number(a[0]);
    if (!(x >= -.7 && x <= .5 && y >= 51.15 && y <= 51.85)) return [];
    out.push([mx(x), my(y)])
  }
  return out
}
async function jsonGet(url) {
  let ac = new AbortController(),
    timer = setTimeout(() => ac.abort(), 18000);
  try {
    let r = await fetch(url, {
      signal: ac.signal,
      credentials: 'omit'
    });
    if (!r.ok) throw Error('HTTP ' + r.status);
    return await r.json()
  } finally {
    clearTimeout(timer)
  }
}
async function live() {
  if (!readyPair() || working) return;
  let [a, b] = ends(), id = ++pending;
  working = true;
  journeyError = false;
  sidebar(true);
  let modes = mode === 'walking' ? 'walking&alternativeWalking=true' : mode === 'bicycling' ?
    'cycle&cyclePreference=AllTheWay&alternativeCycle=true' : 'tube,overground,elizabeth-line,national-rail,tram,bus,walking,dlr';
  let url = 'https://api.tfl.gov.uk/Journey/JourneyResults/' + a.y + ',' + a.x + '/to/' + b.y + ',' + b.x + '?mode=' + modes +
    '&applyHtmlMarkup=false';
  try {
    let data = await jsonGet(url);
    if (id !== pending || tab !== 'routes') return;
    let cand = [];
    for (let j of (data.journeys || []).slice(0, 6)) {
      let legs = j.legs || [],
        types = legs.map(l => l.mode?.id || '');
      if (mode === 'walking' && types.some(i => i !== 'walking') || mode === 'bicycling' && !types.includes('cycle')) continue;
      let geo = [],
        walking = 0,
        steps = [];
      for (let l of legs) {
        let type = l.mode?.id,
          walk = type === 'walking' || type === 'cycle';
        if (type === 'walking') walking += l.duration || 0;
        let path = [];
        try {
          let raw = l.path?.lineString;
          path = toPath(typeof raw === 'string' ? JSON.parse(raw) : raw)
        } catch {}
        if (path.length) geo.push({
          path,
          walk
        });
        steps.push(l.instruction?.summary || type)
      }
      if (!legs.length || !geo.length) continue;
      let legText = steps.filter((s, i) => !['walking', 'cycle'].includes(types[i])).join(' → ');
      let first = j.startDateTime || legs[0].departureTime,
        last = j.arrivalDateTime || legs.at(-1).arrivalTime;
      let start = clockLondon(first),
        end = clockLondon(last);
      if (cand.some(r => r.start === start && r.end === end && r.legText === legText && r.minutes === j.duration && JSON
          .stringify(r.geo) === JSON.stringify(geo))) continue;
      cand.push({
        start,
        end,
        walking,
        legText,
        minutes: j.duration || 0,
        geo
      })
    }
    if (!cand.length) throw Error('空结果');
    working = false;
    plans = cand;
    active = 0;
    frameRoutes();
    sidebar(true)
  } catch (e) {
    if (id === pending && tab === 'routes') {
      working = false;
      journeyError = true;
      sidebar(true)
    }
  }
}

// Search
// A location type is part of its identity. Ambiguous names require a choice.
let searchID = 0,
  searchRows = [],
  rowIndex = -1;
const norm = t => String(t || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\d\u4e00-\u9fff]/g, '');
const unitPC = q => /^[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}$/i.test(q),
  outward = q => norm(q)!=='o2' && /^[a-z]{1,2}\d[a-z\d]?$/i.test(q);
const boroughPoints = borough.map((n, index) => ({
  n,
  kind: 'borough',
  index
}));
const catalogue = [...allPlaces, ...boroughPoints];

function namesFor(p) {
  let alias = p.kind === 'borough' ? M.search.boroughs[p.n] : p.alias;
  let names = [p.n, ...alias || []];
  if (p.kind === 'landmark') names.push(p.n.replace(/^the /i,''), 'The ' + p.n);
  if (p.n==='London Stadium') names.push('Stratford London Stadium','Stratford Stadium','斯特拉特福体育场','斯特拉特福伦敦体育场');
  if (p.n==='Trafalgar Square')names.push('特拉华加广场','特拉法尔加广场','特拉加法广场','特拉法加廣場');
  if (p.n==='Piccadilly Circus'&&p.kind==='station')names.push('皮卡迪利广场站','皮卡迪利圆环站','Picadilly Circus station');
  if (p.n==='Covent Garden Market')names.push('考文特花园','考文特花园市场');
  if (p.n==='The Regent’s Park')names.push('Regent Park','The Regent Park');
  if (p.n==='The O2')names.push('O2','O2 Arena London');
  if (p.kind === 'gym') names.push(brands[gymBrand(p)], gymBrand(p)==='londonclimbingcentres'?'LCC':'', p.area + ' climbing', p.area + ' climbing gym', p.area + ' bouldering');
  if (p.kind === 'station')
    for (let a of [...names]) names.push(...(/[\u4e00-\u9fff]/.test(a) ? [a + '站', a + '地铁站'] : [a + ' station', a + ' tube']));
  if (p.kind === 'borough')
    for (let a of [...names]) names.push(a + '区', a + ' borough', 'London Borough of ' + a);
  let surname = {
    station: ['station', '车站', '地铁站'],
    park: ['park', '公园'],
    gym: ['gym', '攀岩馆', '岩馆', '攀岩'],
    borough: ['borough', '行政区']
  } [p.kind] || [];
  return [Array.from(new Set(names.map(norm).filter(Boolean))), surname.map(norm), p.kind === 'gym' ? norm(p.addr) : '']
}
const entries = catalogue.map(p => [p, ...namesFor(p)]);

function matches(q, route = false) {
  const k = norm(q);
  if (!k) return [];
  if (outward(k)) return venues.filter(p => p.addr.split(' ').at(-2).toLowerCase() === k).map(p => ({
    p,
    rank: 2
  }));
  let ranked = [];
  for (let [p, names, types, addr] of entries) {
    if ((route || draft) && p.kind === 'borough') continue;
    let rank = names.includes(k) ? 0 : names.some(s => s.startsWith(k)) ? 1 : names.some(s => s.includes(k)) ? 2 : types.includes(
      k) || addr && addr.includes(k) ? 3 : 5;
    if (p.kind === 'gym' && rank > 1 && p.area && norm(p.area) === k) rank = 1;
    if (rank < 5) ranked.push({
      p,
      rank
    })
  }
  for (let p of saved)
    if (!ranked.some(r => same(r.p, p)) && norm(p.n).includes(k)) ranked.push({
      p,
      rank: norm(p.n) === k ? 0 : 2
    });
  return ranked.sort((a, b) => a.rank - b.rank || a.p.n.localeCompare(b.p.n, 'en') || Number(a.p.kind==='station')-Number(b.p.kind==='station')).slice(0, 10)
}

function dismissSearch(keepMode = false) {
  ++searchID;
  rowIndex = -1;
  searchRows = [];
  $('results').innerHTML = '';
  $('q').setAttribute?.('aria-expanded', 'false');
  if (!keepMode && editEnd !== -1) {
    editEnd = -1;
    inputHint();
    $('q').value = '';
    if (tab === 'routes') sidebar(true)
  }
}

function chooseResult(p) {
  let end = editEnd;
  dismissSearch();
  $('q').blur?.();
  if (end >= 0) {
    routeTo(end, p);
    return
  }
  $('q').value = ptName(p);
  if (p.kind === 'borough') boroughSet(p.index);
  else selectPlace(p)
}

function results(q, list, lookup = true, note = '') {
  let box = $('results');
  box.innerHTML = '';
  rowIndex = -1;
  searchRows = [];
  const append = (title, subtitle, fn, cl = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pick ' + cl;
    b.innerHTML = '<span>' + esc(title) + '</span><small>' + esc(subtitle) + '</small>';
    b.onclick = e => {
      e?.stopPropagation?.();
      fn()
    };
    box.append(b);
    searchRows.push(b)
  };
  const caption = t => {
    let s = document.createElement('div');
    s.className = 'search-note';
    s.textContent = t;
    box.append(s)
  };
  if (note) caption(note);
  for (let p of list) append(ptName(p), (p.n==='Piccadilly Circus'&&p.kind==='landmark'?L('广场喷泉','Square · fountain'):labelType(p.kind)) + (isSaved(p) ? ' ★' : ''), () => chooseResult(p));
  if (lookup && q) append(unitPC(q)?L('联网查邮编','Look up postcode'):L('联网查找', 'Search online'), q, () => ext(q), 'lookup');
  if (editEnd >= 0) append(L('取消选择', 'Cancel'), '', () => dismissSearch(), 'lookup');
  if (!box.children.length && q) caption(L('没有匹配的伦敦地点', 'No London results'));
  $('q').setAttribute?.('aria-expanded', String(box.childElementCount > 0))
}

function stationMatch(q, ranked) {
  return !draft && editEnd<0 && tab!=='routes' && !/(?:\bstation|\btube|站)$/i.test(q)
    && ranked[0]?.rank===0 && ranked[0].p.kind==='station' && ranked[1]?.rank!==0
}
function localSearch() {
  let q = $('q').value.trim();
  ++searchID;
  if (!q) {
    const list = draft ? [] : saved.slice(0, 6);
    if (!list.length) {
      if(!draft && editEnd<0 && tab!=='routes' && document.activeElement===$('q')){
        results('', [], false, L('查住处附近，试试完整邮编（如 WC1B 3DG），或直接点地图。','For your neighbourhood, enter a full postcode such as WC1B 3DG or tap the map.'));
        return []
      }
      dismissSearch(true);
      return []
    }
    results('', list, false, editEnd >= 0 ? L('选择地点或在地图上点选', 'Choose a place or tap the map') : L('收藏地点', 'Saved places'));
    return list
  }
  let ranked = matches(q, editEnd >= 0 || tab === 'routes'),
    list = ranked.map(x => x.p);
  let note = outward(q) ? L('地区邮编 · 选地点或输入完整邮编', 'Postcode district · pick a place or enter a full postcode') : ranked.filter(v => !
    v.rank).length > 1 ? L('同名地点，请选择', 'Choose the location type') : '';
  if(stationMatch(q,ranked))note=L('匹配到同名车站。查住处附近，可输入完整邮编或点地图。','This is a station. For your own street, enter a full postcode or tap the map.');
  results(q, list, true, note);
  return list
}
// Merge marked public landmarks with geocoder results. Exact names precede businesses.
function placeTerm(s) {
  return norm(String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/^\s*the\s+/i,'').replace(/&/g,' and '))
}
function lookupResults(q, features) {
  const key = placeTerm(q);
  const local = matches(q, true).filter(row => row.rank === 0).map(row => row.p);
  const rows = [];
  for (const f of features || []) {
    const prop = f?.properties || {}, coords = f?.geometry?.coordinates;
    if (!Array.isArray(coords) || !coords.slice(0,2).every(Number.isFinite)) continue;
    const [x,y] = coords;
    if (!(x >= -.6 && x <= .4 && y >= 51.2 && y <= 51.75)) continue;
    const name = String(prop.name || prop.street || '').trim();
    if (!name) continue;
    const n = [...new Set([name, prop.street, prop.postcode].filter(Boolean))].join(' · ').slice(0,200);
    const area=['suburb','neighbourhood','quarter','village','town','locality'].includes(prop.osm_value);
    const p = {n, x, y, kind:area?'area':'place'};
    if (!coverage(p).inside) continue;
    const term = placeTerm(name);
    const rank = term === key ? 0 : term.startsWith(key) ? 1 : term.includes(key) ? 2 : 3;
    if (rank === 0 && local.some(l => (!area||l.kind==='area') && dist(p,l) < 250)) continue;
    if (rows.some(row => row.term === term && row.p.kind===p.kind && dist(row.p, p) < 180)) continue;
    rows.push({p, term, rank})
  }
  return [...local, ...rows.sort((a,b) => a.rank - b.rank).map(row => row.p)].slice(0,10)
}

async function ext(q) {
  q = q.trim().slice(0,160);
  if (!q) return;
  const id = ++searchID, pc = unitPC(q);
  results(q, [], false, L('正在联网查询…', 'Searching…'));
  try {
    const j = await jsonGet(pc ? 'https://api.postcodes.io/postcodes/' + encodeURIComponent(q) :
      'https://photon.komoot.io/api/?lang=en&limit=12&bbox=-0.52,51.28,0.34,51.70&q=' + encodeURIComponent(q));
    if (id !== searchID) return;
    if (pc) {
      const p = {n:j.result?.postcode, x:j.result?.longitude, y:j.result?.latitude, kind:'postcode'};
      if (p.n && Number.isFinite(p.x) && Number.isFinite(p.y) && coverage(p).inside) return chooseResult(p);
      results(q, [], false, L('请使用大伦敦范围内的邮编。','Choose a Greater London postcode.'));
      return
    }
    const list = lookupResults(q, j.features);
    results(q, list, false, list.length ? '' : L('未找到地点，请补充路名或邮编。', 'No match. Try a street or postcode.'))
  } catch (e) {
    if (id !== searchID) return;
    const local = pc ? [] : matches(q, true).map(r => r.p);
    results(q, local, true, e.message === 'HTTP 404' ? L('未找到这个邮编', 'Postcode not found') :
      L('联网搜索暂不可用，可选内置地点或在地图上点选。','Online search unavailable. Use a built-in place or tap the map.'))
  }
}


function submitQuery() {
  let q = $('q').value.trim();
  if (rowIndex >= 0 && searchRows[rowIndex]) return searchRows[rowIndex].click();
  if (!q) return localSearch();
  if (unitPC(q)) return ext(q);
  let ranked = matches(q, editEnd >= 0 || tab === 'routes');
  if (!ranked.length && !outward(q)) return ext(q);
  if (stationMatch(q,ranked)) return localSearch();
  if (ranked.length && !outward(q) && ranked[0].rank === 0 && ranked[1]?.rank !== 0 && !(ranked[0].p.kind === 'station' && ranked
      .some(v => v.p.kind === 'gym'))) return chooseResult(ranked[0].p);
  localSearch()
}
$('q').oninput = () => { cancelGeo();localSearch() };
$('q').onfocus = () => {
  cancelGeo();localSearch();
  $('q').select?.()
};
$('q').onkeydown = e => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    submitQuery()
  }
  if (e.key === 'Escape') {
    let close = draft && !searchRows.length;
    dismissSearch();
    $('q').blur();
    if (close) cancelPicking()
  }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && searchRows.length) {
    e.preventDefault();
    rowIndex = (rowIndex + (e.key === 'ArrowDown' ? 1 : rowIndex === -1 ? 0 : -1) + searchRows.length) % searchRows.length;
    searchRows.forEach((b, j) => b.classList.toggle('hot', j === rowIndex));
    searchRows[rowIndex].scrollIntoView?.({
      block: 'nearest'
    })
  }
};
$('go').onclick = submitQuery;

function inputHint() {
  let mobile = typeof window !== 'undefined' && window.innerWidth < 761;
  $('q').placeholder = draft ? promptPair() : editEnd === 0 ? L('搜索出发地', 'Find origin') : editEnd === 1 ? L('搜索目的地',
    'Find destination') : mobile ? L(window.innerWidth < 355 ? '地点或邮编' : '搜地点或完整邮编',window.innerWidth < 355 ? 'Search' : 'Place or postcode') : L('地点、邮编、攀岩馆、公园',
    'Place or postcode')
}

// Actions
let dock = 1,
  dragHandle = null,
  suppressClick = false;
const compact = () => typeof window !== 'undefined' && window.matchMedia('(max-width:760px)').matches;

const shortLandscape = typeof window!=='undefined' && window.matchMedia('(orientation:landscape) and (min-width:480px) and (max-height:550px)');
const sidePanel = () => compact() && shortLandscape.matches;
function snap(n) {
  if(compact() && n!==2 && activeFrame())leaveMonth();
  dock = n;
  let sheet = $('aside');
  sheet.dataset.view=tab;
  sheet.classList.toggle('startView',tab==='map'&&!st.choro&&st.area<0);
  sheet.classList.toggle('readingPlace', tab === 'detail' && !marked);
  sheet.classList.toggle('readingPair', tab === 'detail' && !!marked);
  sheet.classList.toggle('collapsed', n === 0);
  sheet.classList.toggle('tall', n === 2);
  sheet.style.height = '';
  if(n===1 && sheet.classList.contains('startView'))$('content').scrollTop=0;
  $('mobile').textContent = n === 0 ? L('展开', 'Show') : L('收起', 'Hide');
  $('handle').setAttribute?.('aria-expanded', String(n > 0));
  labelPanel();
  if (compact()) resize()
}

function togglePanel(c) {
  snap(c ? 0 : 1)
}
$('mobile').onclick = () => snap(dock === 0 ? 1 : 0);
const grip = $('handle');
grip.onpointerdown = e => {
  if (e.button !== 0 || !compact() || sidePanel()) return;
  if (lens)leaveLens();
  grip.setPointerCapture(e.pointerId);
  let h = $('aside').getBoundingClientRect().height;
  dragHandle = {
    y: e.clientY,
    h,
    large: $('aside').parentNode.getBoundingClientRect().height
  };
  suppressClick = false
};
grip.onpointermove = e => {
  if (!dragHandle) return;
  let d = dragHandle.y - e.clientY;
  if (!suppressClick && Math.abs(d) < 5) return;
  suppressClick = true;
  $('aside').style.height = Math.min(dragHandle.large * .79, Math.max(42, dragHandle.h + d)) + 'px'
};
grip.onpointerup = e => {
  if (!dragHandle) return;
  const delta=dragHandle.y-e.clientY;
  dragHandle = null;
  if (suppressClick) {
    snap(Math.abs(delta)<26 ? dock : Math.max(0,Math.min(2,dock+Math.sign(delta))));
    setTimeout(() => {
      suppressClick = false
    }, 240)
  }
};
grip.onpointercancel = () => {
  dragHandle = null;
  snap(dock)
};
grip.onclick = () => {
  if(suppressClick)return;
  if(sidePanel()) {
    const back=dock===2 && $('aside').classList.contains('startView');
    snap(dock===0||back ? 1 : 0);
    return
  }
  snap(dock === 1 ? 2 : 1)
};
$('content').addEventListener('pointerdown',e=>{
  if(e.isPrimary && e.target.closest('.areaWelcome,.detailtitle') && !e.target.closest('button,.edition,a,select,input') && compact())grip.onpointerdown(e)
});
let beforeDirectory = null;

function navTo(t) {
  if(!draft && (t==='parks'||t==='places') && tab!==t)$('q').value='';
  if (!draft) {
    if (t === 'places' || t === 'parks') {
      if (tab === 'map') beforeDirectory = {
        ...viewState(),
        choro: st.choro,
        followLatest: st.followLatest,
        a: st.a,
        b: st.b,
        cat: st.cat
      };
      else if (tab !== 'places' && tab !== 'parks' && tab !== 'detail') beforeDirectory = null
    } else if (t === 'map' && beforeDirectory && ['places', 'parks'].includes(tab)) {
      let v = beforeDirectory;
      beforeDirectory = null;
      if (v.choro) {
        st.choro = true;
        st.followLatest = v.followLatest;
        st.a = v.a;
        st.b = v.b;
        st.cat = v.cat
      }
      clearPair();
      snap(1);
      $('q').value = '';
      restoreView(v);
      return
    } else if (t === 'map' || t === 'routes') beforeDirectory = null
  }
  setTab(t)
}

function reset() {
  savedBrowse=false;cancelGeo();
  journey=null;
  gymFilter='';royalOnly=false;
  stopFlight();leaveLens(false);
  cancelRequest();
  beforeDirectory = null;
  mixRadius = 0;
  radius = 500;
  priorView = null;
  settingsOpen = false;
  moreMaps=false;
  const resumeMaps = st.base === 2 && vecState !== 'ready';
  st = defaults();
  if (resumeMaps) retryMap();
  selected = null;
  focus = false;
  parkSort = 'az';
  parkOrigin = null;
  pair = [null, null];
  plans = [];
  mode = 'transit';
  active = 0;
  editEnd = -1;
  detailsReturn = 'map';
  clearTimeout(tt);
  $('toast').textContent = '';
  if ($('more').open) $('more').close();
  clearPair();
  dismissSearch();
  $('q').value = '';
  $('q').blur?.();
  tab = 'map';
  snap(1);
  recalc();
  city();
  sidebar();
  render()
}

function city() {
  const narrow=w-2*atlasOffset()<710;
  center({x:compact()?-.113:narrow?-.108:-.078, y:compact()?51.51:narrow?51.51:51.5055}, atlasZoom(), -8)
}

function boroughSet(i) {
  clearPair();
  st.area = i;
  focus = false;
  recalc();
  if (i >= 0) fit(bounds[i].flat(), 50);
  else fit(bounds.flat(2), 35);
  setTab('map')
}

function baseSelect() {
  openDialog(L('底图样式', 'Basemap'), '<section>' + L(['浅色街道 · Positron', '街道与绿地 · Liberty', '离线简图 · 行政区与轨道线'], [
    'Light streets · Positron', 'Streets & parks · Liberty', 'Offline · boundaries & rail'
  ]).map((n, i) => btn(n, 'style' + i, 'listrow ' + (i === st.base ? 'active' : ''))).join('') +
    (compact()?btn(artwork?L('隐藏地标插画','Hide landmark illustrations'):L('显示地标插画','Show landmark illustrations'),'hidePrints','listrow'):'') + '</section>')
}

function refresh() {
  if (tab === 'routes') st.area = -1;
  recalc();
  sidebar(true)
}
document.addEventListener('click', e => {
  let b = e.target.closest('button'),
    a = b?.dataset.a;
  if (e.target.closest('.search')) return;
  if(mobileAction(a))return;
  if (flight && b)stopFlight();
  if (lens && b && (b.dataset.tab||['home','brand','language'].includes(b.id)||['reset','beginpair'].includes(a))) leaveLens();
  if (b?.id === 'brand') {
    reset();
    return
  }
  if (b?.dataset?.month != null) {
    readMonth(b);
    return
  }
  if (a === 'mapretry') return retryMap();
  if (atlasAction(a)) return;
  if (b?.id !== 'language' && e.target !== cv && !['zin', 'zout', 'center', 'mobile', 'handle', 'saved'].includes(b?.id) && !a
    ?.startsWith('favgo')) dismissSearch();
  if (b?.dataset.tab) {
    if($('more').open)$('more').close();
    $('q').blur();
    if (b.dataset.tab === 'routes' && tab === 'routes') {
      togglePanel(false);
      return
    }
    cancelRequest();
    navTo(b.dataset.tab);
    return
  }
  if (!a) return;
  if ($('more').open) $('more').close();
  let i = +a.replace(/\D/g, '');
  if (a === 'animateMonths') return playMonths();
  if (a === 'allMonths') { leaveMonth(); $('timePlay')?.focus({preventScroll:true}); return }
  if (a.startsWith('radius')) return setRadius(i);
  if (a === 'star') return modifySaved(selected);
  if (a === 'beginpair') return beginPair();
  if (a === 'mark') return beginPair(selected);
  if (a === 'unmark') return endPair();
  if (a === 'cancelpick') return cancelPicking();
  if (a.startsWith('slot') && draft) {
    editing = i;
    inputHint();
    sidebar();
    $('q').focus?.();
    return
  }
  if (a.startsWith('suggest') && draft) return acceptPoint(listedPlaces[i]);
  if (a.startsWith('replace') && marked) return editingPair(i);
  if (a.startsWith('seeplace') && marked) {
    let p = i ? selected : marked;
    clearPair();
    tab = 'map';
    focus = false;
    return selectPlace(p)
  }
  if (a.startsWith('mix')) {
    mixRadius = i;
    const box = $('mixsection');
    if (box) {
      box.innerHTML = composition(selected);
      box.querySelector?.('[aria-pressed="true"]')?.focus?.({
        preventScroll: true
      })
    }
    return
  }
  if (a === 'gymfit') {
    gymFilter='';sidebar();
    snap(1);
    frameDirectory();
    return
  }
  if (a.startsWith('favgo')) return goSaved(i);
  if (a.startsWith('favremove')) {
    if(!saved[i])return;
    modifySaved(saved[i]);
    return londonCollection()
  }
  if (a.startsWith('endpoint')) return routePicker(i);
  if (a === 'parkfit'||a==='royalParks') {
    royalOnly=a==='parkfit'?false:!royalOnly;
    snap(1);
    frameDirectory();
    sidebar()
    if(a==='royalParks')document.querySelector('.royals')?.focus({preventScroll:true})
  } else if (a === 'parknear' || a === 'parkaz') {
    parkSort = a === 'parknear' ? 'near' : 'az';
    if (parkSort === 'near') parkOrigin = {
      x: fromX(X + atlasOffset()/(256*2**z)),
      y: fromY(Y)
    };
    sidebar()
  } else if (a === 'both' && marked) {
    snap(1);
    framePair()
  } else if (a === 'back') {
    backPlace();
    $('q').value = ''
  } else if (a === 'reopen') {
    selectPlace(selected)
  } else if (a.startsWith('parkid')) selectPlace(parks[i]);
  else if (a === 'wards' && st.area >= 0) wardList(st.area);
  else if (a.startsWith('cat')) changeCat(i);
  else if (a.startsWith('time')) {
    let limit = earliest();
    st.b = Math.max(st.b, limit + i - 1);
    st.a = st.b + 1 - i;
    st.followLatest = st.b === latest();
    refresh()
  } else if (a.startsWith('place')) selectPlace(P[i]);
  else if (a.startsWith('borough')) boroughSet(i);
  else if (a.startsWith('selectroute')) {
    active = i;
    sidebar();
    if (plans[i].geo.length) fit(plans[i].geo.flatMap(l => l.path), wide() ? 82 : 45)
  } else if (a.startsWith('mode')) {
    let t = ['transit', 'walking', 'bicycling'][i];
    if (mode !== t) {
      mode = t;
      showRoute()
    }
  } else if (a.startsWith('style')) {
    const wasOutline = st.base === 2;
    st.base = i;
    if (i === 2) {
      stopMapTimer();
      drawBaseNotice()
    } else if (vecState !== 'ready' && (wasOutline || vecState === 'failed' || vecState === 'slow' || vecState === 'issue')) {
      retryMap()
    }
    render()
  } else if (a === 'grid' || a === 'heat') {
    st.choro = false;
    st.grid = a === 'grid';
    st.heat = true;
    dirty = true;
    sidebar(true)
  } else if (a === 'reset') reset();
  else if (a === 'base') baseSelect();
  else if (a === 'swap') setPair(pair[1], pair[0]);
  else if (a === 'cleartrip') setPair(null, null);
  else if (a === 'fit') {
    snap(1);
    frameRoutes()
  } else if (a === 'live') live();
  else if (a === 'plan') openTo(selected);
  else if (a === 'origin') setPair(selected, null);
});
$('content').oninput = e => {
  if (e.target.id === 'distance') return setRadius(+e.target.value);
  if (e.target.id === 'opacity') {
    let text = e.target.value + '%';
    st.opacity = Number(e.target.value);
    $('pct').textContent = text;
    e.target.setAttribute?.('aria-valuetext', text);
    e.target.nextElementSibling?.style.setProperty('--pct', text);
    render()
  }
};
$('content').onchange = e => {
  let el = e.target,
    k = el.id,
    i = +el.value;
  if(k==='gymFilter'){
    gymFilter=el.value;
    frameDirectory();sidebar();
    $('gymFilter').focus({preventScroll:true});return
  }
  if (el.dataset.layer) {
    st[el.dataset.layer] = el.checked;
    if (el.dataset.layer === 'heat') sidebar(true);
    render();
    return
  }

  if (k === 'category') {
    changeCat(i)
  } else if (k === 'from') {
    st.followLatest = false;
    st.a = i;
    st.b = Math.max(i, st.b);
    refresh()
  } else if (k === 'to') {
    st.followLatest = false;
    st.b = i;
    st.a = Math.min(i, st.a);
    refresh()
  } else if (k === 'area') boroughSet(i);
};
$('content').addEventListener('pointerover', e => {
  if (st.choro) readMonth(e.target.closest?.('[data-month]'))
});
$('about').onclick = info;
$('base').onclick = baseSelect;
$('language').onclick = toggleLang;
$('saved').onclick = () => {dismissSearch(true);$('q').blur();londonCollection()};
$('discover').onclick = () => {dismissSearch();$('q').blur();discoverPlaces()};
document.addEventListener('pointerdown',e=>{if(!e.target.closest('[data-a="locateNow"]'))cancelGeo()},true);
document.addEventListener('keydown',cancelGeo);
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelGeo()});
if (typeof window !== 'undefined') window.addEventListener('resize', () => {
  arrangeNav();
  inputHint();
  if (!compact() && dock !== 1) snap(1);
  drawContext()
});
let flipStart;
$('content').addEventListener('pointerdown',e=>{
  if(e.isPrimary && e.target.closest('.edition') && !e.target.closest('button')) flipStart={id:e.pointerId,x:e.clientX,y:e.clientY}
});
document.addEventListener('pointerup',e=>{
  if(!flipStart||e.pointerId!==flipStart.id)return;
  const dx=e.clientX-flipStart.x,dy=e.clientY-flipStart.y;
  flipStart=null;
  if(Math.abs(dx)>45 && Math.abs(dx)>Math.abs(dy)*2 && document.querySelector('.edition'))atlasAction(dx<0?'artNext':'artPrev')
});
document.addEventListener('pointercancel',()=>flipStart=null);
cv.addEventListener('pointerleave',()=>{hoverArt(null);directoryHover(null)});
$('content').addEventListener('pointerover',e=>{if(e.pointerType!=='touch')hoverRow(e)});
$('content').addEventListener('pointerleave',()=>directoryHover(null));
$('content').addEventListener('focusin',hoverRow);
$('content').addEventListener('focusout',()=>directoryHover(null));
document.addEventListener('visibilitychange',()=>{ if(!document.hidden)setLondonTime() });
setInterval(()=>{ if(!document.hidden)setLondonTime() },60000);
updateHeader();

recalc();
resize();
city();
sidebar();
new ResizeObserver(resize).observe($('map'));
startRenderer();
