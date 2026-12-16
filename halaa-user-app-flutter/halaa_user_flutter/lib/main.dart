import 'dart:async';
import 'dart:convert';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_localizations/flutter_localizations.dart' show GlobalWidgetsLocalizations;
import 'package:cupertino_ui/cupertino_ui.dart' show GlobalCupertinoLocalizations;
import 'models/halaa_models.dart';
import 'screens/app/app_login_screen.dart';
import 'screens/app/mobile_download_screen.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'screens/app/member_home_screen.dart';
import 'services/halaa_storage.dart';
import 'services/member_session_storage.dart';
import 'services/supabase_auth_service.dart';
import 'services/push_notification_service.dart';
import 'package:firebase_messaging/firebase_messaging.dart' show RemoteMessage;
import 'theme/halaa_themes.dart';
import 'widgets/app_update_gate.dart';
import 'core/dynamic_theme/halaa_dynamic_theme_controller.dart';
import 'core/realtime_sync/halaa_realtime_sync_client.dart';
import 'core/remote_config/halaa_remote_config_controller.dart';
import 'screens/rooms/room_mini_overlay_host.dart';
import 'core/sync/halaa_module_sync_coordinator.dart';
import 'core/unified/halaa_unified_app_state.dart';
import 'core/ui_registry/halaa_ui_registry.dart';
import 'modules/gifts/halaa_animation_engine.dart';
final GlobalKey<NavigatorState> halaaNavigatorKey = GlobalKey<NavigatorState>();

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Rooms are mobile-only: the web build is a download page, never rooms.
  if (kIsWeb) {
    runApp(const MobileDownloadApp());
    return;
  }
  try {
    await Supabase.initialize(
      url: SupabaseAuthService.endpoint,
      publishableKey: SupabaseAuthService.publicKey,
      authOptions: FlutterAuthClientOptions(
        localStorage: MemberSessionStorage(SupabaseAuthService.endpoint),
      ),
    );
    SupabaseAuthService.markInitialized();
  } catch (_) {
    // Supabase.initialize can fail after the singleton was created (for example
    // during a hot restart). Reuse it if available; otherwise start in guest mode.
    try {
      Supabase.instance.client;
      SupabaseAuthService.markInitialized();
    } catch (_) {}
  }
  runApp(const HalaaUserApp());
}

class HalaaUserApp extends StatefulWidget {
  const HalaaUserApp({super.key});

  @override
  State<HalaaUserApp> createState() => _HalaaUserAppState();
}

class _HalaaUserAppState extends State<HalaaUserApp> {
  final _storage = HalaaStorage();
  final _auth = SupabaseAuthService();
  HalaaConfig _cfg = HalaaConfig.defaults();
  String? _memberUser;
  String _roomsNotice = '';
  Map<String, dynamic>? _pendingLiveConfig;
  bool _ready = false;
  bool _recovering = false;
  StreamSubscription<AuthState>? _accountEvents;
  final _remoteConfigController = HalaaRemoteConfigController(
    serverBaseUrl: kHalaaCentralServerUrl,
  );
  final _dynamicThemeController = HalaaDynamicThemeController(
    serverBaseUrl: kHalaaCentralServerUrl,
  );
  late final HalaaRealtimeSyncClient _realtimeSyncClient;
  late final HalaaUnifiedAppState _unified;

  @override
  void initState() {
    super.initState();
    _unified = HalaaUnifiedAppState(serverBaseUrl: kHalaaCentralServerUrl, accessToken: _auth.unifiedAccessToken);
    _unified.addListener(_remoteChanged);
    _dynamicThemeController.addListener(_remoteChanged);
    _remoteConfigController.addListener(_remoteChanged);
    if (SupabaseAuthService.isInitialized) {
      _accountEvents = _auth.auth.onAuthStateChange.listen(
        _handleAuthState,
        onError: _handleAuthError,
      );
    }
    // Push: configure callbacks only. Firebase/FCM initialize after sign-in
    // (see _initPushAfterLogin), never before, so guests are not prompted.
    PushNotificationService.shared.configure(
      serverBaseUrl: kHalaaCentralServerUrl,
      accessToken: () async => _auth.currentSession?.accessToken,
      onForegroundMessage: _showPushMessage,
      onNotificationOpened: _showPushMessage,
    );
    _bootstrap();
    _realtimeSyncClient = HalaaRealtimeSyncClient(
      serverBaseUrl: kHalaaCentralServerUrl,
      deviceId: 'halaa-user-${DateTime.now().millisecondsSinceEpoch}',
      configController: _remoteConfigController,
      themeController: _dynamicThemeController,
      unifiedState: _unified,
    );
    _realtimeSyncClient.start();
  }

