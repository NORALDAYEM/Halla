import 'dart:convert';
import 'dart:io' show Platform;

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

/// Registers this device for FCM push notifications.
///
/// Requires the Firebase app config files (`google-services.json` on Android,
/// `GoogleService-Info.plist` on iOS). Until they are added, initialization
/// fails quietly and the app keeps working without push.
class PushNotificationService {
  PushNotificationService({required this.serverBaseUrl, required this.accessToken});

  final String serverBaseUrl;
  final Future<String?> Function() accessToken;
  String? _token;

  Future<void> initialize() async {
    try {
      await Firebase.initializeApp();
      final messaging = FirebaseMessaging.instance;
      final settings = await messaging.requestPermission();
      if (settings.authorizationStatus == AuthorizationStatus.denied) return;
      _token = await messaging.getToken();
      if (_token != null) await _register(_token!);
      messaging.onTokenRefresh.listen((token) async {
        _token = token;
        await _register(token);
      });
    } catch (error) {
      debugPrint('Push notifications unavailable: $error');
    }
  }

  String get _platform => kIsWeb ? 'web' : (Platform.isIOS ? 'ios' : 'android');

  Future<void> _register(String token) async {
    final auth = await accessToken();
    if (auth == null || auth.isEmpty) return;
    await http.post(
      Uri.parse('$serverBaseUrl/api/push/devices'),
      headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer $auth'},
      body: jsonEncode({'token': token, 'platform': _platform}),
    );
  }

  Future<void> unregister() async {
    final token = _token;
    final auth = await accessToken();
    if (token == null || auth == null || auth.isEmpty) return;
    await http.delete(
      Uri.parse('$serverBaseUrl/api/push/devices'),
      headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer $auth'},
      body: jsonEncode({'token': token}),
    );
  }
}
