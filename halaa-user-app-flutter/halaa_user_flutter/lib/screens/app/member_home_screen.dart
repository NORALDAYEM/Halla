import 'dart:ui';
import '../rooms/halaa_live_room_screen.dart';
import '../../services/supabase_auth_service.dart';
import 'package:material_ui/material_ui.dart';

import '../../models/halaa_models.dart';
import '../../theme/halaa_themes.dart';
import '../../widgets/welcome_gallery_bg.dart';
import '../../widgets/halaa_rooms_showcase_tab.dart';
import '../../widgets/halaa_games_showcase_tab.dart';
import '../../widgets/halaa_profile_page.dart';
import 'account_security_screen.dart';
import 'halaa_moments_chat_screens.dart';
import 'halaa_gifts_levels_screens.dart';

enum _MemberUserOption { profile, accountSecurity, gifts, rewards, logout }

/// Post-login member screen (`halla-web/member.html`) unified with the exact
/// same `.welcome-gallery` rotating background and 4 real-photo game cards.
class MemberHomeScreen extends StatefulWidget {
  final SupabaseAuthService authService;
  final bool voiceRoomsEnabled;
  final String displayName;
  final HalaaConfig config;
  final String roomsNotice;
  final VoidCallback onLogout;

  const MemberHomeScreen({
    super.key,
    required this.authService,
    this.voiceRoomsEnabled = true,
    required this.displayName,
    required this.config,
    this.roomsNotice = '',
    required this.onLogout,
  });

  @override
  State<MemberHomeScreen> createState() => _MemberHomeScreenState();
}

