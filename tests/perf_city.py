"""Gerçek Türkiye verisiyle şehir şehir hız ve içerik testi.

Önkoşul: public/data içinde Türkiye kareleri ve `npx vite preview --port 4174` açık.
Her şehirde: açılış → çevre yüklenir → arama yapılır → harita açılır, yakınlaşılır.
"""
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright

URL = "http://localhost:4174/"
CHROME = os.environ.get("CHROME", "/usr/bin/google-chrome")
OUT = "/tmp/perf"
CITIES = [
    ("Kadıköy", 40.9875, 29.0300, "kahve"),
    ("Darıca", 40.7735, 29.3955, "pide"),
    ("Kızılay", 39.9208, 32.8541, "eczane"),
    ("Buca", 38.3880, 27.1750, "ekmek"),
    ("Erzurum", 39.9055, 41.2658, "market"),
]


async def run_city(p, name, lat, lon, q):
    b = await p.chromium.launch(executable_path=CHROME)
    ctx = await b.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, is_mobile=True, has_touch=True,
                              geolocation={"latitude": lat, "longitude": lon, "accuracy": 15},
                              permissions=["geolocation"], locale="tr-TR")
    pg = await ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    await pg.add_init_script("""
      window.__long = 0; window.__longMax = 0;
      try { new PerformanceObserver(l => { for (const e of l.getEntries()) { window.__long += e.duration; window.__longMax = Math.max(window.__longMax, e.duration); } }).observe({type: 'longtask', buffered: true}); } catch (e) {}
    """)
    t0 = time.time()
    await pg.goto(URL)
    await pg.wait_for_selector("#onbNick", timeout=20000)
    await pg.fill("#onbNick", "Test")
    await pg.click("#onbGo")
    # çevre yüklenene kadar bekle
    places = 0
    for _ in range(40):
        places = await pg.evaluate("__lazim.S.places.length")
        if places > 0:
            break
        await pg.wait_for_timeout(250)
    t_load = time.time() - t0
    await pg.wait_for_timeout(1500)
    st = await pg.evaluate("({p: __lazim.S.places.length, o: __lazim.S.offers.size, m: __lazim.S.mahalle.length, long: Math.round(window.__long), longMax: Math.round(window.__longMax)})")
    await pg.screenshot(path=f"{OUT}/{name}_1_home.png")

    t1 = time.time()
    await pg.fill("#homeQ", q)
    await pg.press("#homeQ", "Enter")
    await pg.wait_for_selector("#sheetBody [data-r], #sheetBody .empty", timeout=15000)
    t_search = time.time() - t1
    await pg.wait_for_timeout(800)
    nres = await pg.locator("#sheetBody [data-r]").count()
    first = (await pg.locator("#sheetBody [data-r]").first.inner_text()).replace("\n", " · ")[:120] if nres else "-"
    await pg.screenshot(path=f"{OUT}/{name}_2_search.png")

    # harita: aramayı kapat, haritaya geç, yakınlaş
    await pg.keyboard.press("Escape")
    await pg.click('#tabbar [data-tab="explore"]')
    await pg.wait_for_timeout(1500)
    await pg.evaluate(f"__lazim.App.map.jumpTo({{center: [{lon}, {lat}], zoom: 16.6}})")
    await pg.wait_for_timeout(5000)
    m = await pg.evaluate("""(() => { const map = __lazim.App.map; const s = map.getSource('places'); const f = (s && s._data && s._data.features) || [];
        const lbl = map.queryRenderedFeatures(undefined, {layers: ['places-labels-feat', 'places-labels-all'].filter(l => map.getLayer(l))});
        return {feat: f.length, labels: lbl.length, sample: lbl.slice(0, 3).map(x => x.properties.n + (x.properties.t ? ' / ' + x.properties.t : ''))}; })()""")
    await pg.screenshot(path=f"{OUT}/{name}_3_map.png")
    st2 = await pg.evaluate("({p: __lazim.S.places.length, long: Math.round(window.__long), longMax: Math.round(window.__longMax)})")
    await b.close()
    return dict(city=name, load_s=round(t_load, 1), places=st["p"], offers=st["o"], mahalle=st["m"], long_ms=st["long"], long_max=st["longMax"],
                search_s=round(t_search, 1), results=nres, first=first, map_feat=m["feat"], labels=m["labels"], label_sample=m["sample"],
                places_after_map=st2["p"], long_total=st2["long"], long_max_total=st2["longMax"], errors=errs[:3])


async def main():
    os.makedirs(OUT, exist_ok=True)
    only = sys.argv[1:]
    async with async_playwright() as p:
        for c in CITIES:
            if only and c[0] not in only:
                continue
            r = await run_city(p, *c)
            print(json.dumps(r, ensure_ascii=False))


asyncio.run(main())
