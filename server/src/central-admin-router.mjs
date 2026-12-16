import { AuditService } from './modules/audit/audit.service.mjs';
import { AccessControlService, INITIAL_ROLES, INITIAL_PERMISSIONS } from './modules/access-control/access-control.service.mjs';
import { AdminAuthService } from './modules/admin-authentication/admin-auth.service.mjs';
import { ApprovalService } from './modules/approvals/approval.service.mjs';
import { FinancialLedgerService } from './modules/finance/ledger.service.mjs';
import { CentralControlSyncService } from './modules/remote-config/config-theme-sync.service.mjs';
import { createVoiceRoomsRouter } from './modules/voice-rooms/voice-rooms-router.mjs';
import { createHallaModularPlatform } from './platform/module-control-router.mjs';
import { GiftCommerce } from './modules/gifts-store/gift-commerce.mjs';
import { commerceRouter } from './modules/gifts-store/commerce-router.mjs';
import { CommerceDelivery } from './platform/sqlite-commerce-delivery.mjs';
import { createUiRegistryRouter } from './modules/ui-registry/ui-registry-router.mjs';
import { RateLimiter, clientIp } from './security/http-security.mjs';
import { SecretVault } from './modules/secrets/secret-vault.mjs';
import { ControlCenter } from './modules/control-center/control-center.mjs';
import { buildUnifiedBootstrap } from './modules/unified-app/unified-app.mjs';

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req, maxBytes = 256 * 1024) {
  let total = 0;
  const chunks = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('PAYLOAD_TOO_LARGE');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('BAD_REQUEST: Invalid JSON body');
    err.statusCode = 400;
    throw err;
  }
}

/**
 * Factory creating the complete Halaa Central Administration & Security System
 * plus a drop-in HTTP request handler for Node.js http.Server (server/app.mjs).
 */
