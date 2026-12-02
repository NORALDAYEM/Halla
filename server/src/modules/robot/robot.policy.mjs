/**
 * Halaa Robot Policy & Intelligence Engine
 * Handles:
 *  1. Empty-room seeding prioritization
 *  2. Instant mic-yielding when a real user joins or requests a mic with 0 empty mics
 *  3. Peak-hour detection (timezone-aware, wrap-around safe) and evacuation rules
 *  4. Crowd detection and permanent room evacuation with cooldown + hysteresis
 */

export const ROOM_LOAD_LEVELS = Object.freeze({
  EMPTY: 'EMPTY',
  LOW: 'LOW',
  WARM: 'WARM',
  CROWDED: 'CROWDED',
});

export const DEFAULT_ROBOT_POLICY = Object.freeze({
  enabled: true,
  timezoneOffsetHours: 3,
  peakHours: [
    { startHour: 20, endHour: 1, label: 'Evening Peak' },
  ],
  peakHourBehavior: 'EVACUATE_ALL',
  seeding: {
    enabled: true,
    maxRealUsersForSeeding: 1,
    targetBotsPerEmptyRoom: 2,
    maxBotsPerRoom: 3,
    autoTakeMicOnJoin: true,
    maxBotMicsPerRoom: 2,
  },
  micYield: {
    enabled: true,
    minFreeMicsBuffer: 1,
    yieldImmediatelyOnRealUserJoin: true,
    yieldOnMicRequest: true,
    reclaimCooldownMs: 60_000,
  },
  crowd: {
    crowdExitRealUsers: 5,
    crowdExitOccupancyRatio: 0.6,
    reentryRealUsersMax: 1,
    roomEvacuationCooldownMs: 300_000,
  },
  messaging: {
    enabled: true,
    welcomeRealUserEnabled: true,
    minIntervalBetweenMessagesMs: 20_000,
    maxMessagesPerRoomPerMinute: 4,
    preventConsecutiveSameBot: true,
  },
});

export function mergeRobotPolicy(basePolicy = DEFAULT_ROBOT_POLICY, overrides = {}) {
  const safeOverrides = overrides && typeof overrides === 'object' ? overrides : {};
  return {
    ...basePolicy,
    ...safeOverrides,
    seeding: {
      ...basePolicy.seeding,
      ...(safeOverrides.seeding || {}),
    },
    micYield: {
      ...basePolicy.micYield,
      ...(safeOverrides.micYield || {}),
    },
    crowd: {
      ...basePolicy.crowd,
      ...(safeOverrides.crowd || {}),
    },
    messaging: {
      ...basePolicy.messaging,
      ...(safeOverrides.messaging || {}),
    },
    peakHours: Array.isArray(safeOverrides.peakHours)
      ? safeOverrides.peakHours.map((w) => ({
          startHour: Number(w.startHour),
          endHour: Number(w.endHour),
          label: String(w.label || 'Peak Window'),
        }))
      : basePolicy.peakHours.map((w) => ({ ...w })),
  };
}

export function validateRobotPolicy(policy) {
  const errors = [];
  if (!policy || typeof policy !== 'object') {
    return { valid: false, errors: ['Policy must be an object'] };
  }
  if (!Number.isFinite(policy.timezoneOffsetHours) || policy.timezoneOffsetHours < -12 || policy.timezoneOffsetHours > 14) {
    errors.push('timezoneOffsetHours must be between -12 and 14');
  }
  if (!['EVACUATE_ALL', 'BLOCK_NEW_ONLY'].includes(policy.peakHourBehavior)) {
    errors.push('peakHourBehavior must be EVACUATE_ALL or BLOCK_NEW_ONLY');
  }
  for (const win of policy.peakHours || []) {
    if (!Number.isInteger(win.startHour) || win.startHour < 0 || win.startHour > 23) {
      errors.push('peakHours.startHour must be an integer between 0 and 23');
    }
    if (!Number.isInteger(win.endHour) || win.endHour < 0 || win.endHour > 23) {
      errors.push('peakHours.endHour must be an integer between 0 and 23');
    }
  }
  if ((policy.crowd?.crowdExitRealUsers ?? 0) < 1) {
    errors.push('crowd.crowdExitRealUsers must be >= 1');
  }
  if ((policy.crowd?.crowdExitOccupancyRatio ?? 0) <= 0 || (policy.crowd?.crowdExitOccupancyRatio ?? 0) > 1) {
    errors.push('crowd.crowdExitOccupancyRatio must be in (0, 1]');
  }
  if ((policy.seeding?.targetBotsPerEmptyRoom ?? -1) < 0) {
    errors.push('seeding.targetBotsPerEmptyRoom must be >= 0');
  }
  if ((policy.micYield?.minFreeMicsBuffer ?? -1) < 0) {
    errors.push('micYield.minFreeMicsBuffer must be >= 0');
  }
  return { valid: errors.length === 0, errors };
}

