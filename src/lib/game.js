// Lazım: 100 seviyeli çift kulvar (Ürün Avı & Lezzet Avı), güvenilirlik skoru,
// çarpanlı çağrı ödülleri, stok/esnaf rozetleri ve 10 seviyede bir açılan ünvanlar.

export const MAX_LEVEL = 100;
export const ADD_PLACE_LEVEL = 5;
export const ADD_PLACE_TRUST = 60;
export const PLACE_CLOSE_REPORTS = 5; // 5 bildirim incelemeye, 6 bildirim otomatik kapanmaya düşer
export const PLACE_AUTOCLOSE_REPORTS = 6;
export const MERCHANT_PRODUCT_THRESHOLD = 5;
// Dükkan sahibi/çalışanı stokları doğru tuttuğu sürece +%10 XP alır; "yok" bildirimiyle durur,
// 3 doğru güncelleme veya olumlu teyitle geri gelir.
export const MERCHANT_BONUS = 0.1;
export const MERCHANT_RECOVER = 3;

// 10 seviyede bir açılan Ürün Avı ünvanları
export const PRODUCT_TIERS = [
  { lv: 1, name: 'Çırak Kaşif' },
  { lv: 10, name: 'İz Sürücü', unlock: 'Bronz çerçeve' },
  { lv: 20, name: 'Semt Avcısı' },
  { lv: 30, name: 'Stok Dedektifi', unlock: 'Gümüş çerçeve' },
  { lv: 40, name: 'Şehir Kâşifi' },
  { lv: 50, name: 'Hazine Rehberi', unlock: 'Altın çerçeve' },
  { lv: 60, name: 'Bölge Bilgesi' },
  { lv: 70, name: 'Usta Avcı', unlock: 'Zümrüt çerçeve' },
  { lv: 80, name: 'Büyük Kâşif' },
  { lv: 90, name: 'Şehir Efsanesi', unlock: 'Efsane çerçeve' },
  { lv: 100, name: 'Ölümsüz Avcı', unlock: 'Taçlı Efsane çerçevesi' },
];

// 10 seviyede bir açılan Lezzet Avı ünvanları
export const FOOD_TIERS = [
  { lv: 1, name: 'Tadım Meraklısı' },
  { lv: 10, name: 'Sokak Lezzetçisi' },
  { lv: 20, name: 'Ağzının Tadını Bilen' },
  { lv: 30, name: 'Mahalle Gurmesi' },
  { lv: 40, name: 'Lezzet Kâşifi' },
  { lv: 50, name: 'Damak Ustası' },
  { lv: 60, name: 'Sofra Rehberi' },
  { lv: 70, name: 'Şehir Gurmesi' },
  { lv: 80, name: 'Büyük Tadımcı' },
  { lv: 90, name: 'Gastronomi Efsanesi' },
  { lv: 100, name: 'Altın Damak' },
];

export function xpForLevel(n) {
  if (n <= 1) return 0;
  const k = Math.min(MAX_LEVEL, n) - 1;
  return Math.round(35 * Math.pow(k, 2.08) + 25 * k);
}

export function tierTitle(level, track = 'product') {
  const list = track === 'food' ? FOOD_TIERS : PRODUCT_TIERS;
  let cur = list[0];
  for (const t of list) if (level >= t.lv) cur = t;
  return cur.name;
}

export const LEVELS = Array.from({ length: MAX_LEVEL }, (_, i) => {
  const n = i + 1;
  const pt = PRODUCT_TIERS.find((t) => t.lv === n);
  const unlock = n === ADD_PLACE_LEVEL
    ? `Dükkan ekleme (Güven ≥ ${ADD_PLACE_TRUST} ile)`
    : pt?.unlock || (n % 10 === 0 ? `Yeni ünvan: ${pt?.name}` : '');
  return { n, xp: xpForLevel(n), name: tierTitle(n, 'product'), foodName: tierTitle(n, 'food'), unlock };
});

export const XP = {
  confirm: 8,
  stockUpdate: 6,
  photo: 8,
  newPin: 18,
  rate: 10,
  longText: 6,
  report: 3,
  help: 4,
  waitHelp: 2,
  answer: 8,
  answerAccepted: 50,
  addPlace: 30,
  entrance: 8,
};

