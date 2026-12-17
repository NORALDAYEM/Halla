import 'package:material_ui/material_ui.dart';
import 'halaa_room_api_service.dart';
import 'halaa_room_popups_primary.dart';
import 'halaa_room_theme_engine.dart';

Future<void> showHalaaGiftsSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required HalaaRoomApiService api,
  required List<HalaaRoomMemberInfo> recipients,
  String? preselectedRecipientId,
  required Future<void> Function(String recipientId, Map<String, dynamic> gift, int quantity) onSendGift,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'إرسال هدية',
    maxHeightFactor: 0.56,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => _GiftsSheetBody(theme: theme, api: api, recipients: recipients, preselectedRecipientId: preselectedRecipientId, onSendGift: onSendGift),
  );
}

class _GiftsSheetBody extends StatefulWidget {
  final HalaaRoomThemeConfig theme;
  final HalaaRoomApiService api;
  final List<HalaaRoomMemberInfo> recipients;
  final String? preselectedRecipientId;
  final Future<void> Function(String, Map<String, dynamic>, int) onSendGift;
  const _GiftsSheetBody({required this.theme, required this.api, required this.recipients, this.preselectedRecipientId, required this.onSendGift});

  @override
  State<_GiftsSheetBody> createState() => _GiftsSheetBodyState();
}

class _GiftsSheetBodyState extends State<_GiftsSheetBody> {
  String _cat = 'all';
  String? _error;
  int _qty = 1;
  int _balance = 0;
  int _combo = 0;
  bool _sending = false;
  final Set<String> _selected = {};
  List<Map<String, dynamic>> _gifts = [];
  Map<String, dynamic>? _activeGift;

  @override
  void initState() {
    super.initState();
    if (widget.preselectedRecipientId != null && widget.recipients.any((r) => r.id == widget.preselectedRecipientId)) {
      _selected.add(widget.preselectedRecipientId!);
    }
    _load();
  }

  Future<void> _load() async {
    try {
    final catalog = await widget.api.fetchGiftCatalog();
    final bal = await widget.api.fetchCoinBalance();
    if (!mounted) return;
    setState(() {
      _gifts = catalog;
      _balance = bal;
      if (_gifts.isNotEmpty) _activeGift = _gifts.first;
    });
    } catch (error) { if (mounted) setState(() => _error = error.toString()); }
  }

