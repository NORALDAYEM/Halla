import 'dart:convert';
import 'dart:math';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// Client for docs/contracts/gifts-commerce-v1.md at b6c56595.
class GiftCommerceClient {
  GiftCommerceClient(this.origin, {http.Client? transport})
      : _get = transport?.get ?? http.get,
        _post = transport?.post ?? http.post;

  final Uri origin;
  final Future<http.Response> Function(Uri, {Map<String, String>? headers}) _get;
  final Future<http.Response> Function(Uri, {Map<String, String>? headers,
      Object? body, Encoding? encoding}) _post;
  static final _inFlight = <String, Future<Map<String, dynamic>>>{};
  static const _timeout = Duration(seconds: 20);

  Future<List<Map<String, dynamic>>> catalog() async {
    final response = await _get(origin.resolve('/api/v1/gifts/catalog')).timeout(_timeout);
    final data = _decode(response);
    final list = data['gifts'];
    if (list is! List) throw const FormatException('تعذّر قراءة كتالوج الهدايا');
    return list.whereType<Map<String, dynamic>>().where((gift) =>
        gift['id'] is String && (gift['id'] as String).isNotEmpty &&
        gift['name'] is String && gift['price'] is int && gift['price'] >= 0 &&
        gift['available'] != false && gift['enabled'] != false &&
        ['COINS', 'HALLA_COIN'].contains(gift['currency'])).toList();
  }

  Future<Map<String, dynamic>> send({
    required String actorId, required String recipientId, required String giftId,
    required String token, String? guestId, String? guestToken, String? roomId, int quantity = 1,
  }) {
    if (actorId.isEmpty || recipientId.trim().isEmpty || giftId.isEmpty ||
        quantity < 1 || quantity > 99 ||
        (token.isEmpty && (roomId == null || guestId != actorId))) {
      throw StateError('تحقق من الحساب والمستلم وبيانات الهدية');
    }
    final payload = <String, dynamic>{
      'giftId': giftId, 'recipientId': recipientId, 'quantity': quantity,
      if (roomId != null) 'roomId': roomId,
    };
    final slot = base64Url.encode(utf8.encode(
      jsonEncode(['halaa.gift.pending.v1', origin.origin, actorId, token.isEmpty, roomId, recipientId, giftId, quantity]),
    ));
    return _inFlight.putIfAbsent(slot, () => _submit(slot, payload, token, guestId, guestToken)
        .whenComplete(() { _inFlight.remove(slot); }));
  }

  Future<Map<String, dynamic>> _submit(String slot, Map<String, dynamic> payload,
      String token, String? guestId, String? guestToken) async {
    final prefs = await SharedPreferences.getInstance();
    var key = prefs.getString(slot);
    if (key == null) {
      final random = Random.secure();
      key = List.generate(24, (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
      if (!await prefs.setString(slot, key)) throw StateError('تعذّر حفظ طلب الهدية');
    }
    final room = payload['roomId'];
    final response = await _post(origin.resolve(room == null ? '/api/v1/gifts/send' : '/api/gifts'),
        headers: {
          'Content-Type': 'application/json', 'Idempotency-Key': key,
          if (token.isNotEmpty) 'Authorization': 'Bearer $token',
          if (token.isEmpty && guestId != null) 'X-Guest-Id': guestId,
          if (token.isEmpty && guestToken != null) 'X-Guest-Token': guestToken,
        }, body: jsonEncode(payload)).timeout(_timeout);
    if ([400, 403, 404, 409].contains(response.statusCode)) {
      final error = jsonDecode(utf8.decode(response.bodyBytes));
      if (error is Map && error['ok'] == false && error['code'] != null) {
        await prefs.remove(slot);
      }
    }
    final data = _decode(response);
    // The server maps a seat's ZEGO provider id (UUID without dashes)
    // back to the member UUID, so compare ids ignoring dashes.
    String normalizeId(Object? value) =>
        value.toString().replaceAll('-', '').toLowerCase();
    if (data['ok'] != true ||
        normalizeId(data['recipientId']) != normalizeId(payload['recipientId']) ||
        data['roomId'] != room || data['transactionGroup'] is! String ||
        (data['transactionGroup'] as String).isEmpty ||
        data['status'] != (token.isEmpty ? 'guest_preview' : 'sent')) {
      throw const FormatException('لم يصل إيصال مؤكد للمستلم المختار. أعد المحاولة');
    }
    await prefs.remove(slot);
    return data;
  }

  Map<String, dynamic> _decode(http.Response response) {
    final data = jsonDecode(utf8.decode(response.bodyBytes));
    if (data is! Map<String, dynamic>) throw const FormatException('استجابة هدايا غير صالحة');
    if (response.statusCode != 200 || data['ok'] == false) {
      throw StateError((data['code'] ?? data['error'] ?? 'تعذّر تنفيذ الطلب').toString());
    }
    return data;
  }
}
