// Only the upstream identity provider is synthetic. All application requests use node:http.
globalThis.fetch = async (url, { headers } = {}) => {
  if (String(url) !== 'https://test.invalid/auth/v1/user') {
    throw new Error('Unexpected external request in test');
  }
  const id = headers?.authorization?.slice(7);
  if (!['alice', 'bob', 'carol', 'owner'].includes(id)) {
    return new Response('', { status: 401 });
  }
  return Response.json({
    id,
    email_confirmed_at: 'test',
    app_metadata: { halaa_admin: id === 'owner' },
  });
};

import crypto from 'node:crypto';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { SqliteGiftRepository, commerceError } from '../sqlite-gift-repository.mjs';
import { createCentralAdminSystem } from '../../../central-admin-router.mjs';
import {
  initUsersDb,
  upsertUser,
  getUserFullProfile,
  listUsers,
  updateUser,
  setUserPermission,
  recordUserIp,
} from '../../../users-db.mjs';
import {
  initHalaaCoreDb,
  loginWithIdentity,
  linkExternalAccount,
  transferGold,
  adminAdjustGold,
  addUserXp,
  adminGrantBadge,
  adminRevokeBadge,
  createOrUpdatePrivateRoom,
  manageRoomMember,
} from '../../../halaa-core-db.mjs';
import { initAdminRbacDb } from '../../../halaa-admin-rbac-db.mjs';
import {
  detectIdentifierType,
  initUnifiedAuthDb,
  assertUserNotRestricted,
  syncVerifiedIdentity,
  loginUnified,
  listUserSessions,
  revokeAuthSession,
  revokeAllUserSessions,
  issueVerificationCode,
  completeAccountRecovery,
} from '../../unified-auth/unified-auth-service.mjs';

const env = process.env;
const authReady = Boolean(env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY);
const roomIds = new Set(JSON.parse(env.HALAA_ROOM_IDS || '["r1","r2","r3","r4","r5","r6"]'));

const db = new DatabaseSync(env.HALAA_DB || 'halaa.sqlite');
db.exec('PRAGMA busy_timeout=5000');
db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
initUsersDb(db);
initUnifiedAuthDb(db);
initHalaaCoreDb(db);
initAdminRbacDb(db);

function read(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  return row ? JSON.parse(row.value) : null;
}

function write(key, value) {
  db.prepare(
    'INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value'
  ).run(key, JSON.stringify(value));
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1')
    .split(',')[0]
    .trim();
}

async function body(req) {
  const chunks = [];
  let bytes = 0;
  for await (const c of req) {
    bytes += c.length;
    if (bytes > 16384) fail(413, 'Payload too large');
    chunks.push(c);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    fail(400, 'Invalid JSON');
  }
}

async function identity(req) {
  const authorization = req.headers.authorization || '';
  if (!authorization.startsWith('Bearer ')) fail(401, 'Unauthorized');
  if (!authReady) fail(503, 'Auth not configured');
  const result = await fetch(new URL('/auth/v1/user', env.SUPABASE_URL), {
    headers: { authorization, apikey: env.SUPABASE_PUBLISHABLE_KEY },
    signal: AbortSignal.timeout(8000),
  });
  if (!result.ok) fail(401, 'Unauthorized');
  const user = await result.json();
  if (!user.id || (!user.email_confirmed_at && !user.phone_confirmed_at)) fail(403, 'Forbidden');
  try {
    assertUserNotRestricted(db, user.id);
  } catch {
    throw commerceError('USER_RESTRICTED', 403);
  }
  db.prepare('INSERT OR IGNORE INTO commerce_accounts VALUES(?)').run(user.id);
  return user;
}

async function guestIdentity(req) {
  if ((req.headers.authorization || '').startsWith('Bearer ')) return identity(req);
  const gid = String(req.headers['x-guest-id'] || '').trim();
  if (!gid) fail(401, 'Unauthorized');
  return { id: gid, isGuest: true };
}

function publicProfilePatch(input) {
  return Object.fromEntries(
    ['username', 'display_name', 'gender', 'country_code', 'country_name']
      .filter((k) => input[k] !== undefined)
      .map((k) => [k, input[k]])
  );
}

function verifiedLink(user, data) {
  const provider = data.provider || user.app_metadata?.provider;
  const match = (user.identities || []).find((i) => i.provider === provider);
  if (!match) throw commerceError('IDENTITY_NOT_VERIFIED', 403);
  const providerUid = match.identity_data?.sub || match.id;
  const requested = data.providerUid || data.provider_account_id;
  if (!providerUid || (requested && requested !== providerUid)) {
    throw commerceError('IDENTITY_NOT_VERIFIED', 403);
  }
  return {
    provider,
    providerUid,
    identifier: match.identity_data?.email || match.identity_data?.phone || null,
  };
}

const DEFAULT_ROOM_CONFIG = {
  allowGuestEntry: true,
  allowGuestMic: false,
  allowGifts: true,
  allowGuestGifts: true,
};

function normalizeRoomConfig(cfg = {}) {
  return {
    ...DEFAULT_ROOM_CONFIG,
    ...cfg,
    allowGuestEntry: cfg.allowGuestEntry !== undefined ? Boolean(cfg.allowGuestEntry) : true,
    allowGuestMic: cfg.allowGuestMic !== undefined ? Boolean(cfg.allowGuestMic) : false,
    allowGifts: cfg.allowGifts !== undefined ? Boolean(cfg.allowGifts) : true,
    allowGuestGifts: cfg.allowGuestGifts !== undefined ? Boolean(cfg.allowGuestGifts) : true,
  };
}

