# ZEGO Live Audio Room patterns in Halla

Reference (patterns only, no copied code): ZEGOCLOUD Live Audio Room Kit
Flutter docs — customize seats, host/audience configs, free vs request
seat mode, sound waves around avatars, extendable menu bars, in-room chat.

## Applied
- Dedicated host seat: `seat.hostIndexes=[0]`, host auto-takes seat 0
  (`takeIndexWhenJoining`), crown badge on host seat, shield badge for
  room moderators (from server `moderators`).
- Seat layouts: `zego_host_top` (host centered alone, then rows of 4,
  spaceAround) or `single_row` grid; selectable per room in the room
  admin panel (`micLayout`, validated server-side) and as a global
  default in the admin control center (`rooms.seatLayout`).
- Free vs request mode: `directSeatEnabled` / `requireSeatApproval`
  (server-enforced in voice-access); request mode also locks seats on
  join in the client (`closeWhenJoining`) until host approval.
- Sound waves: `showSoundWaveInAudioMode` on speaking seats; global
  toggle `rooms.showSoundWave` in control center.
- Host/moderator controls (existing, server-authorized): seat lock,
  remove from mic, mute mic/chat, kick/ban, approve seat requests,
  moderator permissions (canManageMics/canKickBan/canManageChat/
  canChangeTheme/canManageEvents), gifts, chat moderation, themes.
- Global defaults in admin control center: seatLayout, seatMode,
  showSoundWave, hostSeatReserved, coHostEnabled, giftBanner.

## Official references
- https://www.zegocloud.com/docs/uikit/live-audio-room-kit-flutter/overview
- https://www.zegocloud.com/docs/uikit/live-audio-room-kit-flutter/quick-start
- https://www.zegocloud.com/docs/uikit/live-audio-room-kit-flutter/custom-prebuilt-features/customize-the-seats
- https://github.com/ZEGOCLOUD/zego_uikit_prebuilt_live_audio_room_example_flutter
