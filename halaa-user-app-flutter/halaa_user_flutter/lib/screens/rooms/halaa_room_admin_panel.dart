import 'package:material_ui/material_ui.dart';
import 'halaa_room_api_service.dart';
import 'halaa_room_theme_engine.dart';

Future<void> showHalaaRoomAdminPanel({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required HalaaRoomApiService api,
  required Map<String, dynamic> roomState,
  required VoidCallback onSettingsSaved,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'لوحة إدارة الغرفة المتقدمة',
    maxHeightFactor: 0.84,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => _HalaaRoomAdminPanelBody(
      theme: theme,
      api: api,
      roomState: roomState,
      onSettingsSaved: onSettingsSaved,
    ),
  );
}

class _HalaaRoomAdminPanelBody extends StatefulWidget {
  final HalaaRoomThemeConfig theme;
  final HalaaRoomApiService api;
  final Map<String, dynamic> roomState;
  final VoidCallback onSettingsSaved;

  const _HalaaRoomAdminPanelBody({
    required this.theme,
    required this.api,
    required this.roomState,
    required this.onSettingsSaved,
  });

  @override
  State<_HalaaRoomAdminPanelBody> createState() => _HalaaRoomAdminPanelBodyState();
}

class _HalaaRoomAdminPanelBodyState extends State<_HalaaRoomAdminPanelBody> {
  int _tab = 0;
  bool _saving = false;

  late final TextEditingController _nameCtrl;
  late final TextEditingController _avatarCtrl;
  late final TextEditingController _descCtrl;
  late final TextEditingController _catCtrl;
  late final TextEditingController _welcomeCtrl;
  late final TextEditingController _rulesCtrl;
  late final TextEditingController _passwordCtrl;
  late final TextEditingController _bannedWordsCtrl;
  late final TextEditingController _modIdCtrl;
  late final TextEditingController _modRoleCtrl;

  String _accessMode = 'public';
  int _micCount = 5;
  int _maxMembers = 200;
  bool _directSeat = true;
  String _micLayout = 'single_row';
  bool _requireApproval = false;
  String _chatPermission = 'all';
  bool _allowStickers = true;
  bool _modManageMics = true;
  bool _modKickBan = true;
  bool _modManageChat = true;
  bool _modChangeTheme = false;
  bool _modManageEvents = false;

  @override
  void initState() {
    super.initState();
    final r = widget.roomState;
    _nameCtrl = TextEditingController(text: (r['name'] ?? '').toString());
    _avatarCtrl = TextEditingController(text: (r['avatarUrl'] ?? '').toString());
    _descCtrl = TextEditingController(text: (r['description'] ?? '').toString());
    _catCtrl = TextEditingController(text: (r['category'] ?? 'دردشة صوتية').toString());
    _welcomeCtrl = TextEditingController(text: (r['welcomeMessage'] ?? '').toString());
    _rulesCtrl = TextEditingController(text: (r['rules'] ?? '').toString());
    _passwordCtrl = TextEditingController();
    final bw = r['bannedWords'] is List ? (r['bannedWords'] as List).join(', ') : '';
    _bannedWordsCtrl = TextEditingController(text: bw);
    _modIdCtrl = TextEditingController();
    _modRoleCtrl = TextEditingController(text: 'مشرف');
    _accessMode = (r['accessMode'] ?? 'public').toString();
    _micCount = int.tryParse('${r['micCount'] ?? 5}') ?? 5;
    if (![5, 8, 10, 15, 20].contains(_micCount)) _micCount = 5;
    _maxMembers = int.tryParse('${r['maxMembers'] ?? 200}') ?? 200;
    _directSeat = r['directSeatEnabled'] != false;
    _micLayout = '${r['micLayout'] ?? 'single_row'}';
    _requireApproval = r['requireSeatApproval'] == true;
    _chatPermission = (r['chatPermission'] ?? 'all').toString();
    _allowStickers = r['allowImagesAndStickers'] != false;
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _avatarCtrl.dispose();
    _descCtrl.dispose();
    _catCtrl.dispose();
    _welcomeCtrl.dispose();
    _rulesCtrl.dispose();
    _passwordCtrl.dispose();
    _bannedWordsCtrl.dispose();
    _modIdCtrl.dispose();
    _modRoleCtrl.dispose();
    super.dispose();
  }

