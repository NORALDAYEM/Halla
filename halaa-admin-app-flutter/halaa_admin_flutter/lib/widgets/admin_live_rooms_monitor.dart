import 'dart:async';
import 'dart:convert';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class _LiveRoomUser {
  final String id;
  final String name;
  final String ip;
  final bool onMic;

  const _LiveRoomUser({
    required this.id,
    required this.name,
    this.ip = '',
    this.onMic = false,
  });

  factory _LiveRoomUser.fromJson(dynamic raw, int index) {
    if (raw is Map) {
      final m = Map<String, dynamic>.from(raw);
      final id = (m['id'] ?? m['userId'] ?? m['uid'] ?? m['identity'] ?? 'u_${index + 1}').toString();
      final name = (m['name'] ?? m['username'] ?? m['displayName'] ?? id).toString();
      final ip = (m['ip'] ?? m['userIp'] ?? m['address'] ?? '').toString();
      final onMic = m['onMic'] == true || m['isOnMic'] == true || m['mic'] == true || m['seat'] != null;
      return _LiveRoomUser(id: id, name: name, ip: ip, onMic: onMic);
    }
    final s = raw.toString();
    return _LiveRoomUser(id: s, name: s);
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'ip': ip,
        'onMic': onMic,
      };
}

class _RoomLevelTier {
  final int level;
  final String title;
  final int seats;
  final int requiredPoints;
  final List<String> perks;

  const _RoomLevelTier({
    required this.level,
    required this.title,
    required this.seats,
    required this.requiredPoints,
    required this.perks,
  });
}

class _LiveRoomRecord {
  final String roomId;
  String name;
  String status;
  String ownerName;
  String ownerId;
  String ownerIp;
  int onlineCount;
  int onMicCount;
  int level;
  int points;
  int maxSeats;
  List<String> perks;
  List<_LiveRoomUser> users;
  DateTime lastSeen;

  _LiveRoomRecord({
    required this.roomId,
    required this.name,
    required this.status,
    required this.ownerName,
    required this.ownerId,
    required this.ownerIp,
    required this.onlineCount,
    required this.onMicCount,
    required this.level,
    required this.points,
    required this.maxSeats,
    required this.perks,
    required this.users,
    required this.lastSeen,
  });

  factory _LiveRoomRecord.fromJson(Map<String, dynamic> json) {
    final rawUsers = json['users'];
    final parsedUsers = <_LiveRoomUser>[];
    if (rawUsers is List) {
      for (var i = 0; i < rawUsers.length; i++) {
        parsedUsers.add(_LiveRoomUser.fromJson(rawUsers[i], i));
      }
    }
    final rawPerks = json['perks'];
    final parsedPerks = rawPerks is List ? rawPerks.map((e) => e.toString()).toList() : <String>[];
    final lvl = (json['level'] as num?)?.toInt() ?? 1;
    return _LiveRoomRecord(
      roomId: (json['roomId'] ?? '').toString(),
      name: (json['name'] ?? json['roomId'] ?? 'غرفة').toString(),
      status: (json['status'] ?? 'غير نشطة').toString(),
      ownerName: (json['ownerName'] ?? 'غير محدد').toString(),
      ownerId: (json['ownerId'] ?? '-').toString(),
      ownerIp: (json['ownerIp'] ?? '').toString(),
      onlineCount: (json['onlineCount'] as num?)?.toInt() ?? 0,
      onMicCount: (json['onMicCount'] as num?)?.toInt() ?? 0,
      level: lvl < 1 ? 1 : lvl,
      points: (json['points'] as num?)?.toInt() ?? 0,
      maxSeats: (json['maxSeats'] as num?)?.toInt() ?? 9,
      perks: parsedPerks,
      users: parsedUsers,
      lastSeen: DateTime.tryParse((json['lastSeen'] ?? '').toString()) ?? DateTime.now(),
    );
  }

