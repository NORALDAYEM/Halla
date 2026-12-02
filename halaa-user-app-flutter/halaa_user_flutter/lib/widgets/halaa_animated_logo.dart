import 'dart:math' as math;
import 'package:material_ui/material_ui.dart';

class HalaaAnimatedLogo extends StatefulWidget {
  final double height;
  final String assetPath;

  const HalaaAnimatedLogo({
    super.key,
    required this.height,
    this.assetPath = 'assets/images/halaa-clear.webp',
  });

  @override
  State<HalaaAnimatedLogo> createState() => _HalaaAnimatedLogoState();
}

class _HalaaAnimatedLogoState extends State<HalaaAnimatedLogo>
    with TickerProviderStateMixin {
  late final AnimationController _crownCtrl;
  late final AnimationController _particleCtrl;

  static const List<_MicParticle> _particles = [
    _MicParticle(symbol: '♪', isRose: false, phase: 0.00, side: -1.0, spread: 0.42, rise: 0.34, color: Color(0xFF118B97)),
    _MicParticle(symbol: '🌹', isRose: true, phase: 0.12, side: 1.0, spread: 0.38, rise: 0.32, color: Color(0xFFE11D48)),
    _MicParticle(symbol: '♫', isRose: false, phase: 0.24, side: 1.0, spread: 0.46, rise: 0.36, color: Color(0xFF54649F)),
    _MicParticle(symbol: '🌸', isRose: true, phase: 0.36, side: -1.0, spread: 0.40, rise: 0.30, color: Color(0xFFEC4899)),
    _MicParticle(symbol: '♬', isRose: false, phase: 0.48, side: -1.0, spread: 0.48, rise: 0.38, color: Color(0xFFD4A017)),
    _MicParticle(symbol: '🌹', isRose: true, phase: 0.60, side: -1.0, spread: 0.34, rise: 0.35, color: Color(0xFFE11D48)),
    _MicParticle(symbol: '♪', isRose: false, phase: 0.72, side: 1.0, spread: 0.44, rise: 0.33, color: Color(0xFF118B97)),
    _MicParticle(symbol: '🌸', isRose: true, phase: 0.85, side: 1.0, spread: 0.35, rise: 0.37, color: Color(0xFFEC4899)),
  ];

  @override
  void initState() {
    super.initState();
    _crownCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 4200),
    )..repeat();
    _particleCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 3600),
    )..repeat();
  }

  @override
  void dispose() {
    _crownCtrl.dispose();
    _particleCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final h = widget.height;
    return SizedBox(
      height: h,
      width: h,
      child: Stack(
        clipBehavior: Clip.none,
        alignment: Alignment.center,
        children: [
          ClipRect(
            clipper: const _VerticalSliceClipper(topFactor: 0.165, bottomFactor: 1.0),
            child: Image.asset(
              widget.assetPath,
              height: h,
              fit: BoxFit.contain,
            ),
          ), 
          Positioned(top: h * 0.015, left: h * 0.5 - (h * 0.14), child: IgnorePointer(child: AnimatedBuilder(animation: _crownCtrl, builder: (context, _) { final pulse = 0.7 + 0.3 * math.sin(_crownCtrl.value * 2 * math.pi); return SizedBox(width: h * 0.28, height: h * 0.14, child: Stack(alignment: Alignment.center, clipBehavior: Clip.none, children: [Opacity(opacity: pulse.clamp(0.0, 1.0), child: Container(width: h * 0.22, height: h * 0.11, decoration: BoxDecoration(shape: BoxShape.circle, gradient: const RadialGradient(colors: [Color(0x99FFD700), Color(0x00FFD700)]), boxShadow: [BoxShadow(color: const Color(0x99FFD700), blurRadius: h * 0.08, spreadRadius: h * 0.015)]))), Positioned(top: 0, left: h * 0.02, child: Opacity(opacity: (0.45 + 0.55 * pulse).clamp(0.0, 1.0), child: Text('✦', style: TextStyle(fontSize: h * 0.042, color: const Color(0xFFFFD700), shadows: const [Shadow(color: Color(0x99FFD700), blurRadius: 6)])))), Positioned(top: h * 0.01, right: h * 0.02, child: Opacity(opacity: (1.0 - 0.45 * pulse).clamp(0.0, 1.0), child: Text('✦', style: TextStyle(fontSize: h * 0.036, color: const Color(0xFFFFE57F), shadows: const [Shadow(color: Color(0x99FFD700), blurRadius: 6)]))))])); })),),
          
                  AnimatedBuilder(animation: _crownCtrl, builder: (context, child) { final angle = _crownCtrl.value * 2 * math.pi; final sideDepth = math.sin(angle).abs(); final floatY = math.sin(angle * 2) * -1.8; return Stack(clipBehavior: Clip.none, alignment: Alignment.center, children: [Positioned(top: h * 0.015 + floatY, child: IgnorePointer(child: Opacity(opacity: (0.18 + 0.72 * sideDepth).clamp(0.0, 1.0), child: Container(width: h * (0.04 + 0.08 * sideDepth), height: h * 0.135, decoration: BoxDecoration(borderRadius: BorderRadius.circular(h * 0.04), gradient: const LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFFFFF3B0), Color(0xFFFFD700), Color(0xFFD49B00)]), boxShadow: [BoxShadow(color: const Color(0xAAFFD700), blurRadius: h * (0.04 + 0.05 * sideDepth), spreadRadius: h * (0.005 + 0.015 * sideDepth))]))))), Transform(alignment: const Alignment(0, -0.835), transform: Matrix4.identity()..setEntry(3, 2, 0.0028)..translateByDouble(0.0, floatY, 0, 1)..rotateY(angle), child: ShaderMask(blendMode: BlendMode.srcATop, shaderCallback: (bounds) { final sweep = math.sin(angle) * 0.9; return LinearGradient(begin: Alignment(-1.0 + sweep, -0.5), end: Alignment(1.0 + sweep, 0.5), colors: const [Color(0x00FFD700), Color(0x55FFF5C0), Color(0x99FFE066), Color(0x55FFF5C0), Color(0x00FFD700)], stops: const [0.0, 0.35, 0.5, 0.65, 1.0]).createShader(bounds); }, child: child))]); },
            child: ClipRect(
              clipper: const _VerticalSliceClipper(topFactor: 0.0, bottomFactor: 0.165),
              child: Image.asset(
                widget.assetPath,
                height: h,
                fit: BoxFit.contain,
              ),
            ),
          ),
          IgnorePointer(
            child: AnimatedBuilder(
              animation: _particleCtrl,
              builder: (context, _) {
                return Stack(
                  clipBehavior: Clip.none,
                  children: _particles.map((p) {
                    final progress = (_particleCtrl.value + p.phase) % 1.0;
                    final opacity = progress < 0.18
                        ? progress / 0.18
                        : (progress > 0.72 ? (1.0 - progress) / 0.28 : 1.0);
                    final dx = p.side * (h * p.spread * progress) +
                        math.sin(progress * math.pi * 2) * (h * 0.03);
                    final dy = -(h * p.rise * progress);
                    final scale = 0.55 + (progress * 0.55);
                    final rot = math.sin(progress * math.pi * 2) * 0.22;
                    final baseSize = (h * (p.isRose ? 0.085 : 0.095)).clamp(12.0, 22.0);
                    return Positioned(
                      left: (h * 0.5) + dx - (baseSize * 0.5),
                      top: (h * 0.30) + dy - (baseSize * 0.5),
                      child: Opacity(
                        opacity: opacity.clamp(0.0, 1.0),
                        child: Transform.rotate(
                          angle: rot,
                          child: Transform.scale(
                            scale: scale,
                            child: Text(
                              p.symbol,
                              style: TextStyle(
                                fontSize: baseSize,
                                fontWeight: FontWeight.w700,
                                color: p.color,
                                shadows: const [
                                  Shadow(
                                    color: Color.fromRGBO(255, 255, 255, 0.8),
                                    blurRadius: 5,
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    );
                  }).toList(),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

class _VerticalSliceClipper extends CustomClipper<Rect> {
  final double topFactor;
  final double bottomFactor;

  const _VerticalSliceClipper({
    required this.topFactor,
    required this.bottomFactor,
  });

  @override
  Rect getClip(Size size) {
    return Rect.fromLTRB(
      0,
      size.height * topFactor,
      size.width,
      size.height * bottomFactor,
    );
  }

  @override
  bool shouldReclip(covariant _VerticalSliceClipper oldClipper) {
    return oldClipper.topFactor != topFactor ||
        oldClipper.bottomFactor != bottomFactor;
  }
}

class _MicParticle {
  final String symbol;
  final bool isRose;
  final double phase;
  final double side;
  final double spread;
  final double rise;
  final Color color;

  const _MicParticle({
    required this.symbol,
    required this.isRose,
    required this.phase,
    required this.side,
    required this.spread,
    required this.rise,
    required this.color,
  });
}
