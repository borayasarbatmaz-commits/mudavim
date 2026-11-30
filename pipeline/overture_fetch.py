"""20 il için Overture places verisini indirir ve hemen Lazım kayıtlarına çevirir (ov_<il>.jsonl).
Ham dosya disk dolmasın diye silinir. Bir il başarısız olursa diğerlerine devam eder.

Kullanım: python pipeline/overture_fetch.py data_raw/provinces.json data_raw
"""
import json
import os
import subprocess
import sys
import time

from build_places import overture_feature


def main():
    prov_path, out_dir = sys.argv[1], sys.argv[2]
    with open(prov_path, encoding="utf-8") as f:
        provs = json.load(f)
    os.makedirs(out_dir, exist_ok=True)
    ok = 0
    for p in provs:
        out = os.path.join(out_dir, f"ov_{p['code']}.geojsonseq")
        final = os.path.join(out_dir, f"ov_{p['code']}.jsonl")
        if os.path.exists(final) and os.path.getsize(final) > 0:
            ok += 1
            continue
        bbox = ",".join(str(x) for x in p["bbox"])
        t0 = time.time()
        try:
            subprocess.run(["overturemaps", "download", f"--bbox={bbox}", "-f", "geojsonseq", "--type=place", "-o", out],
                           check=True, timeout=1200)
            raw_mb = os.path.getsize(out) // (1024 * 1024)
            n = 0
            with open(out, encoding="utf-8") as fin, open(final, "w", encoding="utf-8") as fout:
                for line in fin:
                    line = line.strip().lstrip("\x1e")
                    if not line:
                        continue
                    try:
                        rec = overture_feature(json.loads(line))
                    except ValueError:
                        continue
                    if rec:
                        fout.write(json.dumps(rec, ensure_ascii=False) + "\n")
                        n += 1
            os.remove(out)
            ok += 1
            print(f"{p['name']}: {raw_mb} MB ham -> {n} kayıt, {time.time() - t0:.0f} sn", flush=True)
        except Exception as e:  # noqa: BLE001
            print(f"{p['name']}: Overture indirilemedi ({e})", flush=True)
            if os.path.exists(out):
                os.remove(out)
    print(f"Overture: {ok}/{len(provs)} il")


if __name__ == "__main__":
    main()
