/// Data models for the Halaa Admin Robot (`robot`) control module.
///
/// Compatible with the `/api/v1/admin/robot/` REST contract:
/// - `GET/POST /bots`
/// - `PATCH /bots/:id`
/// - `POST /bots/:id/action`
/// - `GET/PUT /policy`
/// - `GET /telemetry`

String _readString(
  Map<String, dynamic> json,
  List<String> keys, {
  String fallback = '',
}) {
  for (final key in keys) {
    final value = json[key];
    if (value != null) {
      final text = value.toString().trim();
      if (text.isNotEmpty) return text;
    }
  }
  return fallback;
}

int _readInt(
  Map<String, dynamic> json,
  List<String> keys, {
  int fallback = 0,
}) {
  for (final key in keys) {
    final value = json[key];
    if (value is int) return value;
    if (value is num) return value.toInt();
    if (value is String) {
      final parsed = int.tryParse(value.trim());
      if (parsed != null) return parsed;
    }
  }
  return fallback;
}

double _readDouble(
  Map<String, dynamic> json,
  List<String> keys, {
  double fallback = 0.0,
}) {
  for (final key in keys) {
    final value = json[key];
    if (value is double) return value;
    if (value is num) return value.toDouble();
    if (value is String) {
      final parsed = double.tryParse(value.trim());
      if (parsed != null) return parsed;
    }
  }
  return fallback;
}

bool _readBool(
  Map<String, dynamic> json,
  List<String> keys, {
  bool fallback = false,
}) {
  for (final key in keys) {
    final value = json[key];
    if (value is bool) return value;
    if (value is num) return value != 0;
    if (value is String) {
      final lower = value.trim().toLowerCase();
      if (lower == 'true' || lower == '1' || lower == 'yes' || lower == 'active') {
        return true;
      }
      if (lower == 'false' || lower == '0' || lower == 'no' || lower == 'paused') {
        return false;
      }
    }
  }
  return fallback;
}

DateTime? _readDateTime(Map<String, dynamic> json, List<String> keys) {
  for (final key in keys) {
    final value = json[key];
    if (value is String && value.trim().isNotEmpty) {
      final parsed = DateTime.tryParse(value.trim());
      if (parsed != null) return parsed;
    } else if (value is int) {
      return DateTime.fromMillisecondsSinceEpoch(
        value > 1000000000000 ? value : value * 1000,
        isUtc: true,
      );
    }
  }
  return null;
}

Map<String, dynamic> _asMap(dynamic value) {
  if (value is Map<String, dynamic>) return value;
  if (value is Map) return Map<String, dynamic>.from(value);
  return <String, dynamic>{};
}

List<Map<String, dynamic>> _asMapList(dynamic value) {
  if (value is! List) return <Map<String, dynamic>>[];
  return value.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
}

enum RobotPersonaType {
  host('host', 'مضيف تفاعلي'),
  welcomer('welcomer', 'مرحّب بالغرف'),
  entertainer('entertainer', 'منشّط دردشة'),
  listener('listener', 'مستمع ذكي');

  final String apiValue;
  final String labelAr;

  const RobotPersonaType(this.apiValue, this.labelAr);

  static RobotPersonaType fromApi(String raw) {
    final normalized = raw.trim().toLowerCase();
    for (final value in RobotPersonaType.values) {
      if (value.apiValue == normalized) return value;
    }
    return RobotPersonaType.welcomer;
  }
}

enum RobotStatus {
  active('active', 'نشط'),
  paused('paused', 'متوقف مؤقتًا'),
  inRoom('in_room', 'داخل غرفة'),
  onMic('on_mic', 'على المايك'),
  disabled('disabled', 'معطّل');

  final String apiValue;
  final String labelAr;

  const RobotStatus(this.apiValue, this.labelAr);

  static RobotStatus fromApi(String raw) {
    final normalized = raw.trim().toLowerCase();
    for (final value in RobotStatus.values) {
      if (value.apiValue == normalized) return value;
    }
    return RobotStatus.paused;
  }
}

