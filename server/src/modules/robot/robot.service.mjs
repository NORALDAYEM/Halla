import crypto from 'node:crypto';
import { RobotPolicyEngine, ROOM_LOAD_LEVELS } from './robot.policy.mjs';

export const ROBOT_STATES = Object.freeze({
  OFFLINE: 'OFFLINE',
  IDLE: 'IDLE',
  IN_ROOM_LISTENER: 'IN_ROOM_LISTENER',
  ON_MIC: 'ON_MIC',
  YIELDING_MIC: 'YIELDING_MIC',
  EVACUATING: 'EVACUATING',
});

const ALLOWED_TRANSITIONS = Object.freeze({
  [ROBOT_STATES.OFFLINE]: [ROBOT_STATES.IDLE],
  [ROBOT_STATES.IDLE]: [ROBOT_STATES.IN_ROOM_LISTENER, ROBOT_STATES.OFFLINE],
  [ROBOT_STATES.IN_ROOM_LISTENER]: [
    ROBOT_STATES.ON_MIC,
    ROBOT_STATES.EVACUATING,
    ROBOT_STATES.IDLE,
    ROBOT_STATES.OFFLINE,
  ],
  [ROBOT_STATES.ON_MIC]: [
    ROBOT_STATES.YIELDING_MIC,
    ROBOT_STATES.IN_ROOM_LISTENER,
    ROBOT_STATES.EVACUATING,
    ROBOT_STATES.OFFLINE,
  ],
  [ROBOT_STATES.YIELDING_MIC]: [ROBOT_STATES.IN_ROOM_LISTENER, ROBOT_STATES.EVACUATING],
  [ROBOT_STATES.EVACUATING]: [ROBOT_STATES.IDLE, ROBOT_STATES.OFFLINE],
});

const WELCOME_TEMPLATES = [
  'أهلاً وسهلاً بك يا {userName}، نورت الغرفة!',
  'حياك الله {userName}، المايك متاح لك تفضل.',
  'يا هلا {userName}، شرفتنا في الغرفة.',
];

/**
 * Default in-memory voice room gateway used for tests and standalone mode.
 * Can be replaced by a live Halaa/ZEGOCLOUD room gateway via constructor injection.
 */
export class InMemoryRoomGateway {
  constructor() {
    this.rooms = new Map();
  }

  createRoom({ id, name, totalMics = 5, maxCapacity = 20 }) {
    const room = {
      id: String(id),
      name: String(name || `Room ${id}`),
      totalMics: Number(totalMics),
      maxCapacity: Number(maxCapacity),
      realUsers: new Set(),
      bots: new Set(),
      mics: Array.from({ length: Number(totalMics) }, () => null),
      messages: [],
    };
    this.rooms.set(room.id, room);
    return this._snapshot(room);
  }

  addRealUser(roomId, userId, takeMic = false) {
    const room = this._requireRoom(roomId);
    room.realUsers.add(String(userId));
    let seatIndex = null;
    if (takeMic) {
      const idx = room.mics.findIndex((m) => m === null);
      if (idx !== -1) {
        room.mics[idx] = { userId: String(userId), isVirtual: false };
        seatIndex = idx;
      }
    }
    return { snapshot: this._snapshot(room), seatIndex };
  }

  removeRealUser(roomId, userId) {
    const room = this._requireRoom(roomId);
    room.realUsers.delete(String(userId));
    room.mics = room.mics.map((m) => (m && m.userId === String(userId) ? null : m));
    return this._snapshot(room);
  }

  async listRooms() {
    return Array.from(this.rooms.values()).map((r) => this._snapshot(r));
  }

  async getRoomSnapshot(roomId) {
    return this._snapshot(this._requireRoom(roomId));
  }

  async joinRoom(bot, roomId) {
    const room = this._requireRoom(roomId);
    room.bots.add(bot.id);
    return { ok: true, roomId: room.id };
  }

  async leaveRoom(bot, roomId) {
    const room = this._requireRoom(roomId);
    room.bots.delete(bot.id);
    room.mics = room.mics.map((m) => (m && m.userId === bot.id ? null : m));
    return { ok: true, roomId: room.id };
  }

