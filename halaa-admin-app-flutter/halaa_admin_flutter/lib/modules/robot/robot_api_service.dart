import 'dart:async';
import 'dart:convert';
import 'package:http/http.dart' as http;
import '../../core/api/halaa_central_admin_api.dart';
import '../../services/halaa_storage.dart';
import 'robot_models.dart';

class RobotApiException implements Exception {
  final int? statusCode;
  final String message;

  const RobotApiException(this.message, {this.statusCode});

  @override
  String toString() =>
      statusCode != null ? 'RobotApiException($statusCode): $message' : message;
}

/// REST client for the Halaa Admin Robot orchestrator (`/api/v1/admin/robot/*`).
class RobotApiService {
  static const Duration requestTimeout = Duration(seconds: 20);

  final String apiBaseUrl;
  final String adminBearerToken;
  final HalaaStorage _storage;
  final http.Client _client;

  RobotApiService({
    String? apiBaseUrl,
    this.adminBearerToken = '',
    HalaaStorage? storage,
    http.Client? client,
  })  : apiBaseUrl = _normalizeBaseUrl(apiBaseUrl),
        _storage = storage ?? const HalaaStorage(),
        _client = client ?? http.Client();

  static String _normalizeBaseUrl(String? raw) {
    final trimmed = (raw ?? '').trim();
    if (trimmed.isEmpty) {
      return kHalaaCentralServerUrl;
    }
    final parsed = Uri.tryParse(trimmed);
    if (parsed != null && parsed.hasScheme && parsed.host.isNotEmpty) {
      final portPart = parsed.hasPort ? ':${parsed.port}' : '';
      return '${parsed.scheme}://${parsed.host}$portPart';
    }
    return trimmed.replaceAll(RegExp(r'/+$'), '');
  }

  Uri _buildUri(String subpath) {
    final uri = Uri.parse('$apiBaseUrl/api/v1/admin/robot$subpath');
    final isLocal = uri.host == 'localhost' || uri.host == '127.0.0.1';
    if (uri.scheme != 'https' && !isLocal) {
      throw const RobotApiException(
        'تم رفض الاتصال غير المشفّر؛ يتطلب نظام الروبوت رابط HTTPS آمن.',
      );
    }
    return uri;
  }

