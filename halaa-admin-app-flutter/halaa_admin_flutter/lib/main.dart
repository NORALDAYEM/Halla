import 'package:material_ui/material_ui.dart';
import 'package:flutter_localizations/flutter_localizations.dart' show GlobalWidgetsLocalizations;
import 'package:cupertino_ui/cupertino_ui.dart' show GlobalCupertinoLocalizations;
import 'models/halaa_models.dart';
import 'core/api/halaa_central_admin_api.dart';
import 'screens/admin/admin_dashboard_screen.dart';
import 'screens/admin/admin_login_screen.dart';
import 'services/halaa_storage.dart';
import 'theme/halaa_themes.dart';
import 'widgets/app_update_gate.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const HalaaAdminStandaloneApp());
}

class HalaaAdminStandaloneApp extends StatefulWidget {
  const HalaaAdminStandaloneApp({super.key});

  @override
  State<HalaaAdminStandaloneApp> createState() => _HalaaAdminStandaloneAppState();
}

class _HalaaAdminStandaloneAppState extends State<HalaaAdminStandaloneApp> {
  final _storage = const HalaaStorage();
  final _api = HalaaCentralAdminApi();
  HalaaConfig _cfg = HalaaConfig.defaults();
  String? _adminUser;
  bool _ready = false;

  @override
  void initState() {
    super.initState();
    _bootstrap();
  }

  Future<void> _bootstrap() async {
    final c = await _storage.loadConfig();
    final a = await _api.restoreSession() ? await _storage.getAdminUser() : null;
    if (!mounted) return;
    setState(() {
      _cfg = c;
      _adminUser = a;
      _ready = true;
    });
  }

  Future<void> _updateConfig(HalaaConfig next) async {
    await _storage.saveConfig(next);
    if (!mounted) return;
    setState(() => _cfg = next);
  }

  @override
  Widget build(BuildContext context) {
    final preset = findThemePreset(_cfg.activeTheme);
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      scrollBehavior: const _SilentScrollBehavior(),
      title: 'إدارة هلاا | Halaa Admin',
      locale: const Locale('ar'),
      supportedLocales: const [Locale('ar'), Locale('en')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      theme: ThemeData(
        brightness: Brightness.dark,
        useMaterial3: true,
        visualDensity: VisualDensity.adaptivePlatformDensity,
        colorScheme: ColorScheme.fromSeed(
          seedColor: preset.primary,
          brightness: Brightness.dark,
        ), 
        ),
      builder: (context, child) {
        final mq = MediaQuery.of(context);
        final clampedScale = mq.textScaler.scale(1.0).clamp(0.85, 1.10);
        return MediaQuery(
         data: mq.copyWith(textScaler: TextScaler.linear(clampedScale)),
          child: child ?? const SizedBox.shrink(),
        );
      },
      home: AppUpdateGate(
        appKey: 'admin_app',
        currentVersion: '3.2.1',
        currentBuild: const int.fromEnvironment('HALAA_BUILD_NUMBER', defaultValue: 188),
        child: !_ready
          ? const Scaffold(body: Center(child: CircularProgressIndicator()))
          : (_adminUser == null
              ? AdminLoginScreen(
                  api: _api,
                  config: _cfg,
                  onAuthenticated: (u) async {
                    await _storage.setAdminUser(u);
                    await _storage.addLog('تسجيل دخول المشرف $u');
                    if (!mounted) return;
                    setState(() => _adminUser = u);
                  },
                  onTicketCreated: (t) => _updateConfig(
                    _cfg.copyWith(tickets: [t, ..._cfg.tickets]),
                  ),
                )
              : AdminDashboardScreen(
                  api: _api,
                  username: _adminUser!,
                  initialConfig: _cfg,
                  storage: _storage,
                  onConfigUpdated: (u) => setState(() => _cfg = u),
                  onLogout: () async {
                    await _api.logout();
                    if (!mounted) return;
                    setState(() => _adminUser = null);
                  },
                )),
      ),
    );
  }
}


class _SilentScrollBehavior extends MaterialScrollBehavior {
  const _SilentScrollBehavior();

  @override
  Widget buildOverscrollIndicator(
    BuildContext context,
    Widget child,
    ScrollableDetails details,
  ) {
    return child;
  }

  @override
  ScrollPhysics getScrollPhysics(BuildContext context) {
    return const ClampingScrollPhysics();
  }
}
