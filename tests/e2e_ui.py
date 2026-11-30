"""Arayüz uçtan uca testi (sanal Android telefon, sahte konum: Darıca).

Önkoşul: public/data içinde kare verisi ve `npx vite preview --port 4174` açık.
Kullanım: python3 tests/e2e_ui.py [adres] [ekran görüntüsü klasörü]
"""
import asyncio
import os
import sys

from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4174/"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/lazim_e2e"
CHROME = os.environ.get("CHROME", "/usr/bin/google-chrome")
fails = []


def check(cond, msg):
    print(("✓ " if cond else "✗ ") + msg)
    if not cond:
        fails.append(msg)


async def main():
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"])
        ctx = await b.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                  geolocation={"latitude": 40.7735, "longitude": 29.3955, "accuracy": 15},
                                  permissions=["geolocation", "camera"], locale="tr-TR")
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(URL)
        await pg.wait_for_timeout(5000)
        check(await pg.locator("#onbNick").count() == 1, "karşılama ekranı açıldı")
        await pg.fill("#onbNick", "Test")
        await pg.click("#onbGo")
        await pg.wait_for_timeout(1500)
        st = await pg.evaluate("({p: __lazim.S.places.length, o: __lazim.S.offers.size, m: __lazim.S.mahalle.length})")
        check(st["p"] > 100, f"çevredeki kareler yüklendi ({st['p']} dükkan, {st['m']} mahalle)")
        check(await pg.locator(".hm-search input").count() == 1, "ana sayfada büyük arama kutusu var")
        check(await pg.locator(".task-card").count() >= 1, "öne çıkan görev kartları görünüyor")
        await pg.screenshot(path=f"{OUT}/1_home.png")

        await pg.fill("#homeQ", "beyran")
        await pg.press("#homeQ", "Enter")
        await pg.wait_for_timeout(2500)
        n = await pg.locator("#sheetBody [data-r]").count()
        check(n > 0, f"“beyran” araması sonuç verdi ({n})")
        await pg.screenshot(path=f"{OUT}/2_search.png")

        await pg.locator("#sheetBody [data-r]").first.click()
        await pg.wait_for_timeout(1500)
        check(await pg.locator("#sheetBody [data-rate]").count() == 1, "ürün kartında “Puan ver” var (puanlanan şey ürün)")
        await pg.locator("#sheetBody [data-back]").click()
        await pg.wait_for_timeout(1500)
        body = await pg.locator("#sheetBody").inner_text()
        check(await pg.locator("#sheetBody [data-nav]").count() == 1 and await pg.locator("#sheetBody [data-ar]").count() == 1, "dükkan kartında Yol tarifi ve AR'da gör var")
        check(await pg.locator("#sheetBody [data-confirm]").count() == 0 and await pg.locator("#sheetBody [data-rate]").count() == 0, "dükkan kartında “Burada var / Puanla” düğmesi yok")
        check("Ürünler ve stok" in body.replace("ÜRÜNLER VE STOK", "Ürünler ve stok"), "dükkan kartı ürünleri ve stoğu listeliyor")
        await pg.screenshot(path=f"{OUT}/3_place.png")

        geo = await pg.evaluate("""(() => { const s = __lazim.App.map.getSource('places'); const d = s && s._data; const f = (d && d.features) || [];
            return { n: f.length, feat: f.filter(x => x.properties.t).length }; })()""")
        check(geo["n"] > 100 and geo["feat"] > 0, f"haritada dükkan noktaları ve öne çıkan ürün etiketleri hazır ({geo['feat']} etiketli)")

        for t in ("help", "board", "profile"):
            await pg.click(f'#tabbar [data-tab="{t}"]')
            await pg.wait_for_timeout(1500)
            await pg.screenshot(path=f"{OUT}/4_{t}.png")
        check(not errs, "sayfa hatası yok" + (f": {errs[:3]}" if errs else ""))
        await b.close()
    print("\nSONUÇ:", "BAŞARILI" if not fails else f"{len(fails)} HATA")
    sys.exit(1 if fails else 0)


asyncio.run(main())
