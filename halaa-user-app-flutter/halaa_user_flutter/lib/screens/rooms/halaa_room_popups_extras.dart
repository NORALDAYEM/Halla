import 'package:material_ui/material_ui.dart';
import 'halaa_room_api_service.dart';
import 'halaa_room_theme_engine.dart';

Future<void> showHalaaChampionSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required HalaaRoomApiService api,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'بطل الغرفة',
    maxHeightFactor: 0.78,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => FutureBuilder<Map<String, dynamic>>(
      future: api.fetchChampion(),
      builder: (_, snap) {
        if (!snap.hasData) return const Center(child: CircularProgressIndicator());
        final raw = snap.data?['champion'];
        final c = raw is Map ? Map<String, dynamic>.from(raw) : const <String, dynamic>{};
        final top10 = c['top10'] is List ? c['top10'] as List : const [];
        final prizes = c['prizes'] is List ? c['prizes'] as List : const [];
        final cur = c['currentChampion'] is Map ? c['currentChampion'] as Map : null;
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 20),
          children: [
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                gradient: LinearGradient(colors: [theme.gold.withAlpha(65), theme.purplePrimary.withAlpha(90)]),
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: theme.gold.withAlpha(170), width: 1.5),
              ),
              child: Column(
                children: [
                  Icon(Icons.workspace_premium_rounded, color: theme.gold, size: 42),
                  const SizedBox(height: 6),
                  Text('${c['title'] ?? 'مسابقة بطل الغرفة'}', style: TextStyle(color: theme.gold, fontSize: 16, fontWeight: FontWeight.w800)),
                  Text(cur != null ? '${cur['name']} • ${cur['points']} نقطة' : 'كن أول بطل للغرفة!', style: TextStyle(color: theme.textPrimary, fontSize: 14)),
                  const SizedBox(height: 4),
                  Text('${c['rules'] ?? ''}', textAlign: TextAlign.center, style: TextStyle(color: theme.textSecondary, fontSize: 12)),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Text('الجوائز المتاحة', style: TextStyle(color: theme.gold, fontWeight: FontWeight.w700)),
            ...prizes.map((p) {
              final m = p is Map ? p : const {};
              return ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                leading: CircleAvatar(radius: 14, backgroundColor: theme.gold.withAlpha(55), child: Text('${m['rank'] ?? '-'}', style: TextStyle(color: theme.gold, fontSize: 12))),
                title: Text('${m['title'] ?? ''}', style: TextStyle(color: theme.textPrimary, fontSize: 13)),
              );
            }),
            const SizedBox(height: 10),
            Text('أفضل 10 مشاركين', style: TextStyle(color: theme.textPrimary, fontWeight: FontWeight.w700)),
            if (top10.isEmpty)
              Padding(padding: const EdgeInsets.only(top: 6), child: Text('ابدأ التفاعل لتصدر القائمة.', style: TextStyle(color: theme.textSecondary, fontSize: 12)))
            else
              ...List.generate(top10.length, (i) {
                final u = top10[i] is Map ? top10[i] as Map : const {};
                return ListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  leading: Text('#${i + 1}', style: TextStyle(color: i < 3 ? theme.gold : theme.textSecondary, fontWeight: FontWeight.w700)),
                  title: Text('${u['name'] ?? ''}', style: TextStyle(color: theme.textPrimary, fontSize: 13)),
                  trailing: Text('${u['points'] ?? 0} نقطة', style: TextStyle(color: theme.gold, fontSize: 12)),
                );
              }),
          ],
        );
      },
    ),
  );
}

Future<void> showHalaaLuckyTreasureSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required HalaaRoomApiService api,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'كنز الحظ',
    maxHeightFactor: 0.72,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => _LuckyTreasureBody(theme: theme, api: api),
  );
}

class _LuckyTreasureBody extends StatefulWidget {
  final HalaaRoomThemeConfig theme;
  final HalaaRoomApiService api;
  const _LuckyTreasureBody({required this.theme, required this.api});

  @override
  State<_LuckyTreasureBody> createState() => _LuckyTreasureBodyState();
}

