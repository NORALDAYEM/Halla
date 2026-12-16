import 'package:material_ui/material_ui.dart';

enum HalaaImageSlot {
  screenBackground,
  roomBackground,
  micBackground,
  micShape,
  roomCard,
  avatar,
  giftOrBadge,
}

class HalaaAdaptiveImage extends StatelessWidget {
  static const String _defaultBackendBaseUrl =
      'https://halla-server.onrender.com';

  final String source;
  final HalaaImageSlot slot;
  final bool? isAsset;
  final double? width;
  final double? height;
  final BorderRadiusGeometry? borderRadius;
  final Widget? fallback;

  const HalaaAdaptiveImage({
    super.key,
    required this.source,
    required this.slot,
    this.isAsset,
    this.width,
    this.height,
    this.borderRadius,
    this.fallback,
  });

  bool get _isNetworkSource {
    final trimmed = source.trim();
    if (trimmed.startsWith('http://') ||
        trimmed.startsWith('https://') ||
        trimmed.startsWith('/api/media/file/')) {
      return true;
    }
    if (isAsset != null) {
      return !isAsset!;
    }
    return !trimmed.startsWith('assets/');
  }

  String get _resolvedSource {
    final trimmed = source.trim();
    if (trimmed.startsWith('/api/media/file/')) {
      return '$_defaultBackendBaseUrl$trimmed';
    }
    return trimmed;
  }

  BoxFit get _fit {
    switch (slot) {
      case HalaaImageSlot.screenBackground:
      case HalaaImageSlot.roomBackground:
      case HalaaImageSlot.roomCard:
      case HalaaImageSlot.micBackground:
      case HalaaImageSlot.avatar:
        return BoxFit.cover;
      case HalaaImageSlot.micShape:
      case HalaaImageSlot.giftOrBadge:
        return BoxFit.contain;
    }
  }

  Alignment get _alignment {
    switch (slot) {
      case HalaaImageSlot.avatar:
        return Alignment.topCenter;
      case HalaaImageSlot.screenBackground:
      case HalaaImageSlot.roomBackground:
      case HalaaImageSlot.roomCard:
      case HalaaImageSlot.micBackground:
      case HalaaImageSlot.micShape:
      case HalaaImageSlot.giftOrBadge:
        return Alignment.center;
    }
  }

  bool get _isCircularSlot =>
      slot == HalaaImageSlot.micBackground || slot == HalaaImageSlot.avatar;

  Widget _buildFallback() {
    return fallback ??
        SizedBox(
          width: width,
          height: height,
        );
  }

  @override
  Widget build(BuildContext context) {
    final resolved = _resolvedSource;
    if (resolved.isEmpty) {
      return _buildFallback();
    }

    Widget imageWidget;
    if (_isNetworkSource) {
      imageWidget = Image.network(
        resolved,
        width: width,
        height: height,
        fit: _fit,
        alignment: _alignment,
        filterQuality: FilterQuality.high,
        isAntiAlias: true,
        gaplessPlayback: true,
        errorBuilder: (context, error, stackTrace) => _buildFallback(),
      );
    } else {
      imageWidget = Image.asset(
        resolved,
        width: width,
        height: height,
        fit: _fit,
        alignment: _alignment,
        filterQuality: FilterQuality.high,
        isAntiAlias: true,
        gaplessPlayback: true,
        errorBuilder: (context, error, stackTrace) => _buildFallback(),
      );
    }

    if (_isCircularSlot) {
      return ClipOval(child: imageWidget);
    }
    if (borderRadius != null) {
      return ClipRRect(
        borderRadius: borderRadius!,
        child: imageWidget,
      );
    }
    return imageWidget;
  }
}