  Map<String, dynamic> toJson() => {
        'roomId': roomId,
        'name': name,
        'status': status,
        'ownerName': ownerName,
        'ownerId': ownerId,
        'ownerIp': ownerIp,
        'onlineCount': onlineCount,
        'onMicCount': onMicCount,
        'level': level,
        'points': points,
        'maxSeats': maxSeats,
        'perks': perks,
        'users': users.map((u) => u.toJson()).toList(),
        'lastSeen': lastSeen.toIso8601String(),
      };
}

class AdminLiveRoomsMonitor extends StatefulWidget {
  final String serverEndpoint;

  const AdminLiveRoomsMonitor({super.key, required this.serverEndpoint});

  @override
  State<AdminLiveRoomsMonitor> createState() => _AdminLiveRoomsMonitorState();
}

class _AdminLiveRoomsMonitorState extends State<AdminLiveRoomsMonitor> {
  static const String _prefsKey = 'halaa_admin_rooms_levels_v1';

  static const List<_RoomLevelTier> _levelPath = [
    _RoomLevelTier(level: 1, title: 'غرفة ناشئة', seats: 9, requiredPoints: 0, perks: ['دردشة صوتية أساسية']),
    _RoomLevelTier(level: 2, title: 'غرفة متقدمة', seats: 10, requiredPoints: 500, perks: ['10 مقاعد مايك', 'شارة غرفة']),
    _RoomLevelTier(level: 3, title: 'غرفة نشطة', seats: 12, requiredPoints: 1500, perks: ['12 مقعد مايك', 'مؤثرات دخول']),
    _RoomLevelTier(level: 4, title: 'غرفة مميزة', seats: 15, requiredPoints: 3500, perks: ['15 مقعد مايك', 'أولوية الظهور']),
    _RoomLevelTier(level: 5, title: 'غرفة ملكية', seats: 18, requiredPoints: 7000, perks: ['18 مقعد مايك', 'إطار ملكي + تثبيت']),
    _RoomLevelTier(level: 6, title: 'غرفة أسطورية', seats: 20, requiredPoints: 12000, perks: ['20 مقعد مايك', 'جميع المزايا الحصرية']),
  ];

  final TextEditingController _searchCtrl = TextEditingController();
  final Map<String, _LiveRoomRecord> _rooms = {};
  Timer? _pollTimer;
  bool _loading = true;
  bool _refreshing = false;
  String? _error;
  DateTime? _lastSync;

  @override
  void initState() {
    super.initState();
    _initMonitor();
  }

  @override
  void didUpdateWidget(covariant AdminLiveRoomsMonitor oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.serverEndpoint != widget.serverEndpoint) {
      _fetchPresence();
    }
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _initMonitor() async {
    await _loadSavedRooms();
    await _fetchPresence();
    _pollTimer = Timer.periodic(const Duration(seconds: 15), (_) => _fetchPresence());
  }