class _LuckyTreasureBodyState extends State<_LuckyTreasureBody> {
  Map<String, dynamic> _data = {};
  bool _loading = true;
  bool _claiming = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final res = await widget.api.fetchTreasure();
    if (!mounted) return;
    setState(() {
      _data = res['treasure'] is Map ? Map<String, dynamic>.from(res['treasure'] as Map) : {};
      _loading = false;
    });
  }

  Future<void> _claim() async {
    setState(() => _claiming = true);
    final res = await widget.api.claimTreasure();
    if (!mounted) return;
    setState(() => _claiming = false);
    final rew = res['reward'] is Map ? res['reward']['label'] : null;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(res['ok'] == true ? 'تم فتح الصندوق! حصلت على: ${rew ?? 'مكافأة'}' : '${res['error'] ?? 'تعذر فتح الصندوق'}')),
    );
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.theme;
    if (_loading) return const Center(child: CircularProgressIndicator());
    final canClaim = _data['canClaim'] == true;
    final rem = int.tryParse('${_data['remainingSec'] ?? 0}') ?? 0;
    final rewards = _data['rewards'] is List ? _data['rewards'] as List : const [];
    final history = _data['history'] is List ? _data['history'] as List : const [];
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 20),
      children: [
        Icon(Icons.card_giftcard_rounded, size: 60, color: t.gold),
        const SizedBox(height: 8),
        Text('${_data['title'] ?? 'كنز الحظ اليومي'}', textAlign: TextAlign.center, style: TextStyle(color: t.gold, fontSize: 17, fontWeight: FontWeight.w800)),
        const SizedBox(height: 6),
        Text('${_data['conditionText'] ?? ''}', textAlign: TextAlign.center, style: TextStyle(color: t.textSecondary, fontSize: 12)),
        const SizedBox(height: 8),
        Text('مرات الاستفادة: ${_data['claimCount'] ?? 0}${rem > 0 ? ' • المتبقي: ${(rem / 60).ceil()} دقيقة' : ''}', textAlign: TextAlign.center, style: TextStyle(color: t.textPrimary, fontSize: 13)),
        const SizedBox(height: 12),
        ElevatedButton(
          onPressed: (!canClaim || _claiming) ? null : _claim,
          style: ElevatedButton.styleFrom(backgroundColor: t.gold, foregroundColor: const Color(0xFF100820), minimumSize: const Size(double.infinity, 46), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
          child: Text(canClaim ? 'فتح الصندوق الآن' : 'بانتظار الاستحقاق', style: const TextStyle(fontWeight: FontWeight.w800)),
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: rewards.map((r) => Chip(backgroundColor: t.bgDark.withAlpha(150), label: Text('${r is Map ? r['label'] : r}', style: TextStyle(color: t.gold, fontSize: 12)))).toList(),
        ),
        if (history.isNotEmpty) ...[
          const SizedBox(height: 12),
          Text('سجل المكافآت', style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w700, fontSize: 13)),
          ...history.take(6).map((h) {
            final m = h is Map ? h : const {};
            final rew = m['reward'] is Map ? m['reward']['label'] : '';
            return ListTile(dense: true, contentPadding: EdgeInsets.zero, title: Text('$rew', style: TextStyle(color: t.textSecondary, fontSize: 12)));
          }),
        ],
      ],
    );
  }
}

Future<void> showHalaaPrivateMessagesSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required HalaaRoomApiService api,
  String? initialPeerId,
  String? initialPeerName,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'الرسائل الخاصة',
    maxHeightFactor: 0.78,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => _PrivateMessagesBody(theme: theme, api: api, initialPeerId: initialPeerId, initialPeerName: initialPeerName),
  );
}

class _PrivateMessagesBody extends StatefulWidget {
  final HalaaRoomThemeConfig theme;
  final HalaaRoomApiService api;
  final String? initialPeerId;
  final String? initialPeerName;
  const _PrivateMessagesBody({required this.theme, required this.api, this.initialPeerId, this.initialPeerName});

  @override
  State<_PrivateMessagesBody> createState() => _PrivateMessagesBodyState();
}

