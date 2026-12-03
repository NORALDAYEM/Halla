import 'dart:math' as math;
import 'dart:convert';
import 'dart:ui';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

Color halaaHexColor(String? hex, Color fallback) {
  if (hex == null || hex.isEmpty) return fallback;
  final clean = hex.replaceAll('#', '').trim();
  if (clean.length == 6) {
    final v = int.tryParse('FF$clean', radix: 16);
    if (v != null) return Color(v);
  } else if (clean.length == 8) {
    final v = int.tryParse(clean, radix: 16);
    if (v != null) return Color(v);
  }
  return fallback;
}

class HalaaRoomThemeConfig {
  final String id;
  final String name;
  final String category;
  final int version;
  final int price;
  final int durationDays;
  final String previewUrl;
  final String backgroundUrl;
  final Color bgDark;
  final Color purpleDark;
  final Color purplePrimary;
  final Color purpleGlow;
  final Color pinkGlow;
  final Color gold;
  final Color textPrimary;
  final Color textSecondary;
  final Color speaking;
  final Color muted;
  final double glassOpacity;
  final double sheetOpacity;
  final double blurSigma;
  final double borderRadius;
  final double borderOpacity;

  const HalaaRoomThemeConfig({
    required this.id,
    required this.name,
    required this.category,
    required this.version,
    required this.price,
    required this.durationDays,
    required this.previewUrl,
    required this.backgroundUrl,
    required this.bgDark,
    required this.purpleDark,
    required this.purplePrimary,
    required this.purpleGlow,
    required this.pinkGlow,
    required this.gold,
    required this.textPrimary,
    required this.textSecondary,
    required this.speaking,
    required this.muted,
    required this.glassOpacity,
    required this.sheetOpacity,
    required this.blurSigma,
    required this.borderRadius,
    required this.borderOpacity,
  });

  static const HalaaRoomThemeConfig royalCosmicPurple = HalaaRoomThemeConfig(
    id: 'halaa_royal_cosmic_purple',
    name: 'Royal Cosmic Purple',
    category: 'royal',
    version: 1,
    price: 0,
    durationDays: 0,
    previewUrl: '',
    backgroundUrl: '',
    bgDark: Color(0xFF0B061E),
    purpleDark: Color(0xFF2A0A5E),
    purplePrimary: Color(0xFF4C118C),
    purpleGlow: Color(0xFFAC45FF),
    pinkGlow: Color(0xFFE44CFF),
    gold: Color(0xFFFFD166),
    textPrimary: Color(0xFFFFFFFF),
    textSecondary: Color(0xFFC9B9DE),
    speaking: Color(0xFF28E89C),
    muted: Color(0xFFFF496C),
    glassOpacity: 0.14,
    sheetOpacity: 0.88,
    blurSigma: 18.0,
    borderRadius: 20.0,
    borderOpacity: 0.22,
  );
  
  static const HalaaRoomThemeConfig defaultPurple = HalaaRoomThemeConfig(
    id: 'halaa_default_purple',
    name: 'البنفسجي الزجاجي الافتراضي',
    category: 'free',
    version: 1,
    price: 0,
    durationDays: 0,
    previewUrl: '',
    backgroundUrl: '',
    bgDark: Color(0xFF100820),
    purpleDark: Color(0xFF240B46),
    purplePrimary: Color(0xFF711AC5),
    purpleGlow: Color(0xFFAC45FF),
    pinkGlow: Color(0xFFE44CFF),
    gold: Color(0xFFFFD166),
    textPrimary: Color(0xFFFFFFFF),
    textSecondary: Color(0xFFC9B9DE),
    speaking: Color(0xFF28E89C),
    muted: Color(0xFFFF496C),
    glassOpacity: 0.22,
    sheetOpacity: 0.80,
    blurSigma: 16.0,
    borderRadius: 20.0,
    borderOpacity: 0.30,
  );

