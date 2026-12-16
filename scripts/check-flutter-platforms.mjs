#!/usr/bin/env node
// Fails when committed Flutter platform config loses permissions, OAuth
// deep links, or Firebase files that CI regeneration used to wipe.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const strictAdmin = process.argv.includes('--strict-admin');
const failures = [];
const warnings = [];

function check(label, ok) {
  if (!ok) failures.push(label);
}
function contains(file, needle, label) {
  const full = path.join(root, file);
  check(`${label} (${file})`, existsSync(full) && readFileSync(full, 'utf8').includes(needle));
}

const user = 'halaa-user-app-flutter/halaa_user_flutter';
const manifest = `${user}/android/app/src/main/AndroidManifest.xml`;
for (const permission of ['INTERNET', 'ACCESS_NETWORK_STATE', 'RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS']) {
  contains(manifest, `android.permission.${permission}`, `missing ${permission}`);
}
contains(manifest, 'com.halla.voiceclubs', 'missing OAuth deep-link scheme');
contains(`${user}/android/app/google-services.json`, 'com.halla.halaa_user_app', 'missing/mismatched google-services.json');
contains(`${user}/android/app/build.gradle.kts`, 'com.google.gms.google-services', 'google-services plugin not applied');
contains(`${user}/ios/Runner/Info.plist`, 'NSMicrophoneUsageDescription', 'missing iOS microphone usage');
contains(`${user}/ios/Runner/Info.plist`, 'com.halla.voiceclubs', 'missing iOS OAuth URL scheme');
check('missing GoogleService-Info.plist', existsSync(path.join(root, user, 'ios/Runner/GoogleService-Info.plist')));

const admin = 'halaa-admin-app-flutter/halaa_admin_flutter';
contains(`${admin}/android/app/src/main/AndroidManifest.xml`, 'android.permission.INTERNET', 'admin missing INTERNET');
contains(`${admin}/android/app/build.gradle.kts`, 'com.halla.halaa_admin_app', 'admin applicationId mismatch');
contains(`${admin}/lib/core/api/halaa_central_admin_api.dart`, 'https://halla-server.onrender.com', 'admin API default mismatch');
for (const platform of ['ios']) {
  const present = existsSync(path.join(root, admin, platform));
  if (!present) {
    const message = `admin app has no committed ${platform}/ platform; CI regenerates it`;
    if (strictAdmin) failures.push(message); else warnings.push(message);
  }
}

for (const warning of warnings) console.warn(`WARN: ${warning}`);
if (failures.length) {
  for (const failure of failures) console.error(`FAIL: ${failure}`);
  process.exit(1);
}
console.log('Flutter platform config OK');
