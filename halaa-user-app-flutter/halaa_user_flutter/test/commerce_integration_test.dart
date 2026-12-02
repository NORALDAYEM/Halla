import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:halaa_user_app/modules/gifts/gift_commerce_client.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final server = Platform.environment['HALAA_TEST_SERVER_DIR'];
  test('local integration sends selected products and updates the receiving account', () async {
    SharedPreferences.setMockInitialValues({});
    final temp = await Directory.systemTemp.createTemp('halaa-commerce-');
    final fixture = await Process.start('node',
        ['test/fixtures/start_commerce_fixture.mjs', server!, temp.path]);
    fixture.stderr.transform(utf8.decoder).listen(stderr.write);
    addTearDown(() async {
      fixture.kill();
      await fixture.exitCode.timeout(const Duration(seconds: 5));
      await temp.delete(recursive: true);
    });
    final port = await fixture.stdout.transform(utf8.decoder).transform(const LineSplitter())
        .first.timeout(const Duration(seconds: 15));
    final base = Uri.http('127.0.0.1:$port', '/');
    final client = GiftCommerceClient(base);
    Future<Map<String, dynamic>> get(String route, String user) async {
      final res = await http.get(base.resolve(route), headers: {'Authorization': 'Bearer $user'});
      expect(res.statusCode, 200);
      return jsonDecode(res.body) as Map<String, dynamic>;
    }
    for (final user in ['alice', 'bob', 'carol']) {
      final res = await http.post(base.resolve('/api/zego-token'),
          headers: {'Authorization': 'Bearer $user', 'Content-Type': 'application/json'}, body: '{"room":"r1"}');
      expect(res.statusCode, 200);
    }
    final rose = (await client.catalog()).firstWhere((g) => g['code'] == 'rose');
    final room = await client.send(actorId: 'alice', token: 'alice', recipientId: 'bob',
        giftId: rose['id'] as String, quantity: 2, roomId: 'r1');
    final store = await client.send(actorId: 'alice', token: 'alice', recipientId: 'carol',
        giftId: rose['id'] as String);
    expect(room['transactionGroup'], isNot(store['transactionGroup']));
    expect(room['recipientId'], 'bob');
    expect(store['recipientId'], 'carol');
    expect((await get('/api/gifts?room=r1', 'bob'))['gifts'].single['transactionGroup'], room['transactionGroup']);
    expect((await get('/api/v1/gifts/inventory', 'bob'))['items'].single['quantity'], 2);
    expect((await get('/api/v1/gifts/inventory', 'carol'))['items'].single['quantity'], 1);
    expect((await get('/api/wallet', 'alice'))['coins'], 70);
    expect((await get('/api/v1/levels/progress', 'alice'))['progress']['xp'], 60);
  }, skip: server == null ? 'Requires the isolated integration server checkout' : false);
}
