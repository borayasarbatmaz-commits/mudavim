import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { App } from '../app.js';
import { S, offerInfo, syncLiveAround, productOf } from '../lib/state.js';
import { catInfo, CATEGORIES } from '../data/catalog.js';
import { $, esc, toast } from './dom.js';
import { setSheet } from './sheet.js';
import { fmtNum } from '../lib/text.js';

const CITY_STYLE = 'https://tiles.openfreemap.org/styles/positron';
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const VOYAGER_RASTER = {
  version: 8,
  glyphs: GLYPHS,
  sources: {
    voyager: {
      type: 'raster',
      tiles: [
        'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
        'https://c.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap katkıcıları, © CARTO',
    },
  },
  layers: [{ id: 'voyager', type: 'raster', source: 'voyager' }],
};

let resultMarkers = [];
let resultItems = [];
let resultOnClick = null;
let selectedPid = null;
let helpMarkers = [];
let extraMarkers = [];
let meMarker = null;
let styleOk = false;

export function initMap() {
  const map = new maplibregl.Map({
    container: 'map', style: CITY_STYLE, center: [S.center[1], S.center[0]], zoom: 14.5, pitch: 20, attributionControl: false,
    pitchWithRotate: true, dragRotate: true, maxZoom: 19,
  });
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Dükkan verisi: OpenStreetMap, Overture/Foursquare' }), 'bottom-left');
  App.map = map;
  const fallback = setTimeout(() => {
    if (!styleOk) {
      console.warn('Vektör şehir haritası yüklenemedi, Voyager şehir görünümü kullanılıyor');
      map.setStyle(VOYAGER_RASTER);
    }
  }, 7500);
  map.on('style.load', () => {
    styleOk = true;
    clearTimeout(fallback);
    addCityBuildings();
    addLayers();
  });
  map.on('error', (e) => {
    if (!styleOk && /style|Failed to fetch|tiles\.openfreemap/i.test(String(e?.error?.message || ''))) {
      clearTimeout(fallback);
      map.setStyle(VOYAGER_RASTER);
    }
  });
  for (const layer of ['places-dots', 'places-labels-feat', 'places-labels-all']) {
    map.on('click', layer, (e) => {
      const f = e.features?.[0];
      if (f) App.openPlace(f.properties.id);
    });
  }
  map.on('mouseenter', 'places-dots', () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', 'places-dots', () => (map.getCanvas().style.cursor = ''));
  map.on('zoomend', () => resultItems.length && renderResultMarkers());
  let liveTimer = null;
  map.on('moveend', () => {
    if (resultItems.length) renderResultMarkers();
    if (map.getZoom() >= 13.8) {
      clearTimeout(liveTimer);
      liveTimer = setTimeout(async () => {
        const c = map.getCenter();
        const b = map.getBounds();
        const r = await syncLiveAround(c.lat, c.lng, { bounds: [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()] });
        if (r.added > 0) refreshPlaces();
      }, 700);
    }
  });
  return map;
}

// Haritada dükkan adı + öne çıkan ürünü (en yüksek puanlı ya da en çok görülen)
function featuredByPlace() {
  const best = new Map();
  for (const o of S.offers.values()) {
    if (o.closed || !o.confirms.length) continue;
    const sc = S.scores?.offer.get(o.key)?.score || 0;
    const w = sc * 2 + Math.min(o.confirms.length, 60) / 12;
    const cur = best.get(o.placeId);
    if (!cur || w > cur.w) best.set(o.placeId, { w, pid: o.productId, sc });
  }
  return best;
}

function shortName(p) {
  const n = p.name || catInfo(p.cat).name;
  return n.length > 26 ? `${n.slice(0, 25)}…` : n;
}

function placesGeo() {
  const feat = featuredByPlace();
  return {
    type: 'FeatureCollection',
    features: S.places.filter((p) => !S.closedPlaces.has(p.id)).map((p) => {
      const f = feat.get(p.id);
      const t = f ? `${productOf(f.pid).name}${f.sc ? ` · ${fmtNum(f.sc)}★` : ''}` : '';
      return {
        type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
        properties: { id: p.id, f: CATEGORIES[p.cat]?.food ? 1 : 0, n: shortName(p), t, r: f ? -Math.round(f.w * 10) : 0 },
      };
    }),
  };
}

function addCityBuildings() {
  const map = App.map;
  try {
    if (!map.getSource('openmaptiles') || map.getLayer('city-buildings-3d')) return;
    const layers = map.getStyle()?.layers || [];
    const labelLayer = layers.find((l) => l.type === 'symbol' && l.layout?.['text-field']);
    map.addLayer({
      id: 'city-buildings-3d',
      source: 'openmaptiles',
      'source-layer': 'building',
      type: 'fill-extrusion',
      minzoom: 14.2,
      paint: {
        'fill-extrusion-color': '#d9dce6',
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], ['get', 'height'], 10],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], ['get', 'min_height'], 0],
        'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 14.2, 0, 15.2, 0.72],
      },
    }, labelLayer?.id);
  } catch { /* stil uyumlu değilse sessizce geç */ }
}

