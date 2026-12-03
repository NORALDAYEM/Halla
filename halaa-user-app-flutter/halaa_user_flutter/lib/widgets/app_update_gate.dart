import 'dart:ui' show ImageFilter;
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'dart:async';
import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

class AppUpdateGate extends StatefulWidget {
  final String appKey;
  final String currentVersion;
  final int currentBuild;
  final Widget child;
  final Future<void> Function(Map<String, dynamic>)? onLiveConfigChanged;

  const AppUpdateGate({
    super.key,
    required this.appKey,
    required this.currentVersion,
    required this.currentBuild,
    required this.child,
    this.onLiveConfigChanged,
  });

  @override
  State<AppUpdateGate> createState() => _AppUpdateGateState();
}

class _AppUpdateGateState extends State<AppUpdateGate>
    with WidgetsBindingObserver {
  Timer? _pollTimer;
  bool _checking = false;
  bool _dialogOpen = false;
  int? _dismissedBuild;
  late final Future<PackageInfo> _installed = PackageInfo.fromPlatform();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _pollTimer = Timer.periodic(const Duration(minutes: 5), (_) => _checkForUpdate());
    WidgetsBinding.instance.addPostFrameCallback((_) => _checkForUpdate());
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _checkForUpdate();
    }
  }

  Future<Map<String, dynamic>?> _fetchManifest() async {
    final ts = DateTime.now().millisecondsSinceEpoch;
    final urls = [
      'https://raw.githubusercontent.com/NORALDAYEM/Halla/main/app_version.json?t=$ts',
      'https://noraldayem.github.io/Halla/app_version.json?t=$ts',
    ];
    for (final rawUrl in urls) {
      try {
        final res = await http
            .get(Uri.parse(rawUrl))
            .timeout(const Duration(seconds: 6));
        if (res.statusCode == 200) {
          final decoded = jsonDecode(utf8.decode(res.bodyBytes));
          if (decoded is Map<String, dynamic>) {
            return decoded;
          }
        }
      } catch (_) {
        // Ignore network errors so offline users are never blocked
      }
    }
    return null;
  }

  Future<void> _checkForUpdate() async {
    if (_checking || _dialogOpen || !mounted) return;
    _checking = true;
    try {
      final manifest = await _fetchManifest();
      if (manifest == null || !mounted) return;
      final section = manifest[widget.appKey];
      if (section is! Map<String, dynamic>) return;

      final remoteCfgVer = (section['remote_config_version'] as num?)?.toInt() ?? 0;
      final liveConfig = section['live_config'];
      if (remoteCfgVer > 0) {
        final prefs = await SharedPreferences.getInstance();
        final verKey = 'halaa_remote_cfg_ver_${widget.appKey}';
        final lastVer = prefs.getInt(verKey) ?? 0;
        if (remoteCfgVer > lastVer) {
          Map<String, dynamic>? config;
          if (liveConfig is Map) {
            final parsedConfig = Map<String, dynamic>.from(liveConfig);
            config = parsedConfig;
            await prefs.setString(
              'halaa_live_config_${widget.appKey}',
              jsonEncode(parsedConfig),
            );
            try {
              await widget.onLiveConfigChanged?.call(parsedConfig);
            } catch (_) {
              // Leave the version unchanged so the next poll can retry.
              return;
            }
          }
          await prefs.setInt(verKey, remoteCfgVer);
          if (mounted) {
            final notices = [
              config?['announcement'],
              config?['rooms_notice'],
            ]
                .whereType<String>()
                .map((value) => value.trim())
                .where((value) => value.isNotEmpty)
                .toSet()
                .toList();
            ScaffoldMessenger.maybeOf(context)?.showSnackBar(
              SnackBar(
                content: Text(
                  notices.isEmpty
                      ? 'تم تحديث إعدادات ومحتوى التطبيق تلقائياً'
                      : notices.join('\n'),
                ),
                duration: const Duration(seconds: 3),
              ),
            );
          }
        }
      }

      if (kIsWeb || ![TargetPlatform.android, TargetPlatform.iOS].contains(defaultTargetPlatform)) return;
      final platform = defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android';
      final platformSections = section['platforms'];
      final entry = platformSections is Map ? platformSections[platform] : null;
      final release = entry is Map ? entry : section;
      final installed = await _installed;
      if (!mounted) return;
      final installedBuild = int.tryParse(installed.buildNumber) ?? widget.currentBuild;
      final latestBuild = (release['latest_build'] as num?)?.toInt() ?? 0;
      final minRequiredBuild =
          (release['min_required_build'] as num?)?.toInt() ?? 0;
      final forceUpdate = release['force_update'] == true;
      final updateType = (release['update_type'] as String?)?.trim().toLowerCase() ?? 'minor';
      final isMajor = updateType == 'major';
      final latestVersion =
          (release['latest_version'] as String?)?.trim() ?? '';
      
      final isRoomInstaller = installed.packageName == 'com.halla.halaa_user_app.rooms';
      final isUserAndroid = platform == 'android' && widget.appKey == 'user_app';
      final String? packageUrl;
      if (isUserAndroid && isRoomInstaller) {
        packageUrl = release['rooms_download_url'] as String?;
      } else if (isUserAndroid) {
        packageUrl = (release['fresh_install_url'] ?? release['download_url']) as String?;
      } else {
        packageUrl = release['download_url'] as String?;
      }
      final downloadUrl = packageUrl?.trim() ?? '';

      if (!_validDownload(downloadUrl, platform)) return;
      final needsUpdate = latestBuild > installedBuild;
           
      if (!needsUpdate) return;
      final rawTitle = (release['title'] as String?)?.trim();
      final dynamicTitle = (rawTitle != null && rawTitle.isNotEmpty) ? rawTitle : 'يوجد تحديث';
      final rawMessage = (release['message'] as String?)?.trim();
      final dynamicMessage = (rawMessage != null && rawMessage.isNotEmpty)
          ? rawMessage
          : 'يتوفر إصدار جديد من التطبيق.';
      final rawUpdateBtn = (release['update_button_text'] as String?)?.trim();
      final updateButtonText =
          (rawUpdateBtn != null && rawUpdateBtn.isNotEmpty)
              ? rawUpdateBtn
              : 'تحديث الآن';
      final rawSkipBtn = (release['skip_button_text'] as String?)?.trim();
      final skipButtonText =
          (rawSkipBtn != null && rawSkipBtn.isNotEmpty)
              ? rawSkipBtn
              : 'لاحقاً';
      final allowSkipRaw = release['allow_skip'];
      final allowSkip = allowSkipRaw is bool ? allowSkipRaw : true;
      final rawStyle = (release['dialog_style'] as String?)?.trim().toLowerCase();
      final dialogStyle =
          ['classic', 'glass', 'royal', 'banner'].contains(rawStyle)
              ? rawStyle!
              : 'classic';
      final accentColorHex = (release['accent_color'] as String?)?.trim();
      final rawScheduledAt = (release['scheduled_at'] as String?)?.trim();
      if (rawScheduledAt != null && rawScheduledAt.isNotEmpty) {
        final scheduledTime = DateTime.tryParse(rawScheduledAt);
        if (scheduledTime != null &&
            DateTime.now().isBefore(scheduledTime.toLocal())) {
          return;
        }
      }
      final instantPushId =
          (release['instant_push_id']?.toString() ?? '').trim();
      final updatePrefs = await SharedPreferences.getInstance();
      final pushKey = 'halaa_update_push_id_${widget.appKey}';
      final savedPushId = updatePrefs.getString(pushKey) ?? '';
      final isNewInstantPush =
          instantPushId.isNotEmpty && instantPushId != savedPushId;
      if (isNewInstantPush) {
        _dismissedBuild = null;
        await updatePrefs.setString(pushKey, instantPushId);
      }

      final isMandatory =
          isMajor || forceUpdate || (minRequiredBuild > installedBuild);
      final canSkip = allowSkip && !isMandatory;

      if (canSkip && !isNewInstantPush && _dismissedBuild == latestBuild) {
        return;
      }

      _showUpdateDialog(
        title: dynamicTitle,
        message: dynamicMessage,
        latestVersion: latestVersion,
        installedVersion: installed.version,
        build: latestBuild,
        downloadUrl: downloadUrl,
        isMandatory: isMandatory,
        canSkip: canSkip,
        updateButtonText: updateButtonText,
        skipButtonText: skipButtonText,
        dialogStyle: dialogStyle,
        accentColorHex: accentColorHex,
      );
    } finally {
      _checking = false;
    }
  }

  bool _validDownload(String url, String platform) {
    final uri = Uri.tryParse(url);
    if (uri == null || uri.scheme != 'https' || uri.userInfo.isNotEmpty) return false;
    if (platform == 'ios') return ['apps.apple.com', 'testflight.apple.com'].contains(uri.host);
    return uri.host == 'play.google.com' ||
        (uri.host == 'github.com' && uri.path.startsWith('/NORALDAYEM/Halla/releases/download/') && uri.path.endsWith('.apk'));
  }

  Future<void> _openDownload(String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null || uri.scheme != 'https' || !['github.com', 'noraldayem.github.io', 'apps.apple.com', 'testflight.apple.com', 'play.google.com'].contains(uri.host)) return;
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  Color _parseHexColor(String? hex, Color fallback) {
    if (hex == null || hex.trim().isEmpty) return fallback;
    var cleaned = hex.trim().replaceFirst('#', '');
    if (cleaned.length == 6) {
      cleaned = 'FF$cleaned';
    }
    if (cleaned.length != 8) return fallback;
    final value = int.tryParse(cleaned, radix: 16);
    return value != null ? Color(value) : fallback;
  }

  void _showUpdateDialog({
    required String title,
    required String message,
    required String latestVersion,
    required String installedVersion,
    required int build,
    required String downloadUrl,
    required bool isMandatory,
    required bool canSkip,
    required String updateButtonText,
    required String skipButtonText,
    required String dialogStyle,
    String? accentColorHex,
  }) {
    if (!mounted || _dialogOpen) return;
    _dialogOpen = true;
    final accentColor =
        _parseHexColor(accentColorHex, const Color(0xFF118B97));

    showDialog<void>(
      context: context,
      barrierDismissible: canSkip,
      builder: (ctx) {
        List<Widget> buildActions({bool isDark = false}) {
          return [
            if (canSkip)
              TextButton(
                onPressed: () {
                  _dismissedBuild = build;
                  Navigator.of(ctx).pop();
                },
                style: TextButton.styleFrom(
                  foregroundColor:
                      isDark ? Colors.white70 : Colors.grey.shade700,
                ),
                child: Text(skipButtonText),
              ),
            FilledButton.icon(
              onPressed: () => _openDownload(downloadUrl),
              style: FilledButton.styleFrom(
                backgroundColor: accentColor,
                foregroundColor: Colors.white,
              ),
              icon: const Icon(Icons.download_rounded, size: 18),
              label: Text(updateButtonText),
            ),
          ];
        }

        Widget buildHeader({bool isDark = false}) {
          return Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: accentColor.withValues(alpha: isDark ? 0.25 : 0.14),
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  Icons.system_update_rounded,
                  color: accentColor,
                  size: 22,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  title,
                  style: TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.bold,
                    color: isDark ? Colors.white : Colors.black87,
                  ),
                ),
              ),
            ],
          );
        }

        Widget dialogBody;
        switch (dialogStyle) {
          case 'glass':
            dialogBody = Dialog(
              backgroundColor: Colors.transparent,
              elevation: 0,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(24),
                child: BackdropFilter(
                  filter: ImageFilter.blur(sigmaX: 14, sigmaY: 14),
                  child: Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.88),
                      borderRadius: BorderRadius.circular(24),
                      border: Border.all(
                        color: accentColor.withValues(alpha: 0.65),
                        width: 1.5,
                      ),
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        buildHeader(),
                        const SizedBox(height: 12),
                        Text(
                          message,
                          style: const TextStyle(fontSize: 14, height: 1.5),
                        ),
                        const SizedBox(height: 18),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.end,
                          children: buildActions(),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            );
            break;
          case 'royal':
            dialogBody = Dialog(
              backgroundColor: Colors.transparent,
              elevation: 0,
              child: Container(
                padding: const EdgeInsets.all(22),
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                    colors: [
                      const Color(0xFF141824),
                      Color.lerp(const Color(0xFF141824), accentColor, 0.35)!,
                    ],
                  ),
                  borderRadius: BorderRadius.circular(24),
                  border: Border.all(color: accentColor, width: 1.8),
                  boxShadow: [
                    BoxShadow(
                      color: accentColor.withValues(alpha: 0.35),
                      blurRadius: 20,
                      spreadRadius: 1,
                    ),
                  ],
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    buildHeader(isDark: true),
                    const SizedBox(height: 12),
                    Text(
                      message,
                      style: const TextStyle(
                        fontSize: 14,
                        height: 1.5,
                        color: Colors.white70,
                      ),
                    ),
                    const SizedBox(height: 18),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: buildActions(isDark: true),
                    ),
                  ],
                ),
              ),
            );
            break;
          case 'banner':
            dialogBody = Align(
              alignment: Alignment.bottomCenter,
              child: Material(
                color: Colors.transparent,
                child: Container(
                  width: double.infinity,
                  margin: const EdgeInsets.all(16),
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: accentColor, width: 2),
                    boxShadow: const [
                      BoxShadow(
                        color: Colors.black26,
                        blurRadius: 16,
                        offset: Offset(0, 6),
                      ),
                    ],
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      buildHeader(),
                      const SizedBox(height: 10),
                      Text(
                        message,
                        style: const TextStyle(fontSize: 14, height: 1.5),
                      ),
                      const SizedBox(height: 14),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: buildActions(),
                      ),
                    ],
                  ),
                ),
              ),
            );
            break;
          case 'classic':
          default:
            dialogBody = AlertDialog(
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(20),
                side: BorderSide(
                  color: accentColor.withValues(alpha: 0.45),
                  width: 1.5,
                ),
              ),
              title: buildHeader(),
              content: Text(
                message,
                style: const TextStyle(fontSize: 14, height: 1.5),
              ),
              actions: buildActions(),
            );
        }

        return PopScope(
          canPop: canSkip,
          child: dialogBody,
        );
      },
    ).whenComplete(() {
      _dialogOpen = false;
    });
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
