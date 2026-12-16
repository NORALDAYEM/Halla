import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'halaa_room_theme_engine.dart';
import 'halaa_room_seats_grid.dart';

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

final bool showSeatsGrid;
final List<HalaaSeatModel> seats;
final ValueChanged<HalaaSeatModel>? onSeatTap;
final int goldBalance;
final int diamondBalance;
final int trophyCount;
final String? hostAvatarUrl;
final bool isOnline;
final VoidCallback? onTapEvents;
final VoidCallback? onTapDailyTasks;
final VoidCallback? onTapRaiseHand;
final int eventsCount;
final int dailyTasksCount;
final bool useCosmicBackground;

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
this.showSeatsGrid = true,
this.seats = const [],
this.onSeatTap,
this.goldBalance = 0,
this.diamondBalance = 0,
this.trophyCount = 0,
this.hostAvatarUrl,
this.isOnline = true,
this.onTapEvents,
this.onTapDailyTasks,
this.onTapRaiseHand,
this.eventsCount = 0,
this.dailyTasksCount = 0,
this.useCosmicBackground = true,
});@override
Widget build(BuildContext context) {
final t = theme;
final content = SafeArea(
child: Column(
children: [
_buildTopBar(context, t),
if (showSeatsGrid) _buildSeatsSection(t),
if (!hideAnnouncements) _buildAnnouncementMarqueeBar(t),
Expanded(child: _buildMiddleArea(context, t)),
_buildBottomControlBar(context, t),
],
),
);
return Directionality(
textDirection: TextDirection.rtl,
child: useCosmicBackground
? HalaaCosmicSpaceBackground(
animate: !lowQualityMode,
child: content,
)
: content,
);
}

