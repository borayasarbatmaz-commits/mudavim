// Türkiye geneli dükkan verisi: küçük karelere (0,02° ≈ 2 km) bölünmüş dosyalar.
// Telefon sadece bulunduğu ve baktığı çevrenin karelerini indirir, IndexedDB'de saklar.
import * as db from './db.js';

export const TILE = 0.02;
const PER = Math.round(1 / TILE);
const PAGES_DATA = 'https://borayasarbatmaz-commits.github.io/mudavim/data/';

export const DATA_BASE = (() => {
  try {
    const h = location.hostname;
    if (h.endsWith('github.io') || h === 'localhost' || h.startsWith('127.') || /^192\.168\./.test(h)) {
      return new URL('./data/', location.href).href;
    }
  } catch { /* ignore */ }
  return PAGES_DATA; // APK (WebView) ve diğer ortamlar
})();

let index = null;
const done = new Map(); // key -> Promise<data>

export function tileKey(lat, lon) {
  return `${Math.floor(lat * PER)}_${Math.floor(lon * PER)}`;
}

export function keysAround(lat, lon, radiusM = 2000, max = 36) {
  const dLat = radiusM / 111000;
  const dLon = radiusM / (111000 * Math.cos((lat * Math.PI) / 180));
  const a0 = Math.floor((lat - dLat) * PER);
  const a1 = Math.floor((lat + dLat) * PER);
  const b0 = Math.floor((lon - dLon) * PER);
  const b1 = Math.floor((lon + dLon) * PER);
  const ca = Math.floor(lat * PER);
  const cb = Math.floor(lon * PER);
  const keys = [];
  for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) keys.push([a, b, (a - ca) ** 2 + (b - cb) ** 2]);
  keys.sort((x, y) => x[2] - y[2]); // yakından uzağa
  return keys.slice(0, max).map(([a, b]) => `${a}_${b}`);
}

export function keysInBounds(s, w, n, e, max = 16) {
  const lat = (s + n) / 2;
  const lon = (w + e) / 2;
  const r = Math.max(800, Math.min(6000, ((n - s) * 111000) / 2 + 300));
  return keysAround(lat, lon, r, max);
}

export async function loadIndex() {
  if (index) return index;
  const res = await fetch(`${DATA_BASE}index.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Veri dizini alınamadı (${res.status})`);
  index = await res.json();
  return index;
}

export function dataVersion() {
  return index?.generated || 'v0';
}

async function fetchTile(key) {
  const ck = `tile:${dataVersion()}:${key}`;
  try {
    const cached = await db.get(ck);
    if (cached) return cached;
  } catch { /* ignore */ }
  let data = { p: [], l: {} };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${DATA_BASE}t/${key}.json`);
      if (res.status === 404) break; // bu karede dükkan yok
      if (!res.ok) throw new Error(String(res.status));
      data = await res.json();
      break;
    } catch (e) {
      if (attempt === 1) throw e;
      await new Promise((r) => setTimeout(r, 600));
    }
  }
  db.set(ck, data).catch(() => {});
  return data;
}

/** Eksik kareleri indirir; her yeni kare için onTile(key, data) çağrılır. */
export async function ensureTiles(keys, onTile, concurrency = 6) {
  const todo = keys.filter((k) => !done.has(k));
  let i = 0;
  let failed = 0;
  const worker = async () => {
    while (i < todo.length) {
      const key = todo[i++];
      const p = fetchTile(key);
      done.set(key, p);
      try {
        const data = await p;
        onTile(key, data);
      } catch {
        done.delete(key); // sonra tekrar dene
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
  return { requested: todo.length, failed };
}

export function loadedTileCount() {
  return done.size;
}
