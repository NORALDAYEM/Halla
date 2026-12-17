import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const version = JSON.parse(read('VERSION.json'));
const manifest = JSON.parse(read('app_version.json'));
const errors = [];

for (const pubspec of [
  'halaa-user-app-flutter/halaa_user_flutter/pubspec.yaml',
  'halaa-admin-app-flutter/halaa_admin_flutter/pubspec.yaml',
]) {
  const match = read(pubspec).match(/^version:\s*([0-9]+\.[0-9]+\.[0-9]+)\+(\d+)\s*$/m);
  if (!match) errors.push(`${pubspec}: missing version`);
  else if (match[1] !== version.version || Number(match[2]) !== version.sourceBuild) {
    errors.push(`${pubspec}: ${match[1]}+${match[2]} != VERSION.json ${version.version}+${version.sourceBuild}`);
  }
}

for (const app of ['user_app', 'admin_app']) {
  const entry = manifest[app];
  if (!entry) { errors.push(`app_version.json: missing ${app}`); continue; }
  if (entry.latest_version !== version.version) errors.push(`${app}: latest_version mismatch`);
  if (entry.latest_build !== version.releasedBuild) errors.push(`${app}: latest_build mismatch`);
  if (entry.min_required_build !== version.minRequiredBuild) errors.push(`${app}: min_required_build mismatch`);
  if (entry.review_candidate?.version !== version.version) errors.push(`${app}: review_candidate version mismatch`);
  if (entry.review_candidate?.build !== version.sourceBuild) errors.push(`${app}: review_candidate build mismatch`);
}
if (!(version.minRequiredBuild <= version.releasedBuild && version.releasedBuild <= version.sourceBuild)) {
  errors.push('Build ordering must be minRequiredBuild <= releasedBuild <= sourceBuild; latest_build is the published APK build, not a CI run number');
}
for (const app of ['user_app', 'admin_app']) {
  for (const [platform, entry] of Object.entries(manifest[app]?.platforms ?? {})) {
    if (entry.latest_build !== version.releasedBuild) errors.push(`${app}.${platform}: latest_build mismatch`);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`Version consistency OK: ${version.version} source +${version.sourceBuild}, released +${version.releasedBuild}, min +${version.minRequiredBuild}`);
