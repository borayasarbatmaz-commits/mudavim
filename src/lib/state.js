// Lazım uygulama durumu:
// Önceden paketli + canlı Overpass dükkanları + kendi kendini güncelleyen ürün kütüphanesi
// + stok takibi + biriken çağrılar + 100 seviyeli çift kulvar + esnaf tespiti.
import * as db from './db.js';
import { CATEGORIES, PRODUCT_BY_ID, isFoodProduct } from '../data/catalog.js';
import { analyzeItem, detectSpecialties } from './taxonomy.js';
import { computeScores, isTrusted } from './engine.js';
import { makeSimUsers, generateSim, simHelpNear, simHelpRegional, GLOBAL_LEGENDS, hash, rng } from './sim.js';
import { syncLivePlacesAt, reverseGeocodeArea } from './livePlaces.js';
import { loadIndex, keysAround, keysInBounds, ensureTiles } from './tiles.js';
import { distance } from './geo.js';
import { norm, matchScore } from './text.js';
import {
  XP, levelOf, emptyStats, noteActivity, badgesFrom, pinLevel, freshness, TITLE_RULES,
  bountyInfo, computeTrust, PLACE_CLOSE_REPORTS, PLACE_AUTOCLOSE_REPORTS, MERCHANT_PRODUCT_THRESHOLD,
  MERCHANT_BONUS, MERCHANT_RECOVER,
} from './game.js';

export const DEFAULT_SETTINGS = {
  sim: true,
  geofence: true,
  geofenceM: 50,
  voice: true,
  mode: 'foot',
  onboarded: false,
  knownMahs: [],
  showWorkOnProfile: true,
  lastSearch: null, // { q, t, count }
  trackFilter: 'all', // 'all' | 'product' | 'food'
};

export const S = {
  meta: null,
  places: [],
  placeById: new Map(),
  mahalle: [],
  districts: [],
  center: [40.7735, 29.3955],
  liveArea: { mah: '', district: '', province: 'Kocaeli' },
  liveCount: 0,
  offers: new Map(),
  users: new Map(),
  help: new Map(),
  placeReports: new Map(),
  closedPlaces: new Set(),
  reviewed: new Map(),
  entrances: new Map(),
  customProducts: new Map(),
  learnedCatalog: new Map(), // kullanıcı girdilerinden öğrenilen ürünler
  merchants: new Map(), // placeId -> { role: 'owner'|'staff', placeName, t }
  merchantDismissed: new Set(),
  photos: new Map(),
  events: [],
  me: null,
  settings: { ...DEFAULT_SETTINGS },
  scores: null,
  stats: new Map(),
  titles: new Map(),
  specialties: new Map(),
  placeTop: new Map(),
  pos: null,
  listeners: new Set(),
  locIndex: new Map(), // veri setindeki yerleşim kimliği -> S.mahalle sırası
  pending: [], // dükkanı henüz yüklenmemiş katkılar
  regionalDone: false,
  merchantTL: new Map(),
};

export function onChange(fn) {
  S.listeners.add(fn);
  return () => S.listeners.delete(fn);
}
function emit() {
  for (const fn of S.listeners) fn();
}

let loadPromise = null;
/** Türkiye veri dizinini yükler (kareler sonra konuma göre gelir). */
export async function loadData() {
  if (S.meta) return;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    S.meta = await loadIndex();
  })();
  try {
    await loadPromise;
  } finally {
    loadPromise = null;
  }
}

/** Bir karenin dükkan ve yerleşimlerini duruma ekler, yeni dükkanları döndürür. */
function addTileData(data) {
  for (const [gid, row] of Object.entries(data.l || {})) {
    if (S.locIndex.has(gid)) continue;
    let dIdx = -1;
    if (row[3]) {
      dIdx = S.districts.indexOf(row[3]);
      if (dIdx < 0) {
        dIdx = S.districts.length;
        S.districts.push(row[3]);
      }
    }
    S.locIndex.set(gid, S.mahalle.length);
    S.mahalle.push([row[0], row[1], row[2], dIdx]);
  }
  const fresh = [];
  for (const r of data.p || []) {
    if (S.placeById.has(r[0])) continue;
    const p = { id: r[0], name: r[1], cat: r[2], lat: r[3], lon: r[4], mah: r[5] >= 0 ? (S.locIndex.get(String(r[5])) ?? -1) : -1, addr: r[6], hours: r[7], src: r[8] };
    S.places.push(p);
    S.placeById.set(p.id, p);
    fresh.push(p);
  }
  return fresh;
}

function simUsers() {
  return [...S.users.values()].filter((u) => u.sim);
}