function addLayers() {
  const map = App.map;
  if (!map.getSource('places')) map.addSource('places', { type: 'geojson', data: placesGeo() });
  if (!map.getLayer('places-dots')) {
    map.addLayer({
      id: 'places-dots', type: 'circle', source: 'places', minzoom: 12.5,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 12.5, 3, 15, ['case', ['!=', ['get', 't'], ''], 7, 5], 18, ['case', ['!=', ['get', 't'], ''], 10, 7.5]],
        'circle-color': ['case', ['==', ['get', 'f'], 1], '#ff8f3d', '#5b7cfa'],
        'circle-stroke-color': ['case', ['!=', ['get', 't'], ''], '#1c2251', '#ffffff'], 'circle-stroke-width': 2, 'circle-opacity': 0.95,
      },
    });
  }
  const labelLayout = (extra) => ({
    'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 15, 12, 18, 14],
    'text-anchor': 'top', 'text-offset': [0, 0.9], 'text-max-width': 11, 'text-optional': true,
    'symbol-sort-key': ['get', 'r'], ...extra,
  });
  const labelPaint = { 'text-color': '#1c2251', 'text-halo-color': '#ffffff', 'text-halo-width': 1.8 };
  try {
    if (!map.getLayer('places-labels-feat')) {
      // Yakınlaşınca: dükkan adı + öne çıkan ürünü
      map.addLayer({
        id: 'places-labels-feat', type: 'symbol', source: 'places', minzoom: 14.6, filter: ['!=', ['get', 't'], ''],
        layout: labelLayout({
          'text-field': ['format', ['get', 'n'], {}, '\n', {}, ['get', 't'], { 'font-scale': 0.9, 'text-font': ['literal', ['Noto Sans Regular']], 'text-color': '#c2410c' }],
        }),
        paint: labelPaint,
      });
    }
    if (!map.getLayer('places-labels-all')) {
      // Daha da yakınlaşınca: diğer dükkanların adları
      map.addLayer({
        id: 'places-labels-all', type: 'symbol', source: 'places', minzoom: 16.4, filter: ['==', ['get', 't'], ''],
        layout: labelLayout({ 'text-field': ['get', 'n'], 'text-size': 12 }),
        paint: { ...labelPaint, 'text-color': '#3b4270' },
      });
    }
  } catch (e) {
    console.warn('Etiket katmanı eklenemedi', e);
  }
  if (!map.getSource('route')) map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  if (!map.getLayer('route-casing')) {
    map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0f5d56', 'line-width': 11, 'line-opacity': 0.9 } });
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#14b8a6', 'line-width': 6.5 } });
  }
}

export function refreshPlaces() {
  App.map?.getSource('places')?.setData(placesGeo());
}

export function setRoute(coords) {
  const src = App.map?.getSource('route');
  if (!src) return;
  src.setData(coords ? { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } } : { type: 'FeatureCollection', features: [] });
}

