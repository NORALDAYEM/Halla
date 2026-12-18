import { readFileSync } from 'node:fs';

// Regression guard: rooms are the official ZEGO Live Audio Room
// integration only. No custom overlay, seat rendering or seat-tap
// handler may override the prebuilt seat logic, the timer stays
// hidden, and the server grants publish privilege up front.
const native = readFileSync(
  'halaa-user-app-flutter/halaa_user_flutter/lib/screens/rooms/live_room_native.dart',
  'utf8',
);
const access = readFileSync('server/src/modules/voice-rooms/voice-access.mjs', 'utf8');
const checks = [
  ['no glass overlay', !native.includes('HalaaRoomGlassOverlay')],
  ['no custom foreground', !native.includes('config.foreground') && !native.includes('foregroundBuilder') && !native.includes('backgroundBuilder')],
  ['stock zego config', native.includes('ZegoUIKitPrebuiltLiveAudioRoomConfig.host()') && native.includes('ZegoUIKitPrebuiltLiveAudioRoomConfig.audience()')],
  ['prebuilt seat logic untouched', !native.includes('onClicked') && !native.includes('audience.take') && !native.includes('_handleSeatTap')],
  ['seat changes mirrored', native.includes('onChanged: (taken, _)')],
  ['no room timer', native.includes('_config.duration.isVisible = false')],
  ['config created once', native.includes('config: _config')],
  ['seat name non-empty', native.includes("'ضيف هلا'")],
  ['publish privilege up front', access.includes('manager || !isGuest || allowGuestMic')],
  ['seats open not locked', native.includes('_config.seat.closeWhenJoining = false')],
  ['publishers join as speaker', native.includes('ZegoLiveAudioRoomRole.speaker')],
  ['mic off until seated', native.includes('_config.turnOnMicrophoneWhenJoining = false')],
  ['seat count from room settings', native.includes('_config.seat.layout.rowConfigs = rows')],
  ['chat follows room settings', native.includes('showInRoomMessageButton')],
  ['gift button wired', native.includes('_openGiftSheet') && native.includes('widget.sendGift')],
  ['settings sheet wired', native.includes('_openSettingsSheet')],
  ['owner settings editable', native.includes('saveRoomConfig') && native.includes('SwitchListTile')],
  ['seat heartbeat', native.includes('_seatHeartbeat')],
  ['server-reserved host seat stays reserved', native.includes('_config.seat.hostIndexes = const [0]')],
  ['native room title remains visible', native.includes('widget.roomTitle.trim()')],
  ['host unlocks seats', native.includes('.seat.host.open()')],
];
const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
if (failed.length) {
  console.error('Mic seat wiring check FAILED:', failed.join(', '));
  process.exit(1);
}
console.log('Mic seat wiring OK:', checks.map(([name]) => name).join(', '));