enum RobotManualActionType {
  enterRoom('enter_room', 'دخول الغرفة'),
  leaveRoom('leave_room', 'مغادرة الغرفة'),
  sendMessage('send_message', 'إرسال رسالة'),
  takeMic('take_mic', 'صعود المايك'),
  leaveMic('leave_mic', 'نزول من المايك'),
  toggleMute('toggle_mute', 'كتم / فتح المايك');

  final String apiValue;
  final String labelAr;

  const RobotManualActionType(this.apiValue, this.labelAr);
}

class RobotAccount {
  final String id;
  final String displayName;
  final String handle;
  final String avatarUrl;
  final RobotPersonaType persona;
  final RobotStatus status;
  final bool enabled;
  final String? currentRoomId;
  final String? currentRoomName;
  final bool onMic;
  final int? micSeatIndex;
  final bool muted;
  final bool autoYieldMic;
  final String bio;
  final String dialect;
  final int messagesSent;
  final DateTime? lastActiveAt;

  const RobotAccount({
    required this.id,
    required this.displayName,
    this.handle = '',
    this.avatarUrl = '',
    this.persona = RobotPersonaType.welcomer,
    this.status = RobotStatus.active,
    this.enabled = true,
    this.currentRoomId,
    this.currentRoomName,
    this.onMic = false,
    this.micSeatIndex,
    this.muted = false,
    this.autoYieldMic = true,
    this.bio = '',
    this.dialect = 'خليجي ودود',
    this.messagesSent = 0,
    this.lastActiveAt,
  });

  factory RobotAccount.fromJson(Map<String, dynamic> json) {
    final roomId = _readString(json, ['currentRoomId', 'current_room_id', 'roomId', 'room_id']);
    final roomName = _readString(json, ['currentRoomName', 'current_room_name', 'roomName', 'room_name']);
    final onMic = _readBool(json, ['onMic', 'on_mic', 'isOnMic', 'is_on_mic']);
    final enabled = _readBool(json, ['enabled', 'isEnabled', 'is_enabled'], fallback: true);
    final rawStatus = _readString(json, ['status', 'state']);
    final status = rawStatus.isNotEmpty
        ? RobotStatus.fromApi(rawStatus)
        : (!enabled
            ? RobotStatus.disabled
            : (onMic
                ? RobotStatus.onMic
                : (roomId.isNotEmpty ? RobotStatus.inRoom : RobotStatus.active)));
    final seatRaw = json['micSeatIndex'] ?? json['mic_seat_index'] ?? json['seatIndex'] ?? json['seat_index'];
    final seatIndex = seatRaw is num ? seatRaw.toInt() : int.tryParse(seatRaw?.toString() ?? '');

    return RobotAccount(
      id: _readString(json, ['id', 'botId', 'bot_id', 'userId', 'user_id']),
      displayName: _readString(
        json,
        ['displayName', 'display_name', 'name', 'nickname'],
        fallback: 'روبوت هلا',
      ),
      handle: _readString(json, ['handle', 'username', 'code']),
      avatarUrl: _readString(json, ['avatarUrl', 'avatar_url', 'avatar']),
      persona: RobotPersonaType.fromApi(
        _readString(json, ['persona', 'role', 'botType', 'bot_type'], fallback: 'welcomer'),
      ),
      status: status,
      enabled: enabled,
      currentRoomId: roomId.isEmpty ? null : roomId,
      currentRoomName: roomName.isEmpty ? null : roomName,
      onMic: onMic,
      micSeatIndex: seatIndex,
      muted: _readBool(json, ['muted', 'isMuted', 'is_muted']),
      autoYieldMic: _readBool(
        json,
        ['autoYieldMic', 'auto_yield_mic'],
        fallback: true,
      ),
      bio: _readString(json, ['bio', 'description', 'notes']),
      dialect: _readString(json, ['dialect', 'tone', 'style'], fallback: 'خليجي ودود'),
      messagesSent: _readInt(json, ['messagesSent', 'messages_sent', 'messageCount']),
      lastActiveAt: _readDateTime(json, ['lastActiveAt', 'last_active_at', 'updatedAt', 'updated_at']),
    );
  }

