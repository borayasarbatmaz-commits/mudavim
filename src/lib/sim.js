// DEMO: simüle topluluk verisi (yüksek seviyeli avcılar, stok sayıları, bekleyen biriktiren hazine görevleri).
import { CATEGORIES, PRODUCTS_BY_CAT, PRODUCT_BY_ID, inSeason } from '../data/catalog.js';
import { analyzeItem } from './taxonomy.js';

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const DAY = 86400000;

const NICKS = [
  'stok_avcisi', 'Çaycı Abi', 'Nalbur Necmi', 'tatli_izci', 'Simitçi Selin', 'Gezgin Gamze', 'Hırdavat Hakan',
  'parca_ustasi', 'Manav Meltem', 'Tuzlalı Deniz', 'Gebzeli Gökhan', 'Bayramoğlu Bilge', 'tamirci_tarık',
  'Kırtasiye Kader', 'Terzi Tülay', 'Çiçekçi Çiğdem', 'sokak_lezzeti', 'Gece Kuşu', 'Usta Ufuk', 'Lokantacı Leyla',
  'km0_kaşif', 'kozmetik_izci', 'Oto Orhan', 'Pazar Perisi', 'Kitap Kurdu Kerem', 'Esnaf Dostu Eda', 'ızgara_ilker',
  'Tatlı Tutkunu', 'Balıkçı Barış', 'Semtin Kızı', 'şehir_faresi', 'Yürüyüşçü Yasin', 'kahve_molası',
  'Fırıncı Fatma', 'Dergi Avcısı', 'Sabahçı Sena',
];
const EMOJI = ['🦊', '🐻', '🦉', '🐢', '🐝', '🦁', '🐧', '🐙', '🦄', '🐼', '🐸', '🐨', '🦔', '🐳', '🦜', '🐞', '🐺', '🐯'];
const COLORS = ['#FF5A1F', '#0EA5E9', '#10B981', '#8B5CF6', '#EF4444', '#14B8A6', '#F59E0B', '#EC4899', '#6366F1', '#84CC16'];
const PERSONAS = { dengeli: { bias: 0, sd: 0.35 }, comert: { bias: 0.9, sd: 0.35 }, sert: { bias: -0.8, sd: 0.4 }, rastgele: { bias: 0, sd: 0, random: true }, hep5: { bias: 0, sd: 0, always5: true } };

const FOOD_TEXT = ['Taze ve sıcaktı.', 'Porsiyonu doyurucu.', 'Fiyatına göre gayet iyi.', 'Tekrar gelirim.', 'Lezzeti yerindeydi.', 'Biraz sıra vardı ama değdi.', 'Semtin en iyilerinden.', 'Sıcak servis edildi.', 'Akşam saatinde de tazeydi.', 'Ustası işini biliyor.'];
const ITEM_TEXT = ['Rafta vardı, çeşit bol.', 'Esnaf çok yardımcı oldu.', 'Fiyat makul.', 'Kasa yanında gördüm.', 'Birkaç boy seçeneği var.', 'Depodan getirdi.', 'Hemen buldum.'];
const NOTES = {
  deodorant: ['Nivea & Rexona çeşitleri tam', 'Kasa arkası rafta 6-7 adet vardı'],
  advent_calendar: ['Giriş standında sınırlı stok', 'Kasa yanında 2 kutu kalmıştı'],
  yacht_turkiye: ['Dergilik en alt rafta', 'Kasım sayısı yeni gelmiş'],
  civata: ["12'lik ve 14'lük var, bronz da var", 'M8-M10 çelik, paslanmaz mevcut'],
  klima_gider: ['16 mm ve 20 mm var', 'Metre ile satıyor'],
  renkli_a4: ['Mavi, sarı, pembe paket ve tekli', 'Mavi A4 mevcut'],
  fermuar: ['Gizli fermuar 60 cm var', 'Mont fermuarı da takıyor'],
  kornis: ['2 m ve 3 m rustik var', 'Ölçüye kesiyor'],
  gul_buketi: ['11 ve 21 gül buket var', 'Gece 22:00’ye kadar açık'],
  far_ampulu: ['H7 ve H4 Osram/Philips stokta', 'Montaj da yapıyor'],
};

