import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api/halaa_central_admin_api.dart';

class CommerceCatalogPanel extends StatefulWidget {
  const CommerceCatalogPanel({super.key, required this.api});
  final HalaaCentralAdminApi api;
  @override
  State<CommerceCatalogPanel> createState() => _CommerceCatalogPanelState();
}

class _CommerceCatalogPanelState extends State<CommerceCatalogPanel> {
  late Future<List<Map<String, dynamic>>> _catalog = widget.api.commerceCatalog();

  void _reload() => setState(() => _catalog = widget.api.commerceCatalog());

  Future<void> _edit([Map<String, dynamic>? existing]) async {
    await showDialog<void>(context: context, builder: (_) =>
        _GiftEditor(api: widget.api, existing: existing));
    if (mounted) _reload();
  }

  Future<void> _versions() async {
    var code = '';
    final selected = await showDialog<String>(context: context, builder: (ctx) =>
      AlertDialog(title: const Text('إصدارات الهدية'), content: TextField(
        onChanged: (v) => code = v.trim(), decoration: const InputDecoration(labelText: 'رمز الهدية')),
        actions: [TextButton(onPressed: () => Navigator.pop(ctx, code), child: const Text('عرض'))]));
    if (selected == null || selected.isEmpty) return;
    try {
      final result = await widget.api.commerceRead('versions', selected);
      final rows = (result['data'] as List).cast<Map<String, dynamic>>();
      if (!mounted) return;
      final edit = await showDialog<bool>(context: context, builder: (ctx) => SimpleDialog(
        title: Text('إصدارات $selected'), children: [
          if (rows.isEmpty) const ListTile(title: Text('لا توجد إصدارات')),
          for (final g in rows) ListTile(title: Text('${g['name']} · v${g['assetVersion']}'),
            subtitle: Text('${g['price']} COINS · ${g['enabled'] == true ? 'متاحة' : 'مؤرشفة'}'),
            onTap: g == rows.first ? () => Navigator.pop(ctx, true) : null),
        ]));
      if (mounted && edit == true) await _edit(rows.first);
    } catch (e) { if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e'))); }
  }

  @override
  Widget build(BuildContext context) => Column(children: [
    Wrap(children: [
      TextButton(onPressed: _edit, child: const Text('إضافة هدية')),
      TextButton(onPressed: _versions, child: const Text('الإصدارات والأرشيف')),
      IconButton(onPressed: _reload, tooltip: 'تحديث', icon: const Icon(Icons.refresh)),
    ]),
    FutureBuilder<List<Map<String, dynamic>>>(future: _catalog, builder: (_, snap) {
      if (snap.hasError) return Text('${snap.error}');
      if (!snap.hasData) return const LinearProgressIndicator();
      return Column(children: [for (final g in snap.data!)
        ListTile(title: Text('${g['name']}'), subtitle: Text('${g['price']} COINS · v${g['assetVersion']}'),
            trailing: const Icon(Icons.edit), onTap: () => _edit(g))]);
    }),
  ]);
}

class _GiftEditor extends StatefulWidget {
  const _GiftEditor({required this.api, this.existing});
  final HalaaCentralAdminApi api;
  final Map<String, dynamic>? existing;
  @override
  State<_GiftEditor> createState() => _GiftEditorState();
}

class _GiftEditorState extends State<_GiftEditor> {
  late final Map<String, dynamic> _item = {...?widget.existing};
  late bool _enabled = _item['enabled'] != false;
  String? _error;
  bool _busy = false;
  String? _pendingAsset;

