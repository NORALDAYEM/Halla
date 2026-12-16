import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

/// Web entry point: Halla rooms are mobile-only (Android and iPhone).
/// The browser build must never expose login or voice rooms; it only
/// directs visitors to download the app.
class MobileDownloadApp extends StatelessWidget {
  const MobileDownloadApp({super.key});

  static final Uri _downloadPage = Uri.parse(
    'https://noraldayem.github.io/Halla/mobile-update.html?app=user_app',
  );
  static final Uri _androidApk = Uri.parse(
    'https://github.com/NORALDAYEM/Halla/releases/download/latest/Halaa-App-Android.apk',
  );

  Future<void> _open(Uri uri) async {
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      title: 'تحميل تطبيق هلا',
      home: Scaffold(
        body: SafeArea(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(Icons.phone_android_rounded, size: 64),
                  const SizedBox(height: 16),
                  const Text(
                    'هلا متاح على Android وiPhone فقط',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 24, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'الغرف الصوتية لا تُفتح من المتصفح. حمّل التطبيق للانضمام.',
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 24),
                  FilledButton.icon(
                    onPressed: () => _open(_androidApk),
                    icon: const Icon(Icons.download_rounded),
                    label: const Text('تحميل Android'),
                  ),
                  const SizedBox(height: 12),
                  OutlinedButton.icon(
                    onPressed: () => _open(_downloadPage),
                    icon: const Icon(Icons.phone_iphone_rounded),
                    label: const Text('تحميل iPhone'),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
