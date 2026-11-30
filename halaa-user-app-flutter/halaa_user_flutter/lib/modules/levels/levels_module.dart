class LevelsModuleManifest {
  static const String id = 'level';
  static const String version = '1.5.0';
  static const Map<String, Map<String, String>> l10n = {
    'ar': {'title': 'المستويات وVIP', 'levelUp': 'تمت ترقية مستواك!'},
    'en': {'title': 'Levels & VIP', 'levelUp': 'Level Upgraded!'},
  };
}

class UserLevelState {
  final int level;
  final int xp;
  final int vipTier;
  const UserLevelState({this.level = 1, this.xp = 0, this.vipTier = 0});
}