Widget _buildTopBar(BuildContext context, HalaaRoomThemeConfig t) {
return Padding(
padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
child: HalaaGlassBox(
theme: t,
enableBlur: !lowQualityMode,
borderRadius: 18,
padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
child: Column(
mainAxisSize: MainAxisSize.min,
children: [
Row(
children: [
GestureDetector(
onTap: onTapRoomInfo,
child: Stack(
clipBehavior: Clip.none,
children: [
Container(
padding: const EdgeInsets.all(2.2),
decoration: BoxDecoration(
shape: BoxShape.circle,
gradient: LinearGradient(
colors: [t.gold, t.pinkGlow, t.purpleGlow],
),
boxShadow: [
BoxShadow(
color: t.gold.withValues(alpha: 0.35),
blurRadius: 10,
),
],
),
child: CircleAvatar(
radius: 20,
backgroundColor: t.purpleDark,
backgroundImage: (hostAvatarUrl != null && hostAvatarUrl!.isNotEmpty)
? NetworkImage(hostAvatarUrl!)
: null,
child: (hostAvatarUrl == null || hostAvatarUrl!.isEmpty)
? Icon(Icons.mic_rounded, color: t.gold, size: 20)
: null,
),
),
Positioned(
bottom: -3,
right: -4,
child: Container(
padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
decoration: BoxDecoration(
gradient: LinearGradient(colors: [t.gold, t.pinkGlow]),
borderRadius: BorderRadius.circular(8),
border: Border.all(color: t.purpleDark, width: 1),
),
child: Text(
'Lv.$roomLevel',
style: const TextStyle(
color: Colors.white,
fontSize: 9,
fontWeight: FontWeight.bold,
),
),
),
),
Positioned(
top: 0,
left: 0,
child: Container(
width: 10,
height: 10,
decoration: BoxDecoration(
color: isOnline ? const Color(0xFF22C55E) : Colors.grey,
shape: BoxShape.circle,
border: Border.all(color: t.purpleDark, width: 1.5),
),
),
),
],
),
),
const SizedBox(width: 10),
Expanded(
child: Column(
crossAxisAlignment: CrossAxisAlignment.start,
children: [
Text(
roomName,
maxLines: 1,
overflow: TextOverflow.ellipsis,
style: TextStyle(
color: t.textPrimary,
fontSize: 14,
fontWeight: FontWeight.w800,
),
),
const SizedBox(height: 2),
Row(
mainAxisSize: MainAxisSize.min,
children: [
Flexible(
child: Text(
'HALAA ID: $roomId',
maxLines: 1,
overflow: TextOverflow.ellipsis,
style: TextStyle(
color: t.textSecondary,
fontSize: 11,
fontWeight: FontWeight.w600,
),
),
),
const SizedBox(width: 4),
InkWell(
onTap: () {
Clipboard.setData(ClipboardData(text: roomId));
ScaffoldMessenger.of(context).showSnackBar(
SnackBar(
content: Text('تم نسخ HALAA ID: $roomId'),
duration: const Duration(seconds: 2),
),
);
},
borderRadius: BorderRadius.circular(6),
child: Container(
padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
decoration: BoxDecoration(
color: Colors.white.withValues(alpha: 0.12),
borderRadius: BorderRadius.circular(6),
),
child: Row(
mainAxisSize: MainAxisSize.min,
children: [
Icon(Icons.copy_rounded, size: 11, color: t.gold),
const SizedBox(width: 2),
Text(
'نسخ',
style: TextStyle(color: t.gold, fontSize: 9.5, fontWeight: FontWeight.bold),
),
],
),
),
),
],
),
],
),
),
_topActionIcon(
icon: Icons.settings_rounded,
color: t.textPrimary,
onTap: onTapQuickSettings,
tooltip: 'الإعدادات',
),
const SizedBox(width: 6),
_topActionIcon(
icon: Icons.share_rounded,
color: t.purpleGlow,
onTap: onTapShare,
tooltip: 'مشاركة',
),
const SizedBox(width: 6),
_topActionIcon(
icon: Icons.exit_to_app_rounded,
color: const Color(0xFFFF6B81),
onTap: onTapExit,
tooltip: 'خروج',
),
],
),
const SizedBox(height: 8),
SingleChildScrollView(
scrollDirection: Axis.horizontal,
child: Row(
children: [
_buildBalanceCapsule(
t: t,
icon: Icons.monetization_on_rounded,
iconColor: t.gold,
label: '$goldBalance',
),
const SizedBox(width: 6),
_buildBalanceCapsule(
t: t,
icon: Icons.diamond_rounded,
iconColor: const Color(0xFF38BDF8),
label: '$diamondBalance',
),
const SizedBox(width: 6),
_buildBalanceCapsule(
t: t,
icon: Icons.emoji_events_rounded,
iconColor: t.gold,
label: '$trophyCount',
onTap: onTapLeaderboard,
),
const SizedBox(width: 6),
_buildBalanceCapsule(
t: t,
icon: Icons.people_alt_rounded,
iconColor: t.speaking,
label: '$memberCount متواجد',
onTap: onTapMembers,
),
if (canManageRoom && pendingRequests > 0) ...[
const SizedBox(width: 6),
_buildBalanceCapsule(
t: t,
icon: Icons.pan_tool_rounded,
iconColor: t.pinkGlow,
label: '$pendingRequests طلب',
onTap: onTapRequests,
),
],
],
),
),
],
),
),
);
}

Widget _topActionIcon({
required IconData icon,
required Color color,
required VoidCallback onTap,
required String tooltip,
}) {
return Tooltip(
message: tooltip,
child: InkWell(
onTap: onTap,
borderRadius: BorderRadius.circular(12),
child: Container(
width: 34,
height: 34,
decoration: BoxDecoration(
color: Colors.white.withValues(alpha: 0.1),
borderRadius: BorderRadius.circular(12),
border: Border.all(color: Colors.white.withValues(alpha: 0.16)),
),
child: Icon(icon, color: color, size: 18),
),
),
);
}

Widget _buildBalanceCapsule({
required HalaaRoomThemeConfig t,
required IconData icon,
required Color iconColor,
required String label,
VoidCallback? onTap,
}) {
final box = Container(
padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
decoration: BoxDecoration(
color: Colors.black.withValues(alpha: 0.28),
borderRadius: BorderRadius.circular(20),
border: Border.all(color: Colors.white.withValues(alpha: 0.14)),
),
child: Row(
mainAxisSize: MainAxisSize.min,
children: [
Icon(icon, size: 14, color: iconColor),
const SizedBox(width: 4),
Text(
label,
style: TextStyle(
color: t.textPrimary,
fontSize: 11.5,
fontWeight: FontWeight.w700,
),
),
],
),
);
if (onTap == null) return box;
return InkWell(
onTap: onTap,
borderRadius: BorderRadius.circular(20),
child: box,
);
}