/** Yeni yüklenen dükkanlar için demo topluluk verisi üretir ve bekleyen katkıları uygular. */
function integratePlaces(fresh) {
  if (!fresh.length) return;
  if (S.settings.sim) {
    const sims = simUsers();
    for (const [k, o] of generateSim(fresh, sims)) if (!S.offers.has(k)) S.offers.set(k, o);
    for (const p of fresh) {
      if (hash(p.id) % 211 === 0 && !S.placeReports.has(p.id)) {
        S.placeReports.set(p.id, [1, 2, 3, 4].map((k) => ({ u: `s${k * 3}`, t: Date.now() - 86400000 * (5 - k), kind: 'kapandi', sim: true })));
      }
    }
    if (!S.regionalDone && S.mahalle.length >= 8) {
      S.regionalDone = true;
      for (const h of simHelpRegional(S.mahalle, sims, Date.now(), 16)) if (!S.help.has(h.id)) S.help.set(h.id, h);
    }
  }
  const ids = new Set(fresh.map((p) => p.id));
  const still = [];
  const ready = [];
  for (const ev of S.pending) (ids.has(ev.placeId) ? ready : still).push(ev);
  S.pending = still;
  for (const ev of ready) apply(ev);
}

let recomputeTimer = null;
function scheduleRecompute() {
  clearTimeout(recomputeTimer);
  recomputeTimer = setTimeout(() => {
    recompute();
    emit();
  }, 150);
}

export async function init() {
  S.events = (await db.get('events')) || [];
  S.me = (await db.get('me')) || { nick: '', avatar: null, title: '', createdAt: Date.now() };
  const savedSettings = (await db.get('settings')) || {};
  if (savedSettings.geofenceM === 150) savedSettings.geofenceM = 50;
  S.settings = { ...DEFAULT_SETTINGS, ...savedSettings };
  const learned = (await db.get('learnedCatalog')) || [];
  S.learnedCatalog = new Map(learned.map((p) => [p.id, p]));
  const photoIds = S.events.map((e) => e.photo).filter(Boolean);
  for (const id of photoIds) {
    const d = await db.get(`photo:${id}`);
    if (d) S.photos.set(id, d);
  }
  rebuild();
}

export function meUser() {
  return { id: 'me', nick: S.me?.nick || 'Sen', avatar: S.me?.avatar || null, emoji: '🧭', color: '#FF5A1F', sim: false, baseXp: S.me?.bonusXp || 0 };
}

export function productOf(id) {
  return PRODUCT_BY_ID[id] || S.learnedCatalog.get(id) || S.customProducts.get(id) || { id, name: String(id || '').replace(/^c_/, '').replace(/_/g, ' '), cats: [], syn: [] };
}
export function allProducts() {
  const seen = new Set(Object.keys(PRODUCT_BY_ID));
  const out = [...Object.values(PRODUCT_BY_ID)];
  for (const p of S.learnedCatalog.values()) if (!seen.has(p.id)) { seen.add(p.id); out.push(p); }
  for (const p of S.customProducts.values()) if (!seen.has(p.id)) { seen.add(p.id); out.push(p); }
  return out;
}

export const placeOf = (id) => S.placeById.get(id);
export const userOf = (id) => S.users.get(id) || GLOBAL_LEGENDS.find((g) => g.id === id) || { id, nick: '?', emoji: '👤', color: '#999' };
export const mahName = (i) => (i >= 0 && S.mahalle[i] ? S.mahalle[i][0] : '');
export const districtOfMah = (i) => (i >= 0 && S.mahalle[i] && S.mahalle[i][3] >= 0 ? S.districts[S.mahalle[i][3]] : '');

function getOffer(placeId, productId) {
  const key = `${placeId}|${productId}`;
  let o = S.offers.get(key);
  if (!o) {
    o = { key, placeId, productId, confirms: [], ratings: [], reports: [], stockLog: [], closed: false };
    S.offers.set(key, o);
  }
  return o;
}

export function customProductId(name) {
  return `c_${norm(name).replace(/ /g, '_')}`;
}

/**
 * Kullanıcı girdisinden ürün kütüphanesini otomatik günceller & taksonomi ağacına yerleştirir.
 */
export function learnProduct(name, { productId = null, placeCat = null, persist = true } = {}) {
  const clean = String(name || '').trim();
  if (!clean || clean.length < 2) return null;
  const id = productId || customProductId(clean);
  if (PRODUCT_BY_ID[id]) return PRODUCT_BY_ID[id];
  const tax = analyzeItem(clean, { productId: id, placeCat });
  const existing = S.learnedCatalog.get(id) || S.customProducts.get(id);
  const synSet = new Set([...(existing?.syn || []), norm(clean)]);
  const catSet = new Set([...(existing?.cats || []), ...(placeCat ? [placeCat] : []), ...tax.cats]);
  const item = {
    id,
    name: existing?.name || clean,
    cats: [...catSet].slice(0, 6),
    syn: [...synSet].slice(0, 8),
    track: tax.track,
    taxonomy: tax,
    learned: true,
    uses: (existing?.uses || 0) + 1,
    updatedAt: Date.now(),
  };
  S.customProducts.set(id, item);
  S.learnedCatalog.set(id, item);
  if (persist) {
    db.set('learnedCatalog', [...S.learnedCatalog.values()]).catch(() => {});
  }
  return item;
}