export function levelOf(xp, track = 'product') {
  let n = 1;
  while (n < MAX_LEVEL && xp >= xpForLevel(n + 1)) n++;
  const curXp = xpForLevel(n);
  const nextLv = n < MAX_LEVEL ? n + 1 : null;
  const nextXp = nextLv ? xpForLevel(nextLv) : curXp;
  const prog = nextLv ? Math.max(0, Math.min(1, (xp - curXp) / Math.max(1, nextXp - curXp))) : 1;
  const name = tierTitle(n, track);
  const unlock = LEVELS[n - 1]?.unlock || '';
  return {
    n,
    xp: curXp,
    name,
    unlock,
    prog,
    remaining: nextLv ? Math.max(0, nextXp - xp) : 0,
    next: nextLv ? { n: nextLv, xp: nextXp, name: tierTitle(nextLv, track), unlock: LEVELS[nextLv - 1]?.unlock || '' } : null,
  };
}

export function frameOf(level) {
  if (level >= 90) return 'efsane';
  if (level >= 50) return 'altin';
  if (level >= 30) return 'gumus';
  if (level >= 10) return 'bronz';
  return '';
}

// Çarpanlı çağrı ödülü (bekleyen kişi sayısı + bekleme süresi bonusu)
export function bountyInfo(help, now = Date.now()) {
  const waiters = Math.max(1, Number(help?.waiters) || (help?.waiterIds?.length || 1));
  const ageDays = help?.t ? (now - help.t) / 86400000 : 0;
  const mult = waiters >= 100 ? 1.2 : waiters >= 25 ? 1.15 : waiters >= 5 ? 1.1 : 1.0;
  const baseXp = waiters <= 1 ? XP.answerAccepted : Math.max(XP.answerAccepted, Math.round(2 * waiters * mult));
  let ageBonus = 0;
  const tags = [];
  if (ageDays >= 30) {
    ageBonus = 45;
    tags.push({ cls: 'legend', text: '💎 1 aydır bulunamadı · İlk bulan sen ol!' });
  } else if (ageDays >= 7) {
    ageBonus = 20;
    tags.push({ cls: 'hot', text: '🔥 1 haftadır bekliyor' });
  } else if (ageDays >= 2) {
    ageBonus = 8;
    tags.push({ cls: 'warm', text: '⏳ Günlerdir aranıyor' });
  }
  if (waiters >= 100) {
    tags.unshift({ cls: 'savior', text: `🦸 ${waiters} kişi bekliyor · Kurtarıcı Görevi!` });
  } else if (waiters >= 10) {
    tags.unshift({ cls: 'crowd', text: `👥 ${waiters} kişi cevap bekliyor` });
  }
  const xp = baseXp + ageBonus;
  const formula = waiters > 1 ? `2 × ${waiters} × ${mult.toFixed(1).replace('.0', '')}${ageBonus ? ` + ${ageBonus} nadir` : ''}` : `${XP.answerAccepted}${ageBonus ? ` + ${ageBonus}` : ''}`;
  return { waiters, mult, baseXp, ageBonus, xp, ageDays, tags, formula, isSavior: waiters >= 100 };
}