Widget _buildSeatsSection(HalaaRoomThemeConfig t) {
return Padding(
padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
child: HalaaRoomSeatsGrid(
seats: seats,
seatCount: micCount > 0 ? micCount : 5,
onSeatTap: onSeatTap,
theme: t,
rtl: true,
),
);
}

Widget _buildAnnouncementMarqueeBar(HalaaRoomThemeConfig t) {
final text = announcementText.trim().isEmpty
? 'مرحباً بكم في غرفة $roomName — نتمنى لكم أوقاتاً ممتعة!'
: announcementText.trim();
return Padding(
padding: const EdgeInsets.fromLTRB(12, 4, 12, 6),
child: InkWell(
onTap: onToggleAnnouncementCollapse,
borderRadius: BorderRadius.circular(14),
child: Container(
height: announcementCollapsed ? 36 : 42,
padding: const EdgeInsets.symmetric(horizontal: 10),
decoration: BoxDecoration(
gradient: LinearGradient(
colors: [
t.purplePrimary.withValues(alpha: 0.85),
t.pinkGlow.withValues(alpha: 0.55),
t.gold.withValues(alpha: 0.35),
],
begin: Alignment.centerRight,
end: Alignment.centerLeft,
),
borderRadius: BorderRadius.circular(14),
border: Border.all(color: t.gold.withValues(alpha: 0.45)),
boxShadow: [
BoxShadow(
color: t.pinkGlow.withValues(alpha: 0.25),
blurRadius: 12,
offset: const Offset(0, 3),
),
],
),
child: Row(
children: [
Container(
padding: const EdgeInsets.all(5),
decoration: BoxDecoration(
color: Colors.black.withValues(alpha: 0.25),
shape: BoxShape.circle,
),
child: Icon(Icons.card_giftcard_rounded, color: t.gold, size: 16),
),
const SizedBox(width: 8),
Expanded(
child: _HalaaMarqueeText(
text: text,
animate: !lowQualityMode,
style: const TextStyle(
color: Colors.white,
fontSize: 12.5,
fontWeight: FontWeight.w700,
),
),
),
const SizedBox(width: 8),
InkWell(
onTap: onTapAnnouncements,
borderRadius: BorderRadius.circular(10),
child: Container(
padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
decoration: BoxDecoration(
gradient: LinearGradient(colors: [t.gold, const Color(0xFFFFB703)]),
borderRadius: BorderRadius.circular(10),
),
child: const Row(
mainAxisSize: MainAxisSize.min,
children: [
Text(
'انتقال',
style: TextStyle(
color: Color(0xFF1A0B2E),
fontSize: 11,
fontWeight: FontWeight.w900,
),
),
SizedBox(width: 2),
Icon(Icons.arrow_back_ios_new_rounded, size: 10, color: Color(0xFF1A0B2E)),
],
),
),
),
],
),
),
),
);
}
  Widget _buildMiddleArea(BuildContext context, HalaaRoomThemeConfig t) {
return Padding(
padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
child: Row(
crossAxisAlignment: CrossAxisAlignment.stretch,
children: [
Expanded(
child: hideChat
? const SizedBox.shrink()
: _buildChatArea(context, t),
),
const SizedBox(width: 8),
_buildToolsSidebar(t),
],
),
);
}