  async takeMic(bot, roomId, preferredSeatIndex = null) {
    const room = this._requireRoom(roomId);
    let idx = preferredSeatIndex;
    if (idx !== null && idx !== undefined) {
      if (idx < 0 || idx >= room.totalMics || room.mics[idx] !== null) {
        return { ok: false, reason: 'SEAT_UNAVAILABLE' };
      }
    } else {
      idx = room.mics.findIndex((m) => m === null);
      if (idx === -1) return { ok: false, reason: 'NO_EMPTY_MICS' };
    }
    room.mics[idx] = { userId: bot.id, isVirtual: true };
    return { ok: true, seatIndex: idx };
  }

  async leaveMic(bot, roomId, seatIndex = null) {
    const room = this._requireRoom(roomId);
    if (seatIndex !== null && seatIndex !== undefined && room.mics[seatIndex]?.userId === bot.id) {
      room.mics[seatIndex] = null;
    } else {
      room.mics = room.mics.map((m) => (m && m.userId === bot.id ? null : m));
    }
    return { ok: true };
  }

  async sendMessage(bot, roomId, text) {
    const room = this._requireRoom(roomId);
    const message = {
      id: `msg_${crypto.randomUUID().slice(0, 8)}`,
      botId: bot.id,
      displayName: bot.displayName,
      text: String(text),
      isVirtual: true,
      at: Date.now(),
    };
    room.messages.push(message);
    return { ok: true, message };
  }

  _requireRoom(roomId) {
    const room = this.rooms.get(String(roomId));
    if (!room) throw new Error(`Room not found: ${roomId}`);
    return room;
  }

  _snapshot(room) {
    const occupiedMics = room.mics.filter((m) => m !== null).length;
    return {
      id: room.id,
      name: room.name,
      totalMics: room.totalMics,
      occupiedMics,
      freeMics: room.totalMics - occupiedMics,
      maxCapacity: room.maxCapacity,
      realUserCount: room.realUsers.size,
      botCount: room.bots.size,
      messageCount: room.messages.length,
      mics: room.mics.map((m, seatIndex) => ({ seatIndex, occupant: m })),
    };
  }
}

/**
 * HalaaRobotService
 * Supports PostgreSQL (`db.query`), SQLite (`db.prepare`), or zero-dependency in-memory fallback.
 */
export class HalaaRobotService {
  constructor({
    db = null,
    roomGateway = new InMemoryRoomGateway(),
    initialPolicy = {},
    clock = () => Date.now(),
    eventBus = null,
  } = {}) {
    this.db = db;
    this.roomGateway = roomGateway;
    this.clock = clock;
    this.eventBus = eventBus;
    this.policyEngine = new RobotPolicyEngine(initialPolicy);

    this.bots = new Map();
    this.roomMessageHistory = new Map();
    this.activityLogs = [];
  }

  // ==================== Bot Registry & CRUD ====================

  async createBot(input, actorId = 'system') {
    const displayName = String(input?.displayName || '').trim();
    if (!displayName) {
      throw new Error('displayName is required');
    }
    const id = String(input?.id || `bot_${crypto.randomUUID().slice(0, 8)}`).trim();
    if (this.bots.has(id)) {
      throw new Error(`Bot already exists: ${id}`);
    }

    const now = this.clock();
    const enabled = input?.enabled !== false;
    const bot = {
      id,
      displayName,
      avatarUrl: String(input?.avatarUrl || ''),
      persona: String(input?.persona || 'friendly_host'),
      language: String(input?.language || 'ar'),
      priority: Number.isFinite(Number(input?.priority)) ? Number(input.priority) : 50,
      enabled,
      isVirtual: true,
      state: enabled ? ROBOT_STATES.IDLE : ROBOT_STATES.OFFLINE,
      currentRoomId: null,
      currentMicIndex: null,
      joinedRoomAt: null,
      tookMicAt: null,
      lastMessageAt: 0,
      manualLock: false,
      micYieldCooldowns: new Map(),
      createdAt: now,
      updatedAt: now,
      lastTransitionReason: 'created',
    };

    this.bots.set(bot.id, bot);
    await this._persistBot(bot);
    await this._recordLog({
      botId: bot.id,
      actorId,
      actionType: 'BOT_CREATED',
      reason: 'admin_create',
      payload: { displayName: bot.displayName, persona: bot.persona },
    });

    return this.serializeBot(bot);
  }

