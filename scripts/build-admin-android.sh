#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../halaa-admin-app-flutter/halaa_admin_flutter"
flutter pub get
flutter build apk --release --dart-define=HALAA_SERVER_URL="${HALAA_SERVER_URL:-https://halla-server.onrender.com}"
mkdir -p ../../installers
cp build/app/outputs/flutter-apk/app-release.apk ../../installers/Halaa-Admin-Android.apk
echo "Built installers/Halaa-Admin-Android.apk (com.halla.halaa_admin_app)"
