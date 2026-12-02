import 'dart:convert';
import 'package:http/http.dart' as http;
import '../models/halaa_models.dart';

class HalaaUnifiedApiService {
  final String baseUrl;
  String? _accessToken;

  HalaaUnifiedApiService({String? serverUrl, String? accessToken})
      : baseUrl = _normalizeBaseUrl(
          (serverUrl != null && serverUrl.trim().isNotEmpty)
              ? serverUrl
              : HalaaConfig.defaults().serverEndpoint,
        ),
        _accessToken = accessToken;

  static String _normalizeBaseUrl(String raw) {
    final trimmed = raw.trim();
    return trimmed.endsWith('/')
        ? trimmed.substring(0, trimmed.length - 1)
        : trimmed;
  }

  String? get accessToken => _accessToken;

  void setAccessToken(String? token) {
    _accessToken = token;
  }

  String _generateIdempotencyKey(String prefix) {
    final micros = DateTime.now().microsecondsSinceEpoch;
    return '$prefix-$micros';
  }

  Map<String, String> _buildHeaders({
    String? authToken,
    String? idempotencyKey,
  }) {
    final headers = <String, String>{
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
    final token = (authToken != null && authToken.trim().isNotEmpty)
        ? authToken.trim()
        : _accessToken;
    if (token != null && token.isNotEmpty) {
      headers['Authorization'] = 'Bearer $token';
    }
    if (idempotencyKey != null && idempotencyKey.trim().isNotEmpty) {
      headers['Idempotency-Key'] = idempotencyKey.trim();
    }
    return headers;
  }

  Uri _buildUri(String path, [Map<String, String>? queryParameters]) {
    final normalizedPath = path.startsWith('/') ? path : '/$path';
    final uri = Uri.parse('$baseUrl$normalizedPath');
    if (queryParameters == null || queryParameters.isEmpty) {
      return uri;
    }
    return uri.replace(queryParameters: queryParameters);
  }

  Map<String, dynamic> _decodeResponse(http.Response response) {
    Map<String, dynamic> decoded = <String, dynamic>{};
    if (response.body.isNotEmpty) {
      final raw = jsonDecode(response.body);
      if (raw is Map<String, dynamic>) {
        decoded = raw;
      } else {
        decoded = <String, dynamic>{'data': raw};
      }
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      final msg = decoded['error'] ??
          decoded['message'] ??
          'HTTP ${response.statusCode}';
      throw Exception('HalaaUnifiedApiService error: $msg');
    }
    return decoded;
  }

  Future<Map<String, dynamic>> loginUnified({
    required String provider,
    String? token,
    String? email,
    String? password,
    String? oauthId,
    Map<String, dynamic>? extra,
  }) async {
    final payload = <String, dynamic>{
      'provider': provider,
      if (token != null) 'token': token,
      if (email != null) 'email': email,
      if (password != null) 'password': password,
      if (oauthId != null) 'oauthId': oauthId,
      if (extra != null) ...extra,
    };
    final res = await http.post(
      _buildUri('/auth/login'),
      headers: _buildHeaders(),
      body: jsonEncode(payload),
    ).timeout(const Duration(seconds: 20));
    final data = _decodeResponse(res);
    final newToken = data['token'] ?? data['accessToken'];
    if (newToken is String && newToken.isNotEmpty) {
      _accessToken = newToken;
    }
    return data;
  }

  Future<Map<String, dynamic>> linkAccount({
    required String provider,
    String? token,
    String? oauthId,
    String? email,
    String? authToken,
  }) async {
    final payload = <String, dynamic>{
      'provider': provider,
      if (token != null) 'token': token,
      if (oauthId != null) 'oauthId': oauthId,
      if (email != null) 'email': email,
    };
    final res = await http.post(
      _buildUri('/auth/link-account'),
      headers: _buildHeaders(authToken: authToken),
      body: jsonEncode(payload),
    ).timeout(const Duration(seconds: 20));
    return _decodeResponse(res);
  }

  Future<Map<String, dynamic>> unlinkAccount({
    required String provider,
    String? authToken,
  }) async {
    final res = await http.post(
      _buildUri('/auth/unlink-account'),
      headers: _buildHeaders(authToken: authToken),
      body: jsonEncode(<String, dynamic>{'provider': provider}),
    ).timeout(const Duration(seconds: 20));
    return _decodeResponse(res);
  }

  Future<Map<String, dynamic>> getMe({String? authToken}) async {
    final res = await http.get(
      _buildUri('/users/me'),
      headers: _buildHeaders(authToken: authToken),
    ).timeout(const Duration(seconds: 20));
    return _decodeResponse(res);
  }

  Future<Map<String, dynamic>> getWalletBalance({String? authToken}) async {
    final res = await http.get(
      _buildUri('/wallet/balance'),
      headers: _buildHeaders(authToken: authToken),
    ).timeout(const Duration(seconds: 20));
    return _decodeResponse(res);
  }

  Future<Map<String, dynamic>> getWalletTransactions({
    int limit = 50,
    int offset = 0,
    String? authToken,
  }) async {
    final res = await http.get(
      _buildUri('/wallet/transactions', <String, String>{
        'limit': limit.toString(),
        'offset': offset.toString(),
      }),
      headers: _buildHeaders(authToken: authToken),
    ).timeout(const Duration(seconds: 20));
    return _decodeResponse(res);
  }

  Future<Map<String, dynamic>> transferGold({
    required String toUserId,
    required num amount,
    String? reason,
    String? idempotencyKey,
    String? authToken,
  }) async {
    final effectiveKey = (idempotencyKey != null && idempotencyKey.trim().isNotEmpty)
        ? idempotencyKey.trim()
        : _generateIdempotencyKey('transfer');
    final payload = <String, dynamic>{
      'toUserId': toUserId,
      'amount': amount,
      'idempotencyKey': effectiveKey,
      if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
    };
    final res = await http.post(
      _buildUri('/wallet/transfer'),
      headers: _buildHeaders(
        authToken: authToken,
        idempotencyKey: effectiveKey,
      ),
      body: jsonEncode(payload),
    ).timeout(const Duration(seconds: 20));
    return _decodeResponse(res);
  }

  Future<Map<String, dynamic>> getLevelProgress({String? authToken}) async {
    final res = await http.get(
      _buildUri('/levels/progress'),
      headers: _buildHeaders(authToken: authToken),
    ).timeout(const Duration(seconds: 20));
    return _decodeResponse(res);
  }

  Future<Map<String, dynamic>> getMyBadges({String? authToken}) async {
    final res = await http.get(
      _buildUri('/badges/my'),
      headers: _buildHeaders(authToken: authToken),
    ).timeout(const Duration(seconds: 20));
    return _decodeResponse(res);
  }

  Future<Map<String, dynamic>> purchaseBadge({
    required String badgeId,
    String? idempotencyKey,
    String? authToken,
  }) async {
    final effectiveKey = (idempotencyKey != null && idempotencyKey.trim().isNotEmpty)
        ? idempotencyKey.trim()
        : _generateIdempotencyKey('badge');
    final res = await http.post(
      _buildUri('/badges/purchase'),
      headers: _buildHeaders(
        authToken: authToken,
        idempotencyKey: effectiveKey,
      ),
      body: jsonEncode(<String, dynamic>{
        'badgeId': badgeId,
        'idempotencyKey': effectiveKey,
      }),
    ).timeout(const Duration(seconds: 20));
    return _decodeResponse(res);
  }

  Future<Map<String, dynamic>> getMyRooms({String? authToken}) async {
    final res = await http.get(
      _buildUri('/rooms/my'),
      headers: _buildHeaders(authToken: authToken),
    ).timeout(const Duration(seconds: 20));
    return _decodeResponse(res);
  }

  Future<Map<String, dynamic>> createPrivateRoom({
    required String name,
    String? description,
    int maxMembers = 20,
    String? authToken,
  }) async {
    final payload = <String, dynamic>{
      'name': name,
      'maxMembers': maxMembers,
      if (description != null && description.trim().isNotEmpty)
        'description': description.trim(),
    };
    final res = await http.post(
      _buildUri('/rooms/private'),
      headers: _buildHeaders(authToken: authToken),
      body: jsonEncode(payload),
    ).timeout(const Duration(seconds: 20));
    return _decodeResponse(res);
  }
}