const SHOWCASE = {
  kozmetik: { deodorant: 0.75, advent_calendar: 0.35, gunes_kremi: 0.65, yuz_temizleme: 0.55 },
  kuafor: { yacht_turkiye: 0.3, sac_kremi: 0.5 },
  kitapci: { yacht_turkiye: 0.55, dergi: 0.7, cizgi_roman: 0.5, test_kitabi: 0.6 },
  oto_parca: { far_ampulu: 0.7, motor_yagi: 0.65, silecek: 0.6, aku: 0.5 },
  tesisat: { klima_gider: 0.6, musluk: 0.5 },
  hirdavat: { klima_gider: 0.35, civata: 0.75, wd40: 0.6, kornis: 0.25 },
  yapi_market: { civata: 0.55, kornis: 0.45, klima_gider: 0.35, plastik_boya: 0.5 },
  kirtasiye: { renkli_a4: 0.65, a4_kagit: 0.7, fotokopi: 0.6 },
  tuhafiye: { fermuar: 0.75, orgu_yunu: 0.5 },
  terzi: { fermuar: 0.55, paca_kisaltma: 0.7 },
  perde: { kornis: 0.65, perde: 0.6 },
  cicekci: { gul_buketi: 0.75, orkide: 0.6 },
  tatlici: { kunefe: 0.65, baklava: 0.7, katmer: 0.45, sutlac: 0.5 },
  kafe: { filtre_kahve: 0.7, san_sebastian: 0.55, kruvasan: 0.5, cold_brew: 0.6 },
  fastfood: { kokorec: 0.45, smash_burger: 0.55, islak_hamburger: 0.4 },
  pideci: { lahmacun: 0.75, kiymali_pide: 0.7 },
  donerci: { et_doner: 0.7, tavuk_doner: 0.65, tantuni: 0.35 },
  kebapci: { adana: 0.7, iskender: 0.55, kunefe: 0.45 },
  firin: { eksi_mayali: 0.6, simit: 0.75, su_boregi: 0.55 },
  manav: { erik: 0.5, cilek: 0.5, domates: 0.75, mandalina: 0.6 },
};

// Türkiye geneli liderlik tablosu için yüksek seviyeli efsane avcılar (Lv 25 - Lv 94)
export const GLOBAL_LEGENDS = [
  { id: 'g1', nick: 'KuzeyAvcısı', emoji: '🦅', color: '#7C3AED', city: 'İstanbul', district: 'Kadıköy', xp: 412800, productXp: 310000, foodXp: 102800, helped: 842, trust: 98, specialty: 'Teknoloji Kurdu', sim: true },
  { id: 'g2', nick: 'AnadoluGurme', emoji: '🔥', color: '#EA580C', city: 'Gaziantep', district: 'Şahinbey', xp: 318500, productXp: 78500, foodXp: 240000, helped: 615, trust: 96, specialty: 'Sokak Gurmesi', sim: true },
  { id: 'g3', nick: 'İzmirKâşifi', emoji: '🧭', color: '#0EA5E9', city: 'İzmir', district: 'Karşıyaka', xp: 246200, productXp: 162000, foodXp: 84200, helped: 520, trust: 95, specialty: 'Kozmetik Uzmanı', sim: true },
  { id: 'g4', nick: 'AnkaraOtoPir', emoji: '⚙️', color: '#10B981', city: 'Ankara', district: 'Çankaya', xp: 184400, productXp: 158000, foodXp: 26400, helped: 410, trust: 94, specialty: 'Otomotivci', sim: true },
  { id: 'g5', nick: 'BursaStokAvı', emoji: '📦', color: '#F59E0B', city: 'Bursa', district: 'Nilüfer', xp: 129600, productXp: 95000, foodXp: 34600, helped: 305, trust: 92, specialty: 'Yapı Ustası', sim: true },
  { id: 'g6', nick: 'TuzlaRehberi', emoji: '⚓', color: '#EC4899', city: 'İstanbul', district: 'Tuzla', xp: 94200, productXp: 64200, foodXp: 30000, helped: 248, trust: 91, specialty: 'Yayın Avcısı', sim: true },
];

