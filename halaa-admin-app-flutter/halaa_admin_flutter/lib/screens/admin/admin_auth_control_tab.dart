import 'dart:convert';
import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;

class AdminAuthControlTab extends StatefulWidget {
  final String apiBaseUrl;
  final String adminBearerToken;

  const AdminAuthControlTab({
    super.key,
    required this.apiBaseUrl,
    required this.adminBearerToken,
  });

  @override
  State<AdminAuthControlTab> createState() => _AdminAuthControlTabState();
}

class _AdminAuthControlTabState extends State<AdminAuthControlTab> {
  final TextEditingController _searchCtrl = TextEditingController();
  bool _loadingOverview = false;
  bool _loadingSearch = false;
  bool _savingSettings = false;
  bool _actionLoading = false;
  String? _errorMessage;

  Map<String, dynamic> _overview = {};
  List<dynamic> _recentFailures = [];
  List<dynamic> _searchResults = [];

  final Map<String, bool> _methods = {
    'email': true,
    'username': true,
    'phone': true,
    'google': true,
    'facebook': false,
    'guest': true,
  };

  static const Map<String, String> _methodLabels = {
    'email': 'البريد الإلكتروني (Email)',
    'username': 'اسم المستخدم (Username)',
    'phone': 'رقم الهاتف (Phone)',
    'google': 'حساب Google',
    'facebook': 'حساب Facebook',
    'guest': 'الدخول كزائر (Guest)',
  };

  Map<String, String> get _headers => {
    'Content-Type': 'application/json',
    if (widget.adminBearerToken.trim().isNotEmpty)
      'Authorization': 'Bearer ${widget.adminBearerToken.trim()}',
  };

  String get _base => widget.apiBaseUrl.replaceAll(RegExp(r'/+$'), '');

  @override
  void initState() {
    super.initState();
    _loadOverview();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  void _showSnack(String message, {bool isError = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: isError ? Colors.red.shade700 : Colors.green.shade700,
      ),
    );
  }

