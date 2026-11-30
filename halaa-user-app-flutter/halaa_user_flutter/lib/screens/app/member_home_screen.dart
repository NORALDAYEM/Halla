import 'dart:ui';
import '../rooms/halaa_live_room_screen.dart';
import '../../services/supabase_auth_service.dart';
import 'package:flutter/material.dart';
import '../../core/ui_registry/halaa_ui_registry.dart';
import '../../models/halaa_models.dart';
import '../../theme/halaa_themes.dart';
import '../../widgets/welcome_gallery_bg.dart';
import '../../widgets/halaa_rooms_showcase_tab.dart';
import '../../widgets/halaa_games_showcase_tab.dart';
import '../../widgets/halaa_profile_page.dart';
import 'halaa_moments_chat_screens.dart';
import 'halaa_gifts_levels_screens.dart';

/// Post-login member screen (`hala-web/member.html`) unified with the exact
/// same `.welcome-gallery` rotating background and 4 real-photo game cards.
class MemberHomeScreen extends StatefulWidget {
  final SupabaseAuthService authService;
  final bool voiceRoomsEnabled;
  final String displayName;
  final HalaaConfig config;
  final VoidCallback onLogout;

  const MemberHomeScreen({
    super.key,
    required this.authService,
    this.voiceRoomsEnabled = true,
    required this.displayName,
    required this.config,
    required this.onLogout,
  });

  @override
  State<MemberHomeScreen> createState() => _MemberHomeScreenState();
}

class _MemberHomeScreenState extends State<MemberHomeScreen> {
  int _tab = 0; // 0: الغرف, 1: اللحظات, 2: الدردشة, 3: الألعاب, 4: أنا
  final HalaaUiRegistry _uiRegistry = HalaaUiRegistry.instance;

  @override
  void initState() {
    super.initState();
    _uiRegistry.initialize(serverUrl: widget.config.serverEndpoint);
  }

  @override
  Widget build(BuildContext context) {
    final t = HalaaThemeNotifier.of(context);
    return Scaffold(
      body: WelcomeGalleryBg(
        child: SafeArea(
          child: AnimatedBuilder(
            animation: _uiRegistry,
            builder: (context, _) {
              return Column(
                children: [
                  _topBar(t),
                  if (_uiRegistry.hasSystemMessage) _systemNoticeBanner(),
                  Expanded(
                    child: IndexedStack(
                      index: _tab,
                      children: [
                        _roomsTab(t),
                        _momentsTab(t),
                        _chatTab(t),
                        const HalaaGamesShowcaseTab(),
                        HalaaProfilePage(
                          displayName: widget.displayName,
                          onLogout: widget.onLogout,
                          onReplayWelcome: () => Navigator.of(context).pop(),
                        ),
                      ],
                    ),
                  ),
                  _bottomNav(t),
                ],
              );
            },
          ),
        ),
      ),
    );
  }

