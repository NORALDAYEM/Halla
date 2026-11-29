import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'halaa_room_theme_engine.dart';

class HalaaRoomGlassOverlay extends StatelessWidget {
  final HalaaRoomThemeConfig theme;
  final String roomId;
  final String roomName;
  final int roomLevel;
  final int micCount;
  final int memberCount;
  final int pendingRequests;
  final int unreadPrivate;
  final bool canManageRoom;
  final bool roomAudioMuted;
  final bool hideChat;
  final bool hideAnnouncements;
  final bool announcementCollapsed;
  final bool showJumpToLatest;
  final bool lowQualityMode;
  final String announcementText;
  final List<Map<String, dynamic>> chatMessages;
  final Map<String, dynamic>? replyTo;
  final TextEditingController chatCtrl;
  final ScrollController chatScroll;

  final VoidCallback onTapRoomInfo;
  final VoidCallback onTapRequests;
  final VoidCallback onTapShare;
  final VoidCallback onTapExit;
  final VoidCallback onTapLeaderboard;
  final VoidCallback onTapMembers;
  final VoidCallback onTapAnnouncements;
  final VoidCallback onToggleAnnouncementCollapse;
  final VoidCallback onJumpToLatest;
  final VoidCallback onClearReply;
  final ValueChanged<Map<String, dynamic>> onReplyMessage;
  final ValueChanged<Map<String, dynamic>> onReportMessage;
  final ValueChanged<Map<String, dynamic>> onDeleteMessage;
  final VoidCallback onTapAudio;
  final VoidCallback onTapEmoji;
  final ValueChanged<String> onSendChat;
  final VoidCallback onTapQuickSettings;
  final VoidCallback onTapGifts;
  final VoidCallback onTapMoreTools;
  final VoidCallback onTapChampion;
  final VoidCallback onTapTreasure;
  final VoidCallback onTapPrivateMessages;

  const HalaaRoomGlassOverlay({
    super.key,
    required this.theme,
    required this.roomId,
    required this.roomName,
    required this.roomLevel,
    required this.micCount,
    required this.memberCount,
    required this.pendingRequests,
    required this.unreadPrivate,
    required this.canManageRoom,
    required this.roomAudioMuted,
    required this.hideChat,
    required this.hideAnnouncements,
    required this.announcementCollapsed,
    required this.showJumpToLatest,
    required this.lowQualityMode,
    required this.announcementText,
    required this.chatMessages,
    required this.replyTo,
    required this.chatCtrl,
    required this.chatScroll,
    required this.onTapRoomInfo,
    required this.onTapRequests,
    required this.onTapShare,
    required this.onTapExit,
    required this.onTapLeaderboard,
    required this.onTapMembers,
    required this.onTapAnnouncements,
    required this.onToggleAnnouncementCollapse,
    required this.onJumpToLatest,
    required this.onClearReply,
    required this.onReplyMessage,
    required this.onReportMessage,
    required this.onDeleteMessage,
    required this.onTapAudio,
    required this.onTapEmoji,
    required this.onSendChat,
    required this.onTapQuickSettings,
    required this.onTapGifts,
    required this.onTapMoreTools,
    required this.onTapChampion,
    required this.onTapTreasure,
    required this.onTapPrivateMessages,
  });

