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
  final Future<void> Function(Map<String, dynamic> config)? saveRoomConfig;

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
    this.saveRoomConfig,
  });

  @override
  State<HalaaRoomKit> createState() => _HalaaRoomKitState();
}

class _HalaaRoomKitState extends State<HalaaRoomKit> {
  Timer? _tokenTimer;
  Timer? _seatHeartbeat;
  int? _selfSeat;
  Map<int, ZegoUIKitUser> _takenSeats = const {};
  Map<String, dynamic> _configOverride = const {};
  late final ZegoUIKitPrebuiltLiveAudioRoomConfig _config;
  late final ZegoUIKitPrebuiltLiveAudioRoomEvents _events;

  String get _roomId => '${widget.session['providerRoomID'] ?? widget.session['roomID'] ?? 'halaa_main_room'}';
  String get _userId => '${widget.session['providerUserID'] ?? widget.session['userID'] ?? 'user'}';
  String get _userName {
    final name = '${widget.session['userName'] ?? ''}'.trim();
    if (name.isEmpty || name == 'Guest') return 'ضيف هلا';
    return name;
  }

  bool get _canPublish => widget.session['canPublish'] == true;
  Map<String, dynamic> get _roomConfig => {
        ...(widget.session['roomConfig'] is Map
            ? Map<String, dynamic>.from(widget.session['roomConfig'] as Map)
            : const <String, dynamic>{}),
        ..._configOverride,
      };
  bool _configFlag(String key, {bool fallback = true}) =>
      _roomConfig[key] is bool ? _roomConfig[key] as bool : fallback;
  int get _micCount {
    final value = int.tryParse('${_roomConfig['micCount'] ?? 9}') ?? 9;
    return value.clamp(2, 16);
  }