Widget _buildChatArea(BuildContext context, HalaaRoomThemeConfig t) {
return Stack(
children: [
Column(
children: [
Expanded(
child: chatMessages.isEmpty
? Center(
child: HalaaGlassBox(
theme: t,
enableBlur: false,
borderRadius: 14,
padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
child: Text(
'لا توجد رسائل بعد — ابدأ المحادثة!',
style: TextStyle(color: t.textSecondary, fontSize: 12),
),
),
)
: ListView.builder(
controller: chatScroll,
padding: const EdgeInsets.only(bottom: 8),
itemCount: chatMessages.length,
itemBuilder: (ctx, i) => _buildChatItem(ctx, t, chatMessages[i]),
),
),
if (replyTo != null)
Container(
margin: const EdgeInsets.only(top: 4, bottom: 2),
padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
decoration: BoxDecoration(
color: t.purplePrimary.withValues(alpha: 0.45),
borderRadius: BorderRadius.circular(12),
border: Border.all(color: t.gold.withValues(alpha: 0.4)),
),
child: Row(
children: [
Icon(Icons.reply_rounded, size: 15, color: t.gold),
const SizedBox(width: 6),
Expanded(
child: Text(
'الرد على ${replyTo!['senderName'] ?? replyTo!['name'] ?? 'مستخدم'}: ${replyTo!['text'] ?? replyTo!['message'] ?? ''}',
maxLines: 1,
overflow: TextOverflow.ellipsis,
style: const TextStyle(color: Colors.white, fontSize: 11),
),
),
InkWell(
onTap: onClearReply,
child: const Icon(Icons.close_rounded, size: 16, color: Colors.white70),
),
],
),
),
],
),
if (showJumpToLatest)
Positioned(
bottom: replyTo != null ? 42 : 8,
left: 8,
child: InkWell(
onTap: onJumpToLatest,
borderRadius: BorderRadius.circular(20),
child: Container(
padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
decoration: BoxDecoration(
gradient: LinearGradient(colors: [t.purplePrimary, t.pinkGlow]),
borderRadius: BorderRadius.circular(20),
boxShadow: [
BoxShadow(
color: t.pinkGlow.withValues(alpha: 0.4),
blurRadius: 8,
),
],
),
child: const Row(
mainAxisSize: MainAxisSize.min,
children: [
Icon(Icons.arrow_downward_rounded, size: 14, color: Colors.white),
SizedBox(width: 4),
Text(
'أحدث الرسائل',
style: TextStyle(color: Colors.white, fontSize: 10.5, fontWeight: FontWeight.bold),
),
],
),
),
),
),
],
);
}

Widget _buildChatItem(BuildContext context, HalaaRoomThemeConfig t, Map<String, dynamic> msg) {
final type = (msg['type'] ?? '').toString().toLowerCase();
final text = (msg['text'] ?? msg['message'] ?? msg['content'] ?? '').toString();
final sender = (msg['senderName'] ?? msg['userName'] ?? msg['name'] ?? 'عضو').toString();
final avatar = (msg['avatar'] ?? msg['avatarUrl'] ?? '').toString();
final level = int.tryParse((msg['level'] ?? msg['userLevel'] ?? '1').toString()) ?? 1;
final role = (msg['role'] ?? '').toString().toLowerCase();
final isAdmin = msg['isAdmin'] == true || role == 'admin' || role == 'owner' || role == 'host';
final isMod = msg['isModerator'] == true || role == 'moderator' || role == 'mod';
final badge = (msg['badge'] ?? '').toString();

if (type == 'system' || msg['isSystem'] == true) {
return Container(
margin: const EdgeInsets.symmetric(vertical: 3),
padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
decoration: BoxDecoration(
gradient: LinearGradient(
colors: [
t.purplePrimary.withValues(alpha: 0.35),
t.purpleDark.withValues(alpha: 0.65),
],
),
borderRadius: BorderRadius.circular(12),
border: Border.all(color: t.gold.withValues(alpha: 0.35)),
),
child: Row(
children: [
Icon(Icons.campaign_rounded, size: 15, color: t.gold),
const SizedBox(width: 6),
Expanded(
child: Text(
text,
style: TextStyle(color: t.gold, fontSize: 11.5, fontWeight: FontWeight.w600),
),
),
],
),
);
}

if (type == 'join' || type == 'leave') {
final isJoin = type == 'join';
return Container(
margin: const EdgeInsets.symmetric(vertical: 2),
padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
decoration: BoxDecoration(
color: (isJoin ? t.speaking : t.muted).withValues(alpha: 0.16),
borderRadius: BorderRadius.circular(10),
border: Border.all(color: (isJoin ? t.speaking : t.muted).withValues(alpha: 0.35)),
),
child: Row(
mainAxisSize: MainAxisSize.min,
children: [
Icon(
isJoin ? Icons.login_rounded : Icons.logout_rounded,
size: 13,
color: isJoin ? t.speaking : t.muted,
),
const SizedBox(width: 6),
Flexible(
child: Text(
text.isNotEmpty ? text : (isJoin ? 'انضم $sender إلى الغرفة' : 'غادر $sender الغرفة'),
style: TextStyle(color: t.textPrimary, fontSize: 11, fontWeight: FontWeight.w600),
),
),
],
),
);
}

if (type == 'gift') {
return Container(
margin: const EdgeInsets.symmetric(vertical: 3),
padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
decoration: BoxDecoration(
gradient: LinearGradient(
colors: [
t.pinkGlow.withValues(alpha: 0.35),
t.gold.withValues(alpha: 0.25),
],
),
borderRadius: BorderRadius.circular(14),
border: Border.all(color: t.gold.withValues(alpha: 0.5)),
),
child: Row(
children: [
Icon(Icons.card_giftcard_rounded, size: 18, color: t.gold),
const SizedBox(width: 8),
Expanded(
child: Text(
'$sender: $text',
style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.bold),
),
),
],
),
);
}

