import 'dart:convert';
import 'package:http/http.dart' as http;
import 'halaa_room_theme_engine.dart';

class HalaaRoomApiService {
  final String serverEndpoint;
  final String roomId;
  final String userId;
  final String userName;
  final String role;
  final Future<String> Function()? tokenProvider;

  HalaaRoomApiService({
    required this.serverEndpoint,
    required this.roomId,
    required this.userId,
    required this.userName,
    required this.role,
    this.tokenProvider,
  });

  String get _base => serverEndpoint.replaceAll(RegExp(r'/+$'), '');

  Future<Map<String, String>> _headers() async {
    final headers = <String, String>{
      'Content-Type': 'application/json',
      'x-halaa-user-id': userId,
      'x-halaa-user-name': userName,
      'x-halaa-user-role': role,
    };
    if (tokenProvider != null) {
      try {
        final t = await tokenProvider!();
        if (t.isNotEmpty) headers['Authorization'] = 'Bearer $t';
      } catch (_) {}
    }
    return headers;
  }

  Future<Map<String, dynamic>> _get(String path) async {
    try {
      final resp = await http.get(Uri.parse('$_base$path'), headers: await _headers()).timeout(const Duration(seconds: 12));
      final data = jsonDecode(resp.body);
      return (data is Map<String, dynamic>) ? data : <String, dynamic>{'ok': false};
    } catch (e) {
      return <String, dynamic>{'ok': false, 'error': e.toString()};
    }
  }

  Future<Map<String, dynamic>> _post(String path, Map<String, dynamic> body) async {
    try {
      final resp = await http.post(
        Uri.parse('$_base$path'),
        headers: await _headers(),
        body: jsonEncode(body),
      ).timeout(const Duration(seconds: 12));
      final data = jsonDecode(resp.body);
      return (data is Map<String, dynamic>) ? data : <String, dynamic>{'ok': false};
    } catch (e) {
      return <String, dynamic>{'ok': false, 'error': e.toString()};
    }
  }

  String get _encodedRoom => Uri.encodeComponent(roomId);

  Future<Map<String, dynamic>> fetchRoomState() => _get('/api/v1/voice-rooms/$_encodedRoom/state');
  Future<Map<String, dynamic>> fetchThemes() => _get('/api/v1/voice-rooms/themes?roomId=$_encodedRoom');

  Future<List<HalaaDynamicButtonConfig>> fetchDynamicMenus() async {
    final res = await _get('/api/v1/voice-rooms/dynamic-menus?roomId=$_encodedRoom&role=$role');
    final list = res['menus'];
    if (list is List) {
      return list.whereType<Map>().map((m) => HalaaDynamicButtonConfig.fromJson(Map<String, dynamic>.from(m))).toList();
    }
    return const [];
  }

  Future<List<Map<String, dynamic>>> fetchGiftCatalog() async {
    final res = await _get('/api/v1/voice-rooms/gifts/catalog');
    if (res['gifts'] is List) {
      return (res['gifts'] as List).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    }
    return const [];
  }

  Future<List<Map<String, dynamic>>> fetchEmojiPacks() async {
    final res = await _get('/api/v1/voice-rooms/emojis');
    if (res['packs'] is List) {
      return (res['packs'] as List).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    }
    return const [];
  }

  Future<Map<String, dynamic>> fetchChampion() => _get('/api/v1/voice-rooms/champion?roomId=$_encodedRoom');
  Future<Map<String, dynamic>> fetchTreasure() => _get('/api/v1/voice-rooms/treasure');
  Future<Map<String, dynamic>> claimTreasure() => _post('/api/v1/voice-rooms/treasure/claim', {'roomId': roomId});

  Future<List<Map<String, dynamic>>> fetchLeaderboard(String tab, String period) async {
    final res = await _get('/api/v1/voice-rooms/$_encodedRoom/leaderboard?tab=$tab&period=$period');
    if (res['items'] is List) {
      return (res['items'] as List).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    }
    return const [];
  }

  Future<List<Map<String, dynamic>>> fetchRequests() async {
    final res = await _get('/api/v1/voice-rooms/$_encodedRoom/requests');
    if (res['requests'] is List) {
      return (res['requests'] as List).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    }
    return const [];
  }