  Widget _systemNoticeBanner() {
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 2, 16, 8),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: const Color(0xFF0F7682).withOpacity(0.88),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFF5BD20).withOpacity(0.6)),
      ),
      child: Row(
        children: [
          const Icon(Icons.campaign_rounded, color: Color(0xFFF5BD20), size: 20),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              _uiRegistry.systemMessage,
              style: const TextStyle(color: Colors.white, fontSize: 13),
            ),
          ),
        ],
      ),
    );
  }

  Widget _topBar(HalaaThemePreset t) {
    final showLevelsBtn =
        _uiRegistry.isFeatureEnabled('levels_vip') && _uiRegistry.canShowButton('levels_button');
    final showGiftsBtn =
        (_uiRegistry.isFeatureEnabled('gifts_store') || _uiRegistry.isFeatureEnabled('wallet')) &&
            _uiRegistry.canShowButton('gifts_button');

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
      child: Row(
        children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: Colors.white.withOpacity(0.16),
              border: Border.all(color: Colors.white.withOpacity(0.3)),
            ),
            child: ClipOval(
              child: Image.asset('assets/images/halaa_logo.png', fit: BoxFit.cover),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'مرحباً، ${widget.displayName}',
                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 15),
                ),
                const Text(
                  'مجتمع هلا الصوتي — جميع المميزات متصلة',
                  style: TextStyle(color: Colors.white70, fontSize: 11),
                ),
              ],
            ),
          ),
          if (showLevelsBtn)
            IconButton(
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => HalaaLevelsBadgesScreen(registry: _uiRegistry),
                  ),
                );
              },
              tooltip: 'المستويات والشارات',
              icon: const Icon(Icons.emoji_events_outlined, color: Color(0xFFF5BD20)),
            ),
          if (showGiftsBtn)
            IconButton(
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => HalaaGiftsWalletScreen(registry: _uiRegistry),
                  ),
                );
              },
              tooltip: 'الهدايا والمحفظة',
              icon: const Icon(Icons.card_giftcard_outlined, color: Colors.white),
            ),
        ],
      ),
    );
  }

  Widget _roomsTab(HalaaThemePreset t) {
    if (!widget.voiceRoomsEnabled) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text(
            'الغرف الصوتية متوقفة حالياً من الإدارة',
            style: TextStyle(color: Colors.white, fontSize: 16),
            textAlign: TextAlign.center,
          ),
        ),
      );
    }

    return HalaaRoomsShowcaseTab(
      onJoinRoom: (room) {
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => HalaaLiveRoomScreen(
              roomId: room.id,
              roomTitle: room.title,
              userName: widget.displayName,
              serverUrl: widget.config.serverEndpoint,
            ),
          ),
        );
      },
    );
  }

  Widget _momentsTab(HalaaThemePreset t) {
    if (!_uiRegistry.isFeatureEnabled('moments')) {
      return const Center(
        child: Text(
          'قسم اللحظات متوقف حالياً من الإدارة',
          style: TextStyle(color: Colors.white70, fontSize: 15),
        ),
      );
    }
    return HalaaMomentsTab(
      registry: _uiRegistry,
      displayName: widget.displayName,
    );
  }

  Widget _chatTab(HalaaThemePreset t) {
    if (!_uiRegistry.isFeatureEnabled('live_chat')) {
      return const Center(
        child: Text(
          'المحادثات المباشرة متوقفة حالياً من الإدارة',
          style: TextStyle(color: Colors.white70, fontSize: 15),
        ),
      );
    }
    return HalaaDirectChatTab(
      registry: _uiRegistry,
      displayName: widget.displayName,
    );
  }

  Widget _bottomNav(HalaaThemePreset t) {
    final items = const [
      (Icons.mic_rounded, 'الغرف'),
      (Icons.auto_awesome, 'اللحظات'),
      (Icons.chat_bubble_outline_rounded, 'الدردشة'),
      (Icons.sports_esports_rounded, 'الألعاب'),
      (Icons.person_outline_rounded, 'أنا'),
    ];
    return ClipRRect(
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 8),
          decoration: BoxDecoration(
            color: Colors.black.withOpacity(0.28),
            border: Border(top: BorderSide(color: Colors.white.withOpacity(0.12))),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceAround,
            children: List.generate(items.length, (i) {
              final active = _tab == i;
              return InkWell(
                onTap: () => setState(() => _tab = i),
                borderRadius: BorderRadius.circular(14),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(items[i].$1, color: active ? const Color(0xFFF5BD20) : Colors.white70, size: 22),
                      const SizedBox(height: 2),
                      Text(
                        items[i].$2,
                        style: TextStyle(
                          color: active ? const Color(0xFFF5BD20) : Colors.white70,
                          fontSize: 11,
                          fontWeight: active ? FontWeight.w800 : FontWeight.w500,
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }),
          ),
        ),
      ),
    );
  }
}

import '../../models/halaa_models.dart';
import '../../theme/halaa_themes.dart';
import '../../widgets/welcome_gallery_bg.dart';
import '../../widgets/halaa_rooms_showcase_tab.dart';
import '../../widgets/halaa_games_showcase_tab.dart';
import '../../widgets/halaa_profile_page.dart';

/// Post-login member screen (`halla-web/member.html`) unified with the exact
/// same `.welcome-gallery` rotating background and 4 real-photo game cards.
class MemberHomeScreen extends StatefulWidget {
  final SupabaseAuthService authService;
  final bool voiceRoomsEnabled;
  final String displayName;
  final HalaaConfig config;
  final VoidCallback onLogout;

  const MemberHomeScreen({
    super.key,
    required this.authService,
    this.voiceRoomsEnabled = true,
    required this.displayName,
    required this.config,
    required this.onLogout,
  });

  @override
  State<MemberHomeScreen> createState() => _MemberHomeScreenState();
}

class _MemberHomeScreenState extends State<MemberHomeScreen> {
  int _navIndex = 1; // الألعاب default

