import { HALLA_DOMAIN_EVENTS } from '../../platform/event-bus.mjs';

export class HallaLevelsVipService {
  constructor({ eventBus = null } = {}) {
    this.eventBus = eventBus;
    this.profiles = new Map();
  }
  _ensure(userId) {
    if (!this.profiles.has(userId)) {
      this.profiles.set(userId, { userId, xp: 0, level: 1, vipTier: 0, achievements: [], updatedAt: new Date().toISOString() });
    }
    return this.profiles.get(userId);
  }
  getProfile(userId) { return { ...this._ensure(userId) }; }
  async addExperience({ userId, xpDelta }) {
    const delta = Number(xpDelta);
    if (!userId || !Number.isFinite(delta) || delta <= 0) throw new Error('Valid userId and positive xpDelta are required');
    const profile = this._ensure(userId);
    const oldLevel = profile.level;
    profile.xp += delta;
    profile.level = Math.max(1, Math.floor(profile.xp / 1000) + 1);
    profile.updatedAt = new Date().toISOString();
    if (profile.level > oldLevel && this.eventBus) {
      await this.eventBus.publish({ type: HALLA_DOMAIN_EVENTS.LEVEL_UPGRADED, sourceModule: 'level', payload: { userId, oldLevel, newLevel: profile.level, totalXp: profile.xp } });
    }
    return { ...profile, leveledUp: profile.level > oldLevel };
  }
  setVipTier(userId, vipTier) {
    const profile = this._ensure(userId);
    profile.vipTier = Math.max(0, Number(vipTier) || 0);
    profile.updatedAt = new Date().toISOString();
    return { ...profile };
  }
  unlockAchievement(userId, achievementId) {
    const profile = this._ensure(userId);
    if (!profile.achievements.includes(achievementId)) { profile.achievements.push(achievementId); profile.updatedAt = new Date().toISOString(); }
    return { ...profile };
  }
}