  Future<void> _loadSavedRooms() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_prefsKey);
      if (raw != null && raw.isNotEmpty) {
        final decoded = jsonDecode(raw);
        if (decoded is Map) {
          decoded.forEach((key, value) {
            if (value is Map) {
              final rec = _LiveRoomRecord.fromJson(Map<String, dynamic>.from(value));
              if (rec.roomId.isNotEmpty) {
                _rooms[rec.roomId] = rec;
              }
            }
          });
        }
      }
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _saveRooms() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final map = <String, dynamic>{};
      _rooms.forEach((k, v) => map[k] = v.toJson());
      await prefs.setString(_prefsKey, jsonEncode(map));
    } catch (_) {}
  }

  Uri _buildPresenceUri() {
    var base = widget.serverEndpoint.trim();
    if (base.endsWith('/')) base = base.substring(0, base.length - 1);
    return Uri.parse('$base/api/presence');
  }

  _RoomLevelTier _tierForLevel(int level) {
    for (final t in _levelPath.reversed) {
      if (level >= t.level) return t;
    }
    return _levelPath.first;
  }

  int _levelForPoints(int points) {
    var lvl = 1;
    for (final t in _levelPath) {
      if (points >= t.requiredPoints) lvl = t.level;
    }
    return lvl;
  }

  Future<void> _fetchPresence() async {
    if (widget.serverEndpoint.trim().isEmpty) {
      if (mounted) {
        setState(() {
          _loading = false;
          _error = 'لم يتم تحديد رابط الخادم';
        });
      }
      return;
    }
    if (mounted) setState(() => _refreshing = true);
    try {
      final res = await http.get(_buildPresenceUri()).timeout(const Duration(seconds: 10));
      if (res.statusCode >= 200 && res.statusCode < 300) {
        final body = jsonDecode(res.body);
        _mergePresencePayload(body);
        await _saveRooms();
        if (mounted) {
          setState(() {
            _error = null;
            _lastSync = DateTime.now();
            _loading = false;
            _refreshing = false;
          });
        }
      } else {
        if (mounted) {
          setState(() {
            _error = 'فشل التحديث (${res.statusCode})';
            _loading = false;
            _refreshing = false;
          });
        }
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = 'تعذر الاتصال بالخادم';
          _loading = false;
          _refreshing = false;
        });
      }
    }
  }

  void _mergePresencePayload(dynamic payload) {
    final seenIds = <String>{};
    final now = DateTime.now();

    void upsertRoom(String id, dynamic val) {
      if (id.isEmpty) return;
      seenIds.add(id);
      final existing = _rooms[id];
      if (val is num) {
        final count = val.toInt();
        if (existing != null) {
          existing.onlineCount = count;
          existing.status = count > 0 ? 'مباشر الآن' : 'هادئة';
          existing.lastSeen = now;
        } else {
          final tier = _tierForLevel(1);
          _rooms[id] = _LiveRoomRecord(
            roomId: id,
            name: 'غرفة $id',
            status: count > 0 ? 'مباشر الآن' : 'هادئة',
            ownerName: 'مالك الغرفة',
            ownerId: id,
            ownerIp: '',
            onlineCount: count,
            onMicCount: 0,
            level: 1,
            points: 0,
            maxSeats: tier.seats,
            perks: List<String>.from(tier.perks),
            users: [],
            lastSeen: now,
          );
        }
      } else if (val is Map) {
        final m = Map<String, dynamic>.from(val);
        final rawUsers = m['users'] ?? m['participants'] ?? m['members'] ?? m['onlineUsers'];
        final users = <_LiveRoomUser>[];
        if (rawUsers is List) {
          for (var i = 0; i < rawUsers.length; i++) {
            users.add(_LiveRoomUser.fromJson(rawUsers[i], i));
          }
        }
        final online = (m['onlineCount'] ?? m['numParticipants'] ?? m['count'] ?? users.length) as num?;
        final micFromUsers = users.where((u) => u.onMic).length;
        final onMic = (m['onMicCount'] ?? m['onMic'] ?? m['micUsers'] ?? micFromUsers) as num?;
        final count = online?.toInt() ?? 0;
        final micCount = onMic?.toInt() ?? micFromUsers;
        final name = (m['name'] ?? m['roomName'] ?? m['title'] ?? existing?.name ?? 'غرفة $id').toString();
        final ownerName = (m['ownerName'] ?? m['owner'] ?? m['hostName'] ?? existing?.ownerName ?? 'غير محدد').toString();
        final ownerId = (m['ownerId'] ?? m['hostId'] ?? existing?.ownerId ?? '-').toString();
        final ownerIp = (m['ownerIp'] ?? m['hostIp'] ?? existing?.ownerIp ?? '').toString();
        final status = (m['status'] ?? (count > 0 ? 'مباشر الآن' : 'هادئة')).toString();

        if (existing != null) {
          existing.name = name;
          existing.status = status;
          existing.ownerName = ownerName;
          existing.ownerId = ownerId;
          if (ownerIp.isNotEmpty) existing.ownerIp = ownerIp;
          existing.onlineCount = count;
          existing.onMicCount = micCount;
          if (users.isNotEmpty || rawUsers is List) existing.users = users;
          existing.lastSeen = now;
        } else {
          final lvl = (m['level'] as num?)?.toInt() ?? 1;
          final pts = (m['points'] as num?)?.toInt() ?? 0;
          final tier = _tierForLevel(lvl);
          _rooms[id] = _LiveRoomRecord(
            roomId: id,
            name: name,
            status: status,
            ownerName: ownerName,
            ownerId: ownerId,
            ownerIp: ownerIp,
            onlineCount: count,
            onMicCount: micCount,
            level: lvl,
            points: pts,
            maxSeats: (m['maxSeats'] ?? m['micCount'] as num?)?.toInt() ?? tier.seats,
            perks: List<String>.from(tier.perks),
            users: users,
            lastSeen: now,
          );
        }
      }
    }

    if (payload is Map) {
      final root = Map<String, dynamic>.from(payload);
      final nested = root['rooms'] ?? root['presence'] ?? root['data'];
      if (nested is List) {
        for (final item in nested) {
          if (item is Map) {
            final id = (item['roomId'] ?? item['id'] ?? item['name'] ?? '').toString();
            upsertRoom(id, item);
          }
        }
      } else if (nested is Map) {
        nested.forEach((k, v) => upsertRoom(k.toString(), v));
      } else {
        root.forEach((k, v) {
          if (k != 'ok' && k != 'timestamp' && k != 'total') {
            upsertRoom(k.toString(), v);
          }
        });
      }
    } else if (payload is List) {
      for (final item in payload) {
        if (item is Map) {
          final id = (item['roomId'] ?? item['id'] ?? item['name'] ?? '').toString();
          upsertRoom(id, item);
        }
      }
    }

    for (final entry in _rooms.entries) {
      if (!seenIds.contains(entry.key)) {
        entry.value.onlineCount = 0;
        entry.value.onMicCount = 0;
        entry.value.users = [];
        entry.value.status = 'غير متصلة';
      }
    }
  }

  Future<void> _copyText(String text, String label) async {
    if (text.trim().isEmpty) return;
    await Clipboard.setData(ClipboardData(text: text.trim()));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('تم نسخ $label: $text'),
        backgroundColor: const Color(0xFF7C3AED),
        duration: const Duration(seconds: 2),
      ),
    );
  }

  Future<void> _upgradeRoomLevel(_LiveRoomRecord room) async {
    final nextLevel = room.level + 1;
    final nextTier = _tierForLevel(nextLevel);
    setState(() {
      room.level = nextLevel;
      if (room.points < nextTier.requiredPoints) {
        room.points = nextTier.requiredPoints;
      }
      room.maxSeats = nextTier.seats;
      for (final p in nextTier.perks) {
        if (!room.perks.contains(p)) room.perks.add(p);
      }
    });
    await _saveRooms();
  }

  Future<void> _addPoints(_LiveRoomRecord room, int delta) async {
    setState(() {
      room.points = (room.points + delta).clamp(0, 999999);
      final computed = _levelForPoints(room.points);
      if (computed > room.level) {
        room.level = computed;
        final tier = _tierForLevel(computed);
        room.maxSeats = tier.seats;
        for (final p in tier.perks) {
          if (!room.perks.contains(p)) room.perks.add(p);
        }
      }
    });
    await _saveRooms();
  }

  Future<void> _editPointsDialog(_LiveRoomRecord room) async {
    final ctrl = TextEditingController(text: '${room.points}');
    final seatsCtrl = TextEditingController(text: '${room.maxSeats}');
    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF1A1B2E),
        title: Text('تعديل نقاط ومقاعد: ${room.name}', style: const TextStyle(color: Colors.white, fontSize: 16)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: ctrl,
              keyboardType: TextInputType.number,
              style: const TextStyle(color: Colors.white),
              decoration: const InputDecoration(
                labelText: 'نقاط الغرفة',
                labelStyle: TextStyle(color: Colors.white70),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: seatsCtrl,
              keyboardType: TextInputType.number,
              style: const TextStyle(color: Colors.white),
              decoration: const InputDecoration(
                labelText: 'عدد مقاعد المايك',
                labelStyle: TextStyle(color: Colors.white70),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('إلغاء')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF7C3AED)),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('حفظ', style: TextStyle(color: Colors.white)),
          ),
        ],
      ),
    );
    if (saved == true) {
      final newPts = int.tryParse(ctrl.text.trim()) ?? room.points;
      final newSeats = int.tryParse(seatsCtrl.text.trim()) ?? room.maxSeats;
      setState(() {
        room.points = newPts.clamp(0, 999999);
        room.maxSeats = newSeats.clamp(1, 50);
        final computed = _levelForPoints(room.points);
        if (computed > room.level) {
          room.level = computed;
          final tier = _tierForLevel(computed);
          for (final p in tier.perks) {
            if (!room.perks.contains(p)) room.perks.add(p);
          }
        }
      });
      await _saveRooms();
    }
    ctrl.dispose();
    seatsCtrl.dispose();
  }

  List<_LiveRoomRecord> get _filteredRooms {
    final q = _searchCtrl.text.trim().toLowerCase();
    final list = _rooms.values.where((r) {
      if (q.isEmpty) return true;
      return r.name.toLowerCase().contains(q) ||
          r.roomId.toLowerCase().contains(q) ||
          r.ownerName.toLowerCase().contains(q) ||
          r.ownerId.toLowerCase().contains(q) ||
          r.ownerIp.toLowerCase().contains(q);
    }).toList();
    list.sort((a, b) {
      final onlineCmp = b.onlineCount.compareTo(a.onlineCount);
      if (onlineCmp != 0) return onlineCmp;
      return b.level.compareTo(a.level);
    });
    return list;
  }

  @override
  Widget build(BuildContext context) {
    final allRooms = _rooms.values.toList();
    final totalRooms = allRooms.length;
    final totalOnline = allRooms.fold<int>(0, (s, r) => s + r.onlineCount);
    final totalOnMic = allRooms.fold<int>(0, (s, r) => s + r.onMicCount);
    final highestLevel = allRooms.isEmpty ? 0 : allRooms.map((r) => r.level).reduce((a, b) => a > b ? a : b);
    final filtered = _filteredRooms;

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
          child: Wrap(
            spacing: 10,
            runSpacing: 10,
            children: [
              _statChip('إجمالي الغرف', '$totalRooms', Icons.meeting_room_rounded, const Color(0xFF7C3AED)),
              _statChip('إجمالي المتصلين', '$totalOnline', Icons.people_alt_rounded, const Color(0xFF22C55E)),
              _statChip('على المايك', '$totalOnMic', Icons.mic_rounded, const Color(0xFF3B82F6)),
              _statChip('أعلى مستوى', 'LV.$highestLevel', Icons.workspace_premium_rounded, const Color(0xFFD4AF37)),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _searchCtrl,
                  onChanged: (_) => setState(() {}),
                  style: const TextStyle(color: Colors.white),
                  decoration: InputDecoration(
                    hintText: 'بحث باسم الغرفة أو IP/ID الغرفة أو المالك...',
                    hintStyle: const TextStyle(color: Colors.white54, fontSize: 13),
                    prefixIcon: const Icon(Icons.search, color: Colors.white60),
                    suffixIcon: _searchCtrl.text.isNotEmpty
                        ? IconButton(
                            icon: const Icon(Icons.clear, color: Colors.white54),
                            onPressed: () {
                              _searchCtrl.clear();
                              setState(() {});
                            },
                          )
                        : null,
                    filled: true,
                    fillColor: const Color(0xFF16172B),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: BorderSide(color: Colors.white.withValues(alpha: 0.12)),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: BorderSide(color: Colors.white.withValues(alpha: 0.12)),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              ElevatedButton.icon(
                onPressed: _refreshing ? null : _fetchPresence,
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF7C3AED),
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
                icon: _refreshing
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                      )
                    : const Icon(Icons.refresh_rounded, color: Colors.white, size: 18),
                label: const Text('تحديث', style: TextStyle(color: Colors.white)),
              ),
            ],
          ),
        ),
        if (_error != null || _lastSync != null)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 2),
            child: Row(
              children: [
                if (_error != null)
                  Text(_error!, style: const TextStyle(color: Color(0xFFF87171), fontSize: 12)),
                const Spacer(),
                if (_lastSync != null)
                  Text(
                    'آخر مزامنة: ${_lastSync!.hour.toString().padLeft(2, '0')}:${_lastSync!.minute.toString().padLeft(2, '0')}:${_lastSync!.second.toString().padLeft(2, '0')}',
                    style: const TextStyle(color: Colors.white54, fontSize: 11),
                  ),
              ],
            ),
          ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator(color: Color(0xFF7C3AED)))
              : filtered.isEmpty
                  ? const Center(
                      child: Text(
                        'لا توجد غرف مطابقة حالياً',
                        style: TextStyle(color: Colors.white60, fontSize: 15),
                      ),
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 20),
                      itemCount: filtered.length,
                      itemBuilder: (_, idx) => _buildRoomCard(filtered[idx]),
                    ),
        ),
      ],
    );
  }

  Widget _statChip(String label, String value, IconData icon, Color accent) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: const Color(0xFF16172B),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: accent.withValues(alpha: 0.45)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, color: accent, size: 18),
          const SizedBox(width: 8),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: const TextStyle(color: Colors.white60, fontSize: 11)),
              Text(value, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 15)),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildRoomCard(_LiveRoomRecord room) {
    final isLive = room.onlineCount > 0;
    final nextTier = _tierForLevel(room.level + 1);
    final currentTier = _tierForLevel(room.level);
    final span = (nextTier.requiredPoints - currentTier.requiredPoints).clamp(1, 999999);
    final progress = room.level >= _levelPath.last.level
        ? 1.0
        : ((room.points - currentTier.requiredPoints) / span).clamp(0.0, 1.0);
    final ownerCopyValue = room.ownerIp.isNotEmpty ? room.ownerIp : room.ownerId;

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFF16172B),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: isLive ? const Color(0xFF22C55E).withValues(alpha: 0.45) : Colors.white.withValues(alpha: 0.1),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: const Color(0xFFD4AF37).withValues(alpha: 0.18),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: const Color(0xFFD4AF37).withValues(alpha: 0.6)),
                ),
                child: Text(
                  'LV.${room.level}',
                  style: const TextStyle(color: Color(0xFFD4AF37), fontWeight: FontWeight.bold, fontSize: 12),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  room.name,
                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 16),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: (isLive ? const Color(0xFF22C55E) : Colors.grey).withValues(alpha: 0.18),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Text(
                  room.status,
                  style: TextStyle(
                    color: isLive ? const Color(0xFF4ADE80) : Colors.white60,
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 10,
            runSpacing: 8,
            children: [
              _copyBadge(
                label: 'IP/ID الغرفة',
                value: room.roomId,
                onCopy: () => _copyText(room.roomId, 'IP/ID الغرفة'),
              ),
              _copyBadge(
                label: 'المالك: ${room.ownerName}',
                value: ownerCopyValue,
                onCopy: () => _copyText(ownerCopyValue, 'IP/ID المالك'),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              _miniMetric(Icons.people_outline, 'المتصلون: ${room.onlineCount}', const Color(0xFF22C55E)),
              const SizedBox(width: 14),
              _miniMetric(Icons.mic_none_rounded, 'على المايك: ${room.onMicCount}/${room.maxSeats}', const Color(0xFF3B82F6)),
              const SizedBox(width: 14),
              _miniMetric(Icons.stars_rounded, 'النقاط: ${room.points}', const Color(0xFFD4AF37)),
            ],
          ),
          const SizedBox(height: 10),
          ClipRRect(
            borderRadius: BorderRadius.circular(6),
            child: LinearProgressIndicator(
              value: progress,
              minHeight: 7,
              backgroundColor: Colors.white12,
              valueColor: const AlwaysStoppedAnimation<Color>(Color(0xFF7C3AED)),
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: [
              ElevatedButton.icon(
                onPressed: () => _upgradeRoomLevel(room),
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF7C3AED),
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                ),
                icon: const Icon(Icons.upgrade_rounded, size: 16, color: Colors.white),
                label: const Text('ترقية المستوى', style: TextStyle(color: Colors.white, fontSize: 12)),
              ),
              OutlinedButton.icon(
                onPressed: () => _addPoints(room, 500),
                style: OutlinedButton.styleFrom(
                  side: BorderSide(color: const Color(0xFFD4AF37).withValues(alpha: 0.6)),
                ),
                icon: const Icon(Icons.add, size: 15, color: Color(0xFFD4AF37)),
                label: const Text('+500 نقطة', style: TextStyle(color: Color(0xFFD4AF37), fontSize: 12)),
              ),
              OutlinedButton.icon(
                onPressed: () => _editPointsDialog(room),
                style: OutlinedButton.styleFrom(
                  side: BorderSide(color: Colors.white.withValues(alpha: 0.25)),
                ),
                icon: const Icon(Icons.tune_rounded, size: 15, color: Colors.white70),
                label: const Text('تعديل النقاط والمقاعد', style: TextStyle(color: Colors.white70, fontSize: 12)),
              ),
            ],
          ),
          if (room.perks.isNotEmpty) ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: room.perks
                  .map(
                    (p) => Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: const Color(0xFF7C3AED).withValues(alpha: 0.16),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(p, style: const TextStyle(color: Colors.white70, fontSize: 11)),
                    ),
                  )
                  .toList(),
            ),
          ],
          if (room.users.isNotEmpty) ...[
            const SizedBox(height: 10),
            const Text('المتصلون داخل الغرفة:', style: TextStyle(color: Colors.white70, fontSize: 12, fontWeight: FontWeight.w600)),
            const SizedBox(height: 6),
            ...room.users.map((u) {
              final copyVal = u.ip.isNotEmpty ? u.ip : u.id;
              return Container(
                margin: const EdgeInsets.only(bottom: 6),
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: const Color(0xFF1E2038),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  children: [
                    Icon(
                      u.onMic ? Icons.mic_rounded : Icons.person_outline_rounded,
                      size: 16,
                      color: u.onMic ? const Color(0xFF3B82F6) : Colors.white54,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        '${u.name}  ($copyVal)',
                        style: const TextStyle(color: Colors.white, fontSize: 12),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    IconButton(
                      tooltip: 'نسخ IP/ID المستخدم',
                      constraints: const BoxConstraints(),
                      padding: const EdgeInsets.all(4),
                      icon: const Icon(Icons.copy_rounded, size: 15, color: Color(0xFFD4AF37)),
                      onPressed: () => _copyText(copyVal, 'IP/ID المستخدم'),
                    ),
                  ],
                ),
              );
            }),
          ],
        ],
      ),
    );
  }

  Widget _copyBadge({required String label, required String value, required VoidCallback onCopy}) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: const Color(0xFF1E2038),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('$label: ', style: const TextStyle(color: Colors.white60, fontSize: 12)),
          Text(value, style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w600)),
          const SizedBox(width: 6),
          InkWell(
            onTap: onCopy,
            child: const Icon(Icons.copy_rounded, size: 14, color: Color(0xFFD4AF37)),
          ),
        ],
      ),
    );
  }

  Widget _miniMetric(IconData icon, String text, Color color) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 15, color: color),
        const SizedBox(width: 4),
        Text(text, style: const TextStyle(color: Colors.white70, fontSize: 12)),
      ],
    );
  }
}
