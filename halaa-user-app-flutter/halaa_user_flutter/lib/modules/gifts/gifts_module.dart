class GiftsModuleManifest {
  static const String id = 'gift';
  static const String version = '3.1.0';
  static const Map<String, Map<String, String>> l10n = {
    'ar': {'title': 'الهدايا والمتجر', 'send': 'إرسال هدية'},
    'en': {'title': 'Gifts & Store', 'send': 'Send Gift'},
  };
}

class GiftCatalogItem {
  final String giftId;
  final String name;
  final int price;
  const GiftCatalogItem({required this.giftId, required this.name, required this.price});
}
