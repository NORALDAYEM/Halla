import 'dart:convert';
import 'dart:ui';

import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;

import '../../core/ui_registry/halaa_ui_registry.dart';

class _HalaaGlassCard extends StatelessWidget {
  const _HalaaGlassCard({
    required this.child,
    this.padding = const EdgeInsets.all(14),
  });

  final Widget child;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(18),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 14, sigmaY: 14),
        child: Container(
          padding: padding,
          decoration: BoxDecoration(
            color: Colors.white.withValues(alpha: 0.10),
            borderRadius: BorderRadius.circular(18),
            border: Border.all(
              color: Colors.white.withValues(alpha: 0.18),
              width: 1,
            ),
          ),
          child: child,
        ),
      ),
    );
  }
}

class HalaaMomentsTab extends StatefulWidget {
  const HalaaMomentsTab({
    super.key,
    this.registry,
    this.displayName = 'عضو هلا',
    this.onSignIn,
  });

  final HalaaUiRegistry? registry;
  final String displayName;
  final VoidCallback? onSignIn;

  @override
  State<HalaaMomentsTab> createState() => _HalaaMomentsTabState();
}

class _HalaaMomentsTabState extends State<HalaaMomentsTab> {
  final TextEditingController _composerCtrl = TextEditingController();
  bool _loading = true;
  bool _posting = false;
  String? _error;
  List<Map<String, dynamic>> _moments = <Map<String, dynamic>>[];

  HalaaUiRegistry get _registry => widget.registry ?? HalaaUiRegistry.instance;
  bool get _isSignedIn => (_registry.currentAccessToken ?? '').trim().isNotEmpty;

