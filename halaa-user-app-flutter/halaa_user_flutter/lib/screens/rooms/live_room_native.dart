import 'dart:async';
import '../../modules/gifts/halaa_animation_engine.dart';
import 'package:material_ui/material_ui.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:zego_uikit/zego_uikit.dart';
import 'package:zego_uikit_prebuilt_live_audio_room/zego_uikit_prebuilt_live_audio_room.dart';
import 'halaa_room_admin_panel.dart';
import 'halaa_room_api_service.dart';
import 'halaa_room_glass_overlay.dart';
import 'halaa_room_popups_extras.dart';
import 'halaa_room_popups_media.dart';
import 'halaa_room_popups_primary.dart';
import 'halaa_room_seats_grid.dart';
import 'halaa_room_theme_engine.dart';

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
  HalaaRoomThemeConfig _theme = HalaaRoomThemeConfig.defaultPurple;
  Map<String, dynamic> _roomState = {};
  List<HalaaDynamicButtonConfig> _tools = const [];
  List<Map<String, dynamic>> _chat = [];
  List<Map<String, dynamic>> _announcements = [];
  Map<String, dynamic>? _replyTo;

  Timer? _tokenTimer;
  int _tokenRetry = 0;
  bool _tokenErrorShown = false;
  Timer? _syncTimer;
  final _chatCtrl = TextEditingController();
  final _chatScroll = ScrollController();

  int _micCount = 5;
  int _pendingReqs = 0;
  int? _selfSeat;
  Map<int, ZegoUIKitUser> _takenSeats = {};
  Timer? _seatHeartbeat;
  bool _seatBusy = false;
  bool _selfMuted = false;
  bool _roomMuted = false;
  bool _speakerOn = true;
  double _roomVol = 0.85;
  double _musicVol = 0.5;
  double _giftVol = 0.7;

  bool _hideChat = false;
  bool _disableGifts = false;
  bool _disableEntry = false;
  bool _hideAnns = false;
  bool _muteMinor = false;
  bool _annCollapsed = false;
  bool _jumpLatest = false;
  String _quality = 'high';

  String get _roomId => '${widget.session['roomID'] ?? widget.session['room'] ?? 'halaa_main_room'}';
  String get _userId => '${widget.session['userID'] ?? 'user'}';
  String get _userName => '${widget.session['userName'] ?? 'عضو هلا'}';
  String get _providerRoomId => '${widget.session['providerRoomID'] ?? _roomId}';
  String get _providerUserId => '${widget.session['providerUserID'] ?? _userId}';
  String get _providerUserName => '${widget.session['providerUserName'] ?? _userName}';
  String get _role => '${widget.session['role'] ?? 'member'}';
  bool get _isOwner => _role == 'owner' || _role == 'admin';
  bool get _canManage => _isOwner || _role == 'moderator';
  bool get _lowQ => _quality == 'low';

  String _appUserIdFromProvider(String providerId) {
    final match = RegExp(
      r'^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$',
      caseSensitive: false,
    ).firstMatch(providerId);
    if (match == null) return providerId;
    return '${match[1]}-${match[2]}-${match[3]}-${match[4]}-${match[5]}'.toLowerCase();
  }

  @override
  void initState() {
    super.initState();
    final rc = widget.session['roomConfig'] is Map ? Map<String, dynamic>.from(widget.session['roomConfig'] as Map) : const <String, dynamic>{};
    final c = int.tryParse('${rc['micCount'] ?? 5}') ?? 5;
    _micCount = [5, 8, 10, 15, 20].contains(c) ? c : 5;
    _api = HalaaRoomApiService(serverEndpoint: widget.serverEndpoint, roomId: _roomId, userId: _userId, userName: _userName, role: _role, tokenProvider: widget.accessToken);
    _chatScroll.addListener(() {
      if (!_chatScroll.hasClients) return;
      final atBottom = _chatScroll.offset >= _chatScroll.position.maxScrollExtent - 40;
      if (_jumpLatest == atBottom && mounted) setState(() => _jumpLatest = !atBottom);
    });
    _bootstrap();
    _scheduleTokenRenewal();
    _syncTimer = Timer.periodic(const Duration(seconds: 5), (_) => _syncState());
  }

  @override
  void dispose() {
    _tokenTimer?.cancel();
    _syncTimer?.cancel();
    _seatHeartbeat?.cancel();
    _chatCtrl.dispose();
    _chatScroll.dispose();
    super.dispose();
  }

  Future<void> _bootstrap() async {
    final cached = await HalaaRoomThemeCache.loadTheme(_roomId);
    if (mounted) setState(() => _theme = cached);
    await _syncState();
    final tools = await _api.fetchDynamicMenus();
    const actions = {'open_themes', 'open_room_admin', 'open_friends', 'open_events', 'open_tasks'};
    if (mounted) setState(() => _tools = tools.where((tool) => actions.contains(tool.actionKey) && (tool.actionKey != 'open_room_admin' || _canManage)).toList());
  }

  Future<void> _syncState() async {
    final res = await _api.fetchRoomState();
    if (!mounted || res['ok'] != true) return;
    final room = res['room'] is Map ? Map<String, dynamic>.from(res['room'] as Map) : <String, dynamic>{};
    final th = res['activeTheme'] is Map ? Map<String, dynamic>.from(res['activeTheme'] as Map) : null;
    final msgs = room['chatMessages'] is List ? (room['chatMessages'] as List).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList() : _chat;
    final anns = room['announcements'] is List ? (room['announcements'] as List).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList() : _announcements;
    final reqs = room['requests'] is List ? (room['requests'] as List).where((e) => e is Map && e['status'] == 'pending').length : 0;
    final srvMics = int.tryParse('${room['micCount'] ?? _micCount}') ?? _micCount;
    setState(() {
      _roomState = room;
      _chat = msgs;
      _announcements = anns;
      _pendingReqs = reqs;
      if ([5, 8, 10, 15, 20].contains(srvMics)) _micCount = srvMics;
      if (th != null) {
        _theme = HalaaRoomThemeConfig.fromJson(th);
        HalaaRoomThemeCache.saveTheme(_roomId, _theme);
      }
    });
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
    } catch (error) {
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

  // ZEGO Live Audio Room pattern: dedicated host seat centered on its own
  // row, remaining speaker seats in rows of four (spaceAround).
  List<ZegoLiveAudioRoomLayoutRowConfig> _hostTopRows(int count) {
    final rows = <ZegoLiveAudioRoomLayoutRowConfig>[
      ZegoLiveAudioRoomLayoutRowConfig(count: 1, alignment: ZegoLiveAudioRoomLayoutAlignment.center, seatSpacing: 0),
    ];
    var rem = count - 1;
    while (rem > 0) {
      final take = rem >= 4 ? 4 : rem;
      rows.add(ZegoLiveAudioRoomLayoutRowConfig(count: take, alignment: ZegoLiveAudioRoomLayoutAlignment.spaceAround, seatSpacing: 0));
      rem -= take;
    }
    return rows;
  }

  List<ZegoLiveAudioRoomLayoutRowConfig> _seatRows(int count) {
    if (count == 5) return [ZegoLiveAudioRoomLayoutRowConfig(count: 5, alignment: ZegoLiveAudioRoomLayoutAlignment.spaceEvenly, seatSpacing: 0)];
    if (count == 8) {
      return [
        ZegoLiveAudioRoomLayoutRowConfig(count: 4, alignment: ZegoLiveAudioRoomLayoutAlignment.spaceEvenly, seatSpacing: 0),
        ZegoLiveAudioRoomLayoutRowConfig(count: 4, alignment: ZegoLiveAudioRoomLayoutAlignment.spaceEvenly, seatSpacing: 0),
      ];
    }
    final rows = <ZegoLiveAudioRoomLayoutRowConfig>[];
    var rem = count;
    while (rem > 0) {
      final take = rem >= 5 ? 5 : rem;
      rows.add(ZegoLiveAudioRoomLayoutRowConfig(count: take, alignment: ZegoLiveAudioRoomLayoutAlignment.spaceEvenly, seatSpacing: 0));
      rem -= take;
    }
    return rows;
  }

  List<HalaaRoomMemberInfo> _members() {
    final users = ZegoUIKit().getAllUsers();
    if (users.isEmpty) {
      return [HalaaRoomMemberInfo(id: _userId, name: _userName, role: _role, onMic: _selfSeat != null, seatIndex: _selfSeat)];
    }
    return users.map((u) {
      final isSelf = u.id == _providerUserId;
      return HalaaRoomMemberInfo(
        id: _appUserIdFromProvider(u.id),
        name: isSelf ? _userName : (u.name.isNotEmpty ? u.name : u.id),
        role: isSelf ? _role : 'member',
        onMic: isSelf && _selfSeat != null,
      );
    }).toList();
  }

  Future<void> _sendChat(String text, {String type = 'text'}) async {
    final clean = text.trim();
    if (clean.isEmpty) return;
    _chatCtrl.clear();
    final reply = _replyTo;
    setState(() => _replyTo = null);
    final res = await _api.sendChat(text: clean, type: type, replyTo: reply);
    if (res['ok'] == true && res['message'] is Map && mounted) {
      setState(() => _chat = [..._chat, Map<String, dynamic>.from(res['message'] as Map)]);
      Future.delayed(const Duration(milliseconds: 80), _scrollLatest);
    } else if (mounted && res['error'] != null) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('${res['error']}')));
    }
  }

  void _scrollLatest() {
    if (_chatScroll.hasClients) {
      _chatScroll.animateTo(_chatScroll.position.maxScrollExtent, duration: const Duration(milliseconds: 220), curve: Curves.easeOut);
    }
  }

  void _openThemes() => showHalaaThemeSelectorSheet(
    context: context, currentTheme: _theme, api: _api, canPersistRoomTheme: _canManage, lowQualityMode: _lowQ,
    onApplyTheme: (next) { setState(() => _theme = next); HalaaRoomThemeCache.saveTheme(_roomId, next); },
  );

  void _openAdmin() => showHalaaRoomAdminPanel(context: context, theme: _theme, api: _api, roomState: _roomState, onSettingsSaved: _syncState, lowQualityMode: _lowQ);

  void _openGifts({String? preselectedId}) => showHalaaGiftsSheet(
    context: context, theme: _theme, api: _api, recipients: _members().where((m) => m.id != _userId).toList(), preselectedRecipientId: preselectedId, lowQualityMode: _lowQ,
    onSendGift: (id, gift, qty) => widget.sendGift(id, gift['id'] as String, qty),
  );

  void _openMembers() => showHalaaMembersSheet(
    context: context, theme: _theme, api: _api, members: _members(), roomState: _roomState, isAdmin: _canManage, lowQualityMode: _lowQ,
    onSendGift: (m) => _openGifts(preselectedId: m.id),
    onPrivateMessage: (m) => showHalaaPrivateMessagesSheet(context: context, theme: _theme, api: _api, initialPeerId: m.id, initialPeerName: m.name, lowQualityMode: _lowQ),
    onInviteToMic: (m) => _api.createRequest(type: 'invite', note: m.id),
    onRemoveFromMic: (m) => _api.memberAction(action: 'remove_mic', targetUserId: m.id),
  );

  void _onTool(HalaaDynamicButtonConfig tool) {
    if (tool.actionKey == 'open_themes') { _openThemes(); }
    else if (tool.actionKey == 'open_room_admin') { _openAdmin(); }
    else if (tool.actionKey == 'open_friends') { _openMembers(); }
    else if (tool.actionKey == 'open_events') { showHalaaChampionSheet(context: context, theme: _theme, api: _api, lowQualityMode: _lowQ); }
    else if (tool.actionKey == 'open_tasks') { showHalaaLuckyTreasureSheet(context: context, theme: _theme, api: _api, lowQualityMode: _lowQ); }
    else { ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('تعذّر فتح هذا الخيار'))); }
  }

  void _minimize() {
    try { ZegoUIKitPrebuiltLiveAudioRoomController().minimize.minimize(context); } catch (_) { Navigator.of(context).maybePop(); }
  }

  Future<void> _leave() async {
    _releaseSeatWithoutBlocking();
    if (mounted) Navigator.of(context).maybePop();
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
      if (!mounted) return;
      if (index != null) {
        // The backend is authoritative for mic access. Undo a local seat change
        // when the server rejects it so the UI cannot imply that speaking began.
        try {
          await ZegoUIKitPrebuiltLiveAudioRoomController()
              .seat.speaker
              .leave(showDialog: false);
        } catch (_) {
          ZegoUIKit().turnMicrophoneOn(false);
        }
        if (mounted) setState(() => _selfSeat = null);
        _micDiagnostic('مزامنة المقعد', error);
      }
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
      try { await widget.updateSeat(seat); } catch (_) {}
    });
  }

  List<HalaaSeatModel> _overlaySeats() {
    final locked = _roomState['lockedSeats'];
    return List<HalaaSeatModel>.generate(_micCount, (index) {
      final user = _takenSeats[index];
      final isLocked = locked is List && locked.contains(index);
      return HalaaSeatModel(
        index: index + 1,
        state: user != null
            ? HalaaSeatState.occupied
            : (isLocked ? HalaaSeatState.locked : HalaaSeatState.empty),
        userName: user?.name,
        isHost: index == 0,
      );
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
    if (!_isOwner && controller.seat.isAHostSeatIndex(index)) {
      _micDiagnostic('المقعد', 'مقعد المضيف محجوز لمالك الغرفة، اختر مقعداً آخر');
      return;
    }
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
        _micDiagnostic('إذن الميكروفون', permission.isPermanentlyDenied || permission.isRestricted
            ? 'الإذن مرفوض نهائياً، فعّله من إعدادات الجهاز ثم حاول مجدداً'
            : 'يلزم السماح باستخدام الميكروفون');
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
      if (!joined && !_isOwner) {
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
    final roomName = '${_roomState['name'] ?? (widget.roomTitle.isNotEmpty ? widget.roomTitle : _roomId)}';
    final annText = _announcements.isNotEmpty ? '${_announcements.first['text']}' : '${_roomState['welcomeMessage'] ?? 'مرحباً بك في غرف هلا الصوتية'}';

    final config = _isOwner ? ZegoUIKitPrebuiltLiveAudioRoomConfig.host() : ZegoUIKitPrebuiltLiveAudioRoomConfig.audience();
    config.turnOnMicrophoneWhenJoining = _isOwner;
    config.seat.hostIndexes = const [0];
    if (_isOwner) config.seat.takeIndexWhenJoining = 0;
    // Request mode (ZEGO): seats start locked until host approves.
    config.seat.closeWhenJoining = _roomState['requireSeatApproval'] == true || _roomState['directSeatEnabled'] == false;
    config.seat.layout.rowConfigs = _roomState['micLayout'] == 'zego_host_top' ? _hostTopRows(_micCount) : _seatRows(_micCount);
config.seat.layout.rowSpacing = 6;
config.seat.showSoundWaveInAudioMode = true;
config.seat.backgroundBuilder = (ctx, size, user, extraInfo) => const SizedBox.shrink();
    config.seat.foregroundBuilder = (ctx, size, user, extraInfo) {
      final screenW = MediaQuery.of(ctx).size.width;
      final cols = _micCount <= 5 ? 5 : 4;
      final maxAllowed = ((screenW - 24) / cols) - 6;
      final diam = (size.width * 0.78).clamp(40.0, maxAllowed.clamp(40.0, 56.0));
      final idx = int.tryParse('${extraInfo['index'] ?? 0}') ?? 0;
      final isLocked = (_roomState['lockedSeats'] is List) && (_roomState['lockedSeats'] as List).contains(idx);
      final t = _theme;
      if (user == null) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Container(
              width: diam,
              height: diam,
              decoration: BoxDecoration(
                color: t.purpleDark.withAlpha(115),
                shape: BoxShape.circle,
                border: Border.all(color: (isLocked ? t.muted : t.purpleGlow).withAlpha(135), width: 1.2),
              ),
              child: Icon(
                isLocked ? Icons.lock_rounded : Icons.mic_none_rounded,
                color: isLocked ? t.muted : t.textPrimary.withAlpha(220),
                size: diam * 0.46,
              ),
            ),
            const SizedBox(height: 3),
            Text('${idx + 1}', style: TextStyle(color: t.textSecondary, fontSize: 11, fontWeight: FontWeight.w600)),
          ],
        );
      }
      final isHostSeat = idx == 0;
      final mods = _roomState['moderators'];
      final isModerator = mods is Map && mods.values.any((m) => m is Map && ('${m['userId']}' == user.id || '${m['userName']}' == user.name));
      return Column(
        mainAxisSize: MainAxisSize.min,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Container(
            width: diam,
            height: diam,
            decoration: BoxDecoration(
              color: t.purplePrimary.withAlpha(165),
              shape: BoxShape.circle,
              border: Border.all(color: isHostSeat ? t.gold : t.speaking, width: 2.0),
            ),
            alignment: Alignment.center,
            child: Stack(
              clipBehavior: Clip.none,
              alignment: Alignment.center,
              children: [
                Text(
              user.name.isNotEmpty ? user.name.characters.first : '؟',
              style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w800, fontSize: diam * 0.38),
                ),
                if (isHostSeat || isModerator)
                  Positioned(
                    top: -diam * 0.28,
                    child: Icon(isHostSeat ? Icons.workspace_premium_rounded : Icons.shield_rounded, color: isHostSeat ? t.gold : t.speaking, size: diam * 0.34),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 3),
          SizedBox(
            width: diam + 8,
            child: Text(
              user.name,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              textAlign: TextAlign.center,
              style: TextStyle(color: t.textPrimary, fontSize: 10, fontWeight: FontWeight.w600),
            ),
          ),
        ],
      );
    };
    config.topMenuBar.buttons = const [];
    config.bottomMenuBar.showInRoomMessageButton = false;
    config.bottomMenuBar.hostButtons = const [];
    config.bottomMenuBar.speakerButtons = const [];
    config.bottomMenuBar.audienceButtons = const [];
    config.inRoomMessage.visible = false;
    config.background = Container(
      decoration: BoxDecoration(gradient: _theme.backgroundGradient),
      child: _theme.backgroundUrl.isNotEmpty ? Image.network(_theme.backgroundUrl, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const SizedBox.shrink()) : const SizedBox.shrink(),
    );
    config.foreground = HalaaRoomGlassOverlay(
      theme: _theme, roomId: _roomId, roomName: roomName, roomLevel: int.tryParse('${_roomState['level'] ?? 1}') ?? 1,
      micCount: _micCount, memberCount: _members().length, pendingRequests: _pendingReqs, unreadPrivate: 0,
      canManageRoom: _canManage, roomAudioMuted: _roomMuted, hideChat: _hideChat, hideAnnouncements: _hideAnns,
      announcementCollapsed: _annCollapsed, showJumpToLatest: _jumpLatest, lowQualityMode: _lowQ,
      announcementText: annText, chatMessages: _chat, replyTo: _replyTo, chatCtrl: _chatCtrl, chatScroll: _chatScroll,
      onTapRoomInfo: () => showHalaaRoomInfoSheet(context: context, theme: _theme, api: _api, roomState: _roomState, canEdit: _canManage, onShare: () => showHalaaShareRoomSheet(context: context, theme: _theme, roomName: roomName, roomId: _roomId, lowQualityMode: _lowQ), onOpenAdminPanel: _openAdmin, lowQualityMode: _lowQ),
      onTapRequests: () => showHalaaRequestsCenterSheet(context: context, theme: _theme, api: _api, canManage: _canManage, lowQualityMode: _lowQ),
      onTapShare: () => showHalaaShareRoomSheet(context: context, theme: _theme, roomName: roomName, roomId: _roomId, lowQualityMode: _lowQ),
      onTapExit: () => showHalaaExitRoomSheet(context: context, theme: _theme, roomName: roomName, roomId: _roomId, onLeave: _leave, onMinimize: _minimize, lowQualityMode: _lowQ),
      onTapLeaderboard: () => showHalaaLeaderboardSheet(context: context, theme: _theme, api: _api, lowQualityMode: _lowQ),
      onTapMembers: _openMembers,
      onTapAnnouncements: () => showHalaaAnnouncementsSheet(context: context, theme: _theme, api: _api, canManage: _canManage, onUpdated: _syncState, lowQualityMode: _lowQ),
      onToggleAnnouncementCollapse: () => setState(() => _annCollapsed = !_annCollapsed),
      onJumpToLatest: _scrollLatest,
      onClearReply: () => setState(() => _replyTo = null),
      onReplyMessage: (m) => setState(() => _replyTo = m),
      onReportMessage: (m) => _api.submitReport(targetType: 'chat', targetId: '${m['id'] ?? ''}', reason: '${m['text'] ?? ''}'),
      onDeleteMessage: (m) async { await _api.moderateChat(action: 'delete', messageId: '${m['id'] ?? ''}'); _syncState(); },
      onTapAudio: () => showHalaaAudioControlSheet(
        context: context, theme: _theme, roomAudioMuted: _roomMuted, roomVolume: _roomVol, isOnMic: _selfSeat != null, selfMicMuted: _selfMuted, speakerOn: _speakerOn, musicVolume: _musicVol, giftSfxVolume: _giftVol, lowQualityMode: _lowQ,
        onToggleRoomAudio: (m) { setState(() => _roomMuted = m); if (m) ZegoUIKit().stopPlayAllAudioVideo(); },
        onRoomVolumeChanged: (v) => setState(() => _roomVol = v),
        onToggleSelfMic: () { setState(() => _selfMuted = !_selfMuted); ZegoUIKit().turnMicrophoneOn(!_selfMuted); },
        onSpeakerChanged: (s) { setState(() => _speakerOn = s); ZegoUIKit().setAudioOutputToSpeaker(s); },
        onMusicVolumeChanged: (v) => setState(() => _musicVol = v),
        onGiftSfxVolumeChanged: (v) => setState(() => _giftVol = v),
      ),
      onTapEmoji: () => showHalaaEmojiStickersSheet(context: context, theme: _theme, api: _api, lowQualityMode: _lowQ, onPicked: (val, type) => _sendChat(val, type: type)),
      onSendChat: (v) => _sendChat(v),
      onTapQuickSettings: () => showHalaaQuickSettingsSheet(
        context: context, theme: _theme, hideChat: _hideChat, disableGiftEffects: _disableGifts, disableEntryEffects: _disableEntry, hideAnnouncements: _hideAnns, muteMinorAlerts: _muteMinor, visualQuality: _quality, canManageRoom: _canManage,
        onUpdatePersonal: ({hideChat, disableGiftEffects, disableEntryEffects, hideAnnouncements, muteMinorAlerts, visualQuality}) {
          final engine = HalaaAnimationEngine.instance;
          if (disableGiftEffects != null) unawaited(engine.setAnimationsEnabled(!disableGiftEffects));
          if (muteMinorAlerts != null) unawaited(engine.setSoundEffectsEnabled(!muteMinorAlerts));
          if (visualQuality != null) unawaited(engine.setLowEndDeviceMode(visualQuality == 'low'));
          setState(() {
            if (hideChat != null) _hideChat = hideChat;
            if (disableGiftEffects != null) _disableGifts = disableGiftEffects;
            if (disableEntryEffects != null) _disableEntry = disableEntryEffects;
            if (hideAnnouncements != null) _hideAnns = hideAnnouncements;
            if (muteMinorAlerts != null) _muteMinor = muteMinorAlerts;
            if (visualQuality != null) _quality = visualQuality;
          });
        },
        onOpenThemes: _openThemes, onMinimize: _minimize, onReportIssue: () => _api.submitReport(targetType: 'room', targetId: _roomId, reason: 'بلاغ تقني'), onOpenRoomAdmin: _openAdmin,
      ),
      onTapGifts: () => _openGifts(),
      onTapMoreTools: () => showHalaaMoreToolsSheet(context: context, theme: _theme, tools: _tools, onToolSelected: _onTool, lowQualityMode: _lowQ),
      onTapChampion: () => showHalaaChampionSheet(context: context, theme: _theme, api: _api, lowQualityMode: _lowQ),
      onTapTreasure: () => showHalaaLuckyTreasureSheet(context: context, theme: _theme, api: _api, lowQualityMode: _lowQ),
      onTapPrivateMessages: () => showHalaaPrivateMessagesSheet(context: context, theme: _theme, api: _api, lowQualityMode: _lowQ),
      seats: _overlaySeats(),
      onSeatTap: (seat) => unawaited(_handleSeatTap(seat.index - 1)),
    );

    return Scaffold(
      backgroundColor: _theme.bgDark,
      resizeToAvoidBottomInset: true,
      body: ZegoUIKitPrebuiltLiveAudioRoom(
        appID: appID, userID: _providerUserId, userName: _providerUserName, roomID: _providerRoomId, token: token, config: config,
        events: ZegoUIKitPrebuiltLiveAudioRoomEvents(
          onLeaveConfirmation: (_, __) async {
            _releaseSeatWithoutBlocking();
            return true;
          },
          seat: ZegoLiveAudioRoomSeatEvents(
            onClicked: (index, user) => unawaited(_handleSeatTap(index)),
            onChanged: (taken, _) {
              int? mine;
              taken.forEach((idx, u) { if (u.id == _providerUserId) mine = idx; });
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
        ),
      ),
    );
  }
}