export function createCentralAdminSystem(options = {}) {
  const auditService = new AuditService();
  const accessControl = new AccessControlService({ auditService });
  const adminAuth = new AdminAuthService({ tokenSecret: options.tokenSecret, auditService, credentialStorage: options.adminCredentialStorage });
  const approvalService = new ApprovalService({ auditService });
  const ledgerService = new FinancialLedgerService({ accessControl, approvalService, auditService, storage: options.ledgerStorage });
  const controlSync = new CentralControlSyncService({ accessControl, auditService });
  const controlCenter = options.controlCenter || new ControlCenter({ db: options.repository?.db || options.db || null, roles: INITIAL_ROLES, permissions: Object.values(INITIAL_PERMISSIONS) });
  const secretVault = options.secretVault || new SecretVault({ storage: options.secretStorage, onChange: options.onSecretChange });

  // Bootstrap SUPER_OWNER from environment variables only (never hardcoded)
  let storedOwnerCredentials = null;
  try { storedOwnerCredentials = options.adminCredentialStorage?.load?.() || null; } catch {}
  const storedOwnerReady = typeof storedOwnerCredentials?.username === 'string'
    && typeof storedOwnerCredentials?.passwordHash === 'string'
    && storedOwnerCredentials.passwordHash.startsWith('scrypt$');
  const ownerUser = storedOwnerReady
    ? storedOwnerCredentials.username
    : (options.superOwnerUser || process.env.HALAA_SUPER_OWNER_USER);
  const ownerPass = options.superOwnerPass || process.env.HALAA_SUPER_OWNER_PASS;
  const adminAuthConfigured = Boolean(ownerUser && (storedOwnerReady || ownerPass));
  let superOwner = null;
  if (adminAuthConfigured) {
    superOwner = adminAuth.registerAdmin({
      id: 'super_owner_root',
      username: ownerUser,
      ...(storedOwnerReady ? { passwordHash: storedOwnerCredentials.passwordHash } : { password: ownerPass }),
      mfa: storedOwnerCredentials?.mfa || null,
      isSuperOwner: true,
    });
    if (!storedOwnerReady) {
      try { options.adminCredentialStorage?.save?.({ username: superOwner.username, passwordHash: superOwner.passwordHash }); } catch {}
    }
  }

  // Scoped rate limits: public reads and room polling must not share the
  // admin bucket, and forwarded IPs are trusted only when the deployment
  // explicitly configures HALAA_TRUSTED_PROXY_HOPS.
  const adminRateLimiter = new RateLimiter({ limit: 300, windowMs: 60_000 });
  const adminAuthRateLimiter = new RateLimiter({ limit: 30, windowMs: 60_000 });
  function checkRateLimit(pathname, ip) {
    const isAdminAuth = pathname.startsWith('/api/v1/auth/admin/');
    const isAdmin = pathname.startsWith('/api/v1/admin/')
      || pathname.startsWith('/api/v1/sync/')
      || pathname.startsWith('/api/v1/security/');
    if (!isAdminAuth && !isAdmin) return;
    const result = (isAdminAuth ? adminAuthRateLimiter : adminRateLimiter).check(`${ip || 'unknown'}`);
    if (!result.allowed) {
      const err = new Error('TOO_MANY_REQUESTS: Rate limit exceeded');
      err.statusCode = 429;
      err.retryAfterSeconds = result.retryAfterSeconds;
      throw err;
    }
  }

  function authenticateAdminRequest(req) {
    const authHeader = String(req.headers.authorization || '');
    if (!authHeader.startsWith('Bearer ')) {
      const err = new Error('UNAUTHORIZED: Missing Bearer admin token');
      err.statusCode = 401;
      throw err;
    }
    const token = authHeader.slice(7).trim();
    return adminAuth.validateAccessToken(token);
  }

  function authorize(req,action,scope) {
    const {actor,session} = authenticateAdminRequest(req);
    if (session.mfaEnrollmentRequired && action !== 'dashboard.read') {
      const err = new Error('MFA_ENROLLMENT_REQUIRED: Enroll admin MFA before this action');
      err.statusCode = 403;
      err.code = 'MFA_ENROLLMENT_REQUIRED';
      throw err;
    }
    accessControl.authorize({actor,session,action,scope,reason:req.headers['x-admin-reason']});
    if (options.authorizeExternal && options.authorizeExternal(actor, action, scope) === false) {
      const err = new Error('FORBIDDEN: RBAC database denied this action');
      err.statusCode = 403;
      throw err;
    }
    return actor;
  }
  const voiceRoomsRouter = createVoiceRoomsRouter({ sendJson, readJsonBody, authenticateAdminRequest,
    authorize, resolveUser:options.identity, resolveOwner:options.roomOwner, roomRankings:options.repository?.roomRankings.bind(options.repository), dataDir:options.dataDir });
  const modularPlatform = createHallaModularPlatform({ sendJson, readJsonBody, authenticateAdminRequest, authorize, auditService, db: options.repository?.db || options.db || null,
    getCommerce:()=>commerce, identity:options.identity, commerceHealth:()=>delivery?.health(), backupService:options.backupService, ledgerService });
  const commerce = options.repository && new GiftCommerce({repository:options.repository,ledger:ledgerService,read:options.read,policy:options.policy});
  const delivery = commerce && new CommerceDelivery({repository:options.repository,eventBus:modularPlatform.eventBus});
  const handleCommerce = commerce && commerceRouter({service:commerce,delivery,authorize,identity:options.identity,
    guestIdentity:options.guestIdentity,roomCheck:options.roomCheck,readBody:readJsonBody,json:sendJson,manifest:()=>uiRegistryRouter.getManifest()});
  const uiRegistryRouter = createUiRegistryRouter({sendJson,readJsonBody,authenticateAdminRequest,auditService,controlSync,handleCommerce,
    identity:options.identity, manifestStore:options.manifestStore, authorizeConfig:req=>authorize(req,'config.update')});
  
  /**
   * Drop-in HTTP handler: returns true if the route was handled, false otherwise
   * so existing routes in server/app.mjs continue working untouched.
   */
  async function handleRequest(req, res) {
    const url = new URL(req.url || '/', 'http://localhost'); const ip = clientIp(req) || 'unknown'; try { checkRateLimit(url.pathname, ip); } catch (err) { if (err.retryAfterSeconds) res.setHeader('Retry-After', String(err.retryAfterSeconds)); sendJson(res, err.statusCode || 429, { ok: false, error: err.message }); return true; }
    if (await uiRegistryRouter.handleRequest(req, res, url)) return true;
    if (await voiceRoomsRouter.handleRequest(req, res, url)) return true;
      if (await modularPlatform.handleRequest(req, res, url)) return true;
    const pathname = url.pathname;
    const method = (req.method || 'GET').toUpperCase();

    if (
      !pathname.startsWith('/api/v1/admin/') &&
      !pathname.startsWith('/api/v1/app/') &&
      !pathname.startsWith('/api/v1/auth/admin/') &&
      !pathname.startsWith('/api/v1/sync/') &&
      !pathname.startsWith('/api/v1/security/')
    ) {
      return false;
    }

    try {

      // -------------------- Public / User App Read Endpoints --------------------
      if (method === 'GET' && pathname === '/api/v1/app/bootstrap') {
        let user = null; let adminActor = null;
        if (req.headers.authorization) {
          try { adminActor = authenticateAdminRequest(req).actor; }
          catch { try { user = options.identity ? await options.identity(req) : null; } catch { user = null; } }
        }
        sendJson(res, 200, buildUnifiedBootstrap({ controlCenter, controlSync, user, adminActor }));
        return true;
      }

      // Unified public realtime: only global config/theme/role publication
      // events flow here; room and admin-sensitive streams stay separate.
      if (method === 'GET' && (pathname === '/api/v1/app/events' || pathname === '/api/v1/sync/events')) {
        const since = Number(url.searchParams.get('sinceVersion') || 0);
        sendJson(res, 200, { ok: true, globalVersion: controlSync.globalVersion, events: controlSync.getMissedEvents(since) });
        return true;
      }
      if (method === 'POST' && (pathname === '/api/v1/app/events/ack' || pathname === '/api/v1/sync/ack')) {
        const body = await readJsonBody(req);
        sendJson(res, 200, { ok: true, ack: controlSync.acknowledgeSync(body) });
        return true;
      }
      if (method === 'GET' && (pathname === '/api/v1/app/events/stream' || pathname === '/api/v1/sync/stream')) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write(`event: connected\ndata: ${JSON.stringify({ globalVersion: controlSync.globalVersion })}\n\n`);
        const unsubscribe = controlSync.subscribe((evt) => res.write(`event: ${evt.event}\ndata: ${JSON.stringify(evt)}\n\n`));
        const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 25000);
        req.on('close', () => { clearInterval(heartbeat); unsubscribe(); });
        return true;
      }

      // Comprehensive no-code control center, same API for admin web/mobile.
      if (pathname === '/api/v1/admin/control-center' || pathname.startsWith('/api/v1/admin/control-center/')) {
        const sub = pathname.slice('/api/v1/admin/control-center'.length) || '/';
        if (method === 'GET' && sub === '/') {
          authorize(req, 'dashboard.read');
          sendJson(res, 200, { ok: true, ...controlCenter.catalog() });
          return true;
        }
        const body = await readJsonBody(req);
        const reason = String(body.reason || req.headers['x-admin-reason'] || '').trim();
        if (!reason) { sendJson(res, 400, { ok: false, error: 'REASON_REQUIRED' }); return true; }
        let action = 'config.update'; let event = 'config.updated';
        if (sub.startsWith('/themes')) { action = 'themes.publish'; event = 'theme.updated'; }
        if (sub.startsWith('/roles') || sub.startsWith('/role-permissions')) { action = 'roles.assign'; event = 'roles.updated'; }
        req.headers['x-admin-reason'] = reason;
        const actor = authorize(req, action);
        let result;
        if (method === 'PATCH' && sub === '/settings') result = controlCenter.updateSettings(body.patch || {}, actor.id, reason);
        else if (method === 'POST' && sub === '/roles') result = controlCenter.upsertRole(body.role || {}, actor.id, reason);
        else if (method === 'DELETE' && sub.startsWith('/roles/')) result = controlCenter.deleteRole(decodeURIComponent(sub.slice(7)), actor.id, reason);
        else if (method === 'PUT' && sub.startsWith('/role-permissions/')) result = controlCenter.setRolePermissions(decodeURIComponent(sub.slice(18)), body.permissions || {}, actor.id, reason);
        else if (method === 'POST' && sub === '/themes') result = controlCenter.upsertTheme(body.theme || {}, actor.id, reason, body.publish === true);
        else if (method === 'POST' && /^\/themes\/[^/]+\/publish$/.test(sub)) result = controlCenter.publishTheme(decodeURIComponent(sub.split('/')[2]), actor.id, reason);
        else if (method === 'DELETE' && sub.startsWith('/themes/')) result = controlCenter.deleteTheme(decodeURIComponent(sub.slice(8)), actor.id, reason);
        else if (method === 'POST' && sub === '/rollback') result = controlCenter.rollback(body.version, actor.id, reason);
        else if (method === 'POST' && sub === '/import') result = controlCenter.importState(body.data || {}, actor.id, reason);
        else { sendJson(res, 404, { ok: false, error: 'CONTROL_CENTER_ROUTE_NOT_FOUND' }); return true; }
        const syncEvent = controlSync.emitExternal(event, 'control-center');
        auditService.record({ actorId: actor.id, action: `control-center${sub}`, permissionUsed: action, afterVersion: result.version, reason, result: 'SUCCESS' });
        sendJson(res, 200, { ok: true, ...controlCenter.catalog(), syncEvent });
        return true;
      }

      // -------------------- Admin Auth Endpoints --------------------
      if (method === 'POST' && pathname === '/api/v1/auth/admin/login') {
        if (!adminAuthConfigured) {
          sendJson(res, 503, {
            ok: false,
            code: 'ADMIN_AUTH_NOT_CONFIGURED',
            error: 'ADMIN_AUTH_NOT_CONFIGURED: اسم المستخدم وكلمة مرور الإدارة غير مهيأين على الخادم',
          });
          return true;
        }
        const body = await readJsonBody(req);
        const result = adminAuth.login({
          username: body.username,
          password: body.password,
          mfaCode: body.mfaCode,
          ipAddress: ip,
          deviceName: body.deviceName || 'Halaa Admin',
        });
        sendJson(res, 200, { ok: true, ...result });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/auth/admin/refresh') {
        const body = await readJsonBody(req);
        const rotated = adminAuth.rotateRefreshToken(body.sessionId, body.refreshToken);
        sendJson(res, 200, { ok: true, ...rotated });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/auth/admin/step-up') {
        const { actor, session } = authenticateAdminRequest(req);
        const body = await readJsonBody(req);
        adminAuth.verifyStepUp({ adminId: actor.id, sessionId: session.id, password: body.password, mfaCode: body.mfaCode });
        sendJson(res, 200, { ok: true, stepUpVerified: true });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/auth/admin/mfa/enroll') {
        const { actor } = authenticateAdminRequest(req);
        const body = await readJsonBody(req);
        sendJson(res, 200, { ok: true, ...adminAuth.beginMfaEnrollment({ adminId: actor.id, password: body.password }) });
        return true;
      }
      if (method === 'POST' && pathname === '/api/v1/auth/admin/mfa/confirm') {
        const { actor } = authenticateAdminRequest(req);
        const body = await readJsonBody(req);
        sendJson(res, 200, { ok: true, ...adminAuth.confirmMfaEnrollment({ adminId: actor.id, code: body.code }) });
        return true;
      }
      if (method === 'POST' && pathname === '/api/v1/auth/admin/mfa/disable') {
        const { actor } = authenticateAdminRequest(req);
        const body = await readJsonBody(req);
        sendJson(res, 200, { ok: true, ...adminAuth.disableMfa({ adminId: actor.id, password: body.password, mfaCode: body.mfaCode }) });
        return true;
      }

      // -------------------- Protected /api/v1/admin/* & /api/v1/security/* --------------------
      const { actor, session } = authenticateAdminRequest(req);

      if (method === 'POST' && pathname === '/api/v1/admin/account/credentials') {
        if (actor.isSuperOwner !== true) {
          sendJson(res, 403, { ok: false, error: 'FORBIDDEN: Only the super owner can change shared admin credentials' });
          return true;
        }
        const body = await readJsonBody(req);
        const admin = adminAuth.updateOwnCredentials({
          adminId: actor.id,
          currentPassword: body.currentPassword,
          username: body.username,
          password: body.password,
        });
        sendJson(res, 200, { ok: true, admin, reauthenticationRequired: true });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/admin/voice/rooms') {
        const data = await readJsonBody(req);
        accessControl.authorize({actor,session,action:'rooms.manage',scope:{type:'ROOM',resourceId:data.room}});
        if (!options.manageVoiceRoom) { sendJson(res,503,{error:'Voice room manager unavailable'}); return true; }
        const result = options.manageVoiceRoom(data);
        auditService.record({actorId:actor.id,sessionId:session.id,action:'rooms.manage',resourceType:'ROOM',targetId:data.room,afterValue:data,result:'SUCCESS'});
        sendJson(res,200,{ok:true,...result}); return true;
      }

      if (pathname === '/api/v1/admin/secrets' || pathname.startsWith('/api/v1/admin/secrets/')) {
        accessControl.authorize({ actor, session, action: 'secrets.manage', reason: req.headers['x-admin-reason'] || 'secret metadata review' });
        if (options.authorizeExternal && options.authorizeExternal(actor, 'secrets.manage') === false) {
          sendJson(res, 403, { ok: false, error: 'FORBIDDEN: RBAC database denied secrets.manage' }); return true;
        }
        if (method === 'GET' && pathname === '/api/v1/admin/secrets') {
          sendJson(res, 200, { ok: true, vaultConfigured: secretVault.configured, secrets: secretVault.list() }); return true;
        }
        const key = decodeURIComponent(pathname.slice('/api/v1/admin/secrets/'.length));
        const body = await readJsonBody(req);
        const reason = String(body.reason || req.headers['x-admin-reason'] || '').trim();
        if (reason.length < 3) { sendJson(res, 400, { ok: false, error: 'يلزم سبب واضح لتعديل مفتاح حساس' }); return true; }
        let result;
        if (method === 'PUT') result = secretVault.set(key, body.value, actor.id);
        else if (method === 'DELETE') result = secretVault.delete(key);
        else { sendJson(res, 405, { ok: false, error: 'Method not allowed' }); return true; }
        auditService.record({ actorId: actor.id, sessionId: session.id, action: method === 'PUT' ? 'secrets.rotate' : 'secrets.delete', resourceType: 'SECRET', targetId: key, result: 'SUCCESS', reason, afterValue: { key, version: result.version, source: result.source } });
        sendJson(res, 200, { ok: true, secret: result }); return true;
      }

      if (method === 'GET' && pathname === '/api/v1/admin/roles') {
        accessControl.authorize({ actor, session, action: 'dashboard.read' });
        sendJson(res, 200, { ok: true, roles: INITIAL_ROLES });
        return true;
      }

      if (method === 'GET' && pathname === '/api/v1/admin/permissions') {
        accessControl.authorize({ actor, session, action: 'dashboard.read' });
        sendJson(res, 200, { ok: true, permissions: Object.values(INITIAL_PERMISSIONS) });
        return true;
      }

      if (method === 'GET' && pathname === '/api/v1/admin/config') {
        accessControl.authorize({ actor, session, action: 'dashboard.read' });
        sendJson(res, 200, { ok: true, config: controlSync.getCurrentConfig() });
        return true;
      }

      if (method === 'PATCH' && pathname === '/api/v1/admin/config') { accessControl.authorize({ actor, session, action: 'config.update' });
        const body = await readJsonBody(req);
        const updated = controlSync.updateConfig({
          actor,
          session,
          patch: body.patch || {},
          reason: body.reason,
        });
        sendJson(res, 200, { ok: true, ...updated });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/admin/config/rollback') { accessControl.authorize({ actor, session, action: 'config.update' });
        const body = await readJsonBody(req);
        const rolled = controlSync.rollbackConfig({
          actor,
          session,
          targetVersion: body.targetVersion,
          reason: body.reason,
        });
        sendJson(res, 200, { ok: true, ...rolled });
        return true;
      }

      if (method === 'GET' && pathname === '/api/v1/admin/themes') {
        accessControl.authorize({ actor, session, action: 'dashboard.read' });
        sendJson(res, 200, { ok: true, activeTheme: controlSync.getPublishedTheme('halaa_default') });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/admin/themes') { accessControl.authorize({ actor, session, action: 'themes.publish' });
        const body = await readJsonBody(req);
        const draft = controlSync.saveThemeDraft({
          actor,
          session,
          themeId: body.themeId || 'halaa_default',
          payload: body.payload,
          reason: body.reason,
        });
        sendJson(res, 201, { ok: true, draft });
        return true;
      }

      if (method === 'POST' && /^\/api\/v1\/admin\/themes\/[^/]+\/publish$/.test(pathname)) { accessControl.authorize({ actor, session, action: 'themes.publish' });
        const themeId = decodeURIComponent(pathname.split('/')[5]);
        const body = await readJsonBody(req);
        const published = controlSync.publishTheme({
          actor,
          session,
          themeId,
          version: body.version,
          reason: body.reason,
        });
        sendJson(res, 200, { ok: true, ...published });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/admin/finance/adjustments') {
        const body = await readJsonBody(req);
        const result = ledgerService.applyAdjustment({
          actor,
          session,
          targetUserId: body.targetUserId,
          currency: body.currency || 'COINS',
          operation: body.operation || 'CREDIT',
          amount: body.amount,
          reason: body.reason,
          idempotencyKey: body.idempotencyKey,
          approvalId: body.approvalId,
          scope: body.scope || { type: 'GLOBAL' },
        });
        sendJson(res, 200, { ok: true, result });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/admin/approvals') { accessControl.authorize({ actor, session, action: 'approvals.read' });
        const body = await readJsonBody(req);
        const request = approvalService.createRequest({
          requesterId: actor.id,
          actionCode: body.actionCode,
          resourceType: body.resourceType || 'GLOBAL',
          resourceId: body.resourceId || null,
          payload: body.payload || {},
          reason: body.reason, requiredApprovers: Math.max(2, Number(body.requiredApprovers) || 2),
        });
        sendJson(res, 201, { ok: true, request });
        return true;
      }

      if (method === 'POST' && /^\/api\/v1\/admin\/approvals\/[^/]+\/approve$/.test(pathname)) { accessControl.authorize({ actor, session, action: 'approvals.read' });
        const requestId = decodeURIComponent(pathname.split('/')[5]);
        const body = await readJsonBody(req);
        const updated = approvalService.decide({
          requestId,
          approverId: actor.id,
          decision: body.decision || 'APPROVE',
          comment: body.comment || '',
          stepUpVerified: session.stepUpVerified,
        });
        sendJson(res, 200, { ok: true, request: updated });
        return true;
      }

      if (method === 'GET' && pathname === '/api/v1/admin/audit/logs') {
        accessControl.authorize({ actor, session, action: 'dashboard.read' });
        sendJson(res, 200, { ok: true, logs: auditService.listLogs(), chainValid: auditService.verifyChainIntegrity() });
        return true;
      }

      if (method === 'DELETE' && pathname.startsWith('/api/v1/admin/audit/logs')) { accessControl.authorize({ actor, session, action: 'dashboard.read' });
        auditService.deleteLog(); sendJson(res, 200, { ok: true });
        return true;
      }

      if (method === 'GET' && pathname === '/api/v1/admin/security/events') {
        accessControl.authorize({ actor, session, action: 'dashboard.read' });
        sendJson(res, 200, { ok: true, events: auditService.listSecurityEvents() });
        return true;
      }

      if (method === 'GET' && pathname === '/api/v1/admin/sync/status') {
        accessControl.authorize({ actor, session, action: 'dashboard.read' });
        sendJson(res, 200, { ok: true, status: controlSync.getSyncStatus() });
        return true;
      }

      if (method === 'POST' && pathname === '/api/v1/security/emergency') { accessControl.authorize({ actor, session, action: 'config.update' });
        const body = await readJsonBody(req);
        const resObj = controlSync.setEmergencyAction({
          actor,
          session,
          actionKey: body.actionKey,
          active: body.active,
          reason: body.reason,
          scope: body.scope || 'GLOBAL',
        });
        sendJson(res, 200, { ok: true, ...resObj });
        return true;
      }

      sendJson(res, 404, { ok: false, error: 'Admin API endpoint not found' });
      return true;
    } catch (err) {
      const code = err?.statusCode || err?.status || 500;
      sendJson(res, code, { ok: false, error: code >= 500 ? 'Internal Server Error' : (err?.message || 'Request failed') });
      return true;
    }
  }

  return {
    auditService,
    accessControl,
    adminAuth,
    approvalService,
    ledgerService,
    controlSync,
    controlCenter,
    superOwner,
    delivery, commerce,
    manifest:uiRegistryRouter.getManifest,
    voiceRoom:voiceRoomsRouter.getRoom,
    purgeVoiceUser:voiceRoomsRouter.purgeUser,
    secretVault,
    handleRequest,
  };
}
