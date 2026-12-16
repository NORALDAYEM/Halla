import { existsSync, readFileSync } from 'node:fs';
const fail = (m) => { console.error(m); process.exit(1); };
// halaa-web must be download-only: a single redirect page, no Flutter build.
// Legacy generated assets may linger until the next CI publish replaces
// halaa-web/ wholesale; the entry page must already be download-only.
for (const page of ['index.html', '404.html', 'halla-web/index.html', 'halaa-web/index.html', 'zego-room.html']) {
  const html = readFileSync(page, 'utf8');
  if (!html.includes('/Halla/mobile-update.html')) fail(`${page} must redirect to the app download page`);
  if (/main\.dart\.js|flutter_bootstrap|ZegoExpress|zego-room\.html\?/.test(html)) fail(`${page} must not load browser rooms`);
}
// Admin web stays.
if (!existsSync('admin/index.html')) fail('admin web build must remain');
// User app web build is download-only.
const main = readFileSync('halaa-user-app-flutter/halaa_user_flutter/lib/main.dart', 'utf8');
if (!main.includes('if (kIsWeb)') || !main.includes('MobileDownloadApp')) fail('user app must show download-only screen on web');
const share = readFileSync('halaa-user-app-flutter/halaa_user_flutter/lib/screens/rooms/halaa_room_popups_primary.dart', 'utf8');
if (share.includes('zego-room.html')) fail('room share link must not open browser rooms');
console.log('mobile-only rooms check passed');
