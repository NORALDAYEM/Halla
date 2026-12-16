import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';
import 'halaa_room_api_service.dart';
import 'halaa_room_theme_engine.dart';

class HalaaRoomMemberInfo {
  final String id;
  final String name;
  final String role;
  final int level;
  final bool onMic;
  final int? seatIndex;
  final bool isMuted;
  final bool isVip;
  final bool isFriend;

  const HalaaRoomMemberInfo({
    required this.id,
    required this.name,
    this.role = 'member',
    this.level = 1,
    this.onMic = false,
    this.seatIndex,
    this.isMuted = false,
    this.isVip = false,
    this.isFriend = false,
  });
}

Future<void> showHalaaExitRoomSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required String roomName,
  required String roomId,
  required VoidCallback onLeave,
  required VoidCallback onMinimize,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'الخروج من الغرفة',
    maxHeightFactor: 0.42,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => Padding(
      padding: const EdgeInsets.fromLTRB(18, 14, 18, 20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              CircleAvatar(radius: 24, backgroundColor: theme.purplePrimary, child: Icon(Icons.mic_rounded, color: theme.textPrimary)),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(roomName, style: TextStyle(color: theme.textPrimary, fontSize: 16, fontWeight: FontWeight.w700)),
                    Text('ID: $roomId', style: TextStyle(color: theme.textSecondary, fontSize: 12)),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Text('هل تريد مغادرة الغرفة؟', style: TextStyle(color: theme.textPrimary, fontSize: 15)),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: ElevatedButton.icon(
                  onPressed: () { Navigator.of(ctx).pop(); onLeave(); },
                  icon: const Icon(Icons.power_settings_new_rounded, size: 18),
                  label: const Text('مغادرة الغرفة'),
                  style: ElevatedButton.styleFrom(backgroundColor: theme.muted, foregroundColor: Colors.white, minimumSize: const Size(0, 46), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: ElevatedButton.icon(
                  onPressed: () { Navigator.of(ctx).pop(); onMinimize(); },
                  icon: const Icon(Icons.picture_in_picture_alt_rounded, size: 18),
                  label: const Text('تصغير الغرفة'),
                  style: ElevatedButton.styleFrom(backgroundColor: theme.purplePrimary, foregroundColor: Colors.white, minimumSize: const Size(0, 46), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: Text('إلغاء', style: TextStyle(color: theme.textSecondary, fontSize: 14))),
        ],
      ),
    ),
  );
}