  Map<String, dynamic> toCreatePayload() {
    return <String, dynamic>{
      'displayName': displayName,
      'handle': handle,
      'avatarUrl': avatarUrl,
      'persona': persona.apiValue,
      'enabled': enabled,
      'autoYieldMic': autoYieldMic,
      'bio': bio,
      'dialect': dialect,
      if (currentRoomId != null && currentRoomId!.isNotEmpty) 'defaultRoomId': currentRoomId,
    };
  }

  Map<String, dynamic> toPatchPayload() {
    return <String, dynamic>{
      'displayName': displayName,
      'handle': handle,
      'avatarUrl': avatarUrl,
      'persona': persona.apiValue,
      'enabled': enabled,
      'autoYieldMic': autoYieldMic,
      'bio': bio,
      'dialect': dialect,
      if (currentRoomId != null && currentRoomId!.isNotEmpty) 'defaultRoomId': currentRoomId,
    };
  }

  RobotAccount copyWith({
    String? id,
    String? displayName,
    String? handle,
    String? avatarUrl,
    RobotPersonaType? persona,
    RobotStatus? status,
    bool? enabled,
    String? currentRoomId,
    String? currentRoomName,
    bool? onMic,
    int? micSeatIndex,
    bool? muted,
    bool? autoYieldMic,
    String? bio,
    String? dialect,
    int? messagesSent,
    DateTime? lastActiveAt,
  }) {
    return RobotAccount(
      id: id ?? this.id,
      displayName: displayName ?? this.displayName,
      handle: handle ?? this.handle,
      avatarUrl: avatarUrl ?? this.avatarUrl,
      persona: persona ?? this.persona,
      status: status ?? this.status,
      enabled: enabled ?? this.enabled,
      currentRoomId: currentRoomId ?? this.currentRoomId,
      currentRoomName: currentRoomName ?? this.currentRoomName,
      onMic: onMic ?? this.onMic,
      micSeatIndex: micSeatIndex ?? this.micSeatIndex,
      muted: muted ?? this.muted,
      autoYieldMic: autoYieldMic ?? this.autoYieldMic,
      bio: bio ?? this.bio,
      dialect: dialect ?? this.dialect,
      messagesSent: messagesSent ?? this.messagesSent,
      lastActiveAt: lastActiveAt ?? this.lastActiveAt,
    );
  }
}

class RobotManualActionRequest {
  final RobotManualActionType action;
  final String? roomId;
  final String? message;
  final int? seatIndex;
  final bool? muted;

  const RobotManualActionRequest({
    required this.action,
    this.roomId,
    this.message,
    this.seatIndex,
    this.muted,
  });

  Map<String, dynamic> toJson() {
    return <String, dynamic>{
      'action': action.apiValue,
      if (roomId != null && roomId!.trim().isNotEmpty) 'roomId': roomId!.trim(),
      if (message != null && message!.trim().isNotEmpty) 'message': message!.trim(),
      if (seatIndex != null) 'seatIndex': seatIndex,
      if (muted != null) 'muted': muted,
    };
  }
}

class RobotPeakWindow {
  final String label;
  final int startHour;
  final int endHour;
  final int maxBotsDuringPeak;

  const RobotPeakWindow({
    required this.label,
    required this.startHour,
    required this.endHour,
    this.maxBotsDuringPeak = 4,
  });

  factory RobotPeakWindow.fromJson(Map<String, dynamic> json) {
    return RobotPeakWindow(
      label: _readString(json, ['label', 'name'], fallback: 'فترة ذروة'),
      startHour: _readInt(json, ['startHour', 'start_hour'], fallback: 20).clamp(0, 23),
      endHour: _readInt(json, ['endHour', 'end_hour'], fallback: 2).clamp(0, 23),
      maxBotsDuringPeak: _readInt(
        json,
        ['maxBotsDuringPeak', 'max_bots_during_peak', 'maxBots'],
        fallback: 4,
      ).clamp(0, 50),
    );
  }

  Map<String, dynamic> toJson() {
    return <String, dynamic>{
      'label': label,
      'startHour': startHour,
      'endHour': endHour,
      'maxBotsDuringPeak': maxBotsDuringPeak,
    };
  }