  void _remoteChanged() { if (mounted) setState(() {}); }

  /// Initializes push after sign-in. No-op for guests / signed-out users;
  /// failures inside the service are silent.
  void _initPushAfterLogin() {
    if (_auth.currentSession == null) return;
    unawaited(PushNotificationService.shared.initialize());
  }

  void _showPushMessage(RemoteMessage message) {
    final notification = message.notification;
    final title = notification?.title?.trim() ?? '';
    final body = notification?.body?.trim() ?? '';
    final text = [title, body].where((part) => part.isNotEmpty).join('\n');
    if (text.isEmpty) return;
    final context = halaaNavigatorKey.currentContext;
    if (context == null) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(text), duration: const Duration(seconds: 5)),
    );
  }
  @override
  void dispose() {
    _unified.removeListener(_remoteChanged);
    _dynamicThemeController.removeListener(_remoteChanged);
    _remoteConfigController.removeListener(_remoteChanged);
    _accountEvents?.cancel();
    _realtimeSyncClient.stop();
    super.dispose();
  }
  Future<void> _handleAuthState(AuthState state) async {
    if (!mounted) return;
switch (state.event) {
case AuthChangeEvent.passwordRecovery:
setState(() {
_recovering = true;
_ready = true;
});
break;
case AuthChangeEvent.signedIn:
case AuthChangeEvent.initialSession:
case AuthChangeEvent.tokenRefreshed:
case AuthChangeEvent.userUpdated:
final hasSession = state.session != null || _auth.currentSession != null;
if (hasSession) {
final name = _auth.displayName ?? state.session?.user.email ?? _memberUser ?? 'Member';
await _storage.setMemberUser(name);
if (!mounted) return;
setState(() {
_memberUser = name;
if (state.event == AuthChangeEvent.signedIn) {
_recovering = false;
}
_ready = true;
});
_syncUnifiedSession();
if (state.event == AuthChangeEvent.signedIn ||
    state.event == AuthChangeEvent.initialSession) {
_initPushAfterLogin();
}
}
break;
case AuthChangeEvent.signedOut:
// Stop push re-registration; server removal already happened in onLogout
// when the token was still valid. Silent if the session is already gone.
unawaited(PushNotificationService.shared.unregister());
await _storage.setMemberUser(null);
if (!mounted) return;
setState(() {
_memberUser = null;
_recovering = false;
_ready = true;
});
break;
default:
break;
}
}