final nameColor = isAdmin
? t.gold
: isMod
? const Color(0xFF38BDF8)
: t.pinkGlow;

return GestureDetector(
onLongPress: () => onReplyMessage(msg),
child: Container(
margin: const EdgeInsets.symmetric(vertical: 3),
padding: const EdgeInsets.all(8),
decoration: BoxDecoration(
color: Colors.black.withValues(alpha: 0.34),
borderRadius: BorderRadius.circular(14),
border: Border.all(
color: isAdmin
? t.gold.withValues(alpha: 0.45)
: isMod
? const Color(0xFF38BDF8).withValues(alpha: 0.4)
: Colors.white.withValues(alpha: 0.12),
),
),
child: Row(
crossAxisAlignment: CrossAxisAlignment.start,
children: [
CircleAvatar(
radius: 14,
backgroundColor: t.purplePrimary.withValues(alpha: 0.5),
backgroundImage: avatar.isNotEmpty ? NetworkImage(avatar) : null,
child: avatar.isEmpty
? Text(
sender.isNotEmpty ? sender[0].toUpperCase() : '?',
style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold),
)
: null,
),
const SizedBox(width: 8),
Expanded(
child: Column(
crossAxisAlignment: CrossAxisAlignment.start,
children: [
Wrap(
spacing: 4,
runSpacing: 2,
crossAxisAlignment: WrapCrossAlignment.center,
children: [
Container(
padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
decoration: BoxDecoration(
gradient: LinearGradient(colors: [t.purplePrimary, t.pinkGlow]),
borderRadius: BorderRadius.circular(6),
),
child: Text(
'Lv.$level',
style: const TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.bold),
),
),
if (isAdmin || isMod)
Container(
padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
decoration: BoxDecoration(
color: (isAdmin ? t.gold : const Color(0xFF38BDF8)).withValues(alpha: 0.2),
borderRadius: BorderRadius.circular(6),
border: Border.all(color: isAdmin ? t.gold : const Color(0xFF38BDF8), width: 0.7),
),
child: Row(
mainAxisSize: MainAxisSize.min,
children: [
Icon(Icons.shield_rounded, size: 9, color: isAdmin ? t.gold : const Color(0xFF38BDF8)),
const SizedBox(width: 2),
Text(
isAdmin ? 'إدارة' : 'مشرف',
style: TextStyle(
color: isAdmin ? t.gold : const Color(0xFF38BDF8),
fontSize: 9,
fontWeight: FontWeight.bold,
),
),
],
),
),
if (badge.isNotEmpty)
Container(
padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
decoration: BoxDecoration(
color: t.gold.withValues(alpha: 0.2),
borderRadius: BorderRadius.circular(6),
),
child: Text(
badge,
style: TextStyle(color: t.gold, fontSize: 9, fontWeight: FontWeight.bold),
),
),
Text(
sender,
style: TextStyle(color: nameColor, fontSize: 11.5, fontWeight: FontWeight.w800),
),
],
),
const SizedBox(height: 3),
Text(
text,
style: TextStyle(color: t.textPrimary, fontSize: 12.5, height: 1.3),
),
],
),
),
Column(
mainAxisSize: MainAxisSize.min,
children: [
Semantics(button: true, label: 'الرد على الرسالة', child: InkWell(
onTap: () => onReplyMessage(msg),
child: Padding(
padding: const EdgeInsets.all(2),
child: Icon(Icons.reply_rounded, size: 14, color: t.textSecondary),
),
)),
if (canManageRoom)
Semantics(button: true, label: 'حذف الرسالة', child: InkWell(
onTap: () => onDeleteMessage(msg),
child: const Padding(
padding: EdgeInsets.all(2),
child: Icon(Icons.delete_outline_rounded, size: 14, color: Color(0xFFFF6B81)),
),
))
else
Semantics(button: true, label: 'الإبلاغ عن الرسالة', child: InkWell(
onTap: () => onReportMessage(msg),
child: Padding(
padding: const EdgeInsets.all(2),
child: Icon(Icons.flag_outlined, size: 13, color: t.textSecondary),
),
)),
],
),
],
),
),
);
}