Future<void> showHalaaShareRoomSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required String roomName,
  required String roomId,
  bool lowQualityMode = false,
}) {
  final roomUri = Uri(scheme: 'https', host: 'noraldayem.github.io', path: '/Halla/mobile-update.html', queryParameters: {'app': 'user_app', 'roomID': roomId});
  final directLink = roomUri.toString();
  final shareText = 'حمّل تطبيق هلا (Android وiPhone فقط) ثم انضم إلى غرفة "$roomName" (ID: $roomId): $directLink';
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'مشاركة الغرفة',
    maxHeightFactor: 0.62,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 20),
      child: Column(
        children: [
          HalaaGlassBox(
            theme: theme,
            padding: const EdgeInsets.all(12),
            enableBlur: false,
            child: Row(
              children: [
                CircleAvatar(radius: 24, backgroundColor: theme.purplePrimary, child: Icon(Icons.graphic_eq_rounded, color: theme.textPrimary)),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(roomName, style: TextStyle(color: theme.textPrimary, fontWeight: FontWeight.w700, fontSize: 15)),
                      Text('معرف الغرفة: $roomId', style: TextStyle(color: theme.textSecondary, fontSize: 12)),
                      Text(directLink, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: theme.purpleGlow, fontSize: 11)),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          Wrap(
            spacing: 14,
            runSpacing: 12,
            alignment: WrapAlignment.center,
            children: [
              _shareItem(ctx, theme, Icons.link_rounded, 'نسخ الرابط', theme.purpleGlow, () async {
                await Clipboard.setData(ClipboardData(text: directLink));
                if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(const SnackBar(content: Text('تم نسخ رابط الغرفة')));
              }),
              _shareItem(ctx, theme, Icons.chat_rounded, 'واتساب', const Color(0xFF25D366), () {
                launchUrl(Uri(scheme: 'https', host: 'wa.me', path: '/', queryParameters: {'text': shareText}), mode: LaunchMode.externalApplication);
              }),
              _shareItem(ctx, theme, Icons.send_rounded, 'تيليجرام', const Color(0xFF229ED9), () {
                launchUrl(Uri(scheme: 'https', host: 't.me', path: '/share/url', queryParameters: {'url': directLink, 'text': roomName}), mode: LaunchMode.externalApplication);
              }),
              _shareItem(ctx, theme, Icons.share_rounded, 'تطبيقات أخرى', theme.pinkGlow, () async {
                await Clipboard.setData(ClipboardData(text: shareText));
                if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(const SnackBar(content: Text('تم نسخ بطاقة الدعوة للمشاركة')));
              }),
              _shareItem(ctx, theme, Icons.group_add_rounded, 'دعوة أصدقاء', theme.gold, () {
                ScaffoldMessenger.of(ctx).showSnackBar(const SnackBar(content: Text('تم إرسال الدعوة للأصدقاء المتصلين في هلا')));
              }),
            ],
          ),
          const SizedBox(height: 16),
          HalaaGlassBox(
            theme: theme,
            padding: const EdgeInsets.all(14),
            enableBlur: false,
            child: Row(
              children: [
                Container(width: 68, height: 68, decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12)), child: const Icon(Icons.qr_code_2_rounded, size: 58, color: Color(0xFF100820))),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('رمز QR وبطاقة الغرفة', style: TextStyle(color: theme.textPrimary, fontWeight: FontWeight.w700, fontSize: 14)),
                      const SizedBox(height: 4),
                      Text('يفتح الغرفة مباشرة بعد التحقق من تسجيل الدخول وصلاحية الدخول.', style: TextStyle(color: theme.textSecondary, fontSize: 12)),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}

Widget _shareItem(BuildContext ctx, HalaaRoomThemeConfig theme, IconData icon, String label, Color color, VoidCallback onTap) {
  return InkWell(
    onTap: onTap,
    borderRadius: BorderRadius.circular(14),
    child: SizedBox(
      width: 72,
      child: Column(
        children: [
          Container(width: 48, height: 48, decoration: BoxDecoration(color: color.withAlpha(45), shape: BoxShape.circle, border: Border.all(color: color.withAlpha(140))), child: Icon(icon, color: color, size: 22)),
          const SizedBox(height: 6),
          Text(label, textAlign: TextAlign.center, style: TextStyle(color: theme.textPrimary, fontSize: 11)),
        ],
      ),
    ),
  );
}

Future<void> showHalaaRequestsCenterSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required HalaaRoomApiService api,
  required bool canManage,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'مركز الطلبات',
    maxHeightFactor: 0.72,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => _RequestsCenterBody(theme: theme, api: api, canManage: canManage),
  );
}

class _RequestsCenterBody extends StatefulWidget {
  final HalaaRoomThemeConfig theme;
  final HalaaRoomApiService api;
  final bool canManage;
  const _RequestsCenterBody({required this.theme, required this.api, required this.canManage});

  @override
  State<_RequestsCenterBody> createState() => _RequestsCenterBodyState();
}

class _RequestsCenterBodyState extends State<_RequestsCenterBody> {
  String _tab = 'mic';
  List<Map<String, dynamic>> _items = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final list = await widget.api.fetchRequests();
    if (!mounted) return;
    setState(() { _items = list; _loading = false; });
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.theme;
    const tabs = [('mic', 'طلبات المايك'), ('friend', 'طلبات الصداقة'), ('join', 'طلبات الانضمام'), ('invite', 'دعوات المايكات'), ('admin', 'الطلبات الإدارية')];
    final filtered = _items.where((e) => (e['type'] ?? 'mic') == _tab && (e['status'] ?? 'pending') == 'pending').toList();
    return Column(
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          child: Row(
            children: tabs.map((tab) {
              final count = _items.where((e) => (e['type'] ?? 'mic') == tab.$1 && (e['status'] ?? 'pending') == 'pending').length;
              final active = _tab == tab.$1;
              return Padding(
                padding: const EdgeInsets.only(left: 6),
                child: ChoiceChip(
                  label: Text('${tab.$2}${count > 0 ? ' ($count)' : ''}', style: TextStyle(color: active ? Colors.white : t.textSecondary, fontSize: 12)),
                  selected: active,
                  selectedColor: t.purplePrimary,
                  backgroundColor: t.bgDark.withAlpha(120),
                  onSelected: (_) => setState(() => _tab = tab.$1),
                ),
              );
            }).toList(),
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : filtered.isEmpty
                  ? Center(child: Text('لا توجد طلبات جديدة في هذا القسم', style: TextStyle(color: t.textSecondary)))
                  : ListView.builder(
                      padding: const EdgeInsets.all(12),
                      itemCount: filtered.length,
                      itemBuilder: (_, i) {
                        final r = filtered[i];
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: HalaaGlassBox(
                            theme: t,
                            padding: const EdgeInsets.all(10),
                            enableBlur: false,
                            child: Row(
                              children: [
                                CircleAvatar(backgroundColor: t.purplePrimary, child: Text((r['userName'] ?? '؟').toString().characters.first, style: const TextStyle(color: Colors.white))),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text('${r['userName']} • Lv.${r['userLevel'] ?? 1}', style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w700, fontSize: 13)),
                                      Text('ID: ${r['userId']}', style: TextStyle(color: t.textSecondary, fontSize: 11)),
                                    ],
                                  ),
                                ),
                                if (widget.canManage) ...[
                                  IconButton(icon: Icon(Icons.check_circle_rounded, color: t.speaking), onPressed: () async { await widget.api.resolveRequest(requestId: r['id'].toString(), decision: 'accept'); _load(); }),
                                  IconButton(icon: Icon(Icons.cancel_rounded, color: t.muted), onPressed: () async { await widget.api.resolveRequest(requestId: r['id'].toString(), decision: 'reject'); _load(); }),
                                ],
                              ],
                            ),
                          ),
                        );
                      },
                    ),
        ),
      ],
    );
  }
}