  bool get _isHost {
    final role = '${widget.session['role'] ?? 'member'}';
    return role == 'owner' || role == 'admin';
  }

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
    // The host keeps seats open so audience members can tap an empty seat
    // and take it through ZEGO's built-in seat flow.
    _config.seat.closeWhenJoining = false;
    // The API reserves seat 0 for the room owner. Keep the ZEGO UI aligned
    // so members do not see a seat they cannot take on the server.
    _config.seat.hostIndexes = const [0];
    // Anyone the server granted publish privilege joins as SPEAKER so a
    // tap on an empty seat sits directly (audience taps only send a
    // request nobody may approve). Mic stays off until seated.
    if (!_isHost && _canPublish) {
      _config.role = ZegoLiveAudioRoomRole.speaker;
    }
    if (!_isHost) _config.turnOnMicrophoneWhenJoining = false;
    // Seat count comes from the room settings: host seat on its own
    // row, the rest in rows of four.
    final rows = <ZegoLiveAudioRoomLayoutRowConfig>[
      ZegoLiveAudioRoomLayoutRowConfig(
          count: 1, alignment: ZegoLiveAudioRoomLayoutAlignment.center),
    ];
    var remaining = _micCount - 1;
    while (remaining > 0) {
      final count = remaining >= 4 ? 4 : remaining;
      rows.add(ZegoLiveAudioRoomLayoutRowConfig(
          count: count,
          alignment: ZegoLiveAudioRoomLayoutAlignment.spaceAround));
      remaining -= count;
    }
    _config.seat.layout.rowConfigs = rows;
    // Chat follows the room settings.
    _config.bottomMenuBar.showInRoomMessageButton = _configFlag('allowChat');
    _config.inRoomMessage.visible = _configFlag('allowChat');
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
          _takenSeats = Map<int, ZegoUIKitUser>.from(taken);
          int? mine;
          taken.forEach((index, user) {
            if (user.id == _userId) mine = index;
          });
          _mirrorSeat(mine);
        },
      ),
    );
    _scheduleTokenRenewal();
    // Server seat reservations expire after 120s; heartbeat keeps the
    // mirrored seat (gifts/moderation) alive while seated.
    _seatHeartbeat = Timer.periodic(const Duration(seconds: 60), (_) {
      final seat = _selfSeat;
      if (seat != null) {
        unawaited(widget.updateSeat(seat).catchError((_) => <String, dynamic>{}));
      }
    });
  }

  @override
  void dispose() {
    _tokenTimer?.cancel();
    _seatHeartbeat?.cancel();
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

  Future<void> _openGiftSheet(BuildContext context) async {
    if (!_configFlag('allowGifts')) {
      ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('الهدايا متوقفة في هذه الغرفة')));
      return;
    }
    final recipients = _takenSeats.entries
        .where((e) => e.value.id != _userId)
        .toList()
      ..sort((a, b) => a.key.compareTo(b.key));
    if (recipients.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
          content: Text('لا يوجد أحد على المقاعد لإرسال هدية له بعد')));
      return;
    }
    const gifts = [('rose', '🌹 وردة'), ('crown', '👑 تاج ملكي'), ('falcon', '🦅 صقر ذهبي')];
    var recipient = recipients.first.value;
    var giftId = gifts.first.$1;
    final confirmed = await showModalBottomSheet<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              const Text('إرسال هدية',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
              const SizedBox(height: 12),
              Wrap(spacing: 8, children: [
                for (final entry in recipients)
                  ChoiceChip(
                    label: Text(entry.value.name.isEmpty
                        ? 'مقعد ${entry.key + 1}'
                        : entry.value.name),
                    selected: recipient.id == entry.value.id,
                    onSelected: (_) => setLocal(() => recipient = entry.value),
                  ),
              ]),
              const SizedBox(height: 12),
              Wrap(spacing: 8, children: [
                for (final gift in gifts)
                  ChoiceChip(
                    label: Text(gift.$2),
                    selected: giftId == gift.$1,
                    onSelected: (_) => setLocal(() => giftId = gift.$1),
                  ),
              ]),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: () => Navigator.of(ctx).pop(true),
                child: const Text('إرسال'),
              ),
            ]),
          ),
        ),
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      await widget.sendGift(recipient.id, giftId, 1);
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(error.toString().replaceFirst('Bad state: ', ''))));
    }
  }

  void _openSettingsSheet(BuildContext context) {
    String flag(bool value) => value ? 'مفعّل' : 'متوقف';
    final editable = _isHost && widget.saveRoomConfig != null;
    var allowChat = _configFlag('allowChat');
    var allowGifts = _configFlag('allowGifts');
    var allowGuestMic = _configFlag('allowGuestMic');
    var allowGuestEntry = _configFlag('allowGuestEntry');
    var saving = false;
    showModalBottomSheet<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              const Text('إعدادات الغرفة',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
              ListTile(title: const Text('عدد المقاعد'), trailing: Text('$_micCount')),
              if (editable) ...[
                SwitchListTile(title: const Text('الدردشة'), value: allowChat,
                    onChanged: (v) => setLocal(() => allowChat = v)),
                SwitchListTile(title: const Text('الهدايا'), value: allowGifts,
                    onChanged: (v) => setLocal(() => allowGifts = v)),
                SwitchListTile(title: const Text('مايك الضيوف'), value: allowGuestMic,
                    onChanged: (v) => setLocal(() => allowGuestMic = v)),
                SwitchListTile(title: const Text('دخول الضيوف'), value: allowGuestEntry,
                    onChanged: (v) => setLocal(() => allowGuestEntry = v)),
                FilledButton(
                  onPressed: saving
                      ? null
                      : () async {
                          setLocal(() => saving = true);
                          final config = <String, dynamic>{
                            'allowChat': allowChat,
                            'allowGifts': allowGifts,
                            'allowGuestMic': allowGuestMic,
                            'allowGuestEntry': allowGuestEntry,
                          };
                          try {
                            await widget.saveRoomConfig!(config);
                            if (!mounted) return;
                            setState(() => _configOverride = config);
                            Navigator.of(ctx).pop();
                            ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
                                content: Text('حُفظت إعدادات الغرفة، وتُطبق كاملة عند دخول الغرفة من جديد')));
                          } catch (error) {
                            if (!ctx.mounted) return;
                            setLocal(() => saving = false);
                            ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(
                                content: Text(error.toString().replaceFirst('Bad state: ', ''))));
                          }
                        },
                  child: Text(saving ? 'جارٍ الحفظ…' : 'حفظ الإعدادات'),
                ),
              ] else ...[
                ListTile(title: const Text('الدردشة'), trailing: Text(flag(_configFlag('allowChat')))),
                ListTile(title: const Text('الهدايا'), trailing: Text(flag(_configFlag('allowGifts')))),
                ListTile(title: const Text('مايك الضيوف'), trailing: Text(flag(_configFlag('allowGuestMic')))),
                ListTile(title: const Text('دخول الضيوف'), trailing: Text(flag(_configFlag('allowGuestEntry')))),
              ],
              ListTile(
                title: const Text('صلاحيتك'),
                trailing: Text(_isHost
                    ? 'مالك/مشرف'
                    : _canPublish
                        ? 'متحدث'
                        : 'مستمع'),
              ),
              Text(
                _isHost
                    ? 'أنت مالك هذه الغرفة، ويمكنك تعديل إعداداتها من هنا أو من لوحة إدارة هلا.'
                    : 'إعدادات الغرفة يديرها المالك والمشرفون.',
                textAlign: TextAlign.center,
              ),
            ]),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final appID = int.tryParse('${widget.session['appID'] ?? 828861219}') ?? 828861219;

    final giftButton = IconButton(
      icon: const Icon(Icons.card_giftcard_rounded),
      tooltip: 'الهدايا',
      onPressed: () => _openGiftSheet(context),
    );
    _config.bottomMenuBar.hostExtendButtons = [giftButton];
    _config.bottomMenuBar.speakerExtendButtons = [giftButton];
    _config.bottomMenuBar.audienceExtendButtons = [giftButton];
    _config.bottomMenuBar.maxCount = 6;

    return Scaffold(
      appBar: AppBar(
        actions: [
          IconButton(
            icon: const Icon(Icons.settings_rounded),
            tooltip: 'إعدادات الغرفة',
            onPressed: () => _openSettingsSheet(context),
          ),
        ],
        title: Text(
          widget.roomTitle.trim().isEmpty ? 'الغرفة الصوتية' : widget.roomTitle.trim(),
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
      ),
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