  listBots() {
    return Array.from(this.bots.values()).map((b) => this.serializeBot(b));
  }

  getBot(botId) {
    const bot = this.bots.get(String(botId));
    return bot ? this.serializeBot(bot) : null;
  }

  async updateBot(botId, patch = {}, actorId = 'system') {
    const bot = this._requireBot(botId);
    if (patch.displayName !== undefined) {
      const nextName = String(patch.displayName).trim();
      if (!nextName) throw new Error('displayName cannot be empty');
      bot.displayName = nextName;
    }
    if (patch.avatarUrl !== undefined) bot.avatarUrl = String(patch.avatarUrl);
    if (patch.persona !== undefined) bot.persona = String(patch.persona);
    if (patch.language !== undefined) bot.language = String(patch.language);
    if (patch.priority !== undefined && Number.isFinite(Number(patch.priority))) {
      bot.priority = Number(patch.priority);
    }
    if (patch.manualLock !== undefined) bot.manualLock = Boolean(patch.manualLock);

    if (patch.enabled !== undefined) {
      const nextEnabled = Boolean(patch.enabled);
      if (!nextEnabled && bot.enabled) {
        if (bot.currentRoomId) {
          await this._evacuateBot(bot, 'admin_disabled', actorId);
        }
        bot.enabled = false;
        this._transition(bot, ROBOT_STATES.OFFLINE, 'admin_disabled');
      } else if (nextEnabled && !bot.enabled) {
        bot.enabled = true;
        this._transition(bot, ROBOT_STATES.IDLE, 'admin_enabled');
      }
    }

    bot.updatedAt = this.clock();
    await this._persistBot(bot);
    await this._recordLog({
      botId: bot.id,
      actorId,
      actionType: 'BOT_UPDATED',
      reason: 'admin_patch',
      payload: patch,
    });
    return this.serializeBot(bot);
  }

  // ==================== Policy Management ====================

  getPolicy() {
    return this.policyEngine.getPolicy();
  }

  async updatePolicy(overrides, actorId = 'system') {
    const updated = this.policyEngine.updatePolicy(overrides);
    await this._persistPolicy(updated, actorId);
    await this._recordLog({
      actorId,
      actionType: 'POLICY_UPDATED',
      reason: 'admin_update_policy',
      payload: { enabled: updated.enabled, peakHourBehavior: updated.peakHourBehavior },
    });
    return updated;
  }

  // ==================== Precise Manual Actions ====================

