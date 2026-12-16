import { HallaModuleRegistry } from './module-registry.mjs';
import { HallaFaultIsolationSystem } from './fault-isolation.mjs';
import { HallaEventBus } from './event-bus.mjs';
import { HallaCentralCommunicationEngine } from './communication-engine.mjs';
import { HallaStorageNamespaceManager } from './storage-namespaces.mjs';
import { VoiceProviderAdapter } from '../modules/voice-adapter/voice-provider-adapter.mjs';
import { HallaGameEngineService } from '../modules/games/game-engine.service.mjs';
import { HallaThemeEngineService } from '../modules/themes/theme-engine.service.mjs';
import { HallaBackupRecoveryService } from '../modules/backup-recovery/backup-recovery.service.mjs';
import { HallaFeatureFlagEngine } from '../modules/feature-flags/feature-flag-engine.service.mjs';
import { HallaSocialDomainService } from '../modules/social/social-domain.service.mjs';
import { HallaWalletCommerceService } from '../modules/wallet-commerce/wallet-commerce.service.mjs';
import { HallaGiftsStoreService } from '../modules/gifts-store/gifts-store.service.mjs';
import { HallaLevelsVipService } from '../modules/levels-vip/levels-vip.service.mjs';
import { HallaSchemaSyncVerifier } from './schema-sync-verifier.mjs';