Widget _buildToolsSidebar(HalaaRoomThemeConfig t) {
return SizedBox(
width: 68,
child: SingleChildScrollView(
child: Column(
mainAxisSize: MainAxisSize.min,
children: [
_sidebarToolItem(
t: t,
icon: Icons.workspace_premium_rounded,
label: 'نظام الشرف',
accent: t.gold,
onTap: onTapChampion,
),
const SizedBox(height: 8),
_sidebarToolItem(
t: t,
icon: Icons.explore_rounded,
label: 'كنز الصحراء',
accent: const Color(0xFFF59E0B),
onTap: onTapTreasure,
),
const SizedBox(height: 8),
_sidebarToolItem(
t: t,
icon: Icons.task_alt_rounded,
label: 'المهام اليومية',
accent: const Color(0xFF22C55E),
badgeCount: dailyTasksCount,
onTap: onTapDailyTasks ?? onTapMoreTools,
),
const SizedBox(height: 8),
_sidebarToolItem(
t: t,
icon: Icons.celebration_rounded,
label: 'الفعاليات',
accent: t.pinkGlow,
badgeCount: eventsCount,
onTap: onTapEvents ?? onTapAnnouncements,
),
const SizedBox(height: 8),
_sidebarToolItem(
t: t,
icon: Icons.mark_chat_unread_rounded,
label: 'الرسائل',
accent: const Color(0xFF38BDF8),
badgeCount: unreadPrivate,
onTap: onTapPrivateMessages,
),
],
),
),
);
}