  async executeBotAction(botId, { action, roomId, seatIndex = null, text = '', lock = true } = {}, actorId = 'system') {
    const normalized = String(action || '').trim().toLowerCase();
    if (!normalized) throw new Error('action is required');

    if (normalized === 'emergency_evacuate') {
      return this.emergencyEvacuateAll('admin_emergency_evacuate', actorId);
    }

    const bot = this._requireBot(botId);
    if (!bot.enabled) {
      throw new Error(`Bot ${bot.id} is disabled`);
    }

    switch (normalized) {
      case 'join_room': {
        if (!roomId) throw new Error('roomId is required for join_room');
        if (bot.currentRoomId && bot.currentRoomId !== String(roomId)) {
          await this._evacuateBot(bot, 'manual_room_switch', actorId);
        }
        bot.manualLock = Boolean(lock);
        await this._joinBotToRoom(bot, roomId, 'manual_join', actorId);
        return { ok: true, bot: this.serializeBot(bot) };
      }
      case 'leave_room': {
        bot.manualLock = false;
        await this._evacuateBot(bot, 'manual_leave', actorId);
        return { ok: true, bot: this.serializeBot(bot) };
      }
      case 'mic_up': {
        if (!bot.currentRoomId) throw new Error(`Bot ${bot.id} is not inside any room`);
        const taken = await this._putBotOnMic(bot, bot.currentRoomId, seatIndex, 'manual_mic_up', actorId);
        return { ok: taken, bot: this.serializeBot(bot) };
      }
      case 'mic_down': {
        if (bot.state === ROBOT_STATES.ON_MIC) {
          await this._yieldMic(bot, 'manual_mic_down', false, actorId);
        }
        return { ok: true, bot: this.serializeBot(bot) };
      }
      case 'send_message': {
        if (!bot.currentRoomId) throw new Error(`Bot ${bot.id} is not inside any room`);
        const cleanText = String(text || '').trim();
        if (!cleanText) throw new Error('text is required for send_message');
        const result = await this._sendBotMessage(bot, bot.currentRoomId, cleanText, 'manual_message', actorId);
        return { ok: true, message: result.message, bot: this.serializeBot(bot) };
      }
      case 'set_manual_lock': {
        bot.manualLock = Boolean(lock);
        bot.updatedAt = this.clock();
        await this._persistBot(bot);
        return { ok: true, bot: this.serializeBot(bot) };
      }
      default:
        throw new Error(`Unsupported bot action: ${action}`);
    }
  }

  async emergencyEvacuateAll(reason = 'kill_switch', actorId = 'system') {
    this.policyEngine.updatePolicy({ enabled: false });
    const active = Array.from(this.bots.values()).filter((b) => b.currentRoomId !== null);
    for (const bot of active) {
      bot.manualLock = false;
      await this._evacuateBot(bot, reason, actorId);
    }
    await this._recordLog({
      actorId,
      actionType: 'EMERGENCY_EVACUATE_ALL',
      reason,
      payload: { evacuatedCount: active.length },
    });
    return { ok: true, evacuated: active.length };
  }

  // ==================== Real-Time Smart Event Hooks ====================

  async onRealUserJoinedRoom({ roomId, userId, userName = 'ضيف' }) {
    const now = this.clock();
    const room = await this.roomGateway.getRoomSnapshot(roomId);
    const load = this.policyEngine.classifyRoomLoad(room);

    // 1. Immediate full evacuation if room is now CROWDED
    if (load === ROOM_LOAD_LEVELS.CROWDED) {
      const evacuated = await this._evacuateRoom(roomId, 'room_crowded_on_user_join');
      return { action: 'EVACUATED_ROOM', roomId, load, evacuated };
    }

    // 2. Instant smart mic-yielding if no free mic is available
    const botsOnMic = this._listBotsOnMicInRoom(roomId);
    const toYield = this.policyEngine.selectBotsToYieldMic(room, botsOnMic, 'REAL_USER_JOINED');
    for (const bot of toYield) {
      await this._yieldMic(bot, 'real_user_joined_no_free_mic', true, 'system');
    }

    // 3. Natural welcome message (subject to anti-spam policy)
    const policy = this.policyEngine.getPolicy();
    let welcomedBy = null;
    if (policy.messaging.enabled && policy.messaging.welcomeRealUserEnabled) {
      const botsInRoom = this._listBotsInRoom(roomId).filter((b) => b.enabled);
      const greeter = botsInRoom.find((b) => this._canBotSendMessage(roomId, b, now));
      if (greeter) {
        const template = WELCOME_TEMPLATES[Math.floor(Math.random() * WELCOME_TEMPLATES.length)];
        const msgText = template.replace('{userName}', String(userName));
        await this._sendBotMessage(greeter, roomId, msgText, 'welcome_real_user', 'system');
        welcomedBy = greeter.id;
      }
    }

    return {
      action: toYield.length > 0 ? 'YIELDED_MIC' : 'OK',
      roomId,
      load,
      yieldedBots: toYield.map((b) => b.id),
      welcomedBy,
    };
  }