  String get formattedRange =>
      '${startHour.toString().padLeft(2, '0')}:00 - ${endHour.toString().padLeft(2, '0')}:00';
}

class RobotPolicy {
  final bool systemEnabled;
  final String timezone;
  final List<RobotPeakWindow> peakWindows;
  final int crowdingThreshold;
  final int maxBotsPerRoom;
  final int minRealUsersToPause;
  final int messageCooldownSeconds;
  final bool autoYieldMic;
  final bool yieldOnRealUserRequest;
  final int yieldDelaySeconds;
  final int maxMicHoldMinutes;
  final bool pauseBotsDuringHighCrowding;

  const RobotPolicy({
    this.systemEnabled = true,
    this.timezone = 'Asia/Riyadh',
    this.peakWindows = const <RobotPeakWindow>[
      RobotPeakWindow(label: 'ذروة المساء', startHour: 20, endHour: 2, maxBotsDuringPeak: 4),
    ],
    this.crowdingThreshold = 25,
    this.maxBotsPerRoom = 3,
    this.minRealUsersToPause = 15,
    this.messageCooldownSeconds = 35,
    this.autoYieldMic = true,
    this.yieldOnRealUserRequest = true,
    this.yieldDelaySeconds = 2,
    this.maxMicHoldMinutes = 10,
    this.pauseBotsDuringHighCrowding = true,
  });

  factory RobotPolicy.fromJson(Map<String, dynamic> json) {
    final peakList = _asMapList(json['peakWindows'] ?? json['peak_windows'] ?? json['peakHours']);
    final micMap = _asMap(json['micYieldPolicy'] ?? json['mic_yield_policy']);
    final crowdMap = _asMap(json['crowdingPolicy'] ?? json['crowding_policy']);

    return RobotPolicy(
      systemEnabled: _readBool(
        json,
        ['systemEnabled', 'system_enabled', 'enabled'],
        fallback: true,
      ),
      timezone: _readString(json, ['timezone', 'timeZone'], fallback: 'Asia/Riyadh'),
      peakWindows: peakList.isNotEmpty
          ? peakList.map(RobotPeakWindow.fromJson).toList()
          : const <RobotPeakWindow>[
              RobotPeakWindow(label: 'ذروة المساء', startHour: 20, endHour: 2, maxBotsDuringPeak: 4),
            ],
      crowdingThreshold: _readInt(
        crowdMap.isNotEmpty ? crowdMap : json,
        ['crowdingThreshold', 'crowding_threshold', 'maxRoomOccupancy'],
        fallback: 25,
      ).clamp(5, 500),
      maxBotsPerRoom: _readInt(
        crowdMap.isNotEmpty ? crowdMap : json,
        ['maxBotsPerRoom', 'max_bots_per_room'],
        fallback: 3,
      ).clamp(1, 20),
      minRealUsersToPause: _readInt(
        crowdMap.isNotEmpty ? crowdMap : json,
        ['minRealUsersToPause', 'min_real_users_to_pause', 'pauseAtRealUsers'],
        fallback: 15,
      ).clamp(1, 300),
      messageCooldownSeconds: _readInt(
        json,
        ['messageCooldownSeconds', 'message_cooldown_seconds', 'cooldownSeconds'],
        fallback: 35,
      ).clamp(5, 600),
      autoYieldMic: _readBool(
        micMap.isNotEmpty ? micMap : json,
        ['autoYieldMic', 'auto_yield_mic', 'enabled'],
        fallback: true,
      ),
      yieldOnRealUserRequest: _readBool(
        micMap.isNotEmpty ? micMap : json,
        ['yieldOnRealUserRequest', 'yield_on_real_user_request', 'immediateYield'],
        fallback: true,
      ),
      yieldDelaySeconds: _readInt(
        micMap.isNotEmpty ? micMap : json,
        ['yieldDelaySeconds', 'yield_delay_seconds'],
        fallback: 2,
      ).clamp(0, 30),
      maxMicHoldMinutes: _readInt(
        micMap.isNotEmpty ? micMap : json,
        ['maxMicHoldMinutes', 'max_mic_hold_minutes'],
        fallback: 10,
      ).clamp(1, 120),
      pauseBotsDuringHighCrowding: _readBool(
        crowdMap.isNotEmpty ? crowdMap : json,
        ['pauseBotsDuringHighCrowding', 'pause_bots_during_high_crowding'],
        fallback: true,
      ),
    );
  }

