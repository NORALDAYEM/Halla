import 'package:material_ui/material_ui.dart';
import 'halaa_room_theme_engine.dart';

// Native ZEGO rooms are not available in the web build. Keep that limitation
// explicit and provide the same sign-in route as the installed app.
class HalaaRoomKit extends StatelessWidget {
  const HalaaRoomKit({super.key, required this.session, required this.renew, required this.updateSeat, required this.sendGift, this.serverEndpoint = '', this.accessToken, this.roomTitle = '', this.onSignIn});
  final Map<String, dynamic> session;
  final Future<Map<String, dynamic>> Function() renew;
  final Future<Map<String, dynamic>> Function(int? index) updateSeat;
  final Future<void> Function(String recipientId, String giftId, int quantity) sendGift;
    final String serverEndpoint;
    final Future<String> Function()? accessToken;
    final String roomTitle;
    final VoidCallback? onSignIn;

  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: HalaaGlassBox(
            theme: HalaaRoomThemeConfig.defaultPurple,
            opacity: 0.72,
            padding: const EdgeInsets.all(22),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.headphones_rounded, color: Color(0xFF68E1FF), size: 42),
                const SizedBox(height: 12),
                Text(
                  roomTitle.isEmpty ? 'الغرفة الصوتية' : roomTitle,
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 10),
                const Text(
                  'لتوحيد الدخول بالبريد وFacebook، سجّل بالبريد أولاً ثم اربط Facebook من إعدادات أمان الحساب. صوت الغرف غير متاح في متصفح الهاتف حالياً؛ افتح تطبيق هلا للانضمام.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.white70, height: 1.55),
                ),
                if (onSignIn != null) ...[
                  const SizedBox(height: 18),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton.icon(
                      onPressed: () {
                        Navigator.of(context).maybePop();
                        onSignIn?.call();
                      },
                      icon: const Icon(Icons.login_rounded),
                      label: const Text('تسجيل الدخول بالبريد أو Facebook'),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      );
}
