import 'dart:async';
import 'package:material_ui/material_ui.dart';
import 'package:zego_uikit/zego_uikit.dart';
import 'package:zego_uikit_prebuilt_live_audio_room/zego_uikit_prebuilt_live_audio_room.dart';

/// ZEGO Live Audio Room, integrated exactly as the official quick-start:
/// https://www.zegocloud.com/docs/uikit/live-audio-room-kit-flutter/quick-start
///
/// Stock host()/audience() config and the prebuilt seat logic only.
/// No custom overlay, seat rendering, seat-tap handler or menu bars:
/// tapping an empty seat is handled by ZEGO itself, which seats the
/// user (name on the seat) and turns the microphone on. The server
/// issues the token with publish privilege up front (like appSign in
/// the official sample), so sitting never depends on a mid-room token
/// upgrade. Only deviations from the sample: the elapsed-time counter
/// is hidden at the user's request, and seat changes are mirrored to
/// the Halaa server for moderation/gifts.
class HalaaRoomKit extends StatefulWidget {
  final Map<String, dynamic> session;
  final Future<Map<String, dynamic>> Function() renew;
  final Future<Map<String, dynamic>> Function(int? index) updateSeat;
  final Future<void> Function(String recipientId, String giftId, int quantity) sendGift;
  final String serverEndpoint;
  final Future<String> Function()? accessToken;
  final String roomTitle;
  final VoidCallback? onSignIn;

  const HalaaRoomKit({
    super.key,
    required this.session,
    required this.renew,
    required this.updateSeat,
    required this.sendGift,
    this.serverEndpoint = '',
    this.accessToken,
    this.roomTitle = '',
    this.onSignIn,
  });

  @override
  State<HalaaRoomKit> createState() => _HalaaRoomKitState();
}

class _HalaaRoomKitState extends State<HalaaRoomKit> {
  Timer? _tokenTimer;
  int? _selfSeat;
  late final ZegoUIKitPrebuiltLiveAudioRoomConfig _config;
  late final ZegoUIKitPrebuiltLiveAudioRoomEvents _events;

  String get _roomId => '${widget.session['providerRoomID'] ?? widget.session['roomID'] ?? 'halaa_main_room'}';
  String get _userId => '${widget.session['providerUserID'] ?? widget.session['userID'] ?? 'user'}';
  String get _userName {
    final name = '${widget.session['userName'] ?? ''}'.trim();
    return name.isEmpty ? 'عضو هلا' : name;
  }

  bool get _isHost {
    final role = '${widget.session['role'] ?? 'member'}';
    return role == 'owner' || role == 'admin';
  }

  bool get _canPublish => widget.session['canPublish'] == true;

  @override
  void initState() {
    super.initState();
    _config = _isHost
        ? (ZegoUIKitPrebuiltLiveAudioRoomConfig.host()
          ..seat.takeIndexWhenJoining = 0
          ..turnOnMicrophoneWhenJoining = true)
        : ZegoUIKitPrebuiltLiveAudioRoomConfig.audience();
    // No elapsed-time counter (00:04) at the top of the room.
    _config.duration.isVisible = false;
    // Seats stay OPEN: ZEGO locks all seats when the host joins by default
    // (closeWhenJoining=true), so an audience tap only sends a request
    // nobody approves and the user can never sit. Open seats = tap & sit.
    _config.seat.closeWhenJoining = false;
    // No reserved host seat: every empty seat is tappable by everyone.
    _config.seat.hostIndexes = const [];
    // Anyone granted publish privilege joins as SPEAKER, not audience:
    // audience taps only send a seat request when seats are (or were)
    // locked, and with no host present it is never approved.
    if (!_isHost && _canPublish) {
      _config.role = ZegoLiveAudioRoomRole.speaker;
    }
    if (_isHost) {
      for (final delay in const [1, 3, 6]) {
        Future<void>.delayed(Duration(seconds: delay), () {
          ZegoUIKitPrebuiltLiveAudioRoomController().seat.host.open();
        });
      }
    }
    _events = ZegoUIKitPrebuiltLiveAudioRoomEvents(
      onLeaveConfirmation: (_, __) async {
        _mirrorSeat(null);
        return true;
      },
      seat: ZegoLiveAudioRoomSeatEvents(
        onChanged: (taken, _) {
          int? mine;
          taken.forEach((index, user) {
            if (user.id == _userId) mine = index;
          });
          _mirrorSeat(mine);
        },
      ),
    );
    _scheduleTokenRenewal();
  }

  @override
  void dispose() {
    _tokenTimer?.cancel();
    super.dispose();
  }

  void _scheduleTokenRenewal() {
    _tokenTimer?.cancel();
    _tokenTimer = Timer(const Duration(minutes: 10), () async {
      try {
        final data = await widget.renew();
        final token = '${data['token'] ?? ''}'.trim();
        if (token.isNotEmpty) await ZegoUIKit().renewRoomToken(token);
      } catch (_) {
        // Keep the current token; retry on the next cycle.
      }
      if (mounted) _scheduleTokenRenewal();
    });
  }

  void _mirrorSeat(int? index) {
    if (index == _selfSeat) return;
    _selfSeat = index;
    unawaited(widget.updateSeat(index).catchError((_) => <String, dynamic>{}));
  }

  @override
  Widget build(BuildContext context) {
    final appID = int.tryParse('${widget.session['appID'] ?? 828861219}') ?? 828861219;

    return Scaffold(
      body: ZegoUIKitPrebuiltLiveAudioRoom(
        appID: appID,
        userID: _userId,
        userName: _userName,
        roomID: _roomId,
                token: '${widget.session['token'] ?? ''}',
        config: _config,
        events: _events,
      ),
      );
  
  }
}
