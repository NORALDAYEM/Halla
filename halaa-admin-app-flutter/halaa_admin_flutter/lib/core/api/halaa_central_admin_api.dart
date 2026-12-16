import 'dart:convert';
import 'dart:math';
import '../../services/halaa_storage.dart';
import 'package:http/http.dart' as http;

const String kHalaaCentralServerUrl = String.fromEnvironment('HALAA_SERVER_URL', defaultValue: 'https://halla-server.onrender.com');

/// Central Admin API Client for Halaa Admin App (Sections 4, 5, 11, 23, 34).
/// - Enforces HTTPS for all non-localhost server URLs
/// - Uses short-lived Bearer admin access tokens obtained via `/api/v1/auth/admin/login`
/// - Connects every admin toggle/action to real server endpoints (no fake local-only controls)
class HalaaCentralAdminApi {
  final String serverBaseUrl;
  String? _accessToken;
  String? _refreshToken;
  String? _sessionId;
  final _storage = const HalaaStorage();
  Future<bool>? _refreshing;
  Future<String?> Function()? requestAdminPassword;
  String? get accessToken => _accessToken;


    HalaaCentralAdminApi({this.serverBaseUrl = kHalaaCentralServerUrl});

  bool get isAuthenticated => _accessToken != null && _accessToken!.isNotEmpty;

  Uri _secureUri(String path) {
    final uri = Uri.parse('$serverBaseUrl$path');
    final isLocal = uri.host == 'localhost' || uri.host == '127.0.0.1';
    if (uri.scheme != 'https' && !isLocal) {
      throw StateError('Insecure HTTP endpoint rejected; HTTPS is mandatory for Admin API');
    }
    return uri;
  }

  Map<String, String> _headers() => {
        'Content-Type': 'application/json',
        if (_accessToken != null) 'Authorization': 'Bearer $_accessToken',
      };

