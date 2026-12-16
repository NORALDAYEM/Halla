import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;
const CODE_EXPIRY_MS = 10 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60 * 1000;
const DEFAULT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const REMEMBER_ME_TTL_MS = 30 * 24 * 60 * 60 * 1000;
function createAuthError(code, message, extra = {}) {
  const err = new Error(message || code);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value ?? '')).digest('hex');
}

function toSqliteUtc(ms = Date.now()) {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
}

function parseUtcMs(value) {
  if (!value) return NaN;
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(str)) {
    return Date.parse(str.replace(' ', 'T') + 'Z');
  }
  return Date.parse(str);
}

function tableExists(db, tableName) {
  const row = db
    .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1")
    .get(tableName);
  return Boolean(row?.ok);
}

export function initUnifiedAuthDb(db) {
  if (!db || typeof db.exec !== 'function') {
    throw createAuthError('INVALID_DB', 'A valid SQLite database instance is required.');
  }
  const relativeUrl = new URL('../../../migrations/004_halaa_unified_auth_security.sql', import.meta.url);
  const fallbackPath = path.resolve(process.cwd(), 'server', 'migrations', '004_halaa_unified_auth_security.sql');
  const migrationTarget = fs.existsSync(relativeUrl) ? relativeUrl : fallbackPath;
  if (!fs.existsSync(migrationTarget)) {
    throw createAuthError('MIGRATION_NOT_FOUND', 'Migration 004_halaa_unified_auth_security.sql was not found.');
  }
  const sql = fs.readFileSync(migrationTarget, 'utf8');
  db.exec(sql);
  return { ok: true };
}

export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 254) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : null;
}

export function normalizeUsername(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/^@+/, '').toLowerCase();
  if (!trimmed) return null;
  return /^[a-z0-9._-]{3,32}$/.test(trimmed) ? trimmed : null;
}

export function normalizePhoneE164(raw) {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('00')) {
    cleaned = '+' + cleaned.slice(2);
  }
  return /^\+[1-9]\d{7,14}$/.test(cleaned) ? cleaned : null;
}

export function detectIdentifierType(raw) {
  if (normalizeEmail(raw)) return 'email';
  if (normalizePhoneE164(raw)) return 'phone';
  if (normalizeUsername(raw)) return 'username';
  return 'unknown';
}

export function maskIdentifier(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return '***';
  const type = detectIdentifierType(raw);
  if (type === 'email') {
    const email = normalizeEmail(raw);
    const [local, domain] = email.split('@');
    const prefix = local.length <= 2 ? local[0] || '*' : local.slice(0, 2);
    return `${prefix}***@${domain}`;
  }
  if (type === 'phone') {
    const phone = normalizePhoneE164(raw);
    const head = phone.slice(0, Math.min(4, phone.length - 2));
    const tail = phone.slice(-2);
    return `${head}****${tail}`;
  }
  if (type === 'username') {
    const uname = normalizeUsername(raw);
    if (uname.length <= 2) return `${uname[0] || '*'}***`;
    return `${uname[0]}***${uname.slice(-1)}`;
  }
  return '***';
}

