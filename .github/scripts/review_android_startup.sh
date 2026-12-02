#!/usr/bin/env bash
set -euo pipefail
candidate=build/app/outputs/flutter-apk/app-debug.apk
pkg=com.halla.halaa_user_app
evidence="$PWD/build/startup-evidence"
mkdir -p "$evidence"
tools_dir="$(dirname "$(find "$ANDROID_HOME/build-tools" -name apksigner | sort -V | tail -1)")"
released="$RUNNER_TEMP/halaa-user-183.apk"
curl --fail --silent --show-error --location --retry 2 \
  https://github.com/NORALDAYEM/Halla/releases/download/android-3.2.1-183/Halaa-App-Android.apk -o "$released"
echo "25051b5a437ff3ea12d0efd3a7e46efd6165f7668f24882d7c9df6c627baf874  $released" | sha256sum -c -
cert() { "$tools_dir/apksigner" verify --print-certs "$1" | awk '/Signer #1 certificate SHA-256 digest:/{print $NF}'; }
old_cert="$(cert "$released")"
new_cert="$(cert "$candidate")"
expected="$(tr -d '[:space:]:' < "$GITHUB_WORKSPACE/.github/android-release-cert.sha256" | tr A-F a-f)"
test -n "$old_cert" && test -n "$new_cert" && test "$old_cert" = "$expected"
for apk in "$released" "$candidate"; do
  "$tools_dir/aapt" dump badging "$apk" > "$evidence/$(basename "$apk").txt"
  grep -F "package: name='$pkg'" "$evidence/$(basename "$apk").txt"
done
grep -F "versionCode='188' versionName='3.2.1'" "$evidence/app-debug.apk.txt"
sha256sum "$released" "$candidate" > "$evidence/SHA256SUMS"
echo "published-cert=$old_cert review-cert=$new_cert commit=$(git rev-parse HEAD)" > "$evidence/signatures.txt"
launch() {
  local label="$1"
  adb shell am force-stop "$pkg"
  adb shell am start -W -n "$pkg/.MainActivity" > "$evidence/$label-launch.txt"
  sleep 10
  adb shell pidof "$pkg" || { adb logcat -b crash -d -t 100; return 1; }
  adb exec-out screencap -p > "$evidence/$label.png"
}
adb install "$released"
launch published-183
if [ -n "$old_cert" ] && [ "$old_cert" = "$new_cert" ]; then
  adb install -r "$candidate"
  launch upgrade-from-183
else
  echo "Approved update from 183 not tested: CI candidate uses a different signing certificate." > "$evidence/upgrade-from-183.txt"
fi
adb uninstall com.halla.halaa_user_app || true
adb install "$candidate"
launch candidate-clean
adb shell run-as "$pkg" mkdir -p files
adb shell run-as "$pkg" touch files/halaa-review-marker
adb install -r "$candidate"
adb shell run-as "$pkg" test -f files/halaa-review-marker
launch candidate-reinstall