  Map<String, dynamic> toJson() {
    return <String, dynamic>{
      'systemEnabled': systemEnabled,
      'timezone': timezone,
      'peakWindows': peakWindows.map((w) => w.toJson()).toList(),
      'crowdingThreshold': crowdingThreshold,
      'maxBotsPerRoom': maxBotsPerRoom,
      'minRealUsersToPause': minRealUsersToPause,
      'messageCooldownSeconds': messageCooldownSeconds,
      'autoYieldMic': autoYieldMic,
      'yieldOnRealUserRequest': yieldOnRealUserRequest,
      'yieldDelaySeconds': yieldDelaySeconds,
      'maxMicHoldMinutes': maxMicHoldMinutes,
      'pauseBotsDuringHighCrowding': pauseBotsDuringHighCrowding,
    };
  }

  RobotPolicy copyWith({
    bool? systemEnabled,
    String? timezone,
    List<RobotPeakWindow>? peakWindows,
    int? crowdingThreshold,
    int? maxBotsPerRoom,
    int? minRealUsersToPause,
    int? messageCooldownSeconds,
    bool? autoYieldMic,
    bool? yieldOnRealUserRequest,
    int? yieldDelaySeconds,
    int? maxMicHoldMinutes,
    bool? pauseBotsDuringHighCrowding,
  }) {
    return RobotPolicy(
      systemEnabled: systemEnabled ?? this.systemEnabled,
      timezone: timezone ?? this.timezone,
      peakWindows: peakWindows ?? this.peakWindows,
      crowdingThreshold: crowdingThreshold ?? this.crowdingThreshold,
      maxBotsPerRoom: maxBotsPerRoom ?? this.maxBotsPerRoom,
      minRealUsersToPause: minRealUsersToPause ?? this.minRealUsersToPause,
      messageCooldownSeconds: messageCooldownSeconds ?? this.messageCooldownSeconds,
      autoYieldMic: autoYieldMic ?? this.autoYieldMic,
      yieldOnRealUserRequest: yieldOnRealUserRequest ?? this.yieldOnRealUserRequest,
      yieldDelaySeconds: yieldDelaySeconds ?? this.yieldDelaySeconds,
      maxMicHoldMinutes: maxMicHoldMinutes ?? this.maxMicHoldMinutes,
      pauseBotsDuringHighCrowding:
          pauseBotsDuringHighCrowding ?? this.pauseBotsDuringHighCrowding,
    );
  }
}

class RobotRoomPresence {
  final String roomId;
  final String roomName;
  final int activeBots;
  final int botsOnMic;
  final int realUsers;
  final bool isCrowded;

  const RobotRoomPresence({
    required this.roomId,
    required this.roomName,
    this.activeBots = 0,
    this.botsOnMic = 0,
    this.realUsers = 0,
    this.isCrowded = false,
  });

  factory RobotRoomPresence.fromJson(Map<String, dynamic> json) {
    final id = _readString(json, ['roomId', 'room_id', 'id'], fallback: 'room');
    return RobotRoomPresence(
      roomId: id,
      roomName: _readString(json, ['roomName', 'room_name', 'title'], fallback: id),
      activeBots: _readInt(json, ['activeBots', 'active_bots', 'botCount']),
      botsOnMic: _readInt(json, ['botsOnMic', 'bots_on_mic', 'micBots']),
      realUsers: _readInt(json, ['realUsers', 'real_users', 'humanUsers']),
      isCrowded: _readBool(json, ['isCrowded', 'is_crowded', 'crowded']),
    );
  }
}

class RobotActionLogEntry {
  final String botId;
  final String botName;
  final String action;
  final String roomId;
  final String detail;
  final DateTime? timestamp;

  const RobotActionLogEntry({
    required this.botId,
    required this.botName,
    required this.action,
    this.roomId = '',
    this.detail = '',
    this.timestamp,
  });