Future<void> showHalaaMembersSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required HalaaRoomApiService api,
  required List<HalaaRoomMemberInfo> members,
  required Map<String, dynamic> roomState,
  required bool isAdmin,
  required void Function(HalaaRoomMemberInfo member) onSendGift,
  required void Function(HalaaRoomMemberInfo member) onPrivateMessage,
  required void Function(HalaaRoomMemberInfo member) onInviteToMic,
  required void Function(HalaaRoomMemberInfo member) onRemoveFromMic,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'الأعضاء (${members.length})',
    maxHeightFactor: 0.76,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => _MembersSheetBody(theme: theme, api: api, members: members, roomState: roomState, isAdmin: isAdmin, onSendGift: onSendGift, onPrivateMessage: onPrivateMessage, onInviteToMic: onInviteToMic, onRemoveFromMic: onRemoveFromMic),
  );
}

class _MembersSheetBody extends StatefulWidget {
  final HalaaRoomThemeConfig theme;
  final HalaaRoomApiService api;
  final List<HalaaRoomMemberInfo> members;
  final Map<String, dynamic> roomState;
  final bool isAdmin;
  final void Function(HalaaRoomMemberInfo) onSendGift;
  final void Function(HalaaRoomMemberInfo) onPrivateMessage;
  final void Function(HalaaRoomMemberInfo) onInviteToMic;
  final void Function(HalaaRoomMemberInfo) onRemoveFromMic;
  const _MembersSheetBody({required this.theme, required this.api, required this.members, required this.roomState, required this.isAdmin, required this.onSendGift, required this.onPrivateMessage, required this.onInviteToMic, required this.onRemoveFromMic});