if (!read('rooms-config:global')) write('rooms-config:global', DEFAULT_ROOM_CONFIG);
const getRoomConfig = (room = '') => {
  const g = read('rooms-config:global') || DEFAULT_ROOM_CONFIG;
  const r = room ? read('rooms-config:' + room) || {} : {};
  return normalizeRoomConfig({ ...g, ...r });
};

const validRoom = (room) =>
  typeof room === 'string' && (roomIds.has(room) || Boolean(read('room:' + room)));

const repository = new SqliteGiftRepository({ db });

function admit(user, room, ttl) {
  db.prepare(
    'INSERT INTO gift_admissions VALUES(?,?,?,?) ON CONFLICT(room_id,user_id) DO UPDATE SET guest=excluded.guest,expires_at=excluded.expires_at'
  ).run(room, user.id, Number(Boolean(user.isGuest)), Date.now() + ttl);
}

function roomBan(room, id) {
  const ban = centralAdmin.voiceRoom(room).bannedUsers[id];
  return ban && Date.parse(ban.until) > Date.now();
}

function checkRoom(user, room) {
  if (!validRoom(room)) throw commerceError('ROOM_NOT_FOUND', 404);
  if (read('zego-ban:' + room + ':' + user.id) || roomBan(room, user.id)) {
    throw commerceError('ROOM_FORBIDDEN', 403);
  }
  if (user.isGuest && !getRoomConfig(room).allowGuestEntry) {
    throw commerceError('GUEST_ENTRY_DISABLED', 403);
  }
}

function requireAdmission(user, room) {
  checkRoom(user, room);
  if (
    !db
      .prepare('SELECT 1 FROM gift_admissions WHERE room_id=? AND user_id=? AND expires_at>?')
      .get(room, user.id, Date.now())
  ) {
    throw commerceError('ROOM_ADMISSION_REQUIRED', 403);
  }
}

function commercePolicy({ user, recipientId, roomId, operation }) {
  const manifest = centralAdmin.manifest();
  if (
    manifest.features.wallet?.enabled === false ||
    (operation !== 'transfer' &&
      (manifest.features.gifts_store?.enabled === false ||
        centralAdmin.controlSync.getCurrentConfig().value.features.gifts === false))
  ) {
    throw commerceError('FEATURE_DISABLED', 503);
  }
  if (
    (operation === 'transfer' && !manifest.permissions.canTransferWallet) ||
    (operation === 'send' && !manifest.permissions.canSendGift)
  ) {
    throw commerceError('FORBIDDEN', 403);
  }
  let guest = Boolean(user.isGuest);
  if (roomId) {
    checkRoom(user, roomId);
    const admission = db.prepare(
      'SELECT guest FROM gift_admissions WHERE room_id=? AND user_id=? AND expires_at>?'
    );
    if (!admission.get(roomId, user.id, Date.now())) {
      throw commerceError('ROOM_ADMISSION_REQUIRED', 403);
    }
    const recipient = admission.get(roomId, recipientId, Date.now());
    if (!recipient) throw commerceError('RECIPIENT_NOT_FOUND', 404);
    if (read('zego-ban:' + roomId + ':' + recipientId) || roomBan(roomId, recipientId)) {
      throw commerceError('ROOM_FORBIDDEN', 403);
    }
    const config = getRoomConfig(roomId);
    guest ||= Boolean(recipient.guest);
    if (!config.allowGifts || (guest && !config.allowGuestGifts)) {
      throw commerceError('ROOM_GIFTS_DISABLED', 403);
    }
  }
  if (
    recipientId &&
    !guest &&
    !db.prepare('SELECT 1 FROM commerce_accounts WHERE user_id=?').get(recipientId)
  ) {
    throw commerceError('RECIPIENT_NOT_FOUND', 404);
  }
  if (recipientId && !guest) {
    try {
      assertUserNotRestricted(db, recipientId);
    } catch {
      throw commerceError('USER_RESTRICTED', 403);
    }
  }
  return guest;
}

const centralAdmin = createCentralAdminSystem({
  manifestStore: { load: () => read('ui:manifest'), save: (value) => write('ui:manifest', value) },
  repository,
  read,
  identity,
  guestIdentity,
  roomCheck: requireAdmission,
  policy: commercePolicy,
  roomOwner: (room) => read('room:' + room)?.owner || null,
  dataDir: env.HALAA_DATA_DIR,
  ledgerStorage: {
    atomic: (fn) => repository.atomic(fn),
    load: () => read('finance:ledger'),
    save: (value) => write('finance:ledger', value),
  },
});

const timer = setInterval(() => centralAdmin.delivery.drain().catch(() => {}), 250);
timer.unref();

async function withUnifiedAuth(fn) {
  return fn();
}

