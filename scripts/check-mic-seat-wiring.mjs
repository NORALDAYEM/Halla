import { readFileSync } from 'node:fs';

// Regression guard for the 193 mic bug: the glass overlay renders its own
// seats grid above the ZEGO seats. If seats/onSeatTap are not wired, taps
// land on the overlay and never reach the seat-taking flow.
const native = readFileSync(
  'halaa-user-app-flutter/halaa_user_flutter/lib/screens/rooms/live_room_native.dart',
  'utf8',
);
const checks = [
  ['overlay seats wired', native.includes('seats: _overlaySeats()')],
  ['overlay seat tap wired', native.includes('onSeatTap: (seat) => unawaited(_handleSeatTap(seat.index - 1))')],
  ['taken seats tracked', native.includes('_takenSeats = Map<int, ZegoUIKitUser>.from(taken)')],
  ['strict publish token', native.includes('_renewTokenStrict(requirePublish: true)')],
  ['seat heartbeat', native.includes('_startSeatHeartbeat()')],
  ['arabic diagnostic', native.includes('تعذّر الصعود على المايك')],
];
const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
if (failed.length) {
  console.error('Mic seat wiring check FAILED:', failed.join(', '));
  process.exit(1);
}
console.log('Mic seat wiring OK:', checks.map(([name]) => name).join(', '));