  Future<void> _send({bool combo = false}) async {
    if (_sending || _activeGift == null || _selected.isEmpty) return;
    final recipients = _selected.toList();
    final gift = _activeGift!;
    final quantity = _qty;
    setState(() { _sending = true; _error = null; });
    try {
      for (final id in recipients) {
        await widget.onSendGift(id, gift, quantity);
        if (!mounted) return;
        setState(() => _selected.remove(id));
      }
      final balance = await widget.api.fetchCoinBalance();
      if (mounted) setState(() { _balance = balance; if (combo) _combo++; });
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.theme;
    const cats = [('all', 'الكل'), ('normal', 'عادية'), ('special', 'مميزة'), ('luxury', 'فاخرة'), ('royal', 'ملكية'), ('vip', 'VIP'), ('occasions', 'المناسبات'), ('bag', 'الحقيبة')];
    final list = _cat == 'all' ? _gifts : _gifts.where((g) => g['category'] == _cat).toList();
    final onMic = widget.recipients.where((r) => r.onMic).map((r) => r.id).toList();
    return Column(
      children: [
        if (_sending) const LinearProgressIndicator(),
        if (_error != null) TextButton(onPressed: _load, child: Text(_error!)),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.fromLTRB(12, 6, 12, 4),
          child: Row(
            children: [
              ActionChip(
                label: Text('كل المايكات (${onMic.length})', style: TextStyle(color: t.gold, fontSize: 11)),
                backgroundColor: t.purplePrimary.withAlpha(110),
                onPressed: () => setState(() { _selected..clear()..addAll(onMic); }),
              ),
              const SizedBox(width: 6),
              ...widget.recipients.map((r) {
                final sel = _selected.contains(r.id);
                return Padding(
                  padding: const EdgeInsets.only(left: 6),
                  child: FilterChip(label: Text(r.name, style: TextStyle(color: sel ? Colors.white : t.textSecondary, fontSize: 11)), selected: sel, selectedColor: t.purplePrimary, backgroundColor: t.bgDark.withAlpha(120), onSelected: (v) => setState(() { if (v) { _selected.add(r.id); } else { _selected.remove(r.id); } })),
                );
              }),
            ],
          ),
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: Row(
            children: cats.map((c) => Padding(
              padding: const EdgeInsets.only(left: 6),
              child: ChoiceChip(label: Text(c.$2, style: TextStyle(color: _cat == c.$1 ? Colors.white : t.textSecondary, fontSize: 11)), selected: _cat == c.$1, selectedColor: t.purplePrimary, backgroundColor: t.bgDark.withAlpha(120), onSelected: (_) => setState(() => _cat = c.$1)),
            )).toList(),
          ),
        ),
        Expanded(
          child: GridView.builder(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 4, mainAxisSpacing: 8, crossAxisSpacing: 8, childAspectRatio: 0.78),
            itemCount: list.length,
            itemBuilder: (_, i) {
              final g = list[i];
              final sel = _activeGift?['id'] == g['id'];
              return InkWell(
                onTap: () => setState(() => _activeGift = g),
                borderRadius: BorderRadius.circular(14),
                child: Container(
                  padding: const EdgeInsets.all(6),
                  decoration: BoxDecoration(color: sel ? t.purplePrimary.withAlpha(90) : t.bgDark.withAlpha(110), borderRadius: BorderRadius.circular(14), border: Border.all(color: sel ? t.gold : t.purpleGlow.withAlpha(50), width: sel ? 1.5 : 1)),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text('${g['emoji'] ?? '🎁'}', style: const TextStyle(fontSize: 26)),
                      const SizedBox(height: 4),
                      Text('${g['name'] ?? ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: t.textPrimary, fontSize: 11)),
                      Text('${g['price'] ?? 0} 🪙', style: TextStyle(color: t.gold, fontSize: 11, fontWeight: FontWeight.w700)),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 6, 12, 12),
          child: Row(
            children: [
              Container(padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6), decoration: BoxDecoration(color: t.bgDark.withAlpha(160), borderRadius: BorderRadius.circular(20), border: Border.all(color: t.gold.withAlpha(100))), child: Text('🪙 $_balance', style: TextStyle(color: t.gold, fontWeight: FontWeight.w700, fontSize: 13))),
              const SizedBox(width: 6),
              DropdownButton<int>(
                value: _qty,
                dropdownColor: t.purpleDark,
                style: TextStyle(color: t.textPrimary, fontSize: 13),
                underline: const SizedBox.shrink(),
                items: const [1, 5, 10, 50, 99].map((q) => DropdownMenuItem(value: q, child: Text('x$q'))).toList(),
                onChanged: (v) => setState(() => _qty = v ?? 1),
              ),
              const Spacer(),
              ElevatedButton(onPressed: _sending ? null : () => _send(combo: true), style: ElevatedButton.styleFrom(backgroundColor: t.pinkGlow, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18))), child: Text(_combo > 0 ? 'Combo x$_combo' : 'Combo', style: const TextStyle(fontSize: 12))),
              const SizedBox(width: 6),
              ElevatedButton(onPressed: _sending ? null : () => _send(), style: ElevatedButton.styleFrom(backgroundColor: t.purplePrimary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18))), child: const Text('إرسال', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700))),
            ],
          ),
        ),
      ],
    );
  }
}

Future<void> showHalaaQuickSettingsSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required bool hideChat,
  required bool disableGiftEffects,
  required bool disableEntryEffects,
  required bool hideAnnouncements,
  required bool muteMinorAlerts,
  required String visualQuality,
  required bool canManageRoom,
  required void Function({bool? hideChat, bool? disableGiftEffects, bool? disableEntryEffects, bool? hideAnnouncements, bool? muteMinorAlerts, String? visualQuality}) onUpdatePersonal,
  required VoidCallback onOpenThemes,
  required VoidCallback onMinimize,
  required VoidCallback onReportIssue,
  required VoidCallback onOpenRoomAdmin,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'الإعدادات السريعة',
    maxHeightFactor: 0.78,
    lowQualityMode: visualQuality == 'low',
    builder: (ctx) => StatefulBuilder(
      builder: (_, setLocal) {
        var hc = hideChat;
        var dg = disableGiftEffects;
        var de = disableEntryEffects;
        var ha = hideAnnouncements;
        var ma = muteMinorAlerts;
        var vq = visualQuality;
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 20),
          children: [
            Text('إعداداتك الشخصية (لا تؤثر على بقية الأعضاء)', style: TextStyle(color: theme.gold, fontWeight: FontWeight.w700, fontSize: 13)),
            SwitchListTile(contentPadding: EdgeInsets.zero, title: Text('إخفاء الرسائل الكتابية', style: TextStyle(color: theme.textPrimary, fontSize: 14)), value: hc, onChanged: (v) { setLocal(() => hc = v); onUpdatePersonal(hideChat: v); }),
            SwitchListTile(contentPadding: EdgeInsets.zero, title: Text('إيقاف مؤثرات الهدايا', style: TextStyle(color: theme.textPrimary, fontSize: 14)), value: dg, onChanged: (v) { setLocal(() => dg = v); onUpdatePersonal(disableGiftEffects: v); }),
            SwitchListTile(contentPadding: EdgeInsets.zero, title: Text('إيقاف مؤثرات الدخول', style: TextStyle(color: theme.textPrimary, fontSize: 14)), value: de, onChanged: (v) { setLocal(() => de = v); onUpdatePersonal(disableEntryEffects: v); }),
            SwitchListTile(contentPadding: EdgeInsets.zero, title: Text('إخفاء الإعلانات العامة', style: TextStyle(color: theme.textPrimary, fontSize: 14)), value: ha, onChanged: (v) { setLocal(() => ha = v); onUpdatePersonal(hideAnnouncements: v); }),
            SwitchListTile(contentPadding: EdgeInsets.zero, title: Text('إيقاف الإشعارات غير المهمة', style: TextStyle(color: theme.textPrimary, fontSize: 14)), value: ma, onChanged: (v) { setLocal(() => ma = v); onUpdatePersonal(muteMinorAlerts: v); }),
            const SizedBox(height: 6),
            Text('جودة العرض والأداء', style: TextStyle(color: theme.textSecondary, fontSize: 12)),
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              children: [('low', 'منخفضة'), ('medium', 'متوسطة'), ('high', 'عالية')].map((q) => ChoiceChip(label: Text(q.$2, style: TextStyle(color: vq == q.$1 ? Colors.white : theme.textSecondary)), selected: vq == q.$1, selectedColor: theme.purplePrimary, backgroundColor: theme.bgDark.withAlpha(120), onSelected: (_) { setLocal(() => vq = q.$1); onUpdatePersonal(visualQuality: q.$1); })).toList(),
            ),
            ListTile(contentPadding: EdgeInsets.zero, leading: Icon(Icons.picture_in_picture_alt_rounded, color: theme.purpleGlow), title: Text('تصغير الغرفة', style: TextStyle(color: theme.textPrimary)), onTap: () { Navigator.pop(ctx); onMinimize(); }),
            ListTile(contentPadding: EdgeInsets.zero, leading: Icon(Icons.bug_report_outlined, color: theme.muted), title: Text('الإبلاغ عن مشكلة', style: TextStyle(color: theme.textPrimary)), onTap: () { Navigator.pop(ctx); onReportIssue(); }),
            Divider(color: theme.purpleGlow.withAlpha(55)),
            Text('إعدادات الغرفة العامة (للإدارة والمالك)', style: TextStyle(color: theme.gold, fontWeight: FontWeight.w700, fontSize: 13)),
            ListTile(contentPadding: EdgeInsets.zero, leading: Icon(Icons.palette_rounded, color: theme.pinkGlow), title: Text('تغيير ثيم الغرفة', style: TextStyle(color: theme.textPrimary)), onTap: () { Navigator.pop(ctx); onOpenThemes(); }),
            ListTile(contentPadding: EdgeInsets.zero, leading: Icon(Icons.admin_panel_settings_rounded, color: theme.gold), title: Text('إعدادات الغرفة المتقدمة', style: TextStyle(color: theme.textPrimary)), subtitle: canManageRoom ? null : Text('متاحة لمالك الغرفة والمشرفين — أنشئ غرفتك الخاصة لإدارتها', style: TextStyle(color: theme.textSecondary, fontSize: 12)), onTap: () {
              if (!canManageRoom) {
                ScaffoldMessenger.of(ctx).showSnackBar(const SnackBar(duration: Duration(seconds: 8), content: Text('إعدادات الغرفة المتقدمة متاحة لمالك الغرفة والمشرفين فقط. أنشئ غرفتك الخاصة من قائمة الغرف وستكون مالكها.')));
                return;
              }
              Navigator.pop(ctx); onOpenRoomAdmin();
            }),
          ],
        );
      },
    ),
  );
}

Future<void> showHalaaEmojiStickersSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required HalaaRoomApiService api,
  required void Function(String value, String type) onPicked,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'الإيموجي والملصقات',
    maxHeightFactor: 0.48,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => FutureBuilder<List<Map<String, dynamic>>>(
      future: api.fetchEmojiPacks(),
      builder: (_, snap) {
        final packs = snap.data ?? const [];
        if (packs.isEmpty) return const Center(child: CircularProgressIndicator());
        return DefaultTabController(
          length: packs.length,
          child: Column(
            children: [
              TabBar(isScrollable: true, labelColor: theme.gold, unselectedLabelColor: theme.textSecondary, indicatorColor: theme.purpleGlow, tabs: packs.map((p) => Tab(text: '${p['name'] ?? ''}')).toList()),
              Expanded(
                child: TabBarView(
                  children: packs.map((p) {
                    final items = p['items'] is List ? p['items'] as List : const [];
                    final isText = p['category'] == 'static' || p['category'] == 'animated';
                    return GridView.builder(
                      padding: const EdgeInsets.all(12),
                      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: isText ? 2 : 6, mainAxisSpacing: 8, crossAxisSpacing: 8, childAspectRatio: isText ? 3.2 : 1.0),
                      itemCount: items.length,
                      itemBuilder: (_, i) {
                        final val = '${items[i]}';
                        return InkWell(
                          onTap: () { Navigator.pop(ctx); onPicked(val, isText ? 'sticker' : 'emoji'); },
                          borderRadius: BorderRadius.circular(12),
                          child: Container(alignment: Alignment.center, decoration: BoxDecoration(color: theme.bgDark.withAlpha(110), borderRadius: BorderRadius.circular(12)), child: Text(val, style: TextStyle(fontSize: isText ? 13 : 24, color: theme.textPrimary))),
                        );
                      },
                    );
                  }).toList(),
                ),
              ),
            ],
          ),
        );
      },
    ),
  );
}

Future<void> showHalaaAudioControlSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required bool roomAudioMuted,
  required double roomVolume,
  required bool isOnMic,
  required bool selfMicMuted,
  required bool speakerOn,
  required double musicVolume,
  required double giftSfxVolume,
  required ValueChanged<bool> onToggleRoomAudio,
  required ValueChanged<double> onRoomVolumeChanged,
  required VoidCallback onToggleSelfMic,
  required ValueChanged<bool> onSpeakerChanged,
  required ValueChanged<double> onMusicVolumeChanged,
  required ValueChanged<double> onGiftSfxVolumeChanged,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'التحكم في الصوت',
    maxHeightFactor: 0.62,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => StatefulBuilder(
      builder: (_, setLocal) {
        var rm = roomAudioMuted;
        var rv = roomVolume;
        var sm = selfMicMuted;
        var spk = speakerOn;
        var mv = musicVolume;
        var gv = giftSfxVolume;
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 20),
          children: [
            SwitchListTile(contentPadding: EdgeInsets.zero, title: Text('سماع صوت الغرفة', style: TextStyle(color: theme.textPrimary)), value: !rm, activeThumbColor: theme.speaking, onChanged: (v) { setLocal(() => rm = !v); onToggleRoomAudio(!v); }),
            Row(children: [Icon(Icons.volume_up_rounded, color: theme.purpleGlow, size: 20), Expanded(child: Slider(value: rv, activeColor: theme.purpleGlow, onChanged: (v) { setLocal(() => rv = v); onRoomVolumeChanged(v); }))]),
            if (isOnMic) SwitchListTile(contentPadding: EdgeInsets.zero, title: Text('تشغيل الميكروفون الشخصي', style: TextStyle(color: theme.textPrimary)), value: !sm, activeThumbColor: theme.speaking, onChanged: (_) { setLocal(() => sm = !sm); onToggleSelfMic(); }),
            const SizedBox(height: 6),
            Text('مخرج الصوت المتاح', style: TextStyle(color: theme.textSecondary, fontSize: 12)),
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              children: [
                ChoiceChip(label: Text('مكبر الصوت', style: TextStyle(color: spk ? Colors.white : theme.textSecondary)), selected: spk, selectedColor: theme.purplePrimary, backgroundColor: theme.bgDark.withAlpha(120), onSelected: (_) { setLocal(() => spk = true); onSpeakerChanged(true); }),
                ChoiceChip(label: Text('سماعة الهاتف / بلوتوث', style: TextStyle(color: !spk ? Colors.white : theme.textSecondary)), selected: !spk, selectedColor: theme.purplePrimary, backgroundColor: theme.bgDark.withAlpha(120), onSelected: (_) { setLocal(() => spk = false); onSpeakerChanged(false); }),
              ],
            ),
            const SizedBox(height: 10),
            Text('مستوى صوت الموسيقى', style: TextStyle(color: theme.textSecondary, fontSize: 12)),
            Slider(value: mv, activeColor: theme.pinkGlow, onChanged: (v) { setLocal(() => mv = v); onMusicVolumeChanged(v); }),
            Text('مستوى صوت مؤثرات الهدايا', style: TextStyle(color: theme.textSecondary, fontSize: 12)),
            Slider(value: gv, activeColor: theme.gold, onChanged: (v) { setLocal(() => gv = v); onGiftSfxVolumeChanged(v); }),
          ],
        );
      },
    ),
  );
}

Future<void> showHalaaThemeSelectorSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig currentTheme,
  required HalaaRoomApiService api,
  required bool canPersistRoomTheme,
  required ValueChanged<HalaaRoomThemeConfig> onApplyTheme,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: currentTheme,
    title: 'ثيمات الغرفة',
    maxHeightFactor: 0.72,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => FutureBuilder<Map<String, dynamic>>(
      future: api.fetchThemes(),
      builder: (_, snap) {
        final rawList = snap.data?['themes'];
        final themes = (rawList is List && rawList.isNotEmpty)
            ? rawList.whereType<Map>().map((m) => HalaaRoomThemeConfig.fromJson(Map<String, dynamic>.from(m))).toList()
            : [HalaaRoomThemeConfig.defaultPurple];
        return GridView.builder(
          padding: const EdgeInsets.all(14),
          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 2, mainAxisSpacing: 12, crossAxisSpacing: 12, childAspectRatio: 0.92),
          itemCount: themes.length,
          itemBuilder: (_, i) {
            final th = themes[i];
            final active = th.id == currentTheme.id;
            return Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(gradient: th.backgroundGradient, borderRadius: BorderRadius.circular(18), border: Border.all(color: active ? th.gold : th.purpleGlow.withAlpha(110), width: active ? 2 : 1)),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Container(padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2), decoration: BoxDecoration(color: th.purplePrimary, borderRadius: BorderRadius.circular(8)), child: Text(th.category, style: const TextStyle(color: Colors.white, fontSize: 10))),
                      Text(th.price > 0 ? '${th.price} 🪙' : 'مجاني', style: TextStyle(color: th.price > 0 ? th.gold : th.speaking, fontSize: 11, fontWeight: FontWeight.w700)),
                    ],
                  ),
                  Text(th.name, textAlign: TextAlign.center, style: TextStyle(color: th.textPrimary, fontWeight: FontWeight.w700, fontSize: 13)),
                  ElevatedButton(
                    onPressed: () async {
                      onApplyTheme(th);
                      if (canPersistRoomTheme) await api.updateRoomSettings({'activeThemeId': th.id});
                      if (ctx.mounted) Navigator.pop(ctx);
                    },
                    style: ElevatedButton.styleFrom(backgroundColor: active ? th.speaking : th.purplePrimary, foregroundColor: Colors.white, minimumSize: const Size(double.infinity, 34)),
                    child: Text(active ? 'مفعل حاليًا' : 'تفعيل فوري', style: const TextStyle(fontSize: 12)),
                  ),
                ],
              ),
            );
          },
        );
      },
    ),
  );
}