function ensureCustom(productId, name, place) {
  if (!productId || PRODUCT_BY_ID[productId]) return;
  if (!S.customProducts.has(productId)) {
    learnProduct(name || productId.replace(/^c_/, '').replace(/_/g, ' '), { productId, placeCat: place?.cat || null, persist: false });
  }
}

export function rebuild() {
  S.offers = new Map();
  S.help = new Map();
  S.placeReports = new Map();
  S.closedPlaces = new Set();
  S.reviewed = new Map();
  S.entrances = new Map();
  S.merchants = new Map();
  S.merchantDismissed = new Set();
  S.customProducts = new Map(S.learnedCatalog);
  const keepPlaces = S.places.filter((p) => !p.user);
  S.placeById = new Map(keepPlaces.map((p) => [p.id, p]));
  S.places = keepPlaces;

  const sims = makeSimUsers(S.mahalle.length);
  S.users = new Map(sims.map((u) => [u.id, u]));
  S.users.set('me', meUser());
  if (S.settings.sim) {
    S.offers = generateSim(S.places, sims);
    for (const h of simHelpNear(S.center[0], S.center[1], sims, Date.now(), 6)) S.help.set(h.id, h);
    S.regionalDone = S.mahalle.length >= 8;
    if (S.regionalDone) for (const h of simHelpRegional(S.mahalle, sims, Date.now(), 16)) if (!S.help.has(h.id)) S.help.set(h.id, h);
    if (S.pos) for (const h of simHelpNear(S.pos.lat, S.pos.lon, sims, Date.now(), 5)) if (!S.help.has(h.id)) S.help.set(h.id, h);
    // demo onay kuyruğu için birkaç dükkana 4 bildirim (kullanıcı 5.yi yapınca kuyruğa düşer)
    for (const p of S.places) {
      if (hash(p.id) % 211 === 0) {
        S.placeReports.set(p.id, [
          { u: 's3', t: Date.now() - 86400000 * 4, kind: 'kapandi', sim: true },
          { u: 's9', t: Date.now() - 86400000 * 3, kind: 'kapandi', sim: true },
          { u: 's11', t: Date.now() - 86400000 * 2, kind: 'kapandi', sim: true },
          { u: 's15', t: Date.now() - 86400000, kind: 'kapandi', sim: true },
        ]);
      }
    }
  }
  S.pending = [];
  for (const ev of S.events) apply(ev);
  recompute();
}

/**
 * Çevredeki dükkanları yükler: önce Türkiye veri karelerinden, kare verisi yoksa canlı OpenStreetMap'ten.
 * bounds verilirse haritada görünen alan yüklenir.
 */
export async function syncLiveAround(lat, lon, { updateArea = false, radiusM = 2200, bounds = null } = {}) {
  let fresh = [];
  let tilesOk = false;
  if (S.meta) {
    const keys = bounds ? keysInBounds(...bounds) : keysAround(lat, lon, radiusM);
    try {
      const r = await ensureTiles(keys, (key, data) => fresh.push(...addTileData(data)));
      tilesOk = r.failed < keys.length || !r.requested;
    } catch { /* ağ hatası */ }
  }
  let res = { added: fresh.length };
  integratePlaces(fresh);
  if (fresh.length) scheduleRecompute();
  // Veri karesi yoksa / ulaşılamıyorsa canlı haritaya düş
  const near = S.places.some((p) => Math.abs(p.lat - lat) < 0.01 && Math.abs(p.lon - lon) < 0.013);
  if (!near && (!S.meta || !tilesOk)) {
    try {
      res = await syncLivePlacesAt(lat, lon, S, nearestMah);
      if (res.added > 0) {
        S.liveCount += res.added;
        scheduleRecompute();
      }
    } catch { /* ignore */ }
  }
  if (updateArea) {
    const area = await reverseGeocodeArea(lat, lon);
    if (area) {
      S.liveArea = {
        mah: area.mah || S.liveArea.mah,
        district: area.district || S.liveArea.district,
        province: area.province || S.liveArea.province,
      };
      emit();
    }
  }
  return { added: res.added || 0 };
}

export function addNearbyHelp(lat, lon, notify = true) {
  if (!S.settings.sim) return;
  const sims = [...S.users.values()].filter((u) => u.sim);
  const added = new Set();
  for (const h of simHelpNear(lat, lon, sims, Date.now(), 5)) {
    if (!S.help.has(h.id)) {
      S.help.set(h.id, h);
      added.add(h.id);
    }
  }
  if (added.size) {
    for (const ev of S.events) if (added.has(ev.helpId)) apply(ev);
    if (notify) {
      recompute();
      emit();
    }
  }
}

/**
 * Aynı çevrede (10 km içinde) benzer bir açık çağrı varsa döndürür (çağrı birikmesi için).
 */
export function findMatchingHelp(text, lat, lon, productId = null) {
  const qn = norm(text);
  if (qn.length < 2) return null;
  let best = null;
  let bestScore = 0;
  for (const h of S.help.values()) {
    if (h.status !== 'open') continue;
    const d = distance(lat, lon, h.lat, h.lon);
    if (d > 10000) continue;
    let s = matchScore(qn, norm(h.text));
    if (productId && h.productId && productId === h.productId) s = Math.max(s, 0.92);
    if (s >= 0.72 && s > bestScore) {
      bestScore = s;
      best = { help: h, score: s, d };
    }
  }
  return best;
}

