"""Türkiye verisini (OSM tamamı + 20 ilde Overture) birleştirip küçük karelere (tile) böler.

Telefon sadece bulunduğu çevrenin karelerini indirir; böylece tüm ülke verisi tek dosyada yüklenmez.

Kullanım: python pipeline/build_tiles.py data_raw data_out
  data_raw/osm_tr.json          (osm_turkey.py çıktısı)
  data_raw/ov_*.jsonl           (overture_fetch.py çıktısı, isteğe bağlı)
  data_raw/provinces.json       (provinces.py çıktısı, isteğe bağlı)
Çıktı:
  data_out/index.json           veri sürümü, kare boyutu, sayımlar, iller
  data_out/t/<a>_<b>.json       kare: {"p": [[id,ad,kategori,enlem,boylam,yerleşimId,adres,saat,kaynak]], "l": {yerleşimId: [ad,enlem,boylam,ilçe]}}
"""
import glob
import json
import math
import os
import sys
from datetime import datetime, timezone

from build_places import load_osm, merge, norm, dist_m

TILE = 0.02  # derece (~2,2 km x 1,7 km). Uygulamadaki src/lib/tiles.js ile aynı olmalı.
PER_DEG = round(1 / TILE)
MAH_KINDS = ("neighbourhood", "suburb", "quarter", "village")
TOWN_KINDS = ("town", "city")


def tile_key(lat, lon):
    return f"{math.floor(lat * PER_DEG)}_{math.floor(lon * PER_DEG)}"


def load_overture_dir(raw):
    """overture_fetch.py'nin ürettiği ov_*.jsonl kayıtlarını okur (iller arası tekrarları atar)."""
    seen, out = set(), []
    for path in sorted(glob.glob(os.path.join(raw, "ov_*.jsonl"))):
        n = 0
        with open(path, encoding="utf-8") as f:
            for line in f:
                try:
                    rec = json.loads(line)
                except ValueError:
                    continue
                if rec["id"] in seen:
                    continue
                seen.add(rec["id"])
                out.append(rec)
                n += 1
        print(f"{os.path.basename(path)}: {n} kayıt", flush=True)
    return out


class Grid:
    """Basit ızgara indeksi: en yakın noktayı hızlı bulmak için."""

    def __init__(self, items, cell=0.05):
        self.cell = cell
        self.g = {}
        for it in items:
            self.g.setdefault((int(it["lat"] / cell), int(it["lon"] / cell)), []).append(it)

    def nearest(self, lat, lon, maxd):
        ci, cj = int(lat / self.cell), int(lon / self.cell)
        r = max(1, math.ceil(maxd / (self.cell * 85000)))
        best, bd = None, maxd
        for di in range(-r, r + 1):
            for dj in range(-r, r + 1):
                for it in self.g.get((ci + di, cj + dj), ()):
                    d = dist_m(lat, lon, it["lat"], it["lon"])
                    if d < bd:
                        best, bd = it, d
        return best


def prepare_localities(localities):
    """Aynı yeri anlatan nokta ve sınır kayıtlarını birleştir (aynı ad, ~1 km içinde)."""
    out, seen = [], {}
    for l in localities:
        key = (norm(l["name"]).replace(" ", ""), l["kind"] in TOWN_KINDS)
        if not key[0]:
            continue
        dup = False
        for o in seen.get(key, []):
            if dist_m(o["lat"], o["lon"], l["lat"], l["lon"]) < 1500:
                dup = True
                break
        if dup:
            continue
        seen.setdefault(key, []).append(l)
        out.append(dict(l))
    return out


def main():
    raw, out_dir = sys.argv[1], sys.argv[2]
    osm, localities = load_osm(os.path.join(raw, "osm_tr.json"))
    print(f"OSM: {len(osm)} yer, {len(localities)} yerleşim noktası", flush=True)
    ov = load_overture_dir(raw)
    print(f"Overture: {len(ov)} eşlenebilir yer", flush=True)
    places = merge(osm, ov) if ov else osm

    locs = prepare_localities(localities)
    mahs = [l for l in locs if l["kind"] in MAH_KINDS]
    towns = [l for l in locs if l["kind"] in TOWN_KINDS]
    town_grid = Grid(towns, 0.2)
    for i, m in enumerate(mahs):
        m["gid"] = i
        t = town_grid.nearest(m["lat"], m["lon"], 25000)
        m["district"] = t["name"] if t else ""
    mah_grid = Grid(mahs, 0.03)

    tiles = {}
    used_locs = {}
    for p in places:
        m = mah_grid.nearest(p["lat"], p["lon"], 3000)
        gid = m["gid"] if m else -1
        key = tile_key(p["lat"], p["lon"])
        t = tiles.setdefault(key, {"p": [], "l": {}})
        t["p"].append([p["id"], p["name"], p["cat"], round(p["lat"], 5), round(p["lon"], 5), gid,
                       p.get("addr", ""), p.get("hours", ""), p["src"]])
        if m:
            t["l"][str(gid)] = [m["name"], round(m["lat"], 5), round(m["lon"], 5), m["district"]]
            used_locs[gid] = m
    # Dükkanı olmayan ama karede bulunan mahalleleri de ekle (yardım çağrıları, pano için)
    for m in mahs:
        key = tile_key(m["lat"], m["lon"])
        if key in tiles:
            tiles[key]["l"].setdefault(str(m["gid"]), [m["name"], round(m["lat"], 5), round(m["lon"], 5), m["district"]])

    os.makedirs(os.path.join(out_dir, "t"), exist_ok=True)
    for key, t in tiles.items():
        t["p"].sort(key=lambda r: r[0])
        with open(os.path.join(out_dir, "t", f"{key}.json"), "w", encoding="utf-8") as f:
            json.dump(t, f, ensure_ascii=False, separators=(",", ":"))

    provinces = []
    pp = os.path.join(raw, "provinces.json")
    if os.path.exists(pp):
        with open(pp, encoding="utf-8") as f:
            provinces = [{"name": x["name"], "code": x["code"], "center": x["center"]} for x in json.load(f)]
    cats = {}
    for p in places:
        cats[p["cat"]] = cats.get(p["cat"], 0) + 1
    index = {
        "v": 2,
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "tile": TILE,
        "attribution": "© OpenStreetMap katkıcıları (ODbL) · Overture Maps Foundation (CDLA-Permissive 2.0, Foursquare kaynaklı kayıtlar Apache 2.0)",
        "counts": {"total": len(places), "osm": sum(1 for p in places if p["src"] & 1),
                   "overture": sum(1 for p in places if p["src"] & 2), "tiles": len(tiles), "localities": len(used_locs)},
        "provinces": provinces,
        "categories": dict(sorted(cats.items(), key=lambda kv: -kv[1])),
    }
    with open(os.path.join(out_dir, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, separators=(",", ":"))
    size = sum(os.path.getsize(os.path.join(out_dir, "t", n)) for n in os.listdir(os.path.join(out_dir, "t")))
    print(f"Toplam {len(places)} yer, {len(tiles)} kare, {size // (1024 * 1024)} MB -> {out_dir}")
    if len(places) < int(os.environ.get("MIN_PLACES", "1000")):
        raise SystemExit("Çok az yer bulundu, veri hattında sorun var")


if __name__ == "__main__":
    main()