function pinEl({ emoji, cls = '', label = '' }) {
  const el = document.createElement('div');
  el.className = `mpin ${cls}`;
  el.innerHTML = `<div class="b"></div><div class="e">${emoji}</div>${label ? `<div class="s">${esc(label)}</div>` : ''}`;
  return el;
}

function removeResultMarkers() {
  resultMarkers.forEach((m) => m.remove());
  resultMarkers = [];
}

function lvRank(r) {
  if (r.kind === 'offer') return r.inf.level.lv;
  if (r.kind === 'place') return 2;
  return 0;
}

function renderResultMarkers() {
  removeResultMarkers();
  const map = App.map;
  if (!map || !resultItems.length) return;
  const zoom = map.getZoom();
  const clusterRadius = zoom >= 17.5 ? 0 : zoom >= 15.5 ? 36 : 44;

  const makeSingle = (r) => {
    const c = catInfo(r.place.cat);
    let cls = 'lv0';
    let label = '';
    if (r.kind === 'offer') {
      cls = `${r.inf.level.cls} ${r.inf.fresh.cls === 'stale' ? 'stale' : ''}`;
      if (r.score) label = `${fmtNum(r.score)}★`;
    } else if (r.kind === 'place') {
      cls = 'lv2';
      if (r.score) label = `${fmtNum(r.score)}★`;
    }
    if (r.place.id === selectedPid) cls += ' sel';
    const el = pinEl({ emoji: c.icon, cls, label });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      resultOnClick?.(r);
    });
    const m = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([r.place.lon, r.place.lat]).addTo(map);
    m._pid = r.place.id;
    resultMarkers.push(m);
  };

  if (!clusterRadius) {
    resultItems.forEach(makeSingle);
    return;
  }

  // Seçili pin daima tek ve en üstte kalır; geri kalanlar ekran mesafesine göre kümelenir
  const clusters = [];
  let selectedItem = null;
  for (const r of resultItems) {
    if (r.place.id === selectedPid) {
      selectedItem = r;
      continue;
    }
    const pt = map.project([r.place.lon, r.place.lat]);
    let hit = null;
    for (const cl of clusters) {
      const dx = pt.x - cl.x;
      const dy = pt.y - cl.y;
      if (dx * dx + dy * dy <= clusterRadius * clusterRadius) {
        hit = cl;
        break;
      }
    }
    if (hit) hit.items.push(r);
    else clusters.push({ x: pt.x, y: pt.y, items: [r] });
  }

  for (const cl of clusters) {
    if (cl.items.length === 1) {
      makeSingle(cl.items[0]);
      continue;
    }
    const lat = cl.items.reduce((a, r) => a + r.place.lat, 0) / cl.items.length;
    const lon = cl.items.reduce((a, r) => a + r.place.lon, 0) / cl.items.length;
    const maxLv = Math.max(...cl.items.map(lvRank));
    const el = document.createElement('div');
    el.className = `mcluster lv${maxLv}`;
    el.textContent = String(cl.items.length);
    el.title = `${cl.items.length} yer — yakınlaştırmak için dokun`;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const lats = cl.items.map((r) => r.place.lat);
      const lons = cl.items.map((r) => r.place.lon);
      if (Math.max(...lats) - Math.min(...lats) < 0.0001 && Math.max(...lons) - Math.min(...lons) < 0.0001) {
        map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom() + 2, 18), duration: 500 });
      } else {
        map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: mapPadding(), maxZoom: 18, duration: 500 });
      }
    });
    resultMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([lon, lat]).addTo(map));
  }
  if (selectedItem) makeSingle(selectedItem);
}

export function setResultMarkers(results, onClick) {
  resultItems = [];
  resultOnClick = onClick;
  const seen = new Set();
  let inferN = 0;
  for (const r of results) {
    if (seen.has(r.place.id) || resultItems.length >= 60) continue;
    if (r.kind === 'infer' && inferN++ >= 15) continue;
    seen.add(r.place.id);
    resultItems.push(r);
  }
  renderResultMarkers();
}
export function clearResultMarkers() {
  resultItems = [];
  resultOnClick = null;
  selectedPid = null;
  removeResultMarkers();
}
export function highlightPlace(pid) {
  selectedPid = pid;
  if (resultItems.length) renderResultMarkers();
  else for (const m of resultMarkers) m.getElement().classList.toggle('sel', m._pid === pid);
}

