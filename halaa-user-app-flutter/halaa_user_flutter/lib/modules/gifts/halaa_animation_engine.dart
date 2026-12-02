import 'dart:async';
import 'dart:collection';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

enum HalaaAnimationPriority {
  low,
  normal,
  high,
  vip,
  entryVehicle,
}

enum HalaaAnimationCategory {
  gift,
  entryEffect,
  vehicle,
  comboBurst,
  frameAura,
}

class HalaaAnimationEvent {
  final String id;
  final String assetId;
  final String title;
  final String senderName;
  final String? receiverName;
  final HalaaAnimationCategory category;
  final HalaaAnimationPriority priority;
  final Duration duration;
  final String? assetUrl;
  final String? comboKey;
  final int comboCount;
  final bool isFullScreen;
  final bool hasAudioTrack;
  final Color accentColor;
  final IconData icon;
  final DateTime createdAt;

  HalaaAnimationEvent({
    required this.id,
    required this.assetId,
    required this.title,
    required this.senderName,
    this.receiverName,
    this.category = HalaaAnimationCategory.gift,
    this.priority = HalaaAnimationPriority.normal,
    this.duration = const Duration(milliseconds: 2800),
    this.assetUrl,
    this.comboKey,
    this.comboCount = 1,
    this.isFullScreen = false,
    this.hasAudioTrack = false,
    this.accentColor = const Color(0xFF00D4FF),
    this.icon = Icons.card_giftcard_rounded,
    DateTime? createdAt,
  }) : createdAt = createdAt ?? DateTime.now();

  String get effectiveComboKey =>
      comboKey ?? '${category.name}:$assetId:$senderName:${receiverName ?? ''}';

  HalaaAnimationEvent copyWith({
    int? comboCount,
    Duration? duration,
    HalaaAnimationPriority? priority,
    bool? isFullScreen,
  }) {
    return HalaaAnimationEvent(
      id: id,
      assetId: assetId,
      title: title,
      senderName: senderName,
      receiverName: receiverName,
      category: category,
      priority: priority ?? this.priority,
      duration: duration ?? this.duration,
      assetUrl: assetUrl,
      comboKey: comboKey,
      comboCount: comboCount ?? this.comboCount,
      isFullScreen: isFullScreen ?? this.isFullScreen,
      hasAudioTrack: hasAudioTrack,
      accentColor: accentColor,
      icon: icon,
      createdAt: createdAt,
    );
  }
}

class HalaaAnimationPreferences {
  final bool animationsEnabled;
  final bool soundEffectsEnabled;
  final bool lowEndDeviceMode;
  final int maxQueueLength;
  final int maxCacheEntries;
  final Duration comboWindow;

  const HalaaAnimationPreferences({
    this.animationsEnabled = true,
    this.soundEffectsEnabled = true,
    this.lowEndDeviceMode = false,
    this.maxQueueLength = 24,
    this.maxCacheEntries = 40,
    this.comboWindow = const Duration(seconds: 4),
  });

  int get effectiveQueueLimit => lowEndDeviceMode ? 8 : maxQueueLength;
  int get effectiveCacheLimit => lowEndDeviceMode ? 12 : maxCacheEntries;

  HalaaAnimationPreferences copyWith({
    bool? animationsEnabled,
    bool? soundEffectsEnabled,
    bool? lowEndDeviceMode,
    int? maxQueueLength,
    int? maxCacheEntries,
    Duration? comboWindow,
  }) {
    return HalaaAnimationPreferences(
      animationsEnabled: animationsEnabled ?? this.animationsEnabled,
      soundEffectsEnabled: soundEffectsEnabled ?? this.soundEffectsEnabled,
      lowEndDeviceMode: lowEndDeviceMode ?? this.lowEndDeviceMode,
      maxQueueLength: maxQueueLength ?? this.maxQueueLength,
      maxCacheEntries: maxCacheEntries ?? this.maxCacheEntries,
      comboWindow: comboWindow ?? this.comboWindow,
    );
  }
}

class HalaaAnimationCacheEntry {
  final String assetId;
  final String? assetUrl;
  final HalaaAnimationCategory category;
  final DateTime cachedAt;
  final int accessCount;

