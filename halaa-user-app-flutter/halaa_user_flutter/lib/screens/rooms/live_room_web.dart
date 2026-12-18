import 'dart:async';
import 'dart:convert';
import 'dart:js_interop';
import 'dart:ui_web' as ui_web;

import 'package:material_ui/material_ui.dart';
import 'package:web/web.dart' as web;

import 'halaa_room_theme_engine.dart';

class HalaaRoomKit extends StatefulWidget {
  const HalaaRoomKit({
    super.key,
    required this.session,
    required this.renew,
    required this.updateSeat,
    required this.sendGift,
    this.serverEndpoint = '',
    this.accessToken,
    this.roomTitle = '',
    this.onSignIn,
    this.saveRoomConfig,
  });

  final Map<String, dynamic> session;
  final Future<Map<String, dynamic>> Function() renew;
  final Future<Map<String, dynamic>> Function(int? index) updateSeat;
  final Future<void> Function(String recipientId, String giftId, int quantity)
      sendGift;
  final String serverEndpoint;
  final Future<String> Function()? accessToken;
  final String roomTitle;
  final VoidCallback? onSignIn;
  final Future<void> Function(Map<String, dynamic> config)? saveRoomConfig;

  @override
  State<HalaaRoomKit> createState() => _HalaaRoomKitState();
}

class _HalaaRoomKitState extends State<HalaaRoomKit> {
  static int _nextViewId = 0;

  late final String _viewType;
  late final web.HTMLIFrameElement _frame;
  Timer? _renewTimer;
  bool _renewing = false;
  String? _renewError;

  String get _roomId =>
      '${widget.session['providerRoomID'] ?? widget.session['roomID'] ?? ''}';
  String get _userId =>
      '${widget.session['providerUserID'] ?? widget.session['userID'] ?? ''}';
  String get _userName =>
      '${widget.session['providerUserName'] ?? widget.session['userName'] ?? 'عضو هلا'}';
  String get _role => '${widget.session['role'] ?? 'listener'}';

  @override
  void initState() {
    super.initState();
    _viewType = 'halaa-live-room-${_nextViewId++}';
    _frame = web.HTMLIFrameElement()
      ..title = 'غرفة هلا الصوتية'
      ..allow = 'microphone; autoplay; encrypted-media'
      ..style.border = '0'
      ..style.width = '100%'
      ..style.height = '100%'
      ..src = Uri.base.resolve('voice-room-web.html').toString();
    _frame.addEventListener('load', _handleFrameLoad.toJS);
    ui_web.platformViewRegistry.registerViewFactory(
      _viewType,
      (int _) => _frame,
    );
    _renewTimer = Timer.periodic(
      const Duration(minutes: 5),
      (_) => unawaited(_renewRoomToken()),
    );
  }

  void _handleFrameLoad(web.Event _) => _sendSession();

  Map<String, dynamic> _sessionMessage() => {
        'type': 'halaa-room-session',
        'appID': widget.session['appID'] ?? 828861219,
        'roomID': _roomId,
        'userID': _userId,
        'userName': _userName,
        'role': _role,
        'token': '${widget.session['token'] ?? ''}',
        'title': widget.roomTitle,
      };

  void _sendSession() {
    if (!mounted) return;
    _frame.contentWindow?.postMessage(
      jsonEncode(_sessionMessage()).toJS,
      Uri.base.origin.toJS,
    );
  }

  Future<void> _renewRoomToken() async {
    if (!mounted || _renewing) return;
    _renewing = true;
    try {
      final session = await widget.renew();
      final token = '${session['token'] ?? ''}'.trim();
      if (token.isEmpty) throw StateError('لم يصل رمز اتصال جديد');
      _frame.contentWindow?.postMessage(
        jsonEncode({'type': 'halaa-room-renew-token', 'token': token}).toJS,
        Uri.base.origin.toJS,
      );
      if (mounted) setState(() => _renewError = null);
    } catch (_) {
      if (mounted) {
        setState(() => _renewError = 'تعذّر تحديث الاتصال الصوتي؛ سنعيد المحاولة تلقائياً.');
      }
    } finally {
      _renewing = false;
    }
  }

  void _reloadRoom() {
    setState(() => _renewError = null);
    _frame.src = Uri.base
        .replace(
          path: Uri.base.resolve('voice-room-web.html').path,
          queryParameters: {'reload': DateTime.now().microsecondsSinceEpoch.toString()},
        )
        .toString();
  }

  @override
  void dispose() {
    _renewTimer?.cancel();
    _frame.src = 'about:blank';
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    const theme = HalaaRoomThemeConfig.defaultPurple;
    return Scaffold(
      backgroundColor: theme.bgDark,
      appBar: AppBar(
        backgroundColor: const Color(0xFF1B1130),
        foregroundColor: Colors.white,
        title: Text(
          widget.roomTitle.isEmpty ? 'الغرفة الصوتية' : widget.roomTitle,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
        ),
        actions: [
          IconButton(
            tooltip: 'إعادة تحميل الغرفة',
            onPressed: _reloadRoom,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: Column(
        children: [
          Expanded(child: HtmlElementView(viewType: _viewType)),
          SafeArea(
            top: false,
            child: Container(
              width: double.infinity,
              padding: const EdgeInsets.fromLTRB(14, 9, 14, 9),
              decoration: const BoxDecoration(
                color: Color(0xFF160D25),
                border: Border(
                  top: BorderSide(color: Color(0x553B2A59)),
                ),
              ),
              child: Row(
                children: [
                  const Icon(
                    Icons.info_outline_rounded,
                    color: Color(0xFF68E1FF),
                    size: 18,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      _renewError ??
                          'يمكنك الاستماع من المتصفح. لطلب المايك استخدم تطبيق هلا.',
                      style: TextStyle(
                        color: _renewError == null
                            ? const Color(0xFFE8E2F1)
                            : const Color(0xFFFFB4AB),
                        fontSize: 12,
                        height: 1.35,
                      ),
                    ),
                  ),
                  if (_renewError != null)
                    IconButton(
                      tooltip: 'إعادة تحميل الغرفة',
                      visualDensity: VisualDensity.compact,
                      onPressed: _reloadRoom,
                      icon: const Icon(Icons.refresh_rounded, size: 19),
                      color: const Color(0xFF80DFD0),
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
