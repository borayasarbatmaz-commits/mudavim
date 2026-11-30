// Canlı Harita & En Güncel Dükkan Motoru (OpenStreetMap Overpass + Nominatim).
// Kullanıcı Türkiye'nin veya dünyanın neresinde olursa olsun bulunduğu çevredeki
// en güncel gerçek dükkanları ızgara (tile) bazlı çekip IndexedDB'de önbellekler.
import * as db from './db.js';
import { distance } from './geo.js';
import { norm } from './text.js';

const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const TILE_TTL = 24 * 3600 * 1000;
const inFlight = new Set();
const loadedTiles = new Set();

const OSM_SHOP_MAP = {
  supermarket: 'market', convenience: 'market', department_store: 'avm', mall: 'avm',
  chemist: 'kozmetik', cosmetics: 'kozmetik', perfumery: 'kozmetik', beauty: 'kuafor', hairdresser: 'kuafor',
  hardware: 'hirdavat', doityourself: 'yapi_market', paint: 'boya', electrical: 'elektrik',
  plumbing: 'tesisat', car_parts: 'oto_parca', tyres: 'oto_servis', car_repair: 'oto_servis',
  stationery: 'kirtasiye', copyshop: 'kirtasiye', books: 'kitapci', newsagent: 'kitapci',
  clothes: 'giyim', fashion: 'giyim', shoes: 'ayakkabi', bag: 'canta', leather: 'canta',
  fabric: 'tuhafiye', haberdashery: 'tuhafiye', sewing: 'tuhafiye', tailor: 'terzi',
  curtain: 'perde', household_linen: 'perde', florist: 'cicekci',
  electronics: 'elektronik', computer: 'elektronik', mobile_phone: 'telefoncu',
  appliance: 'beyaz_esya', furniture: 'mobilya', houseware: 'zuccaciye', kitchen: 'zuccaciye',
  gift: 'hediyelik', party: 'hediyelik', toys: 'oyuncak', baby_goods: 'bebek',
  pet: 'petshop', jewelry: 'kuyumcu', watches: 'kuyumcu', optician: 'optik',
  sports: 'spor', outdoor: 'spor', bicycle: 'bisiklet', motorcycle: 'bisiklet',
  locksmith: 'anahtarci', musical_instrument: 'muzik', photo: 'fotograf',
  bakery: 'firin', pastry: 'pastane', confectionery: 'tatlici', butcher: 'kasap',
  greengrocer: 'manav', deli: 'sarkuteri', cheese: 'sarkuteri', dairy: 'sarkuteri',
  nuts: 'kuruyemis', spices: 'kuruyemis', herbalist: 'kuruyemis', seafood: 'balikci',
  coffee: 'cay_kahve', tea: 'cay_kahve', kiosk: 'bufe', tobacco: 'bufe', alcohol: 'bufe',
};

const OSM_AMENITY_MAP = {
  pharmacy: 'eczane', cafe: 'kafe', coffee_shop: 'kafe', fast_food: 'fastfood',
  restaurant: 'restoran', ice_cream: 'tatlici', fuel: 'akaryakit', marketplace: 'pazar',
};

function mapOsmCategory(tags = {}) {
  const nm = norm(tags.name || tags.brand || '');
  const cuisine = norm(tags.cuisine || '');
  if (/rossmann|gratis|watsons|sephora|eve shop|flormar/.test(nm)) return 'kozmetik';
  if (/kuafor|berber|guzellik|coiffeur/.test(nm)) return 'kuafor';
  if (/d&r|dr |kitap|sahaf|remzi|penguen/.test(nm)) return 'kitapci';
  if (/decathlon|intersport|spor/.test(nm)) return 'spor';
  if (/koctas|bauhaus|tekzen|ikea/.test(nm)) return 'yapi_market';
  if (/ebek|ebebe|joker|mothercare/.test(nm)) return 'bebek';
  if (/mediamarkt|teknosa|vatan bilgisayar/.test(nm)) return 'elektronik';
  if (/kokorec|tantuni|midye/.test(nm) || /kokorec/.test(cuisine)) return 'fastfood';
  if (/kunefe|baklava|tatli|dondurma|waffle/.test(nm)) return 'tatlici';
  if (/kebap|ocakbasi/.test(nm) || /kebab/.test(cuisine)) return 'kebapci';
  if (/doner/.test(nm) || /doner/.test(cuisine)) return 'donerci';
  if (/pide|lahmacun/.test(nm)) return 'pideci';
  if (/pizza/.test(nm) || /pizza/.test(cuisine)) return 'pizzaci';
  if (/corba/.test(nm)) return 'corbaci';
  if (/cig kofte|cigkofte|komagene|battalbey/.test(nm)) return 'cigkofte';
  if (/lokanta|ev yemek/.test(nm)) return 'lokanta';
  if (/kahve|starbucks|espresso|roastery|kafe|cafe/.test(nm)) return 'kafe';
  if (tags.shop && OSM_SHOP_MAP[tags.shop]) return OSM_SHOP_MAP[tags.shop];
  if (tags.amenity && OSM_AMENITY_MAP[tags.amenity]) return OSM_AMENITY_MAP[tags.amenity];
  if (tags.craft === 'tailor') return 'terzi';
  if (tags.craft === 'key_cutter' || tags.craft === 'locksmith') return 'anahtarci';
  if (tags.craft === 'electrician') return 'elektrik';
  if (tags.craft === 'plumber') return 'tesisat';
  if (tags.shop) return 'market';
  return null;
}