  Future<Map<String, dynamic>> login({
    required String username,
    required String password,
    String? mfaCode,
    String deviceName = 'Halaa Admin App',
  }) async {
    final res = await http.post(
      _secureUri('/api/v1/auth/admin/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'username': username,
        'password': password,
        if (mfaCode != null && mfaCode.trim().isNotEmpty) 'mfaCode': mfaCode.trim(),
        'deviceName': deviceName,
      }),
    );
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200 || body['ok'] != true) {
      throw Exception(body['error'] ?? 'فشل تسجيل الدخول الإداري');
    }
    _sessionId = body['sessionId']?.toString();
    _accessToken = body['accessToken']?.toString();
    _refreshToken = body['refreshToken']?.toString();

    await _saveSession();
    return body;
  }

  Future<void> _saveSession() => _storage.saveAdminSessionTokens(
      accessToken: _accessToken!, refreshToken: _refreshToken, sessionId: _sessionId);

  Future<bool> restoreSession() async {
    _accessToken = await _storage.getAdminAccessToken();
    _refreshToken = await _storage.getAdminRefreshToken();
    _sessionId = await _storage.getAdminSessionId();
    if (!isAuthenticated) return false;
    try { await fetchPermissions(); return true; } catch (_) { return false; }
  }

  Future<Map<String, dynamic>> beginMfaEnrollment(String password) =>
      _send('POST', '/api/v1/auth/admin/mfa/enroll', {'password': password});
  Future<Map<String, dynamic>> confirmMfaEnrollment(String code) =>
      _send('POST', '/api/v1/auth/admin/mfa/confirm', {'code': code.trim()});
  Future<Map<String, dynamic>> disableMfa(String password, String mfaCode) =>
      _send('POST', '/api/v1/auth/admin/mfa/disable', {'password': password, 'mfaCode': mfaCode.trim()});

  Future<void> logout() async {
    _sessionId = _accessToken = _refreshToken = null;
    await _storage.clearAdminSession();
  }

  Future<List<Map<String, dynamic>>> commerceCatalog() async =>
      ((await _get('/api/v1/gifts/catalog'))['gifts'] as List).cast<Map<String, dynamic>>();
  Future<Map<String, dynamic>> commerceRead(String section, [String? code]) =>
      _get('/api/v1/admin/commerce/$section${code == null ? '' : '?code=${Uri.encodeQueryComponent(code)}'}');
  Future<Map<String, dynamic>> commerceWrite(String section, Map<String, dynamic> data) =>
      _send('POST', '/api/v1/admin/commerce/$section', data);

  Future<Map<String, dynamic>> unifiedBootstrap() => _get('/api/v1/app/bootstrap');
  Future<Map<String, dynamic>> controlCenter() => _get('/api/v1/admin/control-center');
  Future<Map<String, dynamic>> controlCenterWrite(String method, String path, Map<String, dynamic> body) =>
      _send(method, '/api/v1/admin/control-center$path', body);
  Future<Map<String, dynamic>> fetchSyncStatus() => _get('/api/v1/admin/sync/status');
  Future<Map<String, dynamic>> fetchPermissions() => _get('/api/v1/admin/permissions');
  Future<Map<String, dynamic>> fetchConfig() => _get('/api/v1/admin/config');
  Future<Map<String, dynamic>> stepUp(String password, {String? mfaCode}) =>
      _send('POST', '/api/v1/auth/admin/step-up', {'password': password, if (mfaCode != null && mfaCode.trim().isNotEmpty) 'mfaCode': mfaCode.trim()});
  Future<Map<String, dynamic>> fetchSecrets() => _get('/api/v1/admin/secrets');
  Future<Map<String, dynamic>> rotateSecret(String key, String value, String reason) =>
      _send('PUT', '/api/v1/admin/secrets/${Uri.encodeComponent(key)}', {'value': value, 'reason': reason});
  Future<Map<String, dynamic>> deleteSecret(String key, String reason) =>
      _send('DELETE', '/api/v1/admin/secrets/${Uri.encodeComponent(key)}', {'reason': reason});
  Future<Map<String, dynamic>> fetchAuditLogs() => _get('/api/v1/admin/audit/logs');
  Future<Map<String, dynamic>> manageVoiceRoom({required String room, required String target, required String action}) =>
    _send('POST', '/api/v1/admin/voice/rooms', {'room':room,'target':target,'action':action});

  Future<Map<String, dynamic>> updateAdminCredentials({
    required String currentPassword,
    required String username,
    required String password,
  }) => _send('POST', '/api/v1/admin/account/credentials', {
    'currentPassword': currentPassword,
    'username': username,
    'password': password,
  });

  Future<Map<String, dynamic>> updateConfig({
    required Map<String, dynamic> patch,
    required String reason,
  }) =>
      _send('PATCH', '/api/v1/admin/config', {'patch': patch, 'reason': reason});

  Future<Map<String, dynamic>> rollbackConfig({
    required int targetVersion,
    required String reason,
  }) =>
      _send('POST', '/api/v1/admin/config/rollback', {
        'targetVersion': targetVersion,
        'reason': reason,
      });

  Future<Map<String, dynamic>> saveThemeDraft({
    required Map<String, dynamic> payload,
    required String reason,
    String themeId = 'halaa_default',
  }) =>
      _send('POST', '/api/v1/admin/themes', {
        'themeId': themeId,
        'payload': payload,
        'reason': reason,
      });

  Future<Map<String, dynamic>> publishTheme({
    required int version,
    required String reason,
    String themeId = 'halaa_default',
  }) =>
      _send('POST', '/api/v1/admin/themes/$themeId/publish', {
        'version': version,
        'reason': reason,
      });

  Future<Map<String, dynamic>> toggleEmergency({
    required String actionKey,
    required bool active,
    required String reason,
    String scope = 'GLOBAL',
  }) =>
      _send('POST', '/api/v1/security/emergency', {
        'actionKey': actionKey,
        'active': active,
        'reason': reason,
        'scope': scope,
      });

  Future<Map<String, dynamic>> submitFinancialAdjustment({
    required String targetUserId,
    required String currency,
    required String operation,
    required num amount,
    required String reason,
    required String approvalId,
    String? idempotencyKey,
  }) {
    final key = idempotencyKey ??
        'fin_${DateTime.now().millisecondsSinceEpoch}_${Random.secure().nextInt(999999)}';
    return _send('POST', '/api/v1/admin/finance/adjustments', {
      'targetUserId': targetUserId,
      'currency': currency,
      'operation': operation,
      'amount': amount,
      'reason': reason,
      'approvalId': approvalId,
      'idempotencyKey': key,
    });
  }
