import 'package:material_ui/material_ui.dart';
import 'halaa_room_theme_engine.dart';

enum HalaaSeatState {
  empty,
  occupied,
  speaking,
  muted,
  reserved,
  locked,
}

class HalaaSeatModel {
  final int index;
  final HalaaSeatState state;
  final String? userName;
  final String? avatarUrl;
  final bool isHost;
  final int level;

  const HalaaSeatModel({
    required this.index,
    this.state = HalaaSeatState.empty,
    this.userName,
    this.avatarUrl,
    this.isHost = false,
    this.level = 0,
  });

  HalaaSeatModel copyWith({
    int? index,
    HalaaSeatState? state,
    String? userName,
    String? avatarUrl,
    bool? isHost,
    int? level,
  }) {
    return HalaaSeatModel(
      index: index ?? this.index,
      state: state ?? this.state,
      userName: userName ?? this.userName,
      avatarUrl: avatarUrl ?? this.avatarUrl,
      isHost: isHost ?? this.isHost,
      level: level ?? this.level,
    );
  }
}

class HalaaRoomSeatsGrid extends StatefulWidget {
  final List<HalaaSeatModel> seats;
  final int seatCount;
  final ValueChanged<HalaaSeatModel>? onSeatTap;
  final HalaaRoomThemeConfig theme;
  final bool rtl;
  final double seatSize;

  const HalaaRoomSeatsGrid({
    super.key,
    this.seats = const [],
    this.seatCount = 5,
    this.onSeatTap,
    this.theme = HalaaRoomThemeConfig.royalCosmicPurple,
    this.rtl = true,
    this.seatSize = 58.0,
  });

  @override
  State<HalaaRoomSeatsGrid> createState() => _HalaaRoomSeatsGridState();
}