  async onRealUserMicRequested({ roomId, userId }) {
    const room = await this.roomGateway.getRoomSnapshot(roomId);
    const botsOnMic = this._listBotsOnMicInRoom(roomId);
    const toYield = this.policyEngine.selectBotsToYieldMic(room, botsOnMic, 'REAL_USER_MIC_REQUEST');
    for (const bot of toYield) {
      await this._yieldMic(bot, `real_user_mic_request:${userId}`, true, 'system');
    }
    return { roomId, yieldedBots: toYield.map((b) => b.id) };
  }

  // ==================== Autonomous Orchestration Tick ====================

  async tick() {
    const now = this.clock();
    const policy = this.policyEngine.getPolicy();
    if (!policy.enabled) {
      return { skipped: true, reason: 'policy_disabled' };
    }

    const isPeak = this.policyEngine.isPeakHour(now);
    const rooms = await this.roomGateway.listRooms();

    // 1. Peak-hour enforcement
    if (isPeak && policy.peakHourBehavior === 'EVACUATE_ALL') {
      const activeBots = Array.from(this.bots.values()).filter(
        (b) => b.currentRoomId !== null && !b.manualLock
      );
      for (const bot of activeBots) {
        await this._evacuateBot(bot, 'peak_hour_exit', 'system');
      }
      return { isPeak: true, evacuated: activeBots.length, seededCount: 0 };
    }

    // 2. Per-room crowd evacuation & free-mic buffer maintenance
    let evacuatedCrowdBots = 0;
    for (const room of rooms) {
      const load = this.policyEngine.classifyRoomLoad(room);
      const botsInRoom = this._listBotsInRoom(room.id);

      if (load === ROOM_LOAD_LEVELS.CROWDED && botsInRoom.length > 0) {
        evacuatedCrowdBots += await this._evacuateRoom(room.id, 'room_crowded_tick');
        continue;
      }

      if (room.realUserCount > 0) {
        const botsOnMic = this._listBotsOnMicInRoom(room.id);
        const toYield = this.policyEngine.selectBotsToYieldMic(room, botsOnMic, 'TICK');
        for (const bot of toYield) {
          await this._yieldMic(bot, 'maintain_free_mic_buffer', true, 'system');
        }
      }
    }

    // 3. Seed empty/low rooms outside peak hours
    let seededCount = 0;
    if (!isPeak && policy.seeding.enabled) {
      const candidates = this.policyEngine.prioritizeRoomsForSeeding(rooms, now);
      for (const room of candidates) {
        const currentBots = this._listBotsInRoom(room.id);
        const target = Math.min(policy.seeding.targetBotsPerEmptyRoom, policy.seeding.maxBotsPerRoom);
        const needed = Math.max(0, target - currentBots.length);
        if (needed === 0) continue;

        const idleBots = this._listIdleBots().slice(0, needed);
        for (const bot of idleBots) {
          await this._joinBotToRoom(bot, room.id, 'empty_room_seeding', 'system');
          seededCount++;

          if (policy.seeding.autoTakeMicOnJoin) {
            const latestRoom = await this.roomGateway.getRoomSnapshot(room.id);
            const botsOnMicCount = this._listBotsOnMicInRoom(room.id).length;
            const cooldownExp = bot.micYieldCooldowns.get(String(room.id)) || 0;
            const minRequiredFree = latestRoom.realUserCount > 0 ? policy.micYield.minFreeMicsBuffer : 0;

            if (
              now >= cooldownExp &&
              botsOnMicCount < policy.seeding.maxBotMicsPerRoom &&
              latestRoom.freeMics > minRequiredFree
            ) {
              await this._putBotOnMic(bot, room.id, null, 'auto_seed_mic', 'system');
            }
          }
        }
      }
    }

    return {
      isPeak,
      roomsEvaluated: rooms.length,
      seededCount,
      evacuatedCrowdBots,
    };
  }

  // ==================== Telemetry ====================