function apply(ev) {
  const place = ev.placeId ? S.placeById.get(ev.placeId) : null;
  if (ev.placeId && !place && (ev.type === 'confirm' || ev.type === 'stock' || ev.type === 'rate')) {
    S.pending.push(ev); // dükkanın karesi yüklenince uygulanır
    return;
  }
  switch (ev.type) {
    case 'confirm': {
      if (!place) return;
      ensureCustom(ev.productId, ev.name, place);
      const o = getOffer(ev.placeId, ev.productId);
      const stock = ev.stock != null && ev.stock !== '' ? Math.max(0, Number(ev.stock)) : null;
      o.confirms.push({ u: 'me', t: ev.t, photo: ev.photo || null, note: ev.note || '', price: ev.price || '', stock });
      if (stock != null) {
        o.stockLog.push({ u: 'me', t: ev.t, count: stock, delta: null, note: ev.note || `${stock} adet görüldü` });
      }
      break;
    }
    case 'stock': {
      if (!place) return;
      ensureCustom(ev.productId, ev.name, place);
      const o = getOffer(ev.placeId, ev.productId);
      const count = Math.max(0, Number(ev.count));
      o.stockLog.push({ u: 'me', t: ev.t, count, delta: ev.delta ?? null, note: ev.note || '' });
      if (!o.confirms.length) {
        o.confirms.push({ u: 'me', t: ev.t, note: ev.note || `Stok: ${count} adet`, stock: count });
      }
      break;
    }
    case 'rate': {
      if (!place) return;
      ensureCustom(ev.productId, ev.name, place);
      const o = getOffer(ev.placeId, ev.productId);
      o.ratings = o.ratings.filter((x) => x.u !== 'me');
      o.ratings.push({ u: 'me', r: ev.r, t: ev.t, text: ev.text || '', photo: ev.photo || null });
      break;
    }
    case 'reportOffer':
    case 'simReport': {
      const o = S.offers.get(ev.key);
      if (o) o.reports.push({ u: ev.u || 'me', t: ev.t, sim: ev.type === 'simReport' });
      else S.pending.push({ ...ev, placeId: ev.key.split('|')[0] });
      break;
    }
    case 'reportPlace': {
      const arr = S.placeReports.get(ev.placeId) || [];
      arr.push({ u: 'me', t: ev.t, kind: ev.kind });
      S.placeReports.set(ev.placeId, arr);
      if (arr.length >= PLACE_AUTOCLOSE_REPORTS && !(S.reviewed.get(ev.placeId) >= ev.t)) {
        S.closedPlaces.add(ev.placeId);
      }
      break;
    }
    case 'help': {
      const tax = ev.taxonomy || analyzeItem(ev.text, { productId: ev.productId });
      S.help.set(ev.id, {
        id: ev.id,
        u: 'me',
        lat: ev.lat,
        lon: ev.lon,
        mah: nearestMah(ev.lat, ev.lon),
        text: ev.text,
        productId: ev.productId || null,
        taxonomy: tax,
        waiters: 1,
        waiterIds: ['me'],
        t: ev.t,
        answers: [],
        status: 'open',
      });
      break;
    }
    case 'waitHelp': {
      const h = S.help.get(ev.helpId);
      if (!h) return;
      h.waiterIds ||= [];
      if (!h.waiterIds.includes('me')) {
        h.waiterIds.push('me');
        h.waiters = (h.waiters || 1) + 1;
      }
      break;
    }
    case 'answer': {
      let h = S.help.get(ev.helpId);
      if (!h && ev.req) {
        h = { ...ev.req, answers: [], status: 'open', waiterIds: ev.req.waiterIds || [] };
        S.help.set(h.id, h);
      }
      if (!h || h.answers.some((a) => a.id === ev.id)) return;
      const stock = ev.stock != null && ev.stock !== '' ? Math.max(0, Number(ev.stock)) : null;
      h.answers.push({ id: ev.id, u: 'me', placeId: ev.placeId, note: ev.note || '', stock, t: ev.t, status: 'pending' });
      break;
    }
    case 'simAnswer': {
      const h = S.help.get(ev.helpId);
      if (!h || h.answers.some((a) => a.id === ev.id)) return;
      h.answers.push({ id: ev.id, u: ev.u, placeId: ev.placeId, note: ev.note || '', stock: ev.stock ?? null, t: ev.t, status: 'pending', sim: true });
      break;
    }
    case 'simResolve':
    case 'resolve': {
      const h = S.help.get(ev.helpId);
      const a = h?.answers.find((x) => x.id === ev.answerId);
      if (!a || a.status !== 'pending') return;
      a.status = ev.ok ? 'ok' : 'wrong';
      if (ev.ok) {
        h.status = 'solved';
        const pid = h.productId || customProductId(h.text);
        const pl = S.placeById.get(a.placeId);
        ensureCustom(pid, h.text, pl);
        if (pl) {
          const o = getOffer(a.placeId, pid);
          o.confirms.push({ u: h.u, t: ev.t, note: a.note || 'Çağrı sonucu bulundu', stock: a.stock ?? null, viaHelp: true });
          if (a.stock != null) o.stockLog.push({ u: a.u, t: ev.t, count: a.stock, delta: null, note: 'Çağrı cevabıyla stok girildi' });
        }
      }
      break;
    }
    case 'merchantClaim': {
      if (ev.role === 'none') {
        S.merchantDismissed.add(ev.placeId);
        S.merchants.delete(ev.placeId);
      } else {
        S.merchants.set(ev.placeId, { role: ev.role, placeName: ev.placeName || place?.name || 'Dükkan', t: ev.t });
      }
      break;
    }
    case 'addPlace': {
      const p = { ...ev.place, user: true };
      if (!S.placeById.has(p.id)) {
        S.places.push(p);
        S.placeById.set(p.id, p);
      }
      break;
    }
    case 'entrance':
      S.entrances.set(ev.placeId, { lat: ev.lat, lon: ev.lon, u: 'me', t: ev.t });
      break;
    case 'admin': {
      if (ev.kind === 'offer') {
        const o = S.offers.get(ev.id);
        if (o && ev.decision === 'close') o.closed = true;
      } else if (ev.decision === 'close') S.closedPlaces.add(ev.id);
      else S.closedPlaces.delete(ev.id);
      S.reviewed.set(ev.id, ev.t);
      break;
    }
    default:
  }
}