function tileKey(lat, lon) {
  // ~1.5 km x 1.5 km ızgara hücresi
  return `${Math.round(lat * 65)}_${Math.round(lon * 50)}`;
}

async function queryOverpass(lat, lon, radius = 1400) {
  const q = `[out:json][timeout:14];(node["shop"]["name"](around:${radius},${lat},${lon});node["amenity"~"^(pharmacy|cafe|fast_food|restaurant|ice_cream|fuel|marketplace)$"]["name"](around:${radius},${lat},${lon});way["shop"]["name"](around:${radius},${lat},${lon});way["amenity"~"^(pharmacy|cafe|fast_food|restaurant|fuel|marketplace)$"]["name"](around:${radius},${lat},${lon}););out center 450;`;
  let lastErr = null;
  for (const url of OVERPASS_MIRRORS) {
    try {
      const ctl = new AbortController();
      const tm = setTimeout(() => ctl.abort(), 13000);
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(q)}`,
        signal: ctl.signal,
      });
      clearTimeout(tm);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const js = await r.json();
      return js.elements || [];
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Canlı dükkan verisi alınamadı');
}

export async function reverseGeocodeArea(lat, lon) {
  const ck = `geo_area_${Math.round(lat * 200)}_${Math.round(lon * 200)}`;
  const cached = await db.get(ck);
  if (cached && Date.now() - cached.t < 7 * 86400000) return cached.data;
  try {
    const ctl = new AbortController();
    const tm = setTimeout(() => ctl.abort(), 8000);
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&accept-language=tr&zoom=16`;
    const r = await fetch(url, { signal: ctl.signal });
    clearTimeout(tm);
    if (!r.ok) return null;
    const js = await r.json();
    const a = js.address || {};
    const mah = a.neighbourhood || a.suburb || a.quarter || a.village || '';
    const district = a.town || a.city_district || a.county || a.municipality || '';
    const province = a.province || a.state || a.city || '';
    const data = { mah, district, province };
    await db.set(ck, { t: Date.now(), data });
    return data;
  } catch {
    return null;
  }
}

/**
 * Verilen koordinat etrafındaki en güncel OSM dükkanlarını çeker ve S.places ile birleştirir.
 * @returns {Promise<{added:number, cached:boolean}>}
 */
export async function syncLivePlacesAt(lat, lon, S, nearestMahFn) {
  const key = tileKey(lat, lon);
  if (loadedTiles.has(key) || inFlight.has(key)) return { added: 0, cached: true };
  inFlight.add(key);
  try {
    const cacheKey = `live_tile_${key}`;
    const cached = await db.get(cacheKey);
    let rows = null;
    let fromCache = false;
    if (cached && Date.now() - cached.t < TILE_TTL) {
      rows = cached.rows;
      fromCache = true;
    } else {
      const els = await queryOverpass(lat, lon, 1400);
      rows = [];
      for (const el of els) {
        const plat = el.lat ?? el.center?.lat;
        const plon = el.lon ?? el.center?.lon;
        const tags = el.tags || {};
        const name = (tags.name || '').trim();
        if (!plat || !plon || !name) continue;
        const cat = mapOsmCategory(tags);
        if (!cat) continue;
        const addr = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' ');
        rows.push({
          id: `live_${el.type[0]}${el.id}`,
          name,
          cat,
          lat: +plat.toFixed(6),
          lon: +plon.toFixed(6),
          addr,
          hours: tags.opening_hours || '',
          src: 1,
          live: true,
        });
      }
      await db.set(cacheKey, { t: Date.now(), rows });
    }

    let added = 0;
    for (const r of rows) {
      if (S.placeById.has(r.id)) continue;
      // Yakında aynı isimle zaten kayıtlı dükkan varsa tekrarlama
      const rn = norm(r.name);
      const dup = S.places.some((p) => Math.abs(p.lat - r.lat) < 0.0005 && Math.abs(p.lon - r.lon) < 0.0006 && norm(p.name) === rn && distance(p.lat, p.lon, r.lat, r.lon) < 55);
      if (dup) continue;
      const place = { ...r, mah: nearestMahFn(r.lat, r.lon) };
      S.places.push(place);
      S.placeById.set(place.id, place);
      added++;
    }
    loadedTiles.add(key);
    return { added, cached: fromCache };
  } catch {
    return { added: 0, cached: false };
  } finally {
    inFlight.delete(key);
  }
}