void _handleAuthError(Object error) {
if (!mounted) return;
if (_auth.currentSession == null) {
setState(() {
_memberUser = null;
_ready = true;
});
}
}
  
  void _syncUnifiedSession() {
    _unified.applyLocalSession(displayName: _memberUser, admin: _auth.isCentralAdminSession, guest: _memberUser == 'دخول زائر' || _memberUser == 'وضع الضيف');
  }

  Future<void> _bootstrap() async {
try {
    final storedConfig = await _storage.loadConfig();
    final liveConfig = await _loadCachedLiveConfig();
    final liveEndpoint = _validatedLiveServerEndpoint(liveConfig?['server_endpoint']);
    final c = liveEndpoint == null
        ? storedConfig
        : storedConfig.copyWith(serverEndpoint: liveEndpoint);
    if (c.serverEndpoint != storedConfig.serverEndpoint) {
      await _storage.saveConfig(c);
    }
    await _auth.restoreAdminRoomSession(serverUrl: c.serverEndpoint);
    final saved = await _storage.getMemberUser();
    String? guest;
    if (saved == 'وضع الضيف' || saved == 'دخول زائر') {
      final registry = HalaaUiRegistry.instance;
      await registry.initialize(serverUrl: c.serverEndpoint);
      if (registry.canShowButton('guest_login')) guest = 'دخول زائر';
    }
    final m = _auth.displayName ?? guest;
final session = _auth.currentSession;
var resolvedMember = m;
if (session != null) {
resolvedMember ??= session.user.email ?? 'Member';
await _storage.setMemberUser(resolvedMember);
} else if (_auth.isCentralAdminSession) {
resolvedMember ??= _auth.centralAdminUsername ?? 'ADMIN';
await _storage.setMemberUser(resolvedMember);
} else if (m == null && saved != null) {
await _storage.setMemberUser(null);
}
    if (!mounted) return;
    setState(() {
      _cfg = c;
      _roomsNotice = _roomsNoticeFrom(liveConfig);
      _memberUser = resolvedMember;
      _ready = true;
    });
    _syncUnifiedSession();
    if (session != null) _initPushAfterLogin();
} catch (_) {
if (!mounted) return;
final session = _auth.currentSession;
setState(() {
_memberUser = session != null ? (_auth.displayName ?? session.user.email ?? 'Member') : null;
_ready = true;
});
}
    final pendingConfig = _pendingLiveConfig;
    if (pendingConfig != null && mounted) {
      _pendingLiveConfig = null;
      unawaited(_applyLiveConfig(pendingConfig));
    }
    unawaited(HalaaModuleSyncCoordinator.instance.syncFromServer(serverBaseUrl: kHalaaCentralServerUrl, userId: _auth.currentUserId));
    unawaited(HalaaAnimationEngine.instance.loadPreferences());
    unawaited(HalaaUiRegistry.instance.initialize(serverUrl: _cfg.serverEndpoint));
  }

  Future<void> _updateConfig(HalaaConfig next) async {
    await _storage.saveConfig(next);
    if (!mounted) return;
    setState(() => _cfg = next);
  }

  Future<Map<String, dynamic>?> _loadCachedLiveConfig() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString('halaa_live_config_user_app');
      if (raw == null || raw.isEmpty) return null;
      final decoded = jsonDecode(raw);
      return decoded is Map ? Map<String, dynamic>.from(decoded) : null;
    } catch (_) {
      return null;
    }
  }

  String? _validatedLiveServerEndpoint(Object? raw) {
    if (raw is! String || raw.trim().isEmpty) return null;
    final candidate = Uri.tryParse(raw.trim());
    final expected = Uri.tryParse(kHalaaCentralServerUrl);
    if (candidate == null ||
        expected == null ||
        candidate.scheme != 'https' ||
        candidate.host.toLowerCase() != expected.host.toLowerCase() ||
        candidate.userInfo.isNotEmpty ||
        candidate.query.isNotEmpty ||
        candidate.fragment.isNotEmpty ||
        (candidate.path.isNotEmpty && candidate.path != '/')) {
      return null;
    }
    return raw.trim().replaceAll(RegExp(r'/+$'), '');
  }

  String _roomsNoticeFrom(Map<String, dynamic>? liveConfig) {
    if (liveConfig == null) return '';
    final roomNotice = '${liveConfig['rooms_notice'] ?? ''}'.trim();
    if (roomNotice.isNotEmpty) return roomNotice;
    return '${liveConfig['announcement'] ?? ''}'.trim();
  }

  Future<void> _applyLiveConfig(Map<String, dynamic> liveConfig) async {
    if (!_ready) {
      _pendingLiveConfig = Map<String, dynamic>.from(liveConfig);
      return;
    }

    final endpoint = _validatedLiveServerEndpoint(liveConfig['server_endpoint']);
    final endpointChanged = endpoint != null && endpoint != _cfg.serverEndpoint;
    if (endpointChanged) {
      await _updateConfig(_cfg.copyWith(serverEndpoint: endpoint));
      unawaited(
        HalaaUiRegistry.instance.initialize(
          serverUrl: endpoint,
          accessToken: _auth.currentSession?.accessToken,
        ),
      );
    }

    if (mounted) setState(() => _roomsNotice = _roomsNoticeFrom(liveConfig));
  }

  @override
  Widget build(BuildContext context) {
    final preset = findThemePreset(_cfg.activeTheme);
    final remoteTheme = _dynamicThemeController.current;
    return MaterialApp(
      navigatorKey: halaaNavigatorKey,
      builder: (context, child) => Stack(children: [if (child != null) child, buildHalaaRoomMiniOverlay(halaaNavigatorKey)]),
      debugShowCheckedModeBanner: false,
      scrollBehavior: const _SilentScrollBehavior(),
      title: _unified.appName,
      locale: Locale(_unified.setting<String>('app.defaultLanguage', 'ar')),
      supportedLocales: const [Locale('ar'), Locale('en')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      theme: ThemeData(
        brightness: Brightness.dark,
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: remoteTheme.version > 1 ? remoteTheme.primary : preset.primary,
          brightness: Brightness.dark,
        ),
      ),
      home: AppUpdateGate(
        appKey: 'user_app',
        currentVersion: '3.2.1',
        currentBuild: const int.fromEnvironment('HALAA_BUILD_NUMBER', defaultValue: 188),
        onLiveConfigChanged: _applyLiveConfig,
        child: !_ready
          ? const Scaffold(body: Center(child: CircularProgressIndicator()))
          : _recovering ? _PasswordRecovery(auth: _auth, onDone: () => setState(() => _recovering = false))
          : (_memberUser == null
              ? AppLoginScreen(
                  config: _cfg,
                  authService: _auth,
                  onLoggedIn: (u) async {
                    await _storage.setMemberUser(u);
                    _initPushAfterLogin();
                    unawaited(HalaaUiRegistry.instance.initialize(serverUrl: _cfg.serverEndpoint));
                    if (!mounted) return;
                    setState(() => _memberUser = u); _syncUnifiedSession(); unawaited(_unified.refresh());
                  },
                  onTicketCreated: (t) => _updateConfig(
                    _cfg.copyWith(tickets: [t, ..._cfg.tickets]),
                  ),
                )
              : MemberHomeScreen(
                  voiceRoomsEnabled: _remoteConfigController.isFeatureEnabled('voiceRooms'),
                  authService: _auth,
                  displayName: _memberUser!,
                  config: _cfg,
                  roomsNotice: _roomsNotice,
                  onLogout: () async {
                    await PushNotificationService.shared.unregister();
                    await _auth.signOut();
                    await _storage.setMemberUser(null);
                    if (!mounted) return;
                    setState(() => _memberUser = null); _syncUnifiedSession(); unawaited(_unified.refresh());
                  },
                )),
      ),
    );
  }
}