  async getTelemetry() {
    const now = this.clock();
    const rooms = await this.roomGateway.listRooms();
    const bots = this.listBots();
    const byState = {};
    for (const bot of bots) {
      byState[bot.state] = (byState[bot.state] || 0) + 1;
    }

    return {
      timestamp: now,
      isPeakHour: this.policyEngine.isPeakHour(now),
      policyEnabled: this.policyEngine.getPolicy().enabled,
      totals: {
        totalBots: bots.length,
        activeInRooms: bots.filter((b) => b.currentRoomId !== null).length,
        onMic: bots.filter((b) => b.state === ROBOT_STATES.ON_MIC).length,
        byState,
      },
      rooms: rooms.map((r) => ({
        ...r,
        loadLevel: this.policyEngine.classifyRoomLoad(r),
      })),
      bots,
      recentLogs: this.activityLogs.slice(-30),
    };
  }

  // ==================== Internal Helpers ====================

  async _joinBotToRoom(bot, roomId, reason, actorId) {
    await this.roomGateway.joinRoom(bot, roomId);
    bot.currentRoomId = String(roomId);
    bot.joinedRoomAt = this.clock();
    this._transition(bot, ROBOT_STATES.IN_ROOM_LISTENER, reason);
    await this._persistBot(bot);
    await this._recordLog({ botId: bot.id, roomId, actorId, actionType: 'BOT_JOIN_ROOM', reason });
  }

  async _putBotOnMic(bot, roomId, seatIndex, reason, actorId) {
    const res = await this.roomGateway.takeMic(bot, roomId, seatIndex);
    if (!res.ok) {
      await this._recordLog({
        botId: bot.id,
        roomId,
        actorId,
        actionType: 'BOT_MIC_UP_FAILED',
        reason: res.reason || 'failed',
      });
      return false;
    }
    bot.currentMicIndex = res.seatIndex;
    bot.tookMicAt = this.clock();
    this._transition(bot, ROBOT_STATES.ON_MIC, reason);
    await this._persistBot(bot);
    await this._recordLog({
      botId: bot.id,
      roomId,
      actorId,
      actionType: 'BOT_MIC_UP',
      reason,
      payload: { seatIndex: res.seatIndex },
    });
    return true;
  }

  async _yieldMic(bot, reason, applyCooldown, actorId) {
    if (bot.state !== ROBOT_STATES.ON_MIC) return;
    const roomId = bot.currentRoomId;
    const seatIndex = bot.currentMicIndex;
    this._transition(bot, ROBOT_STATES.YIELDING_MIC, reason);
    await this.roomGateway.leaveMic(bot, roomId, seatIndex);
    bot.currentMicIndex = null;
    bot.tookMicAt = null;

    if (applyCooldown) {
      const cd = this.policyEngine.getPolicy().micYield.reclaimCooldownMs;
      bot.micYieldCooldowns.set(String(roomId), this.clock() + cd);
    }

    this._transition(bot, ROBOT_STATES.IN_ROOM_LISTENER, `${reason}_completed`);
    await this._persistBot(bot);
    await this._recordLog({
      botId: bot.id,
      roomId,
      actorId,
      actionType: 'BOT_MIC_YIELD',
      reason,
      payload: { seatIndex },
    });
  }

  async _evacuateBot(bot, reason, actorId) {
    if (!bot.currentRoomId) return;
    const roomId = bot.currentRoomId;
    if (bot.state === ROBOT_STATES.ON_MIC) {
      await this.roomGateway.leaveMic(bot, roomId, bot.currentMicIndex);
      bot.currentMicIndex = null;
      bot.tookMicAt = null;
    }
    this._transition(bot, ROBOT_STATES.EVACUATING, reason);
    await this.roomGateway.leaveRoom(bot, roomId);
    bot.currentRoomId = null;
    bot.joinedRoomAt = null;
    this._transition(bot, ROBOT_STATES.IDLE, `${reason}_done`);
    await this._persistBot(bot);
    await this._recordLog({ botId: bot.id, roomId, actorId, actionType: 'BOT_EVACUATED', reason });
  }