  factory HalaaRoomThemeConfig.fromJson(Map<String, dynamic> json) {
    final c = (json['colors'] is Map) ? Map<String, dynamic>.from(json['colors'] as Map) : const <String, dynamic>{};
    final g = (json['glass'] is Map) ? Map<String, dynamic>.from(json['glass'] as Map) : const <String, dynamic>{};
    const d = HalaaRoomThemeConfig.defaultPurple;
    return HalaaRoomThemeConfig(
      id: (json['id'] ?? d.id).toString(),
      name: (json['name'] ?? d.name).toString(),
      category: (json['category'] ?? d.category).toString(),
      version: int.tryParse('${json['version'] ?? 1}') ?? 1,
      price: int.tryParse('${json['price'] ?? 0}') ?? 0,
      durationDays: int.tryParse('${json['durationDays'] ?? 0}') ?? 0,
      previewUrl: (json['previewUrl'] ?? '').toString(),
      backgroundUrl: (json['backgroundUrl'] ?? '').toString(),
      bgDark: halaaHexColor(c['bgDark']?.toString(), d.bgDark),
      purpleDark: halaaHexColor(c['purpleDark']?.toString(), d.purpleDark),
      purplePrimary: halaaHexColor(c['purplePrimary']?.toString(), d.purplePrimary),
      purpleGlow: halaaHexColor(c['purpleGlow']?.toString(), d.purpleGlow),
      pinkGlow: halaaHexColor(c['pinkGlow']?.toString(), d.pinkGlow),
      gold: halaaHexColor(c['gold']?.toString(), d.gold),
      textPrimary: halaaHexColor(c['textPrimary']?.toString(), d.textPrimary),
      textSecondary: halaaHexColor(c['textSecondary']?.toString(), d.textSecondary),
      speaking: halaaHexColor(c['speaking']?.toString(), d.speaking),
      muted: halaaHexColor(c['muted']?.toString(), d.muted),
      glassOpacity: (double.tryParse('${g['opacity'] ?? d.glassOpacity}') ?? d.glassOpacity).clamp(0.10, 0.65),
      sheetOpacity: (double.tryParse('${g['sheetOpacity'] ?? d.sheetOpacity}') ?? d.sheetOpacity).clamp(0.55, 0.94),
      blurSigma: (double.tryParse('${g['blurSigma'] ?? d.blurSigma}') ?? d.blurSigma).clamp(4.0, 26.0),
      borderRadius: (double.tryParse('${g['borderRadius'] ?? d.borderRadius}') ?? d.borderRadius).clamp(16.0, 24.0),
      borderOpacity: (double.tryParse('${g['borderOpacity'] ?? d.borderOpacity}') ?? d.borderOpacity).clamp(0.12, 0.60),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'category': category,
    'version': version,
    'price': price,
    'durationDays': durationDays,
    'previewUrl': previewUrl,
    'backgroundUrl': backgroundUrl,
    'colors': {
      'bgDark': '#${bgDark.toARGB32().toRadixString(16).substring(2)}',
      'purpleDark': '#${purpleDark.toARGB32().toRadixString(16).substring(2)}',
      'purplePrimary': '#${purplePrimary.toARGB32().toRadixString(16).substring(2)}',
      'purpleGlow': '#${purpleGlow.toARGB32().toRadixString(16).substring(2)}',
      'pinkGlow': '#${pinkGlow.toARGB32().toRadixString(16).substring(2)}',
      'gold': '#${gold.toARGB32().toRadixString(16).substring(2)}',
      'textPrimary': '#${textPrimary.toARGB32().toRadixString(16).substring(2)}',
      'textSecondary': '#${textSecondary.toARGB32().toRadixString(16).substring(2)}',
      'speaking': '#${speaking.toARGB32().toRadixString(16).substring(2)}',
      'muted': '#${muted.toARGB32().toRadixString(16).substring(2)}',
    },
    'glass': {
      'opacity': glassOpacity,
      'sheetOpacity': sheetOpacity,
      'blurSigma': blurSigma,
      'borderRadius': borderRadius,
      'borderOpacity': borderOpacity,
    },
  };

  LinearGradient get backgroundGradient => LinearGradient(
    begin: Alignment.topCenter,
    end: Alignment.bottomCenter,
    colors: [bgDark, purpleDark, bgDark],
  );

  LinearGradient get accentGradient => LinearGradient(
    begin: Alignment.centerRight,
    end: Alignment.centerLeft,
    colors: [purplePrimary, purpleGlow, pinkGlow],
  );
}

class HalaaDynamicButtonConfig {
  final String id;
  final String label;
  final String icon;
  final String actionKey;
  final String position;
  final int order;
  final Color color;
  final bool visible;
  final String requiredRole;
  final String sheetTitle;

