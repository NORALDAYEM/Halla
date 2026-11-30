import crypto from 'node:crypto';
import { HALLA_DOMAIN_EVENTS } from '../../platform/event-bus.mjs';

export const DEFAULT_VALID_THEME = Object.freeze({
  themeId: 'halla_default_glass_purple',
  name: 'Halla Royal Purple Glassmorphism',
  version: '2.6.0',
  approved: true,
  palette: { primary: '#7C4DFF', accent: '#D8B4FE', surfaceOpacity: 0.6 },
  storageKey: 'themes/v2/halla_default_glass_purple.json',
});

export class HallaThemeEngineService {
  constructor({ eventBus = null } = {}) {
    this.eventBus = eventBus;
    this.themes = new Map([[DEFAULT_VALID_THEME.themeId, { ...DEFAULT_VALID_THEME }]]);
    this.activeRoomThemes = new Map();
    this.lastValidThemeId = DEFAULT_VALID_THEME.themeId;
  }
  computeChecksum(payload) {
    return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }
  registerThemePackage({ themeId, name, version = '1.0.0', palette, storageKey, expectedSha256 = null }) {
    if (!themeId || !name || !palette || typeof palette !== 'object') {
      const err = new Error('Invalid theme package: themeId, name, and palette are required');
      err.code = 'INVALID_THEME_PACKAGE';
      throw err;
    }
    const corePayload = { themeId, name, version, palette };
    const actualSha256 = this.computeChecksum(corePayload);
    if (expectedSha256 && expectedSha256 !== actualSha256) {
      const err = new Error(`Theme package integrity check failed for '${themeId}'`);
      err.code = 'THEME_CHECKSUM_MISMATCH';
      throw err;
    }
    const record = { ...corePayload, storageKey: storageKey || `themes/v1/${themeId}.json`, sha256: actualSha256, approved: true, updatedAt: new Date().toISOString() };
    this.themes.set(themeId, record);
    this.lastValidThemeId = themeId;
    return record;
  }
  async activateThemeForRoom({ roomId, themeId, actor = 'system' }) {
    const theme = this.themes.get(themeId);
    if (!theme) {
      return { activated: false, fallbackApplied: true, roomId, theme: this.getLastValidTheme(), reason: `Theme '${themeId}' not found; reverted to last valid theme` };
    }
    this.activeRoomThemes.set(roomId, theme.themeId);
    if (this.eventBus) {
      await this.eventBus.publish({ type: HALLA_DOMAIN_EVENTS.THEME_ACTIVATED, sourceModule: 'theme_engine', payload: { roomId, themeId: theme.themeId, version: theme.version, actor } });
    }
    return { activated: true, fallbackApplied: false, roomId, theme };
  }
  resolveRoomTheme(roomId) {
    const assignedId = this.activeRoomThemes.get(roomId);
    if (assignedId && this.themes.has(assignedId)) return { fallbackApplied: false, theme: this.themes.get(assignedId) };
    return { fallbackApplied: true, theme: this.getLastValidTheme() };
  }
  getLastValidTheme() { return this.themes.get(this.lastValidThemeId) || { ...DEFAULT_VALID_THEME }; }
  listThemes() { return Array.from(this.themes.values()); }
}