  async _evacuateRoom(roomId, reason) {
    const botsInRoom = this._listBotsInRoom(roomId);
    this.policyEngine.markRoomEvacuated(roomId, this.clock());
    for (const bot of botsInRoom) {
      bot.manualLock = false;
      await this._evacuateBot(bot, reason, 'system');
    }
    await this._recordLog({
      roomId,
      actorId: 'system',
      actionType: 'ROOM_EVACUATED',
      reason,
      payload: { evacuatedCount: botsInRoom.length },
    });
    return botsInRoom.length;
  }

  async _sendBotMessage(bot, roomId, text, reason, actorId) {
    const now = this.clock();
    const res = await this.roomGateway.sendMessage(bot, roomId, text);
    bot.lastMessageAt = now;
    const key = String(roomId);
    const list = this.roomMessageHistory.get(key) || [];
    list.push({ botId: bot.id, text, sentAt: now });
    if (list.length > 50) list.shift();
    this.roomMessageHistory.set(key, list);

    await this._persistBot(bot);
    await this._recordLog({
      botId: bot.id,
      roomId,
      actorId,
      actionType: 'BOT_MESSAGE_SENT',
      reason,
      payload: { text },
    });
    return res;
  }

  _canBotSendMessage(roomId, bot, now) {
    const msgPolicy = this.policyEngine.getPolicy().messaging;
    if (!msgPolicy.enabled) return false;
    if (now - (bot.lastMessageAt || 0) < msgPolicy.minIntervalBetweenMessagesMs) return false;
    const recent = (this.roomMessageHistory.get(String(roomId)) || []).filter(
      (m) => now - m.sentAt <= 60_000
    );
    if (recent.length >= msgPolicy.maxMessagesPerRoomPerMinute) return false;
    if (msgPolicy.preventConsecutiveSameBot && recent.length > 0 && recent[recent.length - 1].botId === bot.id) {
      return false;
    }
    return true;
  }

  _listIdleBots() {
    return Array.from(this.bots.values()).filter(
      (b) => b.enabled && !b.manualLock && b.state === ROBOT_STATES.IDLE
    );
  }

  _listBotsInRoom(roomId) {
    return Array.from(this.bots.values()).filter((b) => b.currentRoomId === String(roomId));
  }

  _listBotsOnMicInRoom(roomId) {
    return Array.from(this.bots.values()).filter(
      (b) => b.currentRoomId === String(roomId) && b.state === ROBOT_STATES.ON_MIC && b.currentMicIndex !== null
    );
  }

  _requireBot(botId) {
    const bot = this.bots.get(String(botId));
    if (!bot) throw new Error(`Bot not found: ${botId}`);
    return bot;
  }

  _transition(bot, nextState, reason) {
    if (bot.state === nextState) return;
    const allowed = ALLOWED_TRANSITIONS[bot.state] || [];
    if (!allowed.includes(nextState)) {
      throw new Error(`Invalid state transition for ${bot.id}: ${bot.state} -> ${nextState}`);
    }
    bot.state = nextState;
    bot.updatedAt = this.clock();
    bot.lastTransitionReason = reason;
  }

  serializeBot(bot) {
    return {
      id: bot.id,
      displayName: bot.displayName,
      avatarUrl: bot.avatarUrl,
      persona: bot.persona,
      language: bot.language,
      priority: bot.priority,
      enabled: bot.enabled,
      isVirtual: true,
      state: bot.state,
      currentRoomId: bot.currentRoomId,
      currentMicIndex: bot.currentMicIndex,
      manualLock: bot.manualLock,
      lastTransitionReason: bot.lastTransitionReason,
      updatedAt: bot.updatedAt,
    };
  }

  // ==================== Dual Persistence (PostgreSQL / SQLite / Memory Fallback) ====================