class _HalaaRoomSeatsGridState extends State<HalaaRoomSeatsGrid>
    with SingleTickerProviderStateMixin {
  late final AnimationController _pulseController;

  @override
  void initState() {
    super.initState();
    _pulseController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1200),
    )..repeat(reverse: true);
  }

  @override
  void dispose() {
    _pulseController.dispose();
    super.dispose();
  }

  List<HalaaSeatModel> _resolvedSeats() {
    final targetCount = widget.seatCount > 0 ? widget.seatCount : 5;
    final byIndex = <int, HalaaSeatModel>{
      for (final s in widget.seats) s.index: s,
    };
    return List<HalaaSeatModel>.generate(targetCount, (i) {
      final seatNumber = i + 1;
      return byIndex[seatNumber] ??
          (i < widget.seats.length && widget.seats[i].index == seatNumber
              ? widget.seats[i]
              : HalaaSeatModel(index: seatNumber));
    });
  }

  int _columnsForCount(int count) {
    if (count <= 5) return count;
    if (count == 8) return 4;
    if (count == 9) return 3;
    if (count == 10) return 5;
    if (count == 12) return 4;
    if (count == 16) return 4;
    return count <= 10 ? 5 : 4;
  }

  @override
  Widget build(BuildContext context) {
    final resolved = _resolvedSeats();
    final cols = _columnsForCount(resolved.length);
    final rows = <List<HalaaSeatModel>>[];
    for (var i = 0; i < resolved.length; i += cols) {
      final end = (i + cols).clamp(0, resolved.length);
      rows.add(resolved.sublist(i, end));
    }

    return Directionality(
      textDirection: widget.rtl ? TextDirection.rtl : TextDirection.ltr,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var r = 0; r < rows.length; r++) ...[
            if (r > 0) const SizedBox(height: 14),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final seat in rows[r])
                  Expanded(
                    child: Center(
                      child: _HalaaSeatItem(
                        seat: seat,
                        size: widget.seatSize,
                        theme: widget.theme,
                        pulseAnimation: _pulseController,
                        onTap: widget.onSeatTap == null
                            ? null
                            : () => widget.onSeatTap!(seat),
                      ),
                    ),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class _HalaaSeatItem extends StatelessWidget {
  final HalaaSeatModel seat;
  final double size;
  final HalaaRoomThemeConfig theme;
  final Animation<double> pulseAnimation;
  final VoidCallback? onTap;

  const _HalaaSeatItem({
    required this.seat,
    required this.size,
    required this.theme,
    required this.pulseAnimation,
    this.onTap,
  });

  Color _ringColor() {
    switch (seat.state) {
      case HalaaSeatState.speaking:
        return theme.speaking;
      case HalaaSeatState.reserved:
        return const Color(0xFFFFB300);
      case HalaaSeatState.muted:
        return theme.muted;
      case HalaaSeatState.locked:
        return Colors.white.withAlpha(90);
      case HalaaSeatState.occupied:
        return theme.purpleGlow;
      case HalaaSeatState.empty:
        return theme.purpleGlow.withAlpha(140);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ringColor = _ringColor();
    final isSpeaking = seat.state == HalaaSeatState.speaking;
    final hasUser = seat.state == HalaaSeatState.occupied ||
        seat.state == HalaaSeatState.speaking ||
        seat.state == HalaaSeatState.muted;

    final label = hasUser && (seat.userName?.trim().isNotEmpty ?? false)
        ? seat.userName!.trim()
        : seat.state == HalaaSeatState.locked
            ? 'مغلق'
            : seat.state == HalaaSeatState.reserved
                ? 'محجوز'
                : '${seat.index}';

    final stateLabel = switch (seat.state) {
      HalaaSeatState.speaking => 'يتحدث الآن',
      HalaaSeatState.muted => 'مكتوم',
      HalaaSeatState.occupied => 'مشغول',
      HalaaSeatState.reserved => 'محجوز',
      HalaaSeatState.locked => 'مغلق',
      HalaaSeatState.empty => 'فارغ، اضغط للصعود',
    };
    return Semantics(
      button: onTap != null,
      enabled: onTap != null,
      label: 'مقعد ${seat.index}${seat.isHost ? '، المضيف' : ''}، $label، $stateLabel',
      child: GestureDetector(
      onTap: onTap,
      behavior: HitTestBehavior.opaque,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          AnimatedBuilder(
            animation: pulseAnimation,
            builder: (context, child) {
              final pulse = isSpeaking ? pulseAnimation.value : 0.0;
              final glowSpread = isSpeaking ? 2.5 + pulse * 5.0 : 0.0;
              final glowAlpha = isSpeaking ? (110 + (pulse * 110)).round() : 70;
              return Container(
                width: size + 8,
                height: size + 8,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  boxShadow: [
                    BoxShadow(
                      color: ringColor.withAlpha(glowAlpha),
                      blurRadius: isSpeaking ? 14 + pulse * 8 : 8,
                      spreadRadius: glowSpread,
                    ),
                    BoxShadow(
                      color: Colors.black.withAlpha(120),
                      offset: const Offset(0, 4),
                      blurRadius: 8,
                    ),
                  ],
                ),
                child: child,
              );
            },
            child: Stack(
              clipBehavior: Clip.none,
              alignment: Alignment.center,
              children: [
                // 3D circular frame
                Container(
                  width: size,
                  height: size,
                  padding: const EdgeInsets.all(2.5),
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: LinearGradient(
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                      colors: [
                        ringColor,
                        ringColor.withAlpha(110),
                        theme.purpleDark,
                      ],
                    ),
                  ),
                  child: Container(
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      gradient: RadialGradient(
                        center: const Alignment(-0.25, -0.35),
                        radius: 0.95,
                        colors: [
                          theme.purplePrimary.withAlpha(220),
                          theme.purpleDark.withAlpha(245),
                          theme.bgDark,
                        ],
                      ),
                      border: Border.all(
                        color: Colors.white.withAlpha(45),
                        width: 0.8,
                      ),
                    ),
                    child: ClipOval(
                      child: _buildSeatCenter(hasUser),
                    ),
                  ),
                ),

                // Seat index or host badge
                Positioned(
                  top: -3,
                  right: -3,
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 5,
                      vertical: 1.5,
                    ),
                    decoration: BoxDecoration(
                      color: seat.isHost ? theme.gold : theme.bgDark.withAlpha(220),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(
                        color: seat.isHost
                            ? Colors.white.withAlpha(180)
                            : ringColor.withAlpha(160),
                        width: 0.9,
                      ),
                    ),
                    child: Text(
                      seat.isHost ? 'VIP' : '${seat.index}',
                      style: TextStyle(
                        color: seat.isHost ? theme.bgDark : Colors.white,
                        fontSize: 9.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ),

                // Muted badge
                if (seat.state == HalaaSeatState.muted)
                  Positioned(
                    bottom: -2,
                    left: -2,
                    child: Container(
                      width: 20,
                      height: 20,
                      decoration: BoxDecoration(
                        color: theme.muted,
                        shape: BoxShape.circle,
                        border: Border.all(color: theme.bgDark, width: 1.5),
                      ),
                      child: const Icon(
                        Icons.mic_off_rounded,
                        color: Colors.white,
                        size: 11,
                      ),
                    ),
                  ),

                // Level badge when occupied/speaking
                if (hasUser && seat.level > 0)
                  Positioned(
                    bottom: -3,
                    right: -2,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 5,
                        vertical: 1,
                      ),
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          colors: [theme.purpleGlow, theme.pinkGlow],
                        ),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: theme.bgDark, width: 1),
                      ),
                      child: Text(
                        'Lv.${seat.level}',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 8.5,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 5),
          SizedBox(
            width: size + 12,
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              textAlign: TextAlign.center,
              style: TextStyle(
                color: hasUser ? theme.textPrimary : theme.textSecondary,
                fontSize: 11,
                fontWeight: hasUser ? FontWeight.w600 : FontWeight.w500,
              ),
            ),
          ),
        ],
      ),
    ),
    );
  }

  Widget _buildSeatCenter(bool hasUser) {
    if (hasUser && (seat.avatarUrl?.trim().isNotEmpty ?? false)) {
      return Image.network(
        seat.avatarUrl!.trim(),
        fit: BoxFit.cover,
        errorBuilder: (_, __, ___) => _fallbackAvatar(),
      );
    }
    if (hasUser) {
      return _fallbackAvatar();
    }
    switch (seat.state) {
      case HalaaSeatState.locked:
        return Icon(
          Icons.lock_rounded,
          color: Colors.white.withAlpha(190),
          size: size * 0.38,
        );
      case HalaaSeatState.reserved:
        return Icon(
          Icons.star_rounded,
          color: const Color(0xFFFFB300),
          size: size * 0.42,
        );
      case HalaaSeatState.empty:
      case HalaaSeatState.occupied:
      case HalaaSeatState.speaking:
      case HalaaSeatState.muted:
        return Icon(
          Icons.mic_none_rounded,
          color: Colors.white.withAlpha(220),
          size: size * 0.42,
        );
    }
  }

  Widget _fallbackAvatar() {
    final initial = (seat.userName?.trim().isNotEmpty ?? false)
        ? seat.userName!.trim().characters.first.toUpperCase()
        : '${seat.index}';
    return Center(
      child: Text(
        initial,
        style: TextStyle(
          color: theme.textPrimary,
          fontSize: size * 0.34,
          fontWeight: FontWeight.bold,
        ),
      ),
    );
  }
}