Future<Map<String, dynamic>> getRoomsConfig({String? room}) {
final trimmed = room?.trim();
final path = (trimmed != null && trimmed.isNotEmpty)
? '/api/rooms/config?room=${Uri.encodeQueryComponent(trimmed)}'
: '/api/rooms/config';
return _get(path);
}

Future<Map<String, dynamic>> saveRoomsConfig(Map<String, dynamic> config) =>
_send('POST', '/api/rooms/config', config);
  

  // Users DB API
  Future<Map<String, dynamic>> getMediaStatus() => _get('/api/media/status');
  Future<Map<String, dynamic>> listMediaFiles() => _get('/api/media/list');
  Future<Map<String, dynamic>> uploadMediaFile(Map<String, dynamic> file) => _send('POST', '/api/media/upload', file);
  Future<Map<String, dynamic>> deleteMediaFile(String key) => _send('DELETE', '/api/media/file/${Uri.encodeComponent(key)}', {});

  Future<Map<String, dynamic>> getUserLevelsAndPermissions() => _get('/api/users/levels');
  Future<Map<String, dynamic>> getUserFullProfile(String userId) => _get('/api/users/${Uri.encodeComponent(userId)}');
Future<Map<String, dynamic>> upsertUser(Map<String, dynamic> user) => _send('POST', '/api/users', user);
Future<Map<String, dynamic>> updateUser(String userId, Map<String, dynamic> patch) => _send('PATCH', '/api/users/${Uri.encodeComponent(userId)}', patch);
Future<Map<String, dynamic>> setUserPermission(String userId, {required String permissionCode, required bool granted, String? grantedBy}) => _send('POST', '/api/users/${Uri.encodeComponent(userId)}/permissions', {'permissionCode': permissionCode, 'granted': granted, if (grantedBy != null && grantedBy.trim().isNotEmpty) 'grantedBy': grantedBy.trim()});
  Future<Map<String, dynamic>> listUsers({String? search, String? country, String? gender, int? level, String? role, String? status, String? ip}) {
final p = <String>[];
if (search != null && search.trim().isNotEmpty) p.add('search=${Uri.encodeQueryComponent(search.trim())}');
if (country != null && country.trim().isNotEmpty) p.add('country=${Uri.encodeQueryComponent(country.trim())}');
if (gender != null && gender.trim().isNotEmpty) p.add('gender=${Uri.encodeQueryComponent(gender.trim())}');
if (level != null) p.add('level=$level');
if (role != null && role.trim().isNotEmpty) p.add('role=${Uri.encodeQueryComponent(role.trim())}');
if (status != null && status.trim().isNotEmpty) p.add('status=${Uri.encodeQueryComponent(status.trim())}');
if (ip != null && ip.trim().isNotEmpty) p.add('ip=${Uri.encodeQueryComponent(ip.trim())}');
return _get(p.isEmpty ? '/api/users' : '/api/users?${p.join('&')}');
  }
  
  // Unified Admin API (Phase 7A)
  Future<Map<String, dynamic>> getAdminDashboardSummary() => _get('/admin/dashboard-summary');
  Future<Map<String, dynamic>> getUnifiedUsers({String? search}) => _get((search != null && search.trim().isNotEmpty) ? '/admin/users?search=${Uri.encodeQueryComponent(search.trim())}' : '/admin/users');
  Future<Map<String, dynamic>> adjustUserGold({required String userId, required int amount, required String reason, required String idempotencyKey, String? adminActorId}) => _send('POST', '/wallet/admin-adjustment', {'user_id': userId, 'amount': amount, 'reason': reason, 'idempotency_key': idempotencyKey, if (adminActorId != null) 'admin_actor_id': adminActorId});
  Future<Map<String, dynamic>> getBadgesCatalog() => _get('/badges');
  Future<Map<String, dynamic>> grantBadgeToUser({required String userId, required String badgeCode, String? grantedBy}) => _send('POST', '/admin/badges/grant', {'user_id': userId, 'badge_code': badgeCode, if (grantedBy != null) 'granted_by': grantedBy});
  Future<Map<String, dynamic>> revokeBadgeFromUser({required String userId, required String badgeCode, String? revokedBy}) => _send('POST', '/admin/badges/revoke', {'user_id': userId, 'badge_code': badgeCode, if (revokedBy != null) 'revoked_by': revokedBy});
  Future<Map<String, dynamic>> upsertLevelRule(Map<String, dynamic> rule) => _send('POST', '/admin/levels', rule);
  Future<Map<String, dynamic>> getUnifiedAuditLogs({int limit = 50}) => _get('/admin/audit-logs?limit=$limit'); Future<Map<String, dynamic>> getRbacCatalog() => _get('/admin/rbac/catalog'); Future<Map<String, dynamic>> listRbacRoles() => _get('/admin/rbac/roles'); Future<Map<String, dynamic>> saveRbacRole(Map<String, dynamic> role) => _send('POST', '/admin/rbac/roles', role); Future<Map<String, dynamic>> cloneRbacRole(Map<String, dynamic> body) => _send('POST', '/admin/rbac/roles/clone', body); Future<Map<String, dynamic>> compareRbacRoles(String roleA, String roleB) => _get('/admin/rbac/roles/compare?roleA=${Uri.encodeQueryComponent(roleA)}&roleB=${Uri.encodeQueryComponent(roleB)}'); Future<Map<String, dynamic>> deleteRbacRole(String roleCode) => _send('DELETE', '/admin/rbac/roles/${Uri.encodeComponent(roleCode)}', {}); Future<Map<String, dynamic>> assignRbacScope(Map<String, dynamic> scope) => _send('POST', '/admin/rbac/scopes', scope); Future<Map<String, dynamic>> listFeatureFlags() => _get('/admin/feature-flags'); Future<Map<String, dynamic>> setFeatureFlag({required String flagKey, required bool enabled, required String reason}) => _send('POST', '/admin/feature-flags', {'flagKey': flagKey, 'enabled': enabled, 'reason': reason});
 static const Duration _requestTimeout = Duration(seconds: 20);
 Future<bool> _tryRefreshToken() => _refreshing ??= _rotate().whenComplete(() { _refreshing = null; });
 Future<bool> _rotate() async {
   final refreshToken = _refreshToken;
   if (refreshToken == null || refreshToken.isEmpty) return false;
   try {
      final res = await http.post(_secureUri('/api/v1/auth/admin/refresh'), headers: const {'Content-Type': 'application/json'}, body: jsonEncode({'refreshToken': refreshToken, 'sessionId': _sessionId})).timeout(_requestTimeout);
     if (res.statusCode >= 400) return false; final body = jsonDecode(res.body) as Map<String, dynamic>; final nextAccess = body['accessToken']?.toString(); if (body['ok'] != true || nextAccess == null || nextAccess.isEmpty) return false; _accessToken = nextAccess; final nextRefresh = body['refreshToken']?.toString(); if (nextRefresh != null && nextRefresh.isNotEmpty) _refreshToken = nextRefresh; await _saveSession(); return true; } catch (_) { return false; } }
  Future<bool> _tryPasswordStepUp(http.Response response) async {
    if (response.statusCode != 403 || requestAdminPassword == null) return false;
    Map<String, dynamic> body;
    try {
      final decoded = jsonDecode(response.body);
      body = decoded is Map ? Map<String, dynamic>.from(decoded) : <String, dynamic>{};
    } catch (_) {
      return false;
    }
    if (!'${body['error'] ?? ''}'.toLowerCase().contains('password re-authentication required')) return false;
    final password = (await requestAdminPassword!()) ?? '';
    if (password.isEmpty) return false;
    final stepUp = await http.post(
      _secureUri('/api/v1/auth/admin/step-up'),
      headers: _headers(),
      body: jsonEncode({'password': password}),
    ).timeout(_requestTimeout);
    if (stepUp.statusCode != 200) return false;
    final result = jsonDecode(stepUp.body);
    return result is Map && result['ok'] == true && result['stepUpVerified'] == true;
  }

  Future<Map<String, dynamic>> _get(String path, {bool retried = false, bool stepUpRetried = false}) async {
    final res = await http.get(_secureUri(path), headers: _headers()).timeout(_requestTimeout);
      if (res.statusCode == 401 && !retried && await _tryRefreshToken()) {
        return _get(path, retried: true);
      }  
    if (res.statusCode == 403 && !stepUpRetried && await _tryPasswordStepUp(res)) {
      return _get(path, retried: retried, stepUpRetried: true);
    }
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400 || body['ok'] == false) {
      throw Exception(body['error'] ?? 'HTTP ${res.statusCode}');
    }
    return body;
  }

  Future<Map<String, dynamic>> _send(
    String method,
    String path,
    Map<String, dynamic> payload, {
      bool retried = false,
      bool stepUpRetried = false,
    }) async {
    final req = http.Request(method, _secureUri(path));
    req.headers.addAll(_headers());
    if (payload['reason'] != null) req.headers['x-admin-reason'] = '${payload['reason']}';
    req.body = jsonEncode(payload);
    final streamed = await req.send().timeout(_requestTimeout);
    final res = await http.Response.fromStream(streamed).timeout(_requestTimeout);
    if (res.statusCode == 401 && !retried && await _tryRefreshToken()) {
      return _send(method, path, payload, retried: true);
    }
    if (res.statusCode == 403 && !stepUpRetried && await _tryPasswordStepUp(res)) {
      return _send(method, path, payload, retried: retried, stepUpRetried: true);
    }
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400 || body['ok'] == false) {
      throw Exception(body['error'] ?? 'HTTP ${res.statusCode}');
    }
    return body;
  }
  // Economy, Tasks, Frames, Restrictions & Remote Config
  
