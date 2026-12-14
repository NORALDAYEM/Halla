import 'package:material_ui/material_ui.dart';
import '../../core/api/halaa_central_admin_api.dart';
class AdminRbacControlScreen extends StatefulWidget {
  final HalaaCentralAdminApi api;

  const AdminRbacControlScreen({super.key, required this.api});

  @override
  State<AdminRbacControlScreen> createState() => _AdminRbacControlScreenState();
}

class _AdminRbacControlScreenState extends State<AdminRbacControlScreen> {
  bool _loading = true;
  bool _saving = false;
  String? _error;

  List<Map<String, dynamic>> _flags = [];
  List<String> _sections = [];
  List<String> _operations = [];
  List<Map<String, dynamic>> _roles = [];

  String? _selectedRoleKey;
  final TextEditingController _roleNameCtrl = TextEditingController();
  final TextEditingController _roleDescCtrl = TextEditingController();
  Map<String, Set<String>> _editingPerms = {};

  static const Map<String, Map<String, String>> _flagMeta = {
    'registration': {
      'title': 'التسجيل',
      'desc': 'تفعيل أو إيقاف تسجيل الحسابات الجديدة في التطبيق.',
      'warn': 'إيقاف التسجيل يمنع انضمام أي مستخدمين جدد فوراً.',
    },
    'voice_rooms': {
      'title': 'الغرف الصوتية',
      'desc': 'التحكم في إنشاء وتشغيل الغرف الصوتية المباشرة.',
      'warn': 'التعطيل سيوقف فتح غرف صوتية جديدة في النظام.',
    },
    'gifts': {
      'title': 'الهدايا',
      'desc': 'تفعيل أو إيقاف إرسال واستلام الهدايا داخل الغرف.',
      'warn': 'تعطيل الهدايا يؤثر مباشرة على الإيرادات والعملات.',
    },
    'transfers': {
      'title': 'التحويلات',
      'desc': 'التحكم في تحويل الرصيد والنقاط بين المستخدمين.',
      'warn': 'إيقاف التحويلات يجمّد جميع عمليات التحويل الفورية.',
    },
    'store': {
      'title': 'المتجر',
      'desc': 'تفعيل أو إيقاف متجر العناصر والإطارات والمقتنيات.',
      'warn': 'التعطيل يخفي عمليات الشراء من المتجر مؤقتاً.',
    },
    'tasks': {
      'title': 'المهام',
      'desc': 'التحكم في نظام المهام اليومية والمكافآت.',
      'warn': 'إيقاف المهام يمنع احتساب التقدم والمكافآت.',
    },
    'events': {
      'title': 'الفعاليات',
      'desc': 'تفعيل أو إيقاف الفعاليات والمسابقات الموسمية.',
      'warn': 'التعطيل يوقف المشاركة في الفعاليات الجارية.',
    },
    'maintenance_mode': {
      'title': 'وضع الصيانة',
      'desc': 'تفعيل وضع الصيانة الشامل للتطبيق.',
      'warn': 'تحذير حرج: تفعيل وضع الصيانة يمنع المستخدمين من دخول التطبيق!',
    },
    'messages': {
      'title': 'الرسائل',
      'desc': 'التحكم في نظام المحادثات والرسائل الخاصة.',
      'warn': 'تعطيل الرسائل يوقف التواصل النصي بين المستخدمين.',
    },
    'notifications': {
      'title': 'الإشعارات',
      'desc': 'تفعيل أو إيقاف إرسال الإشعارات الفورية والتنبيهات.',
      'warn': 'التعطيل يوقف وصول التنبيهات المهمة للمستخدمين.',
    },
  };

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  @override
  void dispose() {
    _roleNameCtrl.dispose();
    _roleDescCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        widget.api.listFeatureFlags(),
        widget.api.getRbacCatalog(),
        widget.api.listRbacRoles(),
      ]);

      final flagsRes = results[0];
      final catalogRes = results[1];
      final rolesRes = results[2];

      final rawFlags = (flagsRes['flags'] ?? flagsRes['items'] ?? []) as List;
      final catalogObj = catalogRes['catalog'] is Map<String, dynamic>
          ? catalogRes['catalog'] as Map<String, dynamic>
          : catalogRes;
      final rawSections = (catalogObj['sections'] ?? []) as List;
      final rawOps = (catalogObj['operations'] ?? []) as List;
      final rawRoles = (rolesRes['roles'] ?? rolesRes['items'] ?? []) as List;

      final parsedFlags = rawFlags.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
      final parsedRoles = rawRoles.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();

      setState(() {
        _flags = parsedFlags;
        _sections = rawSections.map((e) => e.toString()).toList();
        _operations = rawOps.map((e) => e.toString()).toList();
        _roles = parsedRoles;
        _loading = false;
      });

      if (_roles.isNotEmpty) {
        final keepKey = _selectedRoleKey != null &&
                _roles.any((r) => _roleKeyOf(r) == _selectedRoleKey)
            ? _selectedRoleKey!
            : _roleKeyOf(_roles.first);
        _selectRole(keepKey);
      }
    } catch (e) {
      setState(() {
        _error = 'تعذر تحميل البيانات: $e';
        _loading = false;
      });
    }
  }

  String _roleKeyOf(Map<String, dynamic> role) =>
      (role['role_key'] ?? role['code'] ?? role['key'] ?? '').toString();

  bool _isProtectedRole(Map<String, dynamic>? role) {
    if (role == null) return false;
    final key = _roleKeyOf(role);
    return key == 'super_admin' || role['is_protected'] == true || role['is_protected'] == 1;
  }

  Map<String, dynamic>? get _selectedRole {
    if (_selectedRoleKey == null) return null;
    for (final r in _roles) {
      if (_roleKeyOf(r) == _selectedRoleKey) return r;
    }
    return null;
  }

  void _selectRole(String roleKey) {
    Map<String, dynamic>? role;
    for (final r in _roles) {
      if (_roleKeyOf(r) == roleKey) {
        role = r;
        break;
      }
    }
    if (role == null) return;

    final perms = <String, Set<String>>{};
    final rawPerms = role['permissions'];
    if (rawPerms is Map) {
      rawPerms.forEach((k, v) {
        if (v is List) {
          perms[k.toString()] = v.map((e) => e.toString()).toSet();
        }
      });
    } else if (rawPerms is List) {
      for (final item in rawPerms) {
        if (item is Map) {
          final sec = (item['section'] ?? '').toString();
          final op = (item['operation'] ?? '').toString();
          final allowed = item['allowed'] == null || item['allowed'] == true || item['allowed'] == 1;
          if (sec.isNotEmpty && op.isNotEmpty && allowed) {
            perms.putIfAbsent(sec, () => <String>{}).add(op);
          }
        } else if (item is String && item.contains(':')) {
          final parts = item.split(':');
          if (parts.length >= 2) {
            perms.putIfAbsent(parts[0], () => <String>{}).add(parts[1]);
          }
        }
      }
    }

    setState(() {
      _selectedRoleKey = roleKey;
      _roleNameCtrl.text = (role!['name'] ?? roleKey).toString();
      _roleDescCtrl.text = (role['description'] ?? '').toString();
      _editingPerms = perms;
    });
  }

  void _showSnack(String msg, {bool isError = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(msg),
        backgroundColor: isError ? Colors.red.shade700 : Colors.green.shade700,
      ),
    );
  }

  Future<void> _toggleFeatureFlag(Map<String, dynamic> flag, bool newValue) async {
    final flagKey = (flag['flag_key'] ?? flag['key'] ?? '').toString();
    final meta = _flagMeta[flagKey];
    final title = meta?['title'] ?? flagKey;
    final reasonCtrl = TextEditingController();

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: Text('تأكيد ${newValue ? "تفعيل" : "إيقاف"}: $title'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(meta?['warn'] ?? 'سيتم تطبيق هذا التغيير على مستوى المنصة فوراً.'),
              const SizedBox(height: 12),
              TextField(
                controller: reasonCtrl,
                maxLines: 2,
                decoration: const InputDecoration(
                  labelText: 'سبب التغيير (إلزامي)',
                  hintText: 'أدخل سبب تعديل هذا المفتاح...',
                  border: OutlineInputBorder(),
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('إلغاء'),
            ),
            ElevatedButton(
              onPressed: () {
                if (reasonCtrl.text.trim().isEmpty) return;
                Navigator.pop(ctx, true);
              },
              child: const Text('تأكيد الحفظ'),
            ),
          ],
        ),
      ),
    );

    if (confirmed != true) return;
    final reason = reasonCtrl.text.trim();
    if (reason.isEmpty) return;

    setState(() => _saving = true);
    try {
      await widget.api.setFeatureFlag(
        flagKey: flagKey,
        enabled: newValue,
        reason: reason,
      );
      _showSnack('تم تحديث مفتاح "$title" بنجاح');
      await _loadAll();
    } catch (e) {
      _showSnack('فشل تحديث المفتاح: $e', isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _saveCurrentRole() async {
    final role = _selectedRole;
    if (_selectedRoleKey == null || _isProtectedRole(role)) {
      _showSnack('دور super_admin محمي ولا يمكن تعديله.', isError: true);
      return;
    }

    final permsPayload = [
      for (final section in _sections)
        for (final operation in _operations)
          {
            'section': section,
            'operation': operation,
            'allowed': _editingPerms[section]?.contains(operation) ?? false,
          },
    ];

    setState(() => _saving = true);
    try {
      await widget.api.saveRbacRole({
        'role_key': _selectedRoleKey,
        'name': _roleNameCtrl.text.trim(),
        'description': _roleDescCtrl.text.trim(),
        'permissions': permsPayload,
      });
      _showSnack('تم حفظ صلاحيات الدور بنجاح');
      await _loadAll();
    } catch (e) {
      _showSnack('فشل حفظ الدور: $e', isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _openCreateRoleDialog() async {
    final keyCtrl = TextEditingController();
    final nameCtrl = TextEditingController();
    final descCtrl = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('إنشاء دور جديد'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: keyCtrl,
                  decoration: const InputDecoration(
                    labelText: 'معرّف الدور (بالإنجليزية، مثال: room_supervisor)',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: nameCtrl,
                  decoration: const InputDecoration(
                    labelText: 'اسم الدور',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: descCtrl,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    labelText: 'وصف الدور',
                    border: OutlineInputBorder(),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('إلغاء')),
            ElevatedButton(
              onPressed: () {
                if (keyCtrl.text.trim().isEmpty || nameCtrl.text.trim().isEmpty) return;
                Navigator.pop(ctx, true);
              },
              child: const Text('إنشاء'),
            ),
          ],
        ),
      ),
    );

    if (ok != true) return;
    setState(() => _saving = true);
    try {
      final newKey = keyCtrl.text.trim();
      await widget.api.saveRbacRole({
        'role_key': newKey,
        'name': nameCtrl.text.trim(),
        'description': descCtrl.text.trim(),
        'permissions': <Map<String, dynamic>>[],
      });
      _selectedRoleKey = newKey;
      _showSnack('تم إنشاء الدور الجديد بنجاح');
      await _loadAll();
    } catch (e) {
      _showSnack('تعذر إنشاء الدور: $e', isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _openCloneRoleDialog() async {
    if (_selectedRoleKey == null) return;
    final keyCtrl = TextEditingController(text: '${_selectedRoleKey}_copy');
    final nameCtrl = TextEditingController(text: '${_roleNameCtrl.text} (نسخة)');
    final descCtrl = TextEditingController(text: _roleDescCtrl.text);

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: Text('نسخ الدور: $_selectedRoleKey'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: keyCtrl,
                  decoration: const InputDecoration(labelText: 'المعرّف الجديد', border: OutlineInputBorder()),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: nameCtrl,
                  decoration: const InputDecoration(labelText: 'الاسم الجديد', border: OutlineInputBorder()),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: descCtrl,
                  decoration: const InputDecoration(labelText: 'الوصف', border: OutlineInputBorder()),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('إلغاء')),
            ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('نسخ الدور')),
          ],
        ),
      ),
    );

    if (ok != true) return;
    setState(() => _saving = true);
    try {
      await widget.api.cloneRbacRole({
        'source_role_key': _selectedRoleKey,
        'target_role_key': keyCtrl.text.trim(),
        'name': nameCtrl.text.trim(),
        'description': descCtrl.text.trim(),
      });
      _selectedRoleKey = keyCtrl.text.trim();
      _showSnack('تم نسخ الدور بنجاح');
      await _loadAll();
    } catch (e) {
      _showSnack('فشل نسخ الدور: $e', isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _openCompareRolesDialog() async {
    if (_roles.length < 2) return;
    String roleA = _roleKeyOf(_roles.first);
    String roleB = _roleKeyOf(_roles[1]);
    Map<String, dynamic>? result;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => Directionality(
          textDirection: TextDirection.rtl,
          child: AlertDialog(
            title: const Text('مقارنة دورين'),
            content: SizedBox(
              width: 520,
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    DropdownButtonFormField<String>(
                      initialValue: roleA,
                      decoration: const InputDecoration(labelText: 'الدور الأول', border: OutlineInputBorder()),
                      items: _roles.map((r) {
                        final k = _roleKeyOf(r);
                        return DropdownMenuItem(value: k, child: Text('${r['name'] ?? k} ($k)'));
                      }).toList(),
                      onChanged: (v) => setLocal(() => roleA = v ?? roleA),
                    ),
                    const SizedBox(height: 10),
                    DropdownButtonFormField<String>(
                      initialValue: roleB,
                      decoration: const InputDecoration(labelText: 'الدور الثاني', border: OutlineInputBorder()),
                      items: _roles.map((r) {
                        final k = _roleKeyOf(r);
                        return DropdownMenuItem(value: k, child: Text('${r['name'] ?? k} ($k)'));
                      }).toList(),
                      onChanged: (v) => setLocal(() => roleB = v ?? roleB),
                    ),
                    const SizedBox(height: 12),
                    ElevatedButton.icon(
                      onPressed: () async {
                        try {
                          final res = await widget.api.compareRbacRoles(roleA, roleB);
                          setLocal(() => result = res);
                        } catch (e) {
                          _showSnack('فشلت المقارنة: $e', isError: true);
                        }
                      },
                      icon: const Icon(Icons.compare_arrows),
                      label: const Text('عرض الاختلافات'),
                    ),
                    if (result != null) ...[
                      const Divider(height: 20),
                      Text('صلاحيات مشتركة: ${(result!['shared'] as List?)?.length ?? 0}'),
                      const SizedBox(height: 6),
                      Text('في $roleA فقط (${(result!['onlyInA'] as List?)?.length ?? 0}):',
                          style: const TextStyle(fontWeight: FontWeight.bold)),
                      Text(((result!['onlyInA'] as List?) ?? []).take(20).join('، ')),
                      const SizedBox(height: 6),
                      Text('في $roleB فقط (${(result!['onlyInB'] as List?)?.length ?? 0}):',
                          style: const TextStyle(fontWeight: FontWeight.bold)),
                      Text(((result!['onlyInB'] as List?) ?? []).take(20).join('، ')),
                    ],
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('إغلاق')),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _openAssignScopeDialog() async {
    final adminIdCtrl = TextEditingController();
    final targetCtrl = TextEditingController();
    final startsCtrl = TextEditingController();
    final expiresCtrl = TextEditingController();
    String scopeType = 'global';
    String roleKey = _selectedRoleKey ?? (_roles.isNotEmpty ? _roleKeyOf(_roles.first) : '');

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => Directionality(
          textDirection: TextDirection.rtl,
          child: AlertDialog(
            title: const Text('تعيين نطاق زمني / مكاني'),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(
                    controller: adminIdCtrl,
                    decoration: const InputDecoration(labelText: 'معرّف المشرف (admin_id)', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    initialValue: roleKey.isEmpty ? null : roleKey,
                    decoration: const InputDecoration(labelText: 'الدور', border: OutlineInputBorder()),
                    items: _roles.map((r) {
                      final k = _roleKeyOf(r);
                      return DropdownMenuItem(value: k, child: Text('${r['name'] ?? k} ($k)'));
                    }).toList(),
                    onChanged: (v) => setLocal(() => roleKey = v ?? roleKey),
                  ),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    initialValue: scopeType,
                    decoration: const InputDecoration(labelText: 'نوع النطاق المكاني', border: OutlineInputBorder()),
                    items: const [
                      DropdownMenuItem(value: 'global', child: Text('شامل (global)')),
                      DropdownMenuItem(value: 'section', child: Text('قسم محدد (section)')),
                      DropdownMenuItem(value: 'room', child: Text('غرفة محددة (room)')),
                      DropdownMenuItem(value: 'user_group', child: Text('مجموعة مستخدمين (user_group)')),
                    ],
                    onChanged: (v) => setLocal(() => scopeType = v ?? scopeType),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: targetCtrl,
                    decoration: const InputDecoration(labelText: 'هدف النطاق (اختياري لـ global)', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: startsCtrl,
                    decoration: const InputDecoration(labelText: 'يبدأ في (ISO-8601 اختياري)', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: expiresCtrl,
                    decoration: const InputDecoration(labelText: 'ينتهي في (ISO-8601 اختياري)', border: OutlineInputBorder()),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('إلغاء')),
              ElevatedButton(
                onPressed: () {
                  if (adminIdCtrl.text.trim().isEmpty || roleKey.isEmpty) return;
                  Navigator.pop(ctx, true);
                },
                child: const Text('تعيين النطاق'),
              ),
            ],
          ),
        ),
      ),
    );

    if (ok != true) return;
    setState(() => _saving = true);
    try {
      await widget.api.assignRbacScope({
        'admin_id': adminIdCtrl.text.trim(),
        'role_key': roleKey,
        'scope_type': scopeType,
        'scope_target': targetCtrl.text.trim().isEmpty ? null : targetCtrl.text.trim(),
        'starts_at': startsCtrl.text.trim().isEmpty ? null : startsCtrl.text.trim(),
        'expires_at': expiresCtrl.text.trim().isEmpty ? null : expiresCtrl.text.trim(),
      });
      _showSnack('تم تعيين النطاق الزمني/المكاني بنجاح');
    } catch (e) {
      _showSnack('فشل تعيين النطاق: $e', isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _deleteCurrentRole() async {
    final role = _selectedRole;
    if (_selectedRoleKey == null || _isProtectedRole(role)) {
      _showSnack('دور super_admin محمي ولا يمكن حذفه.', isError: true);
      return;
    }

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('تأكيد حذف الدور'),
          content: Text('هل أنت متأكد من حذف الدور "$_selectedRoleKey"؟'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('إلغاء')),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: Colors.red),
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('حذف'),
            ),
          ],
        ),
      ),
    );

    if (ok != true) return;
    setState(() => _saving = true);
    try {
      await widget.api.deleteRbacRole(_selectedRoleKey!);
      _selectedRoleKey = null;
      _showSnack('تم حذف الدور بنجاح');
      await _loadAll();
    } catch (e) {
      _showSnack('فشل حذف الدور: $e', isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Widget _buildFeatureFlagsTab() {
    if (_error != null) {
      return Center(child: Text(_error!, style: const TextStyle(color: Colors.red)));
    }
    if (_flags.isEmpty) {
      return const Center(child: Text('لا توجد مفاتيح تحكم متاحة حالياً.'));
    }

    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: _flags.length,
      itemBuilder: (ctx, idx) {
        final flag = _flags[idx];
        final key = (flag['flag_key'] ?? flag['key'] ?? '').toString();
        final enabled = flag['enabled'] == true || flag['enabled'] == 1;
        final meta = _flagMeta[key];
        final title = meta?['title'] ?? key;
        final desc = meta?['desc'] ?? (flag['description'] ?? '').toString();
        final warn = (flag['warning_message'] ?? meta?['warn'] ?? '').toString();
        final reason = (flag['reason'] ?? '').toString();
        final updatedBy = (flag['updated_by'] ?? '').toString();
        final updatedAt = (flag['updated_at'] ?? '').toString();
        final history = (flag['history'] is List) ? (flag['history'] as List) : const [];

        return Card(
          margin: const EdgeInsets.only(bottom: 12),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                          const SizedBox(height: 4),
                          Text(desc, style: TextStyle(color: Colors.grey.shade700)),
                        ],
                      ),
                    ),
                    Switch(
                      value: enabled,
                      onChanged: _saving ? null : (val) => _toggleFeatureFlag(flag, val),
                    ),
                  ],
                ),
                if (warn.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: Colors.amber.shade50,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: Colors.amber.shade300),
                    ),
                    child: Row(
                      children: [
                        Icon(Icons.warning_amber_rounded, color: Colors.amber.shade800, size: 20),
                        const SizedBox(width: 8),
                        Expanded(child: Text(warn, style: TextStyle(color: Colors.amber.shade900, fontSize: 13))),
                      ],
                    ),
                  ),
                ],
                if (reason.isNotEmpty || updatedAt.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(
                    'آخر سبب: ${reason.isEmpty ? "-" : reason} • بواسطة: ${updatedBy.isEmpty ? "-" : updatedBy} ($updatedAt)',
                    style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                  ),
                ],
                if (history.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  ExpansionTile(
                    tilePadding: EdgeInsets.zero,
                    title: Text('السجل الزمني (${history.length})', style: const TextStyle(fontSize: 13)),
                    children: history.reversed.map((h) {
                      final entry = h is Map ? h : <String, dynamic>{};
                      final hEnabled = entry['enabled'] == true || entry['enabled'] == 1;
                      return ListTile(
                        dense: true,
                        leading: Icon(
                          hEnabled ? Icons.check_circle : Icons.cancel,
                          color: hEnabled ? Colors.green : Colors.red,
                          size: 18,
                        ),
                        title: Text((entry['reason'] ?? 'بدون سبب').toString()),
                        subtitle: Text('${entry['updated_by'] ?? ''} • ${entry['updated_at'] ?? ''}'),
                      );
                    }).toList(),
                  ),
                ],
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildRbacBuilderTab() {
    if (_error != null) {
      return Center(child: Text(_error!, style: const TextStyle(color: Colors.red)));
    }

    final role = _selectedRole;
    final isProtected = _isProtectedRole(role);

    return LayoutBuilder(
      builder: (ctx, constraints) {
        final isWide = constraints.maxWidth >= 900;

        final rolesSidebar = Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('الأدوار (${_roles.length})', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                    IconButton(
                      tooltip: 'إنشاء دور جديد',
                      onPressed: _saving ? null : _openCreateRoleDialog,
                      icon: const Icon(Icons.add_circle_outline),
                    ),
                  ],
                ),
                const Divider(),
                if (isWide)
                  Expanded(
                    child: ListView.builder(
                      itemCount: _roles.length,
                      itemBuilder: (_, i) => _buildRoleTile(_roles[i]),
                    ),
                  )
                else
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: _roles.map((r) {
                      final k = _roleKeyOf(r);
                      final selected = k == _selectedRoleKey;
                      return ChoiceChip(
                        label: Text('${r['name'] ?? k}${_isProtectedRole(r) ? " 🔒" : ""}'),
                        selected: selected,
                        onSelected: (_) => _selectRole(k),
                      );
                    }).toList(),
                  ),
              ],
            ),
          ),
        );

        final matrixPanel = Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    ElevatedButton.icon(
                      onPressed: _saving ? null : _openCreateRoleDialog,
                      icon: const Icon(Icons.add),
                      label: const Text('دور جديد'),
                    ),
                    OutlinedButton.icon(
                      onPressed: _saving || _selectedRoleKey == null ? null : _openCloneRoleDialog,
                      icon: const Icon(Icons.copy),
                      label: const Text('نسخ دور'),
                    ),
                    OutlinedButton.icon(
                      onPressed: _roles.length < 2 ? null : _openCompareRolesDialog,
                      icon: const Icon(Icons.compare_arrows),
                      label: const Text('مقارنة دورين'),
                    ),
                    OutlinedButton.icon(
                      onPressed: _saving ? null : _openAssignScopeDialog,
                      icon: const Icon(Icons.schedule),
                      label: const Text('تعيين نطاق زمني/مكاني'),
                    ),
                    if (!isProtected && _selectedRoleKey != null)
                      OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(foregroundColor: Colors.red),
                        onPressed: _saving ? null : _deleteCurrentRole,
                        icon: const Icon(Icons.delete_outline),
                        label: const Text('حذف الدور'),
                      ),
                  ],
                ),
                const SizedBox(height: 12),
                if (isProtected)
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    margin: const EdgeInsets.only(bottom: 10),
                    decoration: BoxDecoration(
                      color: Colors.blue.shade50,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: Colors.blue.shade200),
                    ),
                    child: const Text('الدور super_admin محمي من التعديل والحذف لضمان أمان النظام.'),
                  ),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _roleNameCtrl,
                        enabled: !isProtected,
                        decoration: const InputDecoration(labelText: 'اسم الدور', border: OutlineInputBorder(), isDense: true),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextField(
                        controller: _roleDescCtrl,
                        enabled: !isProtected,
                        decoration: const InputDecoration(labelText: 'الوصف', border: OutlineInputBorder(), isDense: true),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    OutlinedButton(
                      onPressed: isProtected
                          ? null
                          : () {
                              setState(() {
                                for (final sec in _sections) {
                                  _editingPerms[sec] = Set<String>.from(_operations);
                                }
                              });
                            },
                      child: const Text('تحديد الكل'),
                    ),
                    OutlinedButton(
                      onPressed: isProtected
                          ? null
                          : () {
                              setState(() {
                                _editingPerms.clear();
                              });
                            },
                      child: const Text('إلغاء الكل'),
                    ),
                    ElevatedButton.icon(
                      onPressed: (isProtected || _saving) ? null : _saveCurrentRole,
                      icon: const Icon(Icons.save),
                      label: const Text('حفظ التغييرات'),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Text(
                  'مصفوفة الصلاحيات (${_sections.length} قسم × ${_operations.length} عملية)',
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 8),
                Expanded(
                  child: Scrollbar(
                    thumbVisibility: true,
                    child: SingleChildScrollView(
                      scrollDirection: Axis.vertical,
                      child: SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: DataTable(
                          columnSpacing: 16,
                          headingRowHeight: 42,
                          dataRowMinHeight: 38,
                          dataRowMaxHeight: 42,
                          columns: [
                            const DataColumn(label: Text('القسم / العملية', style: TextStyle(fontWeight: FontWeight.bold))),
                            ..._operations.map((op) => DataColumn(label: Text(op, style: const TextStyle(fontSize: 12)))),
                          ],
                          rows: _sections.map((sec) {
                            final secOps = _editingPerms[sec] ?? <String>{};
                            return DataRow(
                              cells: [
                                DataCell(Text(sec, style: const TextStyle(fontWeight: FontWeight.w600))),
                                ..._operations.map((op) {
                                  final checked = isProtected ? true : secOps.contains(op);
                                  return DataCell(
                                    Checkbox(
                                      value: checked,
                                      onChanged: isProtected
                                          ? null
                                          : (val) {
                                              setState(() {
                                                final set = _editingPerms.putIfAbsent(sec, () => <String>{});
                                                if (val == true) {
                                                  set.add(op);
                                                } else {
                                                  set.remove(op);
                                                }
                                              });
                                            },
                                    ),
                                  );
                                }),
                              ],
                            );
                          }).toList(),
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );

        if (isWide) {
          return Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              children: [
                SizedBox(width: 280, child: rolesSidebar),
                const SizedBox(width: 12),
                Expanded(child: matrixPanel),
              ],
            ),
          );
        }

        return Padding(
          padding: const EdgeInsets.all(8),
          child: Column(
            children: [
              rolesSidebar,
              const SizedBox(height: 8),
              Expanded(child: matrixPanel),
            ],
          ),
        );
      },
    );
  }

  Widget _buildRoleTile(Map<String, dynamic> role) {
    final key = _roleKeyOf(role);
    final selected = key == _selectedRoleKey;
    final protected = _isProtectedRole(role);
    return ListTile(
      dense: true,
      selected: selected,
      leading: Icon(protected ? Icons.lock : Icons.verified_user_outlined),
      title: Text((role['name'] ?? key).toString()),
      subtitle: Text(key, style: const TextStyle(fontSize: 11)),
      onTap: () => _selectRole(key),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: DefaultTabController(
        length: 2,
        child: Scaffold(
          appBar: AppBar(
            title: const Text('مركز الصلاحيات والتحكم السريع'),
            actions: [
              IconButton(
                tooltip: 'تحديث البيانات',
                onPressed: _loading ? null : _loadAll,
                icon: const Icon(Icons.refresh),
              ),
            ],
            bottom: const TabBar(
              tabs: [
                Tab(icon: Icon(Icons.toggle_on_outlined), text: 'مركز التحكم السريع'),
                Tab(icon: Icon(Icons.admin_panel_settings_outlined), text: 'Permission Builder (منشئ الصلاحيات)'),
              ],
            ),
          ),
          body: _loading
              ? const Center(child: CircularProgressIndicator())
              : TabBarView(
                  children: [
                    _buildFeatureFlagsTab(),
                    _buildRbacBuilderTab(),
                  ],
                ),
        ),
      ),
    );
  }
}
