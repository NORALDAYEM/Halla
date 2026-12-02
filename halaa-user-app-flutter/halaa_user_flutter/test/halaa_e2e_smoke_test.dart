import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:halaa_user_app/modules/gifts/gifts_module.dart';
import 'package:halaa_user_app/modules/levels/levels_module.dart';
import 'package:halaa_user_app/modules/wallet/wallet_module.dart';

void main() {
  group('Halaa Module Manifests & L10n Regression', () {
    test('WalletModuleManifest exposes stable contract and locales', () {
      expect(WalletModuleManifest.id, 'wallet');
      expect(WalletModuleManifest.version, '1.8.0');
      expect(WalletModuleManifest.l10n.containsKey('ar'), isTrue);
      expect(WalletModuleManifest.l10n['en']?['title'], 'Wallet');
      expect(
        WalletModuleManifest.l10n['en']?['insufficient'],
        'Insufficient balance',
      );
    });

    test('GiftsModuleManifest exposes stable contract and locales', () {
      expect(GiftsModuleManifest.id, 'gift');
      expect(GiftsModuleManifest.version, '3.1.0');
      expect(GiftsModuleManifest.l10n.containsKey('ar'), isTrue);
      expect(GiftsModuleManifest.l10n['en']?['title'], 'Gifts & Store');
      expect(GiftsModuleManifest.l10n['en']?['send'], 'Send Gift');
    });

    test('LevelsModuleManifest exposes stable contract and locales', () {
      expect(LevelsModuleManifest.id, 'level');
      expect(LevelsModuleManifest.version, '1.5.0');
      expect(LevelsModuleManifest.l10n.containsKey('ar'), isTrue);
      expect(LevelsModuleManifest.l10n['en']?['title'], 'Levels & VIP');
      expect(LevelsModuleManifest.l10n['en']?['levelUp'], 'Level Upgraded!');
    });
  });

  group('Halaa Domain State Models Smoke', () {
    test('WalletBalanceState defaults to zero and preserves explicit values', () {
      const defaultState = WalletBalanceState();
      expect(defaultState.gold, 0);
      expect(defaultState.diamond, 0);

      const fundedState = WalletBalanceState(gold: 250, diamond: 40);
      expect(fundedState.gold, 250);
      expect(fundedState.diamond, 40);
    });

    test('GiftCatalogItem preserves gift metadata and positive price', () {
      const rose = GiftCatalogItem(
        giftId: 'rose_glass',
        name: 'Rose Glass',
        price: 10,
      );
      expect(rose.giftId, 'rose_glass');
      expect(rose.name, 'Rose Glass');
      expect(rose.price, greaterThan(0));
    });

    test('UserLevelState defaults to level 1 and tracks progression', () {
      const initial = UserLevelState();
      expect(initial.level, 1);
      expect(initial.xp, 0);
      expect(initial.vipTier, 0);

      const upgraded = UserLevelState(level: 5, xp: 4200, vipTier: 2);
      expect(upgraded.level, 5);
      expect(upgraded.xp, 4200);
      expect(upgraded.vipTier, 2);
    });
  });

  group('Halaa UI Smoke Rendering', () {
    testWidgets('renders RTL module summary shell without exceptions', (
      WidgetTester tester,
    ) async {
      const wallet = WalletBalanceState(gold: 180, diamond: 15);
      const level = UserLevelState(level: 2, xp: 1500, vipTier: 1);
      const gift = GiftCatalogItem(
        giftId: 'rose_glass',
        name: 'Rose Glass',
        price: 10,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: Scaffold(
              body: Column(
                children: [
                  Text(WalletModuleManifest.l10n['en']?['title'] ?? 'Wallet'),
                  Text('GOLD: ${wallet.gold}'),
                  Text('LEVEL: ${level.level}'),
                  Text(gift.name),
                ],
              ),
            ),
          ),
        ),
      );

      expect(find.text('Wallet'), findsOneWidget);
      expect(find.text('GOLD: 180'), findsOneWidget);
      expect(find.text('LEVEL: 2'), findsOneWidget);
      expect(find.text('Rose Glass'), findsOneWidget);
    });
  });
}
