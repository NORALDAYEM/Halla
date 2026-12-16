import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

class RemoteFeatureFlagsService extends ChangeNotifier {
  String _apiBaseUrl;
  final Map<String, bool> _cachedFlags = <String, bool>{
    'google_auth': true,
    'facebook_auth': true,
    'guest_login': true,
    'gift_animations': true,
    'vehicle_entries': true,
    'voice_rooms': true,
  };
  Map<String, dynamic> _remoteContent = <String, dynamic>{};
  bool _initialized = false;

  RemoteFeatureFlagsService({required String apiBaseUrl})
      : _apiBaseUrl = apiBaseUrl.replaceAll(RegExp(r'/+$'), '');

  static final RemoteFeatureFlagsService instance = RemoteFeatureFlagsService(
    apiBaseUrl: const String.fromEnvironment(
      'HALAA_SERVER_URL',
      defaultValue: 'https://halla-server.onrender.com',
    ),
  );

  String get apiBaseUrl => _apiBaseUrl;
  bool get initialized => _initialized;
  Map<String, bool> get flags => Map<String, bool>.unmodifiable(_cachedFlags);
  Map<String, dynamic> get remoteContent =>
      Map<String, dynamic>.unmodifiable(_remoteContent);

  void configure(String baseUrl) {
    final normalized = baseUrl.trim().replaceAll(RegExp(r'/+$'), '');
    if (normalized.isNotEmpty && normalized != _apiBaseUrl) {
      _apiBaseUrl = normalized;
    }
  }

  bool isEnabled(String flagKey, {bool defaultValue = false}) {
    return _cachedFlags[flagKey] ?? defaultValue;
  }

  Future<bool> refresh({String? userId, String appVersion = '3.2.1'}) async {
    try {
      final uri =
          Uri.parse('$_apiBaseUrl/api/v1/feature-flags/evaluate').replace(
        queryParameters: <String, String>{
          if (userId != null && userId.isNotEmpty) 'userId': userId,
          'appVersion': appVersion,
        },
      );
      final response = await http.get(uri).timeout(const Duration(seconds: 5));
      if (response.statusCode != 200) return false;
      final body = jsonDecode(response.body);
      if (body is! Map<String, dynamic>) return false;
      final flags = (body['flags'] as Map<String, dynamic>?) ??
          <String, dynamic>{};
      for (final entry in flags.entries) {
        final val = entry.value;
        if (val is Map<String, dynamic>) {
          _cachedFlags[entry.key] = val['active'] == true;
        } else if (val is bool) {
          _cachedFlags[entry.key] = val;
        }
      }
      if (body['remoteContent'] is Map<String, dynamic>) {
        _remoteContent =
            Map<String, dynamic>.from(body['remoteContent'] as Map);
      }
      _initialized = true;
      notifyListeners();
      return true;
    } catch (_) {
      return false;
    }
  }
}