Widget _sidebarToolItem({
required HalaaRoomThemeConfig t,
required IconData icon,
required String label,
required Color accent,
required VoidCallback onTap,
int badgeCount = 0,
}) {
return InkWell(
onTap: onTap,
borderRadius: BorderRadius.circular(14),
child: Stack(
clipBehavior: Clip.none,
children: [
Container(
width: 66,
padding: const EdgeInsets.symmetric(vertical: 7, horizontal: 4),
decoration: BoxDecoration(
color: Colors.black.withValues(alpha: 0.36),
borderRadius: BorderRadius.circular(14),
border: Border.all(color: accent.withValues(alpha: 0.4)),
boxShadow: [
BoxShadow(
color: accent.withValues(alpha: 0.16),
blurRadius: 8,
),
],
),
child: Column(
mainAxisSize: MainAxisSize.min,
children: [
Container(
width: 32,
height: 32,
decoration: BoxDecoration(
color: accent.withValues(alpha: 0.18),
shape: BoxShape.circle,
),
child: Icon(icon, color: accent, size: 18),
),
const SizedBox(height: 4),
Text(
label,
textAlign: TextAlign.center,
maxLines: 2,
overflow: TextOverflow.ellipsis,
style: const TextStyle(
color: Colors.white,
fontSize: 9.5,
fontWeight: FontWeight.w700,
height: 1.15,
),
),
],
),
),
if (badgeCount > 0)
Positioned(
top: -4,
left: -4,
child: Container(
padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
decoration: BoxDecoration(
color: const Color(0xFFEF4444),
borderRadius: BorderRadius.circular(10),
border: Border.all(color: Colors.white, width: 1),
),
child: Text(
badgeCount > 99 ? '99+' : '$badgeCount',
style: const TextStyle(
color: Colors.white,
fontSize: 9,
fontWeight: FontWeight.bold,
),
),
),
),
],
),
);
}
  Widget _buildBottomControlBar(BuildContext context, HalaaRoomThemeConfig t) {
return Padding(
padding: const EdgeInsets.fromLTRB(10, 6, 10, 8),
child: HalaaGlassBox(
theme: t,
enableBlur: !lowQualityMode,
borderRadius: 22,
padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
child: Row(
children: [
_GlowPressButton(
onTap: onTapAudio,
glowColor: roomAudioMuted ? const Color(0xFFEF4444) : t.speaking,
tooltip: roomAudioMuted ? 'تشغيل الصوت' : 'كتم الصوت',
child: Icon(
roomAudioMuted ? Icons.mic_off_rounded : Icons.mic_rounded,
color: roomAudioMuted ? const Color(0xFFFF6B81) : t.speaking,
size: 20,
),
),
const SizedBox(width: 6),
Expanded(
child: Container(
height: 38,
padding: const EdgeInsets.symmetric(horizontal: 8),
decoration: BoxDecoration(
color: Colors.black.withValues(alpha: 0.32),
borderRadius: BorderRadius.circular(19),
border: Border.all(color: Colors.white.withValues(alpha: 0.16)),
),
child: Row(
children: [
Semantics(button: true, label: 'اختيار رمز تعبيري', child: InkWell(
onTap: onTapEmoji,
child: Icon(Icons.emoji_emotions_outlined, color: t.gold, size: 19),
)),
const SizedBox(width: 6),
Expanded(
child: TextField(
controller: chatCtrl,
style: TextStyle(color: t.textPrimary, fontSize: 12.5),
textInputAction: TextInputAction.send,
onSubmitted: (val) {
final msg = val.trim();
if (msg.isNotEmpty) {
onSendChat(msg);
}
},
decoration: InputDecoration(
hintText: 'اكتب رسالة...',
hintStyle: TextStyle(color: t.textSecondary, fontSize: 12),
border: InputBorder.none,
isDense: true,
contentPadding: EdgeInsets.zero,
),
),
),
InkWell(
onTap: () {
final msg = chatCtrl.text.trim();
if (msg.isNotEmpty) {
onSendChat(msg);
}
},
child: Container(
padding: const EdgeInsets.all(6),
decoration: BoxDecoration(
gradient: LinearGradient(colors: [t.purplePrimary, t.pinkGlow]),
shape: BoxShape.circle,
),
child: const Icon(Icons.send_rounded, color: Colors.white, size: 15),
),
),
],
),
),
),
const SizedBox(width: 6),
_GlowPressButton(
onTap: onTapRoomInfo,
glowColor: t.purpleGlow,
tooltip: 'قائمة الغرفة',
child: Icon(Icons.grid_view_rounded, color: t.textPrimary, size: 19),
),
const SizedBox(width: 5),
_GlowPressButton(
onTap: onTapRaiseHand ?? onTapRequests,
glowColor: t.pinkGlow,
badgeCount: pendingRequests,
tooltip: 'رفع اليد',
child: Icon(Icons.pan_tool_rounded, color: t.gold, size: 19),
),
const SizedBox(width: 5),
_GlowPressButton(
onTap: onTapGifts,
glowColor: t.gold,
isHighlighted: true,
tooltip: 'الهدايا',
child: Icon(Icons.card_giftcard_rounded, color: t.gold, size: 20),
),
const SizedBox(width: 5),
_GlowPressButton(
onTap: onTapMoreTools,
glowColor: t.purpleGlow,
tooltip: 'القائمة الرئيسية',
child: const Icon(Icons.menu_rounded, color: Colors.white, size: 20),
),
],
),
),
);
}
}

class _HalaaMarqueeText extends StatefulWidget {
final String text;
final TextStyle style;
final bool animate;

const _HalaaMarqueeText({
required this.text,
required this.style,
this.animate = true,
});

@override
State<_HalaaMarqueeText> createState() => _HalaaMarqueeTextState();
}