export const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && ['/health', '/healthz'].includes(path)) {
      return json(res, 200, {
        ok: true,
        service: 'halaa-room-service',
        voice: { provider: 'zego', configured: false },
        authConfigured: authReady,
        commerce: centralAdmin.delivery.health(),
      });
    }
    const requireCoreAdmin = async () => {
      if ((req.headers.authorization || '').startsWith('Bearer ') && authReady) {
        const u = await identity(req);
        if (u.app_metadata?.halaa_admin !== true) fail(403, 'Forbidden');
        return u.id;
      }
      const sec = env.HALAA_ADMIN_SECRET;
      if (sec && req.headers['x-admin-secret'] === sec) {
        return String(req.headers['x-admin-id'] || 'admin');
      }
      fail(403, 'Forbidden');
    };
    if (await centralAdmin.handleRequest(req, res)) return;

    if (req.method === 'POST' && path === '/api/rooms') {
      const user = await identity(req);
      const data = await body(req);
      const id = 'r-' + crypto.randomUUID().slice(0, 8);
      const roomRecord = {
        id,
        title: String(data.title || '').trim(),
        category: String(data.category || '').trim(),
        owner: user.id,
        createdAt: new Date().toISOString(),
      };
      write('room:' + id, roomRecord);
      return json(res, 200, { ok: true, ...roomRecord });
    }

    if (req.method === 'POST' && path === '/api/rooms/config') {
      const data = await body(req);
      const room = typeof data.room === 'string' ? data.room.trim() : '';
      if (room && !validRoom(room)) fail(404, 'Room not found');
      const actor = await identity(req);
      if (actor.app_metadata?.halaa_admin !== true && (!room || read('room:' + room)?.owner !== actor.id)) {
        fail(403, 'Forbidden');
      }
      const prev = room ? read('rooms-config:' + room) || {} : read('rooms-config:global') || DEFAULT_ROOM_CONFIG;
      const next = normalizeRoomConfig({ ...prev, ...data });
      write(room ? 'rooms-config:' + room : 'rooms-config:global', next);
      return json(res, 200, { ok: true, room: room || 'global', config: getRoomConfig(room) });
    }

    if (req.method === 'POST' && ['/api/zego-token', '/api/zego/token', '/api/token'].includes(path)) {
      const data = await body(req);
      const room = String(data.room || data.roomID || '').trim();
      const user = await guestIdentity(req);
      checkRoom(user, room);
      write('member:' + user.id, { id: user.id });
      admit(user, room, path === '/api/token' ? 300000 : 900000);
      return json(res, 200, { ok: true, room, userID: user.id, token: 'test-token' });
    }

    if (req.method === 'GET' && path === '/api/users') {
      await requireCoreAdmin();
      const q = new URL(req.url, 'http://localhost').searchParams;
      return json(res, 200, listUsers(db, { search: q.get('search') || q.get('q') || undefined }));
    }
    if (req.method === 'POST' && path === '/api/users') {
      const user = await identity(req);
      const input = await body(req);
      if (input.id && input.id !== user.id) fail(403, 'Forbidden');
      const data = { ...publicProfilePatch(input), id: user.id, email: user.email, phone: user.phone };
      const ip = clientIp(req);
      const saved = upsertUser(db, { ...data, last_ip: ip });
      if (saved?.id && ip) recordUserIp(db, saved.id, ip, data.action || 'register', req.headers['user-agent'] || null, data.country_code || null);
      return json(res, 200, getUserFullProfile(db, saved.id) || saved);
    }
    const permMatch = path.match(/^\/api\/users\/([^/]+)\/permissions$/);
    if (req.method === 'POST' && permMatch) {
      const adminId = await requireCoreAdmin();
      const id = decodeURIComponent(permMatch[1]);
      const data = await body(req);
      const code = data.code || data.permission;
      if (!code) fail(400, 'Permission code required');
      const granted = data.granted !== undefined ? Boolean(data.granted) : true;
      setUserPermission(db, id, code, granted, adminId);
      return json(res, 200, { ok: true, profile: getUserFullProfile(db, id) });
    }
    const userMatch = path.match(/^\/api\/users\/([^/]+)$/);
    if (req.method === 'GET' && userMatch) {
      if ((await identity(req)).id !== decodeURIComponent(userMatch[1])) await requireCoreAdmin();
      const profile = getUserFullProfile(db, decodeURIComponent(userMatch[1]));
      if (!profile) fail(404, 'User not found');
      return json(res, 200, profile);
    }
    if (req.method === 'PATCH' && userMatch) {
      const id = decodeURIComponent(userMatch[1]);
      if ((await identity(req)).id !== id) fail(403, 'Forbidden');
      const updated = updateUser(db, id, publicProfilePatch(await body(req)));
      if (!updated) fail(404, 'User not found');
      return json(res, 200, getUserFullProfile(db, id) || updated);
    }

    const resolveCoreUserId = async () => (await identity(req)).id;
    if (req.method === 'POST' && path === '/api/auth/session/sync') {
      const data = await body(req);
      const user = await identity(req);
      return json(res, 200, await withUnifiedAuth(() => syncVerifiedIdentity(db, { ...verifiedLink(user, data), userId: user.id, isVerified: true })));
    }
    if (req.method === 'POST' && path === '/api/auth/unified-login') {
      const data = await body(req);
      const provider = data.provider || detectIdentifierType(data.identifier);
      if (!['email', 'username'].includes(provider)) {
        const user = await identity(req);
        const link = verifiedLink(user, { ...data, provider });
        const verified = db.prepare('SELECT user_id FROM auth_linked_accounts WHERE provider=? AND provider_uid=? AND is_verified=1').get(link.provider, link.providerUid);
        if (verified?.user_id !== user.id) fail(403, 'Identity not linked');
        data.providerUid = link.providerUid;
        data.identifier = link.identifier;
      }
      return json(res, 200, await withUnifiedAuth(() => loginUnified(db, { ...data, provider, ipAddress: clientIp(req), userAgent: req.headers['user-agent'] || '' })));
    }
    if (req.method === 'GET' && path === '/api/auth/account-security') {
      const userId = await resolveCoreUserId();
      return json(res, 200, await withUnifiedAuth(() => ({ sessions: listUserSessions(db, userId) })));
    }
    if (req.method === 'POST' && path === '/api/auth/sessions/revoke') {
      const data = await body(req);
      const userId = await resolveCoreUserId();
      return json(res, 200, await withUnifiedAuth(() => revokeAuthSession(db, { sessionId: data.sessionId || data.session_id, userId })));
    }
    if (req.method === 'POST' && path === '/api/auth/sessions/revoke-all') {
      const data = await body(req);
      const userId = await resolveCoreUserId();
      return json(res, 200, await withUnifiedAuth(() => revokeAllUserSessions(db, { ...data, user_id: userId, ip_address: clientIp(req) })));
    }
    if (req.method === 'POST' && path === '/api/auth/recovery/request') {
      const data = await body(req);
      if (!env.HALAA_RECOVERY_DELIVERY_URL?.startsWith('https://') || !env.HALAA_RECOVERY_DELIVERY_TOKEN) {
        throw commerceError('RECOVERY_DELIVERY_UNAVAILABLE', 503);
      }
      if (!['email', 'sms', 'phone'].includes(data.channel)) throw commerceError('INVALID_CHANNEL');
      const issued = await withUnifiedAuth(() => issueVerificationCode(db, { channel: data.channel, target: data.target, purpose: 'recovery' }));
      const response = await fetch(env.HALAA_RECOVERY_DELIVERY_URL, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: { authorization: 'Bearer ' + env.HALAA_RECOVERY_DELIVERY_TOKEN, 'content-type': 'application/json' },
        body: JSON.stringify({ channel: issued.channel, target: data.target, code: issued.code, expiresAt: issued.expiresAt }),
      });
      if (!response.ok) throw commerceError('RECOVERY_DELIVERY_UNAVAILABLE', 503);
      return json(res, 202, { ok: true, targetMasked: issued.targetMasked, expiresAt: issued.expiresAt });
    }
    if (req.method === 'POST' && path === '/api/auth/recovery/complete') {
      const data = await body(req);
      return json(res, 200, await withUnifiedAuth(() => completeAccountRecovery(db, { ...data, ip_address: clientIp(req) })));
    }
    if (req.method === 'POST' && path === '/auth/login') {
      const user = await identity(req);
      const data = await body(req);
      return json(res, 200, loginWithIdentity(db, { user_id: user.id, email: user.email, device_name: data.device_name, device_id: data.device_id, ip_address: clientIp(req) }));
    }
    if (req.method === 'POST' && path === '/auth/link-account') {
      const data = await body(req);
      const user = await identity(req);
      const link = verifiedLink(user, data);
      return json(res, 200, linkExternalAccount(db, { user_id: user.id, provider: link.provider, provider_account_id: link.providerUid, provider_email: link.identifier, verified: 1 }));
    }
    if (req.method === 'POST' && path === '/wallet/transfer') {
      const data = await body(req);
      const userId = await resolveCoreUserId();
      return json(res, 200, transferGold(db, { ...data, from_user_id: userId }));
    }
    if (req.method === 'POST' && path === '/wallet/admin-adjustment') {
      const adminId = await requireCoreAdmin();
      const data = await body(req);
      return json(res, 200, adminAdjustGold(db, { ...data, admin_actor_id: adminId, ip_address: clientIp(req) }));
    }
    if (req.method === 'POST' && path === '/levels/xp') {
      await requireCoreAdmin();
      const data = await body(req);
      return json(res, 200, addUserXp(db, data.user_id, Number(data.xp_delta ?? data.xp ?? 0), data.reason || 'activity'));
    }
    if (req.method === 'POST' && path === '/admin/badges/grant') {
      const adminId = await requireCoreAdmin();
      const data = await body(req);
      return json(res, 200, adminGrantBadge(db, { ...data, granted_by: adminId }));
    }
    if (req.method === 'POST' && path === '/admin/badges/revoke') {
      const adminId = await requireCoreAdmin();
      const data = await body(req);
      return json(res, 200, adminRevokeBadge(db, { ...data, revoked_by: adminId }));
    }
    if (req.method === 'POST' && path === '/rooms/private') {
      const data = await body(req);
      const userId = await resolveCoreUserId();
      const existing = data.room_id && db.prepare('SELECT owner_user_id FROM rooms WHERE room_id=?').get(data.room_id);
      if (existing && existing.owner_user_id !== userId) fail(403, 'Forbidden');
      return json(res, 200, createOrUpdatePrivateRoom(db, { ...data, owner_user_id: userId }));
    }
    if (req.method === 'POST' && path === '/rooms/members') {
      const data = await body(req);
      const userId = await resolveCoreUserId();
      if (db.prepare('SELECT owner_user_id FROM rooms WHERE room_id=?').get(data.room_id)?.owner_user_id !== userId) fail(403, 'Forbidden');
      return json(res, 200, manageRoomMember(db, { ...data, assigned_by: userId }));
    }

    return json(res, 404, { ok: false, error: 'Not found', code: 'NOT_FOUND' });
  } catch (e) {
    const status = e.status || e.statusCode || 503;
    const error = status >= 500 && !(e.status || e.statusCode) ? 'Service unavailable' : e.message;
    return json(res, status, {
      ok: false,
      error,
      code:
        typeof e.code === 'string' && e.statusCode
          ? e.code
          : ({ 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 503: 'SERVICE_UNAVAILABLE' })[status] || 'REQUEST_FAILED',
    });
  }
});

