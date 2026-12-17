import 'dart:async';
import 'package:material_ui/material_ui.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:zego_uikit/zego_uikit.dart';
import 'package:zego_uikit_prebuilt_live_audio_room/zego_uikit_prebuilt_live_audio_room.dart';
import 'halaa_room_api_service.dart';

/// Stock ZEGO Live Audio Room (factory reset).
///
/// No custom overlay, seat rendering, menu bars or background: the room
/// uses ZEGO's default design, seats and settings so seat taps reach
/// ZEGO directly. The only Halaa logic kept is the server-side seat
/// reservation + publish-token renewal before sitting, with an Arabic
/// diagnostic naming the failing stage instead of silent failure.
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
  late final HalaaRoomApiService _api;
  Map<String, dynamic> _roomState = {};
  Timer? _tokenTimer;
  Timer? _syncTimer;
  Timer? _seatHeartbeat;
  int _tokenRetry = 0;
  bool _tokenErrorShown = false;
  int? _selfSeat;
  Map<int, ZegoUIKitUser> _takenSeats = {};
  bool _seatBusy = false;
  bool _selfMuted = false;
  // Created once: recreating the ZEGO config/events on every rebuild
  // (room state syncs every 5s) resets the prebuilt room and drops the
  // local seat, so the user's name never stays on the mic seat.
  late final ZegoUIKitPrebuiltLiveAudioRoomConfig _config;
  late final ZegoUIKitPrebuiltLiveAudioRoomEvents _events;

  String get _roomId => '${widget.session['roomID'] ?? widget.session['room'] ?? 'halaa_main_room'}';
  String get _userId => '${widget.session['userID'] ?? 'user'}';
  String _nonEmpty(Object? value, String fallback) {
    final text = '${value ?? ''}'.trim();
    return text.isEmpty ? fallback : text;
  }

  // Seat label: the real (Arabic) display name, never an empty string.
  String get _userName => _nonEmpty(
        widget.session['userName'],
        _nonEmpty(widget.session['providerUserName'], 'عضو هلا'),
      );
  String get _providerRoomId => '${widget.session['providerRoomID'] ?? _roomId}';
  String get _providerUserId => '${widget.session['providerUserID'] ?? _userId}';
  String get _providerUserName => _userName;
  String get _role => '${widget.session['role'] ?? 'member'}';
  bool get _isOwner => _role == 'owner' || _role == 'admin';

  @override
  void initState() {
    super.initState();
    _api = HalaaRoomApiService(
      serverEndpoint: widget.serverEndpoint,
      roomId: _roomId,
      userId: _userId,
      userName: _userName,
      role: _role,
      tokenProvider: widget.accessToken,
    );
    _config = _createConfig();
    _events = _createEvents();
    unawaited(_syncState());
    _scheduleTokenRenewal();
    _syncTimer = Timer.periodic(const Duration(seconds: 5), (_) => _syncState());
  }

  ZegoUIKitPrebuiltLiveAudioRoomConfig _createConfig() {
    final config = _isOwner
        ? ZegoUIKitPrebuiltLiveAudioRoomConfig.host()
        : ZegoUIKitPrebuiltLiveAudioRoomConfig.audience();
    config.turnOnMicrophoneWhenJoining = _isOwner;
    if (_isOwner) config.seat.takeIndexWhenJoining = 0;
    final roomConfig = widget.session['roomConfig'];
    config.seat.closeWhenJoining = roomConfig is Map &&
        (roomConfig['requireSeatApproval'] == true ||
            roomConfig['directSeatEnabled'] == false);
    // No elapsed-time counter (00:04) at the top of the room.
    config.duration.isVisible = false;
    return config;
  }

  ZegoUIKitPrebuiltLiveAudioRoomEvents _createEvents() {
    return ZegoUIKitPrebuiltLiveAudioRoomEvents(
      onLeaveConfirmation: (_, __) async {
        _releaseSeatWithoutBlocking();
        return true;
      },
      seat: ZegoLiveAudioRoomSeatEvents(
        onClicked: (index, user) => unawaited(_handleSeatTap(index)),
        onChanged: (taken, _) {
          int? mine;
          taken.forEach((idx, u) {
            if (u.id == _providerUserId) mine = idx;
          });
          if (mounted) {
            setState(() => _takenSeats = Map<int, ZegoUIKitUser>.from(taken));
          }
          if (mounted && mine != _selfSeat) {
            setState(() => _selfSeat = mine);
            if (mine == null) _seatHeartbeat?.cancel();
            unawaited(_syncSeatChange(mine));
          }
        },
      ),
    );
  }

  @override
  void dispose() {
    _tokenTimer?.cancel();
    _syncTimer?.cancel();
    _seatHeartbeat?.cancel();
    super.dispose();
  }

  Future<void> _syncState() async {
    final res = await _api.fetchRoomState();
    if (!mounted || res['ok'] != true) return;
    final room = res['room'] is Map ? Map<String, dynamic>.from(res['room'] as Map) : <String, dynamic>{};
    if (room.toString() != _roomState.toString()) {
      setState(() => _roomState = room);
    }
    final muted = room['mutedMicUsers'];
    if (muted is List && muted.contains(_userId) && !_selfMuted) {
      _selfMuted = true;
      ZegoUIKit().turnMicrophoneOn(false);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('تم كتم الميكروفون من إدارة الغرفة.')),
        );
      }
    }
    final banned = room['bannedUsers'];
    if (banned is Map && banned.containsKey(_userId) && mounted) {
      _releaseSeatWithoutBlocking();
      Navigator.of(context).maybePop();
    }
  }

  void _scheduleTokenRenewal([Duration delay = const Duration(minutes: 10)]) {
    _tokenTimer?.cancel();
    _tokenTimer = Timer(delay, () => unawaited(_renewToken()));
  }

  Future<Map<String, dynamic>> _renewTokenStrict({bool requirePublish = false}) async {
    final data = await widget.renew();
    final token = '${data['token'] ?? ''}'.trim();
    if (token.isEmpty) throw StateError('لم يصل رمز اتصال جديد من الخادم');
    if (requirePublish && data['canPublish'] != true) {
      throw StateError('الخادم لم يمنح صلاحية النشر بعد (الدور: ${data['role'] ?? 'غير معروف'})');
    }
    await ZegoUIKit().renewRoomToken(token);
    _tokenRetry = 0;
    _tokenErrorShown = false;
    final renewAfter = int.tryParse('${data['renewAfterSeconds'] ?? 600}') ?? 600;
    _scheduleTokenRenewal(Duration(seconds: renewAfter.clamp(60, 720)));
    return data;
  }

  Future<void> _renewToken() async {
    try {
      await _renewTokenStrict();
    } catch (_) {
      _tokenRetry++;
      final delay = Duration(seconds: [15, 30, 60, 120][(_tokenRetry - 1).clamp(0, 3)]);
      _scheduleTokenRenewal(delay);
      if (mounted && !_tokenErrorShown) {
        _tokenErrorShown = true;
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('تعذّر تجديد الاتصال الصوتي؛ سنعيد المحاولة تلقائياً.')),
        );
      }
    }
  }

  void _releaseSeatWithoutBlocking() {
    unawaited(widget.updateSeat(null).catchError((_) => <String, dynamic>{}));
  }

  Future<void> _syncSeatChange(int? index) async {
    try {
      await widget.updateSeat(index);
      await _renewTokenStrict(requirePublish: index != null);
      if (index != null) _startSeatHeartbeat();
    } catch (error) {
      if (!mounted || index == null) return;
      // The backend is authoritative for mic access. Undo a local seat
      // change when the server rejects it.
      try {
        await ZegoUIKitPrebuiltLiveAudioRoomController().seat.speaker.leave(showDialog: false);
      } catch (_) {
        ZegoUIKit().turnMicrophoneOn(false);
      }
      if (mounted) setState(() => _selfSeat = null);
      _micDiagnostic('مزامنة المقعد', error);
    }
  }

  void _micDiagnostic(String stage, Object? detail) {
    if (!mounted) return;
    final text = '$detail'.replaceFirst('Bad state: ', '').replaceFirst('Exception: ', '');
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        duration: const Duration(seconds: 8),
        content: Text('تعذّر الصعود على المايك — $stage: $text'),
      ),
    );
  }

  void _startSeatHeartbeat() {
    _seatHeartbeat?.cancel();
    // Server seat reservations expire after 120s; refresh while seated so
    // the publish privilege survives token renewal.
    _seatHeartbeat = Timer.periodic(const Duration(seconds: 60), (_) async {
      final seat = _selfSeat;
      if (seat == null) return;
      try {
        await widget.updateSeat(seat);
      } catch (_) {}
    });
  }

  Future<void> _handleSeatTap(int index) async {
    if (_seatBusy) return;
    final controller = ZegoUIKitPrebuiltLiveAudioRoomController();
    final occupant = _takenSeats[index];
    if (occupant != null) {
      if (occupant.id == _providerUserId) {
        _seatHeartbeat?.cancel();
        await controller.seat.speaker.leave(showDialog: true);
      } else {
        _micDiagnostic('المقعد', 'هذا المقعد مشغول بمستخدم آخر');
      }
      return;
    }
    final lockedSeats = _roomState['lockedSeats'];
    if (lockedSeats is List && lockedSeats.contains(index)) {
      _micDiagnostic('المقعد', 'هذا المقعد مقفل من إدارة الغرفة');
      return;
    }
    if (controller.seat.isRoomSeatLocked && !_isOwner) {
      _micDiagnostic('المقاعد', 'المقاعد مقفلة حالياً وتحتاج موافقة المضيف');
      return;
    }
    _seatBusy = true;
    try {
      final permission = await Permission.microphone.request();
      if (!mounted) return;
      if (!permission.isGranted) {
        _micDiagnostic(
          'إذن الميكروفون',
          permission.isPermanentlyDenied || permission.isRestricted
              ? 'الإذن مرفوض نهائياً، فعّله من إعدادات الجهاز ثم حاول مجدداً'
              : 'يلزم السماح باستخدام الميكروفون',
        );
        return;
      }
      // 1) Reserve the seat on the server. 2) Renew the ZEGO token and
      // verify publish privilege. 3) Sit via UIKit and turn the mic on.
      try {
        await widget.updateSeat(index);
      } catch (error) {
        _micDiagnostic('حجز المقعد في الخادم', error);
        return;
      }
      try {
        await _renewTokenStrict(requirePublish: true);
      } catch (error) {
        await widget.updateSeat(null).catchError((_) => <String, dynamic>{});
        _micDiagnostic('تجديد رمز الصوت', error);
        return;
      }
      final joined = await controller.seat.audience.take(index);
      // Verify the seat (and therefore the name on it) is really ours;
      // never announce mic success for a seat ZEGO did not grant.
      await Future<void>.delayed(const Duration(milliseconds: 350));
      final seatedIndex = controller.seat.getSeatIndexByUserID(_providerUserId);
      if (!joined || seatedIndex != index) {
        await widget.updateSeat(null).catchError((_) => <String, dynamic>{});
        await _renewToken();
        _micDiagnostic('مقعد ZEGO', 'رفضت خدمة الصوت الجلوس على المقعد ${index + 1}');
        return;
      }
      if (mounted) setState(() => _selfSeat = index);
      _startSeatHeartbeat();
      ZegoUIKit().turnMicrophoneOn(true);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('أنت الآن على المايك 🎙️')),
        );
      }
    } catch (error) {
      _micDiagnostic('غير متوقع', error);
    } finally {
      _seatBusy = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final appID = int.tryParse('${widget.session['appID'] ?? 828861219}') ?? 828861219;
    final token = '${widget.session['token'] ?? ''}';

    // Factory reset: stock ZEGO config, created once in initState.
    return Scaffold(
      body: ZegoUIKitPrebuiltLiveAudioRoom(
        appID: appID,
        userID: _providerUserId,
        userName: _providerUserName,
        roomID: _providerRoomId,
        token: token,
        config: _config,
        events: _events,
      ),
    );
  }
}
