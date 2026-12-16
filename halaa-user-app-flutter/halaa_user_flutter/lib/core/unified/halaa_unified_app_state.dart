import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// Single source of truth for Halla identity, navigation, settings, theme
/// metadata and realtime version across member, rooms and admin surfaces.
class HalaaUnifiedAppState extends ChangeNotifier {
  static const cacheKey = 'halaa.unified.bootstrap.v1';
  final String serverBaseUrl;
  final Future<String?> Function()? accessToken;
  Map<String, dynamic> _bootstrap = const {};
  bool _refreshing = false;

  HalaaUnifiedAppState({required this.serverBaseUrl, this.accessToken});

  Map<String, dynamic> get bootstrap => Map.unmodifiable(_bootstrap);
  Map<String, dynamic> get app => _map(_bootstrap['app']);
  Map<String, dynamic> get session => _map(_bootstrap['session']);
  Map<String, dynamic> get settings => _map(_map(_bootstrap['controlCenter'])['settings']);
  Map<String, dynamic> get theme => _map(_bootstrap['theme']);
  List<Map<String, dynamic>> get routes => (_map(_bootstrap['navigation'])['routes'] as List? ?? const [])
      .whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList(growable: false);
  int get globalVersion => (_bootstrap['globalVersion'] as num?)?.toInt() ?? 0;
  bool get isAdmin => session['kind'] == 'admin';
  bool get isAuthenticated => session['authenticated'] == true;
  String get appName => '${app['name'] ?? settings['app.name'] ?? 'هلا'}';
  T setting<T>(String key, T fallback) {
    final value = settings[key];
    return value is T ? value : fallback;
  }

  static Map<String, dynamic> _map(Object? value) =>
      value is Map ? Map<String, dynamic>.from(value) : <String, dynamic>{};

  Future<void> loadCached() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(cacheKey);
      if (raw == null || raw.isEmpty) return;
      final decoded = jsonDecode(raw);
      if (decoded is Map) applyBootstrap(Map<String, dynamic>.from(decoded), persist: false);
    } catch (_) {}
  }

  bool applyBootstrap(Map<String, dynamic> next, {bool persist = true}) {
    if (next['ok'] != true || next['schemaVersion'] == null) return false;
    final incoming = (next['globalVersion'] as num?)?.toInt() ?? 0;
    final controlVersion = (_map(next['controlCenter'])['version'] as num?)?.toInt() ?? 0;
    final currentControl = (_map(_bootstrap['controlCenter'])['version'] as num?)?.toInt() ?? 0;
    if (_bootstrap.isNotEmpty && incoming < globalVersion && controlVersion <= currentControl) return false;
    _bootstrap = Map<String, dynamic>.from(next);
    notifyListeners();
    if (persist) {
      SharedPreferences.getInstance().then((p) => p.setString(cacheKey, jsonEncode(_bootstrap))).catchError((_) => false);
    }
    return true;
  }

  void applyLocalSession({required String? displayName, required bool admin, required bool guest}) {
    final next = Map<String, dynamic>.from(_bootstrap);
    next['session'] = {
      'authenticated': displayName != null,
      'kind': displayName == null ? 'guest' : (admin ? 'admin' : (guest ? 'guest' : 'member')),
      'displayName': displayName,
      'roles': [admin ? 'ADMIN' : (guest ? 'GUEST' : 'USER')],
      'permissions': admin ? ['*'] : <String>[],
    };
    _bootstrap = next;
    notifyListeners();
  }

  Future<Map<String, dynamic>?> refresh() async {
    if (_refreshing) return _bootstrap.isEmpty ? null : _bootstrap;
    _refreshing = true;
    try {
      final uri = Uri.parse('$serverBaseUrl/api/v1/app/bootstrap');
      if (uri.scheme != 'https' && uri.host != 'localhost' && uri.host != '127.0.0.1') return null;
      final token = await accessToken?.call();
      final res = await http.get(uri, headers: {
        'Accept': 'application/json',
        if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
      }).timeout(const Duration(seconds: 10));
      if (res.statusCode != 200) return null;
      final body = jsonDecode(res.body);
      if (body is! Map) return null;
      final map = Map<String, dynamic>.from(body);
      applyBootstrap(map);
      return map;
    } catch (_) {
      return null;
    } finally {
      _refreshing = false;
    }
  }
}

abstract final class HalaaRoutes {
  static const home = '/';
  static const login = '/login';
  static const rooms = '/rooms';
  static const profile = '/profile';
  static const wallet = '/wallet';
  static const admin = '/admin';
  static String room(String roomId) => '/rooms/${Uri.encodeComponent(roomId)}';
}