server.on('close', () => clearInterval(timer));
const shutdown = () => {
  clearInterval(timer);
  server.close(() => process.exit(0));
};
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

const listenTarget = process.argv[2];
if (listenTarget && !/^\d+$/.test(listenTarget)) {
  server.listen(listenTarget, () => process.send && process.send('ready'));
} else {
  const rawPort = Number(listenTarget ?? env.PORT ?? 0);
  const safePort = Number.isInteger(rawPort) && rawPort >= 0 && rawPort < 65536 ? rawPort : 0;
  server.listen(safePort, '127.0.0.1', () => process.send && process.send('ready'));
}
  if (String(url) !== 'https://test.invalid/auth/v1/user') {
    throw new Error('Unexpected external request in test');
  }
  const id = headers?.authorization?.slice(7);
  if (!['alice', 'bob', 'carol', 'owner'].includes(id)) {
    return new Response('', { status: 401 });
  }
  return Response.json({
    id,
    email_confirmed_at: 'test',
    app_metadata: { halaa_admin: id === 'owner' },
  });
};

import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { SqliteGiftRepository, commerceError } from '../sqlite-gift-repository.mjs';
import { createCentralAdminSystem } from '../../../central-admin-router.mjs';
import {
  initUsersDb,
  upsertUser,
  getUserFullProfile,
  listUsers,
  updateUser,
  setUserPermission,
  recordUserIp,
} from '../../../users-db.mjs';
import {
  initHalaaCoreDb,
  loginWithIdentity,
  linkExternalAccount,
  transferGold,
  adminAdjustGold,
  addUserXp,
  adminGrantBadge,
  adminRevokeBadge,
  createOrUpdatePrivateRoom,
  manageRoomMember,
} from '../../../halaa-core-db.mjs';
import { initAdminRbacDb } from '../../../halaa-admin-rbac-db.mjs';
import {
  detectIdentifierType,
  initUnifiedAuthDb,
  assertUserNotRestricted,
  syncVerifiedIdentity,
  loginUnified,
  listUserSessions,
  revokeAuthSession,
  revokeAllUserSessions,
  issueVerificationCode,
  completeAccountRecovery,
} from '../../unified-auth/unified-auth-service.mjs';