export function setHelpMarkers(list, onClick) {
  helpMarkers.forEach((m) => m.remove());
  helpMarkers = [];
  for (const h of list) {
    const el = document.createElement('div');
    el.className = `hpin ${h.u === 'me' ? 'mine' : ''} ${h.status === 'solved' ? 'solved' : ''}`;
    el.textContent = h.status === 'solved' ? '✓' : '?';
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick(h);
    });
    helpMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([h.lon, h.lat]).addTo(App.map));
  }
}

export function setExtraMarkers(items) {
  extraMarkers.forEach((m) => m.remove());
  extraMarkers = items.map(({ lat, lon, html: h, cls = 'spin', onClick }) => {
    const el = document.createElement('div');
    el.className = cls;
    el.innerHTML = h;
    if (onClick) el.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return new maplibregl.Marker({ element: el }).setLngLat([lon, lat]).addTo(App.map);
  });
}

export function updateMe() {
  if (!S.pos || !App.map) return;
  if (!meMarker) {
    const el = document.createElement('div');
    el.className = 'me-dot';
    el.innerHTML = '<div class="cone" hidden></div>';
    meMarker = new maplibregl.Marker({ element: el, rotationAlignment: 'map' }).setLngLat([S.pos.lon, S.pos.lat]).addTo(App.map);
  }
  meMarker.setLngLat([S.pos.lon, S.pos.lat]);
  const cone = meMarker.getElement().querySelector('.cone');
  if (App.heading != null) {
    cone.hidden = false;
    meMarker.setRotation(App.heading);
  }
}

export function flyTo(lat, lon, zoom = 16) {
  App.map?.flyTo({ center: [lon, lat], zoom, duration: 700, padding: mapPadding() });
}

export function mapPadding() {
  const sheet = $('#sheet');
  const st = sheet?.dataset.state;
  const h = window.innerHeight;
  const bottom = st === 'half' ? h * 0.46 - 62 : st === 'peek' ? 150 : 40;
  return { top: 120, bottom: Math.max(40, bottom), left: 30, right: 30 };
}

export function fitTo(points, customPadding) {
  if (!points.length || !App.map) return;
  if (points.length === 1) return flyTo(points[0][0], points[0][1], 16);
  const lats = points.map((p) => p[0]);
  const lons = points.map((p) => p[1]);
  App.map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: customPadding || mapPadding(), maxZoom: 16.5, duration: 700 });
}

// Haritadan nokta seçtirme (artı işaretiyle)
export function pickLocation(prompt, okText = 'Burayı seç') {
  return new Promise((resolve) => {
    const cross = document.createElement('div');
    cross.className = 'crosshair';
    cross.textContent = '📍';
    const bar = document.createElement('div');
    bar.className = 'pickbar';
    bar.innerHTML = `<p>${esc(prompt)}</p><div class="btns"><button class="btn" data-x>Vazgeç</button><button class="btn primary" data-ok>${esc(okText)}</button></div>`;
    $('#app').append(cross, bar);
    setSheet('hidden');
    const fabs = $('#fabs');
    const chips = $('#quickChips');
    if (fabs) fabs.hidden = true;
    if (chips) chips.hidden = true;
    const done = (v) => {
      cross.remove();
      bar.remove();
      if (fabs) fabs.hidden = false;
      if (chips) chips.hidden = false;
      resolve(v);
    };
    bar.querySelector('[data-x]').onclick = () => done(null);
    bar.querySelector('[data-ok]').onclick = () => {
      const r = $('#map').getBoundingClientRect();
      const c = cross.getBoundingClientRect();
      const pt = App.map.unproject([c.left + c.width / 2 - r.left, c.bottom - r.top - 2]);
      done({ lat: pt.lat, lon: pt.lng });
    };
  });
}

export function noteNoStyle() {
  if (!styleOk) toast('Harita altlığı yüklenemedi, internet bağlantını kontrol et');
}

export { offerInfo };