  @override
  State<_MembersSheetBody> createState() => _MembersSheetBodyState();
}

class _MembersSheetBodyState extends State<_MembersSheetBody> {
  String _filter = 'all';
  String _query = '';

  @override
  Widget build(BuildContext context) {
    final t = widget.theme;
    final filters = <String, String>{'all': 'الكل', 'mic': 'على المايك', 'listeners': 'المستمعون', 'owner': 'المالك', 'mods': 'المشرفون', 'vip': 'VIP/SVIP', 'friends': 'الأصدقاء', if (widget.isAdmin) 'banned': 'المحظورون'};
    final list = widget.members.where((m) {
      if (_query.isNotEmpty && !m.name.toLowerCase().contains(_query.toLowerCase()) && !m.id.contains(_query)) return false;
      switch (_filter) {
        case 'mic': return m.onMic;
        case 'listeners': return !m.onMic;
        case 'owner': return m.role == 'owner';
        case 'mods': return m.role == 'moderator';
        case 'vip': return m.isVip;
        case 'friends': return m.isFriend;
        default: return true;
      }
    }).toList();

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 8, 14, 6),
          child: TextField(
            style: TextStyle(color: t.textPrimary, fontSize: 13),
            decoration: InputDecoration(hintText: 'ابحث عن عضو بالاسم أو الرقم...', hintStyle: TextStyle(color: t.textSecondary, fontSize: 13), prefixIcon: Icon(Icons.search_rounded, color: t.textSecondary, size: 20), filled: true, fillColor: t.bgDark.withAlpha(120), contentPadding: const EdgeInsets.symmetric(vertical: 8), border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none)),
            onChanged: (v) => setState(() => _query = v.trim()),
          ),
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: Row(
            children: filters.entries.map((e) {
              final active = _filter == e.key;
              return Padding(
                padding: const EdgeInsets.only(left: 6),
                child: ChoiceChip(label: Text(e.value, style: TextStyle(color: active ? Colors.white : t.textSecondary, fontSize: 12)), selected: active, selectedColor: t.purplePrimary, backgroundColor: t.bgDark.withAlpha(120), onSelected: (_) => setState(() => _filter = e.key)),
              );
            }).toList(),
          ),
        ),
        Expanded(
          child: ListView.builder(
            padding: const EdgeInsets.all(12),
            itemCount: list.length,
            itemBuilder: (_, i) {
              final m = list[i];
              return ListTile(
                onTap: () => _openMemberCard(context, m),
                leading: CircleAvatar(backgroundColor: m.role == 'owner' ? t.gold : t.purplePrimary, child: Text(m.name.isNotEmpty ? m.name.characters.first : '?', style: const TextStyle(color: Colors.white))),
                title: Text('${m.name}  (Lv.${m.level})', style: TextStyle(color: t.textPrimary, fontSize: 14, fontWeight: FontWeight.w600), overflow: TextOverflow.ellipsis),
                subtitle: Text('ID: ${m.id} • ${m.onMic ? 'على المايك' : 'مستمع'}', style: TextStyle(color: t.textSecondary, fontSize: 11)),
                trailing: Icon(Icons.chevron_left_rounded, color: t.textSecondary),
              );
            },
          ),
        ),
      ],
    );
  }

  void _openMemberCard(BuildContext context, HalaaRoomMemberInfo m) {
    final t = widget.theme;
    showDialog<void>(
      context: context,
      builder: (dCtx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          backgroundColor: t.purpleDark.withAlpha(242),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20), side: BorderSide(color: t.purpleGlow.withAlpha(90))),
          title: Text('${m.name} (ID: ${m.id})', style: TextStyle(color: t.textPrimary, fontSize: 15, fontWeight: FontWeight.w700)),
          content: Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              _miniAction(t, Icons.card_giftcard_rounded, 'هدية', () { Navigator.pop(dCtx); Navigator.pop(context); widget.onSendGift(m); }),
              _miniAction(t, Icons.mail_outline_rounded, 'رسالة خاصة', () { Navigator.pop(dCtx); Navigator.pop(context); widget.onPrivateMessage(m); }),
              _miniAction(t, Icons.mic_rounded, 'دعوة للمايك', () { Navigator.pop(dCtx); widget.onInviteToMic(m); }),
              _miniAction(t, Icons.person_add_alt_1_rounded, 'إضافة صديق', () async { Navigator.pop(dCtx); await widget.api.createRequest(type: 'friend', note: m.id); }),
              _miniAction(t, Icons.flag_outlined, 'إبلاغ', () async { Navigator.pop(dCtx); await widget.api.submitReport(targetType: 'user', targetId: m.id, reason: 'بلاغ داخل الغرفة'); }),
              _miniAction(t, Icons.block_rounded, 'حظر', () async { Navigator.pop(dCtx); await widget.api.blockUser(m.id); }),
              if (widget.isAdmin) ...[
                _miniAction(t, Icons.shield_rounded, 'تعيين مشرف', () async { Navigator.pop(dCtx); await widget.api.manageModerator({'action': 'assign', 'targetUserId': m.id, 'targetUserName': m.name}); }),
                _miniAction(t, Icons.mic_off_rounded, 'كتم المايك', () async { Navigator.pop(dCtx); await widget.api.memberAction(action: 'mute_mic', targetUserId: m.id); }),
                _miniAction(t, Icons.comments_disabled_rounded, 'منع الكتابة', () async { Navigator.pop(dCtx); await widget.api.memberAction(action: 'mute_chat', targetUserId: m.id); }),
                _miniAction(t, Icons.arrow_downward_rounded, 'إنزال من المايك', () { Navigator.pop(dCtx); widget.onRemoveFromMic(m); }),
                _miniAction(t, Icons.gavel_rounded, 'حظر 60 د', () async { Navigator.pop(dCtx); await widget.api.memberAction(action: 'ban', targetUserId: m.id, durationMinutes: 60); }),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _miniAction(HalaaRoomThemeConfig t, IconData icon, String label, VoidCallback onTap) {
    return ActionChip(avatar: Icon(icon, size: 16, color: t.gold), label: Text(label, style: TextStyle(color: t.textPrimary, fontSize: 12)), backgroundColor: t.bgDark.withAlpha(150), onPressed: onTap);
  }
}

Future<void> showHalaaLeaderboardSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required HalaaRoomApiService api,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'الترتيب والمنافسات',
    maxHeightFactor: 0.78,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => _LeaderboardBody(theme: theme, api: api),
  );
}

