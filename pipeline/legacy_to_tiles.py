"""Eski tek dosyalık places.json verisini kare (tile) biçimine çevirir (geçiş ve yerel test için)."""
import json, math, os, sys
src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src, encoding='utf-8'))
PER = 50
tiles = {}
for r in d['places']:
    key = f"{math.floor(r[3]*PER)}_{math.floor(r[4]*PER)}"
    t = tiles.setdefault(key, {'p': [], 'l': {}})
    t['p'].append(r)
    if r[5] >= 0:
        m = d['mahalle'][r[5]]
        t['l'][str(r[5])] = [m[0], m[1], m[2], d['districts'][m[3]] if m[3] >= 0 else '']
os.makedirs(os.path.join(out, 't'), exist_ok=True)
for k, t in tiles.items():
    json.dump(t, open(os.path.join(out, 't', f'{k}.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
json.dump({'v': 2, 'generated': d.get('generated', 'test'), 'tile': 0.02, 'counts': {'total': len(d['places']), 'tiles': len(tiles)}, 'provinces': [], 'attribution': d.get('attribution', '')},
          open(os.path.join(out, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False)
print(len(tiles), 'kare')
