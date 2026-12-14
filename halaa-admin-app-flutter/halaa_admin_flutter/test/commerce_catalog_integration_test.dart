import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:halaa_admin_app/core/api/halaa_central_admin_api.dart';
import 'package:http/http.dart' as http;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final server = Platform.environment['HALAA_TEST_SERVER_DIR'];
  test('admin publishes a price and a separate user sees it; stale edits fail', () async {
    FlutterSecureStorage.setMockInitialValues({});
    final temp = await Directory.systemTemp.createTemp('halaa-admin-');
    final fixture = await Process.start('node', [
      '../../halaa-user-app-flutter/halaa_user_flutter/test/fixtures/start_commerce_fixture.mjs', server!, temp.path,
    ]);
    fixture.stderr.transform(utf8.decoder).listen(stderr.write);
    addTearDown(() async {
      fixture.kill();
      await fixture.exitCode.timeout(const Duration(seconds: 5));
      await temp.delete(recursive: true);
    });
    final port = await fixture.stdout.transform(utf8.decoder).transform(const LineSplitter()).first.timeout(const Duration(seconds: 15));
    final base = Uri.http('127.0.0.1:$port', '/');
    final admin = HalaaCentralAdminApi(serverBaseUrl: base.origin);
    await admin.login(username: 'fixture-owner', password: 'isolated-fixture-password');
    admin.requestAdminPassword = () async => 'isolated-fixture-password';
    final rose = (await admin.commerceCatalog()).firstWhere((g) => g['code'] == 'rose');
    final patch = {...rose, 'price': 37, 'previousVersion': rose['assetVersion']};
    await admin.commerceWrite('catalog', patch);
    final userView = await http.get(base.resolve('/api/v1/gifts/catalog'), headers: {'Authorization': 'Bearer bob'});
    expect(userView.statusCode, 200);
    final gifts = jsonDecode(userView.body)['gifts'] as List;
    expect(gifts.firstWhere((g) => g['code'] == 'rose')['price'], 37);
    await expectLater(admin.commerceWrite('catalog', patch), throwsException);
    final versions = await admin.commerceRead('versions', 'rose');
    expect((versions['data'] as List).length, 2);
  }, skip: server == null ? 'Requires the isolated integration server checkout' : false);
}