class _PrivateMessagesBodyState extends State<_PrivateMessagesBody> {
  String _tab = 'chats';
  String? _peerId;
  String _peerName = '';
  List<Map<String, dynamic>> _convs = [];
  bool _loading = true;
  final _ctrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _peerId = widget.initialPeerId;
    _peerName = widget.initialPeerName ?? '';
    _load();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final res = await widget.api.fetchPrivateMessages(peerId: _peerId ?? '');
    if (!mounted) return;
    final list = res['conversations'];
    setState(() {
      _convs = list is List ? list.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList() : [];
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.theme;
    if (_peerId != null) {
      final msgs = _convs.isNotEmpty && _convs.first['messages'] is List ? _convs.first['messages'] as List : const [];
      return Column(
        children: [
          ListTile(
            leading: IconButton(icon: Icon(Icons.arrow_forward_rounded, color: t.textPrimary), onPressed: () { setState(() => _peerId = null); _load(); }),
            title: Text(_peerName.isNotEmpty ? _peerName : _peerId!, style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w700)),
            trailing: IconButton(icon: Icon(Icons.block_rounded, color: t.muted), onPressed: () => widget.api.blockUser(_peerId!)),
          ),
          Expanded(
            child: ListView.builder(
              padding: const EdgeInsets.all(12),
              itemCount: msgs.length,
              itemBuilder: (_, i) {
                final m = msgs[i] is Map ? msgs[i] as Map : const {};
                final mine = m['fromId'] == widget.api.userId;
                return Align(
                  alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
                  child: Container(
                    margin: const EdgeInsets.only(bottom: 6),
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                    decoration: BoxDecoration(color: mine ? t.purplePrimary : t.bgDark.withAlpha(160), borderRadius: BorderRadius.circular(14)),
                    child: Text('${m['text'] ?? ''}', style: TextStyle(color: t.textPrimary, fontSize: 13)),
                  ),
                );
              },
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(10),
            child: Row(
              children: [
                Expanded(child: TextField(controller: _ctrl, style: TextStyle(color: t.textPrimary, fontSize: 13), decoration: InputDecoration(hintText: 'اكتب رسالة خاصة (الصوت مستمر)...', hintStyle: TextStyle(color: t.textSecondary, fontSize: 12), filled: true, fillColor: t.bgDark.withAlpha(140), border: OutlineInputBorder(borderRadius: BorderRadius.circular(20), borderSide: BorderSide.none)))),
                IconButton(icon: Icon(Icons.send_rounded, color: t.purpleGlow), onPressed: () async { if (_ctrl.text.trim().isEmpty) return; await widget.api.sendPrivateMessage(toUserId: _peerId!, toUserName: _peerName, text: _ctrl.text.trim()); _ctrl.clear(); _load(); }),
              ],
            ),
          ),
        ],
      );
    }

    const tabs = [('chats', 'المحادثات'), ('unread', 'غير المقروءة'), ('friends', 'الصداقة'), ('alerts', 'الإشعارات'), ('admin', 'الإدارة')];
    return Column(
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          child: Row(
            children: tabs.map((tab) => Padding(
              padding: const EdgeInsets.only(left: 6),
              child: ChoiceChip(label: Text(tab.$2, style: TextStyle(color: _tab == tab.$1 ? Colors.white : t.textSecondary, fontSize: 12)), selected: _tab == tab.$1, selectedColor: t.purplePrimary, backgroundColor: t.bgDark.withAlpha(120), onSelected: (_) => setState(() => _tab = tab.$1)),
            )).toList(),
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _convs.isEmpty
                  ? Center(child: Text('لا توجد محادثات خاصة حاليًا.', style: TextStyle(color: t.textSecondary, fontSize: 13)))
                  : ListView.builder(
                      padding: const EdgeInsets.all(12),
                      itemCount: _convs.length,
                      itemBuilder: (_, i) {
                        final c = _convs[i];
                        final parts = c['participants'] is List ? (c['participants'] as List).map((e) => '$e').toList() : <String>[];
                        final peer = parts.firstWhere((p) => p != widget.api.userId, orElse: () => parts.isNotEmpty ? parts.first : '');
                        return ListTile(
                          leading: CircleAvatar(backgroundColor: t.purplePrimary, child: const Icon(Icons.person_rounded, color: Colors.white)),
                          title: Text('${c['peerName'] ?? peer}', style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w600)),
                          onTap: () { setState(() { _peerId = peer; _peerName = '${c['peerName'] ?? peer}'; }); _load(); },
                        );
                      },
                    ),
        ),
      ],
    );
  }
}

Future<void> showHalaaMoreToolsSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required List<HalaaDynamicButtonConfig> tools,
  required void Function(HalaaDynamicButtonConfig tool) onToolSelected,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'المزيد والأدوات',
    maxHeightFactor: 0.58,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => GridView.builder(
      padding: const EdgeInsets.all(16),
      shrinkWrap: true,
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 4, mainAxisSpacing: 14, crossAxisSpacing: 10, childAspectRatio: 0.85),
      itemCount: tools.length,
      itemBuilder: (_, i) {
        final item = tools[i];
        return InkWell(
          onTap: () { Navigator.of(ctx).pop(); onToolSelected(item); },
          borderRadius: BorderRadius.circular(14),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Container(width: 48, height: 48, decoration: BoxDecoration(color: item.color.withAlpha(45), borderRadius: BorderRadius.circular(16), border: Border.all(color: item.color.withAlpha(130))), child: Icon(item.iconData, color: item.color, size: 24)),
              const SizedBox(height: 6),
              Text(item.label, maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.center, style: TextStyle(color: theme.textPrimary, fontSize: 11)),
            ],
          ),
        );
      },
    ),
  );
}