  const HalaaAnimationCacheEntry({
    required this.assetId,
    required this.assetUrl,
    required this.category,
    required this.cachedAt,
    this.accessCount = 1,
  });

  HalaaAnimationCacheEntry touched() {
    return HalaaAnimationCacheEntry(
      assetId: assetId,
      assetUrl: assetUrl,
      category: category,
      cachedAt: DateTime.now(),
      accessCount: accessCount + 1,
    );
  }
}

class HalaaAnimationEngine extends ChangeNotifier {
  HalaaAnimationEngine._internal();

  static final HalaaAnimationEngine instance = HalaaAnimationEngine._internal();

  static const String _prefAnimationsKey = 'halaa_anim_enabled';
  static const String _prefSfxKey = 'halaa_anim_sfx_enabled';
  static const String _prefLowEndKey = 'halaa_anim_low_end_mode';

  final List<HalaaAnimationEvent> _queue = <HalaaAnimationEvent>[];
  final LinkedHashMap<String, HalaaAnimationCacheEntry> _cache =
      LinkedHashMap<String, HalaaAnimationCacheEntry>();
  final Map<String, DateTime> _comboTimestamps = <String, DateTime>{};
  final Map<String, int> _comboCounts = <String, int>{};

  HalaaAnimationPreferences _preferences = const HalaaAnimationPreferences();
  HalaaAnimationEvent? _activeEvent;
  Timer? _activeTimer;
  int _cacheHits = 0;
  int _cacheMisses = 0;
  int _droppedEvents = 0;
  int _completedEvents = 0;

  HalaaAnimationPreferences get preferences => _preferences;
  HalaaAnimationEvent? get activeEvent => _activeEvent;
  List<HalaaAnimationEvent> get pendingQueue =>
      List<HalaaAnimationEvent>.unmodifiable(_queue);
  int get queueLength => _queue.length;
  int get cacheSize => _cache.length;
  bool get isPlaying => _activeEvent != null;

  bool get shouldPlayEffectAudio =>
      _preferences.animationsEnabled &&
      _preferences.soundEffectsEnabled &&
      (_activeEvent?.hasAudioTrack ?? false);

