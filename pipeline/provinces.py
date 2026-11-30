"""Overture (Foursquare + Meta + Microsoft) verisiyle zenginleştirilen en kalabalık 20 il.

OpenStreetMap verisi Türkiye'nin tamamı için alınır; bu 20 ilde ayrıca Overture kayıtları eklenir.
Sıralama TÜİK ADNKS (2025) nüfusuna göredir.

Kullanım: python pipeline/provinces.py cikti.json
Sınırlar Overpass'tan alınır; alınamazsa il merkezi etrafında yaklaşık kutu kullanılır.
"""
import json
import sys
import urllib.parse
import urllib.request

# (ad, ISO 3166-2, merkez enlem, merkez boylam, yedek yarıçap derece)
PROVINCES = [
    ("İstanbul", "TR-34", 41.01, 28.98, 0.75), ("Ankara", "TR-06", 39.93, 32.86, 1.3),
    ("İzmir", "TR-35", 38.42, 27.14, 0.9), ("Bursa", "TR-16", 40.19, 29.06, 0.8),
    ("Antalya", "TR-07", 36.90, 30.70, 1.2), ("Konya", "TR-42", 37.87, 32.48, 1.6),
    ("Şanlıurfa", "TR-63", 37.16, 38.79, 1.0), ("Adana", "TR-01", 37.00, 35.32, 0.9),
    ("Gaziantep", "TR-27", 37.07, 37.38, 0.7), ("Kocaeli", "TR-41", 40.77, 29.92, 0.5),
    ("Mersin", "TR-33", 36.81, 34.64, 1.0), ("Diyarbakır", "TR-21", 37.91, 40.24, 0.9),
    ("Hatay", "TR-31", 36.20, 36.16, 0.7), ("Manisa", "TR-45", 38.61, 27.43, 0.8),
    ("Kayseri", "TR-38", 38.72, 35.48, 0.9), ("Samsun", "TR-55", 41.29, 36.33, 0.8),
    ("Balıkesir", "TR-10", 39.65, 27.88, 1.0), ("Tekirdağ", "TR-59", 40.98, 27.51, 0.6),
    ("Aydın", "TR-09", 37.84, 27.84, 0.7), ("Van", "TR-65", 38.50, 43.38, 1.0),
]

OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]


def fetch_bounds():
    codes = "|".join(p[1] for p in PROVINCES)
    q = f'[out:json][timeout:120];rel["boundary"="administrative"]["admin_level"="4"]["ISO3166-2"~"^({codes})$"];out bb tags;'
    data = urllib.parse.urlencode({"data": q}).encode()
    for url in OVERPASS:
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": "lazim-data/1.0"})
            with urllib.request.urlopen(req, timeout=180) as r:
                js = json.loads(r.read())
            out = {}
            for el in js.get("elements", []):
                b = el.get("bounds")
                code = (el.get("tags") or {}).get("ISO3166-2")
                if b and code:
                    out[code] = (b["minlon"], b["minlat"], b["maxlon"], b["maxlat"])
            if len(out) >= 15:
                return out
        except Exception as e:  # noqa: BLE001
            print("Overpass sınır hatası:", e, flush=True)
    return {}


def main():
    out_path = sys.argv[1] if len(sys.argv) > 1 else "provinces.json"
    bounds = fetch_bounds()
    rows = []
    for name, code, lat, lon, r in PROVINCES:
        bb = bounds.get(code) or (lon - r * 1.3, lat - r, lon + r * 1.3, lat + r)
        rows.append({"name": name, "code": code, "center": [lat, lon], "bbox": [round(x, 4) for x in bb], "exact": code in bounds})
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=1)
    print(f"{len(rows)} il ({sum(r['exact'] for r in rows)} tanesi gerçek sınırla) -> {out_path}")


if __name__ == "__main__":
    main()