  @override
  Widget build(BuildContext context) {
    final t = theme;
    final kb = MediaQuery.of(context).viewInsets.bottom > 40;
    final micsSpacer = kb ? 44.0 : (micCount <= 5 ? 112.0 : micCount <= 10 ? 185.0 : 230.0);

    return Directionality(
      textDirection: TextDirection.rtl,
      child: SafeArea(
        child: Stack(
          children: [
            Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(10, 6, 10, 4),
                  child: Row(
                    children: [
                      Expanded(
                        child: InkWell(
                          onTap: onTapRoomInfo,
                          borderRadius: BorderRadius.circular(24),
                          child: HalaaGlassBox(
                            theme: t,
                            borderRadius: 24,
                            enableBlur: !lowQualityMode,
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                CircleAvatar(radius: 16, backgroundColor: t.purplePrimary, child: Icon(Icons.graphic_eq_rounded, color: t.textPrimary, size: 17)),
                                const SizedBox(width: 6),
                                Flexible(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Text(roomName, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: t.textPrimary, fontSize: 12, fontWeight: FontWeight.w700)),
                                      GestureDetector(
                                        onTap: () {
                                          Clipboard.setData(ClipboardData(text: roomId));
                                          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('تم نسخ معرف الغرفة')));
                                        },
                                        child: Text('ID:$roomId • Lv.$roomLevel', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: t.textSecondary, fontSize: 10)),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      _topIcon(t, Icons.assignment_outlined, badge: pendingRequests, onTap: onTapRequests),
                      const SizedBox(width: 4),
                      _topIcon(t, Icons.ios_share_rounded, onTap: onTapShare),
                      const SizedBox(width: 4),
                      _topIcon(t, Icons.power_settings_new_rounded, color: t.muted, onTap: onTapExit),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                  child: Row(
                    children: [
                      InkWell(
                        onTap: onTapLeaderboard,
                        child: HalaaGlassBox(
                          theme: t,
                          borderRadius: 16,
                          enableBlur: !lowQualityMode,
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          child: Row(children: [Icon(Icons.emoji_events_rounded, color: t.gold, size: 15), const SizedBox(width: 4), Text('الترتيب', style: TextStyle(color: t.gold, fontSize: 11, fontWeight: FontWeight.w700))]),
                        ),
                      ),
                      const SizedBox(width: 6),
                      Container(width: 8, height: 8, decoration: BoxDecoration(color: t.speaking, shape: BoxShape.circle)),
                      const Spacer(),
                      InkWell(
                        onTap: onTapMembers,
                        child: HalaaGlassBox(
                          theme: t,
                          borderRadius: 16,
                          enableBlur: !lowQualityMode,
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          child: Row(children: [Icon(Icons.people_alt_rounded, color: t.textPrimary, size: 14), const SizedBox(width: 4), Text('$memberCount', style: TextStyle(color: t.textPrimary, fontSize: 11, fontWeight: FontWeight.w700))]),
                        ),
                      ),
                    ],
                  ),
                ),
                IgnorePointer(child: SizedBox(height: micsSpacer)),
                if (!hideAnnouncements)
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                    child: InkWell(
                      onTap: onTapAnnouncements,
                      child: HalaaGlassBox(
                        theme: t,
                        borderRadius: 14,
                        enableBlur: !lowQualityMode,
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                        child: Row(
                          children: [
                            Icon(Icons.campaign_rounded, color: t.gold, size: 16),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(announcementCollapsed ? 'إشعار عام (اضغط للعرض)' : announcementText, maxLines: announcementCollapsed ? 1 : 2, overflow: TextOverflow.ellipsis, style: TextStyle(color: t.textPrimary, fontSize: 11)),
                            ),
                            GestureDetector(onTap: onToggleAnnouncementCollapse, child: Icon(announcementCollapsed ? Icons.expand_more_rounded : Icons.expand_less_rounded, color: t.textSecondary, size: 18)),
                          ],
                        ),
                      ),
                    ),
                  ),
                Expanded(
                  child: hideChat
                      ? const SizedBox.shrink()
                      : Stack(
                          children: [
                            ListView.builder(
                              controller: chatScroll,
                              padding: const EdgeInsets.fromLTRB(74, 4, 12, 8),
                              itemCount: chatMessages.length,
                              itemBuilder: (_, i) => _bubble(context, chatMessages[i]),
                            ),
                            if (showJumpToLatest)
                              Positioned(
                                bottom: 8,
                                right: 16,
                                child: ActionChip(avatar: Icon(Icons.arrow_downward_rounded, size: 15, color: t.textPrimary), label: Text('أحدث الرسائل', style: TextStyle(color: t.textPrimary, fontSize: 11)), backgroundColor: t.purplePrimary.withAlpha(220), onPressed: onJumpToLatest),
                              ),
                          ],
                        ),
                ),
                if (replyTo != null)
                  Container(
                    margin: const EdgeInsets.symmetric(horizontal: 12),
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(color: t.purpleDark.withAlpha(180), borderRadius: BorderRadius.circular(10)),
                    child: Row(
                      children: [
                        Expanded(child: Text('رد على ${replyTo!['userName']}: ${replyTo!['text']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: t.textSecondary, fontSize: 11))),
                        GestureDetector(onTap: onClearReply, child: Icon(Icons.close_rounded, color: t.textSecondary, size: 16)),
                      ],
                    ),
                  ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(10, 6, 10, 8),
                  child: Row(
                    children: [
                      _bottomBtn(t, Icons.volume_up_rounded, active: !roomAudioMuted, onTap: onTapAudio),
                      const SizedBox(width: 6),
                      Expanded(
                        child: HalaaGlassBox(
                          theme: t,
                          borderRadius: 22,
                          enableBlur: !lowQualityMode,
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                          child: Row(
                            children: [
                              InkWell(onTap: onTapEmoji, child: Icon(Icons.emoji_emotions_outlined, color: t.textSecondary, size: 20)),
                              const SizedBox(width: 6),
                              Expanded(
                                child: TextField(
                                  controller: chatCtrl,
                                  style: TextStyle(color: t.textPrimary, fontSize: 13),
                                  textInputAction: TextInputAction.send,
                                  onSubmitted: onSendChat,
                                  decoration: InputDecoration(hintText: 'اكتب رسالة...', hintStyle: TextStyle(color: t.textSecondary, fontSize: 12), border: InputBorder.none, isDense: true, contentPadding: const EdgeInsets.symmetric(vertical: 10)),
                                ),
                              ),
                              InkWell(onTap: () => onSendChat(chatCtrl.text), child: Icon(Icons.send_rounded, color: t.purpleGlow, size: 19)),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      _bottomBtn(t, Icons.menu_rounded, onTap: onTapQuickSettings),
                      const SizedBox(width: 6),
                      _bottomBtn(t, Icons.card_giftcard_rounded, color: t.pinkGlow, onTap: onTapGifts),
                      const SizedBox(width: 6),
                      _bottomBtn(t, Icons.grid_view_rounded, onTap: onTapMoreTools),
                    ],
                  ),
                ),
              ],
            ),
            Positioned(
              left: 10,
              bottom: 76,
              child: Column(
                children: [
                  _railBtn(t, Icons.workspace_premium_rounded, 'بطل الغرفة', t.gold, onTapChampion),
                  const SizedBox(height: 10),
                  _railBtn(t, Icons.card_giftcard_rounded, 'كنز الحظ', t.pinkGlow, onTapTreasure),
                  const SizedBox(height: 10),
                  _railBtn(t, Icons.chat_bubble_rounded, 'الرسائل', t.speaking, onTapPrivateMessages, badge: unreadPrivate),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _bubble(BuildContext context, Map<String, dynamic> msg) {
    final t = theme;
    final name = '${msg['userName'] ?? 'عضو'}';
    final text = '${msg['text'] ?? ''}';
    final isGift = msg['type'] == 'gift';
    return GestureDetector(
      onLongPress: () {
        showModalBottomSheet<void>(
          context: context,
          backgroundColor: t.purpleDark,
          builder: (c) => Directionality(
            textDirection: TextDirection.rtl,
            child: Wrap(
              children: [
                ListTile(leading: Icon(Icons.reply_rounded, color: t.purpleGlow), title: Text('رد على الرسالة', style: TextStyle(color: t.textPrimary)), onTap: () { Navigator.pop(c); onReplyMessage(msg); }),
                ListTile(leading: Icon(Icons.copy_rounded, color: t.gold), title: Text('نسخ النص', style: TextStyle(color: t.textPrimary)), onTap: () { Navigator.pop(c); Clipboard.setData(ClipboardData(text: text)); }),
                ListTile(leading: Icon(Icons.flag_outlined, color: t.muted), title: Text('إبلاغ', style: TextStyle(color: t.textPrimary)), onTap: () { Navigator.pop(c); onReportMessage(msg); }),
                if (canManageRoom)
                  ListTile(leading: Icon(Icons.delete_outline_rounded, color: t.muted), title: Text('حذف الرسالة (إدارة)', style: TextStyle(color: t.muted)), onTap: () { Navigator.pop(c); onDeleteMessage(msg); }),
              ],
            ),
          ),
        );
      },
      child: Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Align(
          alignment: Alignment.centerRight,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(color: (isGift ? t.purplePrimary : t.purpleDark).withAlpha(115), borderRadius: BorderRadius.circular(14), border: Border.all(color: (isGift ? t.gold : t.purpleGlow).withAlpha(65))),
            child: RichText(
              text: TextSpan(
                children: [
                  TextSpan(text: '$name: ', style: TextStyle(color: isGift ? t.gold : t.purpleGlow, fontWeight: FontWeight.w700, fontSize: 12)),
                  TextSpan(text: text, style: TextStyle(color: t.textPrimary, fontSize: 13)),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _topIcon(HalaaRoomThemeConfig t, IconData icon, {Color? color, int badge = 0, required VoidCallback onTap}) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(20),
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Container(width: 36, height: 36, decoration: BoxDecoration(color: t.purpleDark.withAlpha(150), shape: BoxShape.circle, border: Border.all(color: (color ?? t.purpleGlow).withAlpha(90))), child: Icon(icon, color: color ?? t.textPrimary, size: 18)),
          if (badge > 0) Positioned(top: -2, right: -2, child: Container(padding: const EdgeInsets.all(4), decoration: BoxDecoration(color: t.muted, shape: BoxShape.circle), child: Text('$badge', style: const TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.w700)))),
        ],
      ),
    );
  }

  Widget _bottomBtn(HalaaRoomThemeConfig t, IconData icon, {Color? color, bool active = true, required VoidCallback onTap}) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(22),
      child: Container(width: 42, height: 42, decoration: BoxDecoration(color: (color ?? t.purpleDark).withAlpha(active ? 165 : 85), shape: BoxShape.circle, border: Border.all(color: (color ?? t.purpleGlow).withAlpha(110))), child: Icon(icon, color: active ? t.textPrimary : t.muted, size: 20)),
    );
  }

  Widget _railBtn(HalaaRoomThemeConfig t, IconData icon, String label, Color color, VoidCallback onTap, {int badge = 0}) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Column(
        children: [
          Stack(
            clipBehavior: Clip.none,
            children: [
              Container(width: 44, height: 44, decoration: BoxDecoration(color: color.withAlpha(55), shape: BoxShape.circle, border: Border.all(color: color.withAlpha(160), width: 1.3)), child: Icon(icon, color: color, size: 22)),
              if (badge > 0) Positioned(top: -2, right: -2, child: Container(padding: const EdgeInsets.all(4), decoration: BoxDecoration(color: t.muted, shape: BoxShape.circle), child: Text('$badge', style: const TextStyle(color: Colors.white, fontSize: 9)))),
            ],
          ),
          const SizedBox(height: 3),
          Text(label, style: TextStyle(color: t.textPrimary, fontSize: 10, fontWeight: FontWeight.w600)),
        ],
      ),
    );
  }
}
