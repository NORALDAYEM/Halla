import 'dart:convert';
import 'package:http/http.dart' as http;

class RemoteFeatureFlagsService {
  final String apiBaseUrl;
  final Map<String, bool> _cachedFlags = <String, bool>{};
  Map<String, dynamic> _remoteContent = <String, dynamic>{};

  RemoteFeatureFlagsService({required this.apiBaseUrl});

  Map<String, dynamic> get remoteContent => Map<String, dynamic>.unmodifiable(_remoteContent);

  bool isEnabled(String flagKey, {bool defaultValue = false}) {
    return _cachedFlags[flagKey] ?? defaultValue;
  }

  Future<bool> refresh({String? userId, String appVersion = '3.2.0'}) async {
    try {
      final uri = Uri.parse('$apiBaseUrl/api/v1/feature-flags/evaluate').replace(
        queryParameters: {
          if (userId != null && userId.isNotEmpty) 'userId': userId,
          'appVersion': appVersion,
        },
      );
      final response = await http.get(uri).timeout(const Duration(seconds: 5));
      if (response.statusCode != 200) return false;
      final body = jsonDecode(response.body) as Map<String, dynamic>;
      final flags = (body['flags'] as Map<String, dynamic>?) ?? {};
      for (final entry in flags.entries) {
        final val = entry.value;
        if (val is Map<String, dynamic>) {
          _cachedFlags[entry.key] = val['active'] == true;
        }
      }
      if (body['remoteContent'] is Map<String, dynamic>) {
        _remoteContent = Map<String, dynamic>.from(body['remoteContent'] as Map);
      }
      return true;
    } catch (_) {
      return false;
    }
  }
}
