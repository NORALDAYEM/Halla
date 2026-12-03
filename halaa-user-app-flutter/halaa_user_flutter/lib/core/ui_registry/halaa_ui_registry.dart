import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../models/halaa_models.dart';
import '../../modules/gifts/gifts_module.dart';
import '../../modules/levels/levels_module.dart';
import '../../modules/wallet/wallet_module.dart';
import '../../services/halaa_unified_api_service.dart';
import '../config/remote_feature_flags_service.dart';

class HalaaUiRegistry extends ChangeNotifier {
  HalaaUiRegistry._internal({String? serverUrl, String? accessToken})
      : _serverUrl = (serverUrl != null && serverUrl.trim().isNotEmpty)
            ? serverUrl.trim()
            : HalaaConfig.defaults().serverEndpoint,
        _api = HalaaUnifiedApiService(
          serverUrl: serverUrl,
          accessToken: accessToken,
        );

  static final HalaaUiRegistry instance = HalaaUiRegistry._internal();

  factory HalaaUiRegistry({String? serverUrl, String? accessToken}) {
    instance.configure(serverUrl: serverUrl, accessToken: accessToken);
    return instance;
  }

  String _serverUrl;
  HalaaUnifiedApiService _api;

  bool _isLoading = false;
  String? _error;
  bool _initialized = false;

  final Map<String, bool> _features = <String, bool>{
    'moments': true,
    'live_chat': true,
    'gifts_store': true,
    'wallet': true,
    'levels_vip': true,
    'badges': true,
    'gift_animations': true,
    'vehicle_entries': true,
  };

  final Map<String, bool> _buttonPermissions = <String, bool>{
    'gifts_button': true,
    'levels_button': true,
    'wallet_button': true,
    'create_moment': true,
    'send_chat': true,
    'transfer_gold': true,
    'google_auth': true,
    'facebook_auth': true,
    'guest_login': true,
  };

  String _systemMessage = '';
  bool _systemMessageEnabled = false;
  String _systemMessageLevel = 'info';

  WalletBalanceState _walletBalance = const WalletBalanceState();
  UserLevelState _levelState = const UserLevelState();
  List<Map<String, dynamic>> _badges = <Map<String, dynamic>>[];

  final GiftsModuleManifest giftsManifest = GiftsModuleManifest();
  final LevelsModuleManifest levelsManifest = LevelsModuleManifest();
  final WalletModuleManifest walletManifest = WalletModuleManifest();

  bool get isLoading => _isLoading;
  String? get error => _error;
  bool get initialized => _initialized;
  String get serverUrl => _serverUrl;
  HalaaUnifiedApiService get api => _api;

  Map<String, bool> get features => Map<String, bool>.unmodifiable(_features);
  Map<String, bool> get buttonPermissions =>
      Map<String, bool>.unmodifiable(_buttonPermissions);

  String get systemMessage => _systemMessage;
  bool get hasSystemMessage =>
      _systemMessageEnabled && _systemMessage.trim().isNotEmpty;
  String get systemMessageLevel => _systemMessageLevel;

  WalletBalanceState get walletBalance => _walletBalance;
  UserLevelState get levelState => _levelState;
  List<Map<String, dynamic>> get badges =>
      List<Map<String, dynamic>>.unmodifiable(_badges);

  String? get currentAccessToken {
    try {
      return Supabase.instance.client.auth.currentSession?.accessToken;
    } catch (_) {
      return null;
    }
  }

  String? get currentUserId {
    try {
      return Supabase.instance.client.auth.currentUser?.id;
    } catch (_) {
      return null;
    }
  }

  void configure({String? serverUrl, String? accessToken}) {
    final normalized = (serverUrl != null && serverUrl.trim().isNotEmpty)
        ? serverUrl.trim().replaceAll(RegExp(r'/+$'), '')
        : _serverUrl.replaceAll(RegExp(r'/+$'), '');
    if (normalized != _serverUrl || accessToken != null) {
      _serverUrl = normalized;
      _api = HalaaUnifiedApiService(
        serverUrl: _serverUrl,
        accessToken: accessToken ?? currentAccessToken,
      );
      RemoteFeatureFlagsService.instance.configure(_serverUrl);
    }
  }