export function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 6) {
    throw createAuthError('WEAK_PASSWORD', 'Password must be at least 6 characters long.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt, algo: 'scrypt' };
}

export function verifyPassword(password, hash, salt) {
  if (typeof password !== 'string' || typeof hash !== 'string' || typeof salt !== 'string') {
    return false;
  }
  if (!hash || !salt) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function getAttemptKeyHash(keyType, keyValue) {
  return sha256(`${String(keyType || 'unknown')}:${String(keyValue || '').trim().toLowerCase()}`);
}

export function checkBruteForceLock(db, keyType, keyValue) {
  const keyHash = getAttemptKeyHash(keyType, keyValue);
  const row = db
    .prepare('SELECT attempts, locked_until, updated_at FROM auth_failed_attempts WHERE key_hash = ? LIMIT 1')
    .get(keyHash);
  if (!row) {
    return { locked: false, attempts: 0, lockedUntil: null, remainingSeconds: 0 };
  }
  const lockedUntilMs = parseUtcMs(row.locked_until);
  const nowMs = Date.now();
  if (Number.isFinite(lockedUntilMs) && lockedUntilMs > nowMs) {
    return {
      locked: true,
      attempts: Number(row.attempts || 0),
      lockedUntil: row.locked_until,
      remainingSeconds: Math.ceil((lockedUntilMs - nowMs) / 1000)
    };
  }
  const updatedMs = parseUtcMs(row.updated_at);
  if (!Number.isFinite(updatedMs) || nowMs - updatedMs > LOCK_WINDOW_MS) {
    db.prepare('DELETE FROM auth_failed_attempts WHERE key_hash = ?').run(keyHash);
    return { locked: false, attempts: 0, lockedUntil: null, remainingSeconds: 0 };
  }
  return { locked: false, attempts: Number(row.attempts || 0), lockedUntil: null, remainingSeconds: 0 };
}

export function recordFailedLoginAttempt(db, keyType, keyValue) {
  const keyHash = getAttemptKeyHash(keyType, keyValue);
  const nowMs = Date.now();
  const nowStr = toSqliteUtc(nowMs);
  const existing = db
    .prepare('SELECT attempts, locked_until, updated_at FROM auth_failed_attempts WHERE key_hash = ? LIMIT 1')
    .get(keyHash);

  let attempts = 1;
  if (existing) {
    const updatedMs = parseUtcMs(existing.updated_at);
    const lockedMs = parseUtcMs(existing.locked_until);
    const windowExpired = !Number.isFinite(updatedMs) || nowMs - updatedMs > LOCK_WINDOW_MS;
    const lockExpired = Number.isFinite(lockedMs) && lockedMs <= nowMs;
    attempts = windowExpired || lockExpired ? 1 : Number(existing.attempts || 0) + 1;
  }

  const locked = attempts >= MAX_FAILED_ATTEMPTS;
  const lockedUntil = locked ? toSqliteUtc(nowMs + LOCK_WINDOW_MS) : null;

  db.prepare(
    `INSERT INTO auth_failed_attempts (key_hash, key_type, attempts, locked_until, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(key_hash) DO UPDATE SET
       key_type = excluded.key_type,
       attempts = excluded.attempts,
       locked_until = excluded.locked_until,
       updated_at = excluded.updated_at`
  ).run(keyHash, String(keyType || 'unknown'), attempts, lockedUntil, nowStr);

  return { locked, attempts, lockedUntil };
}

export function clearFailedLoginAttempts(db, keyType, keyValue) {
  const keyHash = getAttemptKeyHash(keyType, keyValue);
  db.prepare('DELETE FROM auth_failed_attempts WHERE key_hash = ?').run(keyHash);
  return { cleared: true };
}

export function assertUserNotRestricted(db, userId) {
  if (!userId) {
    throw createAuthError('USER_ID_REQUIRED', 'userId is required.');
  }
  const nowStr = toSqliteUtc(Date.now());
  const row = db
    .prepare(
      `SELECT id, restriction_type, reason, expires_at
       FROM auth_account_restrictions
       WHERE user_id = ? AND active = 1 AND (expires_at IS NULL OR expires_at > ?)
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .get(String(userId), nowStr);

  const account = db.prepare('SELECT status FROM users WHERE id=?').get(String(userId));
  if (row || (account && ['banned','suspended','blocked','disabled','frozen'].includes(account.status))) {
    throw createAuthError('USER_RESTRICTED', 'User account is currently restricted.', {
      status:403,restrictionType:row?.restriction_type || account.status,
      reason:row?.reason || null,
      expiresAt:row?.expires_at || null
    });
  }
  return { allowed: true };
}

export function createAuthSession(
  db,
  { userId, deviceId = null, platform = null, deviceName = null, ipAddress = null, userAgent = null, rememberMe = false, isTrusted = false }
) {
  if (!userId) {
    throw createAuthError('USER_ID_REQUIRED', 'userId is required to create a session.');
  }
  assertUserNotRestricted(db, userId);

  const nowMs = Date.now();
  const nowStr = toSqliteUtc(nowMs);
  const ttlMs = rememberMe ? REMEMBER_ME_TTL_MS : DEFAULT_SESSION_TTL_MS;
  const expiresAt = toSqliteUtc(nowMs + ttlMs);
  const sessionId = crypto.randomUUID();
  const refreshToken = crypto.randomBytes(32).toString('hex');
  const refreshTokenHash = sha256(refreshToken);
  const resolvedDeviceId = deviceId ? String(deviceId) : null;

  if (resolvedDeviceId) {
    db.prepare(
      `INSERT INTO auth_devices (device_id, user_id, platform, device_name, is_trusted, last_ip, last_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(device_id) DO UPDATE SET
         user_id = excluded.user_id,
         platform = COALESCE(excluded.platform, auth_devices.platform),
         device_name = COALESCE(excluded.device_name, auth_devices.device_name),
         is_trusted = CASE WHEN excluded.is_trusted = 1 THEN 1 WHEN auth_devices.user_id = excluded.user_id THEN auth_devices.is_trusted ELSE 0 END,
         last_ip = COALESCE(excluded.last_ip, auth_devices.last_ip),
         last_seen_at = excluded.last_seen_at`
    ).run(resolvedDeviceId, String(userId), platform, deviceName, isTrusted ? 1 : 0, ipAddress, nowStr, nowStr);
  }

  db.prepare(
    `INSERT INTO auth_sessions (session_id, user_id, refresh_token_hash, device_id, ip_address, user_agent, remember_me, status, expires_at, last_seen_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
  ).run(sessionId, String(userId), refreshTokenHash, resolvedDeviceId, ipAddress, userAgent, rememberMe ? 1 : 0, expiresAt, nowStr, nowStr);

  return {
    sessionId,
    userId: String(userId),
    refreshToken,
    expiresAt,
    deviceId: resolvedDeviceId,
    rememberMe: Boolean(rememberMe)
  };
}

export function refreshAuthSession(db, { refreshToken, ipAddress = null, userAgent = null }) {
  if (typeof refreshToken !== 'string' || !refreshToken.trim()) {
    throw createAuthError('INVALID_REFRESH_TOKEN', 'Refresh token is required.');
  }
  const tokenHash = sha256(refreshToken.trim());
  const session = db
    .prepare(
      `SELECT session_id, user_id, device_id, remember_me, status, expires_at
       FROM auth_sessions
       WHERE refresh_token_hash = ?
       LIMIT 1`
    )
    .get(tokenHash);

  if (!session || session.status !== 'active') {
    throw createAuthError('SESSION_INVALID', 'Session is invalid or revoked.');
  }
  const expiresMs = parseUtcMs(session.expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    db.prepare("UPDATE auth_sessions SET status = 'expired' WHERE session_id = ?").run(session.session_id);
    throw createAuthError('SESSION_EXPIRED', 'Session has expired.');
  }

  assertUserNotRestricted(db, session.user_id);

  const nowMs = Date.now();
  const nowStr = toSqliteUtc(nowMs);
  const ttlMs = session.remember_me ? REMEMBER_ME_TTL_MS : DEFAULT_SESSION_TTL_MS;
  const newExpiresAt = toSqliteUtc(nowMs + ttlMs);
  const newRefreshToken = crypto.randomBytes(32).toString('hex');
  const newRefreshTokenHash = sha256(newRefreshToken);

  db.prepare(
    `UPDATE auth_sessions
     SET refresh_token_hash = ?, expires_at = ?, last_seen_at = ?,
         ip_address = COALESCE(?, ip_address),
         user_agent = COALESCE(?, user_agent)
     WHERE session_id = ?`
  ).run(newRefreshTokenHash, newExpiresAt, nowStr, ipAddress, userAgent, session.session_id);

  return {
    sessionId: session.session_id,
    userId: session.user_id,
    refreshToken: newRefreshToken,
    expiresAt: newExpiresAt,
    deviceId: session.device_id || null
  };
}

export function listUserSessions(db, userId) {
  if (!userId) return [];
  return db
    .prepare(
      `SELECT s.session_id, s.user_id, s.device_id, s.ip_address, s.user_agent, s.remember_me, s.status,
              s.expires_at, s.revoked_at, s.last_seen_at, s.created_at,
              d.platform, d.device_name, d.is_trusted
       FROM auth_sessions s
       LEFT JOIN auth_devices d ON d.device_id = s.device_id AND d.user_id = s.user_id
       WHERE s.user_id = ?
       ORDER BY s.created_at DESC`
    )
    .all(String(userId));
}

export function revokeAuthSession(db, { sessionId, userId = null }) {
  if (!sessionId) throw createAuthError('SESSION_ID_REQUIRED', 'sessionId is required.');
  const nowStr = toSqliteUtc(Date.now());
  const result = userId
    ? db
        .prepare("UPDATE auth_sessions SET status = 'revoked', revoked_at = ? WHERE session_id = ? AND user_id = ? AND status = 'active'")
        .run(nowStr, String(sessionId), String(userId))
    : db
        .prepare("UPDATE auth_sessions SET status = 'revoked', revoked_at = ? WHERE session_id = ? AND status = 'active'")
        .run(nowStr, String(sessionId));
  return { revoked: Number(result?.changes || 0) > 0 };
}

export function revokeAllUserSessions(db, userId, { exceptSessionId = null, onlyUntrusted = false } = {}) {
  if (!userId) throw createAuthError('USER_ID_REQUIRED', 'userId is required.');
  const nowStr = toSqliteUtc(Date.now());
  let sql = "UPDATE auth_sessions SET status = 'revoked', revoked_at = ? WHERE user_id = ? AND status = 'active'";
  const params = [nowStr, String(userId)];

  if (exceptSessionId) {
    sql += ' AND session_id != ?';
    params.push(String(exceptSessionId));
  }
  if (onlyUntrusted) {
    sql += " AND (device_id IS NULL OR device_id NOT IN (SELECT device_id FROM auth_devices WHERE user_id = ? AND is_trusted = 1))";
    params.push(String(userId));
  }

  const result = db.prepare(sql).run(...params);
  return { revokedCount: Number(result?.changes || 0) };
}

function normalizeProviderIdentifier(provider, identifier) {
  if (!identifier) return null;
  if (provider === 'email') return normalizeEmail(identifier);
  if (provider === 'username') return normalizeUsername(identifier);
  if (provider === 'phone') return normalizePhoneE164(identifier);
  if (provider === 'google' || provider === 'facebook') {
    return normalizeEmail(identifier) || String(identifier).trim().toLowerCase();
  }
  return String(identifier).trim().toLowerCase();
}

export function resolveCanonicalUserId(db, { provider, providerUid = null, identifier = null, requireVerifiedPhone = true }) {
  const normProvider = String(provider || '').trim().toLowerCase();
  const normUid = providerUid ? String(providerUid).trim() : null;
  const normId = normalizeProviderIdentifier(normProvider, identifier);

  if (normUid) {
    const byUid = db
      .prepare('SELECT user_id, is_verified FROM auth_linked_accounts WHERE provider = ? AND provider_uid = ? LIMIT 1')
      .get(normProvider, normUid);
    if (byUid) {
      if (normProvider === 'phone' && requireVerifiedPhone && !byUid.is_verified) {
        return null;
      }
      return byUid.user_id;
    }
  }

  if (normId) {
    const byId = db
      .prepare('SELECT user_id, is_verified FROM auth_linked_accounts WHERE provider = ? AND identifier_normalized = ? LIMIT 1')
      .get(normProvider, normId);
    if (byId) {
      if (normProvider === 'phone' && requireVerifiedPhone && !byId.is_verified) {
        return null;
      }
      return byId.user_id;
    }
  }
  return null;
}

export const PASSWORD_LOGIN_PROVIDERS = ['email', 'username'];
export const PROOF_REQUIRED_LOGIN_PROVIDERS = ['google', 'facebook', 'phone'];
const SUPPORTED_LOGIN_PROVIDERS = [...PASSWORD_LOGIN_PROVIDERS, ...PROOF_REQUIRED_LOGIN_PROVIDERS];

/**
 * Derive a verified identity ONLY from a Supabase user object that the server
 * itself fetched with the client's access token (GET /auth/v1/user). Anything
 * the client sends (providerUid, identifier, isVerified) is a claim, never
 * proof: a supplied providerUid is only checked for equality with the derived
 * one. Google/Facebook require a matching entry in user.identities (OAuth
 * proof); phone/email require the matching *_confirmed_at timestamp (OTP /
 * confirmation proof). Username is not a Supabase identity and is rejected.
 */
export function deriveVerifiedIdentityFromSupabaseUser(user, { provider = null, providerUid = null } = {}) {
  const reject = () => {
    throw createAuthError('IDENTITY_NOT_VERIFIED', 'Identity could not be verified from the authenticated session.', { status: 403 });
  };
  if (!user || !user.id) reject();
  const requested = String(provider || user.app_metadata?.provider || '').trim().toLowerCase();
  if (!SUPPORTED_LOGIN_PROVIDERS.includes(requested) || requested === 'username') reject();
  const identities = Array.isArray(user.identities) ? user.identities : [];
  const identity = identities.find((i) => String(i?.provider || '').trim().toLowerCase() === requested);
  const toE164 = (value) => {
    if (typeof value !== 'string' || !value.trim()) return null;
    const trimmed = value.trim();
    // Supabase may return the phone without the leading '+'.
    return normalizePhoneE164(trimmed.startsWith('+') ? trimmed : `+${trimmed.replace(/[\s\-().]/g, '')}`);
  };

  let derivedUid = null;
  let identifier = null;
  if (requested === 'google' || requested === 'facebook') {
    if (!identity) reject();
    derivedUid = identity.identity_data?.sub || identity.id || null;
    identifier = normalizeEmail(identity.identity_data?.email);
  } else if (requested === 'phone') {
    if (!user.phone_confirmed_at) reject();
    identifier = toE164(user.phone) || toE164(identity?.identity_data?.phone);
    const identityPhone = toE164(identity?.identity_data?.phone);
    if (identityPhone && identifier && identityPhone !== identifier) reject();
    derivedUid = identifier;
  } else if (requested === 'email') {
    if (!user.email_confirmed_at) reject();
    identifier = normalizeEmail(user.email) || normalizeEmail(identity?.identity_data?.email);
    const identityEmail = normalizeEmail(identity?.identity_data?.email);
    if (identityEmail && identifier && identityEmail !== identifier) reject();
    derivedUid = identifier;
  }
  if (!derivedUid) reject();

  if (providerUid) {
    const claimed = normalizeProviderIdentifier(requested, String(providerUid)) || String(providerUid).trim();
    const derived = normalizeProviderIdentifier(requested, String(derivedUid)) || String(derivedUid).trim();
    if (claimed !== derived) reject();
  }
  return { userId: String(user.id), provider: requested, providerUid: String(derivedUid), identifier, isVerified: true };
}

export function syncVerifiedIdentity(db, { userId, provider, providerUid, identifier = null, isVerified = false }) {
  if (!userId || !provider || !providerUid) {
    throw createAuthError('INVALID_IDENTITY_PARAMS', 'userId, provider, and providerUid are required.');
  }
  const normProvider = String(provider).trim().toLowerCase();
  const normUid = String(providerUid).trim();
  const normId = normalizeProviderIdentifier(normProvider, identifier || normUid);
  const nowStr = toSqliteUtc(Date.now());

  const conflictByUid = db
    .prepare('SELECT user_id, is_verified FROM auth_linked_accounts WHERE provider = ? AND provider_uid = ? LIMIT 1')
    .get(normProvider, normUid);
  if (conflictByUid && conflictByUid.user_id !== String(userId)) {
    throw createAuthError('IDENTITY_ALREADY_LINKED', 'This identity is already linked to another account.');
  }

  if (normId) {
    const conflictById = db
      .prepare('SELECT user_id FROM auth_linked_accounts WHERE provider = ? AND identifier_normalized = ? LIMIT 1')
      .get(normProvider, normId);
    if (conflictById && conflictById.user_id !== String(userId)) {
      throw createAuthError('IDENTITY_ALREADY_LINKED', 'This identifier is already linked to another account.');
    }
  }

  if (conflictByUid) {
    db.prepare(
      `UPDATE auth_linked_accounts
       SET identifier_normalized = COALESCE(?, identifier_normalized),
           is_verified = CASE WHEN ? = 1 THEN 1 ELSE is_verified END,
           verified_at = CASE WHEN ? = 1 AND verified_at IS NULL THEN ? ELSE verified_at END
       WHERE provider = ? AND provider_uid = ?`
    ).run(normId, isVerified ? 1 : 0, isVerified ? 1 : 0, nowStr, normProvider, normUid);
  } else {
    db.prepare(
      `INSERT INTO auth_linked_accounts (id, user_id, provider, provider_uid, identifier_normalized, is_verified, verified_at, linked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), String(userId), normProvider, normUid, normId, isVerified ? 1 : 0, isVerified ? nowStr : null, nowStr);
  }

  return { userId: String(userId), provider: normProvider, providerUid: normUid, identifierNormalized: normId, isVerified: Boolean(isVerified || conflictByUid?.is_verified) };
}

export function linkIdentityToUser(db, { userId, provider, providerUid, identifier = null, isVerified = false, actorId = null }) {
  const result = syncVerifiedIdentity(db, { userId, provider, providerUid, identifier, isVerified });
  db.prepare(
    `INSERT INTO auth_merge_audit_logs (id, primary_user_id, secondary_user_id, action, verified_ownership, actor_id, details_json, created_at)
     VALUES (?, ?, ?, 'link_identity', ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    String(userId),
    String(userId),
    isVerified ? 1 : 0,
    String(actorId || userId),
    JSON.stringify({ provider: result.provider, identifierMasked: maskIdentifier(identifier || providerUid) }),
    toSqliteUtc(Date.now())
  );
  return result;
}

export function unlinkIdentityFromUser(db, { userId, provider, providerUid, actorId = null }) {
  if (!userId || !provider || !providerUid) {
    throw createAuthError('INVALID_IDENTITY_PARAMS', 'userId, provider, and providerUid are required.');
  }
  const normProvider = String(provider).trim().toLowerCase();
  const normUid = String(providerUid).trim();

  const existing = db
    .prepare('SELECT id, identifier_normalized FROM auth_linked_accounts WHERE user_id = ? AND provider = ? AND provider_uid = ? LIMIT 1')
    .get(String(userId), normProvider, normUid);
  if (!existing) {
    throw createAuthError('IDENTITY_NOT_FOUND', 'Linked identity not found for this user.');
  }

  const countRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM auth_linked_accounts WHERE user_id = ?')
    .get(String(userId));
  if (Number(countRow?.cnt || 0) <= 1) {
    throw createAuthError('CANNOT_UNLINK_LAST_AUTH_METHOD', 'Cannot unlink the last remaining authentication method.');
  }

  db.prepare('DELETE FROM auth_linked_accounts WHERE id = ?').run(existing.id);
  db.prepare(
    `INSERT INTO auth_merge_audit_logs (id, primary_user_id, secondary_user_id, action, verified_ownership, actor_id, details_json, created_at)
     VALUES (?, ?, ?, 'unlink_identity', 1, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    String(userId),
    String(userId),
    String(actorId || userId),
    JSON.stringify({ provider: normProvider, identifierMasked: maskIdentifier(existing.identifier_normalized || normUid) }),
    toSqliteUtc(Date.now())
  );

  return { unlinked: true, userId: String(userId), provider: normProvider };
}

export function mergeVerifiedAccounts(db, { primaryUserId, secondaryUserId, verifiedOwnership = false, actorId = null, details = {} }) {
  if (!primaryUserId || !secondaryUserId || String(primaryUserId) === String(secondaryUserId)) {
    throw createAuthError('INVALID_MERGE_REQUEST', 'Distinct primaryUserId and secondaryUserId are required.');
  }
  if (!verifiedOwnership) {
    throw createAuthError('OWNERSHIP_VERIFICATION_REQUIRED', 'Ownership of both accounts must be verified before merging.');
  }
  const nowStr = toSqliteUtc(Date.now());
  db.prepare('UPDATE auth_linked_accounts SET user_id = ? WHERE user_id = ?').run(String(primaryUserId), String(secondaryUserId));
  revokeAllUserSessions(db, String(secondaryUserId));
  db.prepare(
    `INSERT INTO auth_merge_audit_logs (id, primary_user_id, secondary_user_id, action, verified_ownership, actor_id, details_json, created_at)
     VALUES (?, ?, ?, 'merge_accounts', 1, ?, ?, ?)`
  ).run(crypto.randomUUID(), String(primaryUserId), String(secondaryUserId), String(actorId || primaryUserId), JSON.stringify(details || {}), nowStr);
  return { merged: true, primaryUserId: String(primaryUserId), secondaryUserId: String(secondaryUserId) };
}

export function isLoginMethodEnabled(db, provider) {
  const row = db
    .prepare('SELECT setting_value FROM auth_system_settings WHERE setting_key = ? LIMIT 1')
    .get(`auth.login.${provider}.enabled`);
  if (!row) return true;
  return !['false', '0', 'off', 'disabled'].includes(String(row.setting_value).trim().toLowerCase());
}

export function logLoginAttempt(db, { userId = null, identifierMasked, provider, outcome, failureReason = null, ipAddress = null, deviceId = null }) {
  db.prepare(
    `INSERT INTO auth_login_logs (id, user_id, identifier_masked, provider, outcome, failure_reason, ip_address, device_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(crypto.randomUUID(), userId ? String(userId) : null, identifierMasked || '***', String(provider), String(outcome), failureReason, ipAddress, deviceId, toSqliteUtc(Date.now()));
}

export function loginUnified(
  db,
  { identifier = null, password = null, provider = null, providerUid = null, verifiedProof = null, ipAddress = null, userAgent = null, deviceId = null, platform = null, deviceName = null, rememberMe = false }
) {
  const resolvedProvider = provider ? String(provider).trim().toLowerCase() : detectIdentifierType(identifier);
  if (!resolvedProvider || resolvedProvider === 'unknown' || !SUPPORTED_LOGIN_PROVIDERS.includes(resolvedProvider)) {
    throw createAuthError('INVALID_IDENTIFIER', 'Could not determine login identifier type.');
  }
  const isPasswordProvider = PASSWORD_LOGIN_PROVIDERS.includes(resolvedProvider);
  // Google/Facebook/phone logins need server-verified proof (see
  // deriveVerifiedIdentityFromSupabaseUser). The identifier alone is public
  // knowledge and must never mint a session. This check runs before any
  // account lookup or brute-force accounting so a missing proof reveals
  // nothing and cannot lock the victim's identifier.
  if (!isPasswordProvider) {
    const proofProvider = String(verifiedProof?.provider || '').trim().toLowerCase();
    if (proofProvider !== resolvedProvider || !verifiedProof?.userId || !verifiedProof?.providerUid) {
      logLoginAttempt(db, { identifierMasked: maskIdentifier(identifier || providerUid || ''), provider: resolvedProvider, outcome: 'failed', failureReason: 'IDENTITY_PROOF_REQUIRED', ipAddress, deviceId });
      throw createAuthError('IDENTITY_PROOF_REQUIRED', 'Verified provider proof is required for this login method.', { status: 403 });
    }
  }
  if (!isLoginMethodEnabled(db, resolvedProvider)) {
    throw createAuthError('LOGIN_METHOD_DISABLED', `Login method '${resolvedProvider}' is currently disabled.`);
  }

  const normId = normalizeProviderIdentifier(resolvedProvider, identifier || providerUid);
  const lockKey = normId || String(providerUid || '');
  const masked = maskIdentifier(identifier || providerUid || '');

  const lockStatus = checkBruteForceLock(db, resolvedProvider, lockKey);
  if (lockStatus.locked) {
    logLoginAttempt(db, { identifierMasked: masked, provider: resolvedProvider, outcome: 'locked', failureReason: 'BRUTE_FORCE_LOCK', ipAddress, deviceId });
    throw createAuthError('ACCOUNT_TEMPORARILY_LOCKED', 'Too many failed attempts. Please try again later.', lockStatus);
  }

  const userId = resolveCanonicalUserId(db, { provider: resolvedProvider, providerUid, identifier, requireVerifiedPhone: true });
  if (!userId) {
    const attemptState = recordFailedLoginAttempt(db, resolvedProvider, lockKey);
    logLoginAttempt(db, { identifierMasked: masked, provider: resolvedProvider, outcome: 'failed', failureReason: 'USER_NOT_FOUND', ipAddress, deviceId });
    throw createAuthError('INVALID_CREDENTIALS', 'Invalid credentials.', attemptState);
  }

  if (!isPasswordProvider) {
    const normClaim = (value) => (value ? normalizeProviderIdentifier(resolvedProvider, String(value)) || String(value).trim() : null);
    const claimedUid = normClaim(providerUid);
    const claimedIdentifier = identifier ? normalizeProviderIdentifier(resolvedProvider, identifier) : null;
    const proofUid = normClaim(verifiedProof.providerUid);
    const proofIdentifier = verifiedProof.identifier ? normalizeProviderIdentifier(resolvedProvider, verifiedProof.identifier) : null;
    const proofMatches =
      String(verifiedProof.userId) === String(userId) &&
      (!claimedUid || claimedUid === proofUid) &&
      (!claimedIdentifier || claimedIdentifier === proofIdentifier || claimedIdentifier === proofUid);
    if (!proofMatches) {
      logLoginAttempt(db, { userId, identifierMasked: masked, provider: resolvedProvider, outcome: 'failed', failureReason: 'IDENTITY_NOT_VERIFIED', ipAddress, deviceId });
      throw createAuthError('IDENTITY_NOT_VERIFIED', 'Identity could not be verified from the authenticated session.', { status: 403 });
    }
  }

  if (isPasswordProvider) {
    const cred = db.prepare('SELECT password_hash, password_salt FROM auth_credentials WHERE user_id = ? LIMIT 1').get(userId);
    if (!cred || !verifyPassword(password, cred.password_hash, cred.password_salt)) {
      const attemptState = recordFailedLoginAttempt(db, resolvedProvider, lockKey);
      logLoginAttempt(db, { userId, identifierMasked: masked, provider: resolvedProvider, outcome: 'failed', failureReason: 'INVALID_PASSWORD', ipAddress, deviceId });
      throw createAuthError('INVALID_CREDENTIALS', 'Invalid credentials.', attemptState);
    }
  }

  try {
    assertUserNotRestricted(db, userId);
  } catch (err) {
    logLoginAttempt(db, { userId, identifierMasked: masked, provider: resolvedProvider, outcome: 'blocked', failureReason: err.code, ipAddress, deviceId });
    throw err;
  }

  clearFailedLoginAttempts(db, resolvedProvider, lockKey);
  const session = createAuthSession(db, { userId, deviceId, platform, deviceName, ipAddress, userAgent, rememberMe });
  logLoginAttempt(db, { userId, identifierMasked: masked, provider: resolvedProvider, outcome: 'success', ipAddress, deviceId });

  return { userId, provider: resolvedProvider, session };
}

function normalizeTargetByChannel(channel, target) {
  const ch = String(channel || '').trim().toLowerCase();
  if (ch === 'email') return normalizeEmail(target);
  if (ch === 'phone' || ch === 'sms') return normalizePhoneE164(target);
  return typeof target === 'string' && target.trim() ? target.trim().toLowerCase() : null;
}

// INTERNAL ONLY: the returned `code` is a secret. Callers must deliver it
// through a secure channel (see recovery-delivery.mjs) and must never
// serialize it into an HTTP response or a log line.
export function issueVerificationCode(db, { userId = null, channel, target, purpose = 'verification' }) {
  const normChannel = String(channel || '').trim().toLowerCase();
  const targetNormalized = normalizeTargetByChannel(normChannel, target);
  const normPurpose = String(purpose || 'verification').trim().toLowerCase();
  if (!normChannel || !targetNormalized) {
    throw createAuthError('INVALID_VERIFICATION_TARGET', 'Valid channel and target are required.');
  }

  const nowMs = Date.now();
  const nowStr = toSqliteUtc(nowMs);

  const recent = db
    .prepare(
      `SELECT id, resend_available_at
       FROM auth_verification_codes
       WHERE channel = ? AND target_normalized = ? AND purpose = ? AND consumed_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .get(normChannel, targetNormalized, normPurpose);

  if (recent && recent.resend_available_at) {
    const resendMs = parseUtcMs(recent.resend_available_at);
    if (Number.isFinite(resendMs) && resendMs > nowMs) {
      throw createAuthError('RESEND_COOLDOWN_ACTIVE', 'Please wait before requesting another code.', {
        retryAfterSeconds: Math.ceil((resendMs - nowMs) / 1000)
      });
    }
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = sha256(code);
  const expiresAt = toSqliteUtc(nowMs + CODE_EXPIRY_MS);
  const resendAvailableAt = toSqliteUtc(nowMs + RESEND_COOLDOWN_MS);
  const id = crypto.randomUUID();

  db.prepare(
    `INSERT INTO auth_verification_codes (id, user_id, channel, target_normalized, purpose, code_hash, expires_at, attempts, max_attempts, resend_available_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
  ).run(id, userId ? String(userId) : null, normChannel, targetNormalized, normPurpose, codeHash, expiresAt, MAX_CODE_ATTEMPTS, resendAvailableAt, nowStr);

  return { id, channel: normChannel, targetMasked: maskIdentifier(targetNormalized), purpose: normPurpose, code, expiresAt, resendAvailableAt };
}

// Remove an unconsumed code, e.g. when delivery failed, so it can never
// be used to complete verification/recovery.
export function invalidateVerificationCode(db, id) {
  if (!id) return { invalidated: false };
  const result = db
    .prepare('DELETE FROM auth_verification_codes WHERE id = ? AND consumed_at IS NULL')
    .run(String(id));
  return { invalidated: Number(result.changes || 0) > 0 };
}

export function verifyCode(db, { channel, target, purpose = 'verification', code }) {
  const normChannel = String(channel || '').trim().toLowerCase();
  const targetNormalized = normalizeTargetByChannel(normChannel, target);
  const normPurpose = String(purpose || 'verification').trim().toLowerCase();
  if (!normChannel || !targetNormalized || typeof code !== 'string' || !code.trim()) {
    throw createAuthError('INVALID_CODE_INPUT', 'Channel, target, and code are required.');
  }

  const row = db
    .prepare(
      `SELECT id, user_id, code_hash, expires_at, attempts, max_attempts
       FROM auth_verification_codes
       WHERE channel = ? AND target_normalized = ? AND purpose = ? AND consumed_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .get(normChannel, targetNormalized, normPurpose);

  if (!row) {
    throw createAuthError('CODE_NOT_FOUND', 'No active verification code found.');
  }

  const nowMs = Date.now();
  const expiresMs = parseUtcMs(row.expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    throw createAuthError('CODE_EXPIRED', 'Verification code has expired.');
  }
  if (Number(row.attempts || 0) >= Number(row.max_attempts || MAX_CODE_ATTEMPTS)) {
    throw createAuthError('MAX_CODE_ATTEMPTS_EXCEEDED', 'Maximum verification attempts exceeded.');
  }

  const providedBuf = Buffer.from(sha256(code.trim()), 'hex');
  const expectedBuf = Buffer.from(String(row.code_hash), 'hex');
  const match = providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf);

  if (!match) {
    const nextAttempts = Number(row.attempts || 0) + 1;
    db.prepare('UPDATE auth_verification_codes SET attempts = ? WHERE id = ?').run(nextAttempts, row.id);
    throw createAuthError('INVALID_CODE', 'Invalid verification code.', {
      attemptsRemaining: Math.max(0, Number(row.max_attempts || MAX_CODE_ATTEMPTS) - nextAttempts)
    });
  }

  const nowStr = toSqliteUtc(nowMs);
  db.prepare('UPDATE auth_verification_codes SET consumed_at = ? WHERE id = ?').run(nowStr, row.id);

  return { verified: true, userId: row.user_id || null, channel: normChannel, targetNormalized, purpose: normPurpose };
}

function addSecurityNotification(db, { userId, eventType, titleAr, titleEn, bodyAr, bodyEn }) {
  db.prepare(
    `INSERT INTO auth_security_notifications (id, user_id, event_type, title_ar, title_en, body_ar, body_en, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(crypto.randomUUID(), String(userId), String(eventType), titleAr, titleEn, bodyAr, bodyEn, toSqliteUtc(Date.now()));
}

export function completeAccountRecovery(db, { channel, target, code, newPassword, ipAddress = null }) {
  const verification = verifyCode(db, { channel, target, purpose: 'recovery', code });
  const provider = verification.channel === 'sms' ? 'phone' : verification.channel;
  const userId =
    verification.userId ||
    resolveCanonicalUserId(db, { provider, identifier: verification.targetNormalized, requireVerifiedPhone: false });

  if (!userId) {
    throw createAuthError('USER_NOT_FOUND', 'No account associated with this recovery target.');
  }

  const { hash, salt, algo } = hashPassword(newPassword);
  const nowStr = toSqliteUtc(Date.now());

  db.prepare(
    `INSERT INTO auth_credentials (user_id, password_hash, password_salt, password_algo, password_updated_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       password_hash = excluded.password_hash,
       password_salt = excluded.password_salt,
       password_algo = excluded.password_algo,
       password_updated_at = excluded.password_updated_at,
       updated_at = excluded.updated_at`
  ).run(String(userId), hash, salt, algo, nowStr, nowStr);

  db.prepare(
    `INSERT INTO auth_recovery_requests (id, user_id, channel, target_normalized, status, ip_address, created_at, completed_at)
     VALUES (?, ?, ?, ?, 'completed', ?, ?, ?)`
  ).run(crypto.randomUUID(), String(userId), verification.channel, verification.targetNormalized, ipAddress, nowStr, nowStr);

  const revoked = revokeAllUserSessions(db, userId, { onlyUntrusted: true });

  addSecurityNotification(db, {
    userId,
    eventType: 'account_recovered',
    titleAr: 'تمت استعادة الحساب وتغيير كلمة المرور',
    titleEn: 'Account Recovered and Password Updated',
    bodyAr: 'تم تحديث كلمة المرور الخاصة بك وإنهاء جميع الجلسات غير الموثوقة.',
    bodyEn: 'Your password was updated and all untrusted sessions were terminated.'
  });

  return { recovered: true, userId: String(userId), revokedUntrustedSessions: revoked.revokedCount };
}

export function adminSearchUsersByAnyIdentifier(db, query, { limit = 25 } = {}) {
  const raw = typeof query === 'string' ? query.trim() : '';
  if (!raw) return [];
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 25));
  const normEmail = normalizeEmail(raw);
  const normPhone = normalizePhoneE164(raw);
  const normUname = normalizeUsername(raw);
  const likeTerm = `%${raw.toLowerCase()}%`;

  const linkedRows = db
    .prepare(
      `SELECT DISTINCT user_id
       FROM auth_linked_accounts
       WHERE user_id = ?
          OR provider_uid = ?
          OR identifier_normalized IN (?, ?, ?)
          OR LOWER(COALESCE(identifier_normalized, '')) LIKE ?
       LIMIT ?`
    )
    .all(raw, raw, normEmail || '', normPhone || '', normUname || '', likeTerm, safeLimit);

  const userIds = [...new Set(linkedRows.map((r) => r.user_id).filter(Boolean))];
  if (userIds.length === 0 && tableExists(db, 'users')) {
    const fallbackUsers = db
      .prepare('SELECT id FROM users WHERE id = ? LIMIT ?')
      .all(raw, safeLimit);
    for (const u of fallbackUsers) {
      if (u.id) userIds.push(u.id);
    }
  }

  return userIds.map((uid) => {
    const identities = db
      .prepare(
        `SELECT id, provider, provider_uid, identifier_normalized, is_verified, verified_at, linked_at
         FROM auth_linked_accounts
         WHERE user_id = ?
         ORDER BY linked_at ASC`
      )
      .all(uid)
      .map((item) => ({
        ...item,
        identifier_masked: maskIdentifier(item.identifier_normalized || item.provider_uid)
      }));

    const cred = db
      .prepare('SELECT password_algo, password_updated_at, mfa_enabled, updated_at FROM auth_credentials WHERE user_id = ? LIMIT 1')
      .get(uid);

    const restrictions = db
      .prepare(
        `SELECT id, restriction_type, reason, issued_by, active, expires_at, created_at
         FROM auth_account_restrictions
         WHERE user_id = ? AND active = 1
         ORDER BY created_at DESC`
      )
      .all(uid);

    return {
      userId: uid,
      hasPassword: Boolean(cred?.password_algo),
      passwordAlgo: cred?.password_algo || null,
      passwordUpdatedAt: cred?.password_updated_at || null,
      mfaEnabled: Boolean(cred?.mfa_enabled),
      identities,
      activeRestrictions: restrictions
    };
  });
}

export function adminGetAuthOverview(db) {
  const providers = db
    .prepare('SELECT provider, COUNT(*) AS count FROM auth_linked_accounts GROUP BY provider')
    .all();
  const activeSessions = db
    .prepare("SELECT COUNT(*) AS count FROM auth_sessions WHERE status = 'active'")
    .get();
  const activeRestrictions = db
    .prepare('SELECT COUNT(*) AS count FROM auth_account_restrictions WHERE active = 1')
    .get();
  const settings = db
    .prepare('SELECT setting_key, setting_value, updated_by, updated_at FROM auth_system_settings ORDER BY setting_key ASC')
    .all();

  return {
    linkedAccountsByProvider: providers,
    activeSessionsCount: Number(activeSessions?.count || 0),
    activeRestrictionsCount: Number(activeRestrictions?.count || 0),
    settings
  };
}

export function adminSetAuthSetting(db, { settingKey, settingValue, updatedBy = null }) {
  if (!settingKey) {
    throw createAuthError('SETTING_KEY_REQUIRED', 'settingKey is required.');
  }
  const nowStr = toSqliteUtc(Date.now());
  db.prepare(
    `INSERT INTO auth_system_settings (setting_key, setting_value, updated_by, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(setting_key) DO UPDATE SET
       setting_value = excluded.setting_value,
       updated_by = excluded.updated_by,
       updated_at = excluded.updated_at`
  ).run(String(settingKey).trim(), String(settingValue), updatedBy ? String(updatedBy) : null, nowStr);

  return { settingKey: String(settingKey).trim(), settingValue: String(settingValue), updatedAt: nowStr };
}

export function adminRestrictUser(db, { userId, restrictionType = 'ban', reason = null, issuedBy = null, expiresAt = null, active = true }) {
  if (!userId) {
    throw createAuthError('USER_ID_REQUIRED', 'userId is required.');
  }
  const nowStr = toSqliteUtc(Date.now());
  if (!active) {
    const res = db
      .prepare('UPDATE auth_account_restrictions SET active = 0 WHERE user_id = ? AND restriction_type = ? AND active = 1')
      .run(String(userId), String(restrictionType));
    return { updated: Number(res?.changes || 0), active: false };
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO auth_account_restrictions (id, user_id, restriction_type, reason, issued_by, active, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(id, String(userId), String(restrictionType), reason, issuedBy ? String(issuedBy) : null, expiresAt, nowStr);

  revokeAllUserSessions(db, userId);

  addSecurityNotification(db, {
    userId,
    eventType: 'account_restricted',
    titleAr: 'تم تقييد الحساب',
    titleEn: 'Account Restricted',
    bodyAr: reason ? `تم تطبيق قيد (${restrictionType}) على حسابك: ${reason}` : `تم تطبيق قيد (${restrictionType}) على حسابك.`,
    bodyEn: reason ? `A restriction (${restrictionType}) was applied to your account: ${reason}` : `A restriction (${restrictionType}) was applied to your account.`
  });

  return { id, userId: String(userId), restrictionType: String(restrictionType), active: true, expiresAt };
}

export function adminGetLoginStats(db, { hours = 24, recentLimit = 50 } = {}) {
  const windowHours = Math.max(1, Math.min(720, Number(hours) || 24));
  const sinceStr = toSqliteUtc(Date.now() - windowHours * 60 * 60 * 1000);
  const safeLimit = Math.max(1, Math.min(200, Number(recentLimit) || 50));

  const summary = db
    .prepare(
      `SELECT provider, outcome, COUNT(*) AS count
       FROM auth_login_logs
       WHERE created_at >= ?
       GROUP BY provider, outcome
       ORDER BY count DESC`
    )
    .all(sinceStr);

  const recentEvents = db
    .prepare(
      `SELECT id, user_id, identifier_masked, provider, outcome, failure_reason, ip_address, device_id, created_at
       FROM auth_login_logs
       WHERE created_at >= ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(sinceStr, safeLimit);

  return { windowHours, since: sinceStr, summary, recentEvents };
}