export async function addEvent(ev) {
  ev.t = ev.t || Date.now();
  const before = myProgress();
  // Kütüphane otomatik öğrenme
  if ((ev.type === 'confirm' || ev.type === 'rate' || ev.type === 'stock') && ev.name) {
    const pl = S.placeById.get(ev.placeId);
    learnProduct(ev.name, { productId: ev.productId, placeCat: pl?.cat || null, persist: true });
  } else if (ev.type === 'help' && ev.text) {
    learnProduct(ev.text, { productId: ev.productId || customProductId(ev.text), persist: true });
  }

  S.events.push(ev);
  apply(ev);
  recompute();
  await db.set('events', S.events);
  const after = myProgress();

  // Aynı dükkanda 5+ ürün/stok girdisi tespiti -> Esnaf / Çalışan sorusu tetikle
  let askMerchantPlaceId = null;
  if (ev.placeId && (ev.type === 'confirm' || ev.type === 'stock' || ev.type === 'rate')) {
    const prodSet = after.stats.perPlaceProducts.get(ev.placeId);
    const totalHere = after.stats.perPlace.get(ev.placeId) || 0;
    const qualified = (prodSet && prodSet.size >= MERCHANT_PRODUCT_THRESHOLD) || totalHere >= MERCHANT_PRODUCT_THRESHOLD + 1;
    if (qualified && !S.merchants.has(ev.placeId) && !S.merchantDismissed.has(ev.placeId)) {
      askMerchantPlaceId = ev.placeId;
    }
  }

  emit();
  return {
    xp: after.xp - before.xp,
    levelUp: after.level.n > before.level.n ? after.level : null,
    newBadges: [...after.badges].filter((b) => !before.badges.has(b)),
    newTitles: after.titles.filter((t) => !before.titles.includes(t)),
    askMerchantPlaceId,
  };
}