const env = process.env;
const authReady = Boolean(env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY);
const roomIds = new Set(JSON.parse(env.HALAA_ROOM_IDS || '["r1","r2","r3","r4","r5","r6"]'));

const db = new DatabaseSync(env.HALAA_DB || 'halaa.sqlite');
db.exec('PRAGMA busy_timeout=5000');
db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
initUsersDb(db);
initUnifiedAuthDb(db);
initHalaaCoreDb(db);
initAdminRbacDb(db);

function read(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  return row ? JSON.parse(row.value) : null;
}

function write(key, value) {
  db.prepare(
    'INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value'
  ).run(key, JSON.stringify(value));
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1')
    .split(',')[0]
    .trim();
}

async function body(req) {
  const chunks = [];
  let bytes = 0;
  for await (const c of req) {
    bytes += c.length;
    if (bytes > 16384) fail(413, 'Payload too large');
    chunks.push(c);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    fail(400, 'Invalid JSON');
  }
}

async function identity(req) {
  const authorization = req.headers.authorization || '';
  if (!authorization.startsWith('Bearer ')) fail(401, 'Unauthorized');
  if (!authReady) fail(503, 'Auth not configured');
  const result = await fetch(new URL('/auth/v1/user', env.SUPABASE_URL), {
    headers: { authorization, apikey: env.SUPABASE_PUBLISHABLE_KEY },
    signal: AbortSignal.timeout(8000),
  });
  if (!result.ok) fail(401, 'Unauthorized');
  const user = await result.json();
  if (!user.id || (!user.email_confirmed_at && !user.phone_confirmed_at)) fail(403, 'Forbidden');
  try {
    assertUserNotRestricted(db, user.id);
  } catch {
    throw commerceError('USER_RESTRICTED', 403);
  }
  db.prepare('INSERT OR IGNORE INTO commerce_accounts VALUES(?)').run(user.id);
  return user;
}

async function guestIdentity(req) {
  if ((req.headers.authorization || '').startsWith('Bearer ')) return identity(req);
  const gid = String(req.headers['x-guest-id'] || '').trim();
  if (!gid) fail(401, 'Unauthorized');
  return { id: gid, isGuest: true };
}

function publicProfilePatch(input) {
  return Object.fromEntries(
    ['username', 'display_name', 'gender', 'country_code', 'country_name']
      .filter((k) => input[k] !== undefined)
      .map((k) => [k, input[k]])
  );
}

function verifiedLink(user, data) {
  const provider = data.provider || user.app_metadata?.provider;
  const match = (user.identities || []).find((i) => i.provider === provider);
  if (!match) throw commerceError('IDENTITY_NOT_VERIFIED', 403);
  const providerUid = match.identity_data?.sub || match.id;
  const requested = data.providerUid || data.provider_account_id;
  if (!providerUid || (requested && requested !== providerUid)) {
    throw commerceError('IDENTITY_NOT_VERIFIED', 403);
  }
  return {
    provider,
    providerUid,
    identifier: match.identity_data?.email || match.identity_data?.phone || null,
  };
}

const DEFAULT_ROOM_CONFIG = {
  allowGuestEntry: true,
  allowGuestMic: false,
  allowGifts: true,
  allowGuestGifts: true,
};

