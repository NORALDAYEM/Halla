import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:ui';

import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:supabase_flutter/supabase_flutter.dart'
    show OtpType, UserAttributes;

import '../../models/halaa_models.dart';
import '../../services/auth_i18n.dart';
import '../../services/supabase_auth_service.dart';
import '../../services/push_notification_service.dart';
import '../../widgets/social_link_popup.dart';

class AccountSecurityScreen extends StatefulWidget {
  final HalaaConfig? config;
  final String? authToken;
  final SupabaseAuthService? authService;
  final String? displayName;
  final bool isArabic;
  final VoidCallback? onAccountDeleted;

  const AccountSecurityScreen({
    super.key,
    this.config,
    this.authToken,
    this.authService,
    this.displayName,
    this.isArabic = true,
    this.onAccountDeleted,
  });

  @override
  State<AccountSecurityScreen> createState() => _AccountSecurityScreenState();
}

class _AccountSecurityScreenState extends State<AccountSecurityScreen> {
  static const _fallbackTurquoise = Color(0xFF00D4C5);
  static const _fallbackDarkBg = Color(0xFF0A141A);

  bool _loading = true;
  bool _busyAction = false;
  String? _errorMessage;
  String? _resolvedToken;

  Map<String, dynamic> _data = {};

  final _recoveryTargetCtrl = TextEditingController();
  final _otpCtrl = TextEditingController();
  final _newPasswordCtrl = TextEditingController();
  bool _recoveryCodeRequested = false;
  bool _obscurePassword = true;

  @override
  void initState() {
    super.initState();
    _loadAccountSecurity();
  }

  @override
  void dispose() {
    _recoveryTargetCtrl.dispose();
    _otpCtrl.dispose();
    _newPasswordCtrl.dispose();
    super.dispose();
  }

  String get _baseUrl {
    final raw = (widget.config ?? HalaaConfig.defaults()).serverEndpoint.trim();
    return raw.endsWith('/') ? raw.substring(0, raw.length - 1) : raw;
  }

  Future<String?> _getToken() async {
    if (widget.authToken != null && widget.authToken!.trim().isNotEmpty) {
      return widget.authToken!.trim();
    }
    final serviceToken = widget.authService?.currentSession?.accessToken;
    if (serviceToken != null && serviceToken.trim().isNotEmpty) {
      return serviceToken.trim();
    }
    if (_resolvedToken != null && _resolvedToken!.isNotEmpty) {
      return _resolvedToken;
    }
    const storage = FlutterSecureStorage();
    for (final key in const [
      'halaa_auth_token',
      'auth_token',
      'access_token',
      'token',
    ]) {
      final val = await storage.read(key: key);
      if (val != null && val.trim().isNotEmpty) {
        _resolvedToken = val.trim();
        return _resolvedToken;
      }
    }
    return null;
  }