export async function savePhoto(dataUrl) {
  const id = `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  S.photos.set(id, dataUrl);
  await db.set(`photo:${id}`, dataUrl);
  return id;
}

export async function saveMe(patch) {
  S.me = { ...S.me, ...patch };
  await db.set('me', S.me);
  S.users.set('me', meUser());
  recompute();
  emit();
}

export async function saveSettings(patch, rebuildNeeded = false) {
  S.settings = { ...S.settings, ...patch };
  await db.set('settings', S.settings);
  if (rebuildNeeded) rebuild();
  emit();
}

export async function resetAll() {
  await db.clearAll();
  S.events = [];
  S.photos.clear();
  S.learnedCatalog.clear();
  S.me = { nick: '', avatar: null, title: '', createdAt: Date.now() };
  S.settings = { ...DEFAULT_SETTINGS, onboarded: false };
  rebuild();
  emit();
}

// ---- türetilmiş bilgiler -------------------------------------------------

export function offerInfo(o) {
  const count = o.confirms.length;
  let lastT = 0;
  let latestStock = null;
  for (const c of o.confirms) {
    if (c.t > lastT) lastT = c.t;
    if (c.stock != null && (!latestStock || c.t >= latestStock.t)) {
      latestStock = { count: c.stock, t: c.t, u: c.u, note: c.note || '' };
    }
  }
  const stockLog = [...(o.stockLog || [])].sort((a, b) => b.t - a.t);
  if (stockLog.length && (!latestStock || stockLog[0].t >= latestStock.t)) {
    latestStock = { count: stockLog[0].count, t: stockLog[0].t, u: stockLog[0].u, note: stockLog[0].note || '' };
    if (stockLog[0].t > lastT) lastT = stockLog[0].t;
  }
  const openReps = o.reports.filter((r) => r.t > lastT);
  const reportsOpen = openReps.length;
  const reportsLast = openReps.reduce((m, r) => Math.max(m, r.t), 0);
  return {
    count,
    last: lastT,
    level: pinLevel(count),
    fresh: freshness(lastT),
    score: S.scores?.offer.get(o.key),
    stock: latestStock,
    stockLog,
    reportsOpen,
    reportsLast,
    ratings: o.ratings.length,
    photos: [...o.confirms, ...o.ratings].filter((x) => x.photo).map((x) => x.photo),
  };
}

export function storeScore(placeId) {
  return S.scores?.store.get(placeId);
}

export function offersAt(placeId) {
  const out = [];
  for (const o of S.offers.values()) if (o.placeId === placeId && !o.closed) out.push(o);
  return out;
}

export function adminQueue() {
  const q = [];
  for (const o of S.offers.values()) {
    if (o.closed) continue;
    const inf = offerInfo(o);
    const lastRep = Math.max(0, ...o.reports.map((r) => r.t));
    if (inf.reportsOpen >= 3 && !(S.reviewed.get(o.key) >= lastRep)) q.push({ kind: 'offer', id: o.key, o, inf });
  }
  for (const [pid, reps] of S.placeReports) {
    const lastRep = Math.max(0, ...reps.map((r) => r.t));
    if (reps.length >= PLACE_CLOSE_REPORTS && !(S.reviewed.get(pid) >= lastRep)) q.push({ kind: 'place', id: pid, reps, autoClosed: S.closedPlaces.has(pid) });
  }
  return q;
}

// Ürün + dükkan türü başına sınıflandırma bir kez hesaplanır (kalabalık semtlerde binlerce teklif var)
const TAX_CACHE = new Map();

function recompute() {
  S.scores = computeScores(S.offers, (key) => S.offers.get(key).placeId);
  const stats = new Map();
  const st = (u) => stats.get(u) || stats.set(u, emptyStats()).get(u);
  const placeCount = new Map();
  const bump = (pid, u, n = 1) => {
    const m = placeCount.get(pid) || placeCount.set(pid, new Map()).get(pid);
    m.set(u, (m.get(u) || 0) + n);
  };
  S.merchantTL = new Map();
  for (const pid of S.merchants.keys()) S.merchantTL.set(pid, merchantTimeline(pid));
  const addXp = (u, pts, track, placeId = null, t = Date.now()) => {
    const s = st(u);
    const mult = u === 'me' && placeId && merchantActiveAt(placeId, t) ? 1 + MERCHANT_BONUS : 1;
    const val = Math.round(pts * mult);
    s.xp += val;
    if (track === 'food') s.foodXp += val;
    else s.productXp += val;
  };
  const noteDomain = (u, domId, weight = 1) => {
    if (!domId) return;
    const s = st(u);
    s.domains.set(domId, (s.domains.get(domId) || 0) + weight);
  };

  for (const o of S.offers.values()) {
    const place = S.placeById.get(o.placeId);
    const pr = productOf(o.productId);
    const food = isFoodProduct(pr) || !!(place && CATEGORIES[place.cat]?.food);
    const track = food ? 'food' : 'product';
    const tk = `${o.productId}|${place?.cat || ''}`;
    let tax = pr.taxonomy || TAX_CACHE.get(tk);
    if (!tax) TAX_CACHE.set(tk, (tax = analyzeItem(pr.name, { productId: o.productId, placeCat: place?.cat })));

    let first = null;
    for (const c of o.confirms) if (!first || c.t < first.t) first = c;
    for (const c of o.confirms) {
      const s = st(c.u);
      s.confirms++;
      if (c.photo) s.photos++;
      if (c === first) s.newPins++;
      noteActivity(s, place, c.t, o.productId);
      noteDomain(c.u, tax.domainId, 1);
      bump(o.placeId, c.u);
      if (c.u === 'me') {
        addXp('me', XP.confirm + (c.photo ? XP.photo : 0) + (c === first ? XP.newPin : 0), track, o.placeId, c.t);
      }
    }
    for (const sl of o.stockLog || []) {
      const s = st(sl.u);
      s.stockUpdates++;
      noteActivity(s, place, sl.t, o.productId);
      if (sl.u === 'me') addXp('me', XP.stockUpdate, track, o.placeId, sl.t);
    }
    for (const r of o.ratings) {
      const s = st(r.u);
      s.rates++;
      if (food) s.foodRates++;
      if (r.photo) s.photos++;
      noteActivity(s, place, r.t, o.productId);
      noteDomain(r.u, tax.domainId, 1);
      bump(o.placeId, r.u);
      if (r.u === 'me') {
        addXp('me', XP.rate + ((r.text || '').length >= 15 ? XP.longText : 0) + (r.photo ? XP.photo : 0), track, o.placeId, r.t);
      }
    }
    for (const r of o.reports) {
      st(r.u).reports++;
      if (r.u === 'me') addXp('me', XP.report, track);
    }
  }
  for (const reps of S.placeReports.values()) {
    for (const r of reps) {
      st(r.u).reports++;
      if (r.u === 'me') addXp('me', XP.report, 'product');
    }
  }

  for (const h of S.help.values()) {
    const tax = h.taxonomy || analyzeItem(h.text, { productId: h.productId });
    const track = tax.track;
    st(h.u).helpsAsked++;
    if (h.u === 'me') addXp('me', XP.help, track);
    if ((h.waiterIds || []).includes('me') && h.u !== 'me') addXp('me', XP.waitHelp, track);

    const bInfo = bountyInfo(h);
    for (const a of h.answers) {
      const s = st(a.u);
      s.answers++;
      noteDomain(a.u, tax.domainId, 2);
      if (a.u === 'me') addXp('me', XP.answer, track, a.placeId, a.t);
      if (a.status === 'ok') {
        s.accepted++;
        if (bInfo.isSavior) s.saviorSolved++;
        const pl = S.placeById.get(a.placeId);
        for (let k = 0; k < 3; k++) noteActivity(s, pl, a.t, h.productId);
        noteDomain(a.u, tax.domainId, 4);
        if (pl) bump(pl.id, a.u, 3);
        if (a.u === 'me') addXp('me', bInfo.xp, track, a.placeId, a.t);
      } else if (a.status === 'wrong') {
        s.rejected++;
      }
    }
  }

  for (const p of S.places) {
    if (p.user) {
      st('me').addedPlaces++;
      addXp('me', XP.addPlace, CATEGORIES[p.cat]?.food ? 'food' : 'product');
    }
  }
  const myEntr = [...S.entrances.values()].filter((e) => e.u === 'me').length;
  if (myEntr) addXp('me', myEntr * XP.entrance, 'product');

  // Kullanıcının bonusXp'si ve simüle kullanıcıların ölçekli taban XP'leri
  for (const u of S.users.keys()) {
    const user = S.users.get(u);
    const s = st(u);
    if (user?.sim) {
      s.xp = (user.baseXp || 0) + Math.round(0.06 * (s.confirms * XP.confirm + s.rates * XP.rate));
      s.productXp = (user.baseProductXp || Math.round(s.xp * 0.6));
      s.foodXp = (user.baseFoodXp || Math.round(s.xp * 0.4));
    } else if (u === 'me') {
      const bonus = S.me?.bonusXp || 0;
      s.xp += bonus;
      s.productXp += Math.round(bonus * 0.7);
      s.foodXp += Math.round(bonus * 0.3);
    }
    s.helped = s.accepted + (user?.baseHelped || 0);
  }
  S.stats = stats;

  S.placeTop = new Map();
  for (const [pid, m] of placeCount) {
    let best = null;
    for (const [u, c] of m) if (c >= 5 && (!best || c > best.c)) best = { u, c };
    if (best) S.placeTop.set(pid, best);
  }

  const titles = new Map();
  const specialties = new Map();
  const addT = (u, t) => (titles.get(u) || titles.set(u, []).get(u)).push(t);
  for (const [u, s] of stats) {
    const sp = detectSpecialties(s.domains);
    if (sp.length) {
      specialties.set(u, sp);
      for (const item of sp) addT(u, { kind: 'specialty', text: `${item.icon} ${item.title}` });
    }
  }
  for (const [pid, m] of S.merchants) {
    addT('me', { kind: 'merchant', id: pid, text: `🏪 ${m.placeName} ${m.role === 'owner' ? 'sahibi' : 'çalışanı'}` });
  }
  const mahBoard = board('mah');
  for (const [m, rows] of mahBoard) if (rows[0] && rows[0].score >= 25) addT(rows[0].u, { kind: 'mah', id: m, text: TITLE_RULES.mah(mahName(m)) });
  const distBoard = board('district');
  for (const [d, rows] of distBoard) if (rows[0] && rows[0].score >= 60) addT(rows[0].u, { kind: 'district', id: d, text: TITLE_RULES.district(S.districts[d]) });
  S.titles = titles;
  S.specialties = specialties;
  S.mahBoard = mahBoard;
  S.distBoard = distBoard;
}

/**
 * Esnaf (sahip/çalışan) bonusu: dükkanında girdiği bir ürün için başka biri "yok" derse +%10 bonus durur.
 * Sonra MERCHANT_RECOVER kez doğru stok girer ya da olumlu teyit / çağrı sonucu gelirse geri açılır.
 */
function merchantTimeline(pid) {
  const m = S.merchants.get(pid);
  if (!m) return null;
  const evs = [];
  for (const o of S.offers.values()) {
    if (o.placeId !== pid) continue;
    const mine = [];
    for (const sl of o.stockLog || []) if (sl.u === 'me') {
      evs.push({ t: sl.t, k: 'upd' });
      if (sl.count > 0) mine.push(sl.t);
    }
    for (const c of o.confirms) if (c.u === 'me') {
      evs.push({ t: c.t, k: 'upd' });
      if (c.stock == null || c.stock > 0) mine.push(c.t);
    }
    if (!mine.length) continue;
    const first = Math.min(...mine);
    for (const c of o.confirms) if (c.u !== 'me' && c.t > first) evs.push({ t: c.t, k: 'pos' });
    for (const r of o.reports) if (r.u !== 'me' && r.t > first) evs.push({ t: r.t, k: 'neg', productId: o.productId });
  }
  for (const h of S.help.values()) for (const a of h.answers) {
    if (a.u !== 'me' || a.placeId !== pid) continue;
    if (a.status === 'ok') evs.push({ t: a.t + 1, k: 'pos' });
    else if (a.status === 'wrong') evs.push({ t: a.t + 1, k: 'neg', productId: h.productId });
  }
  evs.sort((a, b) => a.t - b.t);
  const segs = [];
  let active = true;
  let streak = 0;
  let lost = null;
  for (const e of evs) {
    if (e.t < m.t) continue;
    if (e.k === 'neg') {
      if (active) segs.push({ t: e.t, active: false });
      active = false;
      streak = 0;
      lost = e;
    } else if (!active) {
      streak++;
      if (streak >= MERCHANT_RECOVER) {
        active = true;
        streak = 0;
        lost = null;
        segs.push({ t: e.t, active: true });
      }
    }
  }
  return { since: m.t, segs, active, streak, lost };
}

function merchantActiveAt(pid, t) {
  const tl = S.merchantTL.get(pid);
  if (!tl || t < tl.since) return false;
  let on = true;
  for (const sg of tl.segs) if (sg.t <= t) on = sg.active;
  return on;
}

/** Arayüz için: bu dükkandaki esnaf bonusunun şu anki durumu */
export function merchantStatus(pid) {
  const tl = S.merchantTL.get(pid);
  if (!tl) return null;
  return { active: tl.active, streak: tl.streak, need: MERCHANT_RECOVER, lostProduct: tl.lost?.productId || null, lostAt: tl.lost?.t || null, bonus: MERCHANT_BONUS };
}

function board(kind) {
  const out = new Map();
  for (const [u, s] of S.stats) {
    for (const [m, c] of s.perMah) {
      const key = kind === 'mah' ? m : S.mahalle[m]?.[3] ?? -1;
      if (key < 0) continue;
      const rows = out.get(key) || out.set(key, new Map()).get(key);
      rows.set(u, (rows.get(u) || 0) + c * 5);
    }
  }
  const res = new Map();
  for (const [k, rows] of out) res.set(k, [...rows].map(([u, score]) => ({ u, score })).sort((a, b) => b.score - a.score));
  return res;
}

export function progressOf(u) {
  const g = GLOBAL_LEGENDS.find((x) => x.id === u);
  if (g) {
    const level = levelOf(g.xp, 'product');
    const productLevel = levelOf(g.productXp, 'product');
    const foodLevel = levelOf(g.foodXp, 'food');
    return {
      stats: { ...emptyStats(), helped: g.helped, confirms: Math.round(g.xp / 240), rates: Math.round(g.foodXp / 180) },
      xp: g.xp,
      level,
      productLevel,
      foodLevel,
      trust: g.trust,
      badges: new Set(['ilk_adim', 'yardimsever', 'benden_sorulur', 'kurtarici', 'guvenilir', 'kasif']),
      titles: [g.specialty, level.name, foodLevel.name],
      specialties: [{ title: g.specialty, icon: g.emoji, share: 76 }],
      trusted: true,
      isMerchant: false,
    };
  }
  const s = S.stats.get(u) || emptyStats();
  const level = levelOf(s.xp, 'product');
  const productLevel = levelOf(s.productXp, 'product');
  const foodLevel = levelOf(s.foodXp, 'food');
  const trusted = isTrusted(S.scores?.user.get(u));
  const isMerchant = u === 'me' && S.merchants.size > 0;
  const trust = computeTrust(s, { trustedRatings: trusted, isMerchant });
  const badges = badgesFrom(s, { trust, isMerchant });
  const rawTitles = (S.titles.get(u) || []).filter((t) => !(t.kind === 'merchant' && u === 'me' && !S.settings.showWorkOnProfile)).map((t) => t.text);
  const specialties = S.specialties.get(u) || [];
  return { stats: s, xp: s.xp, level, productLevel, foodLevel, trust, badges, titles: rawTitles, specialties, trusted, isMerchant };
}
export const myProgress = () => progressOf('me');

export function nearestMah(lat, lon) {
  let best = -1;
  let bd = Infinity;
  S.mahalle.forEach((m, i) => {
    const d = distance(lat, lon, m[1], m[2]);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return bd < 3500 ? best : -1;
}

export function newId(prefix) {
  return `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e5).toString(36)}`;
}

export { CATEGORIES, GLOBAL_LEGENDS, rng, hash };
