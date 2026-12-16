import 'dart:async';
import 'dart:convert';
import 'package:http/http.dart' as http;
import '../models/halaa_models.dart';
import 'halaa_storage.dart';
import 'package:flutter/foundation.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class SupabaseAuthService {
  static const String endpoint =String.fromEnvironment('SUPABASE_URL', defaultValue:  'https://uwjrboviicypyhregpoo.supabase.co');
  static const String publicKey = String.fromEnvironment('SUPABASE_ANON_KEY', defaultValue: 'sb_publishable_QbUKNVMYDRK63NjB26tCtw_jzOaEXdR');
  static const String adminServerUrl = String.fromEnvironment('HALAA_SERVER_URL', defaultValue: 'https://halla-server.onrender.com');
  static final SupabaseAuthService instance = SupabaseAuthService();
  static bool _initialized = false;
  final HalaaStorage _storage = HalaaStorage();
  Map<String, dynamic>? _adminRoomSession;
  Future<bool>? _adminRefreshInFlight;

  static bool get isInitialized => _initialized;

  static void markInitialized() {
    _initialized = true;
    instance.ensureAuthSyncListener();
  }
  

  GoTrueClient get auth {
    if (!_initialized) throw StateError('خدمة تسجيل الدخول غير مهيأة حالياً');
    return Supabase.instance.client.auth;
  }
  Session? get currentSession => isInitialized ? auth.currentSession : null;
  User? get currentUser => isInitialized ? auth.currentUser : null;
  bool get isCentralAdminSession => currentSession == null && _adminRoomSession != null;
  bool get isSignedIn => currentSession != null || _adminRoomSession != null;
  String? get centralAdminUsername => _adminRoomSession?['username']?.toString();
  Future<String?> unifiedAccessToken() async => currentSession?.accessToken ?? (_adminRoomSession == null ? null : _adminAccessToken());
  String? get currentUserId => currentUser?.id ?? _adminRoomSession?['adminId']?.toString();

  Future<void> signOut() async {
    _adminRoomSession = null;
    await _storage.clearAdminRoomSession();
    if (currentSession != null) await auth.signOut(scope: SignOutScope.local);
  }

  Future<bool> restoreAdminRoomSession({String? serverUrl}) async {
    if (currentSession != null) {
      _adminRoomSession = null;
      await _storage.clearAdminRoomSession();
      return false;
    }
    final saved = await _storage.getAdminRoomSession();
    if (saved == null || saved['accessToken'] is! String || saved['refreshToken'] is! String || saved['sessionId'] is! String) return false;
    _adminRoomSession = saved;
    final configuredServer = serverUrl?.trim();
    if (configuredServer != null && configuredServer.isNotEmpty) {
      _adminRoomSession!['serverUrl'] = configuredServer;
    }
    try {
      await _adminAccessToken();
      await _persistAdminSession();
      return true;
    } catch (_) {
      _adminRoomSession = null;
      await _storage.clearAdminRoomSession();
      return false;
    }
  }

  Future<String> signInAsAdminRoom({required String username, required String password, String? serverUrl}) async {
    await signOut();
    final baseUrl = (serverUrl?.trim().isNotEmpty == true ? serverUrl!.trim() : adminServerUrl).replaceAll(RegExp(r'/+$'), '');
    final uri = _adminUri(baseUrl, '/api/v1/auth/admin/login');
    final response = await http.post(
      uri,
      headers: const {'Content-Type': 'application/json'},
      body: jsonEncode({'username': username.trim(), 'password': password, 'deviceName': 'Halaa User App Rooms'}),
    ).timeout(const Duration(seconds: 20));
    final decoded = jsonDecode(response.body);
    final data = decoded is Map ? Map<String, dynamic>.from(decoded) : <String, dynamic>{};
    final admin = data['admin'] is Map ? Map<String, dynamic>.from(data['admin'] as Map) : const <String, dynamic>{};
    final accessToken = data['accessToken']?.toString() ?? '';
    final refreshToken = data['refreshToken']?.toString() ?? '';
    final sessionId = data['sessionId']?.toString() ?? '';
    if (response.statusCode != 200 || data['ok'] != true || accessToken.isEmpty || refreshToken.isEmpty || sessionId.isEmpty) {
      throw StateError(data['error']?.toString() ?? 'تعذر التحقق من بيانات الإدارة');
    }
    _adminRoomSession = {
      'adminId': admin['id']?.toString() ?? '',
      'username': admin['username']?.toString() ?? username.trim(),
      'accessToken': accessToken,
      'refreshToken': refreshToken,
      'sessionId': sessionId,
      'expiresAt': _adminTokenExpiry(accessToken),
      'serverUrl': baseUrl,
    };
    await _persistAdminSession();
    return centralAdminUsername ?? username.trim();
  }

  Uri _adminUri(String baseUrl, String path) {
    final base = Uri.parse(baseUrl);
    final expected = Uri.parse(adminServerUrl);
    if (base.scheme != 'https' || base.origin != expected.origin || base.userInfo.isNotEmpty) {
      throw StateError('عنوان خادم الإدارة غير صالح');
    }
    return base.resolve(path);
  }

  int _adminTokenExpiry(String token) {
    try {
      final parts = token.split('.');
      if (parts.length != 2) return DateTime.now().add(const Duration(minutes: 15)).millisecondsSinceEpoch;
      final payload = jsonDecode(utf8.decode(base64Url.decode(base64Url.normalize(parts.first))));
      if (payload is Map && payload['exp'] is num) return (payload['exp'] as num).toInt();
    } catch (_) {}
    return DateTime.now().add(const Duration(minutes: 15)).millisecondsSinceEpoch;
  }

  Future<void> _persistAdminSession() async {
    final session = _adminRoomSession;
    if (session != null) await _storage.saveAdminRoomSession(session);
  }

  Future<bool> _refreshAdminSession() => _adminRefreshInFlight ??= _rotateAdminSession().whenComplete(() {
        _adminRefreshInFlight = null;
      });

  Future<bool> _rotateAdminSession() async {
    final session = _adminRoomSession;
    if (session == null) return false;
    try {
      final response = await http.post(
        _adminUri('${session['serverUrl'] ?? adminServerUrl}', '/api/v1/auth/admin/refresh'),
        headers: const {'Content-Type': 'application/json'},
        body: jsonEncode({'sessionId': session['sessionId'], 'refreshToken': session['refreshToken']}),
      ).timeout(const Duration(seconds: 20));
      final decoded = jsonDecode(response.body);
      final data = decoded is Map ? Map<String, dynamic>.from(decoded) : <String, dynamic>{};
      final nextAccess = data['accessToken']?.toString() ?? '';
      final nextRefresh = data['refreshToken']?.toString() ?? '';
      if (response.statusCode != 200 || data['ok'] != true || nextAccess.isEmpty || nextRefresh.isEmpty) return false;
      session['accessToken'] = nextAccess;
      session['refreshToken'] = nextRefresh;
      session['expiresAt'] = _adminTokenExpiry(nextAccess);
      await _persistAdminSession();
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<String> _adminAccessToken() async {
    final session = _adminRoomSession;
    if (session == null) throw StateError('سجّل الدخول للإدارة أولاً');
    final expiresAt = int.tryParse('${session['expiresAt'] ?? ''}') ?? 0;
    if (expiresAt <= DateTime.now().add(const Duration(seconds: 60)).millisecondsSinceEpoch) {
      if (!await _refreshAdminSession()) throw StateError('انتهت جلسة الإدارة. سجّل الدخول مجدداً');
    }
    final token = _adminRoomSession?['accessToken']?.toString() ?? '';
    if (token.isEmpty) throw StateError('انتهت جلسة الإدارة. سجّل الدخول مجدداً');
    return token;
  }
    String get redirect {
      if (!kIsWeb) return 'com.halla.voiceclubs://auth/callback';
      var url = Uri.base.replace(query: '', fragment: '').toString().split('?').first.split('#').first;
      if (url.endsWith('/halaa-web')) url = '$url/';
      return url;
    }

  String? get displayName {
    final adminName = centralAdminUsername;
    if (adminName != null && adminName.isNotEmpty) return adminName;
    final user = currentSession?.user;
    if (user == null) return null;
    final meta = user.userMetadata ?? {};
  for (final v in [meta['nickname'], meta['full_name'], meta['name'], user.email?.split('@').first, user.email, user.phone, user.id]) { final s = v?.toString().trim(); if (s != null && s.isNotEmpty) return s; } return user.id.isNotEmpty ? user.id : 'Halla User';
  }

  Future<String> accessToken() async {
    final current = auth.currentSession;
    if (current == null) return _adminAccessToken();
    if (!current.isExpired) return current.accessToken;
    final next = await auth.refreshSession();
    if (next.session == null) throw StateError('انتهت الجلسة. سجّل الدخول مجدداً');
    return next.session!.accessToken;
  }

  Future<String?> startOAuth(String provider) async {
    try {
      final oauthProvider = provider == 'google'
          ? OAuthProvider.google
          : OAuthProvider.facebook;
      final queryParams = provider == 'google'
          ? const {'prompt': 'select_account'}
          : null;
      final opened = auth.currentSession != null
          ? await auth.linkIdentity(
              oauthProvider,
              redirectTo: redirect,
              queryParams: queryParams,
            )
          : await auth.signInWithOAuth(
              oauthProvider,
              redirectTo: redirect,
              queryParams: queryParams,
            );
      return opened ? null : 'تعذّر فتح صفحة تسجيل الدخول.';
  } on AuthException catch (e) {
      final msg = e.message.trim();
      return msg.isEmpty ? 'تعذر بدء تسجيل الدخول عبر الخدمة الخارجية.' : 'تعذر بدء تسجيل الدخول: $msg';
      } catch (e) {
      final msg = e.toString().trim();
      return msg.isEmpty ? 'تعذر بدء تسجيل الدخول عبر الخدمة الخارجية.' : 'تعذر بدء تسجيل الدخول: $msg';
    }
  }

  static StreamSubscription<AuthState>? _authStateSub;

  SupabaseAuthService() {
    ensureAuthSyncListener();
  }

  void ensureAuthSyncListener() {
    if (_authStateSub != null || !isInitialized) return;
    _authStateSub = auth.onAuthStateChange.listen((data) {
      if (data.session != null &&
          (data.event == AuthChangeEvent.signedIn ||
              data.event == AuthChangeEvent.initialSession ||
           data.event == AuthChangeEvent.tokenRefreshed ||
              data.event == AuthChangeEvent.userUpdated)) {
        if (_adminRoomSession != null) {
          _adminRoomSession = null;
          unawaited(_storage.clearAdminRoomSession());
        }
        unawaited(syncCurrentUserToServer(action: 'auth_state_sync').catchError((_) => null));
      }
    });
  }

  bool hasLinkedProvider(String provider) {
    final user = auth.currentUser;
    if (user == null) return false;
    final identities = user.identities ?? const <UserIdentity>[];
    if (identities.any((i) => i.provider == provider)) return true;
    final providers = user.appMetadata['providers'];
    if (providers is List) {
      return providers.any((p) => p.toString() == provider);
    }
    return user.appMetadata['provider'] == provider;
  }

  String? linkedProviderEmail(String provider) {
    final user = auth.currentUser;
    if (user == null) return null;
    final identities = user.identities ?? const <UserIdentity>[];
    for (final identity in identities) {
      if (identity.provider == provider) {
        final email = identity.identityData?['email']?.toString();
        if (email != null && email.isNotEmpty) return email;
      }
    }
    return hasLinkedProvider(provider) ? user.email : null;
  }

  Future<String?> linkWithGoogle() async {
    try {
      ensureAuthSyncListener();
      final opened = auth.currentSession != null
          ? await auth.linkIdentity(
              OAuthProvider.google,
              redirectTo: redirect,
              queryParams: const {'prompt': 'select_account'},
            )
          : await auth.signInWithOAuth(
              OAuthProvider.google,
              redirectTo: redirect,
              queryParams: const {'prompt': 'select_account'},
            );
      return opened ? null : 'تعذر فتح نافذة اختيار حسابات Gmail.';
    } catch (e) {
      return 'فشل الربط المباشر بحساب Gmail: $e';
    }
  }

  Future<String?> linkWithFacebook() async {
    try {
      ensureAuthSyncListener();
      final opened = auth.currentSession != null
          ? await auth.linkIdentity(
              OAuthProvider.facebook,
              redirectTo: redirect,
            )
          : await auth.signInWithOAuth(
              OAuthProvider.facebook,
              redirectTo: redirect,
            );
      return opened ? null : 'تعذر فتح صفحة الربط بحساب Facebook.';
    } catch (e) {
      return 'فشل الربط المباشر بصفحة Facebook: $e';
    }
  }

  Future<Map<String, dynamic>?> syncCurrentUserToServer({
    String action = 'oauth_sync',
  }) async {
    final session = auth.currentSession;
    final user = session?.user ?? auth.currentUser;
    if (user == null) return null; try {

    final meta = user.userMetadata ?? const <String, dynamic>{};
    final identities = user.identities ?? const <UserIdentity>[];

    UserIdentity? findIdentity(String provider) {
      for (final identity in identities) {
        if (identity.provider == provider) return identity;
      }
      return null;
    }

    final googleIdentity = findIdentity('google');
    final facebookIdentity = findIdentity('facebook');

    final googleId = googleIdentity?.id ??
        googleIdentity?.identityData?['sub']?.toString() ??
        googleIdentity?.identityData?['provider_id']?.toString();
    final gmailEmail = googleIdentity?.identityData?['email']?.toString() ??
        (googleIdentity != null ? user.email : null);
    final facebookId = facebookIdentity?.id ??
        facebookIdentity?.identityData?['sub']?.toString() ??
        facebookIdentity?.identityData?['provider_id']?.toString();

    final config = await HalaaStorage().loadConfig();
    final rawBase = config.serverEndpoint.trim().isNotEmpty
        ? config.serverEndpoint.trim()
        : HalaaConfig.defaults().serverEndpoint;
    final baseUrl = rawBase.endsWith('/')
        ? rawBase.substring(0, rawBase.length - 1)
        : rawBase;

    final payload = <String, dynamic>{
      'id': user.id,
      'email': user.email,
      'phone': user.phone,
      'username': meta['username'] ??
          meta['preferred_username'] ??
          user.email?.split('@').first ??
          user.id.substring(0, user.id.length > 8 ? 8 : user.id.length),
      'display_name': meta['full_name'] ??
          meta['name'] ??
          meta['nickname'] ??
          displayName,
      'user_metadata': meta,
      'identities': identities
          .map((i) => {
                'id': i.id,
                'provider': i.provider,
                'identity_data': i.identityData,
              })
          .toList(),
      if (googleId != null && googleId.isNotEmpty) 'google_id': googleId,
      if (gmailEmail != null && gmailEmail.isNotEmpty)
        'gmail_email': gmailEmail,
      if (facebookId != null && facebookId.isNotEmpty)
        'facebook_id': facebookId,
      'action': action,
      'last_login_at': DateTime.now().toUtc().toIso8601String(),
    };
    final token = auth.currentSession?.accessToken;
      if (token == null || token.trim().isEmpty) return null;
    final headers = <String, String>{
      'Content-Type': 'application/json',
      'Authorization': 'Bearer $token',
      };
    final response = await http.post(
      Uri.parse('$baseUrl/api/users'),
      headers: headers,
      body: jsonEncode(payload),
   ).timeout(const Duration(seconds: 8));
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw StateError('فشلت مزامنة البيانات مع الخادم (${response.statusCode})');
    }
    if (response.body.trim().isEmpty) return <String, dynamic>{};
    final decoded = jsonDecode(response.body);
    return decoded is Map<String, dynamic> ? decoded : <String, dynamic>{};
  } catch (e) {
      debugPrint('syncCurrentUserToServer error: $e'); return null; } }
}