  Future<void> _loadOverview() async {
    setState(() {
      _loadingOverview = true;
      _errorMessage = null;
    });
    try {
      final uri = Uri.parse('$_base/api/admin/auth/overview');
      final res = await http.get(uri, headers: _headers);
      if (res.statusCode >= 200 && res.statusCode < 300) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        final settings = (data['settings'] as Map<String, dynamic>?) ??
            (data['methods'] as Map<String, dynamic>?) ??
            {};
        setState(() {
          _overview = data;
          _recentFailures = (data['failedAttempts'] as List<dynamic>?) ??
              (data['recentFailures'] as List<dynamic>?) ??
              [];
          for (final key in _methods.keys.toList()) {
            if (settings.containsKey(key)) {
              _methods[key] = settings[key] == true;
            }
          }
        });
      } else {
        setState(() => _errorMessage = 'فشل تحميل نظرة المصادقة (${res.statusCode})');
      }
    } catch (e) {
      setState(() => _errorMessage = 'خطأ في الاتصال: $e');
    } finally {
      if (mounted) setState(() => _loadingOverview = false);
    }
  }

  Future<void> _saveSettings() async {
    setState(() => _savingSettings = true);
    try {
      final uri = Uri.parse('$_base/api/admin/auth/settings');
      final res = await http.post(
        uri,
        headers: _headers,
        body: jsonEncode({'methods': _methods, ..._methods}),
      );
      if (res.statusCode >= 200 && res.statusCode < 300) {
        _showSnack('تم حفظ إعدادات طرق الدخول بنجاح');
        await _loadOverview();
      } else {
        _showSnack('تعذر حفظ الإعدادات (${res.statusCode})', isError: true);
      }
    } catch (e) {
      _showSnack('خطأ أثناء الحفظ: $e', isError: true);
    } finally {
      if (mounted) setState(() => _savingSettings = false);
    }
  }

  Future<void> _searchUsers() async {
    final q = _searchCtrl.text.trim();
    if (q.isEmpty) return;
    setState(() {
      _loadingSearch = true;
      _errorMessage = null;
    });
    try {
      final uri = Uri.parse('$_base/api/admin/auth/search')
          .replace(queryParameters: {'q': q});
      final res = await http.get(uri, headers: _headers);
      if (res.statusCode >= 200 && res.statusCode < 300) {
        final decoded = jsonDecode(res.body);
        List<dynamic> items = [];
        if (decoded is List) {
          items = decoded;
        } else if (decoded is Map<String, dynamic>) {
          items = (decoded['users'] as List<dynamic>?) ??
              (decoded['results'] as List<dynamic>?) ??
              (decoded['user'] != null ? [decoded['user']] : []);
        }
        setState(() => _searchResults = items);
      } else {
        _showSnack('فشل البحث (${res.statusCode})', isError: true);
      }
    } catch (e) {
      _showSnack('خطأ في البحث: $e', isError: true);
    } finally {
      if (mounted) setState(() => _loadingSearch = false);
    }
  }

  Future<void> _revokeAllSessions(String userId) async {
    setState(() => _actionLoading = true);
    try {
      final uri = Uri.parse('$_base/api/auth/sessions/revoke-all');
      final res = await http.post(
        uri,
        headers: _headers,
        body: jsonEncode({'userId': userId, 'user_id': userId}),
      );
      if (res.statusCode >= 200 && res.statusCode < 300) {
        _showSnack('تم إلغاء جميع جلسات المستخدم بنجاح');
        await _searchUsers();
      } else {
        _showSnack('فشل إلغاء الجلسات (${res.statusCode})', isError: true);
      }
    } catch (e) {
      _showSnack('خطأ: $e', isError: true);
    } finally {
      if (mounted) setState(() => _actionLoading = false);
    }
  }

  Future<void> _restrictUser(String userId, String action) async {
    setState(() => _actionLoading = true);
    try {
      final uri = Uri.parse('$_base/api/admin/auth/restrict');
      final res = await http.post(
        uri,
        headers: _headers,
        body: jsonEncode({
          'userId': userId,
          'user_id': userId,
          'action': action,
        }),
      );
      if (res.statusCode >= 200 && res.statusCode < 300) {
        _showSnack('تم تنفيذ الإجراء ($action) بنجاح');
        await _searchUsers();
      } else {
        _showSnack('فشل تنفيذ الإجراء (${res.statusCode})', isError: true);
      }
    } catch (e) {
      _showSnack('خطأ: $e', isError: true);
    } finally {
      if (mounted) setState(() => _actionLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final cs = theme.colorScheme;
    final stats = (_overview['stats'] as Map<String, dynamic>?) ?? _overview;
    final successCount = stats['successCount'] ?? stats['loginSuccess'] ?? 0;
    final failCount = stats['failureCount'] ?? stats['loginFailed'] ?? 0;
    final lockedCount = stats['restrictedCount'] ?? stats['bannedUsers'] ?? 0;

    return RefreshIndicator(
      onRefresh: _loadOverview,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            children: [
              Icon(Icons.verified_user_rounded, color: cs.primary),
              const SizedBox(width: 8),
              Text(
                'إدارة الحسابات والمصادقة',
                style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold),
              ),
              const Spacer(),
              IconButton(
                onPressed: _loadingOverview ? null : _loadOverview,
                icon: const Icon(Icons.refresh_rounded),
                tooltip: 'تحديث',
              ),
            ],
          ),
          if (_errorMessage != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Card(
                color: cs.errorContainer,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(_errorMessage!, style: TextStyle(color: cs.onErrorContainer)),
                ),
              ),
            ),
          const SizedBox(height: 12),
          if (_loadingOverview)
            const LinearProgressIndicator()
          else
            Wrap(
              spacing: 12,
              runSpacing: 12,
              children: [
                _statCard(theme, 'عمليات الدخول الناجحة', '$successCount', Icons.check_circle_outline, Colors.green),
                _statCard(theme, 'المحاولات الفاشلة', '$failCount', Icons.error_outline, Colors.orange),
                _statCard(theme, 'الحسابات المقيدة', '$lockedCount', Icons.block_rounded, Colors.red),
              ],
            ),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('طرق تسجيل الدخول المفعّلة', style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold)),
                  const SizedBox(height: 8),
                  ..._methods.keys.map((key) => SwitchListTile(
                    title: Text(_methodLabels[key] ?? key),
                    value: _methods[key] ?? false,
                    onChanged: _savingSettings ? null : (val) => setState(() => _methods[key] = val),
                  )),
                  const SizedBox(height: 8),
                  Align(
                    alignment: AlignmentDirectional.centerEnd,
                    child: FilledButton.icon(
                      onPressed: _savingSettings ? null : _saveSettings,
                      icon: const Icon(Icons.save_rounded),
                      label: Text(_savingSettings ? 'جاري الحفظ...' : 'حفظ إعدادات المصادقة'),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('البحث عن مستخدم وإدارة الجلسات', style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold)),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _searchCtrl,
                          decoration: const InputDecoration(
                            hintText: 'ابحث بالبريد أو الهاتف أو اسم المستخدم أو المعرف...',
                            prefixIcon: Icon(Icons.search),
                            border: OutlineInputBorder(),
                          ),
                          onSubmitted: (_) => _searchUsers(),
                        ),
                      ),
                      const SizedBox(width: 8),
                      FilledButton(
                        onPressed: _loadingSearch ? null : _searchUsers,
                        child: const Text('بحث'),
                      ),
                    ],
                  ),
                  if (_loadingSearch) ...[
                    const SizedBox(height: 12),
                    const LinearProgressIndicator(),
                  ],
                  const SizedBox(height: 12),
                  ..._searchResults.map((raw) {
                    final user = Map<String, dynamic>.from(raw as Map);
                    user.remove('password');
                    user.remove('passwordHash');
                    user.remove('password_hash');
                    final uid = '${user['id'] ?? user['userId'] ?? user['_id'] ?? ''}';
                    final name = '${user['username'] ?? user['displayName'] ?? user['name'] ?? uid}';
                    final status = '${user['status'] ?? (user['isBanned'] == true ? 'banned' : 'active')}';
                    final linked = (user['linkedAccounts'] as List<dynamic>?) ??
                        (user['providers'] as List<dynamic>?) ??
                        [];
                    final verifications = (user['verifications'] as Map<String, dynamic>?) ?? {};
                    final sessions = (user['activeSessions'] as List<dynamic>?) ??
                        (user['sessions'] as List<dynamic>?) ??
                        [];
                    return Card(
                      margin: const EdgeInsets.only(bottom: 12),
                      color: cs.surfaceContainerHighest.withValues(alpha: 0.4),
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text('$name ($uid)', style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.bold)),
                                ),
                                Chip(label: Text('الحالة: $status')),
                              ],
                            ),
                            if (user['email'] != null) Text('البريد: ${user['email']}'),
                            if (user['phone'] != null) Text('الهاتف: ${user['phone']}'),
                            if (linked.isNotEmpty)
                              Padding(
                                padding: const EdgeInsets.only(top: 6),
                                child: Wrap(
                                  spacing: 6,
                                  children: linked.map((a) => Chip(label: Text('$a'))).toList(),
                                ),
                              ),
                            if (verifications.isNotEmpty)
                              Padding(
                                padding: const EdgeInsets.only(top: 6),
                                child: Wrap(
                                  spacing: 6,
                                  children: verifications.entries
                                      .map((e) => Chip(label: Text('${e.key}: ${e.value == true ? 'موثق' : 'غير موثق'}')))
                                      .toList(),
                                ),
                              ),
                            const SizedBox(height: 6),
                            Text('الجلسات النشطة: ${sessions.length}', style: theme.textTheme.bodyMedium),
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: [
                                OutlinedButton.icon(
                                  onPressed: _actionLoading || uid.isEmpty ? null : () => _revokeAllSessions(uid),
                                  icon: const Icon(Icons.logout_rounded),
                                  label: const Text('إلغاء جميع الجلسات'),
                                ),
                                OutlinedButton.icon(
                                  onPressed: _actionLoading || uid.isEmpty ? null : () => _restrictUser(uid, 'suspend'),
                                  icon: const Icon(Icons.pause_circle_outline),
                                  label: const Text('إيقاف مؤقت'),
                                ),
                                OutlinedButton.icon(
                                  onPressed: _actionLoading || uid.isEmpty ? null : () => _restrictUser(uid, 'ban'),
                                  icon: const Icon(Icons.block_rounded),
                                  label: const Text('حظر'),
                                ),
                                FilledButton.icon(
                                  onPressed: _actionLoading || uid.isEmpty ? null : () => _restrictUser(uid, 'unrestrict'),
                                  icon: const Icon(Icons.lock_open_rounded),
                                  label: const Text('رفع التقييد'),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    );
                  }),
                ],
              ),
            ),
          ),
          if (_recentFailures.isNotEmpty) ...[
            const SizedBox(height: 16),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('أحدث محاولات الدخول الفاشلة', style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold)),
                    const SizedBox(height: 8),
                    ..._recentFailures.take(10).map((item) {
                      final m = item is Map ? item : {'detail': '$item'};
                      return ListTile(
                        dense: true,
                        leading: const Icon(Icons.warning_amber_rounded, color: Colors.orange),
                        title: Text('${m['identifier'] ?? m['email'] ?? m['reason'] ?? 'محاولة فاشلة'}'),
                        subtitle: Text('${m['ip'] ?? ''} ${m['createdAt'] ?? m['timestamp'] ?? ''}'),
                      );
                    }),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _statCard(ThemeData theme, String title, String value, IconData icon, Color color) {
    return SizedBox(
      width: 220,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              CircleAvatar(
                backgroundColor: color.withValues(alpha: 0.15),
                child: Icon(icon, color: color),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(value, style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold)),
                    Text(title, style: theme.textTheme.bodySmall),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
