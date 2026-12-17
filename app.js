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
  get = n => P.find(p => p.n === n),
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
  mon = i => new Date(Date.UTC(2025, 10 + i, 1)).toISOString().slice(0, 7);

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
  b: 11,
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
const kindName = p => p.kind === 'point' ? labelType('point') : ptName(p);

function locationTitle(p) {
  let n = ptName(p);
  return (['area', 'bridge'].includes(p.kind) || allPlaces.some(q => q.n === n && q.kind !== p.kind)) ? n + ' · ' + labelType(p
    .kind) : n
}
const keyOf = p => p.kind === 'borough' ? 'borough|' + p.index : p.kind + '|' + p.y.toFixed(6) + '|' + p.x.toFixed(6);
const same = (p, q) => !!p && !!q && keyOf(p) === keyOf(q);
const venues = P.filter(p => p.kind === 'gym');
const visibleGyms = () => venues;
const gymAZ = () => venues;

function frameDirectory() {
  const group = tab === 'parks' ? parks : visibleGyms();
  fit(group.map(p => [mx(p.x), my(p.y)]), wide() ? 74 : Math.min(59, Math.floor(w * .165)))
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

function saveList() {
  let t = saved.map((p, i) => '<div class="savedrow">' + btn('<strong>' + esc(ptName(p)) + '</strong><small>' + labelType(p.kind) +
    '</small>', 'favgo' + i, 'grow') + btn(L('移除', 'Remove'), 'favremove' + i, 'subtle') + '</div>').join('');
  openDialog(L('收藏地点', 'Saved places'), '<section>' + (t || '<p>' + L('点开地点旁的 ☆，常去的地方就会出现在这里。',
    'Select ☆ on a place to keep it here.') + '</p>') + '<p class="muted">' + (savedOK ? L('保存在当前浏览器。',
    'Stored in this browser.') : L('仅本次打开有效。', 'Available for this session.')) + '</p></section>')
}

function updateHeader() {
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
    saved: L('收藏地点', 'Saved places') + ' · ' + saved.length,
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
  for (let id in al) {
    $(id).setAttribute('aria-label', al[id]);
    if (!['q', 'cv'].includes(id)) $(id).title = al[id]
  }
  $('saved').classList.toggle('has', saved.length > 0);
  $('saved').textContent = saved.length ? '★' : '☆';
  let nav = document.querySelector('nav');
  nav.setAttribute('aria-label', L('主要功能', 'Explore'));
  let t = L(['地图', '攀岩馆', '公园', '路线'], ['Map', 'Gyms', 'Parks', 'Routes']);
  document.querySelectorAll('nav button').forEach((b, i) => b.textContent = t[i]);
  inputHint()
}

function toggleLang() {
  let open = typeof document.querySelectorAll === 'function' ? Array.from(document.querySelectorAll('#content details'), d => d
    .open) : [];
  clearTimeout(tt);
  $('toast').textContent = '';
  lang = L('en', 'zh');
  keep(languageKey, lang);
  useLabels();
  updateHeader();
  sidebar(true);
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
  recalc();
  sidebar();
  $('content').scrollTop = v.scroll;
  dirty = true;
  render()
}

function rangeLabel() {
  return monShort(st.a) + (st.a === st.b ? '' : ' – ' + monShort(st.b))
}
const canCompare = () => st.a - 12 >= (st.choro ? -11 : -24) && st.b - st.a < 12;
const prevSpan = () => dateSpan(st.a - 12, st.b - 12);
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
  if (st.choro) return M.metFull.reduce((a, row, i) => a + (row && (st.area < 0 || st.area === i) ? row.slice(st.a - 1, st.b)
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
  const min = st.choro ? -11 : -24,
    max = st.choro ? 12 : 11;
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

function beginPair(initial = null) {
  if (st.choro) {
    street();
    toast(L('周边使用街道抢劫记录', 'Comparing street robbery reports'))
  }
  pairReturn = {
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
  if (!compact()) $('q').focus?.()
}

function clearPair() {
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
  let v = origin.view;
  X = v.X;
  Y = v.Y;
  z = v.z;
  tab = v.tab;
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
  return !!draft && (pairReturn?.view.tab === 'places' || pairReturn?.place?.kind === 'gym')
}

function suggestions() {
  if (fromGyms()) {
    const src = gymAZ();
    return src.filter(p => !draft.some(x => same(p, x)))
  }
  const centre = {
    x: fromX(X),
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
    '</div></section><section class="choices"><h3>' + (fromGyms() ? L('攀岩馆', 'Climbing gyms') : L('地图中心附近',
    'Near the map centre')) + '</h3>' + list.map((p, i) => btn('<span>' + esc(locationTitle(p)) + '</span><small>' + (isSaved(p) ?
      '★ ' : '') + esc(fromGyms() ? p.area : labelType(p.kind)) + '</small>', 'suggest' + i, 'quickpick')).join('') + '</section>'
}

function periodControls() {
  return '<div class="periodline"><div class="label">' + L('统计时间', 'Period') + '</div></div>' + monthPicker()
}

function resultPanel() {
  let prior = canCompare();
  const notes = [marked, selected].map((p, j) => radiusNote(p) ? '<div class="basis">' + (j ? 'B' : 'A') + ' · ' + radiusNote(p) +
    '</div>' : '').join('');
  return '<section class="pairresult"><div class="topline"><h2>' + L('地点对比', 'Compare places') + '</h2>' + btn(L('结束比较',
      'End comparison'), 'unmark', 'subtle') + '</div>' +
    '<div class="row space rangehead"><span>' + rangeLabel() + '</span>' + btn(L('查看两处', 'Fit both'), 'both', 'subtle') + '</div>' +
    categoryPicker(false) +
    twoRadii(marked, selected) + notes +
    '<div class="row space">' + checks('circles', L('显示范围', 'Show rings')) + '<span class="scopeCaption">' + L('周边记录 · 含附近街道',
      'Includes nearby streets') + '</span></div>' + periodControls() +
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
  return M.metFull.reduce((agg, r, i) => r && (st.area < 0 || st.area === i) ? agg.map((x, j) => x + r[j]) : agg, Array(24).fill(0))
    .slice(st.a + 11, st.b + 12)
}

function columnChart(counts) {
  if (counts.length < 2) return '<div class="heroperiod">' + rangeLabel() + '</div>';
  const peak = Math.max(...counts),
    last = counts.length - 1;
  const tag = i => mon(st.a + i) + ' · ' + fmt(counts[i]) + L(' 起', ' reports');
  return '<div class="hist" role="group" aria-label="' + L('每月记录', 'Reports by month') + '"><div class="histbars">' +
    counts.map((v, i) => '<button type="button" data-month="' + i + '" aria-label="' + tag(i) + '" aria-pressed="' + (i === last) +
      '" class="monthbar' + (i === last ? ' read' : '') + '"><i style="height:' + pcWidth(v, peak) + '%"></i></button>').join('') +
    '</div><div class="histaxis"><time>' + rangeLabel() + '</time><span class="monthread" id="monthread">' + tag(last) +
    '</span></div></div>'
}

function readMonth(b) {
  if (!b?.dataset || b.dataset.month == null) return;
  for (const t of document.querySelectorAll('[data-month]')) {
    t.classList.toggle('read', t === b);
    t.setAttribute('aria-pressed', String(t === b))
  }
  const readout = $('monthread');
  if (readout) readout.textContent = b.getAttribute('aria-label')
}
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
  if (p.kind === 'station') return L('以车站标记为中心，含周边街道', 'Around the station pin, including nearby streets');
  if (p.kind === 'gym') return L('以场馆标记为中心，含周边街道', 'Around the gym pin, including nearby streets');
  if (p.kind === 'park') return L('以公园标记为中心，含周边街道', 'Around the park pin, including nearby streets');
  if (p.kind === 'postcode') return L('以邮编中心为圆心，含周边街道', 'Around the postcode centre, including nearby streets');
  return L('以地图标记为中心，含周边街道', 'Around the map pin, including nearby streets')
}


function twoRadii(a, b) {
  const common = sharedRecords(a,b);
  let prior = canCompare(),
    pair = [a, b],
    values = pair.map(p => countAt(p).map(v => v[st.cat])),
    max = Math.max(...values.flat());
  let names = pair.map((p, i) => '<button class="pairname" data-a="replace' + i + '" aria-label="' + esc(L('更换地点 ',
      'Change place ') + (i ? 'B' : 'A') + ' · ' + locationTitle(p)) + '">' + badge(i) + '<span>' + esc(locationTitle(p)) +
    '</span><span class="arrow">⌄</span></button>').join('');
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
  return '<div class="pairnames">' + names + '</div><div class="barpairs ' + (prior ? 'hasprior' : '') + '">' + plot + '</div>'
}

function annualRows(p) {
  let rows = [0, -12, -24].map(y => [dateSpan(y, y + 11), ...stats(p, [500, 1000], y, y + 11).map(v => v[st.cat])]);
  let max = Math.max(...rows.flatMap(r => r.slice(1)));
  return '<table class="annual"><tr><th>' + L('统计年度', 'Year to October') + '</th><th>500 m</th><th>1 km</th></tr>' + rows.map(r =>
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

function render() {
  if (!raf) raf = requestAnimationFrame(paint)
}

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
  if (priorWidth && priorWidth !== w && tab === 'detail' && marked) framePair();
  dirty = true;
  render()
}

function center(p, zoom, offset = 0) {
  X = mx(p.x);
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
  z = Math.min(16.5, Math.max(8.4, Math.log2(Math.min(Math.max(105, w - 2 * padding) / (x2 - x1 || .00001), Math.max(90, h - 2 *
    padding - 40) / (y2 - y1 || .00001)) / 256)));
  X = (x1 + x2) / 2;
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
  let hide = st.choro && st.opacity > 0 && z >= 9.7 && z < 12.25;
  if (hide === hideNames) return;
  if (hide) {
    suppressed = (vector.getStyle().layers || []).filter(l => l.type === 'symbol' && l.layout?.visibility !== 'none' && (
      /place|settlement|city|suburb|town|district|borough|village|neighbourhood|hamlet/i.test(l.id) || l['source-layer'] ===
      'place')).map(l => l.id);
    for (let id of suppressed) vector.setLayoutProperty(id, 'visibility', 'none')
  } else {
    for (let id of suppressed)
      if (vector.getLayer(id)) vector.setLayoutProperty(id, 'visibility', 'visible');
    suppressed = []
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
  return M.metFull[i]?.slice(st.a + 11, st.b + 12).reduce((x, y) => x + y, 0) ?? null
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
    for (let p of choices) {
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
    q = Math.max(3, Math.round(q * (st.b - st.a + 1) / 12));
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
  if (focus && st.circles) {
    let [xx, yy] = screen(mx(selected.x), my(selected.y));
    for (let a of [1000, 500]) {
      ctx.beginPath();
      ctx.arc(xx, yy, a * S / (40075017 * Math.cos(selected.y * R)), 0, 2 * Math.PI);
      ctx.setLineDash(a > 500 ? [5, 5] : []);
      ctx.fillStyle = '#0c696909';
      ctx.fill();
      ctx.strokeStyle = '#096e7a';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([]);
      label(a > 500 ? '1 km' : '500 m', xx, yy - a / mpp - 3, '#166775', 11)
    }
  }
  if (marked && tab === 'detail' && selected !== marked && st.circles) {
    let [xx, yy] = screen(mx(marked.x), my(marked.y));
    for (let r of [500, 1000]) {
      ctx.beginPath();
      ctx.arc(xx, yy, r * S / (40075017 * Math.cos(marked.y * R)), 0, Math.PI * 2);
      ctx.setLineDash(r === 500 ? [] : [5, 5]);
      ctx.strokeStyle = '#4b418d';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([])
    }
  }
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
  let markers = [];
  if (tab === 'places' || (tab === 'pick' && fromGyms())) {
    markers = visibleGyms().slice();
    if (tab === 'pick' && draft[1 - editing]) {
      let pin = draft[1 - editing];
      markers = [pin, ...markers.filter(p => !same(p, pin))]
    }
  } else if (tab === 'parks') markers = parks.slice();
  else if (tab === 'routes') markers = pair.filter(Boolean);
  else if (tab === 'detail' && marked) markers = [selected, marked];
  else if (!st.choro) {
    const gymLayer = tab === 'detail' && selected.kind === 'gym';
    const parkLayer = tab === 'detail' && selected.kind === 'park';
    const list = venues;
    if ((gymLayer || st.markers) && !parkLayer) markers.push(...list);
    if ((parkLayer || st.parks) && !gymLayer) markers.push(...parks);
    if (!gymLayer && !parkLayer && st.stations) markers.push(...P.filter(p => p.kind === 'station' && z >= 12.65));
    const first = focus ? selected : tab === 'pick' && draft ? draft[1 - editing] : null;
    if (first) markers = [first, ...markers.filter(p => !same(p, first))]
  }
  for (let p of markers) {
    let [x, y] = screen(mx(p.x), my(p.y)), sel = p === selected && focus, gym = p.kind === 'gym', impt = names.includes(p.n), r =
      p === marked || sel ? 14 : p.kind === 'park' ? (tab === 'parks' || z >= 13 ? 10 : z < 11 ? 6 : 7) : gym ? (z < 11.5 ? 8 :
      11) : impt ? 8 : 6;
    if (['map', 'pick'].includes(tab) && gym && !sel && p !== marked && z < 13) {
      let sep = (wide() ? 124 : 92) * Math.min(1.35, Math.max(.7, 13 - z));
      if (pins.some(o => o.p.kind === 'gym' && Math.hypot(o.x - x, o.y - y) < sep)) continue
    }
    if (['map', 'pick'].includes(tab) && p.kind === 'park' && !sel && p !== marked && z < 13) {
      let sep = (wide() ? 107 : 86) * Math.min(1.45, Math.max(.76, 12.3 - z + .95));
      if (pins.some(a => Math.hypot(a.x - x, a.y - y) < (a.p.kind === 'park' ? sep : 30))) continue
    }
    if (x < -35 || x > w + 35 || y < -35 || y > h + 35) continue;
    if ((tab === 'places' || (tab === 'pick' && fromGyms())) && z < 15) {
      let joined = pins.find(o => !(draft && tab === 'pick' && same(draft[1 - editing], o.p)) && Math.hypot(o.x - x, o.y - y) < (
        wide() ? 24 : 26));
      if (joined) {
        (joined.group ??= [joined.p]).push(p);
        joined.r = 13;
        continue
      }
    }
    if (tab !== 'places' && !(tab === 'pick' && fromGyms()) && p !== marked && !sel && !impt && hit.some(pt => Math.hypot(pt.x - x,
        pt.y - y) < r + pt.r + (gym ? -2 : 2))) continue;
    let entry = {
      x,
      y,
      p,
      r
    };
    pins.push(entry);
    hit.push(entry)
  } {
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
      if (!(sel || impt || (gym && (tab === 'places' || z >= 12.85)) || (park && (tab === 'parks' && z >= 11.1 || z > 13.1)) || z >=
          14.1 || lastBad && z >= 13.15 && p.kind === 'station')) continue;
      let size = sel ? 14 : park || gym ? 12 : 11;
      ctx.font = '600 ' + size + 'px -apple-system,Arial,sans-serif';
      let mapname = kindName(p);
      if (gym && !sel && tab === 'places') mapname = mapname.replace('Climbing District ', '').replace('City Bouldering ',
        'City · ').replace(' Climbing Centre', '').replace(' Climbing Wall', '');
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
        if (rect.some(a => Math.abs(a.x - px) < (a.w + tw) / 2 && Math.abs(a.y - py) < 17)) continue;
        if (hit.some(a => Math.abs(a.x - px) < tw / 2 + a.r + 1 && Math.abs(a.y - py + 4) < a.r + 9)) continue;
        if (py > h - (wide() ? 152 : 114) && px - tw / 2 < (wide() ? 268 : 211)) continue;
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
    .parks ? '<span><i class="plant"></i>' + L('公园', 'Parks') + '</span>' : '') + (st.stations && z >= 12.65 ?
    '<span><i class="symbolkey s"></i>' + L('车站', 'Stations') + '</span>' : '') + '</div>';
  if (tab === 'detail' && marked) keys = '';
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
  if (tab === 'places' || (tab === 'pick' && fromGyms())) lg = '<b><i class="symbolkey"></i>' + L('攀岩馆', 'Climbing gyms') + ' · ' +
    visibleGyms().length + '</b>' + (pins.some(t => t.group) ? '<div class="muted">' + L('点数字展开附近场馆', 'Tap a number to zoom in') +
      '</div>' : '');
  if (tab === 'parks') lg = '<b><i class="plant"></i>' + L('公园与花园', 'Parks & gardens') + '</b><div class="muted">' + L('放大查看相邻地点',
    'Zoom in for more pins') + '</div>';
  if (tab === 'routes') lg = '<b>' + modeName() + '</b><div class="muted">' + (!
    plans.length ? (readyPair() ? L('已标出起终点', 'Start & end shown') : L('搜索或点地图选点', 'Search or tap the map')) : (mode ===
      'transit' ? L('紫色乘车 · 绿虚线步行', 'Purple transit · dashed walk') : L('绿虚线为所选路线', 'Dashed green path')) + (
      plans.length > 1 ? L(' · 灰色备选', ' · grey alternatives') : '')) + '</div>';
  if ($('legend').innerHTML !== lg) $('legend').innerHTML = lg;
}

function zoomAt(x, y, dz) {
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
  startPos, prevGap = 0;
cv.onpointerdown = e => {
  if (e.button !== 0) return;
  cv.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, pos(e));
  startPos = pos(e);
  moved = pointers.size > 1;
  prevGap = 0
};
cv.onpointermove = e => {
  let q = pos(e),
    p = pointers.get(e.pointerId);
  if (!p) {
    cv.style.cursor = st.choro || pins.some(t => Math.hypot(q[0] - t.x, q[1] - t.y) < t.r + 5) ? 'pointer' : 'grab';
    return
  }
  if (Math.hypot(q[0] - startPos[0], q[1] - startPos[1]) > 4) moved = true;
  pointers.set(e.pointerId, q);
  if (pointers.size === 2) {
    let [a, b] = [...pointers.values()], gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (prevGap && gap) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.log2(gap / prevGap));
    prevGap = gap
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
  moved = true;
  pointers.delete(e.pointerId)
};
cv.onpointerup = e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (moved || pointers.size) return;
  let [x, y] = pos(e), p = pins.filter(t => Math.hypot(t.x - x, t.y - y) < t.r + 7).sort((a, b) => Math.hypot(a.x - x, a.y - y) -
    Math.hypot(b.x - x, b.y - y))[0];
  if (p?.group) {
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
  if (['+', '=', '-'].includes(e.key)) zoomAt(w / 2, h / 2, e.key === '-' ? -1 : 1)
};
$('zin').onclick = () => zoomAt(w / 2, h / 2, 1);
$('zout').onclick = () => zoomAt(w / 2, h / 2, -1);
$('center').onclick = () => {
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
      x: fromX(X),
      y: fromY(Y)
    },
    arr = parks.map((p, i) => [p, i, dist(p, ref)]).sort((a, b) => parkSort === 'az' ? a[0].n.localeCompare(b[0].n) : a[2] - b[2]);
  return '<section><div class="topline"><h2>' + L('公园', 'Parks') + ' <small>' + parks.length + '</small></h2>' + btn(L('查看全图',
      'Show all'), 'parkfit', 'subtle') + '</div><div class="seg">' + btn(L('按距离', 'Distance'), 'parknear', parkSort === 'near' ?
      'chosen' : '') + btn(L('按名称', 'A–Z'), 'parkaz', parkSort === 'az' ? 'chosen' : '') + '</div><div class="hint">' + (
      parkSort === 'near' ? L('直线距离 · 从 ', 'Straight line from ') + (ref.n ? picked(ref) : L('所选地图中心', 'selected map centre')) : ''
      ) + '</div>' + arr.map(([p, i]) => btn('<i class="plant"></i><div class="grow"><strong>' + esc(p.n) + '</strong><small>' +
      esc(p.addr.split(' · ')[0]) + '</small></div><span class="dist muted">' + (parkSort === 'near' ? nearest(p, ref) : '›') +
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
    if (st.b < -11) {
      st.a = 0;
      st.b = 11;
      toast(L('分区表采用 2025.11 至 2026.10', 'Borough range set to Nov 2025 – Oct 2026'))
    } else if (st.a < -11) {
      st.a = -11;
      toast(L('分区记录从 2024.12 开始', 'Borough data starts in Dec 2024'))
    }
    if (st.area < 0 && !prior) fit(bounds.flat(2), wide() ? 48 : 26)
  } else if (prior) {
    st.b = Math.min(st.b, 11);
    st.a = Math.min(st.b, st.a)
  }
  refresh()
}

function street() {
  if (!st.choro) return;
  st.choro = false;
  st.cat = 0;
  st.b = Math.min(st.b, 11);
  st.a = Math.min(st.b, st.a);
  recalc()
}

function mapPanel() {
  let ch = st.choro,
    title = ch ? L('个人财物抢劫', 'Personal robbery') : metric(),
    scope = ch && st.area < 0 ? L('32 区合计', '32 boroughs') : areaText();
  const v = ch ? (st.area < 0 ? totalMPS() : mpsCount(st.area)) : total,
    prev = v === null ? null : priorTotal();
  let den = st.area < 0 ? M.denom.reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]) : M.denom[st.area];
  let s = '<section class="first"><div class="hero" aria-live="polite"><div class="row space"><h3>' + esc(scope) + ' · ' + title +
    '</h3>' + btn(L('重置', 'Reset'), 'reset', 'subtle') + '</div><div class="row space"><div>' + (v === null ? '<strong>' + L(
      '暂无分区数据', 'No borough data') + '</strong>' : '<span class="num">' + fmt(v) + '</span><span class="amount">' + L('起',
      'reports') + '</span>') + '</div>' + trend(v, prev) + '</div>' + (v === null ? '' : columnChart(monthSeries()));
  if (ch) s += '<p>' + (st.area >= 0 && v !== null ? L('每平方公里月均 ', 'Monthly average per km² · ') + '<b>' + density(st.area).toFixed(
    2) + '</b>' : L('颜色越深，每平方公里月均案件越多。', 'Darker areas have more reports per km² per month.')) + '</p>';
  else s += '<div class="homecompare">' + compareButton() + '</div>';
  s += '</div><label for="category" class="label">' + L('查看类别', 'Category') + '</label>' + categoryPicker();
  if (ch) s += '<div class="hint">' + L('以暴力或威胁夺取个人财物。点选行政区查看数字。',
    'Taking personal property by force or threat. Select a borough for counts.') + '</div>';
  s += periodControls() + '<label for="area" class="label">' + L('区域', 'Borough') + '</label>' + regionPicker() + (ch && st.area >=
    0 && v !== null ? btn(L('查看选区', 'View wards'), 'wards', 'subtle') : '') + '</section>';
  s += '<section class="layersbox"><div class="row space"><h3 style="margin:0">' + L('地图显示', 'Map layers') + '</h3>' + (ch ? '' :
    checks('heat', L('案件分布', 'Reports'))) + '</div>';
  if (!ch) s += '<div class="markerbar">' + checks('markers', L('攀岩馆', 'Gyms')) + checks('parks', L('公园', 'Parks')) + checks(
    'stations', L('交通站点', 'Stations')) + '</div>';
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
  return s + '</section>'
}

function selectPlace(p, fly = true) {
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
  if (marked) {
    clearPair();
    detailsReturn = 'map';
    priorView = null
  }
  if (tab !== 'detail') {
    detailsReturn = tab;
    priorView = viewState();
    priorView.choro = st.choro;
    priorView.a = st.a;
    priorView.b = st.b;
  }
  let ch = st.choro;
  street();
  cancelRequest();
  mixRadius = 0;
  selected = toKnown(p);
  focus = true;
  if (st.area !== -1) {
    st.area = -1;
    recalc()
  }
  if (ch) toast(L('周边采用街道抢劫记录 · ', 'Street robbery reports · ') + range());
  togglePanel(false);
  if (fly) focusPoint(selected);
  setTab('detail')
}

function focusPoint(p) {
  let mw = w,
    mh = h;
  if (typeof window !== 'undefined') {
    let r = $('map').getBoundingClientRect();
    mw = r.width;
    mh = r.height
  }
  center(p, Math.max(12.5, Math.min(15.6, Math.log2(Math.max(175, Math.min(mw - 24, mh - 83)) * 40075017 * .622 / (2200 * 256)))),
    16)
}

function setTab(t) {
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
      x: fromX(X),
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
  let v = priorView;
  priorView = null;

  if (v?.choro) {
    st.choro = true;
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
  let address = park ? p.addr : p.addr || labelType(p.kind) + ' · ' + p.y.toFixed(5) + ' , ' + p.x.toFixed(5);
  let s = '<section class="detailtitle"><div class="topline">' + btn('‹ ' + ({
      places: L('攀岩馆', 'Gyms'),
      parks: L('公园', 'Parks'),
      map: L('地图', 'Map'),
      routes: L('路线', 'Routes')
    } [detailsReturn] || L('地图', 'Map')), 'back', 'subtle') + starButton(p) + '</div><h2>' + esc(kindName(p)) +
    '</h2><p class="muted">' + esc(address) + '</p></section>';
  const note = radiusNote(p);
  if (note) s += '<div class="basis">' + note + '</div>';
  s += '<section class="around"><div class="row space"><strong>' + L('周边记录', 'Nearby reports') + '</strong><small>' + rangeLabel() +
    '</small></div>' + categoryPicker(false);
  s += '<p class="scopeCaption">' + areaCaption(p) + '</p>';
  s += '<div class="metrics">' + v.map((x, j) => '<div><small>' + L(['500 米内', '1 公里内'][j], ['Within 500 m', 'Within 1 km'][j]) +
      (j ? '<span class="included">' + L('含 500 米','incl. 500 m') + '</span>' : '') + '</small><div class="num">' + fmt(x[idx]) + L('<span class="amount">起</span>', '') + '</div>' + trend(x[idx], prior ? countAt(
        p, true)[j][idx] : null) + '</div>').join('') + '</div><div class="row space compareline">' + compareButton('mark') +
    checks('circles', L('显示范围', 'Show rings')) + '</div></section>';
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
    '</small></h2>' + btn(L('查看全图', 'Show all'), 'gymfit', 'subtle') + '</div>' +
    '<div class="row space gymmetric"><div><b>' + metric() + ' · 500 m</b><small>' + rangeLabel() + '</small></div>' + (draft ? '' :
      btn(L('地点对比', 'Compare places'), 'beginpair', 'slim')) + '</div></section>';
  return s + '<section class="gymlist">' + arr.map(p => {
    let n = countAt(p)[0][st.cat];
    return btn('<div class="grow"><strong>' + esc(p.n) + '</strong><small>' + esc(p.area) + (p.basis === 'postcode' ? L(
      ' · 邮编中心', ' · Postcode centre') : '') + '</small></div><div class="gymnumbers"><b>' + fmt(n) + '</b>' + trend(n,
      canCompare() ? countAt(p, true)[0][st.cat] : null) + '</div>', 'place' + P.indexOf(p), 'listrow')
  }).join('') + '</section>'
}

function openDialog(t, body) {
  $('dtitle').textContent = t;
  $('dbody').innerHTML = body;
  if (!$('more').open) $('more').showModal();
  $('more').scrollTop = 0
}
$('close').onclick = () => $('more').close();

function sidebar(preserve = false) {
  $('aside').classList.toggle('readingPlace', tab === 'detail' && !marked);
  $('aside').classList.toggle('readingPair', tab === 'detail' && !!marked);
  let prev = $('content').scrollTop;
  let current = tab === 'pick' && fromGyms() ? 'places' : tab === 'pick' || (tab === 'detail' && marked) ? 'map' : tab ===
    'detail' ? (selected.kind === 'gym' ? 'places' : selected.kind === 'park' ? 'parks' : 'map') : tab;
  document.querySelectorAll('nav button').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === current);
    b.setAttribute('aria-pressed', b.dataset.tab === current)
  });
  let s = '';
  if (tab === 'map') s = mapPanel();
  else if (tab === 'pick') s = pickPanel();
  else if (tab === 'parks') s = parkList();
  else if (tab === 'places') s = gymsPanel();
  else if (tab === 'detail') s = detailsPanel();
  else s = routesPanel();
  if (draft && ['places', 'parks'].includes(tab)) s = '<div class="pinpick"><span>' + promptPair() + '</span>' + btn(L('取消',
    'Cancel'), 'cancelpick', 'subtle') + '</div>' + s;
  $('content').innerHTML = s;
  $('content').scrollTop = preserve ? prev : 0;
  if ($('years')) $('years').ontoggle = () => {
    if ($('years')?.open && $('yearRows')) $('yearRows').innerHTML = (marked && !same(marked, selected) ? [marked, selected] : [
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
  const msg = L('个人财物抢劫 · 截至各月的前 12 个月', 'Personal robbery · 12 months ending in each month');
  openDialog(borough[i] + ' · ' + L('选区', 'Wards'), '<section><p>' + msg + '</p><table class="annual"><tr><th>' + L('选区', 'Ward') +
    '</th><th>2026-10</th><th>2026-11</th></tr>' + rows.map(r => '<tr><td>' + esc(r[1]) + (r[0].length > 1 ? ' *' : '') +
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
  openDialog(L('数据来源', 'Sources') + ' · v0.9.2', '<section><h3>' + L('伦敦街道记录', 'Street reports') + ' · 2023.11 – 2026.10</h3><p>' +
    data + ' · ' + L('伦敦大都会与伦敦金融城两支警队共 ' + count + ' 条记录，含反社会行为。记录地点经过匿名处理。人流量也会影响记录数，不能把它换算成个人遇险概率。',
      'Metropolitan and City of London police. ' + count +
      ' records including antisocial behaviour, with anonymised locations. Counts reflect footfall as well as reported incidents. They do not measure individual risk.'
      ) + '</p><p>' + L('抢劫包括个人和商户。刑事犯罪合计 13 类。车站、公园和场馆统计以标记为中心，包含周边街道。',
      'Robbery includes individuals and businesses. All recorded crime covers 13 categories. Counts around stations, parks and gyms include surrounding streets.'
      ) + '</p></section><section>' +
    block(L('图表与口径', 'Reading the charts'), L(
      '柱状图按月显示记录，点柱查看数值。两地横条共用零起点和同一刻度。1 公里已含 500 米范围。两地圈选重叠时，共同记录会分别计入 A 和 B。环形图按全部刑事犯罪计算，反社会行为另计。同比采用去年相同月份、范围和类别。',
      'Tap a column to see a month. Both places and both radii share one bar scale starting at zero. The 1 km count includes the inner 500 m. Reports in overlapping circles count towards both places. The ring shows the crime mix excluding antisocial behaviour. YoY compares the same months, radius and category one year earlier.'
      )) +
    block(L('行政区与时间范围', 'Boroughs and dates'), met + ' · 2024.12 – 2026.11. ' + L(
      '个人财物抢劫按 32 区单独发布，着色按每平方公里月均记录。伦敦金融城为灰色。周边统计使用街道记录并跨行政区计算。',
      'Personal robbery is a separate series covering 32 boroughs. Colour indicates monthly reports per km². The City of London is grey. Point searches use street records across borough boundaries.'
      )) +
    block(L('地图与覆盖范围', 'Map and coverage'), L('热力图平滑半径约 185 米，受缩放影响。固定网格约 250 米。' + stations +
      ' 个轨道站点使用地图参考点。铁路警察月度数据不全，未计入。2026 年 5 月起刑事毁坏及纵火记录出现突变，解读趋势时请留意。',
      'Heat uses a zoom-limited radius of about 185 m. Grid cells are about 250 m wide. ' + stations +
      ' rail station points are mapped. British Transport Police coverage is incomplete and excluded. Damage and arson figures show a break in May 2026.'
      )) +
    block(L('联网与隐私', 'Connections and privacy'), L(
      '本机保存语言和收藏。底图通过 OpenFreeMap 加载。联网查找会向 Photon 或 Postcodes.io 发送查询内容。路线查询向伦敦交通局发送起终点坐标。打开 Google 地图会发送相应位置。GitHub Pages 会记录访问 IP。',
      'Language and saved places stay in this browser. OpenFreeMap serves the basemap. Online searches send the query to Photon or Postcodes.io. Route searches send start and destination coordinates to TfL. Google Maps receives locations when opened. GitHub Pages logs visitor IP addresses.'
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
  outward = q => /^[a-z]{1,2}\d[a-z\d]?$/i.test(q);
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
  if (p.kind === 'gym') names.push(p.area + ' climbing', p.area + ' climbing gym', p.area + ' bouldering');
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
  return ranked.sort((a, b) => a.rank - b.rank || a.p.n.localeCompare(b.p.n, 'en')).slice(0, 10)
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
  for (let p of list) append(ptName(p), labelType(p.kind) + (isSaved(p) ? ' ★' : ''), () => chooseResult(p));
  if (lookup && q) append(L('联网查找', 'Search online'), q, () => ext(q), 'lookup');
  if (editEnd >= 0) append(L('取消选择', 'Cancel'), '', () => dismissSearch(), 'lookup');
  if (!box.children.length && q) caption(L('没有匹配的伦敦地点', 'No London results'));
  $('q').setAttribute?.('aria-expanded', String(searchRows.length > 0))
}

function localSearch() {
  let q = $('q').value.trim();
  ++searchID;
  if (!q) {
    const list = draft ? [] : saved.slice(0, 6);
    if (!list.length) {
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
    const p = {n, x, y, kind:'place'};
    if (!coverage(p).inside) continue;
    const term = placeTerm(name);
    const rank = term === key ? 0 : term.startsWith(key) ? 1 : term.includes(key) ? 2 : 3;
    if (rank === 0 && local.some(l => dist(p,l) < 250)) continue;
    if (rows.some(row => row.term === term && dist(row.p, p) < 180)) continue;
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
  if (ranked.length && !outward(q) && ranked[0].rank === 0 && ranked[1]?.rank !== 0 && !(ranked[0].p.kind === 'station' && ranked
      .some(v => v.p.kind === 'gym'))) return chooseResult(ranked[0].p);
  localSearch()
}
$('q').oninput = localSearch;
$('q').onfocus = () => {
  localSearch();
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
    'Find destination') : mobile ? L('地点或邮编', window.innerWidth < 380 ? 'Search' : 'Place or postcode') : L('地点、邮编、攀岩馆、公园',
    'Place, postcode, climbing gym or park')
}

// Actions
let dock = 1,
  dragHandle = null,
  suppressClick = false;
const compact = () => typeof window !== 'undefined' && window.matchMedia('(max-width:760px)').matches;

function snap(n) {
  dock = n;
  let sheet = $('aside');
  sheet.classList.toggle('readingPlace', tab === 'detail' && !marked);
  sheet.classList.toggle('readingPair', tab === 'detail' && !!marked);
  sheet.classList.toggle('collapsed', n === 0);
  sheet.classList.toggle('tall', n === 2);
  sheet.style.height = '';
  $('mobile').textContent = n === 0 ? L('展开', 'Show') : L('收起', 'Hide');
  $('handle').setAttribute?.('aria-expanded', String(n > 0));
  if (compact()) resize()
}

function togglePanel(c) {
  snap(c ? 0 : 1)
}
$('mobile').onclick = () => snap(dock === 0 ? 1 : 0);
const grip = $('handle');
grip.onpointerdown = e => {
  if (e.button !== 0 || !compact()) return;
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
  $('aside').style.height = Math.min(dragHandle.large * .79, Math.max(63, dragHandle.h + d)) + 'px'
};
grip.onpointerup = e => {
  if (!dragHandle) return;
  let {
    y,
    h,
    large
  } = dragHandle;
  dragHandle = null;
  if (suppressClick) {
    let frac = (h + y - e.clientY) / large;
    snap(frac < .25 ? 0 : frac < .61 ? 1 : 2);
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
  if (!suppressClick) snap(dock === 1 ? 2 : 1)
};
let beforeDirectory = null;

function navTo(t) {
  if (!draft) {
    if (t === 'places' || t === 'parks') {
      if (tab === 'map') beforeDirectory = {
        ...viewState(),
        choro: st.choro,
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
  cancelRequest();
  beforeDirectory = null;
  mixRadius = 0;
  priorView = null;
  settingsOpen = false;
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
  center({
    x: -.1276,
    y: 51.5074
  }, Math.max(10, Math.min(12.35, Math.log2(Math.max(w, 315) * 360 / (.25 * 256)))))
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
  ]).map((n, i) => btn(n, 'style' + i, 'listrow ' + (i === st.base ? 'active' : ''))).join('') + '</section>')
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
  if (b?.id === 'brand') {
    reset();
    return
  }
  if (b?.dataset?.month != null) {
    readMonth(b);
    return
  }
  if (a === 'mapretry') return retryMap();
  if (b?.id !== 'language' && e.target !== cv && !['zin', 'zout', 'center', 'mobile', 'handle', 'saved'].includes(b?.id) && !a
    ?.startsWith('favgo')) dismissSearch();
  if (b?.dataset.tab) {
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
    snap(1);
    frameDirectory();
    return
  }
  if (a.startsWith('favgo')) {
    let p = saved[i];
    $('q').value = ptName(p);
    return selectPlace(p)
  }
  if (a.startsWith('favremove')) {
    modifySaved(saved[i]);
    return saveList()
  }
  if (a.startsWith('endpoint')) return routePicker(i);
  if (a === 'parkfit') {
    snap(1);
    frameDirectory();
    sidebar()
  } else if (a === 'parknear' || a === 'parkaz') {
    parkSort = a === 'parknear' ? 'near' : 'az';
    if (parkSort === 'near') parkOrigin = {
      x: fromX(X),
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
    let limit = st.choro ? -11 : -24;
    st.b = Math.max(st.b, limit + i - 1);
    st.a = st.b + 1 - i;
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
  if (el.dataset.layer) {
    st[el.dataset.layer] = el.checked;
    if (el.dataset.layer === 'heat') sidebar(true);
    render();
    return
  }

  if (k === 'category') {
    changeCat(i)
  } else if (k === 'from') {
    st.a = i;
    st.b = Math.max(i, st.b);
    refresh()
  } else if (k === 'to') {
    st.b = i;
    st.a = Math.min(i, st.a);
    refresh()
  } else if (k === 'area') boroughSet(i);
};
for (const evt of ['pointerover', 'focusin']) $('content').addEventListener?.(evt, e => readMonth(e.target.closest?.(
  '[data-month]')));
$('about').onclick = info;
$('base').onclick = baseSelect;
$('language').onclick = toggleLang;
$('saved').onclick = saveList;
if (typeof window !== 'undefined') window.addEventListener('resize', () => {
  inputHint();
  if (!compact() && dock !== 1) snap(1)
});
updateHeader();

recalc();
resize();
city();
sidebar();
new ResizeObserver(resize).observe($('map'));
startRenderer();