  const HalaaDynamicButtonConfig({
    required this.id,
    required this.label,
    required this.icon,
    required this.actionKey,
    required this.position,
    required this.order,
    required this.color,
    required this.visible,
    required this.requiredRole,
    required this.sheetTitle,
  });

  factory HalaaDynamicButtonConfig.fromJson(Map<String, dynamic> json) {
    return HalaaDynamicButtonConfig(
      id: (json['id'] ?? '').toString(),
      label: (json['label'] ?? '').toString(),
      icon: (json['icon'] ?? 'widgets').toString(),
      actionKey: (json['actionKey'] ?? '').toString(),
      position: (json['position'] ?? 'more_grid').toString(),
      order: int.tryParse('${json['order'] ?? 0}') ?? 0,
      color: halaaHexColor(json['color']?.toString(), const Color(0xFFAC45FF)),
      visible: json['visible'] != false,
      requiredRole: (json['requiredRole'] ?? 'all').toString(),
      sheetTitle: (json['sheetTitle'] ?? json['label'] ?? '').toString(),
    );
  }

  IconData get iconData {
    switch (icon) {
      case 'sports_esports': return Icons.sports_esports_rounded;
      case 'music_note': return Icons.music_note_rounded;
      case 'bolt': return Icons.bolt_rounded;
      case 'task_alt': return Icons.task_alt_rounded;
      case 'storefront': return Icons.storefront_rounded;
      case 'backpack': return Icons.backpack_rounded;
      case 'palette': return Icons.palette_rounded;
      case 'filter_frames': return Icons.filter_frames_rounded;
      case 'directions_car': return Icons.directions_car_rounded;
      case 'poll': return Icons.poll_rounded;
      case 'celebration': return Icons.celebration_rounded;
      case 'people': return Icons.people_rounded;
      case 'workspace_premium': return Icons.workspace_premium_rounded;
      case 'settings': return Icons.settings_rounded;
      default: return Icons.auto_awesome_rounded;
    }
  }
}

class HalaaRoomThemeCache {
  static const _themePrefix = 'halaa_room_theme_v1_';

  static Future<void> saveTheme(String roomId, HalaaRoomThemeConfig theme) async {
    try {
      final sp = await SharedPreferences.getInstance();
      await sp.setString('$_themePrefix$roomId', jsonEncode(theme.toJson()));
    } catch (_) {}
  }

  static Future<HalaaRoomThemeConfig> loadTheme(String roomId) async {
    try {
      final sp = await SharedPreferences.getInstance();
      final raw = sp.getString('$_themePrefix$roomId');
      if (raw != null && raw.isNotEmpty) {
        return HalaaRoomThemeConfig.fromJson(jsonDecode(raw) as Map<String, dynamic>);
      }
    } catch (_) {}
    return HalaaRoomThemeConfig.defaultPurple;
  }
}

class HalaaGlassBox extends StatelessWidget {
  final HalaaRoomThemeConfig theme;
  final Widget child;
  final EdgeInsetsGeometry? padding;
  final double? borderRadius;
  final double? opacity;
  final bool enableBlur;
  final Color? borderColor;

  const HalaaGlassBox({
    super.key,
    required this.theme,
    required this.child,
    this.padding,
    this.borderRadius,
    this.opacity,
    this.enableBlur = true,
    this.borderColor,
  });

  @override
  Widget build(BuildContext context) {
    final radius = borderRadius ?? theme.borderRadius;
    final op = opacity ?? theme.glassOpacity;
    final box = Container(
      padding: padding,
      decoration: BoxDecoration(
        color: theme.purpleDark.withAlpha((op * 255).round()),
        borderRadius: BorderRadius.circular(radius),
        border: Border.all(
          color: (borderColor ?? theme.purpleGlow).withAlpha((theme.borderOpacity * 255).round()),
          width: 1.0,
        ),
      ),
      child: child,
    );
    if (!enableBlur) return ClipRRect(borderRadius: BorderRadius.circular(radius), child: box);
    return ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: theme.blurSigma * 0.55, sigmaY: theme.blurSigma * 0.55),
        child: box,
      ),
    );
  }
}

class HalaaGlassSheetGuard {
  static bool _isOpen = false;