class _LeaderboardBody extends StatefulWidget {
  final HalaaRoomThemeConfig theme;
  final HalaaRoomApiService api;
  const _LeaderboardBody({required this.theme, required this.api});

  @override
  State<_LeaderboardBody> createState() => _LeaderboardBodyState();
}

class _LeaderboardBodyState extends State<_LeaderboardBody> {
  String _tab = 'supporters';
  String _period = 'day';
  List<Map<String, dynamic>> _items = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final res = await widget.api.fetchLeaderboard(_tab, _period);
    if (!mounted) return;
    setState(() { _items = res; _loading = false; });
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.theme;
    const tabs = [('supporters', 'الداعمون'), ('receivers', 'مستقبلو الهدايا'), ('activity', 'النشاط'), ('members', 'أعضاء الغرفة'), ('rooms', 'الغرف'), ('global', 'الترتيب العام')];
    const periods = [('day', 'اليوم'), ('week', 'الأسبوع'), ('month', 'الشهر'), ('all', 'الإجمالي')];
    return Column(
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
          child: Row(
            children: tabs.map((tab) {
              final active = _tab == tab.$1;
              return Padding(
                padding: const EdgeInsets.only(left: 6),
                child: ChoiceChip(label: Text(tab.$2, style: TextStyle(color: active ? Colors.white : t.textSecondary, fontSize: 12)), selected: active, selectedColor: t.purplePrimary, backgroundColor: t.bgDark.withAlpha(120), onSelected: (_) { _tab = tab.$1; _load(); }),
              );
            }).toList(),
          ),
        ),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: periods.map((p) {
            final active = _period == p.$1;
            return TextButton(onPressed: () { _period = p.$1; _load(); }, child: Text(p.$2, style: TextStyle(color: active ? t.gold : t.textSecondary, fontWeight: active ? FontWeight.w700 : FontWeight.w400, fontSize: 12)));
          }).toList(),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _items.isEmpty
                  ? Center(child: Text('لا توجد نقاط مسجلة لهذه الفترة بعد', style: TextStyle(color: t.textSecondary)))
                  : ListView.builder(
                      padding: const EdgeInsets.all(12),
                      itemCount: _items.length,
                      itemBuilder: (_, i) {
                        final item = _items[i];
                        final medalColor = i == 0 ? t.gold : i == 1 ? const Color(0xFFC0C0C0) : i == 2 ? const Color(0xFFCD7F32) : t.purpleGlow;
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: HalaaGlassBox(
                            theme: t,
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                            enableBlur: false,
                            borderColor: i < 3 ? medalColor : null,
                            child: Row(
                              children: [
                                CircleAvatar(radius: 16, backgroundColor: medalColor.withAlpha(65), child: Text('${i + 1}', style: TextStyle(color: medalColor, fontWeight: FontWeight.w800, fontSize: 13))),
                                const SizedBox(width: 10),
                                Expanded(child: Text((item['name'] ?? '').toString(), style: TextStyle(color: t.textPrimary, fontWeight: FontWeight.w600, fontSize: 14))),
                                Text('${item['points'] ?? 0} نقطة', style: TextStyle(color: t.gold, fontWeight: FontWeight.w700, fontSize: 13)),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
        ),
      ],
    );
  }
}

Future<void> showHalaaMicActionSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required int seatIndex,
  required bool isOccupied,
  required bool isSelfSeat,
  required bool isLocked,
  required bool isSelfMuted,
  required bool isAdmin,
  String? occupantName,
  required VoidCallback onTakeSeat,
  required VoidCallback onRequestSeat,
  required VoidCallback onLeaveSeat,
  required VoidCallback onToggleSelfMic,
  required VoidCallback onToggleLockSeat,
  required VoidCallback onOpenAudioSettings,
  required VoidCallback onSendGiftToOccupant,
  required VoidCallback onAdminMuteOccupant,
  required VoidCallback onAdminAllowSpeak,
  required VoidCallback onAdminRemoveOccupant,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'إدارة المايك رقم ${seatIndex + 1}${occupantName != null ? ' • $occupantName' : ''}',
    maxHeightFactor: 0.62,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      children: [
        if (!isOccupied) ...[
          if (!isLocked) _sheetRow(ctx, theme, Icons.event_seat_rounded, 'الجلوس على المايك', onTakeSeat),
          _sheetRow(ctx, theme, Icons.pan_tool_rounded, 'طلب الجلوس على المايك', onRequestSeat),
          if (isAdmin) _sheetRow(ctx, theme, isLocked ? Icons.lock_open_rounded : Icons.lock_rounded, isLocked ? 'فتح المقعد' : 'قفل المقعد', onToggleLockSeat),
        ] else if (isSelfSeat) ...[
          _sheetRow(ctx, theme, isSelfMuted ? Icons.mic_rounded : Icons.mic_off_rounded, isSelfMuted ? 'تشغيل الميكروفون' : 'كتم الميكروفون', onToggleSelfMic),
          _sheetRow(ctx, theme, Icons.exit_to_app_rounded, 'مغادرة المايك', onLeaveSeat, color: theme.muted),
          _sheetRow(ctx, theme, Icons.tune_rounded, 'إعدادات الصوت', onOpenAudioSettings),
        ] else ...[
          _sheetRow(ctx, theme, Icons.card_giftcard_rounded, 'إرسال هدية', onSendGiftToOccupant, color: theme.gold),
          if (isAdmin) ...[
            _sheetRow(ctx, theme, Icons.mic_off_rounded, 'كتم المايك على مستوى الغرفة', onAdminMuteOccupant),
            _sheetRow(ctx, theme, Icons.record_voice_over_rounded, 'السماح بالتحدث بعد الكتم (بموافقة العضو)', onAdminAllowSpeak, color: theme.speaking),
            _sheetRow(ctx, theme, Icons.arrow_downward_rounded, 'إنزال العضو من المايك', onAdminRemoveOccupant, color: theme.muted),
            _sheetRow(ctx, theme, isLocked ? Icons.lock_open_rounded : Icons.lock_rounded, isLocked ? 'فتح المقعد' : 'قفل المقعد', onToggleLockSeat),
          ],
        ],
        _sheetRow(ctx, theme, Icons.close_rounded, 'إلغاء', () {}),
      ],
    ),
  );
}

