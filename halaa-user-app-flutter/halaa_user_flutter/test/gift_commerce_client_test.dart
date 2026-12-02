import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:halaa_user_app/modules/gifts/gift_commerce_client.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  for (final room in <String?>[null, 'r1']) {
    test('lost response, persisted retry and intentional repeat on ${room ?? 'store'}', () async {
      SharedPreferences.setMockInitialValues({});
      final groups = <String, String>{};
      final keys = <String>[];
      final transport = MockClient((request) async {
        final body = jsonDecode(request.body) as Map;
        expect(request.url.path, room == null ? '/api/v1/gifts/send' : '/api/gifts');
        expect(request.headers['Authorization'], 'Bearer fixture');
        expect(body, {'recipientId': 'bob', 'giftId': 'gift_rose', 'quantity': 5, if (room != null) 'roomId': room});
        final key = request.headers['Idempotency-Key']!;
        keys.add(key);
        final prefs = await SharedPreferences.getInstance();
        expect(prefs.getKeys().any((k) => prefs.getString(k) == key), isTrue);
        final group = groups.putIfAbsent(key, () => 'transaction-${groups.length}');
        if (keys.length == 1) throw TimeoutException('lost after commit');
        return http.Response(jsonEncode({'ok': true, 'status': 'sent', 'roomId': room,
          'recipientId': 'bob', 'senderId': 'alice', 'transactionGroup': group,
          'wallet': {'currency': 'COINS', 'balance': 50}, 'levelProgress': {'xp': 100, 'level': 1}}), 200);
      });
      Future<Map<String, dynamic>> send() =>
          GiftCommerceClient(Uri.parse('https://test.invalid'), transport: transport).send(
              actorId: 'alice', token: 'fixture', recipientId: 'bob', roomId: room, giftId: 'gift_rose', quantity: 5);
      await expectLater(send(), throwsA(isA<TimeoutException>()));
      final replay = await send();
      expect(replay['recipientId'], 'bob');
      expect(replay['transactionGroup'], 'transaction-0');
      expect(keys[0], keys[1]);
      await send();
      expect(keys.last, isNot(keys.first));
      expect(groups.length, 2);
    });
  }
}