class _HalaaMarqueeTextState extends State<_HalaaMarqueeText>
with SingleTickerProviderStateMixin {
late final AnimationController _ctrl;

@override
void initState() {
super.initState();
_ctrl = AnimationController(
vsync: this,
duration: const Duration(seconds: 12),
);
if (widget.animate) {
_ctrl.repeat();
}
}

@override
void didUpdateWidget(covariant _HalaaMarqueeText oldWidget) {
super.didUpdateWidget(oldWidget);
if (widget.animate && !_ctrl.isAnimating) {
_ctrl.repeat();
} else if (!widget.animate && _ctrl.isAnimating) {
_ctrl.stop();
}
}

@override
void dispose() {
_ctrl.dispose();
super.dispose();
}

@override
Widget build(BuildContext context) {
if (!widget.animate) {
return Text(
widget.text,
maxLines: 1,
overflow: TextOverflow.ellipsis,
style: widget.style,
);
}
return ClipRect(
child: SlideTransition(
position: Tween<Offset>(
begin: const Offset(1.0, 0.0),
end: const Offset(-1.0, 0.0),
).animate(_ctrl),
child: Text(
widget.text,
maxLines: 1,
softWrap: false,
overflow: TextOverflow.visible,
style: widget.style,
),
),
);
}
}

class _GlowPressButton extends StatefulWidget {
final VoidCallback onTap;
final Color glowColor;
final Widget child;
final bool isHighlighted;
final int badgeCount;
final String tooltip;

const _GlowPressButton({
required this.onTap,
required this.glowColor,
required this.child,
this.isHighlighted = false,
this.badgeCount = 0,
this.tooltip = '',
});

@override
State<_GlowPressButton> createState() => _GlowPressButtonState();
}

class _GlowPressButtonState extends State<_GlowPressButton> {
bool _pressed = false;

@override
Widget build(BuildContext context) {
return Tooltip(
message: widget.tooltip,
child: GestureDetector(
onTapDown: (_) => setState(() => _pressed = true),
onTapUp: (_) {
setState(() => _pressed = false);
widget.onTap();
},
onTapCancel: () => setState(() => _pressed = false),
child: AnimatedScale(
scale: _pressed ? 0.90 : 1.0,
duration: const Duration(milliseconds: 110),
child: Stack(
clipBehavior: Clip.none,
children: [
AnimatedContainer(
duration: const Duration(milliseconds: 150),
width: 38,
height: 38,
decoration: BoxDecoration(
shape: BoxShape.circle,
gradient: widget.isHighlighted
? LinearGradient(
colors: [
widget.glowColor.withValues(alpha: 0.35),
Colors.pinkAccent.withValues(alpha: 0.25),
],
)
: null,
color: widget.isHighlighted
? null
: (_pressed
? widget.glowColor.withValues(alpha: 0.28)
: Colors.white.withValues(alpha: 0.12)),
border: Border.all(
color: (widget.isHighlighted || _pressed)
? widget.glowColor.withValues(alpha: 0.85)
: Colors.white.withValues(alpha: 0.18),
width: widget.isHighlighted ? 1.4 : 1.0,
),
boxShadow: (widget.isHighlighted || _pressed)
? [
BoxShadow(
color: widget.glowColor.withValues(alpha: _pressed ? 0.65 : 0.4),
blurRadius: _pressed ? 14 : 10,
spreadRadius: _pressed ? 1 : 0,
),
]
: null,
),
child: Center(child: widget.child),
),
if (widget.badgeCount > 0)
Positioned(
top: -3,
left: -3,
child: Container(
padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
decoration: BoxDecoration(
color: const Color(0xFFEF4444),
borderRadius: BorderRadius.circular(8),
border: Border.all(color: Colors.white, width: 1),
),
child: Text(
widget.badgeCount > 9 ? '9+' : '${widget.badgeCount}',
style: const TextStyle(
color: Colors.white,
fontSize: 8.5,
fontWeight: FontWeight.bold,
),
),
),
),
],
),
),
),
);
}
}
  
