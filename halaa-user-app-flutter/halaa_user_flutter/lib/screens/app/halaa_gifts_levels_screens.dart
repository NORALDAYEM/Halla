import 'dart:convert';
import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import '../../core/ui_registry/halaa_ui_registry.dart';
import '../../modules/gifts/gifts_module.dart';

class _GlassPanel extends StatelessWidget {
  const _GlassPanel({
    required this.child,
    this.padding = const EdgeInsets.all(14),
    this.borderRadius = 18,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final double borderRadius;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(borderRadius),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 14, sigmaY: 14),
        child: Container(
          padding: padding,
          decoration: BoxDecoration(
            color: Colors.white.withOpacity(0.10),
            borderRadius: BorderRadius.circular(borderRadius),
            border: Border.all(
              color: Colors.white.withOpacity(0.18),
              width: 1,
            ),
          ),
          child: child,
        ),
      ),
    );
  }
}

class HalaaGiftsWalletScreen extends StatefulWidget {
  const HalaaGiftsWalletScreen({super.key, this.registry});

  final HalaaUiRegistry? registry;

  @override
  State<HalaaGiftsWalletScreen> createState() => _HalaaGiftsWalletScreenState();
}

class _HalaaGiftsWalletScreenState extends State<HalaaGiftsWalletScreen> {
  final TextEditingController _recipientCtrl = TextEditingController();
  final TextEditingController _amountCtrl = TextEditingController();
  final TextEditingController _reasonCtrl = TextEditingController();

  bool _loading = true;
  bool _submitting = false;
  String? _error;
  List<GiftCatalogItem> _catalog = <GiftCatalogItem>[];
  List<Map<String, dynamic>> _transactions = <Map<String, dynamic>>[];

