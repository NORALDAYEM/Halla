import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:halaa_user_app/services/member_session_storage.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class _OldSession extends LocalStorage {
  String? value = 'synthetic-saved-session';
  @override
  Future<void> initialize() async {}
  @override
  Future<String?> accessToken() async => value;
  @override
  Future<bool> hasAccessToken() async => value != null;
  @override
  Future<void> persistSession(String persistSessionString) async { value = persistSessionString; }
  @override
  Future<void> removePersistedSession() async { value = null; }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test('upgrade, reopen, refresh, logout and sign in again', () async {
    FlutterSecureStorage.setMockInitialValues({'admin-session': 'separate'});
    final old = _OldSession();
    MemberSessionStorage open() => MemberSessionStorage('https://project.invalid', legacy: old);
    final first = open();
    await first.initialize();
    expect(await first.accessToken(), 'synthetic-saved-session');
    expect(old.value, isNull);
    final second = open();
    await second.initialize();
    expect(await second.hasAccessToken(), isTrue);
    await second.persistSession('refreshed');
    expect(await second.accessToken(), 'refreshed');
    await second.removePersistedSession();
    expect(await open().hasAccessToken(), isFalse);
    await second.persistSession('new-sign-in');
    expect(await open().accessToken(), 'new-sign-in');
    expect(await const FlutterSecureStorage().read(key: 'admin-session'), 'separate');
  });
}
