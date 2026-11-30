"""Müdavim Android APK derleyici (sıfır Gradle bağımlılığı — doğrudan JDK + Android Build Tools).

Kullanım:
  # Vite derlemesi (dist/) ile (ör. GitHub Actions):
  python android/build_apk.py --dist dist --out mudavim-debug.apk

  # Node.js olmadan yerel kaynak + vendor dosyalarıyla:
  python android/build_apk.py --vendor-dir path/to/vendor --out mudavim.apk
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ANDROID_DIR = ROOT / "android"
CSS_IMPORT_RE = re.compile(r"^\s*import\s+['\"][^'\"]+\.css['\"]\s*;?\s*$", re.MULTILINE)


def run(cmd, env=None):
    print("+", " ".join(str(c) for c in cmd), flush=True)
    subprocess.run([str(c) for c in cmd], check=True, env=env)


def find_tool(directory, name):
    candidates = [name + ".bat", name + ".exe", name] if os.name == "nt" else [name]
    for c in candidates:
        p = Path(directory) / c
        if p.is_file():
            return p
    raise FileNotFoundError(f"Araç bulunamadı: {name} ({directory})")


def latest_dir(parent):
    dirs = [d for d in Path(parent).iterdir() if d.is_dir()]
    if not dirs:
        raise FileNotFoundError(f"Alt klasör yok: {parent}")
    return sorted(dirs)[-1]


def stage_web_assets(www_dir: Path, dist_dir: Path | None, vendor_dir: Path | None):
    www_dir.mkdir(parents=True, exist_ok=True)
    if dist_dir and dist_dir.is_dir():
        shutil.copytree(dist_dir, www_dir, dirs_exist_ok=True)
        print(f"Web paketi kopyalandı: {dist_dir} -> {www_dir}")
        return

    # Node.js / Vite olmadan kaynak dosyalarını + yerel vendor kütüphanelerini paketle
    if not vendor_dir or not vendor_dir.is_dir():
        raise SystemExit("Ya --dist ya da --vendor-dir verilmelidir.")

    pub = ROOT / "public"
    if pub.is_dir():
        shutil.copytree(pub, www_dir, dirs_exist_ok=True)

    src_out = www_dir / "src"
    for p in (ROOT / "src").rglob("*"):
        if not p.is_file():
            continue
        dst = src_out / p.relative_to(ROOT / "src")
        dst.parent.mkdir(parents=True, exist_ok=True)
        if p.suffix == ".js":
            txt = p.read_text(encoding="utf-8")
            txt = CSS_IMPORT_RE.sub("", txt)
            dst.write_text(txt, encoding="utf-8")
        else:
            shutil.copy2(p, dst)

    v_out = www_dir / "vendor"
    shutil.copytree(vendor_dir, v_out, dirs_exist_ok=True)
    (v_out / "maplibre-gl.mjs").write_text("export default window.maplibregl;\n", encoding="utf-8")

    inject = (
        '  <link rel="stylesheet" href="./src/styles.css" />\n'
        '  <link rel="stylesheet" href="./vendor/maplibre-gl.css" />\n'
        '  <script src="./vendor/maplibre-gl.js"></script>\n'
        '  <script type="importmap">{"imports":{"lucide":"./vendor/lucide.mjs","maplibre-gl":"./vendor/maplibre-gl.mjs"}}</script>\n'
    )
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    html = html.replace("</head>", inject + "</head>", 1)
    (www_dir / "index.html").write_text(html, encoding="utf-8")
    print(f"Yerel kaynak + vendor paketlendi -> {www_dir}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dist", help="Vite derleme klasörü (dist)")
    ap.add_argument("--vendor-dir", help="Yerel vendor klasörü (maplibre-gl.js, maplibre-gl.css, lucide.mjs)")
    ap.add_argument("--android-sdk", default=os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT"))
    ap.add_argument("--java-home", default=os.environ.get("JAVA_HOME"))
    ap.add_argument("--out", default=str(ROOT / "lazim.apk"))
    args = ap.parse_args()

    if not args.android_sdk:
        raise SystemExit("ANDROID_HOME / --android-sdk belirtilmedi.")
    sdk = Path(args.android_sdk)
    build_tools = latest_dir(sdk / "build-tools")
    platform = latest_dir(sdk / "platforms")
    android_jar = platform / "android.jar"

    aapt2 = find_tool(build_tools, "aapt2")
    d8 = find_tool(build_tools, "d8")
    zipalign = find_tool(build_tools, "zipalign")
    apksigner = find_tool(build_tools, "apksigner")

    env = os.environ.copy()
    if args.java_home:
        java_bin = Path(args.java_home) / "bin"
        env["JAVA_HOME"] = str(Path(args.java_home))
        env["PATH"] = str(java_bin) + os.pathsep + env.get("PATH", "")
        javac = find_tool(java_bin, "javac")
        keytool = find_tool(java_bin, "keytool")
    else:
        javac = "javac"
        keytool = "keytool"

    out_apk = Path(args.out).resolve()
    out_apk.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="mudavim_apk_") as td:
        tmp = Path(td)
        res_dir = tmp / "res"
        shutil.copytree(ANDROID_DIR / "res", res_dir)
        # Uygulama ikonlarını public/icons'tan ekle
        for mip, fname in [("mipmap-xxhdpi", "icon-192.png"), ("mipmap-xxxhdpi", "icon-512.png")]:
            src_ic = ROOT / "public" / "icons" / fname
            if src_ic.is_file():
                d = res_dir / mip
                d.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src_ic, d / "ic_launcher.png")

        assets_dir = tmp / "assets"
        stage_web_assets(
            assets_dir / "www",
            Path(args.dist) if args.dist else None,
            Path(args.vendor_dir) if args.vendor_dir else None,
        )

        # Sürüm: LAZIM_VERSION_CODE (ör. GitHub çalıştırma numarası) her derlemede artar
        manifest = tmp / "AndroidManifest.xml"
        mtxt = (ANDROID_DIR / "AndroidManifest.xml").read_text(encoding="utf-8")
        vcode = os.environ.get("LAZIM_VERSION_CODE")
        if vcode:
            mtxt = re.sub(r'android:versionCode="\d+"', f'android:versionCode="{int(vcode)}"', mtxt)
            mtxt = re.sub(r'android:versionName="[^"]*"', f'android:versionName="2.1.{int(vcode)}"', mtxt)
        manifest.write_text(mtxt, encoding="utf-8")

        # 1) Kaynakları derle ve bağla (aapt2)
        compiled_res = tmp / "compiled_res.zip"
        run([aapt2, "compile", "--dir", res_dir, "-o", compiled_res], env=env)

        gen_java = tmp / "gen"
        gen_java.mkdir()
        unaligned_apk = tmp / "unaligned.apk"
        run([
            aapt2, "link",
            "-o", unaligned_apk,
            "-I", android_jar,
            "--manifest", manifest,
            "-A", assets_dir,
            "--java", gen_java,
            "--auto-add-overlay",
            compiled_res,
        ], env=env)

        # 2) Java kodunu derle (javac)
        classes_dir = tmp / "classes"
        classes_dir.mkdir()
        java_files = list((ANDROID_DIR / "src").rglob("*.java")) + list(gen_java.rglob("*.java"))
        run([
            javac, "-encoding", "UTF-8",
            "-source", "11", "-target", "11",
            "-classpath", android_jar,
            "-d", classes_dir,
            *java_files,
        ], env=env)

        # 3) DEX oluştur (d8)
        dex_dir = tmp / "dex"
        dex_dir.mkdir()
        class_files = list(classes_dir.rglob("*.class"))
        run([d8, "--min-api", "24", "--lib", android_jar, "--output", dex_dir, *class_files], env=env)

        # 4) classes.dex'i APK içine yerleştir
        with zipfile.ZipFile(unaligned_apk, "a", compression=zipfile.ZIP_STORED) as zf:
            for dex in sorted(dex_dir.glob("*.dex")):
                zf.write(dex, dex.name)

        # 5) Hizala (zipalign)
        aligned_apk = tmp / "aligned.apk"
        run([zipalign, "-p", "-f", "4", unaligned_apk, aligned_apk], env=env)

        # 6) Kalıcı test anahtarıyla imzala (her sürüm bir öncekinin üzerine kurulabilsin diye anahtar sabit).
        #    LAZIM_KEYSTORE ortam değişkeniyle (ör. GitHub secret) gizli bir anahtar verilebilir.
        ks = Path(os.environ.get("LAZIM_KEYSTORE") or (ANDROID_DIR / "lazim-demo.keystore"))
        ks_pass = os.environ.get("LAZIM_KEYSTORE_PASS", "lazimdemo")
        ks_alias = os.environ.get("LAZIM_KEY_ALIAS", "lazim")
        if not ks.is_file():
            ks = tmp / "debug.keystore"
            run([keytool, "-genkeypair", "-keystore", ks, "-storepass", ks_pass, "-keypass", ks_pass, "-alias", ks_alias,
                 "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000", "-dname", "CN=Lazim Debug,O=Lazim,C=TR"], env=env)
        run([
            apksigner, "sign",
            "--ks", ks,
            "--ks-pass", f"pass:{ks_pass}",
            "--key-pass", f"pass:{ks_pass}",
            "--ks-key-alias", ks_alias,
            "--out", out_apk,
            aligned_apk,
        ], env=env)

        run([apksigner, "verify", "--verbose", out_apk], env=env)

    size_mb = out_apk.stat().st_size / (1024 * 1024)
    print(f"\nBASARILI: {out_apk} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
