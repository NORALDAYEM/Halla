import 'dart:async';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class MemberSessionStorage extends LocalStorage {
  MemberSessionStorage(String endpoint, {LocalStorage? legacy, FlutterSecureStorage? secure})
      : _key = 'halaa.member.session.${Uri.parse(endpoint).host}',
        _secure = secure ?? const FlutterSecureStorage(),
        _legacy = legacy ?? SharedPreferencesLocalStorage(
          persistSessionKey: 'sb-${Uri.parse(endpoint).host.split('.').first}-auth-token',
        );

  final String _key;
  final FlutterSecureStorage _secure;
  final LocalStorage _legacy;
  Future<void> _tail = Future<void>.value();

  Future<void> _queue(Future<void> Function() action) {
    final next = _tail.then((_) => action());
    _tail = next.catchError((Object _) {});
    return next;
  }

  @override
  Future<void> initialize() => _queue(() async {
    await _legacy.initialize();
    final old = await _legacy.accessToken();
    if (old == null || old.isEmpty) return;
    if (await _secure.read(key: _key) == null) {
      await _secure.write(key: _key, value: old);
      if (await _secure.read(key: _key) != old) {
        throw StateError('تعذّر التحقق من حفظ الجلسة');
      }
    }
    await _legacy.removePersistedSession();
  });

  @override
  Future<String?> accessToken() async {
    await _tail;
    return _secure.read(key: _key);
  }

  @override
  Future<bool> hasAccessToken() async => (await accessToken()) != null;

  @override
  Future<void> persistSession(String persistSessionString) => _queue(
      () => _secure.write(key: _key, value: persistSessionString));

  @override
  Future<void> removePersistedSession() => _queue(() async {
    await _legacy.removePersistedSession();
    await _secure.delete(key: _key);
  });
}