  async _persistBot(bot) {
    if (!this.db) return;
    const sqlPg = `
      INSERT INTO robot_accounts
        (id, display_name, avatar_url, persona, language, priority, enabled, is_virtual, state, current_room_id, current_mic_index, manual_lock, last_message_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,1,$8,$9,$10,$11,$12)
      ON CONFLICT (id) DO UPDATE SET
        display_name = EXCLUDED.display_name,
        avatar_url = EXCLUDED.avatar_url,
        persona = EXCLUDED.persona,
        language = EXCLUDED.language,
        priority = EXCLUDED.priority,
        enabled = EXCLUDED.enabled,
        state = EXCLUDED.state,
        current_room_id = EXCLUDED.current_room_id,
        current_mic_index = EXCLUDED.current_mic_index,
        manual_lock = EXCLUDED.manual_lock,
        last_message_at = EXCLUDED.last_message_at,
        updated_at = CURRENT_TIMESTAMP
    `;
    const params = [
      bot.id,
      bot.displayName,
      bot.avatarUrl,
      bot.persona,
      bot.language,
      bot.priority,
      bot.enabled ? 1 : 0,
      bot.state,
      bot.currentRoomId,
      bot.currentMicIndex,
      bot.manualLock ? 1 : 0,
      bot.lastMessageAt,
    ];
    if (typeof this.db.query === 'function') {
      await this.db.query(sqlPg, params);
    } else if (typeof this.db.prepare === 'function') {
      const sqlSqlite = sqlPg.replace(/\$\d+/g, '?');
      this.db.prepare(sqlSqlite).run(...params);
    }
  }

  async _persistPolicy(policy, actorId) {
    if (!this.db) return;
    const sqlPg = `
      INSERT INTO robot_policies
        (policy_key, enabled, timezone_offset_hours, peak_hours_json, peak_hour_behavior, seeding_config_json, mic_yield_config_json, crowd_config_json, messaging_config_json, updated_by)
      VALUES ('global', $1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (policy_key) DO UPDATE SET
        enabled = EXCLUDED.enabled,
        timezone_offset_hours = EXCLUDED.timezone_offset_hours,
        peak_hours_json = EXCLUDED.peak_hours_json,
        peak_hour_behavior = EXCLUDED.peak_hour_behavior,
        seeding_config_json = EXCLUDED.seeding_config_json,
        mic_yield_config_json = EXCLUDED.mic_yield_config_json,
        crowd_config_json = EXCLUDED.crowd_config_json,
        messaging_config_json = EXCLUDED.messaging_config_json,
        updated_by = EXCLUDED.updated_by,
        updated_at = CURRENT_TIMESTAMP
    `;
    const params = [
      policy.enabled ? 1 : 0,
      policy.timezoneOffsetHours,
      JSON.stringify(policy.peakHours),
      policy.peakHourBehavior,
      JSON.stringify(policy.seeding),
      JSON.stringify(policy.micYield),
      JSON.stringify(policy.crowd),
      JSON.stringify(policy.messaging),
      String(actorId),
    ];
    if (typeof this.db.query === 'function') {
      await this.db.query(sqlPg, params);
    } else if (typeof this.db.prepare === 'function') {
      const sqlSqlite = sqlPg.replace(/\$\d+/g, '?');
      this.db.prepare(sqlSqlite).run(...params);
    }
  }

  async _recordLog({ botId = null, roomId = null, actorId = 'system', actionType, reason = '', payload = null }) {
    const entry = {
      logId: `log_${crypto.randomUUID().slice(0, 8)}`,
      botId,
      roomId,
      actorId,
      actionType,
      reason,
      payload,
      createdAt: this.clock(),
    };
    this.activityLogs.push(entry);
    if (this.activityLogs.length > 500) this.activityLogs.shift();

    if (this.eventBus && typeof this.eventBus.emit === 'function') {
      this.eventBus.emit('robot:activity', entry);
    }

    if (!this.db) return;
    const sqlPg = `
      INSERT INTO robot_activity_logs (log_id, bot_id, room_id, actor_id, action_type, reason, payload_json)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `;
    const params = [
      entry.logId,
      entry.botId,
      entry.roomId,
      entry.actorId,
      entry.actionType,
      entry.reason,
      payload ? JSON.stringify(payload) : null,
    ];
    if (typeof this.db.query === 'function') {
      await this.db.query(sqlPg, params);
    } else if (typeof this.db.prepare === 'function') {
      const sqlSqlite = sqlPg.replace(/\$\d+/g, '?');
      this.db.prepare(sqlSqlite).run(...params);
    }
  }
}
