import { readFileSync } from 'node:fs';

// Regression guard: rooms use the stock ZEGO design (factory reset).
// No custom overlay/foreground may sit above the seats, and the seat
// tap must run the server reservation + publish-token flow with an
// Arabic diagnostic instead of failing silently.
const native = readFileSync(
  'halaa-user-app-flutter/halaa_user_flutter/lib/screens/rooms/live_room_native.dart',
  'utf8',
);
const checks = [
  ['no glass overlay', !native.includes('HalaaRoomGlassOverlay')],
  ['no custom foreground', !native.includes('config.foreground')],
  ['no custom seat rendering', !native.includes('foregroundBuilder') && !native.includes('backgroundBuilder')],
  ['default menu bars kept', !native.includes('topMenuBar.buttons = const []') && !native.includes('bottomMenuBar')],
  ['stock zego config', native.includes('ZegoUIKitPrebuiltLiveAudioRoomConfig.host()') && native.includes('ZegoUIKitPrebuiltLiveAudioRoomConfig.audience()')],
  ['seat tap wired', native.includes('onClicked: (index, user) => unawaited(_handleSeatTap(index))')],
  ['taken seats tracked', native.includes('_takenSeats = Map<int, ZegoUIKitUser>.from(taken)')],
  ['strict publish token', native.includes('_renewTokenStrict(requirePublish: true)')],
  ['seat heartbeat', native.includes('_startSeatHeartbeat()')],
  ['arabic diagnostic', native.includes('تعذّر الصعود على المايك')],
  ['no room timer', native.includes('config.duration.isVisible = false')],
  ['config created once', native.includes('_config = _createConfig()') && native.includes('config: _config')],
  ['seat name non-empty', native.includes("String get _providerUserName => _userName")],
  ['seat verified after take', native.includes('getSeatIndexByUserID(_providerUserId)')],
];
const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
if (failed.length) {
  console.error('Mic seat wiring check FAILED:', failed.join(', '));
  process.exit(1);
}
console.log('Mic seat wiring OK:', checks.map(([name]) => name).join(', '));
