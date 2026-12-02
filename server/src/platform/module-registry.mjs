export const HALLA_APP_VERSION = '3.2.0';

export const MODULE_DOMAINS = Object.freeze({
  CORE: 'core',
  VOICE_ROOMS: 'voice_rooms',
  FINANCE_COMMERCE: 'finance_commerce',
  DESIGN_APPEARANCE: 'design_appearance',
  SOCIAL: 'social',
  GAMES_LEVELS: 'games_levels',
  ADMIN_OPERATIONS: 'admin_operations',
});

const INITIAL_MODULES_SPEC = [
  { id: 'core', name: 'Core Module', domain: MODULE_DOMAINS.CORE, version: '2.0.0', schema: 'core', critical: true, dependencies: [] },
  { id: 'authentication', name: 'Authentication Module', domain: MODULE_DOMAINS.CORE, version: '2.1.0', schema: 'authentication', critical: true, dependencies: ['core', 'security'] },
  { id: 'user', name: 'User Module', domain: MODULE_DOMAINS.CORE, version: '2.0.0', schema: 'users', critical: true, dependencies: ['core', 'authentication'] },
  { id: 'profile', name: 'Profile Module', domain: MODULE_DOMAINS.CORE, version: '1.8.0', schema: 'users', critical: false, dependencies: ['user', 'asset'] },
  { id: 'security', name: 'Security Module', domain: MODULE_DOMAINS.CORE, version: '2.2.0', schema: 'security', critical: true, dependencies: ['core', 'audit'] },
  { id: 'permission', name: 'Permission Module', domain: MODULE_DOMAINS.CORE, version: '2.1.0', schema: 'security', critical: true, dependencies: ['core', 'security'] },
  { id: 'session', name: 'Session Module', domain: MODULE_DOMAINS.CORE, version: '1.9.0', schema: 'authentication', critical: true, dependencies: ['authentication', 'security'] },
  { id: 'settings', name: 'Settings Module', domain: MODULE_DOMAINS.CORE, version: '1.6.0', schema: 'core', critical: false, dependencies: ['core', 'feature_flag'] },
  { id: 'update', name: 'Update Module', domain: MODULE_DOMAINS.CORE, version: '1.7.0', schema: 'core', critical: false, dependencies: ['core', 'settings'] },
  { id: 'room', name: 'Room Module', domain: MODULE_DOMAINS.VOICE_ROOMS, version: '2.3.0', schema: 'rooms', critical: false, dependencies: ['core', 'user', 'room_permission'] },
  { id: 'voice', name: 'Voice Module', domain: MODULE_DOMAINS.VOICE_ROOMS, version: '1.5.0', schema: 'voice', critical: false, dependencies: ['core', 'room', 'security'] },
  { id: 'seat', name: 'Seat Module', domain: MODULE_DOMAINS.VOICE_ROOMS, version: '1.4.0', schema: 'rooms', critical: false, dependencies: ['room', 'voice', 'room_permission'] },
  { id: 'room_chat', name: 'Room Chat Module', domain: MODULE_DOMAINS.VOICE_ROOMS, version: '1.5.0', schema: 'rooms', critical: false, dependencies: ['room', 'room_moderation'] },
  { id: 'room_permission', name: 'Room Permission Module', domain: MODULE_DOMAINS.VOICE_ROOMS, version: '1.6.0', schema: 'rooms', critical: false, dependencies: ['permission'] },
  { id: 'room_moderation', name: 'Room Moderation Module', domain: MODULE_DOMAINS.VOICE_ROOMS, version: '1.5.0', schema: 'rooms', critical: false, dependencies: ['room', 'room_permission', 'audit'] },
  { id: 'room_theme', name: 'Room Theme Module', domain: MODULE_DOMAINS.VOICE_ROOMS, version: '2.6.0', schema: 'themes', critical: false, dependencies: ['room', 'theme_engine'] },
  { id: 'room_effect', name: 'Room Effect Module', domain: MODULE_DOMAINS.VOICE_ROOMS, version: '1.3.0', schema: 'themes', critical: false, dependencies: ['room', 'animation'] },
  { id: 'room_ranking', name: 'Room Ranking Module', domain: MODULE_DOMAINS.VOICE_ROOMS, version: '1.2.0', schema: 'rooms', critical: false, dependencies: ['room', 'ranking'] },
  { id: 'room_event', name: 'Room Event Module', domain: MODULE_DOMAINS.VOICE_ROOMS, version: '1.2.0', schema: 'rooms', critical: false, dependencies: ['room', 'notification'] },
  { id: 'room_music', name: 'Room Music Module', domain: MODULE_DOMAINS.VOICE_ROOMS, version: '1.3.0', schema: 'voice', critical: false, dependencies: ['room', 'voice', 'asset'] },
  { id: 'wallet', name: 'Wallet Module', domain: MODULE_DOMAINS.FINANCE_COMMERCE, version: '1.8.0', schema: 'wallet', critical: true, dependencies: ['core', 'user', 'security', 'currency'] },
  { id: 'currency', name: 'Currency Module', domain: MODULE_DOMAINS.FINANCE_COMMERCE, version: '1.4.0', schema: 'wallet', critical: true, dependencies: ['core'] },
  { id: 'transaction', name: 'Transaction Module', domain: MODULE_DOMAINS.FINANCE_COMMERCE, version: '1.9.0', schema: 'transactions', critical: true, dependencies: ['wallet', 'audit'] },
  { id: 'recharge', name: 'Recharge Module', domain: MODULE_DOMAINS.FINANCE_COMMERCE, version: '1.5.0', schema: 'transactions', critical: false, dependencies: ['wallet', 'payment', 'transaction'] },
  { id: 'payment', name: 'Payment Module', domain: MODULE_DOMAINS.FINANCE_COMMERCE, version: '1.5.0', schema: 'transactions', critical: false, dependencies: ['security', 'transaction'] },
  { id: 'gift', name: 'Gift Module', domain: MODULE_DOMAINS.FINANCE_COMMERCE, version: '3.1.0', schema: 'gifts', critical: false, dependencies: ['wallet', 'transaction', 'animation', 'room'] },
  { id: 'store', name: 'Store Module', domain: MODULE_DOMAINS.FINANCE_COMMERCE, version: '1.6.0', schema: 'gifts', critical: false, dependencies: ['wallet', 'transaction', 'inventory'] },
  { id: 'inventory', name: 'Inventory Module', domain: MODULE_DOMAINS.FINANCE_COMMERCE, version: '1.5.0', schema: 'users', critical: false, dependencies: ['user', 'asset'] },
  { id: 'commission', name: 'Commission Module', domain: MODULE_DOMAINS.FINANCE_COMMERCE, version: '1.3.0', schema: 'transactions', critical: false, dependencies: ['transaction', 'agency'] },
  { id: 'reward', name: 'Reward Module', domain: MODULE_DOMAINS.FINANCE_COMMERCE, version: '1.4.0', schema: 'transactions', critical: false, dependencies: ['wallet', 'transaction'] },
  { id: 'settlement', name: 'Settlement Module', domain: MODULE_DOMAINS.FINANCE_COMMERCE, version: '1.3.0', schema: 'transactions', critical: false, dependencies: ['wallet', 'transaction', 'commission', 'audit'] },
  { id: 'theme_engine', name: 'Theme Engine Module', domain: MODULE_DOMAINS.DESIGN_APPEARANCE, version: '2.6.0', schema: 'themes', critical: false, dependencies: ['core', 'asset'] },
  { id: 'background', name: 'Background Module', domain: MODULE_DOMAINS.DESIGN_APPEARANCE, version: '1.4.0', schema: 'themes', critical: false, dependencies: ['theme_engine', 'asset'] },
  { id: 'frame', name: 'Frame Module', domain: MODULE_DOMAINS.DESIGN_APPEARANCE, version: '1.3.0', schema: 'themes', critical: false, dependencies: ['asset', 'inventory'] },
  { id: 'badge', name: 'Badge Module', domain: MODULE_DOMAINS.DESIGN_APPEARANCE, version: '1.4.0', schema: 'themes', critical: false, dependencies: ['asset', 'user'] },
  { id: 'animation', name: 'Animation Module', domain: MODULE_DOMAINS.DESIGN_APPEARANCE, version: '1.5.0', schema: 'themes', critical: false, dependencies: ['asset'] },
  { id: 'entrance_effect', name: 'Entrance Effect Module', domain: MODULE_DOMAINS.DESIGN_APPEARANCE, version: '1.3.0', schema: 'themes', critical: false, dependencies: ['animation', 'inventory'] },
  { id: 'avatar', name: 'Avatar Module', domain: MODULE_DOMAINS.DESIGN_APPEARANCE, version: '1.3.0', schema: 'themes', critical: false, dependencies: ['profile', 'asset'] },
  { id: 'chat_bubble', name: 'Chat Bubble Module', domain: MODULE_DOMAINS.DESIGN_APPEARANCE, version: '1.2.0', schema: 'themes', critical: false, dependencies: ['theme_engine', 'inventory'] },
  { id: 'asset', name: 'Asset Module', domain: MODULE_DOMAINS.DESIGN_APPEARANCE, version: '1.6.0', schema: 'themes', critical: false, dependencies: ['core'] },
  { id: 'seasonal_content', name: 'Seasonal Content Module', domain: MODULE_DOMAINS.DESIGN_APPEARANCE, version: '1.2.0', schema: 'themes', critical: false, dependencies: ['theme_engine', 'feature_flag'] },
  { id: 'friend', name: 'Friend Module', domain: MODULE_DOMAINS.SOCIAL, version: '1.4.0', schema: 'social', critical: false, dependencies: ['user', 'blocking'] },
  { id: 'follow', name: 'Follow Module', domain: MODULE_DOMAINS.SOCIAL, version: '1.4.0', schema: 'social', critical: false, dependencies: ['user', 'blocking'] },
  { id: 'private_chat', name: 'Private Chat Module', domain: MODULE_DOMAINS.SOCIAL, version: '1.5.0', schema: 'social', critical: false, dependencies: ['user', 'blocking', 'notification'] },
  { id: 'group_chat', name: 'Group Chat Module', domain: MODULE_DOMAINS.SOCIAL, version: '1.3.0', schema: 'social', critical: false, dependencies: ['user', 'blocking', 'notification'] },
  { id: 'family', name: 'Family Module', domain: MODULE_DOMAINS.SOCIAL, version: '1.3.0', schema: 'social', critical: false, dependencies: ['user', 'room', 'ranking'] },
  { id: 'agency', name: 'Agency Module', domain: MODULE_DOMAINS.SOCIAL, version: '1.4.0', schema: 'social', critical: false, dependencies: ['user', 'audit'] },
  { id: 'social_feed', name: 'Social Feed Module', domain: MODULE_DOMAINS.SOCIAL, version: '1.2.0', schema: 'social', critical: false, dependencies: ['user', 'asset', 'blocking'] },
  { id: 'blocking', name: 'Blocking Module', domain: MODULE_DOMAINS.SOCIAL, version: '1.4.0', schema: 'social', critical: false, dependencies: ['user', 'security'] },
  { id: 'game_engine', name: 'Game Engine Module', domain: MODULE_DOMAINS.GAMES_LEVELS, version: '1.2.0', schema: 'games', critical: false, dependencies: ['core', 'wallet', 'reward'] },
  { id: 'game_catalog', name: 'Game Catalog Module', domain: MODULE_DOMAINS.GAMES_LEVELS, version: '1.2.0', schema: 'games', critical: false, dependencies: ['game_engine', 'feature_flag'] },
  { id: 'game_session', name: 'Game Session Module', domain: MODULE_DOMAINS.GAMES_LEVELS, version: '1.2.0', schema: 'games', critical: false, dependencies: ['game_engine', 'room'] },
  { id: 'level', name: 'Level Module', domain: MODULE_DOMAINS.GAMES_LEVELS, version: '1.5.0', schema: 'games', critical: false, dependencies: ['user', 'experience'] },
  { id: 'experience', name: 'Experience Module', domain: MODULE_DOMAINS.GAMES_LEVELS, version: '1.5.0', schema: 'games', critical: false, dependencies: ['user'] },
  { id: 'vip', name: 'VIP Module', domain: MODULE_DOMAINS.GAMES_LEVELS, version: '1.4.0', schema: 'games', critical: false, dependencies: ['user', 'wallet', 'badge'] },
  { id: 'achievement', name: 'Achievement Module', domain: MODULE_DOMAINS.GAMES_LEVELS, version: '1.2.0', schema: 'games', critical: false, dependencies: ['user', 'badge', 'reward'] },
  { id: 'ranking', name: 'Ranking Module', domain: MODULE_DOMAINS.GAMES_LEVELS, version: '1.4.0', schema: 'games', critical: false, dependencies: ['user', 'level'] },
  { id: 'competition', name: 'Competition Module', domain: MODULE_DOMAINS.GAMES_LEVELS, version: '1.2.0', schema: 'games', critical: false, dependencies: ['ranking', 'reward'] },
  { id: 'admin', name: 'Admin Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '2.4.0', schema: 'administration', critical: true, dependencies: ['core', 'authentication', 'permission', 'audit'] },
  { id: 'server_management', name: 'Server Management Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '1.3.0', schema: 'administration', critical: false, dependencies: ['admin', 'monitoring'] },
  { id: 'database_management', name: 'Database Management Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '1.3.0', schema: 'administration', critical: true, dependencies: ['admin', 'monitoring'] },
  { id: 'backup', name: 'Backup Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '1.5.0', schema: 'administration', critical: true, dependencies: ['admin', 'database_management'] },
  { id: 'recovery', name: 'Recovery Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '1.4.0', schema: 'administration', critical: true, dependencies: ['admin', 'backup', 'audit'] },
  { id: 'monitoring', name: 'Monitoring Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '1.5.0', schema: 'administration', critical: false, dependencies: ['core'] },
  { id: 'audit', name: 'Audit Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '2.0.0', schema: 'administration', critical: true, dependencies: ['core'] },
  { id: 'report', name: 'Report Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '1.3.0', schema: 'administration', critical: false, dependencies: ['admin', 'analytics'] },
  { id: 'analytics', name: 'Analytics Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '1.3.0', schema: 'administration', critical: false, dependencies: ['core'] },
  { id: 'notification', name: 'Notification Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '1.5.0', schema: 'notifications', critical: false, dependencies: ['core', 'user'] },
  { id: 'support', name: 'Support Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '1.2.0', schema: 'administration', critical: false, dependencies: ['user', 'admin', 'notification'] },
  { id: 'complaint', name: 'Complaint Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '1.3.0', schema: 'administration', critical: false, dependencies: ['user', 'admin', 'audit'] },
  { id: 'maintenance', name: 'Maintenance Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '1.4.0', schema: 'administration', critical: false, dependencies: ['admin', 'feature_flag'] },
  { id: 'feature_flag', name: 'Feature Flag Module', domain: MODULE_DOMAINS.ADMIN_OPERATIONS, version: '1.6.0', schema: 'administration', critical: true, dependencies: ['core', 'audit'] },
];

function parseSemver(version) {
  const match = String(version || '').trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

export class HallaModuleRegistry {
  constructor() {
    this.appVersion = HALLA_APP_VERSION;
    this.modules = new Map();
    this.compatibilityMatrix = new Map();
    this.versionHistory = new Map(); this.runtimeHealth = { dbConnected: null, outbox: null, dlq: null, updatedAt: null };
    const now = new Date().toISOString();
    for (const spec of INITIAL_MODULES_SPEC) {
      this.modules.set(spec.id, {
        ...spec, status: 'active', enabled: true, maintenanceMode: false, experimentalEnabled: false,
        connectionStatus: 'connected', databaseStatus: 'healthy', testsStatus: 'verified', backupStatus: 'ready',
        lastUpdated: now, config: {}, metrics: { operations: 0, errors: 0, totalLatencyMs: 0, avgLatencyMs: 0 }, errorLog: [],
      });
      this.versionHistory.set(spec.id, [spec.version]);
      const parsed = parseSemver(spec.version);
      this.compatibilityMatrix.set(spec.id, {
        minCompatibleVersion: `${parsed.major}.0.0`, maxCompatibleVersion: `${parsed.major}.99.99`,
        currentVersion: spec.version, supportedMobileAppMin: '3.0.0',
      });
    }
  } syncRuntimeHealth({ dbConnected = null, outboxSnapshot = null, eventBusStatus = null } = {}) { this.runtimeHealth = { dbConnected, outbox: outboxSnapshot, dlq: { eventBusDeadLetters: eventBusStatus?.deadLetterCount ?? eventBusStatus?.dlqCount ?? 0, outboxDeadLetters: outboxSnapshot?.deadLetterCount ?? 0 }, updatedAt: new Date().toISOString() }; if (typeof dbConnected === 'boolean') { for (const mod of this.modules.values()) { mod.databaseStatus = dbConnected ? 'connected' : 'disconnected'; } } return this.runtimeHealth; }
  getModule(moduleId) { return this.modules.get(moduleId) || null; }
  getDependents(moduleId) {
    const out = [];
    for (const mod of this.modules.values()) { if (mod.dependencies.includes(moduleId)) out.push(mod.id); }
    return out;
  }
  listModules({ domain } = {}) {
    const items = [];
    for (const mod of this.modules.values()) {
      if (domain && mod.domain !== domain) continue;
      items.push({
        id: mod.id, name: mod.name, domain: mod.domain, version: mod.version, schema: mod.schema, critical: mod.critical,
        status: mod.status, enabled: mod.enabled, maintenanceMode: mod.maintenanceMode, experimentalEnabled: mod.experimentalEnabled,
        connectionStatus: mod.connectionStatus, databaseStatus: mod.databaseStatus, testsStatus: mod.testsStatus,
        backupStatus: mod.backupStatus, lastUpdated: mod.lastUpdated, dependencies: [...mod.dependencies],
        dependents: this.getDependents(mod.id),
        metrics: { operations: mod.metrics.operations, errors: mod.metrics.errors, avgLatencyMs: mod.metrics.avgLatencyMs },
      });
    }
    return items;
  }
  getModuleControlCenterSnapshot() {
    const modules = this.listModules();
    const domainsSummary = {};
    for (const mod of modules) domainsSummary[mod.domain] = (domainsSummary[mod.domain] || 0) + 1;
    return {
      applicationVersion: this.appVersion, totalModules: modules.length,
      activeModules: modules.filter((m) => m.status === 'active').length,
      maintenanceModules: modules.filter((m) => m.maintenanceMode).length,
      disabledModules: modules.filter((m) => !m.enabled).length,
      domainsSummary, modules, runtimeHealth: this.runtimeHealth,
    };
  }
  recordOperation(moduleId, { latencyMs = 0, error = null } = {}) {
    const mod = this.modules.get(moduleId);
    if (!mod) return;
    mod.metrics.operations += 1;
    mod.metrics.totalLatencyMs += Math.max(0, Number(latencyMs) || 0);
    mod.metrics.avgLatencyMs = Number((mod.metrics.totalLatencyMs / mod.metrics.operations).toFixed(2));
    if (error) {
      mod.metrics.errors += 1;
      mod.errorLog.unshift({ timestamp: new Date().toISOString(), message: error instanceof Error ? error.message : String(error) });
      if (mod.errorLog.length > 50) mod.errorLog.length = 50;
    }
  }
  disableModule(moduleId, { actor = 'system', reason = '' } = {}) {
    const mod = this.modules.get(moduleId);
    if (!mod) throw new Error(`Module not found: ${moduleId}`);
    if (mod.critical) { const err = new Error(`Cannot disable critical core/control module: ${moduleId}`); err.code = 'CRITICAL_MODULE_PROTECTED'; throw err; }
    mod.enabled = false; mod.status = 'disabled'; mod.lastUpdated = new Date().toISOString();
    return { moduleId, status: mod.status, enabled: mod.enabled, actor, reason };
  }
  enableModule(moduleId, { actor = 'system' } = {}) {
    const mod = this.modules.get(moduleId);
    if (!mod) throw new Error(`Module not found: ${moduleId}`);
    mod.enabled = true; mod.maintenanceMode = false; mod.status = 'active'; mod.lastUpdated = new Date().toISOString();
    return { moduleId, status: mod.status, enabled: mod.enabled, actor };
  }
  setMaintenanceMode(moduleId, enabled, { actor = 'system', reason = '' } = {}) {
    const mod = this.modules.get(moduleId);
    if (!mod) throw new Error(`Module not found: ${moduleId}`);
    if (enabled && (mod.id === 'admin' || mod.id === 'authentication' || mod.id === 'security')) {
      const err = new Error(`Cannot put critical administrative/security module into maintenance: ${moduleId}`);
      err.code = 'CRITICAL_MODULE_PROTECTED'; throw err;
    }
    mod.maintenanceMode = Boolean(enabled);
    mod.status = mod.maintenanceMode ? 'maintenance' : (mod.enabled ? 'active' : 'disabled');
    mod.lastUpdated = new Date().toISOString();
    return { moduleId, status: mod.status, maintenanceMode: mod.maintenanceMode, actor, reason };
  }
  toggleExperimentalFeature(moduleId, enabled) {
    const mod = this.modules.get(moduleId);
    if (!mod) throw new Error(`Module not found: ${moduleId}`);
    mod.experimentalEnabled = Boolean(enabled); mod.lastUpdated = new Date().toISOString();
    return { moduleId, experimentalEnabled: mod.experimentalEnabled };
  }
  updateModuleConfig(moduleId, patch = {}) {
    const mod = this.modules.get(moduleId);
    if (!mod) throw new Error(`Module not found: ${moduleId}`);
    mod.config = { ...mod.config, ...patch }; mod.lastUpdated = new Date().toISOString();
    return { moduleId, config: { ...mod.config } };
  }
  checkCompatibility(moduleId, candidateVersion) {
    const rule = this.compatibilityMatrix.get(moduleId);
    if (!rule) return { compatible: false, reason: `Unknown module: ${moduleId}` };
    const candidate = parseSemver(candidateVersion);
    const min = parseSemver(rule.minCompatibleVersion);
    const max = parseSemver(rule.maxCompatibleVersion);
    if (!candidate) return { compatible: false, reason: `Invalid semver: ${candidateVersion}` };
    const compatible = candidate.major >= min.major && candidate.major <= max.major;
    return { compatible, moduleId, candidateVersion, rule, reason: compatible ? 'compatible' : `Major version mismatch: expected ${min.major}.x` };
  }
  registerVersionRelease(moduleId, newVersion) {
    const mod = this.modules.get(moduleId);
    if (!mod) throw new Error(`Module not found: ${moduleId}`);
    const check = this.checkCompatibility(moduleId, newVersion);
    if (!check.compatible) { const err = new Error(`Breaking contract version rejected for ${moduleId}: ${check.reason}`); err.code = 'INCOMPATIBLE_CONTRACT_VERSION'; throw err; }
    const history = this.versionHistory.get(moduleId) || [];
    history.push(newVersion); this.versionHistory.set(moduleId, history);
    mod.version = newVersion; mod.lastUpdated = new Date().toISOString();
    this.compatibilityMatrix.get(moduleId).currentVersion = newVersion;
    return { moduleId, version: mod.version, history: [...history] };
  }
  requestRollback(moduleId, targetVersion) {
    const mod = this.modules.get(moduleId);
    if (!mod) throw new Error(`Module not found: ${moduleId}`);
    const history = this.versionHistory.get(moduleId) || [];
    if (!history.includes(targetVersion)) { const err = new Error(`Target rollback version ${targetVersion} not found in verified history for ${moduleId}`); err.code = 'INVALID_ROLLBACK_VERSION'; throw err; }
    mod.version = targetVersion; mod.lastUpdated = new Date().toISOString();
    this.compatibilityMatrix.get(moduleId).currentVersion = targetVersion;
    return { moduleId, rolledBackTo: targetVersion, status: 'rolled_back' };
  }
  getCompatibilityRegistry() { return { applicationVersion: this.appVersion, modules: Object.fromEntries(this.compatibilityMatrix.entries()) }; }
      }
