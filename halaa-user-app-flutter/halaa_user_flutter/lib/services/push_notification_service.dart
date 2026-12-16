import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform;

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

/// Background/terminated message handler.
///
/// Must be a top-level function so it can run in its own isolate. It only
/// makes sure Firebase is initialized; notification messages are displayed by
/// the system (Android) / APNs (iOS) without further Dart work. Data-only
/// messages are intentionally not acted on here.
@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  try {
    await Firebase.initializeApp();
  } catch (_) {
    // No Firebase config on this build: stay silent, never crash the isolate.
  }
  debugPrint('Push background message: ${message.messageId}');
}

/// Registers this device for FCM push notifications with the Halaa server.
///
/// Wiring contract (see docs/DEPLOYMENT.md, "Push notifications"):
/// - [configure] only stores callbacks; it does not touch Firebase.
/// - [initialize] is called after sign-in (never before), requests the
///   notification permission (Android 13+ `POST_NOTIFICATIONS`, iOS alert),
///   installs foreground/background handlers and registers the FCM token via
///   `POST /api/push/devices` using the current Supabase access token.
/// - Token refreshes are re-registered automatically while signed in.
/// - [unregister] removes the token via `DELETE /api/push/devices` and must
///   be called before sign-out / account deletion, while the access token
///   is still valid.
/// - Every failure (missing Firebase config files, denied permission, no
///   network, unconfigured server) is silent: the app keeps working.
///
/// Actually delivering a push additionally requires the external server
/// secret `FCM_SERVICE_ACCOUNT_JSON` and, for iOS, an APNs key uploaded to
/// Firebase. Neither is bundled with the app.
class PushNotificationService {
  PushNotificationService({required this.serverBaseUrl, required this.accessToken});

  /// Shared instance configured by the app entry point so screens (logout,
  /// account deletion) can unregister without threading the service through.
  static final PushNotificationService shared = PushNotificationService(
    serverBaseUrl: '',
    accessToken: () async => null,
  );

  String serverBaseUrl;
  Future<String?> Function() accessToken;

  /// Called for messages received while the app is in the foreground, where
  /// the system does not show a banner on Android. The UI decides how to
  /// present it (e.g. a SnackBar).
  void Function(RemoteMessage message)? onForegroundMessage;

  /// Called when the user taps a notification that opened/resumed the app.
  void Function(RemoteMessage message)? onNotificationOpened;

  String? _token;
  bool _active = false;
  bool _handlersInstalled = false;
  Future<void>? _initializing;
  StreamSubscription<String>? _tokenRefreshSub;
  StreamSubscription<RemoteMessage>? _foregroundSub;
  StreamSubscription<RemoteMessage>? _openedSub;

  /// Stores configuration without initializing Firebase or prompting.
  void configure({
    required String serverBaseUrl,
    required Future<String?> Function() accessToken,
    void Function(RemoteMessage message)? onForegroundMessage,
    void Function(RemoteMessage message)? onNotificationOpened,
  }) {
    this.serverBaseUrl = serverBaseUrl.replaceAll(RegExp(r'/+$'), '');
    this.accessToken = accessToken;
    this.onForegroundMessage = onForegroundMessage;
    this.onNotificationOpened = onNotificationOpened;
  }

  bool get isActive => _active;

  /// Initializes Firebase + FCM and registers the device token.
  ///
  /// Call only after sign-in. Safe to call repeatedly (e.g. on every
  /// signed-in auth event): handlers are installed once and the current
  /// token is simply re-registered.
  Future<void> initialize() {
    _active = true;
    return _initializing ??= _initialize().whenComplete(() => _initializing = null);
  }

  Future<void> _initialize() async {
    try {
      await Firebase.initializeApp();
      final messaging = FirebaseMessaging.instance;

      if (!_handlersInstalled) {
        _handlersInstalled = true;
        FirebaseMessaging.onBackgroundMessage(firebaseMessagingBackgroundHandler);
        _foregroundSub = FirebaseMessaging.onMessage.listen((message) {
          debugPrint('Push foreground message: ${message.messageId}');
          onForegroundMessage?.call(message);
        });
        _openedSub = FirebaseMessaging.onMessageOpenedApp.listen((message) {
          onNotificationOpened?.call(message);
        });
        _tokenRefreshSub = messaging.onTokenRefresh.listen((token) async {
          _token = token;
          if (_active) await _register(token);
        });
        // iOS: let the system present foreground notifications too.
        await messaging.setForegroundNotificationPresentationOptions(
          alert: true,
          badge: true,
          sound: true,
        );
        final initial = await messaging.getInitialMessage();
        if (initial != null) onNotificationOpened?.call(initial);
      }

      // Android 13+ runtime permission (POST_NOTIFICATIONS) and iOS alert
      // permission. On denial we stop here to respect the user's choice.
      final settings = await messaging.requestPermission();
      if (settings.authorizationStatus == AuthorizationStatus.denied) {
        debugPrint('Push permission denied');
        return;
      }

      final token = await messaging.getToken();
      if (token != null && token.isNotEmpty) {
        _token = token;
        if (_active) await _register(token);
      }
    } catch (error) {
      // Missing google-services.json / GoogleService-Info.plist, no Play
      // services, APNs not configured, etc. Push stays off, app unaffected.
      debugPrint('Push notifications unavailable: $error');
    }
  }

  String get _platform => kIsWeb ? 'web' : (Platform.isIOS ? 'ios' : 'android');

  Future<void> _register(String token) async {
    try {
      final auth = await accessToken();
      if (auth == null || auth.isEmpty || serverBaseUrl.isEmpty) return;
      await http
          .post(
            Uri.parse('$serverBaseUrl/api/push/devices'),
            headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer $auth'},
            body: jsonEncode({'token': token, 'platform': _platform}),
          )
          .timeout(const Duration(seconds: 10));
    } catch (error) {
      debugPrint('Push token registration failed: $error');
    }
  }

  /// Removes this device token from the server. Call before sign-out or
  /// account deletion, while [accessToken] still returns a valid token.
  /// Silent on any failure; the server also drops `push_devices` rows on
  /// account deletion.
  Future<void> unregister() async {
    _active = false;
    try {
      var token = _token;
      if (token == null) {
        try {
          token = await FirebaseMessaging.instance.getToken();
        } catch (_) {
          token = null;
        }
      }
      final auth = await accessToken();
      if (token == null || auth == null || auth.isEmpty || serverBaseUrl.isEmpty) return;
      await http
          .delete(
            Uri.parse('$serverBaseUrl/api/push/devices'),
            headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer $auth'},
            body: jsonEncode({'token': token}),
          )
          .timeout(const Duration(seconds: 10));
    } catch (error) {
      debugPrint('Push token unregistration failed: $error');
    } finally {
      _token = null;
    }
  }

  /// Cancels stream subscriptions. Not used by the shared instance (it lives
  /// for the app lifetime); present for completeness/testing.
  Future<void> dispose() async {
    await _tokenRefreshSub?.cancel();
    await _foregroundSub?.cancel();
    await _openedSub?.cancel();
    _handlersInstalled = false;
  }
}