export class RobotPolicyEngine {
  constructor(initialPolicy = {}) {
    this.policy = mergeRobotPolicy(DEFAULT_ROBOT_POLICY, initialPolicy);
    this.evacuatedRooms = new Map();
  }

  getPolicy() {
    return mergeRobotPolicy(this.policy, {});
  }

  updatePolicy(overrides = {}) {
    const candidate = mergeRobotPolicy(this.policy, overrides);
    const check = validateRobotPolicy(candidate);
    if (!check.valid) {
      throw new Error(`Invalid robot policy: ${check.errors.join('; ')}`);
    }
    this.policy = candidate;
    return this.getPolicy();
  }

  isPeakHour(nowMs = Date.now()) {
    const offsetMs = (this.policy.timezoneOffsetHours || 0) * 3_600_000;
    const localDate = new Date(nowMs + offsetMs);
    const hour = localDate.getUTCHours();

    for (const win of this.policy.peakHours || []) {
      const { startHour, endHour } = win;
      if (startHour === endHour) continue;
      if (startHour < endHour) {
        if (hour >= startHour && hour < endHour) return true;
      } else {
        if (hour >= startHour || hour < endHour) return true;
      }
    }
    return false;
  }

  classifyRoomLoad(room) {
    const realUsers = Math.max(0, Number(room?.realUserCount || 0));
    const maxCapacity = Math.max(1, Number(room?.maxCapacity || 20));
    const ratio = realUsers / maxCapacity;

    if (
      realUsers >= this.policy.crowd.crowdExitRealUsers ||
      ratio >= this.policy.crowd.crowdExitOccupancyRatio
    ) {
      return ROOM_LOAD_LEVELS.CROWDED;
    }
    if (realUsers === 0) return ROOM_LOAD_LEVELS.EMPTY;
    if (realUsers <= this.policy.seeding.maxRealUsersForSeeding) return ROOM_LOAD_LEVELS.LOW;
    return ROOM_LOAD_LEVELS.WARM;
  }

  markRoomEvacuated(roomId, nowMs = Date.now()) {
    const cooldownMs = Math.max(0, Number(this.policy.crowd.roomEvacuationCooldownMs || 300_000));
    this.evacuatedRooms.set(String(roomId), {
      evacuatedAt: nowMs,
      cooldownUntil: nowMs + cooldownMs,
    });
  }

  canSeedRoom(room, nowMs = Date.now()) {
    if (!this.policy.enabled || !this.policy.seeding.enabled) return false;
    if (this.isPeakHour(nowMs)) return false;

    const key = String(room.id);
    const record = this.evacuatedRooms.get(key);
    if (record) {
      if (nowMs < record.cooldownUntil) return false;
      if (Number(room.realUserCount || 0) > this.policy.crowd.reentryRealUsersMax) {
        return false;
      }
      this.evacuatedRooms.delete(key);
    }

    const load = this.classifyRoomLoad(room);
    return load === ROOM_LOAD_LEVELS.EMPTY || load === ROOM_LOAD_LEVELS.LOW;
  }

  prioritizeRoomsForSeeding(rooms, nowMs = Date.now()) {
    return (rooms || [])
      .filter((r) => this.canSeedRoom(r, nowMs))
      .sort((a, b) => {
        const realDiff = (a.realUserCount || 0) - (b.realUserCount || 0);
        if (realDiff !== 0) return realDiff;
        return (a.botCount || 0) - (b.botCount || 0);
      });
  }

  selectBotsToYieldMic(room, botsOnMic, triggerType = 'TICK') {
    if (!this.policy.micYield.enabled || !Array.isArray(botsOnMic) || botsOnMic.length === 0) {
      return [];
    }

    const totalMics = Math.max(1, Number(room?.totalMics || 5));
    const occupiedMics = Math.max(0, Number(room?.occupiedMics || 0));
    const freeMics = Math.max(0, totalMics - occupiedMics);
    const hasRealUsers = Number(room?.realUserCount || 0) > 0;

    let requiredFreeMics = 0;
    if (triggerType === 'REAL_USER_MIC_REQUEST' && this.policy.micYield.yieldOnMicRequest) {
      requiredFreeMics = Math.max(1, this.policy.micYield.minFreeMicsBuffer);
    } else if (triggerType === 'REAL_USER_JOINED' && this.policy.micYield.yieldImmediatelyOnRealUserJoin) {
      requiredFreeMics = Math.max(1, this.policy.micYield.minFreeMicsBuffer);
    } else if (hasRealUsers) {
      requiredFreeMics = this.policy.micYield.minFreeMicsBuffer;
    }

    const deficit = Math.max(0, requiredFreeMics - freeMics);
    if (deficit === 0) return [];

    const ranked = [...botsOnMic]
      .filter((bot) => !bot.manualLock)
      .sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        return (a.tookMicAt || 0) - (b.tookMicAt || 0);
      });

    return ranked.slice(0, deficit);
  }
}
