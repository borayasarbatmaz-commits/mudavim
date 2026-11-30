"""Türkiye'nin tamamı için OpenStreetMap dükkanlarını ve yerleşim noktalarını çıkarır.

Geofabrik'in günlük Türkiye dosyası (.osm.pbf) indirilir, osmium ile sadece gereken etiketler süzülür,
pyosmium ile noktalar (yollar için ağırlık merkezi) okunur. Çıktı Overpass cevabıyla aynı biçimdedir,
böylece build_places.load_osm aynen kullanılır.

Kullanım: python pipeline/osm_turkey.py data_raw/osm_tr.json [--pbf mevcut.pbf]
"""
import argparse
import json
import os
import subprocess
import urllib.request

import osmium

GEOFABRIK = "https://download.geofabrik.de/europe/turkey-latest.osm.pbf"
FILTERS = [
    "nwr/shop",
    "nwr/amenity=restaurant,fast_food,cafe,pharmacy,marketplace,ice_cream,fuel",
    "nwr/craft=tailor,shoemaker,key_cutter,upholsterer,dressmaker",
    "n/place=neighbourhood,suburb,quarter,village,town,city",
]
KEEP_TAGS = ("name", "name:tr", "brand", "shop", "amenity", "craft", "cuisine", "opening_hours",
             "addr:street", "addr:housenumber", "place")


class Collector(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.elements = []

    def _tags(self, o):
        return {k: o.tags[k] for k in KEEP_TAGS if k in o.tags}

    def node(self, n):
        t = self._tags(n)
        if not (t.get("shop") or t.get("amenity") or t.get("craft") or t.get("place")):
            return
        if not n.location.valid():
            return
        self.elements.append({"type": "node", "id": n.id, "lat": round(n.location.lat, 6), "lon": round(n.location.lon, 6), "tags": t})

    def way(self, w):
        t = self._tags(w)
        if not (t.get("shop") or t.get("amenity") or t.get("craft")):
            return
        lats, lons = [], []
        for nd in w.nodes:
            if nd.location.valid():
                lats.append(nd.location.lat)
                lons.append(nd.location.lon)
        if not lats:
            return
        self.elements.append({"type": "way", "id": w.id, "center": {"lat": round(sum(lats) / len(lats), 6), "lon": round(sum(lons) / len(lons), 6)}, "tags": t})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--pbf", default="data_raw/turkey-latest.osm.pbf")
    args = ap.parse_args()
    os.makedirs(os.path.dirname(args.pbf) or ".", exist_ok=True)
    if not os.path.exists(args.pbf):
        print("Geofabrik Türkiye dosyası indiriliyor…", flush=True)
        urllib.request.urlretrieve(GEOFABRIK, args.pbf)
    print(f"PBF: {os.path.getsize(args.pbf) // (1024 * 1024)} MB", flush=True)
    filtered = args.pbf.replace(".osm.pbf", "-shops.osm.pbf")
    subprocess.run(["osmium", "tags-filter", "--overwrite", "-o", filtered, args.pbf, *FILTERS], check=True)
    h = Collector()
    h.apply_file(filtered, locations=True, idx="flex_mem")
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump({"elements": h.elements}, f, ensure_ascii=False)
    shops = sum(1 for e in h.elements if not e["tags"].get("place"))
    print(f"OSM Türkiye: {shops} dükkan/mekân, {len(h.elements) - shops} yerleşim noktası -> {args.out}")


if __name__ == "__main__":
    main()
