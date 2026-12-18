import 'dart:convert';
import 'dart:async';
import '../../modules/gifts/gift_commerce_client.dart';
import '../../modules/gifts/halaa_animation_engine.dart';
import '../../core/ui_registry/halaa_ui_registry.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'live_room_web.dart' if (dart.library.io) 'live_room_native.dart';

class HalaaLiveRoomScreen extends StatefulWidget {
  const HalaaLiveRoomScreen({super.key, required this.roomId, required this.title,
    required this.serverEndpoint, this.accessToken, this.onSignIn});
  final String roomId, title, serverEndpoint;
  final VoidCallback? onSignIn;
  final Future<String> Function()? accessToken;
  @override
  State<HalaaLiveRoomScreen> createState() => _HalaaLiveRoomScreenState();
}
class _GuestEntryDisabledException implements Exception { const _GuestEntryDisabledException(); }

class _HalaaLiveRoomScreenState extends State<HalaaLiveRoomScreen> {
  late final Future<Map<String, dynamic>> _session = _loadSession();
    bool _guestEntryBlocked = false;
  Map<String, dynamic>? _lastSession;
  Map<String, dynamic> get _roomConfig => (_lastSession?['roomConfig'] is Map) ? Map<String, dynamic>.from(_lastSession!['roomConfig'] as Map) : const <String, dynamic>{};
  bool _boolConfig(String key, {bool fallback = true}) => _roomConfig[key] is bool ? _roomConfig[key] as bool : fallback;
  Timer? _giftPoll;
  http.Client? _eventClient;
  bool _eventsRunning = false;
  int _lastEventId = 0;
  final Set<String> _seenGifts = {};
  bool _giftBaseline = false, _polling = false;
  String _guestId = '';
  String _guestToken = '';
  Future<void> _ensureGuestSession(Uri base) async {
    if (_guestId.isNotEmpty && _guestToken.isNotEmpty) return;
    final response = await http.post(base.resolve('/api/guest-session'),
      headers: {'Content-Type': 'application/json'}, body: '{}').timeout(const Duration(seconds: 20));
    final decoded = response.bodyBytes.isEmpty ? null : jsonDecode(utf8.decode(response.bodyBytes));
    final data = decoded is Map ? Map<String, dynamic>.from(decoded) : <String, dynamic>{};
    if (response.statusCode != 200 || data['guestId'] is! String || data['guestToken'] is! String) {
      throw Exception(data['error'] ?? 'تعذّر إنشاء جلسة الضيف');
    }
    _guestId = data['guestId'] as String;
    _guestToken = data['guestToken'] as String;
  }
  Future<String> _resolveToken() async { final auth = widget.accessToken; if (auth == null) return ''; final token = (await auth()).trim(); if (token.isEmpty) throw StateError('انتهت الجلسة'); return token; }
  @override
  void initState() {
    super.initState();
    _giftPoll = Timer.periodic(const Duration(seconds: 30), (_) => _pollGifts());
    unawaited(_connectRoomEvents());
  }

  Future<void> _connectRoomEvents() async {
    if (_eventsRunning) return;
    _eventsRunning = true;
    var backoffSeconds = 2;
    while (mounted && _eventsRunning) {
      try {
        final token = await _resolveToken();
        final base = Uri.parse(widget.serverEndpoint);
        if (token.isEmpty) await _ensureGuestSession(base);
        _eventClient?.close();
        _eventClient = http.Client();
        final request = http.Request('GET', base.resolve('/api/rooms/${Uri.encodeComponent(widget.roomId)}/events'));
        request.headers.addAll({
          'Accept': 'text/event-stream',
          if (token.isNotEmpty) 'Authorization': 'Bearer $token',
          if (token.isEmpty) 'X-Guest-Id': _guestId,
          if (token.isEmpty) 'X-Guest-Token': _guestToken,
          if (_lastEventId > 0) 'Last-Event-ID': '$_lastEventId',
        });
        final response = await _eventClient!.send(request).timeout(const Duration(seconds: 15));
        if (response.statusCode == 200) {
          backoffSeconds = 2;
          await for (final line in response.stream.transform(utf8.decoder).transform(const LineSplitter())) {
            if (!mounted || !_eventsRunning) break;
            if (line.startsWith('id:')) _lastEventId = int.tryParse(line.substring(3).trim()) ?? _lastEventId;
            if (line.startsWith('data:')) {
              try {
                final event = jsonDecode(line.substring(5).trim());
                if (event is Map && event['type'] == 'gift' && event['data'] is Map) {
                  _giftBaseline = true;
                  _displayReceipt(Map<String, dynamic>.from(event['data'] as Map));
                }
              } catch (_) {}
            }
          }
        }
      } catch (_) {}
      if (!mounted || !_eventsRunning) break;
      await Future.delayed(Duration(seconds: backoffSeconds));
      backoffSeconds = (backoffSeconds * 2).clamp(2, 30);
      unawaited(_pollGifts());
    }
  }