function normalizeRoomConfig(cfg = {}) {
  return {
    ...DEFAULT_ROOM_CONFIG,
    ...cfg,
    allowGuestEntry: cfg.allowGuestEntry !== undefined ? Boolean(cfg.allowGuestEntry) : true,
    allowGuestMic: cfg.allowGuestMic !== undefined ? Boolean(cfg.allowGuestMic) : false,
    allowGifts: cfg.allowGifts !== undefined ? Boolean(cfg.allowGifts) : true,
    allowGuestGifts: cfg.allowGuestGifts !== undefined ? Boolean(cfg.allowGuestGifts) : true,
  };
}

if (!read('rooms-config:global')) write('rooms-config:global', DEFAULT_ROOM_CONFIG);
const getRoomConfig = (room = '') => {
  const g = read('rooms-config:global') || DEFAULT_ROOM_CONFIG;
  const r = room ? read('rooms-config:' + room) || {} : {};
  return normalizeRoomConfig({ ...g, ...r });
};

const validRoom = (room) =>
  typeof room === 'string' && (roomIds.has(room) || Boolean(read('room:' + room)));

const repository = new SqliteGiftRepository({ db });

function admit(user, room, ttl) {
  db.prepare(
    'INSERT INTO gift_admissions VALUES(?,?,?,?) ON CONFLICT(room_id,user_id) DO UPDATE SET guest=excluded.guest,expires_at=excluded.expires_at'
  ).run(room, user.id, Number(Boolean(user.isGuest)), Date.now() + ttl);
}

function roomBan(room, id) {
  const ban = centralAdmin.voiceRoom(room).bannedUsers[id];
  return ban && Date.parse(ban.until) > Date.now();
}

function checkRoom(user, room) {
  if (!validRoom(room)) throw commerceError('ROOM_NOT_FOUND', 404);
  if (read('zego-ban:' + room + ':' + user.id) || roomBan(room, user.id)) {
    throw commerceError('ROOM_FORBIDDEN', 403);
  }
  if (user.isGuest && !getRoomConfig(room).allowGuestEntry) {
    throw commerceError('GUEST_ENTRY_DISABLED', 403);
  }
}

function requireAdmission(user, room) {
  checkRoom(user, room);
  if (
    !db
      .prepare('SELECT 1 FROM gift_admissions WHERE room_id=? AND user_id=? AND expires_at>?')
      .get(room, user.id, Date.now())
  ) {
    throw commerceError('ROOM_ADMISSION_REQUIRED', 403);
  }
}

function commercePolicy({ user, recipientId, roomId, operation }) {
  const manifest = centralAdmin.manifest();
  if (
    manifest.features.wallet?.enabled === false ||
    (operation !== 'transfer' &&
      (manifest.features.gifts_store?.enabled === false ||
        centralAdmin.controlSync.getCurrentConfig().value.features.gifts === false))
  ) {
    throw commerceError('FEATURE_DISABLED', 503);
  }
  if (
    (operation === 'transfer' && !manifest.permissions.canTransferWallet) ||
    (operation === 'send' && !manifest.permissions.canSendGift)
  ) {
    throw commerceError('FORBIDDEN', 403);
  }
  let guest = Boolean(user.isGuest);
  if (roomId) {
    checkRoom(user, roomId);
    const admission = db.prepare(
      'SELECT guest FROM gift_admissions WHERE room_id=? AND user_id=? AND expires_at>?'
    );
    if (!admission.get(roomId, user.id, Date.now())) {
      throw commerceError('ROOM_ADMISSION_REQUIRED', 403);
    }
    const recipient = admission.get(roomId, recipientId, Date.now());
    if (!recipient) throw commerceError('RECIPIENT_NOT_FOUND', 404);
    if (read('zego-ban:' + roomId + ':' + recipientId) || roomBan(roomId, recipientId)) {
      throw commerceError('ROOM_FORBIDDEN', 403);
    }
    const config = getRoomConfig(roomId);
    guest ||= Boolean(recipient.guest);
    if (!config.allowGifts || (guest && !config.allowGuestGifts)) {
      throw commerceError('ROOM_GIFTS_DISABLED', 403);
    }
  }
  if (
    recipientId &&
    !guest &&
    !db.prepare('SELECT 1 FROM commerce_accounts WHERE user_id=?').get(recipientId)
  ) {
    throw commerceError('RECIPIENT_NOT_FOUND', 404);
  }
  if (recipientId && !guest) {
    try {
      assertUserNotRestricted(db, recipientId);
    } catch {
      throw commerceError('USER_RESTRICTED', 403);
    }
  }
  return guest;
}

const centralAdmin = createCentralAdminSystem({
  manifestStore: { load: () => read('ui:manifest'), save: (value) => write('ui:manifest', value) },
  repository,
  read,
  identity,
  guestIdentity,
  roomCheck: requireAdmission,
  policy: commercePolicy,
  roomOwner: (room) => read('room:' + room)?.owner || null,
  dataDir: env.HALAA_DATA_DIR,
  ledgerStorage: {
    atomic: (fn) => repository.atomic(fn),
    load: () => read('finance:ledger'),
    save: (value) => write('finance:ledger', value),
  },
});

const timer = setInterval(() => centralAdmin.delivery.drain().catch(() => {}), 250);
timer.unref();

async function withUnifiedAuth(fn) {
  return fn();
}