  Future<Map<String, dynamic>> createRequest({required String type, int? seatIndex, String note = ''}) =>
      _post('/api/v1/voice-rooms/$_encodedRoom/requests', {'type': type, 'seatIndex': seatIndex, 'note': note});

  Future<Map<String, dynamic>> resolveRequest({required String requestId, required String decision}) =>
      _post('/api/v1/voice-rooms/$_encodedRoom/requests/resolve', {'requestId': requestId, 'decision': decision});

  Future<List<Map<String, dynamic>>> fetchAnnouncements() async {
    final res = await _get('/api/v1/voice-rooms/$_encodedRoom/announcements');
    if (res['announcements'] is List) {
      return (res['announcements'] as List).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    }
    return const [];
  }

  Future<Map<String, dynamic>> upsertAnnouncement({
    String? id,
    required String text,
    String color = '#AC45FF',
    String effect = 'slide',
    String scope = 'room',
    int durationSec = 30,
  }) => _post('/api/v1/voice-rooms/$_encodedRoom/announcements', {
    if (id != null) 'id': id,
    'text': text,
    'color': color,
    'effect': effect,
    'scope': scope,
    'durationSec': durationSec,
  });

  Future<Map<String, dynamic>> deleteAnnouncement(String id) =>
      _post('/api/v1/voice-rooms/$_encodedRoom/announcements', {'action': 'delete', 'id': id});

  Future<Map<String, dynamic>> fetchChat({int limit = 60}) => _get('/api/v1/voice-rooms/$_encodedRoom/chat?limit=$limit');

  Future<Map<String, dynamic>> sendChat({
    required String text,
    String type = 'text',
    Map<String, dynamic>? replyTo,
    List<String> mentions = const [],
  }) => _post('/api/v1/voice-rooms/$_encodedRoom/chat', {
    'text': text,
    'type': type,
    if (replyTo != null) 'replyTo': replyTo,
    'mentions': mentions,
  });

  Future<Map<String, dynamic>> moderateChat({required String action, required String messageId}) =>
      _post('/api/v1/voice-rooms/$_encodedRoom/chat/moderate', {'action': action, 'messageId': messageId});

  Future<Map<String, dynamic>> updateRoomSettings(Map<String, dynamic> patch) =>
      _post('/api/v1/voice-rooms/$_encodedRoom/settings', patch);

  Future<Map<String, dynamic>> manageModerator(Map<String, dynamic> payload) =>
      _post('/api/v1/voice-rooms/$_encodedRoom/moderators', payload);

  Future<Map<String, dynamic>> memberAction({
    required String action,
    String targetUserId = '',
    int? seatIndex,
    int durationMinutes = 60,
    String reason = '',
  }) => _post('/api/v1/voice-rooms/$_encodedRoom/members/action', {
    'action': action,
    'targetUserId': targetUserId,
    if (seatIndex != null) 'seatIndex': seatIndex,
    'durationMinutes': durationMinutes,
    'reason': reason,
  });

  Future<Map<String, dynamic>> toggleFollow() => _post('/api/v1/voice-rooms/$_encodedRoom/follow', {});
  Future<Map<String, dynamic>> fetchPrivateMessages({String peerId = ''}) =>
      _get('/api/v1/voice-rooms/private-messages${peerId.isNotEmpty ? '?peerId=${Uri.encodeComponent(peerId)}' : ''}');

  Future<Map<String, dynamic>> sendPrivateMessage({required String toUserId, required String toUserName, required String text}) =>
      _post('/api/v1/voice-rooms/private-messages', {'toUserId': toUserId, 'toUserName': toUserName, 'text': text});

  Future<Map<String, dynamic>> blockUser(String targetUserId, {bool unblock = false}) =>
      _post('/api/v1/voice-rooms/block', {'targetUserId': targetUserId, 'unblock': unblock});

  Future<Map<String, dynamic>> submitReport({required String targetType, required String targetId, required String reason}) =>
      _post('/api/v1/voice-rooms/report', {'roomId': roomId, 'targetType': targetType, 'targetId': targetId, 'reason': reason});

  Future<int> fetchCoinBalance() async {
    final res = await _get('/api/wallet');
    final coins = res['COINS'] ?? res['coins'] ?? (res['wallet'] is Map ? res['wallet']['COINS'] : null);
    return int.tryParse('${coins ?? 0}') ?? 0;
  }
}