Widget _sheetRow(BuildContext ctx, HalaaRoomThemeConfig theme, IconData icon, String title, VoidCallback onTap, {Color? color}) {
  return ListTile(
    leading: Icon(icon, color: color ?? theme.purpleGlow, size: 22),
    title: Text(title, style: TextStyle(color: color ?? theme.textPrimary, fontSize: 14, fontWeight: FontWeight.w600)),
    onTap: () { Navigator.of(ctx).pop(); onTap(); },
  );
}

Future<void> showHalaaAnnouncementsSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required HalaaRoomApiService api,
  required bool canManage,
  required VoidCallback onUpdated,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'الإشعارات وإعلانات الغرفة',
    maxHeightFactor: 0.72,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => _AnnouncementsBody(theme: theme, api: api, canManage: canManage, onUpdated: onUpdated),
  );
}

class _AnnouncementsBody extends StatefulWidget {
  final HalaaRoomThemeConfig theme;
  final HalaaRoomApiService api;
  final bool canManage;
  final VoidCallback onUpdated;
  const _AnnouncementsBody({required this.theme, required this.api, required this.canManage, required this.onUpdated});

  @override
  State<_AnnouncementsBody> createState() => _AnnouncementsBodyState();
}

class _AnnouncementsBodyState extends State<_AnnouncementsBody> {
  final _ctrl = TextEditingController();
  List<Map<String, dynamic>> _list = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final res = await widget.api.fetchAnnouncements();
    if (!mounted) return;
    setState(() { _list = res; _loading = false; });
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.theme;
    return Column(
      children: [
        if (widget.canManage)
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 6),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _ctrl,
                    style: TextStyle(color: t.textPrimary, fontSize: 13),
                    decoration: InputDecoration(hintText: 'اكتب إعلانًا جديدًا للغرفة...', hintStyle: TextStyle(color: t.textSecondary, fontSize: 13), filled: true, fillColor: t.bgDark.withAlpha(120), border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none)),
                  ),
                ),
                const SizedBox(width: 8),
                ElevatedButton(
                  onPressed: () async {
                    if (_ctrl.text.trim().isEmpty) return;
                    await widget.api.upsertAnnouncement(text: _ctrl.text.trim());
                    _ctrl.clear();
                    await _load();
                    widget.onUpdated();
                  },
                  style: ElevatedButton.styleFrom(backgroundColor: t.purplePrimary, foregroundColor: Colors.white),
                  child: const Text('نشر'),
                ),
              ],
            ),
          ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : ListView.builder(
                  padding: const EdgeInsets.all(12),
                  itemCount: _list.length,
                  itemBuilder: (_, i) {
                    final a = _list[i];
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: HalaaGlassBox(
                        theme: t,
                        padding: const EdgeInsets.all(12),
                        enableBlur: false,
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text((a['senderName'] ?? 'إدارة الغرفة').toString(), style: TextStyle(color: t.gold, fontSize: 12, fontWeight: FontWeight.w700)),
                                  const SizedBox(height: 4),
                                  Text((a['text'] ?? '').toString(), style: TextStyle(color: t.textPrimary, fontSize: 13)),
                                ],
                              ),
                            ),
                            if (widget.canManage)
                              IconButton(
                                icon: Icon(Icons.delete_outline_rounded, color: t.muted, size: 20),
                                onPressed: () async { await widget.api.deleteAnnouncement(a['id'].toString()); await _load(); widget.onUpdated(); },
                              ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

Future<void> showHalaaRoomInfoSheet({
  required BuildContext context,
  required HalaaRoomThemeConfig theme,
  required HalaaRoomApiService api,
  required Map<String, dynamic> roomState,
  required bool canEdit,
  required VoidCallback onShare,
  required VoidCallback onOpenAdminPanel,
  bool lowQualityMode = false,
}) {
  return HalaaGlassSheetGuard.show<void>(
    context: context,
    theme: theme,
    title: 'بطاقة تعريف الغرفة',
    maxHeightFactor: 0.72,
    lowQualityMode: lowQualityMode,
    builder: (ctx) => SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              CircleAvatar(radius: 28, backgroundColor: theme.purplePrimary, child: Icon(Icons.graphic_eq_rounded, color: theme.textPrimary, size: 28)),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text((roomState['name'] ?? api.roomId).toString(), style: TextStyle(color: theme.textPrimary, fontSize: 16, fontWeight: FontWeight.w700)),
                    Text('ID: ${api.roomId} • المستوى ${roomState['level'] ?? 1}', style: TextStyle(color: theme.gold, fontSize: 12)),
                    Text('المالك: ${roomState['ownerName'] ?? 'مالك الغرفة'} • المتابعون: ${roomState['followersCount'] ?? 0}', style: TextStyle(color: theme.textSecondary, fontSize: 12)),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text('التصنيف: ${roomState['category'] ?? 'دردشة صوتية'}', style: TextStyle(color: theme.textSecondary, fontSize: 13)),
          const SizedBox(height: 8),
          Text((roomState['description'] ?? '').toString(), style: TextStyle(color: theme.textPrimary, fontSize: 14)),
          const SizedBox(height: 12),
          Text('قوانين الغرفة:', style: TextStyle(color: theme.gold, fontWeight: FontWeight.w700, fontSize: 13)),
          const SizedBox(height: 4),
          Text((roomState['rules'] ?? '').toString(), style: TextStyle(color: theme.textSecondary, fontSize: 13)),
          const SizedBox(height: 16),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              ElevatedButton.icon(
                onPressed: () async { await api.toggleFollow(); if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(const SnackBar(content: Text('تم تحديث متابعة الغرفة'))); },
                icon: const Icon(Icons.favorite_rounded, size: 18),
                label: const Text('متابعة'),
                style: ElevatedButton.styleFrom(backgroundColor: theme.purplePrimary, foregroundColor: Colors.white),
              ),
              OutlinedButton.icon(onPressed: () { Navigator.pop(ctx); onShare(); }, icon: Icon(Icons.share_rounded, size: 18, color: theme.textPrimary), label: Text('مشاركة', style: TextStyle(color: theme.textPrimary))),
              OutlinedButton.icon(
                onPressed: () async { await api.submitReport(targetType: 'room', targetId: api.roomId, reason: 'بلاغ عن الغرفة'); if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(const SnackBar(content: Text('تم إرسال البلاغ للإدارة'))); },
                icon: Icon(Icons.flag_outlined, size: 18, color: theme.muted),
                label: Text('إبلاغ', style: TextStyle(color: theme.muted)),
              ),
              if (canEdit)
                ElevatedButton.icon(
                  onPressed: () { Navigator.pop(ctx); onOpenAdminPanel(); },
                  icon: const Icon(Icons.admin_panel_settings_rounded, size: 18),
                  label: const Text('تعديل وإدارة'),
                  style: ElevatedButton.styleFrom(backgroundColor: theme.gold, foregroundColor: const Color(0xFF100820)),
                ),
            ],
          ),
        ],
      ),
    ),
  );
}
