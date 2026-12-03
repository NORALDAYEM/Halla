import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'halaa_room_theme_engine.dart';

// The bundled live-audio SDK supports Android and iOS, so web builds explain
// the supported path and preserve the selected room for the mobile app.
class HalaaRoomKit extends StatelessWidget {
  const HalaaRoomKit({
    super.key,
    required this.session,
    required this.renew,
    required this.updateSeat,
    required this.sendGift,
    this.serverEndpoint = '',
    this.accessToken,
    this.roomTitle = '',
    this.onSignIn,
  });

  final Map<String, dynamic> session;
  final Future<Map<String, dynamic>> Function() renew;
  final Future<Map<String, dynamic>> Function(int? index) updateSeat;
  final Future<void> Function(String recipientId, String giftId, int quantity)
      sendGift;
  final String serverEndpoint;
  final Future<String> Function()? accessToken;
  final String roomTitle;
  final VoidCallback? onSignIn;

  String get _roomId => '${session['roomID'] ?? session['room'] ?? ''}'.trim();

  Future<void> _openMobileDownload(BuildContext context) async {
    final uri = Uri.parse(
      'https://noraldayem.github.io/Halla/mobile-update.html?app=user_app',
    );
    try {
      final opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
      if (opened || !context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تعذّر فتح صفحة تحميل تطبيق هلا')),
      );
    } catch (_) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تعذّر فتح صفحة تحميل تطبيق هلا')),
      );
    }
  }

  Future<void> _copyRoomId(BuildContext context) async {
    if (_roomId.isEmpty) return;
    await Clipboard.setData(ClipboardData(text: _roomId));
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('تم نسخ رقم الغرفة')),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: HalaaGlassBox(
            theme: HalaaRoomThemeConfig.defaultPurple,
            opacity: 0.72,
            padding: const EdgeInsets.all(22),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(
                  Icons.headphones_rounded,
                  color: Color(0xFF68E1FF),
                  size: 42,
                ),
                const SizedBox(height: 12),
                Text(
                  roomTitle.isEmpty ? 'الغرفة الصوتية' : roomTitle,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 10),
                const Text(
                  'تحتاج الغرف الصوتية إلى تطبيق هلا على الهاتف. استخدم البريد ثم اربط Facebook من إعدادات أمان الحساب للوصول إلى الحساب نفسه. بعد التثبيت افتح الغرفة باسمها أو رقمها.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.white70, height: 1.55),
                ),
                if (_roomId.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  TextButton.icon(
                    onPressed: () => _copyRoomId(context),
                    icon: const Icon(Icons.copy_rounded, size: 17),
                    label: Text('نسخ رقم الغرفة $_roomId'),
                  ),
                ],
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: () => _openMobileDownload(context),
                    icon: const Icon(Icons.download_rounded),
                    label: const Text('تحميل أو تحديث تطبيق هلا'),
                  ),
                ),
                if (onSignIn != null) ...[
                  const SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      onPressed: () {
                        Navigator.of(context).maybePop();
                        onSignIn?.call();
                      },
                      icon: const Icon(Icons.login_rounded),
                      label: const Text('الدخول بحسابي'),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
