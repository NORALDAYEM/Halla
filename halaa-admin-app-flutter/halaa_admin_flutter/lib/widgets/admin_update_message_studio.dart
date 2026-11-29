import 'dart:convert';
import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

class AdminUpdateMessageStudio extends StatefulWidget {
  const AdminUpdateMessageStudio({super.key});

  @override
  State<AdminUpdateMessageStudio> createState() =>
      _AdminUpdateMessageStudioState();
}

class _AdminUpdateMessageStudioState extends State<AdminUpdateMessageStudio> {
  static const String _prefsPrefix = 'admin_update_studio_v1_';

  static const List<String> _accentOptions = <String>[
    '#7C3AED',
    '#D4AF37',
    '#22C55E',
    '#3B82F6',
    '#EC4899',
    '#F59E0B',
    '#EF4444',
  ];

  static const List<Map<String, String>> _styleOptions = <Map<String, String>>[
    {'id': 'classic', 'label': 'كلاسيكي داكن'},
    {'id': 'glass', 'label': 'زجاجي'},
    {'id': 'royal', 'label': 'ملكي ذهبي'},
    {'id': 'banner', 'label': 'شريط مدمج'},
  ];

  String _targetApp = 'user_app';
  bool _allowSkip = true;
  String _dialogStyle = 'classic';
  String _accentColorHex = '#7C3AED';
  bool _isImmediate = true;
  DateTime _scheduledDateTime = DateTime.now().add(const Duration(hours: 1));
  String _instantPushId = '';
  bool _loading = true;

  final TextEditingController _titleController = TextEditingController();
  final TextEditingController _messageController = TextEditingController();
  final TextEditingController _updateBtnController = TextEditingController();
  final TextEditingController _skipBtnController = TextEditingController();

  @override
  void initState() {
    super.initState();
    _loadSettingsForApp(_targetApp);
  }

  @override
  void dispose() {
    _titleController.dispose();
    _messageController.dispose();
    _updateBtnController.dispose();
    _skipBtnController.dispose();
    super.dispose();
  }

  Map<String, dynamic> _defaultConfig(String appKey) {
    final isAdmin = appKey == 'admin_app';
    return <String, dynamic>{
      'title': isAdmin ? 'تحديث لوحة الإدارة' : 'تحديث جديد متاح',
      'message': isAdmin
          ? 'يتوفر إصدار جديد من لوحة الإدارة يتضمن تحسينات في الأداء والأمان.'
          : 'يتوفر إصدار جديد من تطبيق هلا يتضمن مزايا وتحسينات مهمة.',
      'update_button_text': 'تحديث الآن',
      'skip_button_text': 'لاحقاً',
      'allow_skip': true,
      'dialog_style': 'classic',
      'accent_color': '#7C3AED',
      'is_immediate': true,
      'scheduled_at': null,
      'instant_push_id': '',
    };
  }

  Future<void> _loadSettingsForApp(String appKey) async {
    setState(() => _loading = true);
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString('$_prefsPrefix$appKey');
    Map<String, dynamic> data = _defaultConfig(appKey);

    if (raw != null && raw.isNotEmpty) {
      try {
        final decoded = jsonDecode(raw);
        if (decoded is Map<String, dynamic>) {
          data = {...data, ...decoded};
        }
      } catch (_) {}
    }

    if (!mounted) return;
    _titleController.text = (data['title'] ?? '').toString();
    _messageController.text = (data['message'] ?? '').toString();
    _updateBtnController.text =
        (data['update_button_text'] ?? 'تحديث الآن').toString();
    _skipBtnController.text =
        (data['skip_button_text'] ?? 'لاحقاً').toString();

    final parsedScheduled = data['scheduled_at'] != null
        ? DateTime.tryParse(data['scheduled_at'].toString())
        : null;

    setState(() {
      _allowSkip = data['allow_skip'] == true;
      _dialogStyle = (data['dialog_style'] ?? 'classic').toString();
      _accentColorHex = (data['accent_color'] ?? '#7C3AED').toString();
      _isImmediate = data['is_immediate'] != false;
      _scheduledDateTime =
          parsedScheduled ?? DateTime.now().add(const Duration(hours: 1));
      _instantPushId = (data['instant_push_id'] ?? '').toString();
      _loading = false;
    });
  }

  Future<void> _saveSettings() async {
    final prefs = await SharedPreferences.getInstance();
    final payload = <String, dynamic>{
      'title': _titleController.text.trim(),
      'message': _messageController.text.trim(),
      'update_button_text': _updateBtnController.text.trim(),
      'skip_button_text': _skipBtnController.text.trim(),
      'allow_skip': _allowSkip,
      'dialog_style': _dialogStyle,
      'accent_color': _accentColorHex,
      'is_immediate': _isImmediate,
      'scheduled_at':
          _isImmediate ? null : _scheduledDateTime.toUtc().toIso8601String(),
      'instant_push_id': _instantPushId,
    };
    await prefs.setString('$_prefsPrefix$_targetApp', jsonEncode(payload));
  }

