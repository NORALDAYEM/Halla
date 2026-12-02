class WalletModuleManifest {
  static const String id = 'wallet';
  static const String version = '1.8.0';
  static const Map<String, Map<String, String>> l10n = {
    'ar': {'title': 'المحفظة المالية', 'insufficient': 'الرصيد غير كافٍ'},
    'en': {'title': 'Wallet', 'insufficient': 'Insufficient balance'},
  };
}

class WalletBalanceState {
  final int coins;
  final int gold;
  final int diamond;
  const WalletBalanceState({this.coins = 0, this.gold = 0, this.diamond = 0});
}