export function makeSimUsers(mahCount) {
  const r = rng(42);
  const users = [];
  NICKS.forEach((nick, i) => {
    const persona = i < 22 ? 'dengeli' : i < 27 ? 'comert' : i < 30 ? 'sert' : i < 33 ? 'rastgele' : 'hep5';
    const baseXp = Math.floor(Math.pow(r(), 1.8) * 38000) + 250;
    const foodRatio = 0.25 + r() * 0.55;
    users.push({
      id: `s${i}`,
      nick,
      sim: true,
      persona,
      emoji: EMOJI[i % EMOJI.length],
      color: COLORS[i % COLORS.length],
      home: mahCount ? Math.floor(r() * mahCount) : -1,
      baseXp,
      baseFoodXp: Math.round(baseXp * foodRatio),
      baseProductXp: Math.round(baseXp * (1 - foodRatio)),
      active: 0.3 + r() * 0.7,
      baseHelped: Math.floor((baseXp / 240) * (0.4 + r() * 0.8)),
    });
  });
  return users;
}

function ratingFor(r, persona, q) {
  const p = PERSONAS[persona];
  let v;
  if (p.always5) v = 5;
  else if (p.random) v = 2 + r() * 3;
  else {
    const n = (r() + r() + r() - 1.5) * 1.2;
    v = q + p.bias + n * p.sd * 1.2;
  }
  v = Math.round(v * 2) / 2;
  return Math.max(2, Math.min(5, v));
}

export function generateSim(places, users, now = Date.now()) {
  const offers = new Map();
  const byMah = new Map();
  for (const u of users) (byMah.get(u.home) || byMah.set(u.home, []).get(u.home)).push(u);
  const month = new Date(now).getMonth() + 1;

  for (const pl of places) {
    const cat = CATEGORIES[pl.cat];
    if (!cat) continue;
    const r = rng(hash(pl.id));
    const pChoose = cat.food ? 0.32 : 0.22;
    const show = SHOWCASE[pl.cat] || {};
    const showHit = Object.entries(show).filter(([, p]) => r() < p).map(([pid]) => pid);
    if (r() > pChoose && !showHit.length) continue;
    const pool = (PRODUCTS_BY_CAT[pl.cat] || []).filter((x) => !showHit.includes(x));
    const extra = Math.floor(r() * 3) + (showHit.length ? 0 : 1);
    const chosen = [...showHit];
    for (let k = 0; k < extra && pool.length; k++) {
      const pid = pool.splice(Math.floor(r() * pool.length), 1)[0];
      chosen.push(pid);
    }
    const storeQ = 3.4 + r() * 1.35;
    for (const pid of chosen) {
      const prod = PRODUCT_BY_ID[pid];
      if (!prod) continue;
      const key = `${pl.id}|${pid}`;
      const rr = rng(hash(key));
      const x = rr();
      const count = x < 0.56 ? 1 + Math.floor(rr() * 4) : x < 0.9 ? 5 + Math.floor(rr() * 36) : 51 + Math.floor(rr() * 38);
      let lastAgo;
      const f = rr();
      if (!inSeason(prod, month)) {
        let k = 1;
        while (k < 12 && !prod.season.includes((((month - k - 1) % 12) + 12) % 12 + 1)) k++;
        lastAgo = (k * 30 - 15 + rr() * 10) * DAY;
      } else lastAgo = f < 0.72 ? rr() * 18 * DAY : f < 0.9 ? (18 + rr() * 42) * DAY : (60 + rr() * 85) * DAY;
      const last = now - lastAgo;
      const span = (10 + rr() * 180) * DAY;
      const local = byMah.get(pl.mah) || [];
      const confirms = [];
      for (let k = 0; k < count; k++) {
        const u = local.length && rr() < 0.6 ? pick(rr, local) : pick(rr, users);
        const t = k === count - 1 ? last : last - rr() * span;
        const note = NOTES[pid] && rr() < 0.45 ? pick(rr, NOTES[pid]) : '';
        const stock = !cat.food && k === count - 1 && rr() < 0.68 ? 1 + Math.floor(rr() * 8) : null;
        confirms.push({ u: u.id, t, sim: true, note, stock, photo: false });
      }
      confirms.sort((a, b) => a.t - b.t);
      const ratings = [];
      if (cat.food || rr() < 0.28) {
        const q = Math.max(2.6, Math.min(4.95, storeQ + (rr() - 0.5) * 0.75));
        const nR = cat.food ? Math.min(users.length - 1, Math.round(count * (0.3 + rr() * 0.55))) : Math.min(4, Math.floor(count / 3));
        const used = new Set();
        for (let k = 0; k < nR; k++) {
          let u = local.length && rr() < 0.5 ? pick(rr, local) : pick(rr, users);
          let guard = 0;
          while (used.has(u.id) && guard++ < 10) u = pick(rr, users);
          if (used.has(u.id)) continue;
          used.add(u.id);
          const text = rr() < 0.5 ? pick(rr, cat.food ? FOOD_TEXT : ITEM_TEXT) : '';
          ratings.push({ u: u.id, r: ratingFor(rr, u.persona, q), t: last - rr() * span, text, sim: true, photo: false });
        }
      }
      const reports = [];
      if (now - last > 60 * DAY && rr() < 0.4) {
        const nRep = 1 + Math.floor(rr() * 2);
        for (let k = 0; k < nRep; k++) reports.push({ u: pick(rr, users).id, t: now - rr() * 20 * DAY, sim: true });
      }
      offers.set(key, { key, placeId: pl.id, productId: pid, confirms, ratings, reports, stockLog: [], closed: false, sim: true });
    }
  }
  return offers;
}

