import { HallaModuleRegistry } from './module-registry.mjs';
import { HallaFaultIsolationSystem } from './fault-isolation.mjs';
import { HallaEventBus } from './event-bus.mjs';
import { HallaCentralCommunicationEngine } from './communication-engine.mjs';
import { HallaStorageNamespaceManager } from './storage-namespaces.mjs';
import { VoiceProviderAdapter } from '../modules/voice-adapter/voice-provider-adapter.mjs';
import { HallaGameEngineService } from '../modules/games/game-engine.service.mjs';

export function createHallaModularPlatform({ sendJson, readJsonBody, authenticateAdminRequest, auditService = null, storageDriver = null } = {}) {
  const moduleRegistry = new HallaModuleRegistry();
  const faultIsolation = new HallaFaultIsolationSystem();
  const eventBus = new HallaEventBus();
  const communicationEngine = new HallaCentralCommunicationEngine({ moduleRegistry, faultIsolation, eventBus });
  const storageNamespaces = new HallaStorageNamespaceManager({ storageDriver });
  const voiceAdapter = new VoiceProviderAdapter({ eventBus });
  const gameEngine = new HallaGameEngineService({ communicationEngine, eventBus });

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
    if (pathname.startsWith('/api/v1/admin/modules') || pathname.startsWith('/api/v1/admin/events') || pathname.startsWith('/api/v1/admin/games')) {
      const admin = authenticateAdminRequest ? authenticateAdminRequest(req) : null;
      if (authenticateAdminRequest && !admin) { sendJson(res, 401, { ok: false, error: 'Unauthorized admin request' }); return true; }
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
        const checks = await faultIsolation.runHealthChecks();
        sendJson(res, 200, { ok: true, health: checks });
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
        sendJson(res, 200, { ok: true, eventBus: eventBus.getStatus() });
        return true;
      }
      if (method === 'POST' && pathname === '/api/v1/admin/events/dlq/replay') {
        const summary = await eventBus.replayDeadLetters();
        sendJson(res, 200, { ok: true, replay: summary });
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
    }
    return false;
  }

  return { moduleRegistry, faultIsolation, eventBus, communicationEngine, storageNamespaces, voiceAdapter, gameEngine, handleRequest };
}