class _MemberHomeScreenState extends State<MemberHomeScreen> {
  int _navIndex = 0; // ابدأ بالغرف الصوتية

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
                          _profileMenuButton(),
                          const SizedBox(width: 8),
                          Image.asset(
                            'assets/images/halaa-clear.webp',
                            width: 32,
                            height: 32,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  widget.displayName,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontWeight: FontWeight.w800,
                                    fontSize: 14,
                                  ),
                                ),
                                const Text(
                                  'هلاا | الألعاب والغرف',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: Color(0xFF99F6E4),
                                    fontSize: 11,
                                  ),
                                ),
                              ],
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
      accessToken: widget.authService.isSignedIn ? widget.authService.accessToken : null,
      onSignIn: widget.authService.isSignedIn ? null : widget.onLogout,
    )));
  }

  Widget _gamesTab() => HalaaGamesShowcaseTab(
    openRoom: _openRoom,
    showRooms: () => setState(() => _navIndex = 0),
  );

  Widget _roomsTab() {
    final rooms = widget.voiceRoomsEnabled
        ? HalaaRoomsShowcaseTab(
            serverEndpoint: widget.config.serverEndpoint,
            openRoom: _openRoom,
            accessToken: widget.authService.isSignedIn ? widget.authService.accessToken : null,
          )
        : const Center(child: Text('الغرف متوقفة مؤقتاً للصيانة'));
    final notice = widget.roomsNotice.trim();
    if (notice.isEmpty) return rooms;
    return Column(
      children: [
        Container(
          width: double.infinity,
          margin: const EdgeInsets.fromLTRB(14, 2, 14, 8),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(
            color: const Color.fromRGBO(13, 36, 54, 0.78),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: const Color(0x557DD3FC)),
          ),
          child: Row(
            children: [
              const Icon(Icons.campaign_rounded, color: Color(0xFF7DD3FC), size: 19),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  notice,
                  style: const TextStyle(color: Colors.white, height: 1.35),
                ),
              ),
            ],
          ),
        ),
        Expanded(child: rooms),
      ],
    );
  }

  String? get _profileImageUrl {
    final metadata = widget.authService.currentUser?.userMetadata;
    for (final key in const ['avatar_url', 'picture', 'profile_image']) {
      final value = metadata?[key]?.toString().trim();
      final uri = value == null ? null : Uri.tryParse(value);
      if (uri != null && (uri.scheme == 'https' || uri.scheme == 'http')) {
        return value;
      }
    }
    return null;
  }

  Widget _profileMenuButton() {
    final imageUrl = _profileImageUrl;
    return Semantics(
      button: true,
      label: 'خيارات المستخدم',
      child: InkWell(
        onTap: _openUserOptions,
        customBorder: const CircleBorder(),
        child: Container(
          width: 48,
          height: 48,
          padding: const EdgeInsets.all(2),
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            border: Border.all(color: const Color(0xFF99F6E4), width: 1.4),
            color: const Color.fromRGBO(255, 255, 255, 0.12),
          ),
          child: ClipOval(
            child: imageUrl == null
                ? const Icon(Icons.person_rounded, color: Color(0xFF99F6E4))
                : Image.network(
                    imageUrl,
                    fit: BoxFit.cover,
                    errorBuilder: (_, __, ___) => const Icon(
                      Icons.person_rounded,
                      color: Color(0xFF99F6E4),
                    ),
                  ),
          ),
        ),
      ),
    );
  }

  Future<void> _openUserOptions() async {
    final option = await showModalBottomSheet<_MemberUserOption>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (sheetContext) {
        final screenHeight = MediaQuery.sizeOf(sheetContext).height;

        Widget optionTile({
          required IconData icon,
          required String title,
          required _MemberUserOption value,
          Color color = const Color(0xFF99F6E4),
        }) {
          return ListTile(
            contentPadding: const EdgeInsets.symmetric(horizontal: 18),
            leading: Icon(icon, color: color, size: 22),
            title: Text(
              title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: color,
                fontSize: 15,
                fontWeight: FontWeight.w600,
              ),
            ),
            trailing: const Icon(
              Icons.chevron_left_rounded,
              color: Colors.white38,
            ),
            onTap: () => Navigator.of(sheetContext).pop(value),
          );
        }

        return Directionality(
          textDirection: TextDirection.rtl,
          child: Align(
            alignment: Alignment.bottomCenter,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: 520,
                  maxHeight: screenHeight * 0.78,
                ),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(24),
                  child: BackdropFilter(
                    filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
                    child: Container(
                      decoration: BoxDecoration(
                        color: const Color(0xF20B202B),
                        borderRadius: BorderRadius.circular(24),
                        border: Border.all(
                          color: const Color(0x6699F6E4),
                        ),
                      ),
                      child: SingleChildScrollView(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const SizedBox(height: 10),
                            Container(
                              width: 38,
                              height: 4,
                              decoration: BoxDecoration(
                                color: Colors.white38,
                                borderRadius: BorderRadius.circular(99),
                              ),
                            ),
                            Padding(
                              padding: const EdgeInsets.fromLTRB(18, 14, 18, 10),
                              child: Row(
                                children: [
                                  const Icon(
                                    Icons.person_rounded,
                                    color: Color(0xFF99F6E4),
                                    size: 26,
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          widget.displayName,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(
                                            color: Colors.white,
                                            fontSize: 16,
                                            fontWeight: FontWeight.w700,
                                          ),
                                        ),
                                        const SizedBox(height: 2),
                                        const Text(
                                          'خيارات حسابك',
                                          style: TextStyle(
                                            color: Colors.white60,
                                            fontSize: 13,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const Divider(color: Colors.white12, height: 1),
                            optionTile(
                              icon: Icons.person_outline_rounded,
                              title: 'الملف الشخصي',
                              value: _MemberUserOption.profile,
                            ),
                            optionTile(
                              icon: Icons.verified_user_outlined,
                              title: 'الحساب والأمان',
                              value: _MemberUserOption.accountSecurity,
                            ),
                            optionTile(
                              icon: Icons.card_giftcard_rounded,
                              title: 'الهدايا والمحفظة',
                              value: _MemberUserOption.gifts,
                            ),
                            optionTile(
                              icon: Icons.emoji_events_outlined,
                              title: 'الجوائز والشارات',
                              value: _MemberUserOption.rewards,
                            ),
                            const Divider(color: Colors.white12, height: 1),
                            optionTile(
                              icon: Icons.logout_rounded,
                              title: 'تسجيل الخروج',
                              value: _MemberUserOption.logout,
                              color: const Color(0xFFFF9B9B),
                            ),
                            const SizedBox(height: 6),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );

    if (!mounted || option == null) return;
    switch (option) {
      case _MemberUserOption.profile:
        setState(() => _navIndex = 4);
        return;
      case _MemberUserOption.accountSecurity:
        await Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => AccountSecurityScreen(
              authService: widget.authService,
              displayName: widget.displayName,
              onAccountDeleted: widget.onLogout,
            ),
          ),
        );
        return;
      case _MemberUserOption.gifts:
        await Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => const HalaaGiftsWalletScreen(),
          ),
        );
        return;
      case _MemberUserOption.rewards:
        await Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => const HalaaLevelsBadgesScreen(),
          ),
        );
        return;
      case _MemberUserOption.logout:
        widget.onLogout();
        return;
    }
  }

  Widget _momentsTab() {
   return HalaaMomentsTab(
     displayName: widget.displayName,
     onSignIn: widget.authService.isSignedIn ? null : widget.onLogout,
   );
  }

  Widget _chatTab() {
   return HalaaDirectChatTab(
     displayName: widget.displayName,
     onSignIn: widget.authService.isSignedIn ? null : widget.onLogout,
   );
  }

  Widget _profileTab(HalaaThemePreset theme) {
    return HalaaProfilePage(
      displayName: widget.displayName,
      onLogout: widget.onLogout,
    );
  }
}
