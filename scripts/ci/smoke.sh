#!/usr/bin/env bash
# Emülatörde duman testi: APK'yı kur, sahte konum ver (Darıca), aç, karşılamayı geç, ana sayfa / harita / arama
# ekranlarının görüntüsünü al, çökme ve JavaScript hatası var mı bak.
set -u
APK="$1"
OUT="${SMOKE_OUT:-test-out}"
PKG=com.lazim.app
UI="python3 scripts/ci/ui.py"
mkdir -p "$OUT"
result=pass

timeout 120 adb wait-for-device || { echo "status=no_device" > "$OUT/result.txt"; exit 1; }
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
timeout 240 adb install -r "$APK" || { echo "install failed"; echo "status=install_failed" > "$OUT/result.txt"; exit 1; }
for perm in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION CAMERA; do adb shell pm grant $PKG android.permission.$perm || true; done
adb shell settings put secure location_mode 3 || true
adb emu geo fix 29.3955 40.7735 || true
adb logcat -c
# Yavaş emülatörde sistem arayüzü yerleşsin
sleep 45
$UI anr; $UI anr; $UI anr
for i in 1 2 3; do
  adb shell am start -W -n $PKG/.MainActivity && sleep 8 && adb shell pidof $PKG && break
  sleep 10; $UI anr
done
echo "pid: $(adb shell pidof $PKG)"
sleep 40
adb emu geo fix 29.3955 40.7735 || true
$UI anr
$UI shot 01-karsilama
$UI tap "Başla" 30 || true
sleep 12
$UI shot 02-ana-sayfa
$UI scroll; sleep 2
$UI shot 03-gorevler
$UI tap "Harita" 15 || true
sleep 15
$UI shot 04-harita
$UI tap "Ana Sayfa" 10 || true
sleep 3
# ana sayfadaki büyük arama kutusu
adb shell input tap 480 846
sleep 2
adb shell input text "pide"
adb shell input keyevent 66
sleep 12
$UI shot 05-arama
# sonuçtaki ilk dükkana dokun (yol tarifi / AR düğmeleri görünmeli)
adb shell input tap 540 1700
sleep 6
$UI shot 06-urun

timeout 60 adb logcat -d > "$OUT/logcat.txt"
if grep -q "FATAL EXCEPTION" "$OUT/logcat.txt"; then
  grep -A40 "FATAL EXCEPTION" "$OUT/logcat.txt" > "$OUT/crash.txt"
  result=crash
fi
if ! adb shell pidof $PKG >/dev/null; then
  [ "$result" = pass ] && result=not_running
fi
grep -iE "chromium|console|lazim|Uncaught|TypeError" "$OUT/logcat.txt" | tail -300 > "$OUT/app-log.txt" || true
echo "status=$result" > "$OUT/result.txt"
echo "smoke result: $result"
[ "$result" = pass ]
