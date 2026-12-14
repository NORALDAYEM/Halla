import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../models/halaa_models.dart';

class HalaaStorage {
  static const FlutterSecureStorage _secureStorage = FlutterSecureStorage();
  static const _cfgKey = 'halla.exact.flutter.config.v3';
  static const _memberAuthKey = 'halla.exact.flutter.member.v3';
  static const _adminSessionKey = 'halla.exact.flutter.admin.session.v1';
  static const _logsKey = 'halla.exact.flutter.logs.v3';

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

  Future<String?> getMemberUser() async {
final secure = await _secureStorage.read(key: _memberAuthKey);
if (secure != null && secure.isNotEmpty) {
return secure;
}
final p = await SharedPreferences.getInstance();
final legacy = p.getString(_memberAuthKey);
if (legacy != null && legacy.isNotEmpty) {
await _secureStorage.write(key: _memberAuthKey, value: legacy);
await p.remove(_memberAuthKey);
return legacy;
}
return null;
}

Future<void> setMemberUser(String? u) async {
final p = await SharedPreferences.getInstance();
await p.remove(_memberAuthKey);
if (u == null) {
await _secureStorage.delete(key: _memberAuthKey);
} else {
await _secureStorage.write(key: _memberAuthKey, value: u);
}
}

Future<Map<String, dynamic>?> getAdminRoomSession() async {
  final raw = await _secureStorage.read(key: _adminSessionKey);
  if (raw == null || raw.isEmpty) return null;
  try {
    final decoded = jsonDecode(raw);
    return decoded is Map ? Map<String, dynamic>.from(decoded) : null;
  } catch (_) {
    await _secureStorage.delete(key: _adminSessionKey);
    return null;
  }
}

Future<void> saveAdminRoomSession(Map<String, dynamic> session) =>
    _secureStorage.write(key: _adminSessionKey, value: jsonEncode(session));

Future<void> clearAdminRoomSession() =>
    _secureStorage.delete(key: _adminSessionKey);

  Future<List<String>> loadLogs() async {
    final p = await SharedPreferences.getInstance();
    return p.getStringList(_logsKey) ??
        const [
          'تفعيل نسخة هلاا الكاملة بلغة Flutter بنفس الشعار والخلفيات والشاشات المنبثقة',
          'النسخ الاحتياطي التلقائي مفعّل مع سحابة IDrive e2 (حاوية halla)',
        ];
  }

  Future<void> addLog(String message) async {
    final p = await SharedPreferences.getInstance();
    final list = p.getStringList(_logsKey) ?? <String>[];
    final now = DateTime.now().toLocal();
    final stamp =
        '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')} '
        '${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}';
    await p.setStringList(_logsKey, ['[$stamp] $message', ...list].take(50).toList());
  }
}