  Future<void> _saveSettings(Map<String, dynamic> patch) async {
    setState(() => _saving = true);
    final res = await widget.api.updateRoomSettings(patch);
    if (!mounted) return;
    setState(() => _saving = false);
    final ok = res['ok'] == true;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(ok ? 'تم حفظ إعدادات الغرفة بنجاح' : (res['error']?.toString() ?? 'تعذر الحفظ'))),
    );
    if (ok) widget.onSettingsSaved();
  }

  Widget _field(String label, TextEditingController ctrl, {int maxLines = 1, bool obscure = false}) {
    final t = widget.theme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: TextField(
        controller: ctrl,
        maxLines: maxLines,
        obscureText: obscure,
        style: TextStyle(color: t.textPrimary, fontSize: 14),
        decoration: InputDecoration(
          labelText: label,
          labelStyle: TextStyle(color: t.textSecondary, fontSize: 13),
          filled: true,
          fillColor: t.bgDark.withAlpha(110),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: t.purpleGlow.withAlpha(70))),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: t.purpleGlow.withAlpha(70))),
        ),
      ),
    );
  }

  Widget _saveBtn(VoidCallback onTap, {String label = 'حفظ التغييرات'}) {
    final t = widget.theme;
    return SizedBox(
      width: double.infinity,
      height: 46,
      child: ElevatedButton(
        onPressed: _saving ? null : onTap,
        style: ElevatedButton.styleFrom(
          backgroundColor: t.purplePrimary,
          foregroundColor: t.textPrimary,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        ),
        child: _saving
            ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
            : Text(label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.theme;
    const tabs = ['الأساسية', 'الدخول', 'المايكات', 'الدردشة', 'المشرفون'];
    return Column(
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          child: Row(
            children: List.generate(tabs.length, (i) {
              final active = _tab == i;
              return Padding(
                padding: const EdgeInsets.only(left: 6),
                child: ChoiceChip(
                  label: Text(tabs[i], style: TextStyle(color: active ? Colors.white : t.textSecondary, fontSize: 13)),
                  selected: active,
                  selectedColor: t.purplePrimary,
                  backgroundColor: t.bgDark.withAlpha(120),
                  onSelected: (_) => setState(() => _tab = i),
                ),
              );
            }),
          ),
        ),
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 18),
            child: _buildTabBody(),
          ),
        ),
      ],
    );
  }

  Widget _buildTabBody() {
    final t = widget.theme;
    if (_tab == 0) {
      return Column(
        children: [
          _field('اسم الغرفة', _nameCtrl),
          _field('رابط صورة الغرفة', _avatarCtrl),
          _field('التصنيف', _catCtrl),
          _field('وصف الغرفة', _descCtrl, maxLines: 2),
          _field('الرسالة الترحيبية', _welcomeCtrl, maxLines: 2),
          _field('قوانين الغرفة', _rulesCtrl, maxLines: 3),
          const SizedBox(height: 6),
          _saveBtn(() => _saveSettings({
            'name': _nameCtrl.text.trim(),
            'avatarUrl': _avatarCtrl.text.trim(),
            'category': _catCtrl.text.trim(),
            'description': _descCtrl.text.trim(),
            'welcomeMessage': _welcomeCtrl.text.trim(),
            'rules': _rulesCtrl.text.trim(),
          })),
        ],
      );
    }
    if (_tab == 1) {
      const modes = {
        'public': 'غرفة عامة',
        'private': 'غرفة خاصة',
        'password': 'غرفة بكلمة مرور',
        'friends': 'للأصدقاء فقط',
        'allowlist': 'للأعضاء المسموح لهم',
      };
      final banned = (widget.roomState['bannedUsers'] is Map)
          ? Map<String, dynamic>.from(widget.roomState['bannedUsers'] as Map)
          : <String, dynamic>{};
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('نوع الدخول للغرفة', style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: modes.entries.map((e) {
              final sel = _accessMode == e.key;
              return ChoiceChip(
                label: Text(e.value, style: TextStyle(color: sel ? Colors.white : t.textSecondary)),
                selected: sel,
                selectedColor: t.purplePrimary,
                backgroundColor: t.bgDark.withAlpha(120),
                onSelected: (_) => setState(() => _accessMode = e.key),
              );
            }).toList(),
          ),
          const SizedBox(height: 12),
          if (_accessMode == 'password') _field('كلمة مرور الغرفة الجديدة', _passwordCtrl, obscure: true),
          Row(
            children: [
              Text('الحد الأقصى للأعضاء: $_maxMembers', style: TextStyle(color: t.textPrimary)),
              Expanded(
                child: Slider(
                  value: _maxMembers.toDouble().clamp(20, 500),
                  min: 20,
                  max: 500,
                  divisions: 24,
                  activeColor: t.purpleGlow,
                  onChanged: (v) => setState(() => _maxMembers = v.round()),
                ),
              ),
            ],
          ),
          _saveBtn(() => _saveSettings({
            'accessMode': _accessMode,
            'maxMembers': _maxMembers,
            if (_accessMode == 'password' && _passwordCtrl.text.isNotEmpty) 'password': _passwordCtrl.text,
          })),
          const SizedBox(height: 16),
          Text('قائمة المحظورين (${banned.length})', style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          if (banned.isEmpty)
            Text('لا يوجد أعضاء محظورون حاليًا.', style: TextStyle(color: t.textSecondary, fontSize: 13))
          else
            ...banned.entries.map((entry) => ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(entry.key, style: TextStyle(color: t.textPrimary)),
              subtitle: Text((entry.value is Map ? entry.value['reason'] : '')?.toString() ?? '', style: TextStyle(color: t.textSecondary, fontSize: 12)),
              trailing: TextButton(
                onPressed: () async {
                  await widget.api.memberAction(action: 'unban', targetUserId: entry.key);
                  widget.onSettingsSaved();
                },
                child: Text('إلغاء الحظر', style: TextStyle(color: t.speaking)),
              ),
            )),
        ],
      );
    }
    if (_tab == 2) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('عدد المايكات في الغرفة', style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            children: [5, 8, 10, 15, 20].map((count) {
              final sel = _micCount == count;
              return ChoiceChip(
                label: Text('$count مايك', style: TextStyle(color: sel ? Colors.white : t.textSecondary)),
                selected: sel,
                selectedColor: t.purplePrimary,
                backgroundColor: t.bgDark.withAlpha(120),
                onSelected: (_) => setState(() => _micCount = count),
              );
            }).toList(),
          ),
          const SizedBox(height: 12),
          Text('تخطيط المقاعد', style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            children: {'single_row': 'شبكة', 'zego_host_top': 'المضيف بالأعلى'}.entries.map((e) {
              final sel = _micLayout == e.key;
              return ChoiceChip(
                label: Text(e.value, style: TextStyle(color: sel ? Colors.white : t.textSecondary)),
                selected: sel,
                selectedColor: t.purplePrimary,
                backgroundColor: t.bgDark.withAlpha(120),
                onSelected: (_) => setState(() => _micLayout = e.key),
              );
            }).toList(),
          ),
          const SizedBox(height: 12),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text('السماح بالجلوس المباشر على المايك', style: TextStyle(color: t.textPrimary, fontSize: 14)),
            value: _directSeat,
            activeThumbColor: t.speaking,
            onChanged: (v) => setState(() => _directSeat = v),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text('اشتراط موافقة الإدارة للجلوس', style: TextStyle(color: t.textPrimary, fontSize: 14)),
            value: _requireApproval,
            activeThumbColor: t.purpleGlow,
            onChanged: (v) => setState(() => _requireApproval = v),
          ),
          const SizedBox(height: 10),
          _saveBtn(() => _saveSettings({
            'micCount': _micCount,
            'micLayout': _micLayout,
            'directSeatEnabled': _directSeat,
            'requireSeatApproval': _requireApproval,
          })),
        ],
      );
    }
    if (_tab == 3) {
      const perms = {'all': 'الجميع', 'members': 'الأعضاء المسجلون', 'vip': 'VIP / SVIP فقط', 'moderators': 'المشرفون فقط'};
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('صلاحية الكتابة في الدردشة', style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: perms.entries.map((e) {
              final sel = _chatPermission == e.key;
              return ChoiceChip(
                label: Text(e.value, style: TextStyle(color: sel ? Colors.white : t.textSecondary)),
                selected: sel,
                selectedColor: t.purplePrimary,
                backgroundColor: t.bgDark.withAlpha(120),
                onSelected: (_) => setState(() => _chatPermission = e.key),
              );
            }).toList(),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text('السماح بالصور والملصقات', style: TextStyle(color: t.textPrimary, fontSize: 14)),
            value: _allowStickers,
            activeThumbColor: t.speaking,
            onChanged: (v) => setState(() => _allowStickers = v),
          ),
          _field('الكلمات المحظورة (افصل بينها بفاصلة)', _bannedWordsCtrl, maxLines: 2),
          _saveBtn(() => _saveSettings({
            'chatPermission': _chatPermission,
            'allowImagesAndStickers': _allowStickers,
            'bannedWords': _bannedWordsCtrl.text.split(',').map((e) => e.trim()).where((e) => e.isNotEmpty).toList(),
          })),
        ],
      );
    }

    final mods = (widget.roomState['moderators'] is Map)
        ? Map<String, dynamic>.from(widget.roomState['moderators'] as Map)
        : <String, dynamic>{};
    final logs = (widget.roomState['auditLog'] is List) ? widget.roomState['auditLog'] as List : const [];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('إضافة مشرف أو دور مخصص', style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        _field('معرف العضو (User ID)', _modIdCtrl),
        _field('اسم الدور الإداري', _modRoleCtrl),
        CheckboxListTile(contentPadding: EdgeInsets.zero, title: Text('إدارة المايكات', style: TextStyle(color: t.textPrimary, fontSize: 13)), value: _modManageMics, onChanged: (v) => setState(() => _modManageMics = v ?? true)),
        CheckboxListTile(contentPadding: EdgeInsets.zero, title: Text('الطرد والحظر', style: TextStyle(color: t.textPrimary, fontSize: 13)), value: _modKickBan, onChanged: (v) => setState(() => _modKickBan = v ?? true)),
        CheckboxListTile(contentPadding: EdgeInsets.zero, title: Text('إدارة الدردشة والإعلانات', style: TextStyle(color: t.textPrimary, fontSize: 13)), value: _modManageChat, onChanged: (v) => setState(() => _modManageChat = v ?? true)),
        CheckboxListTile(contentPadding: EdgeInsets.zero, title: Text('تغيير ثيم الغرفة', style: TextStyle(color: t.textPrimary, fontSize: 13)), value: _modChangeTheme, onChanged: (v) => setState(() => _modChangeTheme = v ?? false)),
        CheckboxListTile(contentPadding: EdgeInsets.zero, title: Text('إدارة الفعاليات', style: TextStyle(color: t.textPrimary, fontSize: 13)), value: _modManageEvents, onChanged: (v) => setState(() => _modManageEvents = v ?? false)),
        _saveBtn(() async {
          if (_modIdCtrl.text.trim().isEmpty) return;
          await widget.api.manageModerator({
            'action': 'assign',
            'targetUserId': _modIdCtrl.text.trim(),
            'roleName': _modRoleCtrl.text.trim().isEmpty ? 'مشرف' : _modRoleCtrl.text.trim(),
            'canManageMics': _modManageMics,
            'canKickBan': _modKickBan,
            'canManageChat': _modManageChat,
            'canChangeTheme': _modChangeTheme,
            'canManageEvents': _modManageEvents,
          });
          _modIdCtrl.clear();
          widget.onSettingsSaved();
        }, label: 'تعيين المشرف'),
        const SizedBox(height: 16),
        Text('المشرفون الحاليون (${mods.length})', style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w700)),
        ...mods.entries.map((e) {
          final m = e.value is Map ? Map<String, dynamic>.from(e.value as Map) : <String, dynamic>{};
          return ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text('${m['userName'] ?? e.key} (${m['roleName'] ?? 'مشرف'})', style: TextStyle(color: t.textPrimary, fontSize: 13)),
            trailing: IconButton(
              icon: Icon(Icons.delete_outline_rounded, color: t.muted),
              onPressed: () async {
                await widget.api.manageModerator({'action': 'remove', 'targetUserId': e.key});
                widget.onSettingsSaved();
              },
            ),
          );
        }),
        const SizedBox(height: 12),
        Text('سجل العمليات الإدارية (${logs.length})', style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        ...logs.take(10).map((item) {
          final l = item is Map ? item : const {};
          return Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: Text('• ${l['actorName'] ?? ''}: ${l['action'] ?? ''} (${(l['createdAt'] ?? '').toString().split('T').first})',
                style: TextStyle(color: t.textSecondary, fontSize: 12)),
          );
        }),
      ],
    );
  }
}