export function createHallaModularPlatform({ sendJson, financialOutbox = null, db = null, readJsonBody, authenticateAdminRequest, auditService = null, storageDriver = null, authorize = null, getCommerce = null, identity = null, commerceHealth = null, backupService = null, ledgerService = null } = {}) {
  const moduleRegistry = new HallaModuleRegistry();
  const faultIsolation = new HallaFaultIsolationSystem();
  const eventBus = new HallaEventBus();
  const communicationEngine = new HallaCentralCommunicationEngine({ moduleRegistry, faultIsolation, eventBus });
  const storageNamespaces = new HallaStorageNamespaceManager({ storageDriver });
  const voiceAdapter = new VoiceProviderAdapter({ eventBus });
  const gameEngine = new HallaGameEngineService({ communicationEngine, eventBus });
  const themeEngine = new HallaThemeEngineService({ eventBus });
  const backupRecovery = new HallaBackupRecoveryService({ moduleRegistry });
  const featureFlagEngine = new HallaFeatureFlagEngine();
  const socialDomain = new HallaSocialDomainService({ eventBus });
    const walletService = new HallaWalletCommerceService({ eventBus });
  const giftsStore = new HallaGiftsStoreService({ communicationEngine, eventBus });
  const levelsVip = new HallaLevelsVipService({ eventBus });
  const schemaSync = new HallaSchemaSyncVerifier();
  schemaSync.registerJob({ jobId: 'sync_users', sourceTable: 'public.users', targetTable: 'users.users_mirror' });
  schemaSync.registerJob({ jobId: 'sync_wallets', sourceTable: 'public.wallets', targetTable: 'wallet.wallets_mirror' });
  schemaSync.registerJob({ jobId: 'sync_transactions', sourceTable: 'public.wallet_transactions', targetTable: 'transactions.wallet_transactions_mirror' });
  schemaSync.registerJob({ jobId: 'sync_rooms', sourceTable: 'public.rooms', targetTable: 'rooms.rooms_mirror' });
  
  communicationEngine.registerContract({
    moduleId: 'wallet',
    contractName: 'debit',
    version: '1.8.0',
    isFinancialOrSecurityCritical: true,
    handler: () => { throw Object.assign(new Error('Use the canonical financial ledger for wallet mutations'), { code: 'CANONICAL_LEDGER_REQUIRED' }); },
  });
  communicationEngine.registerContract({
    moduleId: 'reward',
    contractName: 'grantGameReward',
    version: '1.0.0',
    handler: () => { throw Object.assign(new Error('Use the canonical financial ledger for wallet mutations'), { code: 'CANONICAL_LEDGER_REQUIRED' }); },
  });
  
  faultIsolation.registerHealthCheck('voice', () => voiceAdapter.getHealth());
  faultIsolation.registerHealthCheck('core', () => ({ healthy: true, appVersion: moduleRegistry.appVersion }));

  async function handleRequest(req, res, url) {
    const pathname = url.pathname;
    const method = req.method || 'GET';
    if (method === 'GET' && pathname === '/api/v1/voice/adapter/health') {
      sendJson(res, 200, { ok: true, voiceAdapter: voiceAdapter.getHealth() });
      return true;
    }
    if (method === 'GET' && pathname === '/api/v1/games/catalog') {
      sendJson(res, 200, { ok: true, games: gameEngine.listCatalog({ includeDisabled: false }) });
      return true;
    }
      if (method === 'GET' && pathname === '/api/v1/gifts/catalog') {
      sendJson(res, 200, { ok: true, source: 'financial-ledger', gifts: ledgerService?.listGiftCatalog?.() || [] });
      return true;
      }
    
    if (method === 'GET' && pathname === '/api/v1/themes/catalog') {
      sendJson(res, 200, { ok: true, themes: themeEngine.listThemes() });
      return true;
    }
    if (method === 'GET' && pathname === '/api/v1/feature-flags/evaluate') {
      const userId = url.searchParams.get('userId') || '';
      const appVersion = url.searchParams.get('appVersion') || '';
      sendJson(res, 200, { ok: true, flags: featureFlagEngine.getSnapshot({ userId, appVersion }) });
      return true;
    }
    if (method === 'GET' && pathname === '/api/v1/app/modules-bootstrap') {
      const userId = req.headers.authorization && identity ? (await identity(req)).id : '';
      const appVersion = url.searchParams.get('appVersion') || '';
      const commerce = getCommerce?.();
      sendJson(res, 200, { ok: true, ...featureFlagEngine.getSnapshot({ userId, appVersion }), themes: themeEngine.listThemes(), gifts: commerce?.repo.catalog() ?? ledgerService?.listGiftCatalog?.() ?? [], wallet: userId && ledgerService ? ledgerService.getWalletSummary(userId).wallet : null, levelProfile: userId && commerce ? commerce.repo.progress(userId) : null });
      return true;
    }
    if (method === 'GET' && pathname === '/api/v1/wallet/balance') {
      if (!identity || !ledgerService) { sendJson(res, 503, { ok: false, error: 'Canonical wallet is not configured' }); return true; }
      try {
        const user = await identity(req);
        sendJson(res, 200, { ok: true, ...ledgerService.getWalletSummary(user.id) });
      } catch (err) { sendJson(res, err.status || err.statusCode || 401, { ok: false, error: err.message }); }
      return true;
    }
    if (method === 'GET' && pathname === '/api/v1/levels/profile') {
      const userId = url.searchParams.get('userId') || '';
      sendJson(res, 200, levelsVip.getProfile(userId || 'guest'));
      return true;
    }
    if (pathname.startsWith('/api/v1/admin/modules') || pathname.startsWith('/api/v1/admin/events') || pathname.startsWith('/api/v1/admin/games') || pathname.startsWith('/api/v1/admin/feature-flags') || pathname.startsWith('/api/v1/admin/backup') || pathname.startsWith('/api/v1/admin/database')) {
      const permission = method === 'GET' ? 'dashboard.read' : pathname.includes('/games/') ? 'games.config.update' : 'config.update';
      const admin = authorize ? authorize(req,permission) : authenticateAdminRequest?.(req);
      if (authenticateAdminRequest && !admin) { sendJson(res, 401, { ok: false, error: 'Unauthorized admin request' }); return true; }
      if (method === 'GET' && pathname === '/api/v1/admin/database/sync-status') {
        sendJson(res, 200, { ok: true, jobs: Array.from(schemaSync.syncJobs.values()) });
        return true;
      }
      if (method === 'GET' && pathname === '/api/v1/admin/modules') {
        const domain = url.searchParams.get('domain') || undefined;
        const snapshot = moduleRegistry.getModuleControlCenterSnapshot();
        if (domain) snapshot.modules = moduleRegistry.listModules({ domain });
        sendJson(res, 200, { ok: true, ...snapshot });
        return true;
      }
      if (method === 'GET' && pathname === '/api/v1/admin/modules/compatibility') {
        sendJson(res, 200, { ok: true, compatibility: moduleRegistry.getCompatibilityRegistry() });
        return true;
      }
      if (method === 'GET' && pathname === '/api/v1/admin/modules/health') {
        const checks = await faultIsolation.runHealthChecks(); const outboxSnapshot = financialOutbox?.getSnapshot?.() || null; const eventBusStatus = eventBus?.getStatus?.() || null; const dbConnected = db ? true : null; moduleRegistry?.syncRuntimeHealth?.({ dbConnected, outboxSnapshot, eventBusStatus });
        sendJson(res, 200, { ok: true, database: { connected: dbConnected }, outbox: outboxSnapshot, dlq: { eventBus: eventBusStatus, outboxDeadLetters: outboxSnapshot?.deadLetterCount ?? 0 }, health: checks, source:'module-registry:registered-checks',observedAt:new Date().toISOString(),commerce:commerceHealth?.(),robot:{status:'unverified',source:'no live room gateway'} });
        return true;
      }
      const modActionMatch = pathname.match(/^\/api\/v1\/admin\/modules\/([a-z0-9_]+)\/action$/);
      if (method === 'POST' && modActionMatch) {
        const moduleId = modActionMatch[1];
        const body = readJsonBody ? await readJsonBody(req) : {};
        const actor = admin?.username || admin?.id || 'admin';
        try {
          let result;
          switch (body.action) {
            case 'enable': result = moduleRegistry.enableModule(moduleId, { actor }); break;
            case 'disable': result = moduleRegistry.disableModule(moduleId, { actor, reason: body.reason || '' }); break;
            case 'maintenance': result = moduleRegistry.setMaintenanceMode(moduleId, Boolean(body.enabled), { actor, reason: body.reason || '' }); break;
            case 'toggle_experimental': result = moduleRegistry.toggleExperimentalFeature(moduleId, Boolean(body.enabled)); break;
            case 'update_config': result = moduleRegistry.updateModuleConfig(moduleId, body.config || {}); break;
            case 'rollback': result = moduleRegistry.requestRollback(moduleId, body.targetVersion); break;
            default: sendJson(res, 400, { ok: false, error: `Unsupported module action: ${body.action}` }); return true;
          }
          if (auditService?.log) auditService.log({ actor, action: `module.${body.action}`, target: moduleId, details: result });
          sendJson(res, 200, { ok: true, result });
        } catch (err) {
          const status = err.code === 'CRITICAL_MODULE_PROTECTED' ? 403 : 400;
          sendJson(res, status, { ok: false, code: err.code || 'MODULE_ACTION_FAILED', error: err.message });
        }
        return true;
      }
      const modDetailMatch = pathname.match(/^\/api\/v1\/admin\/modules\/([a-z0-9_]+)$/);
      if (method === 'GET' && modDetailMatch) {
        const moduleId = modDetailMatch[1];
        const mod = moduleRegistry.getModule(moduleId);
        if (!mod) { sendJson(res, 404, { ok: false, error: `Module not found: ${moduleId}` }); return true; }
        sendJson(res, 200, { ok: true, module: { ...mod, dependents: moduleRegistry.getDependents(moduleId), circuitBreaker: faultIsolation.getBreaker(moduleId).getSnapshot() } });
        return true;
      }
      if (method === 'GET' && pathname === '/api/v1/admin/events/dlq') {
        sendJson(res, 200, { ok: true, outbox: financialOutbox ? financialOutbox.getSnapshot() : null, eventBus: eventBus.getStatus() });
        return true;
      }
      if (method === 'POST' && pathname === '/api/v1/admin/events/dlq/replay') {
        const summary = await eventBus.replayDeadLetters(); const outboxReplay = financialOutbox ? await financialOutbox.replayDeadLetterQueue({ eventBus }) : null;
        sendJson(res, 200, { ok: true, outboxReplay, replay: summary });
        return true;
      }
      const gameStatusMatch = pathname.match(/^\/api\/v1\/admin\/games\/([a-z0-9_-]+)\/status$/);
      if (method === 'POST' && gameStatusMatch) {
        const gameId = gameStatusMatch[1];
        const body = readJsonBody ? await readJsonBody(req) : {};
        try {
          const updated = gameEngine.setGameEnabled(gameId, Boolean(body.enabled), { actor: admin?.username || 'admin' });
          sendJson(res, 200, { ok: true, game: updated });
        } catch (err) {
          sendJson(res, 404, { ok: false, error: err.message });
        }
        return true;
      }
    if (method === 'POST' && pathname === '/api/v1/admin/feature-flags') {
      const body = readJsonBody ? await readJsonBody(req) : {};
      const flag = featureFlagEngine.setFlag(body);
      sendJson(res, 200, { ok: true, flag });
      return true;
    }
    if (method === 'GET' && pathname === '/api/v1/admin/backup/status') {
      sendJson(res, 200, { ok: true, backup: backupService?.status?.() || { configured: false } });
      return true;
    }
    if (method === 'GET' && pathname === '/api/v1/admin/backup/snapshots') {
      try {
        const snapshots = backupService ? await backupService.listSnapshots() : [];
        sendJson(res, 200, { ok: true, snapshots });
      } catch (err) { sendJson(res, err.statusCode || 503, { ok: false, code: err.code || 'BACKUP_UNAVAILABLE', error: err.message }); }
      return true;
    }
    if (method === 'POST' && pathname === '/api/v1/admin/backup/snapshots') {
      try {
        if (!backupService) throw Object.assign(new Error('Real backup service is not configured'), { code: 'BACKUP_UNCONFIGURED', statusCode: 503 });
        const snapshot = await backupService.createSnapshot({ createdBy: admin?.username || admin?.id || 'admin' });
        if (auditService?.log) auditService.log({ actor: admin?.username || 'admin', action: 'backup.create', target: snapshot.snapshotId, details: { storageKey: snapshot.storageKey, checksumSha256: snapshot.checksumSha256 } });
        sendJson(res, 201, { ok: true, snapshot });
      } catch (err) { sendJson(res, err.statusCode || 503, { ok: false, code: err.code || 'BACKUP_FAILED', error: err.message }); }
      return true;
    }
    const backupAction = pathname.match(/^\/api\/v1\/admin\/backup\/snapshots\/([a-f0-9-]{36})\/(verify|stage-restore)$/i);
    if (method === 'POST' && backupAction) {
      try {
        if (!backupService) throw Object.assign(new Error('Real backup service is not configured'), { code: 'BACKUP_UNCONFIGURED', statusCode: 503 });
        const body = readJsonBody ? await readJsonBody(req) : {};
        const result = backupAction[2] === 'verify'
          ? await backupService.verifySnapshot(backupAction[1])
          : await backupService.stageRestore(backupAction[1], { overwrite: body.overwrite === true });
        if (auditService?.log) auditService.log({ actor: admin?.username || 'admin', action: `backup.${backupAction[2]}`, target: backupAction[1], details: { ok: true } });
        sendJson(res, 200, result);
      } catch (err) { sendJson(res, err.statusCode || 503, { ok: false, code: err.code || 'BACKUP_FAILED', error: err.message }); }
      return true;
    }
    }
    return false;
  }

  return { moduleRegistry, faultIsolation, eventBus, communicationEngine, storageNamespaces, voiceAdapter, gameEngine, themeEngine, backupRecovery, featureFlagEngine, socialDomain, handleRequest, walletService, giftsStore, levelsVip, schemaSync };
}