// Gerçekçi hazine avı çağrıları (bekleyen sayısı + bekleme yaşı ile)
const BOUNTY_SEEDS = [
  { text: 'Rossmann Advent Calendar (2026 Yılbaşı Takvimi)', pid: 'advent_calendar', waiters: 104, ageDays: 12 },
  { text: 'Yacht Türkiye dergisi Kasım sayısı', pid: 'yacht_turkiye', waiters: 14, ageDays: 8 },
  { text: 'Nivea Black & White invisible roll-on deodorant', pid: 'roll_on', waiters: 9, ageDays: 3 },
  { text: 'One Piece Manga Cilt 105 Türkçe baskı', pid: 'cizgi_roman', waiters: 38, ageDays: 34 },
  { text: 'Golf 7 için Osram H7 Night Breaker far ampulü', pid: 'far_ampulu', waiters: 6, ageDays: 1.2 },
  { text: "12'lik bronz cıvata lazım, 20 adet", pid: 'civata', waiters: 3, ageDays: 0.4 },
  { text: 'Klima gider borusu (16 mm) nereden bulurum?', pid: 'klima_gider', waiters: 5, ageDays: 2.5 },
  { text: 'Mavi A4 kağıdı, 1 paket (80 gr)', pid: 'renkli_a4', waiters: 4, ageDays: 1.5 },
  { text: '2 metrelik rustik perde kornişi', pid: 'kornis', waiters: 2, ageDays: 0.8 },
  { text: 'Mont için 60 cm gizli fermuar', pid: 'fermuar', waiters: 7, ageDays: 9 },
  { text: 'Akşam 9’dan sonra taze gül buketi', pid: 'gul_buketi', waiters: 4, ageDays: 0.2 },
  { text: 'USB-C 65W hızlı şarj adaptörü, acil', pid: 'sarj_adaptoru', waiters: 11, ageDays: 4 },
  { text: 'Hakiki fıstıklı çıtır Antep katmeri yapan yer?', pid: 'katmer', waiters: 19, ageDays: 10 },
  { text: 'Ekşi mayalı siyez köy ekmeği nerede çıkar?', pid: 'eksi_mayali', waiters: 8, ageDays: 3.2 },
  { text: '26 jant bisiklet iç lastiği (kalın sibop)', pid: 'bisiklet_lastigi', waiters: 3, ageDays: 5 },
  { text: 'Gözlük vidası sıkan optik açık var mı?', pid: 'gozluk_vidasi', waiters: 2, ageDays: 0.6 },
  { text: 'Kars eski kaşarı ve hakiki manda kaymağı', pid: 'kasar', waiters: 16, ageDays: 15 },
  { text: 'CR2032 araç kumanda pili', pid: 'dugme_pil', waiters: 5, ageDays: 0.5 },
  { text: 'Silika kedi kumu (akşam açık petshop)', pid: 'kedi_kumu', waiters: 6, ageDays: 1.8 },
  { text: 'Stanley 1L çelik termos (orijinal stok)', pid: 'termos', waiters: 44, ageDays: 32 },
  { text: 'Otomatik sigorta 25A C tipi', pid: 'sigorta', waiters: 2, ageDays: 0.9 },
  { text: 'Beton matkap ucu 8 mm SDS', pid: 'matkap_ucu', waiters: 3, ageDays: 2.1 },
  { text: 'Taze Hamsiköy fırın sütlaç nerede yenir?', pid: 'sutlac', waiters: 12, ageDays: 7.5 },
  { text: 'Batiste kuru şampuan (tropikal koku)', pid: 'kuru_sampuan', waiters: 23, ageDays: 14 },
];

