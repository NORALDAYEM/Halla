import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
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
    _tail = next.catchError((Object error) { debugPrint('MemberSessionStorage queue error: $error'); });
    return next;
  }

  @override
  Future<void> initialize() => _queue(() async {
    await _legacy.initialize();
    final old = await _legacy.accessToken();
    if (old == null || old.isEmpty) return;
    try {
    if (await _secure.read(key: _key) == null) {
      await _secure.write(key: _key, value: old);
      if (await _secure.read(key: _key) != old) {
        throw StateError('تعذّر التحقق من حفظ الجلسة');
      }
    }
    await _legacy.removePersistedSession();
    } on PlatformException catch (error) {
      debugPrint('MemberSessionStorage.initialize PlatformException: $error');
    } catch (error) {
      debugPrint('MemberSessionStorage.initialize error: $error');
    }
  });

  @override
  Future<String?> accessToken() async {
    await _tail;
    try {
      return await _secure.read(key: _key);
    } on PlatformException catch (error) {
      debugPrint('MemberSessionStorage.accessToken PlatformException: $error');
      return null;
    } catch (error) {
      debugPrint('MemberSessionStorage.accessToken error: $error');
      return null;
    }
  }

  @override
  Future<bool> hasAccessToken() async {
    try {
      return (await accessToken()) != null;
    } on PlatformException catch (error) {
      debugPrint('MemberSessionStorage.hasAccessToken PlatformException: $error');
      return false;
    } catch (error) {
      debugPrint('MemberSessionStorage.hasAccessToken error: $error');
      return false;
    }
  }

  @override
  Future<void> persistSession(String persistSessionString) => _queue(() async {
    try {
      await _secure.write(key: _key, value: persistSessionString);
    } on PlatformException catch (error) {
      debugPrint('MemberSessionStorage.persistSession PlatformException: $error');
    } catch (error) {
      debugPrint('MemberSessionStorage.persistSession error: $error');
    }
  });

  @override
  Future<void> removePersistedSession() => _queue(() async {
    await _legacy.removePersistedSession();
    try {
      await _secure.delete(key: _key);
    } on PlatformException catch (error) {
      debugPrint('MemberSessionStorage.removePersistedSession PlatformException: $error');
    } catch (error) {
      debugPrint('MemberSessionStorage.removePersistedSession error: $error');
    }
  });
}