  bool isFeatureEnabled(String featureKey) {
    final uiEnabled = _features[featureKey] ?? true;
    final flagEnabled = RemoteFeatureFlagsService.instance
        .isEnabled(featureKey, defaultValue: true);
    return uiEnabled && flagEnabled;
  }

  bool canShowButton(String buttonKey) {
    final uiAllowed = _buttonPermissions[buttonKey] ?? true;
    final flagAllowed = RemoteFeatureFlagsService.instance
        .isEnabled(buttonKey, defaultValue: true);
    return uiAllowed && flagAllowed;
  }

  Future<void> initialize({String? serverUrl, String? accessToken}) async {
    configure(serverUrl: serverUrl, accessToken: accessToken);
    RemoteFeatureFlagsService.instance.configure(_serverUrl);
    String? userId;
    try {
      userId = Supabase.instance.client.auth.currentUser?.id;
    } catch (_) {
      userId = null;
    }
    await Future.wait(<Future<dynamic>>[
      fetchUiManifest(),
      RemoteFeatureFlagsService.instance.refresh(userId: userId),
      refreshUserProgress(),
    ]);
    _initialized = true;
    notifyListeners();
  }

  Future<void> fetchUiManifest() async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final token = currentAccessToken;
      final uri = Uri.parse('$_serverUrl/api/v1/ui/manifest');
      final response = await http
          .get(
            uri,
            headers: <String, String>{
              'Content-Type': 'application/json',
              if (token != null && token.isNotEmpty)
                'Authorization': 'Bearer $token',
            },
          )
          .timeout(const Duration(seconds: 12));