  static Future<T?> show<T>({
    required BuildContext context,
    required HalaaRoomThemeConfig theme,
    required String title,
    required WidgetBuilder builder,
    double? maxHeightFactor,
    bool lowQualityMode = false,
  }) async {
    if (_isOpen) return null;
    _isOpen = true;
    try {
      return await showModalBottomSheet<T>(
        context: context,
        isScrollControlled: true,
        isDismissible: true,
        enableDrag: true,
        backgroundColor: Colors.transparent,
        barrierColor: Colors.black.withAlpha(110),
        builder: (ctx) {
          final maxH = MediaQuery.of(ctx).size.height * (maxHeightFactor ?? 0.88);
          final radius = theme.borderRadius;
          final sheetOpacity = theme.sheetOpacity.clamp(0.42, 0.80).toDouble();
          final inner = Container(
            constraints: BoxConstraints(maxHeight: maxH),
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [
                  theme.purpleDark.withAlpha((sheetOpacity * 255).round()),
                  theme.bgDark.withAlpha(((sheetOpacity + 0.08).clamp(0.0, 0.88) * 255).round()),
                ],
              ),
              borderRadius: BorderRadius.vertical(top: Radius.circular(radius)),
              border: Border(
                top: BorderSide(color: theme.purpleGlow.withAlpha((theme.borderOpacity * 255).round()), width: 1.2),
                left: BorderSide(color: theme.purpleGlow.withAlpha(45), width: 0.8),
                right: BorderSide(color: theme.purpleGlow.withAlpha(45), width: 0.8),
              ),
            ),
            child: SafeArea(
              top: false,
              child: Directionality(
                textDirection: TextDirection.rtl,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const SizedBox(height: 8),
                    Container(
                      width: 42,
                      height: 4,
                      decoration: BoxDecoration(
                        color: theme.textSecondary.withAlpha(110),
                        borderRadius: BorderRadius.circular(4),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              title,
                              style: TextStyle(color: theme.textPrimary, fontSize: 16, fontWeight: FontWeight.w700),
                            ),
                          ),
                          InkWell(
                            onTap: () => Navigator.of(ctx).pop(),
                            borderRadius: BorderRadius.circular(20),
                            child: Container(
                              width: 34,
                              height: 34,
                              decoration: BoxDecoration(
                                color: theme.textPrimary.withAlpha(24),
                                shape: BoxShape.circle,
                              ),
                              child: Icon(Icons.close_rounded, color: theme.textPrimary, size: 19),
                            ),
                          ),
                        ],
                      ),
                    ),
                    Divider(height: 1, color: theme.purpleGlow.withAlpha(45)),
                    Flexible(child: builder(ctx)),
                  ],
                ),
              ),
            ),
          );

          final padBottom = MediaQuery.of(ctx).viewInsets.bottom;
          return Padding(
            padding: EdgeInsets.only(bottom: padBottom),
            child: ClipRRect(
              borderRadius: BorderRadius.vertical(top: Radius.circular(radius)),
              child: lowQualityMode
                  ? inner
                  : BackdropFilter(
                      filter: ImageFilter.blur(sigmaX: theme.blurSigma, sigmaY: theme.blurSigma),
                      child: inner,
                    ),
            ),
          );
        },
      );
    } finally {
      _isOpen = false;
    }
  }
}

class HalaaCosmicSpaceBackground extends StatefulWidget {
  final Widget? child;
  final int starCount;
  final int shootingStarCount;
  final bool animate;
  final List<Color> gradientColors;

  const HalaaCosmicSpaceBackground({
    super.key,
    this.child,
    this.starCount = 48,
    this.shootingStarCount = 2,
    this.animate = true,
    this.gradientColors = const [
      Color(0xFF0B061E),
      Color(0xFF2A0A5E),
      Color(0xFF4C118C),
    ],
  });

  @override
  State<HalaaCosmicSpaceBackground> createState() =>
      _HalaaCosmicSpaceBackgroundState();
}

