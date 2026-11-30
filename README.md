# Lazım

Dükkanı değil **ürünü** ara: beyran, 12'lik cıvata, mavi A4, klima gider borusu… Çevrende nerede olduğunu, stoğunu ve en iyisini, oraya gidenler söyler.

- **Web:** https://borayasarbatmaz-commits.github.io/mudavim/ (Android'de Chrome ile aç, konum ve kamera izni ver)
- **APK:** https://github.com/borayasarbatmaz-commits/mudavim/raw/apk/lazim.apk

## Ne var

- **Ürün araması:** Türkçe karakter ve yazım farkına dayanıklı (havai / hawaii, beyran çorbası → beyran). Görülen yerler, stok durumu ve ürün puanı birlikte listelenir. Kimse görmediyse dükkan türünden tahmin gösterilir.
- **Harita:** Yakınlaşınca dükkan adı ve öne çıkan ürünü (en yüksek puanlı ya da en çok görülen) yazar. Dükkana dokununca **Yol tarifi** ve **AR'da gör** çıkar, altında dükkanın ürünleri ve stokları listelenir.
- **Puanlanan şey ürün:** Dükkanlar puanlanmaz; ürünler puanlanır. Gizli puan motoru (`src/lib/engine.js`) cömert/sert puan vereni düzeltir, tutarlı olana daha çok ağırlık verir.
- **Stok:** Her ürün için son görülme ve stok adedi. "−1 Aldım" ile stok canlı düşer, "yok" bildirimleri pini kapatabilir.
- **Esnaf bonusu:** Dükkan sahibi/çalışanı stokları doğru tuttukça o dükkandaki katkılarında %10 fazla XP alır. Bir müşteri "yok" derse bonus durur, 3 doğru güncellemeyle geri gelir.
- **Çağrılar:** Bulunamayan ürün için çağrı açılır, yerini gösteren XP kazanır. Ana sayfada öne çıkan görevler.
- **Uygulama içi yol tarifi ve AR** (kamera + GPS + pusula, "Hizala" düzeltmesi).

## Veri: Türkiye geneli

`Türkiye verisi` iş akışı (haftalık, `.github/workflows/data.yml`):

1. **OpenStreetMap, tüm Türkiye** (`pipeline/osm_turkey.py`): Geofabrik'in Türkiye dosyasından dükkanlar, restoranlar, mahalle ve ilçe noktaları.
2. **Overture Maps, en kalabalık 20 il** (`pipeline/provinces.py`, `pipeline/overture_fetch.py`): Foursquare Open Source Places (Apache 2.0), Meta ve Microsoft kayıtları (CDLA-Permissive 2.0). İller TÜİK 2025 nüfusuna göre: İstanbul, Ankara, İzmir, Bursa, Antalya, Konya, Şanlıurfa, Adana, Gaziantep, Kocaeli, Mersin, Diyarbakır, Hatay, Manisa, Kayseri, Samsun, Balıkesir, Tekirdağ, Aydın, Van.
3. **Birleştirme ve kareler** (`pipeline/build_tiles.py`): iki kaynak isim benzerliği ve mesafeyle birleşir, şirket/dernek gibi perakende olmayan kayıtlar elenir, veri 0,02°'lik (~2 km) karelere bölünür ve `data` dalına yazılır.

Telefon sadece bulunduğu ve haritada baktığı çevrenin karelerini indirir (`src/lib/tiles.js`) ve saklar. Kare verisi olmayan yerde canlı OpenStreetMap sorgusuna düşer.

Google verisi saklanmaz; yalnızca "Google Haritalar'da aç" bağlantısı vardır. OSM'den türeyen veri paylaşılırsa ODbL'nin "aynı lisansla paylaş" şartı geçerlidir.

## Demo uyarısı

- Diğer kullanıcıların teyit, puan ve çağrıları **simüledir** ve "demo" etiketi taşır. Senin katkıların yalnızca telefonunda (IndexedDB) saklanır.
- Profil → Demo araçları: simülasyonu ve konum kontrolünü kapatma, onay kuyruğu, gizli algoritma, esnaf bonusu testi.
- APK, `android/lazim-demo.keystore` test anahtarıyla imzalanır (her sürüm eskisinin üzerine kurulur). Mağaza sürümü için bu anahtar değil, gizli bir anahtar kullanılmalı (`LAZIM_KEYSTORE` ortam değişkeni).

## Geliştirme

```bash
npm install
# yerel test verisi: eski tek dosyalık veriyi karelere çevir
python3 pipeline/legacy_to_tiles.py places.json public/data
npm run build && npx vite preview --port 4174
python3 tests/e2e_ui.py            # arayüz testi (sanal telefon)
python3 -m pytest tests/           # veri hattı testleri
node tests/merchant.test.mjs       # esnaf bonusu testi
```