      if (response.statusCode >= 200 && response.statusCode < 300) {
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic>) {
          _applyManifest(decoded);
        }
      }
    } catch (e) {
      _error = e.toString();
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  void _applyManifest(Map<String, dynamic> raw) {
    final nestedManifest = raw['manifest'];
    final nestedData = raw['data'];
    final data = nestedManifest is Map<String, dynamic>
        ? nestedManifest
        : nestedData is Map<String, dynamic>
            ? nestedData
            : raw;

    final rawFeatures = data['features'] ?? data['modules'] ?? data['flags'];
    if (rawFeatures is Map) {
      rawFeatures.forEach((dynamic k, dynamic v) {
        final key = k.toString();
        if (v is bool) {
          _features[key] = v;
        } else if (v is Map && v['enabled'] is bool) {
          _features[key] = v['enabled'] as bool;
        }
      });
    }

    final rawButtons = data['buttons'];
    if (rawButtons is Map) {
      rawButtons.forEach((dynamic k, dynamic v) {
        final key = k.toString();
        if (v is bool) {
          _buttonPermissions[key] = v;
        }
      });
    }

    final rawPermissions = data['permissions'];
    if (rawPermissions is Map) {
      const permissionButtons = <String, String>{
        'canPostMoment': 'create_moment',
        'canLikeMoment': 'like_moment',
        'canSendChatMessage': 'send_chat',
        'canSendGift': 'gifts_button',
        'canTransferWallet': 'transfer_gold',
      };
      for (final entry in permissionButtons.entries) {
        final value = rawPermissions[entry.key];
        if (value is bool) _buttonPermissions[entry.value] = value;
      }
      rawPermissions.forEach((dynamic k, dynamic v) {
        final key = k.toString();
        if (_buttonPermissions.containsKey(key) && v is bool) {
          _buttonPermissions[key] = v;
        }
      });
    }

    final rawNotice = data['system_message'] ??
        data['systemMessage'] ??
        data['announcement'] ??
        data['systemMessages'];
    if (rawNotice is Map) {
      _systemMessage =
          (rawNotice['message'] ?? rawNotice['text'] ?? '').toString();
      _systemMessageEnabled = rawNotice['enabled'] == true ||
          (_systemMessage.trim().isNotEmpty && rawNotice['enabled'] != false);
      _systemMessageLevel =
          (rawNotice['level'] ?? rawNotice['type'] ?? 'info').toString();
    } else if (rawNotice is String && rawNotice.trim().isNotEmpty) {
      _systemMessage = rawNotice.trim();
      _systemMessageEnabled = true;
    } else if (rawNotice is List) {
      final active = rawNotice
          .whereType<Map>()
          .where((notice) => notice['active'] != false)
          .toList();
      _systemMessage = active
          .map((notice) => (notice['text'] ?? notice['message'] ?? '').toString().trim())
          .where((message) => message.isNotEmpty)
          .join('\n');
      _systemMessageEnabled = _systemMessage.isNotEmpty;
      _systemMessageLevel = active.isEmpty
          ? 'info'
          : (active.first['level'] ?? active.first['type'] ?? 'info').toString();
    }
  }

  Future<void> refreshUserProgress() async {
    final token = currentAccessToken;
    if (token == null || token.isEmpty) return;

    _api.setAccessToken(token);
    await Future.wait(<Future<void>>[
      refreshWalletBalance(authToken: token),
      refreshLevelState(authToken: token),
      refreshBadges(authToken: token),
    ]);
  }

  Future<void> refreshWalletBalance({String? authToken}) async {
    try {
      final res = await _api.getWalletBalance(
        authToken: authToken ?? currentAccessToken,
      );
      final data = (res['data'] is Map<String, dynamic>)
          ? res['data'] as Map<String, dynamic>
          : res;
      final wallet = data['wallet'];
      if (wallet is! Map || wallet['currency'] != 'COINS') return;
      _walletBalance = WalletBalanceState(
        coins: _asInt(wallet['balance']), diamond: _asInt(wallet['diamonds']), gold: _walletBalance.gold,
      );
      notifyListeners();
    } catch (_) {}
  }

  Future<void> refreshLevelState({String? authToken}) async {
    try {
      final res = await _api.getLevelProgress(
        authToken: authToken ?? currentAccessToken,
      );
      final data = (res['data'] is Map<String, dynamic>)
          ? res['data'] as Map<String, dynamic>
          : res;
      final progress = data['progress'];
      if (progress is! Map) return;
      final level = _asInt(progress['level'] ?? data['currentLevel'], fallback: 1);
      final xp = _asInt(progress['xp'] ?? data['currentXp']);
      final vipTier = _asInt(progress['vipTier'] ?? data['vip_tier'], fallback: _levelState.vipTier);
      _levelState = UserLevelState(level: level, xp: xp, vipTier: vipTier);
      notifyListeners();
    } catch (_) {}
  }

  Future<void> refreshBadges({String? authToken}) async {
    try {
      final res =
          await _api.getMyBadges(authToken: authToken ?? currentAccessToken);
      final list = res['badges'] ?? res['data'] ?? res['items'];
      if (list is List) {
        _badges = list
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        notifyListeners();
      }
    } catch (_) {}
  }

  void applyGiftReceipt(Map<String, dynamic> receipt) {
    if (receipt['status'] != 'sent') return;
    final wallet = receipt['wallet'];
    if (wallet is Map && wallet['currency'] == 'COINS') {
      _walletBalance = WalletBalanceState(coins: _asInt(wallet['balance']),
          diamond: _asInt(wallet['diamonds'], fallback: _walletBalance.diamond), gold: _walletBalance.gold);
    }
    final progress = receipt['levelProgress'];
    if (progress is Map) {
      _levelState = UserLevelState(level: _asInt(progress['level'], fallback: _levelState.level),
          xp: _asInt(progress['xp'], fallback: _levelState.xp), vipTier: _levelState.vipTier);
    }
    notifyListeners();
  }

  void updateWalletBalance({int? gold, int? diamond}) {
    _walletBalance = WalletBalanceState(
      coins: _walletBalance.coins,
      gold: gold ?? _walletBalance.gold,
      diamond: diamond ?? _walletBalance.diamond,
    );
    notifyListeners();
  }

  int _asInt(dynamic value, {int fallback = 0}) {
    if (value is int) return value;
    if (value is num) return value.toInt();
    return int.tryParse(value?.toString() ?? '') ?? fallback;
  }
}