  Future<Map<String, dynamic>> _request(String path, {Map<String, dynamic>? body}) async {
    final token = await _resolveToken();
    final isGuest = token.isEmpty;
    final base = Uri.parse(widget.serverEndpoint);
    if (base.scheme != 'https' || base.origin != Uri.parse(const String.fromEnvironment('HALAA_SERVER_URL', defaultValue: 'https://halla-server.onrender.com')).origin) throw Exception('عنوان الخادم غير صالح');
    if (isGuest) await _ensureGuestSession(base);
    final headers = {'Content-Type': 'application/json', if (!isGuest) 'Authorization': 'Bearer $token', if (isGuest) 'X-Guest-Id': _guestId, if (isGuest) 'X-Guest-Token': _guestToken};
    if (body != null && isGuest) body = <String, dynamic>{...body, 'guest': true};
    final response = body == null
      ? await http.get(base.resolve(path), headers: headers).timeout(const Duration(seconds: 20))
      : await http.post(base.resolve(path), headers: headers, body: jsonEncode(body)).timeout(const Duration(seconds: 20));
    final decoded = response.bodyBytes.isEmpty ? null : jsonDecode(utf8.decode(response.bodyBytes)); final data = decoded is Map ? Map<String, dynamic>.from(decoded) : <String, dynamic>{};
      if (data['code'] == 'GUEST_ENTRY_DISABLED') throw const _GuestEntryDisabledException();
    if (response.statusCode != 200) throw Exception(data['error'] ?? 'فشل تنفيذ الطلب');
    return data;
  }
  Future<Map<String, dynamic>> _updateSeat(int? index) async {
    if (index != null && (await _resolveToken()).isEmpty && !_boolConfig('allowGuestMic')) {
      throw StateError('المشاركة بالمايك غير متاحة للضيوف في هذه الغرفة');
    }
    await _request('/api/seat', body: {'room': widget.roomId, 'action': index == null ? 'release' : 'take', 'index': index});
    // Seat changes do not require a new Zego token. A second request here can
    // fail after the seat was already granted and incorrectly undo the mic UI.
    return Map<String, dynamic>.from(_lastSession ?? const <String, dynamic>{});
  }
  Future<void> _saveRoomConfig(Map<String, dynamic> config) async {
    await _request('/api/rooms/config', body: {'room': widget.roomId, 'config': config});
    if (_lastSession != null) {
      final current = _roomConfig;
      _lastSession = {..._lastSession!, 'roomConfig': {...current, ...config}};
    }
  }
  Future<void> _pollGifts() async {
    if (_polling || _lastSession == null) return;
    _polling = true;
    try {
      final data = await _request('/api/gifts?room=${Uri.encodeQueryComponent(widget.roomId)}');
      for (final item in data['gifts'] as List<dynamic>) {
        final gift = item as Map<String, dynamic>;
        if (_giftBaseline) {
          _displayReceipt(gift);
        } else if (gift['transactionGroup'] is String) {
          _seenGifts.add(gift['transactionGroup'] as String);
        }
      }
      _giftBaseline = true;
    } catch (_) { /* A temporary network failure must not interrupt the room. */ }
    finally { _polling = false; }
  }
  void _displayReceipt(Map<String, dynamic> receipt) {
    final group = receipt['transactionGroup'];
    if (!mounted || group is! String || !_seenGifts.add(group)) return;
    while (_seenGifts.length > 256) { _seenGifts.remove(_seenGifts.first); }
    final effect = receipt['effect']?.toString() ?? '';
    final engine = HalaaAnimationEngine.instance;
    final path = receipt['assetUrl'];
    final asset = path is String && path.startsWith('/api/v1/gifts/assets/')
        ? Uri.parse(widget.serverEndpoint).resolve(path) : null;
    engine.enqueue(HalaaAnimationEvent(
      id: group, assetId: '$effect:${receipt['assetVersion']}',
      title: const {'rose': '🌹 وردة', 'crown': '👑 تاج', 'falcon': '🦅 صقر'}[effect] ?? '🎁 هدية',
      senderName: receipt['senderId']?.toString() ?? '',
      receiverName: receipt['recipientId']?.toString(),
      assetUrl: asset?.scheme == 'https' ? asset.toString() : null,
    ));
    if (engine.preferences.animationsEnabled && engine.preferences.soundEffectsEnabled) {
      unawaited(SystemSound.play(SystemSoundType.click));
    }
  }

