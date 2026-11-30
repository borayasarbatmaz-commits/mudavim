// Otomatik Ürün & Çağrı Taksonomi Motoru + Kendi Kendini Güncelleyen Kütüphane
// Her serbest metin girdisini (ör. "Yacht Türkiye dergisi Kasım sayısı", "Rossmann Advent Calendar")
// çok katmanlı kategori ağacına ayırır, Ürün Avı / Lezzet Avı kulvarını belirler,
// uygun dükkan kategorilerini çıkarır ve kullanıcı uzmanlık ünvanlarını tespit eder.
import { norm } from './text.js';
import { CATEGORIES, PRODUCT_BY_ID } from '../data/catalog.js';

export const DOMAINS = {
  otomotiv: {
    id: 'otomotiv', name: 'Otomotiv & Motor', track: 'product', icon: '⚙️',
    specialtyTitle: 'Otomotivci',
    cats: ['oto_parca', 'oto_servis', 'akaryakit', 'bisiklet'],
    rules: [
      { sub: 'Aydınlatma · Far Ampulü', kw: ['far', 'ampul', 'h7', 'h4', 'h1', 'xenon', 'stop lambasi'] },
      { sub: 'Bakım · Yağ & Sıvı', kw: ['motor yagi', '5w30', '5w 30', '10w40', 'antifriz', 'cam suyu', 'zincir yagi', 'castrol', 'motul'] },
      { sub: 'Yedek Parça', kw: ['balata', 'fren', 'filtre', 'polen', 'triger', 'buji', 'aku', 'silecek', 'bijon', 'kriko', 'egzoz', 'tampon', 'ayna', 'oto', 'araba', 'arac', 'golf', 'clio', 'corolla', 'bmw', 'mercedes', 'fiat', 'renault', 'ford', 'honda', 'motosiklet', 'kask', 'vizor'] },
    ],
  },
  kozmetik: {
    id: 'kozmetik', name: 'Kozmetik & Kişisel Bakım', track: 'product', icon: '💄',
    specialtyTitle: 'Kozmetik Uzmanı',
    cats: ['kozmetik', 'eczane', 'market', 'kuafor'],
    rules: [
      { sub: 'Sezonluk Set · Advent Calendar', kw: ['advent', 'calendar', 'yilbasi takvimi', 'hediye seti'] },
      { sub: 'Kişisel Bakım · Deodorant', kw: ['deodorant', 'roll on', 'rollon', 'rexona', 'nivea', 'dove', 'axe', 'ter onleyici'] },
      { sub: 'Cilt & Güneş Bakımı', kw: ['gunes kremi', 'spf', 'serum', 'retinol', 'nemlendirici', 'cleanser', 'cerave', 'la roche', 'misel', 'lip balm', 'dudak'] },
      { sub: 'Makyaj & Parfüm & Saç', kw: ['parfum', 'ruj', 'maskara', 'rimel', 'fondoten', 'oje', 'aseton', 'sampuan', 'kuru sampuan', 'sac boyasi', 'rossmann', 'gratis', 'watsons', 'sephora', 'flormar', 'maybelline', 'loreal', 'tiras', 'jilet', 'kolonya', 'dis macunu'] },
    ],
  },
  yayin: {
    id: 'yayin', name: 'Basılı Yayın & Kitap', track: 'product', icon: '📚',
    specialtyTitle: 'Yayın Avcısı',
    cats: ['kitapci', 'bufe', 'kirtasiye', 'kuafor'],
    rules: [
      { sub: 'Dergi · Yat & Denizcilik', kw: ['yacht', 'yat dergisi', 'motor boat', 'denizcilik'] },
      { sub: 'Dergi · Otomobil & Teknoloji', kw: ['autoshow', 'oto haber', 'otomobil dergisi', 'chip dergi', 'bilim teknik'] },
      { sub: 'Çizgi Roman & Manga', kw: ['manga', 'cizgi roman', 'one piece', 'marvel', 'dc comics'] },
      { sub: 'Dergi & Gazete', kw: ['dergi', 'dergisi', 'sayisi', 'gazete', 'bulmaca', 'sudoku', 'vogue', 'elle', 'national geographic', 'kafa', 'ot dergi'] },
      { sub: 'Kitap & Sınav Yayını', kw: ['kitap', 'roman', 'yks', 'lgs', 'kpss', 'ales', 'tyt', 'ayt', 'test kitabi', 'atlas', 'sozluk'] },
    ],
  },
  hirdavat: {
    id: 'hirdavat', name: 'Hırdavat, Yapı & Tesisat', track: 'product', icon: '🔩',
    specialtyTitle: 'Yapı Ustası',
    cats: ['hirdavat', 'yapi_market', 'tesisat', 'elektrik', 'boya', 'anahtarci'],
    rules: [
      { sub: 'Bağlantı Elemanı · Cıvata & Vida', kw: ['civata', 'somun', 'vida', 'dubel', 'bulon', 'pul', 'percin'] },
      { sub: 'Tesisat & İklimlendirme', kw: ['klima', 'gider borusu', 'drenaj', 'musluk', 'batarya', 'sifon', 'taharet', 'teflon', 'pvc', 'pimas', 'fleks', 'kombi', 'tesisat'] },
      { sub: 'Elektrik & Aydınlatma', kw: ['ampul', 'led', 'priz', 'sigorta', 'kablo', 'nyaf', 'ttr', 'izole bant', 'uzatma'] },
      { sub: 'Boya, Kilit & El Aletleri', kw: ['silikon', 'mastik', 'wd40', 'wd 40', 'pas sokucu', 'matkap', 'boya', 'rulo', 'firca', 'zimpara', 'kilit', 'barel', 'anahtar', 'pense', 'tornavida', 'alyan', 'yapistirici', 'epoksi', 'fitil', 'nalbur', 'hirdavat'] },
    ],
  },
  elektronik: {
    id: 'elektronik', name: 'Elektronik & Aksesuar', track: 'product', icon: '📱',
    specialtyTitle: 'Teknoloji Kurdu',
    cats: ['telefoncu', 'elektronik', 'elektrik'],
    rules: [
      { sub: 'Şarj & Kablo', kw: ['usb', 'type c', 'lightning', 'sarj', 'adaptor', 'powerbank', 'hdmi', 'ethernet', 'cat6', 'otg'] },
      { sub: 'Telefon Aksesuarı', kw: ['ekran koruyucu', 'kirilmaz cam', 'kilif', 'magsafe', 'iphone', 'samsung', 'xiaomi'] },
      { sub: 'Pil, Ses & Bilgisayar', kw: ['cr2032', 'lr44', 'dugme pil', 'kalem pil', 'pil', 'kulaklik', 'hoparlor', 'mouse', 'klavye', 'flash', 'sd kart', 'kumanda', 'saat pili'] },
    ],
  },
  kirtasiye: {
    id: 'kirtasiye', name: 'Kırtasiye, Ofis & Sanat', track: 'product', icon: '✏️',
    specialtyTitle: 'Kırtasiye Uzmanı',
    cats: ['kirtasiye', 'kitapci', 'fotograf'],
    rules: [
      { sub: 'Kağıt & Baskı', kw: ['a4', 'fotokopi', 'cikti', 'karton', 'vesikalik', 'biyometrik', 'laminasyon', 'cilt'] },
      { sub: 'Sanat & Ofis Malzemesi', kw: ['dolma kalem', 'kalem', 'defter', 'ajanda', 'akrilik', 'tuval', 'guaj', 'koli bandi', 'zimba', 'dosya', 'zarf', 'maket bicagi', 'falcata'] },
    ],
  },
  tekstil: {
    id: 'tekstil', name: 'Giyim, Tuhafiye & Ev Tekstili', track: 'product', icon: '🧵',
    specialtyTitle: 'Moda & Terzi Avcısı',
    cats: ['tuhafiye', 'terzi', 'perde', 'giyim', 'ayakkabi', 'canta'],
    rules: [
      { sub: 'Tuhafiye & Dikiş', kw: ['fermuar', 'dugme', 'citcit', 'iplik', 'yun', 'orgu', 'tig', 'makara', 'tuhafiye', 'terzi', 'paca', 'tadilat'] },
      { sub: 'Perde & Ev Tekstili', kw: ['kornis', 'rustik', 'perde', 'tul', 'nevresim', 'carsaf', 'havlu', 'bornoz'] },
      { sub: 'Giyim, Ayakkabı & Çanta', kw: ['corap', 'semsiye', 'yagmurluk', 'bagcik', 'ayakkabi', 'valiz', 'canta', 'cuzdan', 'gomlek', 'pantolon', 'mont'] },
    ],
  },
  saglik_bebek: {
    id: 'saglik_bebek', name: 'Sağlık, Optik & Anne-Bebek', track: 'product', icon: '💊',
    specialtyTitle: 'Sağlık Rehberi',
    cats: ['eczane', 'bebek', 'optik', 'market'],
    rules: [
      { sub: 'Anne & Bebek', kw: ['bebek bezi', 'prima', 'sleepy', 'devam sutu', 'aptamil', 'biberon', 'emzik', 'pisik', 'islak mendil', 'bebek'] },
      { sub: 'Optik & Lens', kw: ['lens', 'gozluk', 'optik'] },
      { sub: 'Eczane & Takviye', kw: ['ates dusurucu', 'agri kesici', 'parol', 'yara bandi', 'pastil', 'vitamin', 'magnezyum', 'omega', 'ates olcer', 'maske', 'eczane', 'bandaj'] },
    ],
  },
  spor_pet: {
    id: 'spor_pet', name: 'Spor, Kamp & Pet', track: 'product', icon: '🏕️',
    specialtyTitle: 'Outdoor & Pati Avcısı',
    cats: ['spor', 'bisiklet', 'petshop', 'muzik'],
    rules: [
      { sub: 'Pet Shop', kw: ['kedi', 'kopek', 'mama', 'kedi kumu', 'tasma', 'kus yemi', 'akvaryum', 'petshop', 'proplan', 'royal canin'] },
      { sub: 'Bisiklet & Kamp & Spor', kw: ['bisiklet', 'ic lastik', 'kamp', 'cadir', 'kartus', 'uyku tulumu', 'termos', 'stanley', 'yoga', 'dambil', 'yuzucu', 'top', 'olta', 'misina', 'capari', 'gitar', 'pena'] },
    ],
  },
  ev_hediye: {
    id: 'ev_hediye', name: 'Çiçek, Hediye & Ev Yaşam', track: 'product', icon: '💐',
    specialtyTitle: 'Yaşam & Hediye Avcısı',
    cats: ['cicekci', 'hediyelik', 'zuccaciye', 'oyuncak', 'mobilya'],
    rules: [
      { sub: 'Çiçek & Bitki', kw: ['gul', 'buket', 'orkide', 'cicek', 'sukulent', 'saksi', 'teraryum'] },
      { sub: 'Hediye, Parti & Oyuncak', kw: ['hediye', 'balon', 'helyum', 'mum', 'parti', 'oyuncak', 'lego', 'kutu oyunu', 'pelus'] },
      { sub: 'Mutfak & Züccaciye', kw: ['french press', 'moka pot', 'tencere', 'tava', 'caydanlik', 'kavanoz', 'saklama kabi', 'zuccaciye'] },
    ],
  },
  // ---- LEZZET AVI ALANLARI ----
  tatli_firin: {
    id: 'tatli_firin', name: 'Tatlı, Pastane & Fırın', track: 'food', icon: '🍮',
    specialtyTitle: 'Tatlı Gurmesi',
    cats: ['tatlici', 'pastane', 'firin'],
    rules: [
      { sub: 'Şerbetli & Sütlü Tatlı', kw: ['kunefe', 'baklava', 'katmer', 'sobiyet', 'trilece', 'kazandibi', 'sutlac', 'lokma', 'tulumba', 'dondurma', 'gelato'] },
      { sub: 'Pastane & Modern Tatlı', kw: ['cheesecake', 'san sebastian', 'tiramisu', 'magnolia', 'profiterol', 'waffle', 'kruvasan', 'pasta'] },
      { sub: 'Fırın & Börek', kw: ['eksi maya', 'ekmek', 'simit', 'boyoz', 'borek', 'pogaca', 'acma'] },
    ],
  },
  sokak_yemek: {
    id: 'sokak_yemek', name: 'Sokak Lezzetleri & Yöresel', track: 'food', icon: '🥙',
    specialtyTitle: 'Sokak Gurmesi',
    cats: ['kebapci', 'donerci', 'pideci', 'pizzaci', 'corbaci', 'lokanta', 'fastfood', 'cigkofte', 'balikci_rest', 'restoran'],
    rules: [
      { sub: 'Sokak Lezzeti', kw: ['kokorec', 'tantuni', 'midye', 'islak', 'burger', 'kumru', 'cig kofte', 'cigkofte', 'balik ekmek'] },
      { sub: 'Kebap, Döner & Pide', kw: ['doner', 'iskender', 'adana', 'urfa', 'cag', 'beyti', 'kebap', 'lahmacun', 'pide', 'pizza', 'kofte'] },
      { sub: 'Ev Yemeği, Mantı & Çorba', kw: ['manti', 'kuru fasulye', 'icli kofte', 'kelle paca', 'iskembe', 'mercimek', 'corba', 'beyran', 'hamsi', 'levrek'] },
    ],
  },
  kahve_gurme: {
    id: 'kahve_gurme', name: 'Kahve, Şarküteri & Pazar', track: 'food', icon: '☕',
    specialtyTitle: 'Lezzet Kaşifi',
    cats: ['kafe', 'cay_kahve', 'sarkuteri', 'kasap', 'manav', 'kuruyemis', 'pazar', 'balikci'],
    rules: [
      { sub: 'Kahve & Sıcak İçecek', kw: ['kahve', 'v60', 'espresso', 'latte', 'cold brew', 'matcha', 'salep', 'boza', 'cay', 'kahvalti', 'menemen', 'kuymak'] },
      { sub: 'Şarküteri, Kasap & Aktar', kw: ['peynir', 'kasar', 'pastirma', 'sucuk', 'zeytin', 'bal', 'kaymak', 'yumurta', 'pirzola', 'kiyma', 'fistik', 'kaju', 'baharat', 'aktar'] },
      { sub: 'Manav & Mevsim Meyvesi', kw: ['erik', 'cilek', 'incir', 'mandalina', 'avokado', 'domates', 'meyve', 'sebze', 'manav'] },
    ],
  },
};

