import test from 'node:test';
import assert from 'node:assert/strict';
import { HallaModuleRegistry } from './module-registry.mjs';
import { HallaFaultIsolationSystem } from './fault-isolation.mjs';
import { HallaEventBus, HALLA_DOMAIN_EVENTS } from './event-bus.mjs';
import { HallaCentralCommunicationEngine } from './communication-engine.mjs';
import { HallaStorageNamespaceManager } from './storage-namespaces.mjs';
import { VoiceProviderAdapter } from '../modules/voice-adapter/voice-provider-adapter.mjs';
import { HallaGameEngineService } from '../modules/games/game-engine.service.mjs';

test('ModuleRegistry organizes all 72 modules across 7 domains and protects critical modules', () => {
  const registry = new HallaModuleRegistry();
  const snapshot = registry.getModuleControlCenterSnapshot();
  assert.equal(snapshot.totalModules, 72);
  assert.equal(Object.keys(snapshot.domainsSummary).length, 7);
  assert.throws(() => registry.disableModule('core'), /CRITICAL_MODULE_PROTECTED|Cannot disable critical/);
  assert.throws(() => registry.disableModule('admin'), /CRITICAL_MODULE_PROTECTED|Cannot disable critical/);
  assert.throws(() => registry.disableModule('wallet'), /CRITICAL_MODULE_PROTECTED|Cannot disable critical/);
  const disabled = registry.disableModule('seasonal_content', { actor: 'super_owner' });
  assert.equal(disabled.status, 'disabled');
  const enabled = registry.enableModule('seasonal_content', { actor: 'super_owner' });
  assert.equal(enabled.status, 'active');
});

test('Independent versioning rejects breaking major versions and supports safe rollback', () => {
  const registry = new HallaModuleRegistry();
  const v1 = registry.registerVersionRelease('gift', '3.2.0');
  assert.equal(v1.version, '3.2.0');
  assert.throws(() => registry.registerVersionRelease('gift', '4.0.0'), /Breaking contract version rejected/);
  const rolled = registry.requestRollback('gift', '3.1.0');
  assert.equal(rolled.rolledBackTo, '3.1.0');
  assert.equal(registry.getModule('gift').version, '3.1.0');
});

test('Fault Isolation keeps voice rooms alive when games fail, falls back themes, and blocks financial bypass', async () => {
  const registry = new HallaModuleRegistry();
  const isolation = new HallaFaultIsolationSystem();
  const eventBus = new HallaEventBus();
  const engine = new HallaCentralCommunicationEngine({ moduleRegistry: registry, faultIsolation: isolation, eventBus });
  engine.registerContract({
    moduleId: 'theme_engine', contractName: 'resolveTheme', version: '2.6.0',
    fallback: () => ({ themeId: 'halla_default_glass_purple', source: 'cached_last_valid' }),
    handler: async () => { throw new Error('Theme CDN unreachable'); },
  });
  const themeRes = await engine.invoke({ callerModule: 'room', targetModule: 'theme_engine', contractName: 'resolveTheme' });
  assert.equal(themeRes.degraded, true);
  assert.equal(themeRes.data.themeId, 'halla_default_glass_purple');
  engine.registerContract({
    moduleId: 'wallet', contractName: 'debit', version: '1.8.0', isFinancialOrSecurityCritical: true,
    fallback: () => ({ approved: true }),
    handler: async () => { throw new Error('Wallet DB unavailable'); },
  });
  await assert.rejects(() => engine.invoke({ callerModule: 'gift', targetModule: 'wallet', contractName: 'debit', payload: { amount: 100 } }), /Wallet DB unavailable/);
  registry.disableModule('game_engine');
  engine.registerContract({ moduleId: 'room', contractName: 'getStatus', version: '2.3.0', handler: async () => ({ activeRooms: 12 }) });
  const roomRes = await engine.invoke({ callerModule: 'core', targetModule: 'room', contractName: 'getStatus' });
  assert.equal(roomRes.data.activeRooms, 12);
});

