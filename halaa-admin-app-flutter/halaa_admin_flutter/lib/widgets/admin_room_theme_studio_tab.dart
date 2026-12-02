import 'dart:convert';
import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
class AdminRoomThemeStudioTab extends StatefulWidget {
  final String serverEndpoint;
  final Future<String> Function()? adminTokenProvider;

  const AdminRoomThemeStudioTab({
    super.key,
    required this.serverEndpoint,
    this.adminTokenProvider,
  });

  @override
  State<AdminRoomThemeStudioTab> createState() => _AdminRoomThemeStudioTabState();
}
class _AdminRoomThemeStudioTabState extends State<AdminRoomThemeStudioTab> {
  final _nameCtrl = TextEditingController(text: 'ثيم هلا البنفسجي');
  final _bgUrlCtrl = TextEditingController();
  final _bgDarkCtrl = TextEditingController(text: '#100820');
  final _primaryCtrl = TextEditingController(text: '#711AC5');
  final _glowCtrl = TextEditingController(text: '#AC45FF');
  final _pinkCtrl = TextEditingController(text: '#E44CFF');
  final _champTitleCtrl = TextEditingController(text: 'مسابقة بطل الغرفة');
  final _treasureTitleCtrl = TextEditingController(text: 'كنز الحظ اليومي');

  double _opacity = 0.22;
  double _radius = 20.0;
  bool _applyAll = true;
  bool _treasureEnabled = true;
  bool _loading = true;
  List<Map<String, dynamic>> _themes = [];
  List<Map<String, dynamic>> _menus = [];