  factory RobotActionLogEntry.fromJson(Map<String, dynamic> json) {
    final botId = _readString(json, ['botId', 'bot_id']);
    return RobotActionLogEntry(
      botId: botId,
      botName: _readString(json, ['botName', 'bot_name', 'displayName'], fallback: botId),
      action: _readString(json, ['action', 'type', 'event'], fallback: 'action'),
      roomId: _readString(json, ['roomId', 'room_id']),
      detail: _readString(json, ['detail', 'message', 'summary']),
      timestamp: _readDateTime(json, ['timestamp', 'createdAt', 'created_at']),
    );
  }
}

class RobotTelemetry {
  final bool systemEnabled;
  final bool isPeakHourNow;
  final String crowdingLevel;
  final double crowdingRatio;
  final int totalBots;
  final int activeBots;
  final int botsInRooms;
  final int botsOnMic;
  final int messagesSentLastHour;
  final int micYieldsToday;
  final List<RobotRoomPresence> roomPresences;
  final List<RobotActionLogEntry> recentActions;
  final DateTime? updatedAt;

  const RobotTelemetry({
    this.systemEnabled = true,
    this.isPeakHourNow = false,
    this.crowdingLevel = 'normal',
    this.crowdingRatio = 0.0,
    this.totalBots = 0,
    this.activeBots = 0,
    this.botsInRooms = 0,
    this.botsOnMic = 0,
    this.messagesSentLastHour = 0,
    this.micYieldsToday = 0,
    this.roomPresences = const <RobotRoomPresence>[],
    this.recentActions = const <RobotActionLogEntry>[],
    this.updatedAt,
  });

  factory RobotTelemetry.fromJson(Map<String, dynamic> json) {
    final summary = _asMap(json['summary'] ?? json['metrics']);
    final src = summary.isNotEmpty ? <String, dynamic>{...json, ...summary} : json;

    final roomsRaw = _asMapList(
      src['roomPresences'] ?? src['room_presences'] ?? src['rooms'],
    );
    final actionsRaw = _asMapList(
      src['recentActions'] ?? src['recent_actions'] ?? src['logs'],
    );

    return RobotTelemetry(
      systemEnabled: _readBool(
        src,
        ['systemEnabled', 'system_enabled', 'enabled'],
        fallback: true,
      ),
      isPeakHourNow: _readBool(src, ['isPeakHourNow', 'is_peak_hour_now', 'inPeakWindow']),
      crowdingLevel: _readString(
        src,
        ['crowdingLevel', 'crowding_level', 'loadLevel'],
        fallback: 'normal',
      ),
      crowdingRatio: _readDouble(
        src,
        ['crowdingRatio', 'crowding_ratio', 'loadRatio'],
      ).clamp(0.0, 1.0),
      totalBots: _readInt(src, ['totalBots', 'total_bots']),
      activeBots: _readInt(src, ['activeBots', 'active_bots']),
      botsInRooms: _readInt(src, ['botsInRooms', 'bots_in_rooms', 'inRooms']),
      botsOnMic: _readInt(src, ['botsOnMic', 'bots_on_mic', 'onMic']),
      messagesSentLastHour: _readInt(
        src,
        ['messagesSentLastHour', 'messages_sent_last_hour', 'messagesLastHour'],
      ),
      micYieldsToday: _readInt(
        src,
        ['micYieldsToday', 'mic_yields_today', 'autoYieldsToday'],
      ),
      roomPresences: roomsRaw.map(RobotRoomPresence.fromJson).toList(),
      recentActions: actionsRaw.map(RobotActionLogEntry.fromJson).toList(),
      updatedAt: _readDateTime(src, ['updatedAt', 'updated_at', 'timestamp']),
    );
  }

  String get crowdingLevelAr {
    switch (crowdingLevel.trim().toLowerCase()) {
      case 'high':
      case 'critical':
      case 'crowded':
        return 'زحمة مرتفعة';
      case 'medium':
      case 'moderate':
        return 'زحمة متوسطة';
      case 'low':
        return 'هادئ';
      default:
        return 'طبيعي';
    }
  }
}
