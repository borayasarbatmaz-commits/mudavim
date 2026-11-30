#!/usr/bin/env bash
# Android emülatörünü kurar, başlatır ve açılmasını bekler. Tüm çıktı test-out/emulator-console.txt dosyasına yazılır.
set -x
OUT="${SMOKE_OUT:-test-out}"
mkdir -p "$OUT"
API=34
IMG="system-images;android-${API};google_apis;x86_64"
SDK="${ANDROID_HOME:-$ANDROID_SDK_ROOT}"
BIN="$SDK/cmdline-tools/latest/bin"
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"
yes | "$BIN/sdkmanager" --licenses >/dev/null 2>&1
# Güncel komut satırı araçları (eski avdmanager yeni SDK dosyalarını okuyamıyor)
"$BIN/sdkmanager" "cmdline-tools;latest" >/dev/null 2>&1 || true
NEWBIN="$SDK/cmdline-tools/latest/bin"
[ -x "$SDK/cmdline-tools/latest-2/bin/avdmanager" ] && NEWBIN="$SDK/cmdline-tools/latest-2/bin"
yes | "$NEWBIN/sdkmanager" --licenses >/dev/null 2>&1
"$NEWBIN/sdkmanager" "platform-tools" "emulator" "$IMG" >/dev/null || exit 2
echo no | "$NEWBIN/avdmanager" create avd -n smoke -k "$IMG" -d pixel_6 -p "$ANDROID_AVD_HOME/smoke.avd" --force || exit 3
ls -la "$ANDROID_AVD_HOME"
"$SDK/emulator/emulator" -list-avds
ls -la /dev/kvm || true
echo "kvm check:"; "$SDK/emulator/emulator" -accel-check || true
nohup "$SDK/emulator/emulator" -avd smoke -no-window -gpu swiftshader_indirect -noaudio -no-boot-anim -no-snapshot \
  -camera-back none -memory 4096 > "$OUT/emulator-process.txt" 2>&1 &
export PATH="$SDK/platform-tools:$PATH"
timeout 300 adb wait-for-device || { echo "device did not appear"; cat "$OUT/emulator-process.txt" | tail -40; exit 4; }
for i in $(seq 1 120); do
  [ "$(timeout 10 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 5
done
adb shell getprop sys.boot_completed
adb shell input keyevent 82 || true
sleep 10
echo "emulator ready"
