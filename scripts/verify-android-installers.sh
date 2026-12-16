#!/usr/bin/env bash
# Strict verification for the two Android installers.
# Usage: scripts/verify-android-installers.sh [installers-dir] [pubspec.yaml]
# The GitHub workflow currently inlines these checks; keep this script as the
# canonical copy and point the workflow at it when workflow edits are possible.
set -euo pipefail
installers_dir="${1:-installers}"
pubspec="${2:-halaa-user-app-flutter/halaa_user_flutter/pubspec.yaml}"
b=$(find "$ANDROID_HOME/build-tools" -name aapt | sort -V | tail -1)
# pubspec.yaml may use CRLF; strip CR so versionCode comparison is exact.
version=$(sed -n 's/^version: //p' "$pubspec" | tr -d '\r')
test -n "$version"
cd "$installers_dir"
for file in *.apk; do
  pkg=com.halla.halaa_user_app
  if [[ "$file" == 'Halaa-Rooms-Android.apk' ]]; then pkg="$pkg.rooms"; fi
  "$(dirname "$b")/apksigner" verify "$file"
  "$b" dump badging "$file" > "$RUNNER_TEMP/manifest.txt"
  grep -F "package: name='$pkg' versionCode='${version##*+}' versionName='${version%+*}'" "$RUNNER_TEMP/manifest.txt"
  grep -F "launchable-activity: name='com.halla.halaa_user_app.MainActivity'" "$RUNNER_TEMP/manifest.txt"
  grep -F 'android.permission.RECORD_AUDIO' "$RUNNER_TEMP/manifest.txt"
  unzip -Z1 "$file" | grep -Ei '^lib/arm64-v8a/.*ZegoExpress.*\.so$' > "$RUNNER_TEMP/zego.txt"
  test -s "$RUNNER_TEMP/zego.txt"
done
