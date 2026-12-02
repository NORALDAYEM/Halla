import 'dart:convert';
import 'package:material_ui/material_ui.dart';
import '../../core/api/halaa_central_admin_api.dart';

class AdminOperationsCenterScreen extends StatefulWidget {
  final HalaaCentralAdminApi api;

  const AdminOperationsCenterScreen({super.key, required this.api});

  @override
  State<AdminOperationsCenterScreen> createState() =>
      _AdminOperationsCenterScreenState();
}

class _AdminOperationsCenterScreenState
    extends State<AdminOperationsCenterScreen> {
  bool _loading = true;
  bool _saving = false;
  String? _error;

  // Economy
  Map<String, dynamic> _economyMap = {};
  final Map<String, TextEditingController> _economyControllers = {};
  final _newEcoKeyCtrl = TextEditingController();
  final _newEcoValCtrl = TextEditingController();

  // Tasks
  List<Map<String, dynamic>> _tasks = [];
  String? _editingTaskId;
  final _taskTitleCtrl = TextEditingController();
  final _taskDescCtrl = TextEditingController();
  String _taskType = 'daily';
  final _taskXpCtrl = TextEditingController(text: '50');
  final _taskGoldCtrl = TextEditingController(text: '100');
  final _taskGemsCtrl = TextEditingController(text: '5');
  final _taskTargetCtrl = TextEditingController(text: '1');
  bool _taskActive = true;

  // Frames
  List<Map<String, dynamic>> _frames = [];
  String? _editingFrameId;
  final _frameNameCtrl = TextEditingController();
  final _frameAssetCtrl = TextEditingController();
  final _framePriceCtrl = TextEditingController(text: '500');
  final _frameLevelCtrl = TextEditingController(text: '1');
  final _frameDaysCtrl = TextEditingController(text: '30');
  String _frameRarity = 'common';
  bool _framePermanent = false;
  bool _frameActive = true;

  // Restrictions & Room Permissions
  List<Map<String, dynamic>> _restrictions = [];
  final _restFilterUserCtrl = TextEditingController();
  final _restUserIdCtrl = TextEditingController();
  String _restType = 'mute';
  final _restReasonCtrl = TextEditingController();
  final _restExpiresCtrl = TextEditingController();

  final _roomIdCtrl = TextEditingController();
  final _roomSubjectIdCtrl = TextEditingController();
  final _roomPermKeyCtrl = TextEditingController(text: 'can_speak');
  bool _roomPermAllowed = true;

  // Remote Config
  List<Map<String, dynamic>> _remoteConfigs = [];
  final _rcKeyCtrl = TextEditingController();
  final _rcJsonCtrl = TextEditingController(text: '{}');
  final _rcMinLevelCtrl = TextEditingController(text: '1');
  String _rcMembership = 'all';
  final _rcDescCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  @override
  void dispose() {
    for (final c in _economyControllers.values) {
      c.dispose();
    }
    _newEcoKeyCtrl.dispose();
    _newEcoValCtrl.dispose();
    _taskTitleCtrl.dispose();
    _taskDescCtrl.dispose();
    _taskXpCtrl.dispose();
    _taskGoldCtrl.dispose();
    _taskGemsCtrl.dispose();
    _taskTargetCtrl.dispose();
    _frameNameCtrl.dispose();
    _frameAssetCtrl.dispose();
    _framePriceCtrl.dispose();
    _frameLevelCtrl.dispose();
    _frameDaysCtrl.dispose();
    _restFilterUserCtrl.dispose();
    _restUserIdCtrl.dispose();
    _restReasonCtrl.dispose();
    _restExpiresCtrl.dispose();
    _roomIdCtrl.dispose();
    _roomSubjectIdCtrl.dispose();
    _roomPermKeyCtrl.dispose();
    _rcKeyCtrl.dispose();
    _rcJsonCtrl.dispose();
    _rcMinLevelCtrl.dispose();
    _rcDescCtrl.dispose();
    super.dispose();
  }

  List<Map<String, dynamic>> _extractList(
    Map<String, dynamic> res,
    List<String> keys,
  ) {
    for (final k in keys) {
      final v = res[k];
      if (v is List) {
        return v
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      }
    }
    return [];
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        widget.api.getEconomySettings(),
        widget.api.listTasks(),
        widget.api.listFrames(),
        widget.api.listUserRestrictions(
          userId: _restFilterUserCtrl.text.trim().isEmpty
              ? null
              : _restFilterUserCtrl.text.trim(),
        ),
        widget.api.getRemoteConfig(),
      ]);

      if (!mounted) return;

      // Economy
      final ecoRaw = results[0];
      final ecoData = ecoRaw['settings'] is Map
          ? Map<String, dynamic>.from(ecoRaw['settings'] as Map)
          : (ecoRaw['data'] is Map
              ? Map<String, dynamic>.from(ecoRaw['data'] as Map)
              : Map<String, dynamic>.from(ecoRaw)
                ..remove('ok'));
      for (final c in _economyControllers.values) {
        c.dispose();
      }
      _economyControllers.clear();
      for (final entry in ecoData.entries) {
        _economyControllers[entry.key] =
            TextEditingController(text: '${entry.value ?? ''}');
      }

      // Remote config
      final rcRaw = results[4];
      List<Map<String, dynamic>> rcList =
          _extractList(rcRaw, ['configs', 'items', 'data']);
      if (rcList.isEmpty) {
        final mapCandidate = rcRaw['config'] ?? rcRaw['data'] ?? rcRaw;
        if (mapCandidate is Map) {
          rcList = mapCandidate.entries
              .where((e) => e.key != 'ok')
              .map((e) => <String, dynamic>{
                    'config_key': e.key.toString(),
                    'config_value': e.value,
                  })
              .toList();
        }
      }

      setState(() {
        _economyMap = ecoData;
        _tasks = _extractList(results[1], ['tasks', 'items', 'data']);
        _frames = _extractList(results[2], ['frames', 'items', 'data']);
        _restrictions =
            _extractList(results[3], ['restrictions', 'items', 'data']);
        _remoteConfigs = rcList;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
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

  Future<void> _saveEconomy() async {
    setState(() => _saving = true);
    try {
      final payload = <String, dynamic>{};
      for (final entry in _economyControllers.entries) {
        final raw = entry.value.text.trim();
        final numVal = num.tryParse(raw);
        payload[entry.key] = numVal ?? raw;
      }
      if (_newEcoKeyCtrl.text.trim().isNotEmpty) {
        final raw = _newEcoValCtrl.text.trim();
        payload[_newEcoKeyCtrl.text.trim()] = num.tryParse(raw) ?? raw;
      }
      await widget.api.updateEconomySettings({'settings': payload});
      _newEcoKeyCtrl.clear();
      _newEcoValCtrl.clear();
      _showSnack('تم حفظ الإعدادات الاقتصادية بنجاح');
      await _loadAll();
    } catch (e) {
      _showSnack('فشل حفظ الإعدادات الاقتصادية: $e', isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _saveTask() async {
    if (_taskTitleCtrl.text.trim().isEmpty) {
      _showSnack('يرجى إدخال عنوان المهمة', isError: true);
      return;
    }
    setState(() => _saving = true);
    try {
      final body = <String, dynamic>{
        if (_editingTaskId != null && _editingTaskId!.isNotEmpty)
          'task_id': _editingTaskId,
        'title': _taskTitleCtrl.text.trim(),
        'description': _taskDescCtrl.text.trim(),
        'task_type': _taskType,
        'reward_coins': int.tryParse(_taskGoldCtrl.text.trim()) ?? 0,
        'reward_diamonds': int.tryParse(_taskGemsCtrl.text.trim()) ?? 0,
        'target_count': int.tryParse(_taskTargetCtrl.text.trim()) ?? 1,
        'is_active': _taskActive,
        'metadata': {
          'reward_xp': int.tryParse(_taskXpCtrl.text.trim()) ?? 0,
        },
      };
      await widget.api.upsertTask(body);
      _resetTaskForm();
      _showSnack('تم حفظ المهمة بنجاح');
      await _loadAll();
    } catch (e) {
      _showSnack('فشل حفظ المهمة: $e', isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _resetTaskForm() {
    _editingTaskId = null;
    _taskTitleCtrl.clear();
    _taskDescCtrl.clear();
    _taskType = 'daily';
    _taskXpCtrl.text = '50';
    _taskGoldCtrl.text = '100';
    _taskGemsCtrl.text = '5';
    _taskTargetCtrl.text = '1';
    _taskActive = true;
  }

  void _editTask(Map<String, dynamic> task) {
    final meta = task['metadata'] is Map
        ? Map<String, dynamic>.from(task['metadata'] as Map)
        : <String, dynamic>{};
    setState(() {
      _editingTaskId = '${task['task_id'] ?? task['id'] ?? ''}';
      _taskTitleCtrl.text = '${task['title'] ?? ''}';
      _taskDescCtrl.text = '${task['description'] ?? ''}';
      final tType = '${task['task_type'] ?? 'daily'}';
      _taskType = ['daily', 'weekly', 'monthly', 'achievement'].contains(tType)
          ? tType
          : 'daily';
      _taskGoldCtrl.text = '${task['reward_coins'] ?? 0}';
      _taskGemsCtrl.text = '${task['reward_diamonds'] ?? 0}';
      _taskXpCtrl.text = '${meta['reward_xp'] ?? task['reward_xp'] ?? 0}';
      _taskTargetCtrl.text = '${task['target_count'] ?? 1}';
      _taskActive = task['is_active'] == true || task['is_active'] == 1;
    });
  }

  Future<void> _saveFrame() async {
    if (_frameNameCtrl.text.trim().isEmpty) {
      _showSnack('يرجى إدخال اسم الإطار', isError: true);
      return;
    }
    setState(() => _saving = true);
    try {
      final unlockLevel = int.tryParse(_frameLevelCtrl.text.trim()) ?? 1;
      final durationDays =
          _framePermanent ? 0 : (int.tryParse(_frameDaysCtrl.text.trim()) ?? 30);
      final body = <String, dynamic>{
        if (_editingFrameId != null && _editingFrameId!.isNotEmpty)
          'frame_id': _editingFrameId,
        'name': _frameNameCtrl.text.trim(),
        'asset_url': _frameAssetCtrl.text.trim(),
        'price_coins': int.tryParse(_framePriceCtrl.text.trim()) ?? 0,
        'duration_days': durationDays,
        'rarity': _frameRarity,
        'is_active': _frameActive,
        'metadata': {
          'unlock_level': unlockLevel,
          'is_permanent': _framePermanent,
        },
      };
      await widget.api.upsertFrame(body);
      _resetFrameForm();
      _showSnack('تم حفظ الإطار بنجاح');
      await _loadAll();
    } catch (e) {
      _showSnack('فشل حفظ الإطار: $e', isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _resetFrameForm() {
    _editingFrameId = null;
    _frameNameCtrl.clear();
    _frameAssetCtrl.clear();
    _framePriceCtrl.text = '500';
    _frameLevelCtrl.text = '1';
    _frameDaysCtrl.text = '30';
    _frameRarity = 'common';
    _framePermanent = false;
    _frameActive = true;
  }

  void _editFrame(Map<String, dynamic> frame) {
    final meta = frame['metadata'] is Map
        ? Map<String, dynamic>.from(frame['metadata'] as Map)
        : <String, dynamic>{};
    final days = int.tryParse('${frame['duration_days'] ?? 30}') ?? 30;
    setState(() {
      _editingFrameId = '${frame['frame_id'] ?? frame['id'] ?? ''}';
      _frameNameCtrl.text = '${frame['name'] ?? ''}';
      _frameAssetCtrl.text = '${frame['asset_url'] ?? ''}';
      _framePriceCtrl.text = '${frame['price_coins'] ?? 0}';
      _frameLevelCtrl.text = '${meta['unlock_level'] ?? 1}';
      _framePermanent = meta['is_permanent'] == true || days == 0;
      _frameDaysCtrl.text = '${days == 0 ? 30 : days}';
      final r = '${frame['rarity'] ?? 'common'}';
      _frameRarity = ['common', 'rare', 'epic', 'legendary'].contains(r)
          ? r
          : 'common';
      _frameActive = frame['is_active'] == true || frame['is_active'] == 1;
    });
  }

  Future<void> _addRestriction() async {
    if (_restUserIdCtrl.text.trim().isEmpty) {
      _showSnack('يرجى إدخال معرف المستخدم', isError: true);
      return;
    }
    setState(() => _saving = true);
    try {
      await widget.api.addUserRestriction({
        'user_id': _restUserIdCtrl.text.trim(),
        'restriction_type': _restType,
        'reason': _restReasonCtrl.text.trim(),
        if (_restExpiresCtrl.text.trim().isNotEmpty)
          'expires_at': _restExpiresCtrl.text.trim(),
        'is_active': true,
      });
      _restUserIdCtrl.clear();
      _restReasonCtrl.clear();
      _restExpiresCtrl.clear();
      _showSnack('تم فرض القيد على المستخدم بنجاح');
      await _loadAll();
    } catch (e) {
      _showSnack('فشل فرض القيد: $e', isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _saveRoomPermission() async {
    if (_roomIdCtrl.text.trim().isEmpty ||
        _roomSubjectIdCtrl.text.trim().isEmpty ||
        _roomPermKeyCtrl.text.trim().isEmpty) {
      _showSnack('يرجى تعبئة معرف الغرفة ومعرف المستخدم ومفتاح الصلاحية',
          isError: true);
      return;
    }
    setState(() => _saving = true);
    try {
      await widget.api.setRoomPermission({
        'room_id': _roomIdCtrl.text.trim(),
        'subject_id': _roomSubjectIdCtrl.text.trim(),
        'permission_key': _roomPermKeyCtrl.text.trim(),
        'allowed': _roomPermAllowed,
      });
      _showSnack('تم تحديث صلاحية الغرفة بنجاح');
    } catch (e) {
      _showSnack('فشل تحديث صلاحية الغرفة: $e', isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _saveRemoteConfig() async {
    if (_rcKeyCtrl.text.trim().isEmpty) {
      _showSnack('يرجى إدخال مفتاح الإعداد', isError: true);
      return;
    }
    dynamic parsedJson;
    try {
      parsedJson = jsonDecode(_rcJsonCtrl.text.trim().isEmpty
          ? '{}'
          : _rcJsonCtrl.text.trim());
    } catch (_) {
      _showSnack('صيغة JSON غير صالحة في حقل القيمة', isError: true);
      return;
    }

    setState(() => _saving = true);
    try {
      final minLevel = int.tryParse(_rcMinLevelCtrl.text.trim()) ?? 1;
      final wrappedValue = jsonEncode({
        'data': parsedJson,
        'min_level': minLevel,
        'membership_type': _rcMembership,
      });
      await widget.api.setRemoteConfig({
        'config_key': _rcKeyCtrl.text.trim(),
        'config_value': wrappedValue,
        'value_type': 'json',
        'min_level': minLevel,
        'membership_type': _rcMembership,
        'description': _rcDescCtrl.text.trim(),
      });
      _showSnack('تم حفظ إعداد Remote Config بنجاح');
      await _loadAll();
    } catch (e) {
      _showSnack('فشل حفظ Remote Config: $e', isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: DefaultTabController(
        length: 5,
        child: Scaffold(
          appBar: AppBar(
            title: const Text('مركز العمليات: الاقتصاد والمهام والواجهة'),
            actions: [
              IconButton(
                tooltip: 'تحديث البيانات',
                onPressed: _loading ? null : _loadAll,
                icon: const Icon(Icons.refresh),
              ),
            ],
            bottom: const TabBar(
              isScrollable: true,
              tabs: [
                Tab(icon: Icon(Icons.account_balance_wallet), text: 'الاقتصاد والمالية'),
                Tab(icon: Icon(Icons.task_alt), text: 'المهام والإنجازات'),
                Tab(icon: Icon(Icons.filter_frames), text: 'الإطارات'),
                Tab(icon: Icon(Icons.gavel), text: 'القيود والغرف'),
                Tab(icon: Icon(Icons.tune), text: 'التحكم بالواجهة'),
              ],
            ),
          ),
          body: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text('حدث خطأ أثناء تحميل البيانات:\n$_error',
                                textAlign: TextAlign.center),
                            const SizedBox(height: 12),
                            ElevatedButton.icon(
                              onPressed: _loadAll,
                              icon: const Icon(Icons.refresh),
                              label: const Text('إعادة المحاولة'),
                            ),
                          ],
                        ),
                      ),
                    )
                  : TabBarView(
                      children: [
                        _buildResponsiveWrapper(_buildEconomyTab()),
                        _buildResponsiveWrapper(_buildTasksTab()),
                        _buildResponsiveWrapper(_buildFramesTab()),
                        _buildResponsiveWrapper(_buildRestrictionsTab()),
                        _buildResponsiveWrapper(_buildRemoteConfigTab()),
                      ],
                    ),
        ),
      ),
    );
  }

  Widget _buildResponsiveWrapper(Widget child) {
    return LayoutBuilder(
      builder: (context, constraints) {
        return SingleChildScrollView(
          padding: EdgeInsets.symmetric(
            horizontal: constraints.maxWidth >= 820 ? 24 : 12,
            vertical: 16,
          ),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 1100),
              child: child,
            ),
          ),
        );
      },
    );
  }

  Widget _buildEconomyTab() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'الإعدادات الاقتصادية الحالية',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 12),
                if (_economyMap.isEmpty)
                  const Text('لا توجد إعدادات محفوظة بعد، يمكنك إضافة إعداد جديد أدناه.')
                else
                  ..._economyControllers.entries.map(
                    (e) => Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: TextField(
                        controller: e.value,
                        decoration: InputDecoration(
                          labelText: e.key,
                          border: const OutlineInputBorder(),
                        ),
                      ),
                    ),
                  ),
                const Divider(height: 24),
                const Text('إضافة أو تحديث مفتاح اقتصادي',
                    style: TextStyle(fontWeight: FontWeight.w600)),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  children: [
                    SizedBox(
                      width: 260,
                      child: TextField(
                        controller: _newEcoKeyCtrl,
                        decoration: const InputDecoration(
                          labelText: 'المفتاح (مثال: gift_commission_pct)',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 220,
                      child: TextField(
                        controller: _newEcoValCtrl,
                        decoration: const InputDecoration(
                          labelText: 'القيمة',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                ElevatedButton.icon(
                  onPressed: _saving ? null : _saveEconomy,
                  icon: const Icon(Icons.save),
                  label: Text(_saving ? 'جاري الحفظ...' : 'حفظ الإعدادات الاقتصادية'),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildTasksTab() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      _editingTaskId == null ? 'إنشاء مهمة أو إنجاز جديد' : 'تعديل المهمة',
                      style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                    ),
                    if (_editingTaskId != null)
                      TextButton(
                        onPressed: () => setState(_resetTaskForm),
                        child: const Text('إلغاء التعديل'),
                      ),
                  ],
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  children: [
                    SizedBox(
                      width: 280,
                      child: TextField(
                        controller: _taskTitleCtrl,
                        decoration: const InputDecoration(
                          labelText: 'عنوان المهمة',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 220,
                      child: DropdownButtonFormField<String>(
                        initialValue: _taskType,
                        decoration: const InputDecoration(
                          labelText: 'نوع المهمة',
                          border: OutlineInputBorder(),
                        ),
                        items: const [
                          DropdownMenuItem(value: 'daily', child: Text('يومية (daily)')),
                          DropdownMenuItem(value: 'weekly', child: Text('أسبوعية (weekly)')),
                          DropdownMenuItem(value: 'monthly', child: Text('شهرية (monthly)')),
                          DropdownMenuItem(value: 'achievement', child: Text('إنجاز (achievement)')),
                        ],
                        onChanged: (v) {
                          if (v != null) setState(() => _taskType = v);
                        },
                      ),
                    ),
                    SizedBox(
                      width: 140,
                      child: TextField(
                        controller: _taskXpCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'مكافأة XP',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 140,
                      child: TextField(
                        controller: _taskGoldCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'مكافأة ذهب',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 140,
                      child: TextField(
                        controller: _taskGemsCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'مكافأة جواهر',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 140,
                      child: TextField(
                        controller: _taskTargetCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'الهدف المطلوب',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _taskDescCtrl,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    labelText: 'الوصف',
                    border: OutlineInputBorder(),
                  ),
                ),
                SwitchListTile(
                  value: _taskActive,
                  onChanged: (v) => setState(() => _taskActive = v),
                  title: const Text('المهمة مفعلة'),
                ),
                ElevatedButton.icon(
                  onPressed: _saving ? null : _saveTask,
                  icon: const Icon(Icons.save),
                  label: Text(_saving ? 'جاري الحفظ...' : 'حفظ المهمة'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Text('قائمة المهام (${_tasks.length})',
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        ..._tasks.map((task) {
          final meta = task['metadata'] is Map
              ? Map<String, dynamic>.from(task['metadata'] as Map)
              : <String, dynamic>{};
          return Card(
            child: ListTile(
              title: Text('${task['title'] ?? '-'} (${task['task_type'] ?? ''})'),
              subtitle: Text(
                'XP: ${meta['reward_xp'] ?? task['reward_xp'] ?? 0} | ذهب: ${task['reward_coins'] ?? 0} | جواهر: ${task['reward_diamonds'] ?? 0}',
              ),
              trailing: IconButton(
                tooltip: 'تعديل',
                icon: const Icon(Icons.edit),
                onPressed: () => _editTask(task),
              ),
            ),
          );
        }),
      ],
    );
  }

  Widget _buildFramesTab() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      _editingFrameId == null ? 'إنشاء إطار جديد' : 'تعديل الإطار',
                      style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                    ),
                    if (_editingFrameId != null)
                      TextButton(
                        onPressed: () => setState(_resetFrameForm),
                        child: const Text('إلغاء التعديل'),
                      ),
                  ],
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  children: [
                    SizedBox(
                      width: 240,
                      child: TextField(
                        controller: _frameNameCtrl,
                        decoration: const InputDecoration(
                          labelText: 'اسم الإطار',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 260,
                      child: TextField(
                        controller: _frameAssetCtrl,
                        decoration: const InputDecoration(
                          labelText: 'رابط الصورة / Asset URL',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 150,
                      child: TextField(
                        controller: _framePriceCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'السعر (ذهب)',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 150,
                      child: TextField(
                        controller: _frameLevelCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'مستوى الفتح',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 180,
                      child: DropdownButtonFormField<String>(
                        initialValue: _frameRarity,
                        decoration: const InputDecoration(
                          labelText: 'الندرة',
                          border: OutlineInputBorder(),
                        ),
                        items: const [
                          DropdownMenuItem(value: 'common', child: Text('عادي (common)')),
                          DropdownMenuItem(value: 'rare', child: Text('نادر (rare)')),
                          DropdownMenuItem(value: 'epic', child: Text('ملحمي (epic)')),
                          DropdownMenuItem(value: 'legendary', child: Text('أسطوري (legendary)')),
                        ],
                        onChanged: (v) {
                          if (v != null) setState(() => _frameRarity = v);
                        },
                      ),
                    ),
                    if (!_framePermanent)
                      SizedBox(
                        width: 150,
                        child: TextField(
                          controller: _frameDaysCtrl,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(
                            labelText: 'المدة بالأيام',
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ),
                  ],
                ),
                SwitchListTile(
                  value: _framePermanent,
                  onChanged: (v) => setState(() => _framePermanent = v),
                  title: const Text('إطار دائم (بدون مدة انتهاء)'),
                ),
                SwitchListTile(
                  value: _frameActive,
                  onChanged: (v) => setState(() => _frameActive = v),
                  title: const Text('الإطار مفعل'),
                ),
                ElevatedButton.icon(
                  onPressed: _saving ? null : _saveFrame,
                  icon: const Icon(Icons.save),
                  label: Text(_saving ? 'جاري الحفظ...' : 'حفظ الإطار'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Text('قائمة الإطارات (${_frames.length})',
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        ..._frames.map((frame) {
          final meta = frame['metadata'] is Map
              ? Map<String, dynamic>.from(frame['metadata'] as Map)
              : <String, dynamic>{};
          final days = int.tryParse('${frame['duration_days'] ?? 0}') ?? 0;
          return Card(
            child: ListTile(
              title: Text('${frame['name'] ?? '-'} (${frame['rarity'] ?? 'common'})'),
              subtitle: Text(
                'السعر: ${frame['price_coins'] ?? 0} | مستوى الفتح: ${meta['unlock_level'] ?? 1} | ${days == 0 ? 'دائم' : 'مؤقت ($days يوم)'}',
              ),
              trailing: IconButton(
                tooltip: 'تعديل',
                icon: const Icon(Icons.edit),
                onPressed: () => _editFrame(frame),
              ),
            ),
          );
        }),
      ],
    );
  }

  Widget _buildRestrictionsTab() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('فرض قيد على مستخدم',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  children: [
                    SizedBox(
                      width: 220,
                      child: TextField(
                        controller: _restUserIdCtrl,
                        decoration: const InputDecoration(
                          labelText: 'معرف المستخدم (User ID)',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 220,
                      child: DropdownButtonFormField<String>(
                        initialValue: _restType,
                        decoration: const InputDecoration(
                          labelText: 'نوع القيد',
                          border: OutlineInputBorder(),
                        ),
                        items: const [
                          DropdownMenuItem(value: 'ban', child: Text('حظر (ban)')),
                          DropdownMenuItem(value: 'mute', child: Text('كتم (mute)')),
                          DropdownMenuItem(value: 'no_speak', child: Text('منع التحدث (no_speak)')),
                          DropdownMenuItem(value: 'no_chat', child: Text('منع الدردشة (no_chat)')),
                          DropdownMenuItem(value: 'no_rooms', child: Text('منع الغرف (no_rooms)')),
                        ],
                        onChanged: (v) {
                          if (v != null) setState(() => _restType = v);
                        },
                      ),
                    ),
                    SizedBox(
                      width: 260,
                      child: TextField(
                        controller: _restReasonCtrl,
                        decoration: const InputDecoration(
                          labelText: 'سبب القيد',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 220,
                      child: TextField(
                        controller: _restExpiresCtrl,
                        decoration: const InputDecoration(
                          labelText: 'تاريخ الانتهاء (ISO اختياري)',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                ElevatedButton.icon(
                  onPressed: _saving ? null : _addRestriction,
                  icon: const Icon(Icons.block),
                  label: const Text('فرض القيد'),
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
                const Text('ضبط صلاحيات غرفة مستقلة',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  children: [
                    SizedBox(
                      width: 200,
                      child: TextField(
                        controller: _roomIdCtrl,
                        decoration: const InputDecoration(
                          labelText: 'معرف الغرفة (Room ID)',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 220,
                      child: TextField(
                        controller: _roomSubjectIdCtrl,
                        decoration: const InputDecoration(
                          labelText: 'معرف المستخدم / الهدف',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 220,
                      child: TextField(
                        controller: _roomPermKeyCtrl,
                        decoration: const InputDecoration(
                          labelText: 'مفتاح الصلاحية',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                  ],
                ),
                SwitchListTile(
                  value: _roomPermAllowed,
                  onChanged: (v) => setState(() => _roomPermAllowed = v),
                  title: const Text('السماح بهذه الصلاحية'),
                ),
                ElevatedButton.icon(
                  onPressed: _saving ? null : _saveRoomPermission,
                  icon: const Icon(Icons.security),
                  label: const Text('حفظ صلاحية الغرفة'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _restFilterUserCtrl,
                decoration: const InputDecoration(
                  labelText: 'تصفية القيود حسب معرف المستخدم',
                  border: OutlineInputBorder(),
                ),
              ),
            ),
            const SizedBox(width: 8),
            ElevatedButton(
              onPressed: _loadAll,
              child: const Text('بحث'),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Text('القيود الحالية (${_restrictions.length})',
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        ..._restrictions.map((r) => Card(
              child: ListTile(
                title: Text('${r['user_id'] ?? '-'} — ${r['restriction_type'] ?? ''}'),
                subtitle: Text('السبب: ${r['reason'] ?? '-'} | ينتهي: ${r['expires_at'] ?? 'دائم'}'),
              ),
            )),
      ],
    );
  }

  Widget _buildRemoteConfigTab() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('إدارة Remote Config والتحكم بالواجهة',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  children: [
                    SizedBox(
                      width: 260,
                      child: TextField(
                        controller: _rcKeyCtrl,
                        decoration: const InputDecoration(
                          labelText: 'المفتاح (Key)',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 150,
                      child: TextField(
                        controller: _rcMinLevelCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'أقل مستوى',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: 200,
                      child: DropdownButtonFormField<String>(
                        initialValue: _rcMembership,
                        decoration: const InputDecoration(
                          labelText: 'نوع العضوية',
                          border: OutlineInputBorder(),
                        ),
                        items: const [
                          DropdownMenuItem(value: 'all', child: Text('الجميع (all)')),
                          DropdownMenuItem(value: 'vip', child: Text('VIP')),
                          DropdownMenuItem(value: 'svip', child: Text('SVIP')),
                          DropdownMenuItem(value: 'host', child: Text('مضيف (host)')),
                        ],
                        onChanged: (v) {
                          if (v != null) setState(() => _rcMembership = v);
                        },
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _rcJsonCtrl,
                  maxLines: 4,
                  decoration: const InputDecoration(
                    labelText: 'قيمة JSON',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _rcDescCtrl,
                  decoration: const InputDecoration(
                    labelText: 'وصف الإعداد (اختياري)',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                ElevatedButton.icon(
                  onPressed: _saving ? null : _saveRemoteConfig,
                  icon: const Icon(Icons.save),
                  label: Text(_saving ? 'جاري الحفظ...' : 'حفظ إعداد Remote Config'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Text('الإعدادات المحفوظة (${_remoteConfigs.length})',
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        ..._remoteConfigs.map((cfg) => Card(
              child: ListTile(
                title: Text('${cfg['config_key'] ?? '-'}'),
                subtitle: Text('${cfg['config_value'] ?? ''}'),
                trailing: IconButton(
                  tooltip: 'تعديل',
                  icon: const Icon(Icons.edit),
                  onPressed: () {
                    setState(() {
                      _rcKeyCtrl.text = '${cfg['config_key'] ?? ''}';
                      final val = cfg['config_value'];
                      _rcJsonCtrl.text = val is String ? val : jsonEncode(val ?? {});
                      _rcDescCtrl.text = '${cfg['description'] ?? ''}';
                    });
                  },
                ),
              ),
            )),
      ],
    );
  }
}