Future<Map<String, dynamic>> getEconomySettings() => _get('/admin/economy');
Future<Map<String, dynamic>> updateEconomySettings(Map<String, dynamic> body) => _send('POST', '/admin/economy', body);
Future<Map<String, dynamic>> listTasks() => _get('/admin/tasks');
Future<Map<String, dynamic>> upsertTask(Map<String, dynamic> task) => _send('POST', '/admin/tasks', task);
Future<Map<String, dynamic>> listFrames() => _get('/admin/frames');
Future<Map<String, dynamic>> upsertFrame(Map<String, dynamic> frame) => _send('POST', '/admin/frames', frame);
Future<Map<String, dynamic>> listUserRestrictions({String? userId}) => _get((userId != null && userId.trim().isNotEmpty) ? '/admin/restrictions?userId=${Uri.encodeQueryComponent(userId.trim())}' : '/admin/restrictions');
Future<Map<String, dynamic>> addUserRestriction(Map<String, dynamic> body) => _send('POST', '/admin/restrictions', body);
Future<Map<String, dynamic>> setRoomPermission(Map<String, dynamic> body) => _send('POST', '/admin/room-permissions', body);
Future<Map<String, dynamic>> getRemoteConfig() => _get('/admin/remote-config');
Future<Map<String, dynamic>> setRemoteConfig(Map<String, dynamic> body) => _send('POST', '/admin/remote-config', body);
}