  Future<Map<String, String>> _headers() async {
    final token = await _getToken();
    return {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  String _mapNetworkError(Object error) {
    if (error is SocketException) {
      return AuthI18n.tr('check_internet', isArabic: widget.isArabic);
    }
    if (error is TimeoutException) {
      return AuthI18n.tr('server_unreachable', isArabic: widget.isArabic);
    }
    return AuthI18n.tr('server_unreachable', isArabic: widget.isArabic);
  }

  String _mapHttpStatus(int statusCode, Map<String, dynamic>? body) {
    if (statusCode == 401) {
      return AuthI18n.tr('session_expired', isArabic: widget.isArabic);
    }
    if (statusCode == 403) {
      return AuthI18n.tr('account_restricted', isArabic: widget.isArabic);
    }
    if (statusCode == 429) {
      return AuthI18n.tr('too_many_attempts', isArabic: widget.isArabic);
    }
    final code = body?['code']?.toString();
    if (code == 'OTP_EXPIRED') {
      return AuthI18n.tr('otp_expired', isArabic: widget.isArabic);
    }
    if (code == 'CANNOT_UNLINK_LAST') {
      return AuthI18n.tr('cannot_unlink_last', isArabic: widget.isArabic);
    }
    return AuthI18n.tr('server_unreachable', isArabic: widget.isArabic);
  }

  void _showSnack(String message, {bool isError = false}) {
    if (!mounted) return;
    final theme = Theme.of(context);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: isError
            ? theme.colorScheme.error
            : theme.colorScheme.primary,
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  Future<void> _loadAccountSecurity() async {
    setState(() {
      _loading = true;
      _errorMessage = null;
    });
    try {
      final uri = Uri.parse('$_baseUrl/api/auth/account-security');
      final response = await http
          .get(uri, headers: await _headers())
          .timeout(const Duration(seconds: 15));

      Map<String, dynamic> decoded = {};
      if (response.body.isNotEmpty) {
        final parsed = jsonDecode(response.body);
        if (parsed is Map<String, dynamic>) {
          decoded = parsed;
        }
      }

      if (response.statusCode >= 200 && response.statusCode < 300) {
        final payload = decoded['data'] is Map<String, dynamic>
            ? decoded['data'] as Map<String, dynamic>
            : decoded;
        if (!mounted) return;
        setState(() {
          _data = payload;
          _loading = false;
        });
      } else {
        if (!mounted) return;
        setState(() {
          _errorMessage = _mapHttpStatus(response.statusCode, decoded);
          _loading = false;
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _errorMessage = _mapNetworkError(e);
        _loading = false;
      });
    }
  }

  Future<void> _revokeSession(String sessionId) async {
    if (_busyAction) return;
    setState(() => _busyAction = true);
    try {
      final uri = Uri.parse('$_baseUrl/api/auth/sessions/revoke');
      final response = await http
          .post(
            uri,
            headers: await _headers(),
            body: jsonEncode({'sessionId': sessionId}),
          )
          .timeout(const Duration(seconds: 15));

      if (response.statusCode >= 200 && response.statusCode < 300) {
        _showSnack(AuthI18n.tr('session_revoked', isArabic: widget.isArabic));
        await _loadAccountSecurity();
      } else {
        final body = _safeDecode(response.body);
        _showSnack(_mapHttpStatus(response.statusCode, body), isError: true);
      }
    } catch (e) {
      _showSnack(_mapNetworkError(e), isError: true);
    } finally {
      if (mounted) setState(() => _busyAction = false);
    }
  }

  Future<void> _revokeAllSessions() async {
    if (_busyAction) return;
    setState(() => _busyAction = true);
    try {
      final uri = Uri.parse('$_baseUrl/api/auth/sessions/revoke-all');
      final response = await http
          .post(uri, headers: await _headers(), body: jsonEncode({}))
          .timeout(const Duration(seconds: 15));

      if (response.statusCode >= 200 && response.statusCode < 300) {
        _showSnack(
          AuthI18n.tr('all_sessions_revoked', isArabic: widget.isArabic),
        );
        await _loadAccountSecurity();
      } else {
        final body = _safeDecode(response.body);
        _showSnack(_mapHttpStatus(response.statusCode, body), isError: true);
      }
    } catch (e) {
      _showSnack(_mapNetworkError(e), isError: true);
    } finally {
      if (mounted) setState(() => _busyAction = false);
    }
  }

  Future<void> _requestRecoveryCode() async {
    final target = _recoveryTargetCtrl.text.trim();
    if (target.isEmpty) {
      _showSnack(
        AuthI18n.tr('enter_identifier', isArabic: widget.isArabic),
        isError: true,
      );
      return;
    }
    final identifierType = detectIdentifierType(target);
    if (identifierType != 'email' && identifierType != 'phone') {
      _showSnack(
        widget.isArabic
            ? 'استخدم البريد الإلكتروني أو رقم الهاتف الموثّق بالحساب.'
            : 'Use the email address or verified phone linked to this account.',
        isError: true,
      );
      return;
    }
    if (_busyAction) return;
    setState(() => _busyAction = true);
    try {
      final authService = widget.authService ?? SupabaseAuthService.instance;
      if (identifierType == 'email') {
        await authService.auth.resetPasswordForEmail(
          target,
          redirectTo: authService.redirect,
        );
        _showSnack(
          AuthI18n.tr('recovery_email_sent', isArabic: widget.isArabic),
        );
      } else {
        await authService.auth.signInWithOtp(
          phone: target,
          shouldCreateUser: false,
        );
        if (mounted) setState(() => _recoveryCodeRequested = true);
        _showSnack(AuthI18n.tr('otp_sent', isArabic: widget.isArabic));
      }
    } catch (e) {
      _showSnack(_mapNetworkError(e), isError: true);
    } finally {
      if (mounted) setState(() => _busyAction = false);
    }
  }

  Future<void> _completeRecovery() async {
    final target = _recoveryTargetCtrl.text.trim();
    final code = _otpCtrl.text.trim();
    final newPassword = _newPasswordCtrl.text;

    if (target.isEmpty) {
      _showSnack(
        AuthI18n.tr('enter_identifier', isArabic: widget.isArabic),
        isError: true,
      );
      return;
    }
    if (newPassword.isEmpty) {
      _showSnack(
        AuthI18n.tr('enter_password', isArabic: widget.isArabic),
        isError: true,
      );
      return;
    }
    if (newPassword.length < 6) {
      _showSnack(
        widget.isArabic
            ? 'يجب ألا تقل كلمة المرور عن 6 أحرف.'
            : 'Password must contain at least 6 characters.',
        isError: true,
      );
      return;
    }
    if (code.isEmpty) {
      _showSnack(
        AuthI18n.tr('otp_expired', isArabic: widget.isArabic),
        isError: true,
      );
      return;
    }

    if (_busyAction) return;
    setState(() => _busyAction = true);
    try {
      if (detectIdentifierType(target) != 'phone') {
        _showSnack(
          widget.isArabic
              ? 'رمز التحقق متاح لاستعادة الهاتف فقط.'
              : 'Code verification is available for phone recovery only.',
          isError: true,
        );
        return;
      }
      final authService = widget.authService ?? SupabaseAuthService.instance;
      await authService.auth.verifyOTP(
        type: OtpType.sms,
        token: code,
        phone: target,
      );
      await authService.auth.updateUser(
        UserAttributes(password: newPassword),
      );
      try {
        await authService.syncCurrentUserToServer();
      } catch (_) {
        // Recovery has succeeded; profile sync can retry on the next request.
      }
      if (mounted) {
        _otpCtrl.clear();
        _newPasswordCtrl.clear();
        setState(() => _recoveryCodeRequested = false);
      }
      _showSnack(
        AuthI18n.tr('recovery_completed', isArabic: widget.isArabic),
      );
      await _loadAccountSecurity();
    } catch (e) {
      _showSnack(_mapNetworkError(e), isError: true);
    } finally {
      if (mounted) setState(() => _busyAction = false);
    }
  }

  int _countActiveLoginMethods() {
    int count = 0;
    final hasPassword = _data['hasPassword'] == true;
    final emailVerified = _data['emailVerified'] == true;
    final phoneVerified = _data['phoneVerified'] == true;
    final providers = _providersMap();
    final googleLinked = providers['google'] == true;
    final facebookLinked = providers['facebook'] == true;

    if (hasPassword || emailVerified) count++;
    if (phoneVerified) count++;
    if (googleLinked) count++;
    if (facebookLinked) count++;
    return count;
  }

  Map<String, dynamic> _providersMap() {
    final raw = _data['providers'] ?? _data['linkedProviders'];
    if (raw is Map<String, dynamic>) return raw;
    return {
      'google': _data['googleLinked'] == true,
      'facebook': _data['facebookLinked'] == true,
    };
  }

  void _handleProviderAction(String provider, bool currentlyLinked) {
    if (currentlyLinked && _countActiveLoginMethods() <= 1) {
      _showSnack(
        AuthI18n.tr('cannot_unlink_last', isArabic: widget.isArabic),
        isError: true,
      );
      return;
    }
    _showSnack(
      currentlyLinked
          ? (widget.isArabic
              ? 'يمكنك إلغاء ربط $provider من إعدادات المزود بأمان.'
              : 'You can safely unlink $provider from provider settings.')
          : AuthI18n.tr('account_linked', isArabic: widget.isArabic),
    );
  }

  Map<String, dynamic>? _safeDecode(String raw) {
    if (raw.isEmpty) return null;
    try {
      final parsed = jsonDecode(raw);
      return parsed is Map<String, dynamic> ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  List<Map<String, dynamic>> _listOfMaps(String key) {
    final raw = _data[key];
    if (raw is List) {
      return raw.whereType<Map<String, dynamic>>().toList();
    }
    return const [];
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final turquoise = theme.colorScheme.primary == Colors.blue
        ? _fallbackTurquoise
        : theme.colorScheme.primary;
    final isDark = theme.brightness == Brightness.dark;
    final bgTop = isDark ? theme.scaffoldBackgroundColor : _fallbackDarkBg;
    final bgBottom = isDark
        ? Color.alphaBlend(turquoise.withValues(alpha: 0.14), bgTop)
        : const Color(0xFF0E262B);

    final dir = widget.isArabic ? TextDirection.rtl : TextDirection.ltr;

    return Directionality(
      textDirection: dir,
      child: Scaffold(
        backgroundColor: bgTop,
        extendBodyBehindAppBar: true,
        appBar: AppBar(
          backgroundColor: Colors.transparent,
          elevation: 0,
          title: Text(
            widget.isArabic ? 'مركز الحساب والأمان' : 'Account & Security',
          ),
          actions: [
            IconButton(
              onPressed: _loading ? null : _loadAccountSecurity,
              icon: const Icon(Icons.refresh_rounded),
            ),
          ],
        ),
        body: Container(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [bgTop, bgBottom],
            ),
          ),
          child: SafeArea(
            child: _loading
                ? _buildLoading(turquoise)
                : _errorMessage != null
                    ? _buildErrorState(turquoise)
                    : RefreshIndicator(
                        color: turquoise,
                        onRefresh: _loadAccountSecurity,
                        child: ListView(
                          padding: EdgeInsets.fromLTRB(
                            MediaQuery.sizeOf(context).width < 360 ? 12 : 16,
                            12,
                            MediaQuery.sizeOf(context).width < 360 ? 12 : 16,
                            28,
                          ),
                          children: [
                            _buildIdentityCard(turquoise),
                            const SizedBox(height: 14),
                            _buildLinkedProvidersCard(turquoise),
                            const SizedBox(height: 14),
                            _buildTwoFactorAndAlertsCard(turquoise),
                            const SizedBox(height: 14),
                            _buildSessionsCard(turquoise),
                            const SizedBox(height: 14),
                            _buildDevicesAndLoginsCard(turquoise),
                            const SizedBox(height: 14),
                            _buildRecoveryCard(turquoise),
                          ],
                        ),
                      ),
          ),
        ),
      ),
    );
  }

  Widget _buildLoading(Color turquoise) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          CircularProgressIndicator(color: turquoise),
          const SizedBox(height: 14),
          Text(
            AuthI18n.tr('loading_account', isArabic: widget.isArabic),
            style: const TextStyle(color: Colors.white70),
          ),
        ],
      ),
    );
  }