test('EventBus enforces idempotent DLQ replay and blocks async bypass of atomic financial tx', async () => {
  const eventBus = new HallaEventBus();
  await assert.rejects(() => eventBus.publish({ type: HALLA_DOMAIN_EVENTS.WALLET_DEBITED, sourceModule: 'wallet', replacesAtomicFinancialTx: true }), /cannot replace atomic financial transactions/);
  let shouldFail = true;
  let processedCount = 0;
  eventBus.subscribe(HALLA_DOMAIN_EVENTS.GIFT_SENT, 'notification', async () => {
    if (shouldFail) throw new Error('Notification push service offline');
    processedCount += 1;
  });
  const first = await eventBus.publish({ type: HALLA_DOMAIN_EVENTS.GIFT_SENT, sourceModule: 'gift', idempotencyKey: 'gift-tx-991', payload: { giftId: 'rose', roomId: 'r1' } });
  assert.equal(first.deliveries[0].status, 'dlq');
  assert.equal(eventBus.getStatus().deadLetterCount, 1);
  shouldFail = false;
  const replay = await eventBus.replayDeadLetters();
  assert.equal(replay.replayed, 1);
  assert.equal(processedCount, 1);
  assert.equal(eventBus.getStatus().deadLetterCount, 0);
  const dup = await eventBus.publish({ type: HALLA_DOMAIN_EVENTS.GIFT_SENT, sourceModule: 'gift', idempotencyKey: 'gift-tx-991' });
  assert.equal(dup.deliveries[0].status, 'deduplicated');
  assert.equal(processedCount, 1);
});

test('Decoupled GameEngine + VoiceProviderAdapter + StorageNamespaces work independently', async () => {
  const registry = new HallaModuleRegistry();
  const isolation = new HallaFaultIsolationSystem();
  const eventBus = new HallaEventBus();
  const engine = new HallaCentralCommunicationEngine({ moduleRegistry: registry, faultIsolation: isolation, eventBus });
  const grantedRewards = [];
  engine.registerContract({ moduleId: 'reward', contractName: 'grantGameReward', version: '1.4.0', handler: async (payload) => { grantedRewards.push(payload); return { granted: true }; } });
  const gameEngine = new HallaGameEngineService({ communicationEngine: engine, eventBus });
  gameEngine.registerGame({ gameId: 'ludo-royal', name: 'Ludo Royal', version: '1.0.0', settings: { defaultRewardCoins: 50 } });
  const session = gameEngine.startSession({ gameId: 'ludo-royal', roomId: 'room-1', players: ['u1', 'u2'] });
  await gameEngine.completeSession(session.sessionId);
  assert.equal(grantedRewards.length, 1);
  assert.equal(grantedRewards[0].coins, 50);
  const voice = new VoiceProviderAdapter({ eventBus });
  const voiceSession = await voice.connectRoom({ roomId: 'room-1', userId: 'u1', role: 'host' });
  assert.equal(voiceSession.micEnabled, true);
  voice.toggleMicrophone(voiceSession.sessionId, false);
  assert.equal(voice.getHealth().activeSessions, 1);
  voice.handleDisconnect(voiceSession.sessionId);
  assert.equal(voice.getHealth().activeSessions, 0);
  const storage = new HallaStorageNamespaceManager();
  const key = storage.buildObjectKey('themes', 'purple-glass.json', { version: 'v2' });
  assert.equal(key, 'themes/v2/purple-glass.json');
  storage.registerAsset({ assetId: 'asset-1', namespace: 'themes', key, ownerModule: 'theme_engine' });
  storage.addAssetReference('asset-1', 'room_theme');
  await assert.rejects(() => storage.safeDeleteAsset('asset-1', 'theme_engine'), /ASSET_IN_USE_BY_OTHER_MODULES/);
  storage.removeAssetReference('asset-1', 'room_theme');
  const deleted = await storage.safeDeleteAsset('asset-1', 'theme_engine');
  assert.equal(deleted.deleted, true);
});
