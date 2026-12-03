import 'package:material_ui/material_ui.dart';
import '../services/supabase_auth_service.dart';
import 'halaa_popups.dart';

Future<void> showSocialLinkPopup(BuildContext context) async {
  await showHalaaGlassDialog<void>(
    context: context,
    title: 'ربط الحسابات الاجتماعية',
    child: const _SocialLinkDialog(),
  );
}

class _SocialLinkDialog extends StatefulWidget {
const _SocialLinkDialog();

@override
State<_SocialLinkDialog> createState() => _SocialLinkDialogState();
}

class _SocialLinkDialogState extends State<_SocialLinkDialog> {
final _auth = SupabaseAuthService.instance;
bool _loadingGoogle = false;
bool _loadingFacebook = false;
bool _syncing = false;
String? _statusMessage;
bool _isError = false;

bool get _busy => _loadingGoogle || _loadingFacebook || _syncing;

Future<void> _handleGoogleLink() async {
setState(() {
_loadingGoogle = true;
_statusMessage = null;
_isError = false;
});
try {
final started = await _auth.linkWithGoogle();
if (!mounted) return;
if (started == null) {
setState(() {
_statusMessage = 'تم فتح صفحة Google. أكمل التأكيد ثم ارجع إلى حساب هلا.';
_isError = false;
});
} else {
setState(() {
_statusMessage = 'تعذر بدء الربط مع Gmail. حاول مرة أخرى.';
_isError = true;
});
}
} catch (e) {
if (!mounted) return;
setState(() {
_statusMessage = 'حدث خطأ أثناء الربط مع Gmail: $e';
_isError = true;
});
} finally {
if (mounted) {
setState(() => _loadingGoogle = false);
}
}
}

Future<void> _handleFacebookLink() async {
setState(() {
_loadingFacebook = true;
_statusMessage = null;
_isError = false;
});
try {
final started = await _auth.linkWithFacebook();
if (!mounted) return;
if (started == null) {
setState(() {
_statusMessage = 'تم فتح Facebook. أكمل التأكيد ثم ارجع إلى حساب هلا.';
_isError = false;
});
} else {
setState(() {
_statusMessage = 'تعذر بدء الربط مع Facebook. حاول مرة أخرى.';
_isError = true;
});
}
} catch (e) {
if (!mounted) return;
setState(() {
_statusMessage = 'حدث خطأ أثناء الربط مع Facebook: $e';
_isError = true;
});
} finally {
if (mounted) {
setState(() => _loadingFacebook = false);
}
}
}

Future<void> _handleSync() async {
setState(() {
_syncing = true;
_statusMessage = null;
_isError = false;
});
try {
final result = await _auth.syncCurrentUserToServer();
if (!mounted) return;
if (result != null) {
setState(() {
_statusMessage = 'تمت مزامنة وحفظ بيانات الحساب في الخادم بنجاح.';
_isError = false;
});
} else {
setState(() {
_statusMessage = 'لا يوجد مستخدم مسجل حالياً أو تعذرت المزامنة.';
_isError = true;
});
}
} catch (e) {
if (!mounted) return;
setState(() {
_statusMessage = 'تعذر حفظ البيانات في الخادم: $e';
_isError = true;
});
} finally {
if (mounted) {
setState(() => _syncing = false);
}
}
}

@override
Widget build(BuildContext context) {
return Directionality(
textDirection: TextDirection.rtl,
child: Column(
mainAxisSize: MainAxisSize.min,
crossAxisAlignment: CrossAxisAlignment.stretch,
children: [
const Text(
'سجّل الدخول بالبريد الإلكتروني أولاً ثم اربط Facebook لتستخدم طريقة واحدة للحساب نفسه. تتطلب إضافة الحساب الخارجي تأكيد الدخول الحالي لحماية حسابك.',
style: TextStyle(fontSize: 13.5, color: Colors.white70, height: 1.5),
),
const SizedBox(height: 16),
ElevatedButton.icon(
onPressed: _busy ? null : _handleGoogleLink,
icon: _loadingGoogle
? const SizedBox(
width: 18,
height: 18,
child: CircularProgressIndicator(strokeWidth: 2),
)
: const Icon(Icons.mail_outline),
label: const Text('الربط المباشر مع Gmail'),
style: ElevatedButton.styleFrom(
backgroundColor: const Color(0xFFDB4437),
foregroundColor: Colors.white,
padding: const EdgeInsets.symmetric(vertical: 12),
shape: RoundedRectangleBorder(
borderRadius: BorderRadius.circular(12),
),
),
),
const SizedBox(height: 10),
ElevatedButton.icon(
onPressed: _busy ? null : _handleFacebookLink,
icon: _loadingFacebook
? const SizedBox(
width: 18,
height: 18,
child: CircularProgressIndicator(strokeWidth: 2),
)
: const Icon(Icons.facebook),
label: const Text('الربط المباشر مع Facebook'),
style: ElevatedButton.styleFrom(
backgroundColor: const Color(0xFF1877F2),
foregroundColor: Colors.white,
padding: const EdgeInsets.symmetric(vertical: 12),
shape: RoundedRectangleBorder(
borderRadius: BorderRadius.circular(12),
),
),
),
const SizedBox(height: 10),
OutlinedButton.icon(
onPressed: _busy ? null : _handleSync,
icon: _syncing
? const SizedBox(
width: 18,
height: 18,
child: CircularProgressIndicator(strokeWidth: 2),
)
: const Icon(Icons.sync),
label: const Text('مزامنة وحفظ البيانات الآن'),
style: OutlinedButton.styleFrom(
padding: const EdgeInsets.symmetric(vertical: 12),
shape: RoundedRectangleBorder(
borderRadius: BorderRadius.circular(12),
),
),
),
if (_statusMessage != null) ...[
const SizedBox(height: 12),
Container(
padding: const EdgeInsets.all(10),
decoration: BoxDecoration(
color: _isError
    ? const Color.fromRGBO(255, 82, 82, 0.16)
    : const Color.fromRGBO(70, 220, 160, 0.14),
borderRadius: BorderRadius.circular(10),
),
child: Text(
_statusMessage!,
style: TextStyle(
fontSize: 12.5,
color: _isError ? const Color(0xFFFF8A80) : const Color(0xFF8EF0C2),
),
),
),
],
],
),
);
}
}