  Color _parseHexColor(String hex) {
    final clean = hex.replaceAll('#', '').trim();
    if (clean.length == 6) {
      final val = int.tryParse('FF$clean', radix: 16);
      if (val != null) return Color(val);
    }
    return const Color(0xFF7C3AED);
  }

  Map<String, dynamic> _buildAppVersionPayload() {
    return <String, dynamic>{
      'title': _titleController.text.trim(),
      'message': _messageController.text.trim(),
      'update_button_text': _updateBtnController.text.trim().isEmpty
          ? 'تحديث الآن'
          : _updateBtnController.text.trim(),
      'skip_button_text': _skipBtnController.text.trim().isEmpty
          ? 'لاحقاً'
          : _skipBtnController.text.trim(),
      'allow_skip': _allowSkip,
      'dialog_style': _dialogStyle,
      'accent_color': _accentColorHex,
      'scheduled_at':
          _isImmediate ? null : _scheduledDateTime.toUtc().toIso8601String(),
      'instant_push_id': _instantPushId,
    };
  }

  Future<void> _triggerInstantPush() async {
    final newId = 'push_${DateTime.now().millisecondsSinceEpoch}';
    setState(() {
      _instantPushId = newId;
      _isImmediate = true;
    });
    await _saveSettings();
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('تم توليد معرّف إرسال فوري جديد وحفظه: $newId'),
        backgroundColor: const Color(0xFF16A34A),
      ),
    );
  }

  Future<void> _copyAppVersionJson() async {
    await _saveSettings();
    final fullJson = <String, dynamic>{
      _targetApp: _buildAppVersionPayload(),
    };
    final formatted = const JsonEncoder.withIndent('  ').convert(fullJson);
    await Clipboard.setData(ClipboardData(text: formatted));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('تم نسخ JSON المطابق لحقول AppUpdateGate إلى الحافظة'),
        backgroundColor: Color(0xFF7C3AED),
      ),
    );
  }

  Future<void> _pickScheduleDateTime() async {
    final pickedDate = await showDatePicker(
      context: context,
      initialDate: _scheduledDateTime,
      firstDate: DateTime.now().subtract(const Duration(days: 1)),
      lastDate: DateTime.now().add(const Duration(days: 365)),
    );
    if (pickedDate == null || !mounted) return;

    final pickedTime = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(_scheduledDateTime),
    );
    if (pickedTime == null || !mounted) return;

    setState(() {
      _isImmediate = false;
      _scheduledDateTime = DateTime(
        pickedDate.year,
        pickedDate.month,
        pickedDate.day,
        pickedTime.hour,
        pickedTime.minute,
      );
    });
    await _saveSettings();
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }

    final accentColor = _parseHexColor(_accentColorHex);
    final jsonPreview = const JsonEncoder.withIndent('  ').convert({
      _targetApp: _buildAppVersionPayload(),
    });

    return Directionality(
      textDirection: TextDirection.rtl,
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _buildSectionCard(
              title: 'التطبيق المستهدف',
              child: SegmentedButton<String>(
                segments: const [
                  ButtonSegment<String>(
                    value: 'user_app',
                    label: Text('تطبيق المستخدم'),
                    icon: Icon(Icons.phone_android),
                  ),
                  ButtonSegment<String>(
                    value: 'admin_app',
                    label: Text('لوحة الإدارة'),
                    icon: Icon(Icons.admin_panel_settings),
                  ),
                ],
                selected: <String>{_targetApp},
                onSelectionChanged: (selection) async {
                  final next = selection.first;
                  if (next == _targetApp) return;
                  await _saveSettings();
                  setState(() => _targetApp = next);
                  await _loadSettingsForApp(next);
                },
              ),
            ),
            const SizedBox(height: 16),
            _buildSectionCard(
              title: 'محتوى رسالة التحديث',
              child: Column(
                children: [
                  TextField(
                    controller: _titleController,
                    decoration: const InputDecoration(
                      labelText: 'عنوان الرسالة (title)',
                      border: OutlineInputBorder(),
                    ),
                    onChanged: (_) {
                      setState(() {});
                      _saveSettings();
                    },
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _messageController,
                    maxLines: 3,
                    decoration: const InputDecoration(
                      labelText: 'نص الرسالة (message)',
                      border: OutlineInputBorder(),
                    ),
                    onChanged: (_) {
                      setState(() {});
                      _saveSettings();
                    },
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _updateBtnController,
                          decoration: const InputDecoration(
                            labelText: 'زر التحديث (update_button_text)',
                            border: OutlineInputBorder(),
                          ),
                          onChanged: (_) {
                            setState(() {});
                            _saveSettings();
                          },
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: TextField(
                          controller: _skipBtnController,
                          enabled: _allowSkip,
                          decoration: const InputDecoration(
                            labelText: 'زر التجاوز (skip_button_text)',
                            border: OutlineInputBorder(),
                          ),
                          onChanged: (_) {
                            setState(() {});
                            _saveSettings();
                          },
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('السماح بالتجاوز (allow_skip)'),
                    subtitle: Text(
                      _allowSkip
                          ? 'يمكن للمستخدم تخطي التحديث والمتابعة'
                          : 'تحديث إجباري — لا يمكن التجاوز',
                    ),
                    value: _allowSkip,
                    activeColor: accentColor,
                    onChanged: (val) {
                      setState(() => _allowSkip = val);
                      _saveSettings();
                    },
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            _buildSectionCard(
              title: 'شكل الرسالة ولون الإبراز',
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: _styleOptions.map((item) {
                      final id = item['id']!;
                      final selected = _dialogStyle == id;
                      return ChoiceChip(
                        label: Text(item['label']!),
                        selected: selected,
                        selectedColor: accentColor.withAlpha(60),
                        onSelected: (_) {
                          setState(() => _dialogStyle = id);
                          _saveSettings();
                        },
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 14),
                  const Text(
                    'لون الإبراز (accent_color):',
                    style: TextStyle(fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 10,
                    runSpacing: 10,
                    children: _accentOptions.map((hex) {
                      final color = _parseHexColor(hex);
                      final isSelected =
                          _accentColorHex.toUpperCase() == hex.toUpperCase();
                      return GestureDetector(
                        onTap: () {
                          setState(() => _accentColorHex = hex);
                          _saveSettings();
                        },
                        child: Container(
                          width: 34,
                          height: 34,
                          decoration: BoxDecoration(
                            color: color,
                            shape: BoxShape.circle,
                            border: Border.all(
                              color: isSelected
                                  ? Colors.white
                                  : Colors.transparent,
                              width: 2.5,
                            ),
                            boxShadow: isSelected
                                ? [
                                    BoxShadow(
                                      color: color.withAlpha(140),
                                      blurRadius: 8,
                                    ),
                                  ]
                                : null,
                          ),
                          child: isSelected
                              ? const Icon(Icons.check,
                                  size: 18, color: Colors.white)
                              : null,
                        ),
                      );
                    }).toList(),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            _buildSectionCard(
              title: 'وقت الرسالة والجدولة (scheduled_at)',
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  RadioListTile<bool>(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('إرسال فوري'),
                    value: true,
                    groupValue: _isImmediate,
                    activeColor: accentColor,
                    onChanged: (val) {
                      if (val == null) return;
                      setState(() => _isImmediate = val);
                      _saveSettings();
                    },
                  ),
                  RadioListTile<bool>(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('جدولة بتاريخ وساعة محددة (ISO-8601)'),
                    subtitle: !_isImmediate
                        ? Text(
                            _scheduledDateTime.toUtc().toIso8601String(),
                            style: const TextStyle(fontSize: 12),
                          )
                        : null,
                    value: false,
                    groupValue: _isImmediate,
                    activeColor: accentColor,
                    onChanged: (val) {
                      if (val == null) return;
                      setState(() => _isImmediate = val);
                      _saveSettings();
                    },
                  ),
                  if (!_isImmediate)
                    OutlinedButton.icon(
                      onPressed: _pickScheduleDateTime,
                      icon: const Icon(Icons.schedule),
                      label: const Text('اختيار التاريخ والساعة'),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            _buildSectionCard(
              title: 'معاينة حية فورية',
              child: _buildLivePreview(accentColor),
            ),
            const SizedBox(height: 16),
            Wrap(
              spacing: 12,
              runSpacing: 12,
              children: [
                ElevatedButton.icon(
                  onPressed: _triggerInstantPush,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: accentColor,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 14,
                    ),
                  ),
                  icon: const Icon(Icons.bolt),
                  label: const Text('إرسال فوري للحسابات القديمة الآن'),
                ),
                OutlinedButton.icon(
                  onPressed: _copyAppVersionJson,
                  style: OutlinedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 14,
                    ),
                  ),
                  icon: const Icon(Icons.copy),
                  label: const Text('نسخ JSON لملف app_version.json'),
                ),
              ],
            ),
            if (_instantPushId.isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(
                'آخر instant_push_id محفوظ: $_instantPushId',
                style: TextStyle(
                  fontSize: 12,
                  color: Colors.grey.shade400,
                ),
              ),
            ],
            const SizedBox(height: 16),
            _buildSectionCard(
              title: 'معاينة JSON (app_version.json)',
              child: SelectableText(
                jsonPreview,
                textDirection: TextDirection.ltr,
                style: const TextStyle(
                  fontFamily: 'monospace',
                  fontSize: 12,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSectionCard({required String title, required Widget child}) {
    return Card(
      elevation: 1,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              style: const TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.bold,
              ),
            ),
            const SizedBox(height: 12),
            child,
          ],
        ),
      ),
    );
  }

  Widget _buildLivePreview(Color accentColor) {
    final title = _titleController.text.trim().isEmpty
        ? 'تحديث جديد متاح'
        : _titleController.text.trim();
    final message = _messageController.text.trim().isEmpty
        ? 'يتوفر إصدار جديد يتضمن تحسينات مهمة.'
        : _messageController.text.trim();
    final updateLabel = _updateBtnController.text.trim().isEmpty
        ? 'تحديث الآن'
        : _updateBtnController.text.trim();
    final skipLabel = _skipBtnController.text.trim().isEmpty
        ? 'لاحقاً'
        : _skipBtnController.text.trim();

    if (_dialogStyle == 'banner') {
      return Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: accentColor.withAlpha(35),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: accentColor, width: 1.5),
        ),
        child: Row(
          children: [
            Icon(Icons.system_update, color: accentColor, size: 28),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 14,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(message, style: const TextStyle(fontSize: 12)),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                ElevatedButton(
                  onPressed: () {},
                  style: ElevatedButton.styleFrom(
                    backgroundColor: accentColor,
                    foregroundColor: Colors.white,
                  ),
                  child: Text(updateLabel),
                ),
                if (_allowSkip)
                  TextButton(
                    onPressed: () {},
                    child: Text(skipLabel),
                  ),
              ],
            ),
          ],
        ),
      );
    }

    BoxDecoration decoration;
    Color textColor = Colors.white;

    if (_dialogStyle == 'royal') {
      const gold = Color(0xFFD4AF37);
      decoration = BoxDecoration(
        gradient: const LinearGradient(
          colors: [Color(0xFF1F1607), Color(0xFF0E0B06)],
          begin: Alignment.topRight,
          end: Alignment.bottomLeft,
        ),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: gold, width: 1.6),
        boxShadow: [
          BoxShadow(
            color: gold.withAlpha(65),
            blurRadius: 16,
            offset: const Offset(0, 6),
          ),
        ],
      );
    } else if (_dialogStyle == 'glass') {
      decoration = BoxDecoration(
        color: Colors.white.withAlpha(28),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: accentColor.withAlpha(140), width: 1.4),
      );
    } else {
      decoration = BoxDecoration(
        color: const Color(0xFF12121A),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: accentColor.withAlpha(110), width: 1.2),
      );
    }

    final previewCard = Container(
      padding: const EdgeInsets.all(20),
      decoration: decoration,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          CircleAvatar(
            radius: 24,
            backgroundColor: accentColor.withAlpha(55),
            child: Icon(Icons.rocket_launch, color: accentColor),
          ),
          const SizedBox(height: 12),
          Text(
            title,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: textColor,
              fontSize: 16,
              fontWeight: FontWeight.bold,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            message,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: textColor.withAlpha(210),
              fontSize: 13,
            ),
          ),
          const SizedBox(height: 16),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              if (_allowSkip) ...[
                OutlinedButton(
                  onPressed: () {},
                  style: OutlinedButton.styleFrom(
                    foregroundColor: textColor,
                    side: BorderSide(color: textColor.withAlpha(120)),
                  ),
                  child: Text(skipLabel),
                ),
                const SizedBox(width: 10),
              ],
              ElevatedButton(
                onPressed: () {},
                style: ElevatedButton.styleFrom(
                  backgroundColor: _dialogStyle == 'royal'
                      ? const Color(0xFFD4AF37)
                      : accentColor,
                  foregroundColor:
                      _dialogStyle == 'royal' ? Colors.black : Colors.white,
                ),
                child: Text(updateLabel),
              ),
            ],
          ),
        ],
      ),
    );

    if (_dialogStyle == 'glass') {
      return ClipRRect(
        borderRadius: BorderRadius.circular(20),
        child: Container(
          color: const Color(0xFF0F172A),
          padding: const EdgeInsets.all(12),
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 8, sigmaY: 8),
            child: previewCard,
          ),
        ),
      );
    }

    return previewCard;
  }
}