export function simHelpNear(lat, lon, users, now = Date.now(), count = 6) {
  const cell = `${Math.round(lat * 100)}_${Math.round(lon * 100)}`;
  const day = Math.floor(now / DAY);
  const r = rng(hash(`help2_${cell}_${day}`));
  const out = [];
  for (let k = 0; k < count; k++) {
    // İlk 3 görevde mutlaka öne çıkan yüksek ödüllü hazine görevlerinden seç
    const seed = k < 3 ? BOUNTY_SEEDS[k] : BOUNTY_SEEDS[3 + Math.floor(r() * (BOUNTY_SEEDS.length - 3))];
    if (out.some((h) => h.productId === seed.pid)) continue;
    const ang = r() * Math.PI * 2;
    const dist = 160 + r() * 1150;
    const tax = analyzeItem(seed.text, { productId: seed.pid });
    out.push({
      id: `nh_${cell}_${day}_${k}`,
      u: pick(r, users).id,
      sim: true,
      text: seed.text,
      productId: seed.pid,
      taxonomy: tax,
      waiters: seed.waiters,
      waiterIds: [],
      lat: lat + (Math.cos(ang) * dist) / 111000,
      lon: lon + (Math.sin(ang) * dist) / (111000 * Math.cos((lat * Math.PI) / 180)),
      t: now - seed.ageDays * DAY,
      answers: [],
      status: 'open',
    });
  }
  return out;
}

export function simHelpRegional(mahalle, users, now = Date.now(), count = 28) {
  if (!mahalle?.length || !users?.length) return [];
  const day = Math.floor(now / DAY);
  const r = rng(hash(`reg_help2_${day}_${mahalle.length}`));
  const out = [];
  const pickedMah = new Set();
  for (let k = 0; k < count; k++) {
    let mIdx = Math.floor(r() * mahalle.length);
    if (pickedMah.size < mahalle.length) {
      let guard = 0;
      while (pickedMah.has(mIdx) && guard++ < 8) mIdx = Math.floor(r() * mahalle.length);
    }
    pickedMah.add(mIdx);
    const m = mahalle[mIdx];
    const seed = BOUNTY_SEEDS[(k + Math.floor(r() * BOUNTY_SEEDS.length)) % BOUNTY_SEEDS.length];
    const ang = r() * Math.PI * 2;
    const dist = 90 + r() * 480;
    const lat = m[1] + (Math.cos(ang) * dist) / 111000;
    const lon = m[2] + (Math.sin(ang) * dist) / (111000 * Math.cos((m[1] * Math.PI) / 180));
    const tax = analyzeItem(seed.text, { productId: seed.pid });
    out.push({
      id: `rh_${day}_${k}_${mIdx}`,
      u: pick(r, users).id,
      sim: true,
      text: seed.text,
      productId: seed.pid,
      taxonomy: tax,
      waiters: Math.max(1, Math.round(seed.waiters * (0.4 + r() * 0.9))),
      waiterIds: [],
      lat,
      lon,
      mah: mIdx,
      t: now - Math.max(0.2, seed.ageDays * (0.5 + r() * 0.8)) * DAY,
      answers: [],
      status: 'open',
    });
  }
  return out;
}