class _HalaaCosmicSpaceBackgroundState extends State<HalaaCosmicSpaceBackground>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;
  late final List<_CosmicStar> _stars;
  late final List<_CosmicMeteor> _meteors;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 14),
    );
    if (widget.animate) {
      _controller.repeat();
    }
    final rnd = math.Random(42);
    _stars = List.generate(widget.starCount, (i) {
      return _CosmicStar(
        x: rnd.nextDouble(),
        y: rnd.nextDouble(),
        radius: 0.7 + rnd.nextDouble() * 1.5,
        phase: rnd.nextDouble() * math.pi * 2,
        speed: 1.0 + rnd.nextDouble() * 2.0,
      );
    });
    _meteors = List.generate(widget.shootingStarCount, (i) {
      return _CosmicMeteor(
        startX: 0.25 + rnd.nextDouble() * 0.65,
        startY: 0.05 + rnd.nextDouble() * 0.35,
        delay: i / math.max(1, widget.shootingStarCount),
        length: 65.0 + rnd.nextDouble() * 45.0,
      );
    });
  }

  @override
  void didUpdateWidget(covariant HalaaCosmicSpaceBackground oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.animate != oldWidget.animate) {
      if (widget.animate) {
        _controller.repeat();
      } else {
        _controller.stop();
      }
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: [
        RepaintBoundary(
          child: AnimatedBuilder(
            animation: _controller,
            builder: (context, _) {
              return CustomPaint(
                painter: _HalaaCosmicPainter(
                  progress: _controller.value,
                  stars: _stars,
                  meteors: _meteors,
                  gradientColors: widget.gradientColors,
                ),
                size: Size.infinite,
              );
            },
          ),
        ),
        if (widget.child != null) widget.child!,
      ],
    );
  }
}

class _CosmicStar {
  final double x;
  final double y;
  final double radius;
  final double phase;
  final double speed;

  const _CosmicStar({
    required this.x,
    required this.y,
    required this.radius,
    required this.phase,
    required this.speed,
  });
}

class _CosmicMeteor {
  final double startX;
  final double startY;
  final double delay;
  final double length;

  const _CosmicMeteor({
    required this.startX,
    required this.startY,
    required this.delay,
    required this.length,
  });
}

class _HalaaCosmicPainter extends CustomPainter {
  final double progress;
  final List<_CosmicStar> stars;
  final List<_CosmicMeteor> meteors;
  final List<Color> gradientColors;

  const _HalaaCosmicPainter({
    required this.progress,
    required this.stars,
    required this.meteors,
    required this.gradientColors,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final bgPaint = Paint()
      ..shader = LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: gradientColors,
      ).createShader(rect);
    canvas.drawRect(rect, bgPaint);

    final nebulaPaint = Paint()
      ..shader = RadialGradient(
        center: const Alignment(0.0, -0.35),
        radius: 0.85,
        colors: [
          const Color(0xFFAC45FF).withAlpha(42),
          const Color(0xFF4C118C).withAlpha(16),
          Colors.transparent,
        ],
      ).createShader(rect);
    canvas.drawRect(rect, nebulaPaint);

    final starPaint = Paint()..style = PaintingStyle.fill;
    for (final s in stars) {
      final twinkle = 0.45 +
          0.55 *
              ((math.sin(progress * math.pi * 2 * s.speed + s.phase) + 1.0) *
                  0.5);
      starPaint.color = Colors.white.withAlpha((twinkle * 210).round());
      canvas.drawCircle(
        Offset(s.x * size.width, s.y * size.height),
        s.radius,
        starPaint,
      );
    }

    for (final m in meteors) {
      final localT = (progress + m.delay) % 1.0;
      if (localT < 0.22) {
        final t = localT / 0.22;
        final opacity = math.sin(t * math.pi).clamp(0.0, 1.0);
        final headX = m.startX * size.width - t * 180.0;
        final headY = m.startY * size.height + t * 130.0;
        final tailX = headX + m.length * 0.8;
        final tailY = headY - m.length * 0.58;
        final meteorPaint = Paint()
          ..strokeWidth = 1.6
          ..strokeCap = StrokeCap.round
          ..shader = LinearGradient(
            colors: [
              Colors.white.withAlpha((opacity * 230).round()),
              const Color(0xFFE44CFF).withAlpha((opacity * 90).round()),
              Colors.transparent,
            ],
          ).createShader(Rect.fromPoints(
            Offset(headX, headY),
            Offset(tailX, tailY),
          ));
        canvas.drawLine(Offset(headX, headY), Offset(tailX, tailY), meteorPaint);
      }
    }
  }

  @override
  bool shouldRepaint(covariant _HalaaCosmicPainter oldDelegate) {
    return oldDelegate.progress != progress ||
        oldDelegate.gradientColors != gradientColors;
  }
}