  Future<void> _upload() async {
    final result = await FilePicker.platform.pickFiles(withData: true, type: FileType.custom,
        allowedExtensions: ['gif','webp','mp4','json','svga']);
    final f = result?.files.single;
    if (!mounted || f == null || f.bytes == null) return;
    if (f.size > 25000000) { setState(() => _error = 'حجم الأصل يتجاوز 25 ميغابايت'); return; }
    await _operation(() async {
      final mime = {'gif':'image/gif','webp':'image/webp','mp4':'video/mp4','json':'application/json','svga':'application/octet-stream'};
      final res = await widget.api.commerceWrite('assets', {
        'filename': f.name, 'contentType': mime[f.extension?.toLowerCase()], 'dataBase64': base64Encode(f.bytes!),
      });
      _acceptAsset(res);
    });
  }

  void _acceptAsset(Map<String, dynamic> response) {
    final data = response['data'] as Map;
    if (data['state'] == 'verified') {
      _item['assetId'] = data['assetId'];
      _pendingAsset = null;
    } else {
      _pendingAsset = data['assetId']?.toString();
      throw StateError('بانتظار تحقق الخادم من الأصل');
    }
  }

  Future<void> _operation(Future<void> Function() action) async {
    if (_busy) return;
    setState(() { _busy = true; _error = null; });
    try { await action(); }
    catch (e) { if (mounted) setState(() => _error = '$e'); }
    finally { if (mounted) setState(() => _busy = false); }
  }

  Future<void> _save() => _operation(() async {
    final payload = <String, dynamic>{..._item, 'previousVersion': widget.existing?['assetVersion'] ?? 0,
      'enabled': _enabled, 'slot': _item['slot'] ?? 'gift'};
    for (final k in ['price','diamonds','xpValue']) {
      final n = int.tryParse('${payload[k] ?? 0}');
      if (n == null || n < 0 || n > 1000000) throw const FormatException('أدخل أعداداً صحيحة من صفر إلى مليون');
      payload[k] = n;
    }
    await widget.api.commerceWrite('catalog', payload);
    if (mounted) Navigator.pop(context);
  });

  @override
  Widget build(BuildContext context) {
    final id = _item['assetId'];
    return AlertDialog(title: const Text('تعريف الهدية'), content: SingleChildScrollView(child: Column(
      mainAxisSize: MainAxisSize.min, children: [
        for (final f in {'code':'الرمز','name':'الاسم','price':'السعر بعملات COINS','diamonds':'ألماس المستلم','xpValue':'نقاط المرسل'}.entries)
          TextFormField(initialValue: _item[f.key]?.toString(), enabled: !_busy && (f.key != 'code' || widget.existing == null),
              decoration: InputDecoration(labelText: f.value), onChanged: (v) => _item[f.key] = v.trim()),
        DropdownButtonFormField<String>(initialValue: _item['slot'] as String? ?? 'gift',
          items: ['gift','badge','vehicle','entrance','chat','theme','mic'].map((v) => DropdownMenuItem(value: v, child: Text(v))).toList(),
          onChanged: _busy ? null : (v) => _item['slot'] = v),
        SwitchListTile(title: const Text('متاحة في الكتالوج'), value: _enabled, onChanged: _busy ? null : (v) => setState(() => _enabled = v)),
        TextButton(onPressed: _busy ? null : _upload, child: const Text('رفع أصل ومعاينته')),
        if (id != null) Image.network('${widget.api.serverBaseUrl}/api/v1/gifts/assets/${Uri.encodeComponent(id.toString())}',
            height: 72, errorBuilder: (_, error, stack) => const Text('معاينة الصورة غير متاحة لهذه الصيغة')),
        if (_pendingAsset != null) TextButton(onPressed: _busy ? null : () => _operation(() async =>
            _acceptAsset(await widget.api.commerceWrite('assets/resume', {'assetId': _pendingAsset}))), child: const Text('إعادة التحقق')),
        if (_busy) const LinearProgressIndicator(),
        if (_error != null) Text(_error!),
      ],
    )), actions: [
      TextButton(onPressed: _busy ? null : () => Navigator.pop(context), child: const Text('إلغاء')),
      FilledButton(onPressed: _busy || _pendingAsset != null ? null : _save, child: const Text('حفظ إصدار')),
    ]);
  }
}