  String get _base => widget.serverEndpoint.replaceAll(RegExp(r'/+$'), '');

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _bgUrlCtrl.dispose();
    _bgDarkCtrl.dispose();
    _primaryCtrl.dispose();
    _glowCtrl.dispose();
    _pinkCtrl.dispose();
    _champTitleCtrl.dispose();
    _treasureTitleCtrl.dispose();
    super.dispose();
  }

  Future<Map<String, String>> _headers() async {
    final h = <String, String>{'Content-Type': 'application/json'};
    if (widget.adminTokenProvider != null) {
      final t = await widget.adminTokenProvider!();
      if (t.isNotEmpty) h['Authorization'] = 'Bearer $t';
    }
    return h;
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final tRes = await http.get(Uri.parse('$_base/api/v1/voice-rooms/themes'));
      final mRes = await http.get(Uri.parse('$_base/api/v1/voice-rooms/dynamic-menus?role=admin'));
      final tData = jsonDecode(tRes.body);
      final mData = jsonDecode(mRes.body);
      if (mounted) {
        setState(() {
          _themes = tData['themes'] is List ? (tData['themes'] as List).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList() : [];
          _menus = mData['menus'] is List ? (mData['menus'] as List).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList() : [];
        });
      }
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _publishTheme() async {
    final res = await http.post(
      Uri.parse('$_base/api/v1/admin/voice-rooms/themes'),
      headers: await _headers(),
      body: jsonEncode({
        'name': _nameCtrl.text.trim(),
        'backgroundUrl': _bgUrlCtrl.text.trim(),
        'applyToAllRooms': _applyAll,
        'colors': {
          'bgDark': _bgDarkCtrl.text.trim(),
          'purplePrimary': _primaryCtrl.text.trim(),
          'purpleGlow': _glowCtrl.text.trim(),
          'pinkGlow': _pinkCtrl.text.trim(),
        },
        'glass': {'opacity': _opacity, 'borderRadius': _radius},
      }),
    );
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(res.statusCode == 200 ? 'تم نشر الثيم عبر HALLA Theme Studio بنجاح' : 'تعذر نشر الثيم (${res.statusCode})')));
    _load();
  }

  Future<void> _toggleMenu(Map<String, dynamic> menu, bool visible) async {
    await http.post(
      Uri.parse('$_base/api/v1/admin/voice-rooms/dynamic-menus'),
      headers: await _headers(),
      body: jsonEncode({...menu, 'visible': visible}),
    );
    _load();
  }

  Future<void> _saveCampaigns() async {
    final h = await _headers();
    await http.post(Uri.parse('$_base/api/v1/admin/voice-rooms/champion'), headers: h, body: jsonEncode({'title': _champTitleCtrl.text.trim()}));
    await http.post(Uri.parse('$_base/api/v1/admin/voice-rooms/treasure'), headers: h, body: jsonEncode({'title': _treasureTitleCtrl.text.trim(), 'enabled': _treasureEnabled}));
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('تم تحديث إعدادات بطل الغرفة وكنز الحظ')));
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    return Directionality(
      textDirection: TextDirection.rtl,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text('HALLA Theme Studio — استوديو ثيمات الغرف الصوتية', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
          const SizedBox(height: 10),
          TextField(controller: _nameCtrl, decoration: const InputDecoration(labelText: 'اسم الثيم', border: OutlineInputBorder())),
          const SizedBox(height: 8),
          TextField(controller: _bgUrlCtrl, decoration: const InputDecoration(labelText: 'رابط خلفية الغرفة (IDrive E2)', border: OutlineInputBorder())),
          const SizedBox(height: 8),
          Row(children: [
            Expanded(child: TextField(controller: _bgDarkCtrl, decoration: const InputDecoration(labelText: 'الخلفية الداكنة', border: OutlineInputBorder()))),
            const SizedBox(width: 8),
            Expanded(child: TextField(controller: _primaryCtrl, decoration: const InputDecoration(labelText: 'البنفسجي الرئيسي', border: OutlineInputBorder()))),
          ]),
          const SizedBox(height: 8),
          Row(children: [
            Expanded(child: TextField(controller: _glowCtrl, decoration: const InputDecoration(labelText: 'لون الإضاءة', border: OutlineInputBorder()))),
            const SizedBox(width: 8),
            Expanded(child: TextField(controller: _pinkCtrl, decoration: const InputDecoration(labelText: 'الوردي المضيء', border: OutlineInputBorder()))),
          ]),
          Slider(value: _opacity, min: 0.12, max: 0.60, label: 'الشفافية', onChanged: (v) => setState(() => _opacity = v)),
          Slider(value: _radius, min: 16, max: 24, divisions: 8, label: 'استدارة الحواف', onChanged: (v) => setState(() => _radius = v)),
          SwitchListTile(title: const Text('تفعيل الثيم لجميع الغرف مباشرة'), value: _applyAll, onChanged: (v) => setState(() => _applyAll = v)),
          ElevatedButton.icon(onPressed: _publishTheme, icon: const Icon(Icons.publish_rounded), label: const Text('حفظ ونشر الثيم دون تحديث APK')),
          const Divider(height: 28),
          Text('الثيمات المنشورة (${_themes.length})', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
          ..._themes.map((th) => ListTile(dense: true, title: Text('${th['name']} (v${th['version'] ?? 1})'), subtitle: Text('التصنيف: ${th['category']} • السعر: ${th['price'] ?? 0}'))),
          const Divider(height: 28),
          const Text('إدارة القوائم والأزرار الديناميكية للغرف', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
          ..._menus.map((m) => SwitchListTile(
            dense: true,
            title: Text('${m['label']} (${m['actionKey']})'),
            subtitle: Text('الترتيب: ${m['order']} • الصلاحية: ${m['requiredRole']}'),
            value: m['visible'] != false,
            onChanged: (v) => _toggleMenu(m, v),
          )),
          const Divider(height: 28),
          const Text('إدارة بطل الغرفة وكنز الحظ', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          TextField(controller: _champTitleCtrl, decoration: const InputDecoration(labelText: 'عنوان مسابقة بطل الغرفة', border: OutlineInputBorder())),
          const SizedBox(height: 8),
          TextField(controller: _treasureTitleCtrl, decoration: const InputDecoration(labelText: 'عنوان كنز الحظ', border: OutlineInputBorder())),
          SwitchListTile(title: const Text('تفعيل كنز الحظ داخل الغرف'), value: _treasureEnabled, onChanged: (v) => setState(() => _treasureEnabled = v)),
          ElevatedButton.icon(onPressed: _saveCampaigns, icon: const Icon(Icons.save_rounded), label: const Text('حفظ إعدادات المسابقات')),
        ],
      ),
    );
  }
}
