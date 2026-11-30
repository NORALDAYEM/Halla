import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import '../../modules/wallet/wallet_module.dart';
import '../../modules/gifts/gifts_module.dart';
import '../../modules/levels/levels_module.dart';

class HalaaModuleSyncCoordinator extends ChangeNotifier {
  HalaaModuleSyncCoordinator._();
  static final HalaaModuleSyncCoordinator instance = HalaaModuleSyncCoordinator._();

  WalletBalanceState wallet = const WalletBalanceState();
  UserLevelState levelState = const UserLevelState();
  List<GiftCatalogItem> gifts = const [];
  Map<String, bool> featureFlags = const {};
  bool syncedOnce = false;

  bool isFeatureEnabled(String key, {bool defaultValue = false}) =>
      featureFlags[key] ?? defaultValue;

  Future<bool> syncFromServer({
    required String serverBaseUrl,
    String? userId,
    String appVersion = '3.2.0',
  }) async {
    try {
      final uri = Uri.parse('$serverBaseUrl/api/v1/app/modules-bootstrap').replace(
        queryParameters: {
          if (userId != null && userId.isNotEmpty) 'userId': userId,
          'appVersion': appVersion,
        },
      );
      final response = await http.get(uri).timeout(const Duration(seconds: 6));
      if (response.statusCode != 200) return false;
      final body = jsonDecode(response.body) as Map<String, dynamic>;

      final rawFlags = (body['flags'] as Map<String, dynamic>?) ?? {};
      final nextFlags = <String, bool>{};
      for (final e in rawFlags.entries) {
        if (e.value is Map<String, dynamic>) {
          nextFlags[e.key] = (e.value as Map<String, dynamic>)['active'] == true;
        }
      }
      featureFlags = nextFlags;

      final rawGifts = (body['gifts'] as List<dynamic>?) ?? const [];
      gifts = rawGifts.whereType<Map<String, dynamic>>().map((g) {
        return GiftCatalogItem(
          giftId: g['giftId']?.toString() ?? '',
          name: g['name']?.toString() ?? '',
          price: (g['price'] as num?)?.toInt() ?? 0,
        );
      }).toList();

      if (body['wallet'] is Map<String, dynamic>) {
        final w = body['wallet'] as Map<String, dynamic>;
        wallet = WalletBalanceState(
          gold: (w['GOLD'] as num?)?.toInt() ?? 0,
          diamond: (w['DIAMOND'] as num?)?.toInt() ?? 0,
        );
      }

      if (body['levelProfile'] is Map<String, dynamic>) {
        final l = body['levelProfile'] as Map<String, dynamic>;
        levelState = UserLevelState(
          level: (l['level'] as num?)?.toInt() ?? 1,
          xp: (l['xp'] as num?)?.toInt() ?? 0,
          vipTier: (l['vipTier'] as num?)?.toInt() ?? 0,
        );
      }

      syncedOnce = true;
      notifyListeners();
      return true;
    } catch (_) {
      return false;
    }
  }
}