  Future<void> _sendGift(String recipientId, String giftId, int quantity) async {
    final token = await _resolveToken();
    if (!_boolConfig('allowGifts') || (token.isEmpty && !_boolConfig('allowGuestGifts', fallback: false))) {
      throw StateError('إرسال الهدايا غير متاح لهذا الحساب في الغرفة');
    }
    if (token.isEmpty) await _ensureGuestSession(Uri.parse(widget.serverEndpoint));
    final receipt = await GiftCommerceClient(Uri.parse(widget.serverEndpoint)).send(
      actorId: token.isEmpty ? _guestId : (_lastSession?['userID']?.toString() ?? ''),
      guestId: token.isEmpty ? _guestId : null,
      guestToken: token.isEmpty ? _guestToken : null,
      token: token, roomId: widget.roomId, recipientId: recipientId, giftId: giftId, quantity: quantity,
    );
    if (!mounted) return;
    if (token.isNotEmpty) HalaaUiRegistry.instance.applyGiftReceipt(receipt);
    _displayReceipt(receipt);
    final verb = receipt['status'] == 'guest_preview' ? 'عُرض تفاعل الضيف' : 'وصلت الهدية';
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(verb)));
  }

  @override
  void dispose() {
    _giftPoll?.cancel();
    _eventsRunning = false;
    _eventClient?.close();
    HalaaAnimationEngine.instance.clearQueue();
    unawaited(_request('/api/seat', body:{'room':widget.roomId,'action':'release'}).catchError((_) => <String,dynamic>{}));
    super.dispose();
  }
  Future<Map<String, dynamic>> _loadSession() async {
      _guestEntryBlocked = false;
    final auth = widget.accessToken;
    final token = await _resolveToken();
    final isGuest = auth == null;
    final base = Uri.parse(widget.serverEndpoint);
    if (base.scheme != 'https' || base.origin != Uri.parse(const String.fromEnvironment('HALAA_SERVER_URL', defaultValue: 'https://halla-server.onrender.com')).origin) {
        throw Exception('عنوان الخادم غير صالح');
    }
    if (isGuest) await _ensureGuestSession(base);
    final response = await http.post(base.resolve('/api/zego-token'),
      headers: {'Content-Type': 'application/json', if (!isGuest) 'Authorization': 'Bearer $token' , if (isGuest) 'X-Guest-Id': _guestId, if (isGuest) 'X-Guest-Token': _guestToken },
      body: jsonEncode({'room': widget.roomId, if (isGuest) 'guest': true})).timeout(const Duration(seconds: 20));
    final decoded = response.bodyBytes.isEmpty ? null : jsonDecode(utf8.decode(response.bodyBytes)); final data = decoded is Map ? Map<String, dynamic>.from(decoded) : <String, dynamic>{};
      if (data['code'] == 'GUEST_ENTRY_DISABLED') { _guestEntryBlocked = true; throw const _GuestEntryDisabledException(); }
    if (response.statusCode != 200) throw Exception(data['error'] ?? 'فشل تحميل بيانات الغرفة');
        if (isGuest && (data['allowGuestEntry'] == false || (data['roomConfig'] is Map && data['roomConfig']['allowGuestEntry'] == false))) { _guestEntryBlocked = true; throw const _GuestEntryDisabledException(); }
    if (data['appID'] != 828861219) throw Exception('بيانات الغرفة غير صالحة');
    _lastSession = data;
    return data;
  }
  @override
  Widget build(BuildContext context) => FutureBuilder<Map<String, dynamic>>(
    future: _session,
    builder: (context, snapshot) => Scaffold(
      appBar: (snapshot.hasError || !snapshot.hasData) ? AppBar(title: Text(widget.title)) : null,
      body: Builder(builder: (context) {
            if (snapshot.hasError && (_guestEntryBlocked || snapshot.error is _GuestEntryDisabledException)) {
          return Center(child: Padding(padding: const EdgeInsets.all(24), child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Text('دخول الزائر للغرفة متوقف حالياً من الإدارة', textAlign: TextAlign.center),
            const SizedBox(height: 12),
            FilledButton(onPressed: () { Navigator.of(context).maybePop(); widget.onSignIn?.call(); }, child: const Text('تسجيل الدخول / الربط')),
          ])));
            }
        if (snapshot.hasError && widget.onSignIn != null) {
          return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
          const Text('انتهت الجلسة أو يلزم تسجيل الدخول'),
            const SizedBox(height: 12),
            FilledButton(onPressed: () {
              Navigator.of(context).pop();
              widget.onSignIn?.call();
          }, child: const Text('تسجيل الدخول')),
          ]));
        }
        if (snapshot.hasError) { return Center(child: Padding(padding: const EdgeInsets.all(24),
          child: Text(snapshot.error.toString(), textAlign: TextAlign.center))); }
        if (!snapshot.hasData) return const Center(child: CircularProgressIndicator());
        return Stack(children: [
          HalaaRoomKit(session: snapshot.data!, renew: _loadSession, updateSeat: _updateSeat, sendGift: _sendGift, serverEndpoint: widget.serverEndpoint, accessToken: widget.accessToken, roomTitle: widget.title, onSignIn: widget.onSignIn, saveRoomConfig: _saveRoomConfig),
          const HalaaAnimationOverlay(),
        ]);
      }),
    ),
  );
}