  HalaaUiRegistry get _registry => widget.registry ?? HalaaUiRegistry.instance;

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
    _loadAll();
  }

  @override
  void dispose() {
    _recipientCtrl.dispose();
    _amountCtrl.dispose();
    _reasonCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      await Future.wait(<Future<void>>[
        _fetchBalance(),
        _fetchCatalog(),
        _fetchTransactions(),
      ]);
      if (mounted) setState(() => _loading = false);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  Future<void> _fetchBalance() async {
    final uri = Uri.parse('${_registry.serverUrl}/api/v1/wallet/balance');
    final res = await http.get(uri, headers: _headers()).timeout(const Duration(seconds: 12));
    if (res.statusCode >= 200 && res.statusCode < 300) {
      final decoded = jsonDecode(res.body);
      final data = (decoded is Map && decoded['data'] is Map)
          ? Map<String, dynamic>.from(decoded['data'] as Map)
          : (decoded is Map ? Map<String, dynamic>.from(decoded) : <String, dynamic>{});
      final gold = int.tryParse((data['gold'] ?? data['balance'] ?? data['coins'] ?? 0).toString()) ?? 0;
      final diamond = int.tryParse((data['diamond'] ?? data['diamonds'] ?? 0).toString()) ?? 0;
      _registry.updateWalletBalance(gold: gold, diamond: diamond);
    }
  }

  Future<void> _fetchCatalog() async {
    final uri = Uri.parse('${_registry.serverUrl}/api/v1/gifts/catalog');
    final res = await http.get(uri, headers: _headers()).timeout(const Duration(seconds: 12));
    if (res.statusCode >= 200 && res.statusCode < 300) {
      final decoded = jsonDecode(res.body);
      final list = (decoded is List)
          ? decoded
          : (decoded is Map
              ? (decoded['gifts'] ?? decoded['catalog'] ?? decoded['data'] ?? <dynamic>[])
              : <dynamic>[]);
      _catalog = list.whereType<Map>().map((raw) {
        final m = Map<String, dynamic>.from(raw);
        return GiftCatalogItem(
          giftId: (m['id'] ?? m['_id'] ?? '').toString(),
          name: (m['name'] ?? m['title'] ?? 'هدية').toString(),
          price: int.tryParse((m['priceGold'] ?? m['price'] ?? m['cost'] ?? 0).toString()) ?? 0,
        );
      }).toList();
    }
  }

  Future<void> _fetchTransactions() async {
    final uri = Uri.parse('${_registry.serverUrl}/api/v1/wallet/transactions');
    final res = await http.get(uri, headers: _headers()).timeout(const Duration(seconds: 12));
    if (res.statusCode >= 200 && res.statusCode < 300) {
      final decoded = jsonDecode(res.body);
      final list = (decoded is List)
          ? decoded
          : (decoded is Map
              ? (decoded['transactions'] ?? decoded['data'] ?? decoded['items'] ?? <dynamic>[])
              : <dynamic>[]);
      _transactions = list
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
    }
  }

  Future<void> _sendGift(GiftCatalogItem gift) async {
    if (_submitting) return;
    final receiverCtrl = TextEditingController();
    final receiverId = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF071B21),
        title: Text('إرسال ${gift.name}', style: const TextStyle(color: Colors.white)),
        content: TextField(
          controller: receiverCtrl,
          style: const TextStyle(color: Colors.white),
          decoration: const InputDecoration(
            hintText: 'معرّف المستلم (User ID)',
            hintStyle: TextStyle(color: Colors.white54),
          ),
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('إلغاء'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF14B8A6)),
            onPressed: () => Navigator.pop(ctx, receiverCtrl.text.trim()),
            child: const Text('إرسال'),
          ),
        ],
      ),
    );
    receiverCtrl.dispose();

    if (receiverId == null || receiverId.isEmpty) return;

    setState(() => _submitting = true);
    try {
      final uri = Uri.parse('${_registry.serverUrl}/api/v1/gifts/send');
      final res = await http
          .post(
            uri,
            headers: _headers(),
            body: jsonEncode(<String, dynamic>{
              'giftId': gift.giftId,
              'receiverId': receiverId,
              'toUserId': receiverId,
              'quantity': 1,
            }),
          )
          .timeout(const Duration(seconds: 12));

      if (res.statusCode >= 200 && res.statusCode < 300) {
        await Future.wait(<Future<void>>[
          _registry.refreshUserProgress(),
          _fetchBalance(),
          _fetchTransactions(),
        ]);
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('تم إرسال ${gift.name} بنجاح')),
        );
      } else {
        throw Exception('فشل إرسال الهدية (${res.statusCode})');
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _transferGold() async {
    final toUserId = _recipientCtrl.text.trim();
    final amount = int.tryParse(_amountCtrl.text.trim()) ?? 0;
    if (toUserId.isEmpty || amount <= 0 || _submitting) return;

    setState(() => _submitting = true);
    try {
      final uri = Uri.parse('${_registry.serverUrl}/api/v1/wallet/transfer');
      final res = await http
          .post(
            uri,
            headers: _headers(),
            body: jsonEncode(<String, dynamic>{
              'toUserId': toUserId,
              'amount': amount,
              if (_reasonCtrl.text.trim().isNotEmpty) 'reason': _reasonCtrl.text.trim(),
            }),
          )
          .timeout(const Duration(seconds: 12));

      if (res.statusCode >= 200 && res.statusCode < 300) {
        _recipientCtrl.clear();
        _amountCtrl.clear();
        _reasonCtrl.clear();
        await Future.wait(<Future<void>>[
          _registry.refreshUserProgress(),
          _fetchBalance(),
          _fetchTransactions(),
        ]);
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('تم التحويل بنجاح وتحديث الرصيد')),
        );
      } else {
        throw Exception('تعذر إتمام التحويل (${res.statusCode})');
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final showWallet = _registry.isFeatureEnabled('wallet');
    final showGifts = _registry.isFeatureEnabled('gifts_store');
    final canTransfer = _registry.canShowButton('transfer_gold');

    return Scaffold(
      backgroundColor: const Color(0xFF071B21),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0F7682),
        foregroundColor: Colors.white,
        title: const Text('الهدايا والمحفظة'),
        actions: <Widget>[
          IconButton(
            icon: const Icon(Icons.refresh_rounded),
            onPressed: _loadAll,
          ),
        ],
      ),
      body: AnimatedBuilder(
        animation: _registry,
        builder: (context, _) {
          if (_loading) {
            return const Center(
              child: CircularProgressIndicator(color: Color(0xFF14B8A6)),
            );
          }
          if (_error != null) {
            return Center(
              child: _GlassPanel(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Text(_error!, style: const TextStyle(color: Colors.white)),
                    const SizedBox(height: 10),
                    ElevatedButton(
                      onPressed: _loadAll,
                      child: const Text('إعادة المحاولة'),
                    ),
                  ],
                ),
              ),
            );
          }

          return RefreshIndicator(
            color: const Color(0xFF14B8A6),
            onRefresh: _loadAll,
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: <Widget>[
                if (showWallet)
                  _GlassPanel(
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceAround,
                      children: <Widget>[
                        Column(
                          children: <Widget>[
                            const Text('الذهب', style: TextStyle(color: Colors.white70)),
                            const SizedBox(height: 4),
                            Text(
                              '${_registry.walletBalance.gold}',
                              style: const TextStyle(
                                color: Color(0xFFF5BD20),
                                fontSize: 22,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ],
                        ),
                        Container(width: 1, height: 36, color: Colors.white24),
                        Column(
                          children: <Widget>[
                            const Text('الألماس', style: TextStyle(color: Colors.white70)),
                            const SizedBox(height: 4),
                            Text(
                              '${_registry.walletBalance.diamond}',
                              style: const TextStyle(
                                color: Color(0xFF14B8A6),
                                fontSize: 22,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                if (showWallet && canTransfer) ...<Widget>[
                  const SizedBox(height: 14),
                  _GlassPanel(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        const Text(
                          'تحويل ذهب',
                          style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                        ),
                        const SizedBox(height: 8),
                        TextField(
                          controller: _recipientCtrl,
                          style: const TextStyle(color: Colors.white),
                          decoration: const InputDecoration(
                            hintText: 'معرّف المستلم',
                            hintStyle: TextStyle(color: Colors.white54),
                          ),
                        ),
                        TextField(
                          controller: _amountCtrl,
                          keyboardType: TextInputType.number,
                          style: const TextStyle(color: Colors.white),
                          decoration: const InputDecoration(
                            hintText: 'الكمية',
                            hintStyle: TextStyle(color: Colors.white54),
                          ),
                        ),
                        TextField(
                          controller: _reasonCtrl,
                          style: const TextStyle(color: Colors.white),
                          decoration: const InputDecoration(
                            hintText: 'السبب (اختياري)',
                            hintStyle: TextStyle(color: Colors.white54),
                          ),
                        ),
                        const SizedBox(height: 10),
                        ElevatedButton(
                          onPressed: _submitting ? null : _transferGold,
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF14B8A6),
                            foregroundColor: Colors.white,
                          ),
                          child: const Text('تحويل الآن'),
                        ),
                      ],
                    ),
                  ),
                ],
                if (showGifts) ...<Widget>[
                  const SizedBox(height: 16),
                  const Text(
                    'متجر الهدايا',
                    style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 8),
                  if (_catalog.isEmpty)
                    const _GlassPanel(
                      child: Text('لا توجد هدايا متاحة حالياً', style: TextStyle(color: Colors.white70)),
                    )
                  else
                    GridView.builder(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      itemCount: _catalog.length,
                      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: 2,
                        mainAxisSpacing: 10,
                        crossAxisSpacing: 10,
                        childAspectRatio: 1.25,
                      ),
                      itemBuilder: (context, index) {
                        final gift = _catalog[index];
                        return _GlassPanel(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: <Widget>[
                              const Icon(Icons.card_giftcard_rounded, color: Color(0xFFF5BD20), size: 28),
                              const SizedBox(height: 6),
                              Text(
                                gift.name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                              ),
                              Text(
                                '${gift.price} ذهب',
                                style: const TextStyle(color: Color(0xFF14B8A6), fontSize: 12),
                              ),
                              const SizedBox(height: 6),
                              SizedBox(
                                height: 28,
                                child: ElevatedButton(
                                  onPressed: _submitting ? null : () => _sendGift(gift),
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: const Color(0xFF14B8A6),
                                    foregroundColor: Colors.white,
                                    padding: const EdgeInsets.symmetric(horizontal: 12),
                                  ),
                                  child: const Text('إرسال', style: TextStyle(fontSize: 12)),
                                ),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
                ],
                if (showWallet) ...<Widget>[
                  const SizedBox(height: 16),
                  const Text(
                    'سجل المعاملات',
                    style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 8),
                  if (_transactions.isEmpty)
                    const _GlassPanel(
                      child: Text('لا توجد معاملات مسجلة', style: TextStyle(color: Colors.white70)),
                    )
                  else
                    ..._transactions.map((tx) {
                      final title = (tx['type'] ?? tx['description'] ?? 'معاملة').toString();
                      final amount = (tx['amount'] ?? 0).toString();
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: _GlassPanel(
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: <Widget>[
                              Expanded(
                                child: Text(title, style: const TextStyle(color: Colors.white)),
                              ),
                              Text(
                                amount,
                                style: const TextStyle(
                                  color: Color(0xFFF5BD20),
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    }),
                ],
              ],
            ),
          );
        },
      ),
    );
  }
}

class HalaaLevelsBadgesScreen extends StatefulWidget {
  const HalaaLevelsBadgesScreen({super.key, this.registry});

  final HalaaUiRegistry? registry;

  @override
  State<HalaaLevelsBadgesScreen> createState() => _HalaaLevelsBadgesScreenState();
}

class _HalaaLevelsBadgesScreenState extends State<HalaaLevelsBadgesScreen> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _leaderboard = <Map<String, dynamic>>[];

  HalaaUiRegistry get _registry => widget.registry ?? HalaaUiRegistry.instance;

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
    _loadData();
  }

  Future<void> _loadData() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      await Future.wait(<Future<void>>[
        _fetchProgress(),
        _fetchLeaderboard(),
        _fetchMyBadges(),
      ]);
      if (mounted) setState(() => _loading = false);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  Future<void> _fetchProgress() async {
    final uri = Uri.parse('${_registry.serverUrl}/api/v1/levels/progress');
    await http.get(uri, headers: _headers()).timeout(const Duration(seconds: 12));
    await _registry.refreshLevelState();
  }

  Future<void> _fetchLeaderboard() async {
    final uri = Uri.parse('${_registry.serverUrl}/api/v1/levels/leaderboard');
    final res = await http.get(uri, headers: _headers()).timeout(const Duration(seconds: 12));
    if (res.statusCode >= 200 && res.statusCode < 300) {
      final decoded = jsonDecode(res.body);
      final list = (decoded is List)
          ? decoded
          : (decoded is Map
              ? (decoded['leaderboard'] ?? decoded['data'] ?? decoded['items'] ?? <dynamic>[])
              : <dynamic>[]);
      _leaderboard = list
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
    }
  }

  Future<void> _fetchMyBadges() async {
    final uri = Uri.parse('${_registry.serverUrl}/api/v1/badges/my');
    await http.get(uri, headers: _headers()).timeout(const Duration(seconds: 12));
    await _registry.refreshBadges();
  }

  @override
  Widget build(BuildContext context) {
    final showLevels = _registry.isFeatureEnabled('levels_vip');
    final showBadges = _registry.isFeatureEnabled('badges');

    return Scaffold(
      backgroundColor: const Color(0xFF071B21),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0F7682),
        foregroundColor: Colors.white,
        title: const Text('المستويات والشارات'),
        actions: <Widget>[
          IconButton(
            icon: const Icon(Icons.refresh_rounded),
            onPressed: _loadData,
          ),
        ],
      ),
      body: AnimatedBuilder(
        animation: _registry,
        builder: (context, _) {
          if (_loading) {
            return const Center(
              child: CircularProgressIndicator(color: Color(0xFF14B8A6)),
            );
          }
          if (_error != null) {
            return Center(
              child: _GlassPanel(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Text(_error!, style: const TextStyle(color: Colors.white)),
                    const SizedBox(height: 10),
                    ElevatedButton(
                      onPressed: _loadData,
                      child: const Text('إعادة المحاولة'),
                    ),
                  ],
                ),
              ),
            );
          }

          return RefreshIndicator(
            color: const Color(0xFF14B8A6),
            onRefresh: _loadData,
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: <Widget>[
                if (showLevels)
                  _GlassPanel(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: <Widget>[
                            Text(
                              'المستوى ${_registry.levelState.level}',
                              style: const TextStyle(
                                color: Color(0xFFF5BD20),
                                fontSize: 20,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                              decoration: BoxDecoration(
                                color: const Color(0xFF14B8A6).withOpacity(0.25),
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Text(
                                'VIP ${_registry.levelState.vipTier}',
                                style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Text(
                          'نقاط الخبرة: ${_registry.levelState.xp} XP',
                          style: const TextStyle(color: Colors.white70),
                        ),
                      ],
                    ),
                  ),
                if (showBadges) ...<Widget>[
                  const SizedBox(height: 16),
                  const Text(
                    'شاراتي',
                    style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 8),
                  if (_registry.badges.isEmpty)
                    const _GlassPanel(
                      child: Text('لا توجد شارات مكتسبة بعد', style: TextStyle(color: Colors.white70)),
                    )
                  else
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: _registry.badges.map((b) {
                        final name = (b['name'] ?? b['title'] ?? 'شارة').toString();
                        return Chip(
                          backgroundColor: const Color(0xFF0F7682),
                          label: Text(name, style: const TextStyle(color: Colors.white)),
                          avatar: const Icon(Icons.verified_rounded, color: Color(0xFFF5BD20), size: 18),
                        );
                      }).toList(),
                    ),
                ],
                if (showLevels) ...<Widget>[
                  const SizedBox(height: 16),
                  const Text(
                    'قائمة المتصدرين',
                    style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 8),
                  if (_leaderboard.isEmpty)
                    const _GlassPanel(
                      child: Text('لا توجد بيانات متصدرين حالياً', style: TextStyle(color: Colors.white70)),
                    )
                  else
                    ..._leaderboard.asMap().entries.map((entry) {
                      final rank = entry.key + 1;
                      final item = entry.value;
                      final name = (item['displayName'] ?? item['name'] ?? 'عضو').toString();
                      final level = (item['level'] ?? 1).toString();
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: _GlassPanel(
                          child: Row(
                            children: <Widget>[
                              Text(
                                '#$rank',
                                style: const TextStyle(
                                  color: Color(0xFFF5BD20),
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Text(name, style: const TextStyle(color: Colors.white)),
                              ),
                              Text(
                                'Lv.$level',
                                style: const TextStyle(color: Color(0xFF14B8A6), fontWeight: FontWeight.bold),
                              ),
                            ],
                          ),
                        ),
                      );
                    }),
                ],
              ],
            ),
          );
        },
      ),
    );
  }
}