  Future<void> loadPreferences() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      _preferences = _preferences.copyWith(
        animationsEnabled: prefs.getBool(_prefAnimationsKey) ?? true,
        soundEffectsEnabled: prefs.getBool(_prefSfxKey) ?? true,
        lowEndDeviceMode: prefs.getBool(_prefLowEndKey) ?? false,
      );
      _trimCacheToLimit();
      _trimQueueToLimit();
      notifyListeners();
    } catch (_) {}
  }

  Future<void> setAnimationsEnabled(bool enabled) async {
    _preferences = _preferences.copyWith(animationsEnabled: enabled);
    if (!enabled) {
      clearQueue(notify: false);
    }
    notifyListeners();
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(_prefAnimationsKey, enabled);
    } catch (_) {}
  }

  Future<void> setSoundEffectsEnabled(bool enabled) async {
    _preferences = _preferences.copyWith(soundEffectsEnabled: enabled);
    notifyListeners();
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(_prefSfxKey, enabled);
    } catch (_) {}
  }

  Future<void> setLowEndDeviceMode(bool enabled) async {
    _preferences = _preferences.copyWith(lowEndDeviceMode: enabled);
    _trimCacheToLimit();
    _trimQueueToLimit();
    notifyListeners();
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(_prefLowEndKey, enabled);
    } catch (_) {}
  }

  void applyDynamicRules({
    int? maxQueueLength,
    int? maxCacheEntries,
    int? comboWindowSeconds,
    bool? forceLowEndMode,
  }) {
    _preferences = _preferences.copyWith(
      maxQueueLength: maxQueueLength,
      maxCacheEntries: maxCacheEntries,
      comboWindow: comboWindowSeconds != null
          ? Duration(seconds: comboWindowSeconds.clamp(1, 15))
          : null,
      lowEndDeviceMode: forceLowEndMode,
    );
    _trimCacheToLimit();
    _trimQueueToLimit();
    notifyListeners();
  }

  void precacheAssets(Iterable<HalaaAnimationEvent> events) {
    for (final event in events) {
      _touchCache(event);
    }
    _trimCacheToLimit();
  }

  void enqueue(HalaaAnimationEvent event) {
    if (!_preferences.animationsEnabled) {
      return;
    }

    _touchCache(event);

    final now = DateTime.now();
    final key = event.effectiveComboKey;
    final lastTime = _comboTimestamps[key];
    final isWithinComboWindow =
        lastTime != null && now.difference(lastTime) <= _preferences.comboWindow;

    final nextCombo = isWithinComboWindow
        ? (_comboCounts[key] ?? 1) + event.comboCount
        : event.comboCount;

    _comboTimestamps[key] = now;
    _comboCounts[key] = nextCombo;

    final adjustedDuration = _resolveDuration(event);
    final mergedEvent = event.copyWith(
      comboCount: nextCombo,
      duration: adjustedDuration,
      isFullScreen: _preferences.lowEndDeviceMode ? false : event.isFullScreen,
    );

    if (_activeEvent != null && _activeEvent!.effectiveComboKey == key) {
      _activeEvent = _activeEvent!.copyWith(
        comboCount: nextCombo,
        duration: adjustedDuration,
      );
      _scheduleActiveCompletion(adjustedDuration);
      notifyListeners();
      return;
    }

    final queuedIndex =
        _queue.indexWhere((item) => item.effectiveComboKey == key);
    if (queuedIndex != -1) {
      _queue[queuedIndex] = _queue[queuedIndex].copyWith(
        comboCount: nextCombo,
        duration: adjustedDuration,
      );
      notifyListeners();
      return;
    }

    _insertByPriority(mergedEvent);
    _trimQueueToLimit();

    if (_activeEvent == null) {
      _playNext();
    } else {
      notifyListeners();
    }
  }

  void skipCurrent() {
    _activeTimer?.cancel();
    _activeTimer = null;
    if (_activeEvent != null) {
      _completedEvents += 1;
      _activeEvent = null;
    }
    _playNext();
  }

  void clearQueue({bool notify = true}) {
    _activeTimer?.cancel();
    _activeTimer = null;
    _activeEvent = null;
    _queue.clear();
    if (notify) {
      notifyListeners();
    }
  }

  Map<String, dynamic> getDiagnostics() {
    final totalLookups = _cacheHits + _cacheMisses;
    final hitRate = totalLookups == 0 ? 1.0 : (_cacheHits / totalLookups);
    return <String, dynamic>{
      'animationsEnabled': _preferences.animationsEnabled,
      'soundEffectsEnabled': _preferences.soundEffectsEnabled,
      'lowEndDeviceMode': _preferences.lowEndDeviceMode,
      'isPlaying': isPlaying,
      'activeEventId': _activeEvent?.id,
      'queueLength': _queue.length,
      'queueLimit': _preferences.effectiveQueueLimit,
      'cacheSize': _cache.length,
      'cacheLimit': _preferences.effectiveCacheLimit,
      'cacheHitRate': double.parse(hitRate.toStringAsFixed(2)),
      'completedEvents': _completedEvents,
      'droppedEvents': _droppedEvents,
      'isolatedFromVoice': true,
    };
  }

  Duration _resolveDuration(HalaaAnimationEvent event) {
    if (!_preferences.lowEndDeviceMode) {
      return event.duration;
    }
    final ms = (event.duration.inMilliseconds * 0.65).round().clamp(900, 2600);
    return Duration(milliseconds: ms);
  }

  void _insertByPriority(HalaaAnimationEvent event) {
    var insertAt = _queue.length;
    for (var i = 0; i < _queue.length; i++) {
      if (event.priority.index > _queue[i].priority.index) {
        insertAt = i;
        break;
      }
    }
    _queue.insert(insertAt, event);
  }

  void _trimQueueToLimit() {
    final limit = _preferences.effectiveQueueLimit;
    while (_queue.length > limit) {
      _queue.removeLast();
      _droppedEvents += 1;
    }
  }

  void _touchCache(HalaaAnimationEvent event) {
    final existing = _cache.remove(event.assetId);
    if (existing != null) {
      _cacheHits += 1;
      _cache[event.assetId] = existing.touched();
    } else {
      _cacheMisses += 1;
      _cache[event.assetId] = HalaaAnimationCacheEntry(
        assetId: event.assetId,
        assetUrl: event.assetUrl,
        category: event.category,
        cachedAt: DateTime.now(),
      );
    }
    _trimCacheToLimit();
  }

  void _trimCacheToLimit() {
    final limit = _preferences.effectiveCacheLimit;
    while (_cache.length > limit && _cache.isNotEmpty) {
      _cache.remove(_cache.keys.first);
    }
  }

  void _playNext() {
    if (!_preferences.animationsEnabled || _queue.isEmpty) {
      _activeEvent = null;
      notifyListeners();
      return;
    }
    _activeEvent = _queue.removeAt(0);
    _scheduleActiveCompletion(_activeEvent!.duration);
    notifyListeners();
  }

  void _scheduleActiveCompletion(Duration duration) {
    _activeTimer?.cancel();
    _activeTimer = Timer(duration, () {
      _completedEvents += 1;
      _activeEvent = null;
      _playNext();
    });
  }

  @override
  void dispose() {
    _activeTimer?.cancel();
    super.dispose();
  }
}