// Güvenilirlik Skoru (0-100)
export function computeTrust(st, { trustedRatings = false, isMerchant = false } = {}) {
  let score = 52;
  score += Math.min(26, (st.accepted || 0) * 4);
  score -= Math.min(35, (st.rejected || 0) * 8);
  score += Math.min(14, Math.round((st.photos || 0) * 1.5));
  score += Math.min(10, (st.stockUpdates || 0) * 2);
  score += Math.min(8, Math.floor((st.confirms || 0) / 3));
  if (trustedRatings) score += 10;
  if (isMerchant) score += 15;
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function pinLevel(confirmCount) {
  if (!confirmCount) return { lv: 0, name: 'Tahmini', cls: 'lv0' };
  if (confirmCount < 5) return { lv: 1, name: 'Az teyitli', cls: 'lv1' };
  if (confirmCount <= 50) return { lv: 2, name: 'Teyitli', cls: 'lv2' };
  return { lv: 3, name: 'Güvenilir', cls: 'lv3' };
}

export const FRESH_DAYS = 30;
export const STALE_DAYS = 90;
export function freshness(lastSeen, now = Date.now()) {
  if (!lastSeen) return { cls: 'none', label: '' };
  const days = (now - lastSeen) / 86400000;
  if (days <= FRESH_DAYS) return { cls: 'fresh', label: 'Güncel' };
  if (days <= STALE_DAYS) return { cls: 'aging', label: 'Bir süredir teyit edilmedi' };
  return { cls: 'stale', label: 'Güncel değil' };
}

export const BADGES = [
  { id: 'ilk_adim', name: 'İlk İz', icon: '👣', desc: 'İlk katkını yaptın' },
  { id: 'kurtarici', name: 'Kurtarıcı', icon: '🦸', desc: '100+ kişinin beklediği bir çağrıyı çöz' },
  { id: 'esnaf', name: 'Esnaf', icon: '🏪', desc: 'Aynı dükkanda 5+ ürün veya stok gir' },
  { id: 'stok_bekcisi', name: 'Stok Bekçisi', icon: '📦', desc: '5 kez güncel stok sayısı gir' },
  { id: 'fotografci', name: 'Fotoğrafçı', icon: '📸', desc: '10 fotoğraflı teyit ekle' },
  { id: 'dedektif', name: 'İlk Bulan', icon: '🕵️', desc: 'Kimsenin bilmediği 5 ürünü ilk sen işaretle' },
  { id: 'yardimsever', name: 'Hızır Gibi', icon: '🤝', desc: 'İlk yardım çağrısını çöz' },
  { id: 'benden_sorulur', name: 'Buralar Benden Sorulur', icon: '🧭', desc: '10 yardım çağrısını çöz' },
  { id: 'kasif', name: 'Şehir Kaşifi', icon: '🗺️', desc: '10 farklı dükkana katkı yap' },
  { id: 'gurme', name: 'Ağzının Tadını Bilen', icon: '🍽️', desc: '10 farklı lezzeti puanla' },
  { id: 'gece_kusu', name: 'Gece Kuşu', icon: '🦉', desc: 'Gece 00:00–05:00 arası katkı yap' },
  { id: 'guvenilir', name: 'Güvenilir Kaynak', icon: '🛡️', desc: 'Güven skorun 75 üzerine çıksın' },
];
export const BADGE_BY_ID = Object.fromEntries(BADGES.map((b) => [b.id, b]));

export function badgesFrom(st, { trust = 50, isMerchant = false } = {}) {
  const got = new Set();
  const total = st.confirms + st.rates + st.reports + st.helpsAsked + st.answers + st.addedPlaces + (st.stockUpdates || 0);
  if (total > 0) got.add('ilk_adim');
  if (st.saviorSolved >= 1) got.add('kurtarici');
  if (isMerchant || [...st.perPlaceProducts.values()].some((set) => set.size >= MERCHANT_PRODUCT_THRESHOLD)) got.add('esnaf');
  if ((st.stockUpdates || 0) >= 5) got.add('stok_bekcisi');
  if (st.photos >= 10) got.add('fotografci');
  if (st.newPins >= 5) got.add('dedektif');
  if (st.accepted >= 1) got.add('yardimsever');
  if (st.accepted >= 10) got.add('benden_sorulur');
  if (st.places.size >= 10) got.add('kasif');
  if (st.foodRates >= 10) got.add('gurme');
  if (st.nightOwl) got.add('gece_kusu');
  if (trust >= 75) got.add('guvenilir');
  return got;
}

export function emptyStats() {
  return {
    confirms: 0,
    rates: 0,
    foodRates: 0,
    photos: 0,
    newPins: 0,
    reports: 0,
    helpsAsked: 0,
    answers: 0,
    accepted: 0,
    rejected: 0,
    saviorSolved: 0,
    stockUpdates: 0,
    addedPlaces: 0,
    xp: 0,
    productXp: 0,
    foodXp: 0,
    helped: 0,
    places: new Set(),
    perPlace: new Map(),
    perPlaceProducts: new Map(),
    perMah: new Map(),
    domains: new Map(),
    nightOwl: false,
  };
}

export function noteActivity(st, place, t, productId = null) {
  if (place) {
    st.places.add(place.id);
    st.perPlace.set(place.id, (st.perPlace.get(place.id) || 0) + 1);
    if (place.mah >= 0) st.perMah.set(place.mah, (st.perMah.get(place.mah) || 0) + 1);
    if (productId) {
      const set = st.perPlaceProducts.get(place.id) || st.perPlaceProducts.set(place.id, new Set()).get(place.id);
      set.add(productId);
    }
  }
  const h = new Date(t).getHours();
  if (h < 5) st.nightOwl = true;
}

export const TITLE_RULES = {
  place: (name) => `${name} esnafı`,
  mah: (name) => `${name} öncüsü`,
  district: (name) => `${name} lideri`,
};