export const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && ['/health', '/healthz'].includes(path)) {
      return json(res, 200, {
        ok: true,
        service: 'halaa-room-service',
        voice: { provider: 'zego', configured: false },
        authConfigured: authReady,
        commerce: centralAdmin.delivery.health(),
      });
    }
    const requireCoreAdmin = async () => {
      if ((req.headers.authorization || '').startsWith('Bearer ') && authReady) {
        const u = await identity(req);
        if (u.app_metadata?.halaa_admin !== true) fail(403, 'Forbidden');
        return u.id;
      }
      const sec = env.HALAA_ADMIN_SECRET;
      if (sec && req.headers['x-admin-secret'] === sec) {
        return String(req.headers['x-admin-id'] || 'admin');
      }
      fail(403, 'Forbidden');
    };
    if (await centralAdmin.handleRequest(req, res)) return;

    if (req.method === 'POST' && path === '/api/rooms/config') {
      const data = await body(req);
      const room = typeof data.room === 'string' ? data.room.trim() : '';
      if (room && !validRoom(room)) fail(404, 'Room not found');
      const actor = await identity(req);
      if (actor.app_metadata?.halaa_admin !== true && (!room || read('room:' + room)?.owner !== actor.id)) {
        fail(403, 'Forbidden');
      }
      const prev = room ? read('rooms-config:' + room) || {} : read('rooms-config:global') || DEFAULT_ROOM_CONFIG;
      const next = normalizeRoomConfig({ ...prev, ...data });
      write(room ? 'rooms-config:' + room : 'rooms-config:global', next);
      return json(res, 200, { ok: true, room: room || 'global', config: getRoomConfig(room) });
    }

    if (req.method === 'POST' && (path === '/api/zego/token' || path === '/api/token')) {
      const data = await body(req);
      const room = String(data.room || data.roomID || '').trim();
      const user = await guestIdentity(req);
      checkRoom(user, room);
      write('member:' + user.id, { id: user.id });
      admit(user, room, path === '/api/token' ? 300000 : 900000);
      return json(res, 200, { ok: true, room, userID: user.id, token: 'test-token' });
    }

    if (req.method === 'GET' && path === '/api/users') {
      await requireCoreAdmin();
      const q = new URL(req.url, 'http://localhost').searchParams;
      return json(res, 200, listUsers(db, { search: q.get('search') || q.get('q') || undefined }));
    }
    if (req.method === 'POST' && path === '/api/users') {
      const user = await identity(req);
      const input = await body(req);
      if (input.id && input.id !== user.id) fail(403, 'Forbidden');
      const data = { ...publicProfilePatch(input), id: user.id, email: user.email, phone: user.phone };
      const ip = clientIp(req);
      const saved = upsertUser(db, { ...data, last_ip: ip });
      if (saved?.id && ip) recordUserIp(db, saved.id, ip, data.action || 'register', req.headers['user-agent'] || null, data.country_code || null);
      return json(res, 200, getUserFullProfile(db, saved.id) || saved);
    }
    const permMatch = path.match(/^\/api\/users\/([^/]+)\/permissions$/);
    if (req.method === 'POST' && permMatch) {
      const adminId = await requireCoreAdmin();
      const id = decodeURIComponent(permMatch[1]);
      const data = await body(req);
      const code = data.code || data.permission;
      if (!code) fail(400, 'Permission code required');
      const granted = data.granted !== undefined ? Boolean(data.granted) : true;
      setUserPermission(db, id, code, granted, adminId);
      return json(res, 200, { ok: true, profile: getUserFullProfile(db, id) });
    }
    const userMatch = path.match(/^\/api\/users\/([^/]+)$/);
    if (req.method === 'GET' && userMatch) {
      if ((await identity(req)).id !== decodeURIComponent(userMatch[1])) await requireCoreAdmin();
      const profile = getUserFullProfile(db, decodeURIComponent(userMatch[1]));
      if (!profile) fail(404, 'User not found');
      return json(res, 200, profile);
    }
    if (req.method === 'PATCH' && userMatch) {
      const id = decodeURIComponent(userMatch[1]);
      if ((await identity(req)).id !== id) fail(403, 'Forbidden');
      const updated = updateUser(db, id, publicProfilePatch(await body(req)));
      if (!updated) fail(404, 'User not found');
      return json(res, 200, getUserFullProfile(db, id) || updated);
    }

    const resolveCoreUserId = async () => (await identity(req)).id;
    if (req.method === 'POST' && path === '/api/auth/session/sync') {
      const data = await body(req);
      const user = await identity(req);
      return json(res, 200, await withUnifiedAuth(() => syncVerifiedIdentity(db, { ...verifiedLink(user, data), userId: user.id, isVerified: true })));
    }
    if (req.method === 'POST' && path === '/api/auth/unified-login') {
      const data = await body(req);
      const provider = data.provider || detectIdentifierType(data.identifier);
      if (!['email', 'username'].includes(provider)) {
        const user = await identity(req);
        const link = verifiedLink(user, { ...data, provider });
        const verified = db.prepare('SELECT user_id FROM auth_linked_accounts WHERE provider=? AND provider_uid=? AND is_verified=1').get(link.provider, link.providerUid);
        if (verified?.user_id !== user.id) fail(403, 'Identity not linked');
        data.providerUid = link.providerUid;
        data.identifier = link.identifier;
      }
      return json(res, 200, await withUnifiedAuth(() => loginUnified(db, { ...data, provider, ipAddress: clientIp(req), userAgent: req.headers['user-agent'] || '' })));
    }
    if (req.method === 'GET' && path === '/api/auth/account-security') {
      const userId = await resolveCoreUserId();
      return json(res, 200, await withUnifiedAuth(() => ({ sessions: listUserSessions(db, userId) })));
    }
    if (req.method === 'POST' && path === '/api/auth/sessions/revoke') {
      const data = await body(req);
      const userId = await resolveCoreUserId();
      return json(res, 200, await withUnifiedAuth(() => revokeAuthSession(db, { sessionId: data.sessionId || data.session_id, userId })));
    }
    if (req.method === 'POST' && path === '/api/auth/sessions/revoke-all') {
      const data = await body(req);
      const userId = await resolveCoreUserId();
      return json(res, 200, await withUnifiedAuth(() => revokeAllUserSessions(db, { ...data, user_id: userId, ip_address: clientIp(req) })));
    }
    if (req.method === 'POST' && path === '/api/auth/recovery/request') {
      const data = await body(req);
      if (!env.HALAA_RECOVERY_DELIVERY_URL?.startsWith('https://') || !env.HALAA_RECOVERY_DELIVERY_TOKEN) {
        throw commerceError('RECOVERY_DELIVERY_UNAVAILABLE', 503);
      }
      if (!['email', 'sms', 'phone'].includes(data.channel)) throw commerceError('INVALID_CHANNEL');
      const issued = await withUnifiedAuth(() => issueVerificationCode(db, { channel: data.channel, target: data.target, purpose: 'recovery' }));
      const response = await fetch(env.HALAA_RECOVERY_DELIVERY_URL, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: { authorization: 'Bearer ' + env.HALAA_RECOVERY_DELIVERY_TOKEN, 'content-type': 'application/json' },
        body: JSON.stringify({ channel: issued.channel, target: data.target, code: issued.code, expiresAt: issued.expiresAt }),
      });
      if (!response.ok) throw commerceError('RECOVERY_DELIVERY_UNAVAILABLE', 503);
      return json(res, 202, { ok: true, targetMasked: issued.targetMasked, expiresAt: issued.expiresAt });
    }
    if (req.method === 'POST' && path === '/api/auth/recovery/complete') {
      const data = await body(req);
      return json(res, 200, await withUnifiedAuth(() => completeAccountRecovery(db, { ...data, ip_address: clientIp(req) })));
    }
    if (req.method === 'POST' && path === '/auth/login') {
      const user = await identity(req);
      const data = await body(req);
      return json(res, 200, loginWithIdentity(db, { user_id: user.id, email: user.email, device_name: data.device_name, device_id: data.device_id, ip_address: clientIp(req) }));
    }
    if (req.method === 'POST' && path === '/auth/link-account') {
      const data = await body(req);
      const user = await identity(req);
      const link = verifiedLink(user, data);
      return json(res, 200, linkExternalAccount(db, { user_id: user.id, provider: link.provider, provider_account_id: link.providerUid, provider_email: link.identifier, verified: 1 }));
    }
    if (req.method === 'POST' && path === '/wallet/transfer') {
      const data = await body(req);
      const userId = await resolveCoreUserId();
      return json(res, 200, transferGold(db, { ...data, from_user_id: userId }));
    }
    if (req.method === 'POST' && path === '/wallet/admin-adjustment') {
      const adminId = await requireCoreAdmin();
      const data = await body(req);
      return json(res, 200, adminAdjustGold(db, { ...data, admin_actor_id: adminId, ip_address: clientIp(req) }));
    }
    if (req.method === 'POST' && path === '/levels/xp') {
      await requireCoreAdmin();
      const data = await body(req);
      return json(res, 200, addUserXp(db, data.user_id, Number(data.xp_delta ?? data.xp ?? 0), data.reason || 'activity'));
    }
    if (req.method === 'POST' && path === '/admin/badges/grant') {
      const adminId = await requireCoreAdmin();
      const data = await body(req);
      return json(res, 200, adminGrantBadge(db, { ...data, granted_by: adminId }));
    }
    if (req.method === 'POST' && path === '/admin/badges/revoke') {
      const adminId = await requireCoreAdmin();
      const data = await body(req);
      return json(res, 200, adminRevokeBadge(db, { ...data, revoked_by: adminId }));
    }
    if (req.method === 'POST' && path === '/rooms/private') {
      const data = await body(req);
      const userId = await resolveCoreUserId();
      const existing = data.room_id && db.prepare('SELECT owner_user_id FROM rooms WHERE room_id=?').get(data.room_id);
      if (existing && existing.owner_user_id !== userId) fail(403, 'Forbidden');
      return json(res, 200, createOrUpdatePrivateRoom(db, { ...data, owner_user_id: userId }));
    }
    if (req.method === 'POST' && path === '/rooms/members') {
      const data = await body(req);
      const userId = await resolveCoreUserId();
      if (db.prepare('SELECT owner_user_id FROM rooms WHERE room_id=?').get(data.room_id)?.owner_user_id !== userId) fail(403, 'Forbidden');
      return json(res, 200, manageRoomMember(db, { ...data, assigned_by: userId }));
    }

    return json(res, 404, { ok: false, error: 'Not found', code: 'NOT_FOUND' });
  } catch (e) {
    const status = e.status || e.statusCode || 503;
    const error = status >= 500 && !(e.status || e.statusCode) ? 'Service unavailable' : e.message;
    return json(res, status, {
      ok: false,
      error,
      code:
        typeof e.code === 'string' && e.statusCode
          ? e.code
          : ({ 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 503: 'SERVICE_UNAVAILABLE' })[status] || 'REQUEST_FAILED',
    });
  }
});

server.on('close', () => clearInterval(timer));
server.listen(process.argv[2], () => process.send && process.send('ready'));