class HalaaAnimationOverlay extends StatelessWidget {
  final HalaaAnimationEngine? engine;
  final EdgeInsetsGeometry padding;

  const HalaaAnimationOverlay({
    super.key,
    this.engine,
    this.padding = const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
  });

  @override
  Widget build(BuildContext context) {
    final activeEngine = engine ?? HalaaAnimationEngine.instance;
    return IgnorePointer(
      child: ListenableBuilder(
        listenable: activeEngine,
        builder: (context, _) {
          final event = activeEngine.activeEvent;
          if (!activeEngine.preferences.animationsEnabled || event == null) {
            return const SizedBox.shrink();
          }
          final lowEnd = activeEngine.preferences.lowEndDeviceMode;
          final badgeColor = event.accentColor;

          return Align(
            alignment: Alignment.topCenter,
            child: Padding(
              padding: padding,
              child: AnimatedSwitcher(
                duration: Duration(milliseconds: lowEnd ? 120 : 280),
                child: Container(
                  key: ValueKey<String>('${event.id}_${event.comboCount}'),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 10,
                  ),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(18),
                    gradient: LinearGradient(
                      colors: <Color>[
                        badgeColor.withValues(alpha: lowEnd ? 0.88 : 0.78),
                        const Color(0xCC0D1B2A),
                      ],
                    ),
                    border: Border.all(
                      color: Colors.white.withValues(alpha: 0.32),
                    ),
                    boxShadow: lowEnd
                        ? const <BoxShadow>[]
                        : <BoxShadow>[
                            BoxShadow(
                              color: badgeColor.withValues(alpha: 0.35),
                              blurRadius: 16,
                              offset: const Offset(0, 6),
                            ),
                          ],
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      if (event.assetUrl != null && !lowEnd)
                        Image.network(event.assetUrl!, width: 64, height: 64, fit: BoxFit.contain,
                            errorBuilder: (_, error, stack) => Icon(event.icon, color: Colors.white))
                      else
                        Icon(event.icon, color: Colors.white, size: 22),
                      const SizedBox(width: 10),
                      Flexible(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            Text(
                              event.title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: Colors.white,
                                fontWeight: FontWeight.w800,
                                fontSize: 13.5,
                              ),
                            ),
                            Text(
                              event.receiverName != null &&
                                      event.receiverName!.isNotEmpty
                                  ? '${event.senderName} ← ${event.receiverName}'
                                  : event.senderName,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: Colors.white.withValues(alpha: 0.84),
                                fontSize: 11.5,
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (event.comboCount > 1) ...<Widget>[
                        const SizedBox(width: 10),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: const Color(0xFFFFD54F),
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            'x${event.comboCount}',
                            style: const TextStyle(
                              color: Color(0xFF1F1600),
                              fontWeight: FontWeight.w900,
                              fontSize: 12.5,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}