class _SilentScrollBehavior extends MaterialScrollBehavior {
  const _SilentScrollBehavior();

  @override
  Widget buildOverscrollIndicator(
    BuildContext context,
    Widget child,
    ScrollableDetails details,
  ) {
    return child;
  }

  @override
  ScrollPhysics getScrollPhysics(BuildContext context) {
    return const ClampingScrollPhysics();
  }
}

class _PasswordRecovery extends StatefulWidget {
  const _PasswordRecovery({required this.auth, required this.onDone});
  final SupabaseAuthService auth;
  final VoidCallback onDone;
  @override
  State<_PasswordRecovery> createState() => _PasswordRecoveryState();
}

class _PasswordRecoveryState extends State<_PasswordRecovery> {
  String password = '', message = '';
  bool busy = false;
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const Text('تعيين كلمة مرور جديدة')),
    body: SafeArea(child: ListView(padding: const EdgeInsets.all(24), children: [
      TextField(obscureText: true, autofocus: true, autofillHints: const [AutofillHints.newPassword],
        decoration: const InputDecoration(labelText: 'كلمة المرور الجديدة'), onChanged: (v) => password = v),
      Text(message),
      FilledButton(onPressed: busy ? null : () async {
        setState(() => busy = true);
        try {
          await widget.auth.auth.updateUser(UserAttributes(password: password));
          if (mounted) widget.onDone();
        } catch (_) {
          if (mounted) setState(() { busy = false; message = 'تعذّر حفظ كلمة المرور. تحقّق من صلاحية الرابط وقوة كلمة المرور.'; });
        }
      }, child: const Text('حفظ كلمة المرور')),
    ])));
}
