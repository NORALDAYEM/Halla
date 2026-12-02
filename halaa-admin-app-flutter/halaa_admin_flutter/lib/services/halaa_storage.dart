import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../core/api/halaa_central_admin_api.dart' show kHalaaCentralServerUrl;
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../models/halaa_models.dart';

class HalaaStorage {
  static const _cfgKey = 'halaa.exact.flutter.config.v3';
  static const _adminAuthKey = 'halaa.exact.flutter.admin.v3';
  static const _memberAuthKey = 'halaa.exact.flutter.member.v3';
  static const _logsKey = 'halaa.exact.flutter.logs.v3';

  static const _adminAccessTokenKey = 'halaa.secure.admin.access_token.v1';
  static const _adminRefreshTokenKey = 'halaa.secure.admin.refresh_token.v1';
  static const _adminSessionIdKey = 'halaa.secure.admin.session_id.v1';
  static const _adminApiTokenKey = 'halaa.secure.admin.api_token.v1';

  static const FlutterSecureStorage _defaultSecureStorage =
      FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
    iOptions: IOSOptions(
      accessibility: KeychainAccessibility.first_unlock_this_device,
    ),
  );

  final FlutterSecureStorage _secureStorage;

  const HalaaStorage({FlutterSecureStorage? secureStorage})
      : _secureStorage = secureStorage ?? _defaultSecureStorage;

  Future<HalaaConfig> loadConfig() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_cfgKey);
    if (raw != null && raw.isNotEmpty) {
      try {
        final decoded = jsonDecode(raw);
        if (decoded is Map<String, dynamic>) {
          return HalaaConfig.fromJson(decoded);
        }
      } catch (_) {}
    }
    return HalaaConfig.defaults();
  }

  Future<void> saveConfig(HalaaConfig cfg) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_cfgKey, jsonEncode(cfg.toJson()));
  }

  Future<String> pushToServer(HalaaConfig cfg, String token) async {
    final url = cfg.serverEndpoint.trim();
    if (url.isEmpty) {
      return 'يرجى إدخال رابط الخادم أولاً.';
    }
    try {
      final resolvedToken = token.trim().isNotEmpty
          ? token.trim()
          : (Uri.tryParse(url)?.origin == Uri.parse(kHalaaCentralServerUrl).origin ? await getAdminAccessToken() ?? '' : '');
      final headers = <String, String>{'Content-Type': 'application/json'};
      if (resolvedToken.isNotEmpty) {
        headers['Authorization'] = 'Bearer $resolvedToken';
      }
      final resp = await http
          .post(Uri.parse(url), headers: headers, body: jsonEncode(cfg.toJson()))
          .timeout(const Duration(seconds: 12));
      if (resp.statusCode >= 200 && resp.statusCode < 300) {
        return 'تمت مزامنة الإعدادات مع الخادم بنجاح (${resp.statusCode}).';
      }
      return 'فشل إرسال الإعدادات برمز حالة ${resp.statusCode}.';
    } catch (e) {
      return 'تعذّر الاتصال بالخادم: $e';
    }
  }

  Future<String?> _readWithLegacyMigration(String key) async {
    final secureVal = await _secureStorage.read(key: key);
    if (secureVal != null && secureVal.isNotEmpty) {
      return secureVal;
    }
    final prefs = await SharedPreferences.getInstance();
    final legacyVal = prefs.getString(key);
    if (legacyVal != null && legacyVal.isNotEmpty) {
      await _secureStorage.write(key: key, value: legacyVal);
      await prefs.remove(key);
      return legacyVal;
    }
    return null;
  }

  Future<String?> getAdminUser() => _readWithLegacyMigration(_adminAuthKey);

  Future<void> setAdminUser(String? u) async {
    if (u == null || u.trim().isEmpty) {
      await clearAdminSession();
      return;
    }
    await _secureStorage.write(key: _adminAuthKey, value: u.trim());
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_adminAuthKey);
  }

  Future<void> saveAdminSessionTokens({
    required String accessToken,
    String? refreshToken,
    String? sessionId,
  }) async {
    final trimmedAccess = accessToken.trim();
    if (trimmedAccess.isNotEmpty) {
      await _secureStorage.write(
        key: _adminAccessTokenKey,
        value: trimmedAccess,
      );
    } else {
      await _secureStorage.delete(key: _adminAccessTokenKey);
    }

    if (refreshToken != null && refreshToken.trim().isNotEmpty) {
      await _secureStorage.write(
        key: _adminRefreshTokenKey,
        value: refreshToken.trim(),
      );
    } else if (refreshToken != null) {
      await _secureStorage.delete(key: _adminRefreshTokenKey);
    }

    if (sessionId != null && sessionId.trim().isNotEmpty) {
      await _secureStorage.write(
        key: _adminSessionIdKey,
        value: sessionId.trim(),
      );
    } else if (sessionId != null) {
      await _secureStorage.delete(key: _adminSessionIdKey);
    }
  }

  Future<String?> getAdminAccessToken() =>
      _secureStorage.read(key: _adminAccessTokenKey);

  Future<String?> getAdminRefreshToken() =>
      _secureStorage.read(key: _adminRefreshTokenKey);

  Future<String?> getAdminSessionId() =>
      _secureStorage.read(key: _adminSessionIdKey);

  Future<void> saveAdminApiToken(String? token) async {
    if (token == null || token.trim().isEmpty) {
      await _secureStorage.delete(key: _adminApiTokenKey);
    } else {
      await _secureStorage.write(
        key: _adminApiTokenKey,
        value: token.trim(),
      );
    }
  }

  Future<String?> getAdminApiToken() =>
      _secureStorage.read(key: _adminApiTokenKey);

  /// Securely wipes all admin session keys and tokens on logout.
  Future<void> clearAdminSession() async {
    await Future.wait<void>([
      _secureStorage.delete(key: _adminAuthKey),
      _secureStorage.delete(key: _adminAccessTokenKey),
      _secureStorage.delete(key: _adminRefreshTokenKey),
      _secureStorage.delete(key: _adminSessionIdKey),
      _secureStorage.delete(key: _adminApiTokenKey),
    ]);
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_adminAuthKey);
  }

  Future<String?> getMemberUser() => _readWithLegacyMigration(_memberAuthKey);

  Future<void> setMemberUser(String? u) async {
    if (u == null || u.trim().isEmpty) {
      await _secureStorage.delete(key: _memberAuthKey);
    } else {
      await _secureStorage.write(key: _memberAuthKey, value: u.trim());
    }
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_memberAuthKey);
  }

  /// Securely clears both admin and member session credentials.
  Future<void> clearAllSecureSessions() async {
    await clearAdminSession();
    await _secureStorage.delete(key: _memberAuthKey);
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_memberAuthKey);
  }

  Future<List<String>> loadLogs() async {
    final p = await SharedPreferences.getInstance();
    return p.getStringList(_logsKey) ??
        const [
          'تم تشغيل لوحة إدارة هلاا Flutter بنجاح.',
          'التخزين السحابي متصل عبر IDrive e2 (حاوية halla).',
        ];
  }

  Future<void> addLog(String message) async {
    final p = await SharedPreferences.getInstance();
    final list = p.getStringList(_logsKey) ?? <String>[];
    final now = DateTime.now().toLocal();
    final stamp =
        '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')} '
        '${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}';
    await p.setStringList(
      _logsKey,
      ['[$stamp] $message', ...list].take(50).toList(),
    );
  }
}
