/**
 * Halaa Robot Admin Router
 * Fixed API Contract under /api/v1/admin/robot/:
 *   - GET    /api/v1/admin/robot/bots
 *   - POST   /api/v1/admin/robot/bots
 *   - PATCH  /api/v1/admin/robot/bots/:id
 *   - POST   /api/v1/admin/robot/bots/:id/action
 *   - GET    /api/v1/admin/robot/policy
 *   - PUT    /api/v1/admin/robot/policy
 *   - GET    /api/v1/admin/robot/telemetry
 *
 * Protected by strict Deny-By-Default RBAC + ABAC authorization.
 */

export const ROBOT_PERMISSIONS = Object.freeze({
  BOTS_READ: 'robot:bots:read',
  BOTS_CREATE: 'robot:bots:create',
  BOTS_UPDATE: 'robot:bots:update',
  BOTS_ACTION: 'robot:bots:action',
  POLICY_READ: 'robot:policy:read',
  POLICY_WRITE: 'robot:policy:write',
  TELEMETRY_READ: 'robot:telemetry:read',
});

const ROLE_PERMISSION_MAP = Object.freeze({
  SUPER_OWNER: Object.values(ROBOT_PERMISSIONS),
  ADMIN: Object.values(ROBOT_PERMISSIONS),
  OPERATIONS_ADMIN: [
    ROBOT_PERMISSIONS.BOTS_READ,
    ROBOT_PERMISSIONS.BOTS_CREATE,
    ROBOT_PERMISSIONS.BOTS_UPDATE,
    ROBOT_PERMISSIONS.BOTS_ACTION,
    ROBOT_PERMISSIONS.POLICY_READ,
    ROBOT_PERMISSIONS.TELEMETRY_READ,
  ],
  ROBOT_OPERATOR: [
    ROBOT_PERMISSIONS.BOTS_READ,
    ROBOT_PERMISSIONS.BOTS_ACTION,
    ROBOT_PERMISSIONS.TELEMETRY_READ,
  ],
  ROOM_SUPERVISOR: [
    ROBOT_PERMISSIONS.BOTS_READ,
    ROBOT_PERMISSIONS.TELEMETRY_READ,
  ],
});

const HIGH_RISK_PERMISSIONS = new Set([ROBOT_PERMISSIONS.POLICY_WRITE]);
const BLOCKED_ROLES = new Set(['USER', 'VIP', 'GUEST', 'BANNED']);

/**
 * Evaluates RBAC + ABAC rules (Deny By Default; Explicit DENY overrides ALLOW).
 */
export function evaluateRobotRbacAbac(actor, permission, context = {}) {
  if (!actor || typeof actor !== 'object') {
    return { allowed: false, status: 401, reason: 'UNAUTHENTICATED' };
  }

  // ABAC: account status check
  const status = String(actor.status || 'ACTIVE').toUpperCase();
  if (status !== 'ACTIVE') {
    return { allowed: false, status: 403, reason: `ACTOR_STATUS_${status}` };
  }

  // ABAC: blocked device/session check
  if (actor.restrictedDevice === true || actor.mfaRequiredPending === true) {
    return { allowed: false, status: 403, reason: 'ABAC_SECURITY_RESTRICTION' };
  }

  const role = String(actor.role || '').toUpperCase();
  if (!role || BLOCKED_ROLES.has(role)) {
    return { allowed: false, status: 403, reason: 'ROLE_NOT_AUTHORIZED_FOR_ADMIN' };
  }

  // Explicit DENY overrides ALLOW
  const deniedList = Array.isArray(actor.deniedPermissions) ? actor.deniedPermissions : [];
  if (deniedList.includes(permission) || deniedList.includes('*') || deniedList.includes('robot:*')) {
    return { allowed: false, status: 403, reason: 'EXPLICIT_DENY' };
  }

  // ABAC: high-risk actions (e.g. policy write or emergency evacuate) require clearance >= 3 or SUPER_OWNER/ADMIN
  const isEmergencyAction = String(context.action || '').toLowerCase() === 'emergency_evacuate';
  if (HIGH_RISK_PERMISSIONS.has(permission) || isEmergencyAction) {
    const clearance = Number(actor.clearanceLevel ?? (role === 'SUPER_OWNER' ? 5 : role === 'ADMIN' ? 4 : 2));
    if (clearance < 3) {
      return { allowed: false, status: 403, reason: 'INSUFFICIENT_CLEARANCE_LEVEL' };
    }
  }

  // RBAC: role grant or explicit permission grant
  const roleGrants = ROLE_PERMISSION_MAP[role] || [];
  const customGrants = Array.isArray(actor.permissions) ? actor.permissions : [];
  const allowed =
    roleGrants.includes(permission) ||
    customGrants.includes(permission) ||
    customGrants.includes('robot:*') ||
    customGrants.includes('*');

  if (!allowed) {
    return { allowed: false, status: 403, reason: 'MISSING_REQUIRED_PERMISSION' };
  }

  return { allowed: true, status: 200, reason: 'ALLOWED' };
}

function defaultSendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function defaultReadJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error('Request payload too large'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

export function createRobotRouter({
  robotService,
  sendJson = defaultSendJson,
  readJsonBody = defaultReadJsonBody,
  authenticateAdminRequest,
  accessControlService = null,
  auditService = null,
} = {}) {
  if (!robotService) {
    throw new Error('createRobotRouter requires robotService');
  }

  async function authorize(req, permission, context = {}) {
    if (typeof authenticateAdminRequest !== 'function') {
      return { allowed: false, status: 401, reason: 'AUTH_HANDLER_NOT_CONFIGURED' };
    }
    const authResult = await authenticateAdminRequest(req);
    const actor = authResult?.actor || authResult?.admin || (authResult?.ok ? authResult : null);
    if (!actor || authResult?.ok === false) {
      return { allowed: false, status: 401, reason: 'UNAUTHORIZED' };
    }

    // Optional integration with Halaa central AccessControlService
    if (accessControlService && typeof accessControlService.evaluate === 'function') {
      const centralDecision = await accessControlService.evaluate({
        actor,
        section: 'robot',
        permission,
        context,
      });
      if (centralDecision && centralDecision.allowed === false) {
        return {
          allowed: false,
          status: 403,
          reason: centralDecision.reason || 'CENTRAL_ACCESS_CONTROL_DENIED',
        };
      }
    }

    const decision = evaluateRobotRbacAbac(actor, permission, context);
    return { ...decision, actor };
  }

  function recordAudit(actor, action, details) {
    if (auditService && typeof auditService.log === 'function') {
      auditService.log({
        actorId: actor?.id || 'unknown',
        section: 'robot',
        action,
        details,
      });
    }
  }

  async function handleRequest(req, res, urlObj) {
    const url = urlObj || new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    const method = String(req.method || 'GET').toUpperCase();

    if (!pathname.startsWith('/api/v1/admin/robot')) {
      return false;
    }

    try {
      // GET /api/v1/admin/robot/bots
      if (pathname === '/api/v1/admin/robot/bots' && method === 'GET') {
        const auth = await authorize(req, ROBOT_PERMISSIONS.BOTS_READ);
        if (!auth.allowed) return sendJson(res, auth.status, { ok: false, error: auth.reason }), true;
        return sendJson(res, 200, { ok: true, bots: robotService.listBots() }), true;
      }

      // POST /api/v1/admin/robot/bots
      if (pathname === '/api/v1/admin/robot/bots' && method === 'POST') {
        const auth = await authorize(req, ROBOT_PERMISSIONS.BOTS_CREATE);
        if (!auth.allowed) return sendJson(res, auth.status, { ok: false, error: auth.reason }), true;
        const body = await readJsonBody(req);
        const bot = await robotService.createBot(body, auth.actor.id || 'admin');
        recordAudit(auth.actor, 'robot.bot.create', { botId: bot.id });
        return sendJson(res, 201, { ok: true, bot }), true;
      }

      // PATCH /api/v1/admin/robot/bots/:id
      const patchMatch = pathname.match(/^\/api\/v1\/admin\/robot\/bots\/([^/]+)$/);
      if (patchMatch && method === 'PATCH') {
        const auth = await authorize(req, ROBOT_PERMISSIONS.BOTS_UPDATE);
        if (!auth.allowed) return sendJson(res, auth.status, { ok: false, error: auth.reason }), true;
        const botId = decodeURIComponent(patchMatch[1]);
        const body = await readJsonBody(req);
        const bot = await robotService.updateBot(botId, body, auth.actor.id || 'admin');
        recordAudit(auth.actor, 'robot.bot.update', { botId });
        return sendJson(res, 200, { ok: true, bot }), true;
      }

      // POST /api/v1/admin/robot/bots/:id/action
      const actionMatch = pathname.match(/^\/api\/v1\/admin\/robot\/bots\/([^/]+)\/action$/);
      if (actionMatch && method === 'POST') {
        const body = await readJsonBody(req);
        const auth = await authorize(req, ROBOT_PERMISSIONS.BOTS_ACTION, { action: body?.action });
        if (!auth.allowed) return sendJson(res, auth.status, { ok: false, error: auth.reason }), true;
        const botId = decodeURIComponent(actionMatch[1]);
        const result = await robotService.executeBotAction(botId, body, auth.actor.id || 'admin');
        recordAudit(auth.actor, 'robot.bot.action', { botId, action: body?.action });
        return sendJson(res, 200, result), true;
      }

      // GET /api/v1/admin/robot/policy
      if (pathname === '/api/v1/admin/robot/policy' && method === 'GET') {
        const auth = await authorize(req, ROBOT_PERMISSIONS.POLICY_READ);
        if (!auth.allowed) return sendJson(res, auth.status, { ok: false, error: auth.reason }), true;
        return sendJson(res, 200, { ok: true, policy: robotService.getPolicy() }), true;
      }

      // PUT /api/v1/admin/robot/policy
      if (pathname === '/api/v1/admin/robot/policy' && method === 'PUT') {
        const auth = await authorize(req, ROBOT_PERMISSIONS.POLICY_WRITE);
        if (!auth.allowed) return sendJson(res, auth.status, { ok: false, error: auth.reason }), true;
        const body = await readJsonBody(req);
        const policy = await robotService.updatePolicy(body, auth.actor.id || 'admin');
        recordAudit(auth.actor, 'robot.policy.update', { enabled: policy.enabled });
        return sendJson(res, 200, { ok: true, policy }), true;
      }

      // GET /api/v1/admin/robot/telemetry
      if (pathname === '/api/v1/admin/robot/telemetry' && method === 'GET') {
        const auth = await authorize(req, ROBOT_PERMISSIONS.TELEMETRY_READ);
        if (!auth.allowed) return sendJson(res, auth.status, { ok: false, error: auth.reason }), true;
        const telemetry = await robotService.getTelemetry();
        return sendJson(res, 200, { ok: true, telemetry }), true;
      }

      sendJson(res, 404, { ok: false, error: 'ROBOT_ROUTE_NOT_FOUND' });
      return true;
    } catch (err) {
      const status = /not found/i.test(err.message) ? 404 : 400;
      sendJson(res, status, { ok: false, error: err.message });
      return true;
    }
  }

  return { handleRequest };
}