  @override
  Widget build(BuildContext context) {
    final theme = findThemePreset(widget.config.activeTheme);

    return Scaffold(
      body: WelcomeGalleryBackground(
        images: widget.config.bgImages,
        rotationSeconds: widget.config.rotationSeconds,
        child: SafeArea(
          child: Column(
            children: [
              // Top bar matching member.html header
              Padding(
                padding:
                    const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(18),
                  child: BackdropFilter(
                    filter: ImageFilter.blur(sigmaX: 10, sigmaY: 10),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: const Color.fromRGBO(10, 30, 38, 0.62),
                        borderRadius: BorderRadius.circular(18),
                        border: Border.all(
                          color: const Color.fromRGBO(255, 255, 255, 0.28),
                        ),
                      ),
                      child: Row(
                        children: [
                          Image.asset(
                            'assets/images/halaa-clear.webp',
                            width: 34,
                            height: 34,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  widget.displayName,
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontWeight: FontWeight.w800,
                                    fontSize: 14.5,
                                  ),
                                ),
                                const Text(
                                  'هلاا | الألعاب والغرف',
                                  style: TextStyle(
                                    color: Color(0xFF99F6E4),
                                    fontSize: 11.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          IconButton(
                            tooltip: 'الجوائز',
                            onPressed: () {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text('🏆 قائمة الجوائز والمهام اليومية'),
                                ),
                              );
                            },
                            icon: const Text('🏆', style: TextStyle(fontSize: 18)),
                          ),
                          IconButton(
                            tooltip: 'الهدايا',
                            onPressed: () {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text('🎁 متجر الهدايا والعملات'),
                                ),
                              );
                            },
                            icon: const Text('🎁', style: TextStyle(fontSize: 18)),
                          ),
                          
                          IconButton(
                            tooltip: 'خروج',
                            onPressed: widget.onLogout,
                            icon: const Icon(
                              Icons.logout_rounded,
                              color: Color(0xFFFCA5A5),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
              Expanded(
                child: IndexedStack(
                  index: _navIndex,
                  children: [
                    _roomsTab(),
                    _gamesTab(),
                    _momentsTab(),
                    _chatTab(),
                    _profileTab(theme),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
      bottomNavigationBar: NavigationBar(
        backgroundColor: const Color.fromRGBO(7, 27, 33, 0.94),
        indicatorColor: const Color.fromRGBO(20, 184, 166, 0.30),
        selectedIndex: _navIndex,
        onDestinationSelected: (i) => setState(() => _navIndex = i),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.graphic_eq_rounded),
            label: 'الغرف',
          ),
          NavigationDestination(
            icon: Icon(Icons.sports_esports_rounded),
            label: 'الألعاب',
          ),
          NavigationDestination(
            icon: Icon(Icons.auto_awesome_rounded),
            label: 'اللحظات',
          ),
          NavigationDestination(
            icon: Icon(Icons.chat_bubble_outline_rounded),
            label: 'الدردشة',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline_rounded),
            label: 'حسابي',
          ),
        ],
      ),
    );
  }

  void _openRoom(String id, String title) {
    if (!widget.voiceRoomsEnabled) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('الغرف متوقفة مؤقتاً للصيانة')),
      );
      return;
    }
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => HalaaLiveRoomScreen(
      roomId: id, title: title, serverEndpoint: widget.config.serverEndpoint,
      accessToken: widget.authService.accessToken,
      onSignIn: widget.authService.auth.currentSession == null ? widget.onLogout : null,
    )));
  }

  Widget _gamesTab() => HalaaGamesShowcaseTab(
    openRoom: _openRoom,
    showRooms: () => setState(() => _navIndex = 0),
  );

  Widget _roomsTab() {
    if (!widget.voiceRoomsEnabled) return const Center(child: Text('الغرف متوقفة مؤقتاً للصيانة'));
    return HalaaRoomsShowcaseTab(serverEndpoint: widget.config.serverEndpoint, openRoom: _openRoom);
  }

  Widget _momentsTab() {
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: const Color.fromRGBO(10, 30, 38, 0.72),
            borderRadius: BorderRadius.circular(20),
          ),
          child: const ListTile(
            leading: CircleAvatar(child: Icon(Icons.auto_awesome)),
            title: Text('اللحظات والقصص', style: TextStyle(color: Colors.white)),
            subtitle: Text(
              'شارك صورك ولحظاتك مع أصدقائك في هلاا.',
              style: TextStyle(color: Color(0xFF99F6E4)),
            ),
          ),
        ),
      ],
    );
  }

  Widget _chatTab() {
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: const Color.fromRGBO(10, 30, 38, 0.72),
            borderRadius: BorderRadius.circular(20),
          ),
          child: const ListTile(
            leading: CircleAvatar(child: Icon(Icons.chat_bubble_outline)),
            title: Text('فريق هلاا', style: TextStyle(color: Colors.white)),
            subtitle: Text(
              'مرحباً بك في تطبيق هلاا بلغة Flutter!',
              style: TextStyle(color: Color(0xFF99F6E4)),
            ),
          ),
        ),
      ],
    );
  }

  Widget _profileTab(HalaaThemePreset theme) {
    return HalaaProfilePage(
      displayName: widget.displayName,
      onLogout: widget.onLogout,
    );
  }
}
