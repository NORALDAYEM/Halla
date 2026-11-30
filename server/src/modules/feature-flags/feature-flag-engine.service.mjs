import crypto from 'node:crypto';

export class HallaFeatureFlagEngine {
  constructor() {
    this.flags = new Map();
    this.remoteContent = {
      giftsCatalogVersion: 1,
      badgesCatalogVersion: 1,
      themesCatalogVersion: 1,
      seasonalCampaign: null,
      roomDefaults: { maxSeats: 5, chatOpacity: 0.6 },
      pricingTable: {},
      rewardsConfig: {},
    };
  }
  setFlag({ key, enabled = false, rolloutPercentage = 100, allowedUserIds = [], requiresAppUpdate = false, minAppVersion = '3.0.0', description = '' }) {
    if (!key) throw new Error('Feature flag key is required');
    const pct = Math.max(0, Math.min(100, Number(rolloutPercentage)));
    const flag = { key, enabled: Boolean(enabled), rolloutPercentage: pct, allowedUserIds: Array.from(new Set(allowedUserIds)), requiresAppUpdate: Boolean(requiresAppUpdate), minAppVersion, description, updatedAt: new Date().toISOString() };
    this.flags.set(key, flag);
    return flag;
  }
  _bucketForUser(flagKey, userId) {
    const hash = crypto.createHash('sha256').update(`${flagKey}:${userId}`).digest();
    return hash.readUInt16BE(0) % 100;
  }
  evaluateFlag(key, { userId = null, appVersion = '3.2.0' } = {}) {
    const flag = this.flags.get(key);
    if (!flag) return { key, active: false, reason: 'FLAG_NOT_FOUND' };
    if (!flag.enabled) return { key, active: false, reason: 'FLAG_DISABLED' };
    if (flag.requiresAppUpdate && String(appVersion) < String(flag.minAppVersion)) {
      return { key, active: false, requiresAppUpdate: true, minAppVersion: flag.minAppVersion, reason: 'APP_BINARY_UPDATE_REQUIRED' };
    }
    if (userId && flag.allowedUserIds.includes(userId)) return { key, active: true, reason: 'TARGETED_COHORT' };
    if (flag.rolloutPercentage >= 100) return { key, active: true, reason: 'FULL_ROLLOUT' };
    if (!userId) return { key, active: false, reason: 'USER_ID_REQUIRED_FOR_GRADUAL_ROLLOUT' };
    const bucket = this._bucketForUser(key, userId);
    const active = bucket < flag.rolloutPercentage;
    return { key, active, bucket, rolloutPercentage: flag.rolloutPercentage, reason: active ? 'GRADUAL_ROLLOUT_MATCH' : 'GRADUAL_ROLLOUT_EXCLUDED' };
  }
  updateRemoteContent(patch = {}) {
    this.remoteContent = { ...this.remoteContent, ...patch, updatedAt: new Date().toISOString() };
    return { ...this.remoteContent };
  }
  getSnapshot({ userId = null, appVersion = '3.2.0' } = {}) {
    const evaluated = {};
    for (const key of this.flags.keys()) evaluated[key] = this.evaluateFlag(key, { userId, appVersion });
    return { flags: evaluated, remoteContent: { ...this.remoteContent } };
  }
}