const DOMAIN_LIST = Object.values(DOMAINS);

// Metinden marka veya ayırıcı spesifik ad çıkarma (ör. "Yacht Türkiye dergisi Kasım sayısı" -> "Yacht Türkiye")
const NOISE_WORDS = new Set([
  'dergi', 'dergisi', 'sayisi', 'sayi', 'lazim', 'ariyorum', 'nerede', 'var', 'mi', 'bulabilirim',
  'bulan', 'yapan', 'satan', 'yer', 'acil', 'tane', 'adet', 'paket', 'icin', 'gibi', 'acik',
  'ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik',
]);

function extractLeafLabel(rawText) {
  const cleaned = String(rawText || '').replace(/[?!.,;()\[\]"'“”]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const words = cleaned.split(' ').filter((w) => w.length >= 2 && !NOISE_WORDS.has(norm(w)));
  const pick = words.slice(0, 3).join(' ');
  return pick || cleaned.slice(0, 28);
}

/**
 * Herhangi bir ürün veya yardım çağrısı metnini otomatik analiz ederek
 * çok katmanlı kategori ağacı, kulvar (product/food) ve muhtemel dükkan türleri üretir.
 */
export function analyzeItem(text, { productId = null, placeCat = null } = {}) {
  const prod = productId ? PRODUCT_BY_ID[productId] : null;
  const hay = norm(`${text || ''} ${prod?.name || ''} ${(prod?.syn || []).join(' ')}`);

  let bestDomain = null;
  let bestSub = '';
  let bestScore = 0;

  for (const dom of DOMAIN_LIST) {
    for (const rule of dom.rules) {
      let score = 0;
      for (const kw of rule.kw) {
        if (hay.includes(kw)) score += kw.includes(' ') ? 3 : kw.length >= 5 ? 2 : 1.2;
      }
      if (score > bestScore) {
        bestScore = score;
        bestDomain = dom;
        bestSub = rule.sub;
      }
    }
  }

  // Metinden eşleşme çıkmazsa dükkan kategorisinden çıkarım yap
  if (!bestDomain && (placeCat || prod?.cats?.[0])) {
    const cat = placeCat || prod.cats[0];
    bestDomain = DOMAIN_LIST.find((d) => d.cats.includes(cat)) || null;
    if (bestDomain) bestSub = CATEGORIES[cat]?.name || bestDomain.name;
  }

  const isFood = bestDomain ? bestDomain.track === 'food' : !!(placeCat && CATEGORIES[placeCat]?.food);
  const track = isFood ? 'food' : 'product';
  const domain = bestDomain || (isFood
    ? { id: 'sokak_yemek', name: 'Yeme & İçme', track: 'food', icon: '🍽️', specialtyTitle: 'Lezzet Kaşifi', cats: ['restoran', 'lokanta', 'kafe'] }
    : { id: 'genel_urun', name: 'Genel Ürün', track: 'product', icon: '🔎', specialtyTitle: 'Şehir Kaşifi', cats: ['market', 'avm', 'bufe'] });

  const subParts = bestSub ? bestSub.split(' · ').map((s) => s.trim()).filter(Boolean) : [];
  const leaf = prod?.name || extractLeafLabel(text);
  const path = [domain.name, ...subParts];
  if (leaf && !path.some((p) => norm(p) === norm(leaf))) path.push(leaf);

  const cats = prod?.cats?.length ? prod.cats : placeCat ? [placeCat, ...domain.cats.filter((c) => c !== placeCat)] : domain.cats;

  return {
    track,
    domainId: domain.id,
    domainName: domain.name,
    icon: domain.icon,
    specialtyTitle: domain.specialtyTitle,
    path,
    cats: cats.slice(0, 5),
    canonicalName: leaf || (text || '').trim(),
  };
}

/**
 * Bir kullanıcının katkı ve çözümlerine bakarak baskın uzmanlık ünvanlarını tespit eder.
 * Ör: çağrı çözümlerinin %70'i otomotiv ise -> "Otomotivci" ünvanı.
 */
export function detectSpecialties(domainCounts) {
  if (!domainCounts || !domainCounts.size) return [];
  let total = 0;
  for (const v of domainCounts.values()) total += v;
  if (total < 3) return [];
  const out = [];
  for (const [domId, count] of domainCounts.entries()) {
    const share = count / total;
    const dom = DOMAINS[domId];
    if (!dom) continue;
    if ((total >= 3 && share >= 0.7) || (count >= 6 && share >= 0.5)) {
      out.push({ domainId: domId, title: dom.specialtyTitle, icon: dom.icon, share: Math.round(share * 100), count });
    }
  }
  return out.sort((a, b) => b.share - a.share || b.count - a.count);
}