  Widget _buildErrorState(Color turquoise) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: _glassCard(
          turquoise: turquoise,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.shield_outlined, color: turquoise, size: 42),
              const SizedBox(height: 12),
              Text(
                _errorMessage ??
                    AuthI18n.tr('server_unreachable', isArabic: widget.isArabic),
                textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white, fontSize: 15),
              ),
              const SizedBox(height: 16),
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: turquoise),
                onPressed: _loadAccountSecurity,
                icon: const Icon(Icons.refresh_rounded, color: Colors.black),
                label: Text(
                  widget.isArabic ? 'إعادة المحاولة' : 'Retry',
                  style: const TextStyle(color: Colors.black),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _glassCard({
    required Color turquoise,
    required Widget child,
  }) {
    final compact = MediaQuery.sizeOf(context).width < 360;
    return ClipRRect(
      borderRadius: BorderRadius.circular(20),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 14, sigmaY: 14),
        child: Container(
          padding: EdgeInsets.all(compact ? 12 : 16),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(20),
            color: Colors.white.withValues(alpha: 0.07),
            border: Border.all(
              color: turquoise.withValues(alpha: 0.28),
              width: 1.1,
            ),
          ),
          child: child,
        ),
      ),
    );
  }

  Widget _sectionTitle(String title, IconData icon, Color turquoise) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Row(
        children: [
          Icon(icon, color: turquoise, size: 20),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              title,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 16,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _statusChip(bool verified, Color turquoise) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: (verified ? turquoise : Colors.amber).withValues(alpha: 0.18),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(
          color: (verified ? turquoise : Colors.amber).withValues(alpha: 0.5),
        ),
      ),
      child: Text(
        verified
            ? (widget.isArabic ? 'موثق' : 'Verified')
            : (widget.isArabic ? 'غير موثق' : 'Unverified'),
        style: TextStyle(
          color: verified ? turquoise : Colors.amberAccent,
          fontSize: 11,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }

  Widget _buildIdentityCard(Color turquoise) {
    final userId = _data['userId']?.toString() ?? '-';
    final username = _data['username']?.toString() ?? '-';
    final email = _data['email']?.toString() ?? '-';
    final phone = _data['phone']?.toString() ?? '-';
    final emailVerified = _data['emailVerified'] == true;
    final phoneVerified = _data['phoneVerified'] == true;

    return _glassCard(
      turquoise: turquoise,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _sectionTitle(
            widget.isArabic ? 'الهوية الأساسية' : 'Primary Identity',
            Icons.verified_user_outlined,
            turquoise,
          ),
          _infoRow(
            widget.isArabic ? 'المعرف الرئيسي' : 'User ID',
            userId,
          ),
          _infoRow(
            widget.isArabic ? 'اسم المستخدم' : 'Username',
            username,
          ),
          _infoRow(
            widget.isArabic ? 'البريد الإلكتروني' : 'Email',
            email,
            trailing: _statusChip(emailVerified, turquoise),
          ),
          _infoRow(
            widget.isArabic ? 'رقم الهاتف' : 'Phone',
            phone,
            trailing: _statusChip(phoneVerified, turquoise),
          ),
        ],
      ),
    );
  }

  Widget _infoRow(String label, String value, {Widget? trailing}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: const TextStyle(color: Colors.white60, fontSize: 12),
                ),
                const SizedBox(height: 2),
                Text(
                  value,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  softWrap: true,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 14,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ],
            ),
          ),
          if (trailing != null) trailing,
        ],
      ),
    );
  }

  Widget _buildLinkedProvidersCard(Color turquoise) {
    final providers = _providersMap();
    final googleLinked = providers['google'] == true;
    final facebookLinked = providers['facebook'] == true;

    return _glassCard(
      turquoise: turquoise,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _sectionTitle(
            widget.isArabic ? 'وسائل الدخول المرتبطة' : 'Linked Sign-In Methods',
            Icons.link_rounded,
            turquoise,
          ),
          _providerTile('Google', Icons.g_mobiledata_rounded, googleLinked, turquoise),
          const Divider(color: Colors.white12),
          _providerTile('Facebook', Icons.facebook_rounded, facebookLinked, turquoise),
          if (widget.authService != null) ...[
            const SizedBox(height: 8),
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                onPressed: () async {
                  await showSocialLinkPopup(context);
                  if (mounted) await _loadAccountSecurity();
                },
                icon: Icon(Icons.link_rounded, color: turquoise),
                label: Text(
                  widget.isArabic ? 'ربط Google أو Facebook بهذا الحساب' : 'Link Google or Facebook to this account',
                  textAlign: TextAlign.center,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _providerTile(
    String name,
    IconData icon,
    bool linked,
    Color turquoise,
  ) {
    return ListTile(
      contentPadding: EdgeInsets.zero,
      minLeadingWidth: 24,
      horizontalTitleGap: 8,
      leading: Icon(icon, color: linked ? turquoise : Colors.white54, size: 28),
      title: Text(
        name,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(color: Colors.white),
      ),
      subtitle: Text(
        linked
            ? (widget.isArabic ? 'مرتبط بالحساب' : 'Linked')
            : (widget.isArabic ? 'غير مرتبط' : 'Not linked'),
        style: TextStyle(color: linked ? turquoise : Colors.white54, fontSize: 12),
      ),
      trailing: OutlinedButton(
        style: OutlinedButton.styleFrom(
          side: BorderSide(color: linked ? Colors.white30 : turquoise),
        ),
        onPressed: () => _handleProviderAction(name, linked),
        child: Text(
          linked
              ? (widget.isArabic ? 'إلغاء الربط' : 'Unlink')
              : (widget.isArabic ? 'ربط' : 'Link'),
          style: TextStyle(color: linked ? Colors.white70 : turquoise),
        ),
      ),
    );
  }

  Widget _buildTwoFactorAndAlertsCard(Color turquoise) {
    final twoFactorEnabled = _data['twoFactorEnabled'] == true;
    final recoveryEmail = _data['recoveryEmail']?.toString() ?? '-';
    final alerts = _listOfMaps('securityAlerts');

    return _glassCard(
      turquoise: turquoise,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _sectionTitle(
            widget.isArabic
                ? 'التحقق بخطوتين والإشعارات الأمنية'
                : '2FA & Security Alerts',
            Icons.security_rounded,
            turquoise,
          ),
          _infoRow(
            widget.isArabic ? 'التحقق بخطوتين' : 'Two-Factor Auth',
            twoFactorEnabled
                ? (widget.isArabic ? 'مفعّل' : 'Enabled')
                : (widget.isArabic ? 'غير مفعّل' : 'Disabled'),
          ),
          _infoRow(
            widget.isArabic ? 'بريد الاسترداد' : 'Recovery Contact',
            recoveryEmail,
          ),
          if (alerts.isNotEmpty) ...[
            const SizedBox(height: 8),
            ...alerts.take(5).map(
                  (a) => Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Row(
                      children: [
                        Icon(
                          Icons.notifications_active_outlined,
                          color: turquoise,
                          size: 16,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            a['message']?.toString() ??
                                a['title']?.toString() ??
                                '-',
                            style: const TextStyle(
                              color: Colors.white70,
                              fontSize: 13,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
          ],
        ],
      ),
    );
  }


  Future<void> _deleteAccount() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(widget.isArabic ? 'حذف الحساب نهائياً؟' : 'Delete account permanently?'),
        content: Text(widget.isArabic
            ? 'سيُحذف حسابك وبياناتك ولا يمكن التراجع.'
            : 'Your account and data will be deleted and cannot be restored.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: Text(widget.isArabic ? 'إلغاء' : 'Cancel')),
          TextButton(onPressed: () => Navigator.pop(context, true), child: Text(widget.isArabic ? 'حذف نهائي' : 'Delete')),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _busyAction = true);
    try {
      // Remove this device's push token while the session is still valid;
      // silent on failure (server also drops push_devices on deletion).
      await PushNotificationService.shared.unregister();
      final response = await http
          .delete(Uri.parse('$_baseUrl/api/account'),
              headers: await _headers(), body: jsonEncode({'confirm': 'DELETE'}))
          .timeout(const Duration(seconds: 20));
      final body = _safeDecode(response.body);
      if (response.statusCode < 200 || response.statusCode >= 300 || body?['ok'] != true) {
        // Pending or not configured on the server: the account still
        // exists, so keep the local session and say so plainly.
        final pending = body?['pending'] == true;
        if (mounted) {
          _showSnack(
            pending
                ? (widget.isArabic
                    ? 'حذف الحساب معلّق من جهة الخادم ولم يكتمل بعد. حاول مرة أخرى لاحقاً.'
                    : 'Account deletion is pending on the server and not complete yet. Please try again later.')
                : (widget.isArabic ? 'تعذر حذف الحساب' : 'Could not delete account'),
            isError: true,
          );
        }
        return;
      }
      // Deletion succeeded: end the local session and return to sign-in.
      // The auth-state listener in main clears the member user, which
      // swaps the home screen back to the login screen.
      final authService = widget.authService ?? SupabaseAuthService.instance;
      try {
        await authService.signOut();
      } catch (_) {
        // The account is already gone server-side; local cleanup below
        // still removes any stored tokens.
      }
      const storage = FlutterSecureStorage();
      for (final key in const [
        'halaa_auth_token',
        'auth_token',
        'access_token',
        'token',
      ]) {
        try {
          await storage.delete(key: key);
        } catch (_) {}
      }
      _resolvedToken = null;
      if (mounted) {
        final onAccountDeleted = widget.onAccountDeleted;
        _showSnack(widget.isArabic ? 'تم حذف الحساب' : 'Account deleted');
        Navigator.of(context).popUntil((route) => route.isFirst);
        // Clears the member user in main so the first route is sign-in,
        // including central-admin sessions with no Supabase auth event.
        onAccountDeleted?.call();
      }
    } catch (_) {
      if (mounted) _showSnack(widget.isArabic ? 'تعذر حذف الحساب' : 'Could not delete account', isError: true);
    } finally {
      if (mounted) setState(() => _busyAction = false);
    }
  }

  Widget _buildSessionsCard(Color turquoise) {
    final sessions = _listOfMaps('activeSessions');

    return _glassCard(
      turquoise: turquoise,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _sectionTitle(
            widget.isArabic ? 'الجلسات النشطة' : 'Active Sessions',
            Icons.devices_rounded,
            turquoise,
          ),
          Align(
            alignment: AlignmentDirectional.centerEnd,
            child: TextButton(
              onPressed: _busyAction ? null : _revokeAllSessions,
              child: Text(
                widget.isArabic ? 'تسجيل الخروج من الكل' : 'Sign out all',
                style: TextStyle(color: turquoise, fontSize: 12),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Align(
            alignment: AlignmentDirectional.centerEnd,
            child: TextButton(
              onPressed: _busyAction ? null : _deleteAccount,
              child: Text(
                widget.isArabic ? 'حذف الحساب نهائياً' : 'Delete account permanently',
                style: const TextStyle(color: Colors.redAccent, fontSize: 12),
              ),
            ),
          ),
          if (sessions.isEmpty)
            Text(
              widget.isArabic
                  ? 'لا توجد جلسات نشطة أخرى.'
                  : 'No other active sessions.',
              style: const TextStyle(color: Colors.white60, fontSize: 13),
            )
          else
            ...sessions.map((s) {
              final id = s['id']?.toString() ?? s['sessionId']?.toString() ?? '';
              final device = s['device']?.toString() ??
                  s['userAgent']?.toString() ??
                  'Device';
              final location = s['location']?.toString() ?? s['ip']?.toString() ?? '';
              final isCurrent = s['current'] == true;
              return ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(device, style: const TextStyle(color: Colors.white)),
                subtitle: Text(
                  location,
                  style: const TextStyle(color: Colors.white60, fontSize: 12),
                ),
                trailing: isCurrent
                    ? _statusChip(true, turquoise)
                    : IconButton(
                        onPressed:
                            (_busyAction || id.isEmpty) ? null : () => _revokeSession(id),
                        icon: const Icon(
                          Icons.logout_rounded,
                          color: Colors.redAccent,
                        ),
                      ),
              );
            }),
        ],
      ),
    );
  }

  Widget _buildDevicesAndLoginsCard(Color turquoise) {
    final devices = _listOfMaps('connectedDevices');
    final logins = _listOfMaps('loginHistory');

    return _glassCard(
      turquoise: turquoise,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _sectionTitle(
            widget.isArabic
                ? 'الأجهزة وسجل تسجيل الدخول'
                : 'Connected Devices & Login History',
            Icons.history_rounded,
            turquoise,
          ),
          if (devices.isNotEmpty)
            Text(
              widget.isArabic
                  ? 'الأجهزة المتصلة (${devices.length})'
                  : 'Connected Devices (${devices.length})',
              style: TextStyle(color: turquoise, fontSize: 13),
            ),
          ...devices.take(5).map(
                (d) => Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    '• ${d['name'] ?? d['device'] ?? 'Device'}',
                    style: const TextStyle(color: Colors.white70, fontSize: 13),
                  ),
                ),
              ),
          if (logins.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text(
              widget.isArabic ? 'أحدث عمليات الدخول' : 'Recent Logins',
              style: TextStyle(color: turquoise, fontSize: 13),
            ),
            ...logins.take(5).map(
                  (l) => Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(
                      '• ${l['timestamp'] ?? l['createdAt'] ?? ''} — ${l['device'] ?? l['ip'] ?? ''}',
                      style: const TextStyle(color: Colors.white70, fontSize: 12),
                    ),
                  ),
                ),
          ],
          if (devices.isEmpty && logins.isEmpty)
            Text(
              widget.isArabic ? 'لا يوجد سجل متاح حاليًا.' : 'No history available.',
              style: const TextStyle(color: Colors.white60, fontSize: 13),
            ),
        ],
      ),
    );
  }

  Widget _buildRecoveryCard(Color turquoise) {
    return _glassCard(
      turquoise: turquoise,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _sectionTitle(
            widget.isArabic
                ? 'تغيير كلمة المرور واستعادة الحساب'
                : 'Password & Account Recovery',
            Icons.lock_reset_rounded,
            turquoise,
          ),
          TextField(
            controller: _recoveryTargetCtrl,
            style: const TextStyle(color: Colors.white),
            decoration: InputDecoration(
              labelText: widget.isArabic
                  ? 'البريد الإلكتروني أو الهاتف الموثّق'
                  : 'Email or verified phone',
              labelStyle: const TextStyle(color: Colors.white60),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: BorderSide(color: turquoise.withValues(alpha: 0.35)),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: BorderSide(color: turquoise),
              ),
            ),
          ),
          const SizedBox(height: 10),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton(
              style: OutlinedButton.styleFrom(
                side: BorderSide(color: turquoise),
              ),
              onPressed: _busyAction ? null : _requestRecoveryCode,
              child: Text(
                widget.isArabic ? 'طلب رمز التحقق' : 'Request Verification Code',
                style: TextStyle(color: turquoise),
              ),
            ),
          ),
          if (_recoveryCodeRequested) ...[
            const SizedBox(height: 12),
            TextField(
              controller: _otpCtrl,
              style: const TextStyle(color: Colors.white),
              decoration: InputDecoration(
                labelText: widget.isArabic ? 'رمز التحقق' : 'Verification Code',
                labelStyle: const TextStyle(color: Colors.white60),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: BorderSide(color: turquoise.withValues(alpha: 0.35)),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: BorderSide(color: turquoise),
                ),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _newPasswordCtrl,
              obscureText: _obscurePassword,
              style: const TextStyle(color: Colors.white),
              decoration: InputDecoration(
                labelText:
                    widget.isArabic ? 'كلمة المرور الجديدة' : 'New Password',
                labelStyle: const TextStyle(color: Colors.white60),
                suffixIcon: IconButton(
                  icon: Icon(
                    _obscurePassword ? Icons.visibility_off : Icons.visibility,
                    color: Colors.white60,
                  ),
                  onPressed: () =>
                      setState(() => _obscurePassword = !_obscurePassword),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: BorderSide(color: turquoise.withValues(alpha: 0.35)),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: BorderSide(color: turquoise),
                ),
              ),
            ),
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                style: FilledButton.styleFrom(backgroundColor: turquoise),
                onPressed: _busyAction ? null : _completeRecovery,
                child: Text(
                  widget.isArabic ? 'تأكيد وتحديث' : 'Confirm & Update',
                  style: const TextStyle(color: Colors.black),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