  Future<Map<String, String>> _buildHeaders() async {
    var token = adminBearerToken.trim();
    if (token.isEmpty) {
      token = (await _storage.getAdminAccessToken())?.trim() ?? '';
    }
    if (token.isEmpty) {
      token = (await _storage.getAdminApiToken())?.trim() ?? '';
    }
    return <String, String>{
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      if (token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  dynamic _decodeResponse(http.Response response) {
    dynamic decoded;
    if (response.body.trim().isNotEmpty) {
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = <String, dynamic>{'raw': response.body};
      }
    }

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return decoded;
    }

    String errorMsg = 'فشل الطلب برمز حالة ${response.statusCode}.';
    if (decoded is Map) {
      final candidate = decoded['error'] ?? decoded['message'];
      if (candidate != null && candidate.toString().trim().isNotEmpty) {
        errorMsg = candidate.toString().trim();
      }
    }
    throw RobotApiException(errorMsg, statusCode: response.statusCode);
  }

  Map<String, dynamic> _extractMap(dynamic decoded, List<String> keys) {
    if (decoded is Map<String, dynamic>) {
      for (final key in keys) {
        final inner = decoded[key];
        if (inner is Map<String, dynamic>) return inner;
        if (inner is Map) return Map<String, dynamic>.from(inner);
      }
      return decoded;
    }
    if (decoded is Map) {
      return Map<String, dynamic>.from(decoded);
    }
    return <String, dynamic>{};
  }

  List<Map<String, dynamic>> _extractList(dynamic decoded, List<String> keys) {
    if (decoded is List) {
      return decoded
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
    }
    if (decoded is Map) {
      for (final key in keys) {
        final inner = decoded[key];
        if (inner is List) {
          return inner
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList();
        }
      }
    }
    return <Map<String, dynamic>>[];
  }

  Future<dynamic> _execute(Future<http.Response> Function() request) async {
    try {
      final response = await request().timeout(const Duration(seconds: 20));
      return _decodeResponse(response);
    } on TimeoutException {
      throw const RobotApiException(
        'انتهت مهلة الاتصال بخادم الروبوت (20 ثانية). يرجى المحاولة مجددًا.',
      );
    } on RobotApiException {
      rethrow;
    } catch (e) {
      throw RobotApiException('تعذّر الاتصال بخدمة الروبوت: $e');
    }
  }

  /// `GET /api/v1/admin/robot/bots`
  Future<List<RobotAccount>> fetchBots() async {
    final headers = await _buildHeaders();
    final decoded = await _execute(
      () => _client.get(_buildUri('/bots'), headers: headers),
    );
    final items = _extractList(decoded, const ['bots', 'items', 'data']);
    return items.map(RobotAccount.fromJson).toList();
  }

  /// `POST /api/v1/admin/robot/bots`
  Future<RobotAccount> createBot(RobotAccount bot) async {
    final headers = await _buildHeaders();
    final decoded = await _execute(
      () => _client.post(
        _buildUri('/bots'),
        headers: headers,
        body: jsonEncode(bot.toCreatePayload()),
      ),
    );
    final map = _extractMap(decoded, const ['bot', 'data']);
    return RobotAccount.fromJson(map);
  }

  /// `PATCH /api/v1/admin/robot/bots/:id`
  Future<RobotAccount> updateBot(
    String botId,
    Map<String, dynamic> patch,
  ) async {
    final headers = await _buildHeaders();
    final encodedId = Uri.encodeComponent(botId.trim());
    final decoded = await _execute(
      () => _client.patch(
        _buildUri('/bots/$encodedId'),
        headers: headers,
        body: jsonEncode(patch),
      ),
    );
    final map = _extractMap(decoded, const ['bot', 'data']);
    return RobotAccount.fromJson(map);
  }

  /// Convenience wrapper around `PATCH /api/v1/admin/robot/bots/:id`.
  Future<RobotAccount> updateBotAccount(RobotAccount bot) {
    return updateBot(bot.id, bot.toPatchPayload());
  }

  /// `POST /api/v1/admin/robot/bots/:id/action`
  Future<Map<String, dynamic>> sendManualAction(
    String botId,
    RobotManualActionRequest request,
  ) async {
    final headers = await _buildHeaders();
    final encodedId = Uri.encodeComponent(botId.trim());
    final decoded = await _execute(
      () => _client.post(
        _buildUri('/bots/$encodedId/action'),
        headers: headers,
        body: jsonEncode(request.toJson()),
      ),
    );
    return _extractMap(decoded, const ['result', 'data']);
  }

  /// `GET /api/v1/admin/robot/policy`
  Future<RobotPolicy> fetchPolicy() async {
    final headers = await _buildHeaders();
    final decoded = await _execute(
      () => _client.get(_buildUri('/policy'), headers: headers),
    );
    final map = _extractMap(decoded, const ['policy', 'data']);
    return RobotPolicy.fromJson(map);
  }

  /// `PUT /api/v1/admin/robot/policy`
  Future<RobotPolicy> updatePolicy(RobotPolicy policy) async {
    final headers = await _buildHeaders();
    final decoded = await _execute(
      () => _client.put(
        _buildUri('/policy'),
        headers: headers,
        body: jsonEncode(policy.toJson()),
      ),
    );
    final map = _extractMap(decoded, const ['policy', 'data']);
    return RobotPolicy.fromJson(map);
  }

  /// `GET /api/v1/admin/robot/telemetry`
  Future<RobotTelemetry> fetchTelemetry() async {
    final headers = await _buildHeaders();
    final decoded = await _execute(
      () => _client.get(_buildUri('/telemetry'), headers: headers),
    );
    final map = _extractMap(decoded, const ['telemetry', 'data']);
    return RobotTelemetry.fromJson(map);
  }

  void dispose() {
    _client.close();
  }
}