  void _promptSignIn() {
    final signIn = widget.onSignIn;
    if (signIn != null) {
      signIn();
      return;
    }
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('سجّل الدخول للمتابعة')),
    );
  }

  Map<String, String> _headers() {
    final token = _registry.currentAccessToken;
    return <String, String>{
      'Content-Type': 'application/json',
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  @override
  void initState() {
    super.initState();
    _fetchMoments();
  }

  @override
  void dispose() {
    _composerCtrl.dispose();
    super.dispose();
  }

  Future<void> _fetchMoments() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final uri = Uri.parse('${_registry.serverUrl}/api/v1/social/moments');
      final response = await http
          .get(uri, headers: _headers())
          .timeout(const Duration(seconds: 12));

      if (response.statusCode >= 200 && response.statusCode < 300) {
        final decoded = jsonDecode(response.body);
        final list = (decoded is List)
            ? decoded
            : (decoded is Map
                ? (decoded['moments'] ?? decoded['data'] ?? decoded['items'] ?? <dynamic>[])
                : <dynamic>[]);
        if (!mounted) return;
        setState(() {
          _moments = list
              .whereType<Map>()
              .map((e) {
                final moment = Map<String, dynamic>.from(e);
                moment['liked'] = moment['liked'] == true;
                return moment;
              })
              .toList();
          _loading = false;
        });
      } else {
        throw Exception('تعذر تحميل اللحظات (${response.statusCode})');
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  Future<void> _publishMoment() async {
    final text = _composerCtrl.text.trim();
    if (text.isEmpty || _posting) return;

    setState(() => _posting = true);
    try {
      final uri = Uri.parse('${_registry.serverUrl}/api/v1/social/moments');
      final response = await http
          .post(
            uri,
            headers: _headers(),
            body: jsonEncode(<String, dynamic>{
              'content': text,
              'authorName': widget.displayName,
            }),
          )
          .timeout(const Duration(seconds: 12));

      if (response.statusCode >= 200 && response.statusCode < 300) {
        _composerCtrl.clear();
        await _fetchMoments();
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('تم نشر لحظتك بنجاح')),
        );
      } else {
        throw Exception('تعذر نشر اللحظة (${response.statusCode})');
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    } finally {
      if (mounted) setState(() => _posting = false);
    }
  }

  Future<void> _toggleLike(Map<String, dynamic> moment) async {
    if (!_isSignedIn) {
      _promptSignIn();
      return;
    }
    final id = (moment['id'] ?? moment['_id'] ?? '').toString();
    if (id.isEmpty) return;

    final liked = moment['liked'] == true;
    final currentLikes = int.tryParse((moment['likesCount'] ?? moment['likes'] ?? 0).toString()) ?? 0;

    setState(() {
      moment['liked'] = !liked;
      moment['likesCount'] = liked ? (currentLikes > 0 ? currentLikes - 1 : 0) : currentLikes + 1;
    });

    try {
      final uri = Uri.parse('${_registry.serverUrl}/api/v1/social/moments/$id/like');
      final response = await http
          .post(uri, headers: _headers())
          .timeout(const Duration(seconds: 10));
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw Exception('تعذر تحديث الإعجاب (${response.statusCode})');
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        moment['liked'] = liked;
        moment['likesCount'] = currentLikes;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تعذر حفظ الإعجاب. حاول مرة أخرى.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final canCreate = _registry.canShowButton('create_moment');
    final canLike = _registry.canShowButton('like_moment');

    return RefreshIndicator(
      color: const Color(0xFF14B8A6),
      onRefresh: _fetchMoments,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 90),
        children: <Widget>[
          if (canCreate)
            _HalaaGlassCard(
              child: !_isSignedIn
                  ? Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        const Text(
                          'تصفّح اللحظات متاح للجميع. سجّل الدخول لتشارك لحظتك.',
                          style: TextStyle(color: Colors.white70, height: 1.4),
                        ),
                        const SizedBox(height: 8),
                        Align(
                          alignment: AlignmentDirectional.centerEnd,
                          child: TextButton.icon(
                            onPressed: _promptSignIn,
                            icon: const Icon(Icons.login_rounded),
                            label: const Text('تسجيل الدخول'),
                          ),
                        ),
                      ],
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        TextField(
                          controller: _composerCtrl,
                          maxLines: 3,
                          minLines: 1,
                          style: const TextStyle(color: Colors.white),
                          decoration: InputDecoration(
                            hintText: 'شارك لحظتك مع مجتمع هلا...',
                            hintStyle: TextStyle(color: Colors.white.withValues(alpha: 0.6)),
                            border: InputBorder.none,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Align(
                          alignment: AlignmentDirectional.centerEnd,
                          child: ElevatedButton.icon(
                            onPressed: _posting ? null : _publishMoment,
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF14B8A6),
                              foregroundColor: Colors.white,
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                              ),
                            ),
                            icon: _posting
                                ? const SizedBox(
                                    width: 14,
                                    height: 14,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Colors.white,
                                    ),
                                  )
                                : const Icon(Icons.send_rounded, size: 16),
                            label: const Text('نشر'),
                          ),
                        ),
                      ],
                    ),
            ),
          const SizedBox(height: 12),
          if (_loading)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 48),
              child: Center(
                child: CircularProgressIndicator(color: Color(0xFF14B8A6)),
              ),
            )
          else if (_error != null)
            _HalaaGlassCard(
              child: Column(
                children: <Widget>[
                  const Icon(Icons.wifi_off_rounded, color: Color(0xFFF5BD20), size: 36),
                  const SizedBox(height: 8),
                  Text(
                    _error!,
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Colors.white),
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton(
                    onPressed: _fetchMoments,
                    style: OutlinedButton.styleFrom(
                      foregroundColor: const Color(0xFF14B8A6),
                      side: const BorderSide(color: Color(0xFF14B8A6)),
                    ),
                    child: const Text('إعادة المحاولة'),
                  ),
                ],
              ),
            )
          else if (_moments.isEmpty)
            const _HalaaGlassCard(
              child: Padding(
                padding: EdgeInsets.symmetric(vertical: 28),
                child: Column(
                  children: <Widget>[
                    Icon(Icons.auto_awesome, color: Color(0xFFF5BD20), size: 36),
                    SizedBox(height: 8),
                    Text(
                      'لا توجد لحظات منشورة بعد، كن أول من يشارك!',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Colors.white70),
                    ),
                  ],
                ),
              ),
            )
          else
            ..._moments.map((m) {
              final author = (m['authorName'] ?? m['userName'] ?? 'عضو هلا').toString();
              final content = (m['content'] ?? m['text'] ?? '').toString();
              final likes = int.tryParse((m['likesCount'] ?? m['likes'] ?? 0).toString()) ?? 0;
              final liked = m['liked'] == true;
              final timeLabel = (m['createdAt'] ?? m['timeAgo'] ?? '').toString();

              return Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _HalaaGlassCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Row(
                        children: <Widget>[
                          CircleAvatar(
                            radius: 18,
                            backgroundColor: const Color(0xFF0F7682),
                            child: Text(
                              author.isNotEmpty ? author.characters.first : 'ه',
                              style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: <Widget>[
                                Text(
                                  author,
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                if (timeLabel.isNotEmpty)
                                  Text(
                                    timeLabel,
                                    style: TextStyle(
                                      color: Colors.white.withValues(alpha: 0.6),
                                      fontSize: 11,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Text(
                        content,
                        style: const TextStyle(color: Colors.white, height: 1.4),
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: <Widget>[
                          InkWell(
                            onTap: canLike ? () => _toggleLike(m) : null,
                            borderRadius: BorderRadius.circular(12),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                              child: Row(
                                children: <Widget>[
                                  Icon(
                                    liked ? Icons.favorite : Icons.favorite_border,
                                    color: liked ? const Color(0xFFF5BD20) : Colors.white70,
                                    size: 18,
                                  ),
                                  const SizedBox(width: 5),
                                  Text(
                                    '$likes',
                                    style: const TextStyle(color: Colors.white70, fontSize: 13),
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
              );
            }),
        ],
      ),
    );
  }
}

class HalaaDirectChatTab extends StatefulWidget {
  const HalaaDirectChatTab({
    super.key,
    this.registry,
    this.displayName = 'عضو هلا',
    this.onSignIn,
  });

  final HalaaUiRegistry? registry;
  final String displayName;
  final VoidCallback? onSignIn;

  @override
  State<HalaaDirectChatTab> createState() => _HalaaDirectChatTabState();
}

class _HalaaDirectChatTabState extends State<HalaaDirectChatTab> {
  final TextEditingController _messageCtrl = TextEditingController();
  bool _loadingChats = true;
  bool _loadingMessages = false;
  bool _sending = false;
  String? _error;

  List<Map<String, dynamic>> _chats = <Map<String, dynamic>>[];
  Map<String, dynamic>? _activeChat;
  List<Map<String, dynamic>> _messages = <Map<String, dynamic>>[];

  HalaaUiRegistry get _registry => widget.registry ?? HalaaUiRegistry.instance;
  bool get _isSignedIn => (_registry.currentAccessToken ?? '').trim().isNotEmpty;

  void _promptSignIn() {
    final signIn = widget.onSignIn;
    if (signIn != null) {
      signIn();
      return;
    }
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('سجّل الدخول لإرسال الرسائل')),
    );
  }

  Map<String, String> _headers() {
    final token = _registry.currentAccessToken;
    return <String, String>{
      'Content-Type': 'application/json',
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  @override
  void initState() {
    super.initState();
    _fetchChats();
  }

  @override
  void dispose() {
    _messageCtrl.dispose();
    super.dispose();
  }

  Future<void> _fetchChats() async {
    setState(() {
      _loadingChats = true;
      _error = null;
    });

    try {
      final uri = Uri.parse('${_registry.serverUrl}/api/v1/social/chats');
      final response = await http
          .get(uri, headers: _headers())
          .timeout(const Duration(seconds: 12));

      if (response.statusCode >= 200 && response.statusCode < 300) {
        final decoded = jsonDecode(response.body);
        final list = (decoded is List)
            ? decoded
            : (decoded is Map
                ? (decoded['chats'] ?? decoded['data'] ?? decoded['items'] ?? <dynamic>[])
                : <dynamic>[]);
        if (!mounted) return;
        setState(() {
          _chats = list
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList();
          _loadingChats = false;
        });
      } else {
        throw Exception('تعذر تحميل المحادثات (${response.statusCode})');
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loadingChats = false;
      });
    }
  }

  Future<void> _openChat(Map<String, dynamic> chat) async {
    final chatId = (chat['id'] ?? chat['_id'] ?? chat['chatId'] ?? '').toString();
    setState(() {
      _activeChat = chat;
      _loadingMessages = true;
      _messages = <Map<String, dynamic>>[];
    });

    if (chatId.isEmpty) {
      setState(() => _loadingMessages = false);
      return;
    }

    try {
      final uri = Uri.parse('${_registry.serverUrl}/api/v1/social/chats/$chatId/messages');
      final response = await http
          .get(uri, headers: _headers())
          .timeout(const Duration(seconds: 12));

      if (response.statusCode >= 200 && response.statusCode < 300) {
        final decoded = jsonDecode(response.body);
        final list = (decoded is List)
            ? decoded
            : (decoded is Map
                ? (decoded['messages'] ?? decoded['data'] ?? decoded['items'] ?? <dynamic>[])
                : <dynamic>[]);
        if (!mounted) return;
        setState(() {
          _messages = list
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList();
          _loadingMessages = false;
        });
      } else {
        throw Exception('تعذر تحميل الرسائل');
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => _loadingMessages = false);
    }
  }

  Future<void> _sendMessage() async {
    if (!_isSignedIn) {
      _promptSignIn();
      return;
    }
    final chat = _activeChat;
    final text = _messageCtrl.text.trim();
    if (chat == null || text.isEmpty || _sending) return;

    final chatId = (chat['id'] ?? chat['_id'] ?? chat['chatId'] ?? '').toString();
    setState(() => _sending = true);

    try {
      final uri = Uri.parse('${_registry.serverUrl}/api/v1/social/chats/$chatId/messages');
      final response = await http
          .post(
            uri,
            headers: _headers(),
            body: jsonEncode(<String, dynamic>{
              'text': text,
              'content': text,
              'senderName': widget.displayName,
            }),
          )
          .timeout(const Duration(seconds: 12));

      if (response.statusCode >= 200 && response.statusCode < 300) {
        _messageCtrl.clear();
        await _openChat(chat);
      } else {
        throw Exception('تعذر إرسال الرسالة (${response.statusCode})');
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_activeChat != null) {
      final title = (_activeChat!['peerName'] ?? _activeChat!['title'] ?? 'محادثة').toString();
      final canSend = _registry.canShowButton('send_chat');
      final viewerId = _registry.currentUserId;

      return Column(
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
            child: _HalaaGlassCard(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              child: Row(
                children: <Widget>[
                  IconButton(
                    icon: const Icon(Icons.arrow_back_ios_new_rounded, color: Colors.white, size: 18),
                    onPressed: () => setState(() => _activeChat = null),
                  ),
                  Expanded(
                    child: Text(
                      title,
                      style: const TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.bold,
                        fontSize: 16,
                      ),
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.refresh_rounded, color: Color(0xFF14B8A6)),
                    onPressed: () => _openChat(_activeChat!),
                  ),
                ],
              ),
            ),
          ),
          Expanded(
            child: _loadingMessages
                ? const Center(
                    child: CircularProgressIndicator(color: Color(0xFF14B8A6)),
                  )
                : _messages.isEmpty
                    ? const Center(
                        child: Text(
                          'لا توجد رسائل بعد. ابدأ المحادثة الآن!',
                          style: TextStyle(color: Colors.white70),
                        ),
                      )
                    : ListView.builder(
                        padding: const EdgeInsets.all(14),
                        itemCount: _messages.length,
                        itemBuilder: (context, index) {
                          final msg = _messages[index];
                          final isMine = (viewerId != null && msg['senderId'] == viewerId) ||
                              msg['isMine'] == true ||
                              msg['senderName'] == widget.displayName;
                          final text = (msg['text'] ?? msg['content'] ?? '').toString();
                          return Align(
                            alignment: isMine
                                ? AlignmentDirectional.centerEnd
                                : AlignmentDirectional.centerStart,
                            child: Container(
                              margin: const EdgeInsets.only(bottom: 8),
                              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                              decoration: BoxDecoration(
                                color: isMine
                                    ? const Color(0xFF14B8A6).withValues(alpha: 0.85)
                                    : Colors.white.withValues(alpha: 0.14),
                                borderRadius: BorderRadius.circular(14),
                              ),
                              child: Text(
                                text,
                                style: const TextStyle(color: Colors.white),
                              ),
                            ),
                          );
                        },
                      ),
          ),
          if (canSend)
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 4, 12, 86),
              child: !_isSignedIn
                  ? _HalaaGlassCard(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                      child: Row(
                        children: <Widget>[
                          const Expanded(
                            child: Text(
                              'سجّل الدخول لإرسال رسالة',
                              style: TextStyle(color: Colors.white70),
                            ),
                          ),
                          TextButton.icon(
                            onPressed: _promptSignIn,
                            icon: const Icon(Icons.login_rounded),
                            label: const Text('دخول'),
                          ),
                        ],
                      ),
                    )
                  : _HalaaGlassCard(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                      child: Row(
                        children: <Widget>[
                          Expanded(
                            child: TextField(
                              controller: _messageCtrl,
                              style: const TextStyle(color: Colors.white),
                              decoration: InputDecoration(
                                hintText: 'اكتب رسالتك...',
                                hintStyle: TextStyle(color: Colors.white.withValues(alpha: 0.6)),
                                border: InputBorder.none,
                              ),
                              onSubmitted: (_) => _sendMessage(),
                            ),
                          ),
                          IconButton(
                            onPressed: _sending ? null : _sendMessage,
                            icon: _sending
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Color(0xFF14B8A6),
                                    ),
                                  )
                                : const Icon(Icons.send_rounded, color: Color(0xFF14B8A6)),
                          ),
                        ],
                      ),
                    ),
            ),
        ],
      );
    }

    return RefreshIndicator(
      color: const Color(0xFF14B8A6),
      onRefresh: _fetchChats,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 90),
        children: <Widget>[
          if (_loadingChats)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 48),
              child: Center(
                child: CircularProgressIndicator(color: Color(0xFF14B8A6)),
              ),
            )
          else if (_error != null)
            _HalaaGlassCard(
              child: Column(
                children: <Widget>[
                  const Icon(Icons.chat_bubble_outline, color: Color(0xFFF5BD20), size: 36),
                  const SizedBox(height: 8),
                  Text(_error!, style: const TextStyle(color: Colors.white)),
                  const SizedBox(height: 10),
                  OutlinedButton(
                    onPressed: _fetchChats,
                    style: OutlinedButton.styleFrom(
                      foregroundColor: const Color(0xFF14B8A6),
                      side: const BorderSide(color: Color(0xFF14B8A6)),
                    ),
                    child: const Text('إعادة المحاولة'),
                  ),
                ],
              ),
            )
          else if (_chats.isEmpty)
            const _HalaaGlassCard(
              child: Padding(
                padding: EdgeInsets.symmetric(vertical: 28),
                child: Column(
                  children: <Widget>[
                    Icon(Icons.forum_outlined, color: Color(0xFF14B8A6), size: 36),
                    SizedBox(height: 8),
                    Text(
                      'لا توجد محادثات حالياً',
                      style: TextStyle(color: Colors.white70),
                    ),
                  ],
                ),
              ),
            )
          else
            ..._chats.map((chat) {
              final title = (chat['peerName'] ?? chat['title'] ?? 'محادثة').toString();
              final lastMsg = (chat['lastMessage'] ?? chat['preview'] ?? '').toString();
              return Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: InkWell(
                  onTap: () => _openChat(chat),
                  borderRadius: BorderRadius.circular(18),
                  child: _HalaaGlassCard(
                    child: Row(
                      children: <Widget>[
                        CircleAvatar(
                          backgroundColor: const Color(0xFF0F7682),
                          child: Text(
                            title.isNotEmpty ? title.characters.first : 'م',
                            style: const TextStyle(color: Colors.white),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                title,
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              if (lastMsg.isNotEmpty)
                                Text(
                                  lastMsg,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: Colors.white.withValues(alpha: 0.7),
                                    fontSize: 12,
                                  ),
                                ),
                            ],
                          ),
                        ),
                        const Icon(Icons.chevron_right_rounded, color: Colors.white54),
                      ],
                    ),
                  ),
                ),
              );
            }),
        ],
      ),
    );
  }
}
