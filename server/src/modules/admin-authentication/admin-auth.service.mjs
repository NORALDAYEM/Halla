import crypto from 'node:crypto';
import { decryptMfaSecret, encryptMfaSecret, generateTotpSecret, parseMfaEncryptionKey, verifyTotp } from './totp.mjs';

function createError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Independent Admin Authentication & Session Service (Sections 3, 26, 27)
 * - Strictly separate from normal user sessions
 * - Short-lived access tokens + refresh token rotation
 * - Instant server-side session revocation & permission epoch invalidation
 * - Brute-force lockout & password re-authentication for sensitive actions
 */
export class AdminAuthService {
  constructor({ tokenSecret, auditService, credentialStorage = null, mfaEncryptionKey = parseMfaEncryptionKey(process.env.HALAA_ADMIN_MFA_ENCRYPTION_KEY), requireMfa = process.env.HALAA_REQUIRE_ADMIN_MFA === 'true' }) {
    this.tokenSecret = tokenSecret || process.env.HALAA_ADMIN_TOKEN_SECRET || crypto.randomBytes(32).toString('hex');
    this.auditService = auditService;
    this.credentialStorage = credentialStorage;
    this.mfaEncryptionKey = mfaEncryptionKey;
    this.requireMfa = requireMfa;
    this.admins = new Map();       // adminId -> adminAccount
    this.byUsername = new Map();   // lowercase username -> adminId
    this.sessions = new Map();     // sessionId -> sessionRecord
    this.accessTtlMs = 15 * 60 * 1000;
    this.refreshTtlMs = 7 * 24 * 60 * 60 * 1000;
    this.maxFailedAttempts = 5;
    this.lockoutMs = 15 * 60 * 1000;
  }

  registerAdmin({ id, username, password, passwordHash = null, isSuperOwner = false, mfa = null }) {
    const key = String(username).trim().toLowerCase();
    if (this.byUsername.has(key)) {
      throw createError('Admin username already exists', 409);
    }
    const admin = {
      id: id || `admin_${crypto.randomUUID()}`,
      username: String(username).trim(),
      passwordHash: passwordHash || hashPassword(password),
      isAdmin: true,
      isSuperOwner: Boolean(isSuperOwner),
      isActive: true,
      permissionEpoch: 1,
      failedAttempts: 0,
      lockedUntil: null,
      createdAt: new Date().toISOString(),
      mfa: mfa || null,
      pendingMfa: null,
    };
    this.admins.set(admin.id, admin);
    this.byUsername.set(key, admin.id);
    return admin;
  }

  updateOwnCredentials({ adminId, currentPassword, username, password }) {
    const admin = this.admins.get(adminId);
    if (!admin || !admin.isSuperOwner) {
      throw createError('UNAUTHORIZED: Current password is incorrect', 401);
    }
    if (admin.lockedUntil && Date.now() < admin.lockedUntil) {
      throw createError('TOO_MANY_REQUESTS: Admin account temporarily locked due to failed attempts', 429);
    }
    if (!verifyPassword(currentPassword, admin.passwordHash)) {
      admin.failedAttempts += 1;
      if (admin.failedAttempts >= this.maxFailedAttempts) admin.lockedUntil = Date.now() + this.lockoutMs;
      this.auditService.recordSecurityEvent({
        severity: 'HIGH',
        eventType: 'ADMIN_CREDENTIAL_CHANGE_FAILED',
        actorId: admin.id,
        details: { failedAttempts: admin.failedAttempts },
      });
      throw createError('UNAUTHORIZED: Current password is incorrect', 401);
    }
    admin.failedAttempts = 0;
    admin.lockedUntil = null;

    const nextUsername = String(username || '').trim();
    const nextPassword = String(password || '');
    if (!/^[A-Za-z0-9_]{3,32}$/.test(nextUsername)) {
      throw createError('BAD_REQUEST: Username must be 3–32 letters, numbers, or underscores', 400);
    }
    if (nextPassword.length < 6 || nextPassword.length > 256) {
      throw createError('BAD_REQUEST: Password must be 6–256 characters', 400);
    }

    const nextKey = nextUsername.toLowerCase();
    const existingAdminId = this.byUsername.get(nextKey);
    if (existingAdminId && existingAdminId !== admin.id) {
      throw createError('CONFLICT: Admin username already exists', 409);
    }

    const nextPasswordHash = hashPassword(nextPassword);
    this.credentialStorage?.save?.({ username: nextUsername, passwordHash: nextPasswordHash, mfa: admin.mfa });

    this.byUsername.delete(admin.username.toLowerCase());
    admin.username = nextUsername;
    admin.passwordHash = nextPasswordHash;
    admin.permissionEpoch += 1;
    for (const session of this.sessions.values()) {
      if (session.adminId === admin.id && !session.revokedAt) {
        this.revokeSession(session.id, 'ADMIN_CREDENTIALS_CHANGED');
      }
    }
    this.auditService.record({
      actorId: admin.id,
      actorRole: 'SUPER_OWNER',
      action: 'admin.auth.credentials_updated',
      result: 'SUCCESS',
    });
    this.byUsername.set(nextKey, admin.id);
    return this.toPublicAdmin(admin);
  }

  _signToken(payload) {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.createHmac('sha256', this.tokenSecret).update(body).digest('base64url');
    return `${body}.${sig}`;
  }

  _verifyToken(token) {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) throw createError('UNAUTHORIZED: Malformed token', 401);
    const [body, sig] = parts;
    const expected = crypto.createHmac('sha256', this.tokenSecret).update(body).digest('base64url');
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      throw createError('UNAUTHORIZED: Invalid token signature', 401);
    }
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload.exp && Date.now() > payload.exp) {
      throw createError('UNAUTHORIZED: Token expired', 401);
    }
    return payload;
  }

  login({ username, password, mfaCode = null, ipAddress = null, deviceName = 'unknown' }) {
    const key = String(username || '').trim().toLowerCase();
    const adminId = this.byUsername.get(key);
    const admin = adminId ? this.admins.get(adminId) : null;

    if (!admin || !admin.isActive) {
      this.auditService.recordSecurityEvent({
        severity: 'MEDIUM',
        eventType: 'ADMIN_LOGIN_FAILED',
        ipAddress,
        details: { username: key },
      });
      throw createError('UNAUTHORIZED: Invalid administrative credentials', 401);
    }

    if (admin.lockedUntil && Date.now() < admin.lockedUntil) {
      throw createError('TOO_MANY_REQUESTS: Admin account temporarily locked due to failed attempts', 429);
    }

    if (!verifyPassword(password, admin.passwordHash)) {
      admin.failedAttempts += 1;
      if (admin.failedAttempts >= this.maxFailedAttempts) {
        admin.lockedUntil = Date.now() + this.lockoutMs;
      }
      this.auditService.recordSecurityEvent({
        severity: 'HIGH',
        eventType: 'ADMIN_BAD_PASSWORD',
        actorId: admin.id,
        ipAddress,
        details: { failedAttempts: admin.failedAttempts },
      });
      throw createError('UNAUTHORIZED: Invalid administrative credentials', 401);
    }

    let mfaVerified = false;
    if (admin.mfa?.enabled) {
      if (!mfaCode) throw Object.assign(createError('MFA_REQUIRED: Admin MFA code is required', 401), { code: 'MFA_REQUIRED' });
      if (!this._verifyMfaCode(admin, mfaCode)) {
        admin.failedAttempts += 1;
        if (admin.failedAttempts >= this.maxFailedAttempts) admin.lockedUntil = Date.now() + this.lockoutMs;
        this.auditService.recordSecurityEvent({ severity: 'HIGH', eventType: 'ADMIN_MFA_FAILED', actorId: admin.id, ipAddress, details: { failedAttempts: admin.failedAttempts } });
        throw Object.assign(createError('MFA_INVALID: Admin MFA code is invalid', 401), { code: 'MFA_INVALID' });
      }
      mfaVerified = true;
    }

    admin.failedAttempts = 0;
    admin.lockedUntil = null;

    const sessionId = `sess_${crypto.randomUUID()}`;
    const refreshToken = crypto.randomBytes(32).toString('hex');
    const refreshTokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');

    const session = {
      id: sessionId,
      adminId: admin.id,
      permissionEpoch: admin.permissionEpoch,
      stepUpVerified: false,
      mfaVerified,
      mfaEnrollmentRequired: Boolean(this.requireMfa && !admin.mfa?.enabled),
      stepUpVerifiedAt: null,
      refreshTokenHash,
      deviceName,
      ipAddress,
      revokedAt: null,
      revokeReason: null,
      expiresAt: Date.now() + this.refreshTtlMs,
      createdAt: new Date().toISOString(),
    };
    this.sessions.set(sessionId, session);

    const accessToken = this._signToken({
      sid: sessionId,
      sub: admin.id,
      type: 'ADMIN_ACCESS',
      exp: Date.now() + this.accessTtlMs,
    });

    this.auditService.record({
      actorId: admin.id,
      actorRole: admin.isSuperOwner ? 'SUPER_OWNER' : 'ADMIN',
      action: 'admin.auth.login',
      sessionId,
      result: 'SUCCESS',
    });

    return { accessToken, refreshToken, sessionId, mfaVerified, mfaEnrollmentRequired: session.mfaEnrollmentRequired, admin: this.toPublicAdmin(admin) };
  }

  validateAccessToken(accessToken) {
    const payload = this._verifyToken(accessToken);
    if (payload.type !== 'ADMIN_ACCESS') {
      throw createError('FORBIDDEN: Non-admin token rejected on admin endpoint', 403);
    }
    const session = this.sessions.get(payload.sid);
    if (!session || session.revokedAt || Date.now() > session.expiresAt) {
      throw createError('UNAUTHORIZED: Admin session has been revoked or expired', 401);
    }
    if (session.stepUpVerified && session.stepUpVerifiedAt && Date.now() - session.stepUpVerifiedAt > 10 * 60 * 1000) {
      session.stepUpVerified = false;
      session.stepUpVerifiedAt = null;
    }
    const admin = this.admins.get(session.adminId);
    if (!admin || !admin.isActive) {
      throw createError('FORBIDDEN: Admin account is inactive', 403);
    }
    if (session.permissionEpoch !== admin.permissionEpoch) {
      throw createError('UNAUTHORIZED: Privileges changed; re-authentication required', 401);
    }
    return {
      actor: admin,
      session: { ...session, valid: true },
    };
  }

  verifyStepUp({ adminId, sessionId, password, mfaCode = null }) {
    const admin = this.admins.get(adminId);
    const session = this.sessions.get(sessionId);
    if (!admin || !session || session.adminId !== admin.id || session.revokedAt || Date.now() > session.expiresAt) {
      throw createError('UNAUTHORIZED: Admin session is invalid or expired', 401);
    }
    if (session.permissionEpoch !== admin.permissionEpoch) {
      throw createError('UNAUTHORIZED: Privileges changed; re-authentication required', 401);
    }
    if (admin.lockedUntil && Date.now() < admin.lockedUntil) {
      throw createError('TOO_MANY_REQUESTS: Admin account temporarily locked due to failed attempts', 429);
    }
    if (!verifyPassword(password, admin.passwordHash)) {
      admin.failedAttempts += 1;
      if (admin.failedAttempts >= this.maxFailedAttempts) admin.lockedUntil = Date.now() + this.lockoutMs;
      this.auditService.recordSecurityEvent({
        severity: 'HIGH',
        eventType: 'ADMIN_STEP_UP_FAILED',
        actorId: admin.id,
        details: { failedAttempts: admin.failedAttempts },
      });
      throw createError('UNAUTHORIZED: Admin password is incorrect', 401);
    }
    if (admin.mfa?.enabled && !this._verifyMfaCode(admin, mfaCode)) {
      admin.failedAttempts += 1;
      if (admin.failedAttempts >= this.maxFailedAttempts) admin.lockedUntil = Date.now() + this.lockoutMs;
      throw Object.assign(createError('MFA_INVALID: Admin MFA code is invalid', 401), { code: 'MFA_INVALID' });
    }
    admin.failedAttempts = 0;
    admin.lockedUntil = null;
    session.mfaVerified = Boolean(admin.mfa?.enabled);
    session.stepUpVerified = true;
    session.stepUpVerifiedAt = Date.now();
    this.auditService.record({
      actorId: admin.id,
      actorRole: admin.isSuperOwner ? 'SUPER_OWNER' : 'ADMIN',
      action: 'admin.auth.password_step_up',
      sessionId,
      result: 'SUCCESS',
    });
    return true;
  }


  _persistAdmin(admin) {
    this.credentialStorage?.save?.({ username: admin.username, passwordHash: admin.passwordHash, mfa: admin.mfa });
  }

  _verifyMfaCode(admin, code) {
    if (!admin.mfa?.enabled || !code) return false;
    const clean = String(code).trim().toUpperCase().replace(/[\s-]/g, '');
    const recoveryHash = crypto.createHash('sha256').update(clean).digest('hex');
    const recoveryIndex = (admin.mfa.recoveryCodeHashes || []).indexOf(recoveryHash);
    if (recoveryIndex >= 0) {
      admin.mfa.recoveryCodeHashes.splice(recoveryIndex, 1);
      this._persistAdmin(admin);
      return true;
    }
    if (!this.mfaEncryptionKey) return false;
    let secret;
    try { secret = decryptMfaSecret(admin.mfa.secret, this.mfaEncryptionKey, admin.id); } catch { return false; }
    const result = verifyTotp(secret, clean, { lastCounter: admin.mfa.lastCounter ?? -1 });
    if (!result.valid) return false;
    admin.mfa.lastCounter = result.counter;
    this._persistAdmin(admin);
    return true;
  }

  beginMfaEnrollment({ adminId, password }) {
    const admin = this.admins.get(adminId);
    if (!admin || !verifyPassword(password, admin.passwordHash)) throw createError('UNAUTHORIZED: Admin password is incorrect', 401);
    if (admin.mfa?.enabled) throw createError('CONFLICT: MFA is already enabled', 409);
    if (!this.mfaEncryptionKey) throw Object.assign(createError('MFA_KEY_REQUIRED: HALAA_ADMIN_MFA_ENCRYPTION_KEY is not configured', 503), { code: 'MFA_KEY_REQUIRED' });
    const secret = generateTotpSecret();
    admin.pendingMfa = { secret: encryptMfaSecret(secret, this.mfaEncryptionKey, admin.id), createdAt: Date.now() };
    const issuer = encodeURIComponent('Halaa Admin');
    const label = encodeURIComponent(`Halaa Admin:${admin.username}`);
    return { secret, otpauthUrl: `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&digits=6&period=30` };
  }

  confirmMfaEnrollment({ adminId, code }) {
    const admin = this.admins.get(adminId);
    if (!admin?.pendingMfa || Date.now() - admin.pendingMfa.createdAt > 10 * 60 * 1000) {
      throw createError('BAD_REQUEST: MFA enrollment has expired; start again', 400);
    }
    const secret = decryptMfaSecret(admin.pendingMfa.secret, this.mfaEncryptionKey, admin.id);
    const result = verifyTotp(secret, code);
    if (!result.valid) throw Object.assign(createError('MFA_INVALID: Admin MFA code is invalid', 401), { code: 'MFA_INVALID' });
    const recoveryCodes = Array.from({ length: 8 }, () => crypto.randomBytes(5).toString('hex').toUpperCase());
    admin.mfa = {
      enabled: true,
      secret: admin.pendingMfa.secret,
      enabledAt: new Date().toISOString(),
      lastCounter: result.counter,
      recoveryCodeHashes: recoveryCodes.map((value) => crypto.createHash('sha256').update(value).digest('hex')),
    };
    admin.pendingMfa = null;
    admin.permissionEpoch += 1;
    this._persistAdmin(admin);
    for (const session of this.sessions.values()) {
      if (session.adminId === admin.id && !session.revokedAt) this.revokeSession(session.id, 'MFA_ENABLED');
    }
    this.auditService.record({ actorId: admin.id, action: 'admin.auth.mfa_enabled', result: 'SUCCESS' });
    return { mfaEnabled: true, recoveryCodes, reauthenticationRequired: true };
  }

  disableMfa({ adminId, password, mfaCode }) {
    const admin = this.admins.get(adminId);
    if (!admin?.mfa?.enabled) throw createError('CONFLICT: MFA is not enabled', 409);
    if (!verifyPassword(password, admin.passwordHash) || !this._verifyMfaCode(admin, mfaCode)) {
      throw createError('UNAUTHORIZED: Password or MFA code is incorrect', 401);
    }
    admin.mfa = null;
    admin.permissionEpoch += 1;
    this._persistAdmin(admin);
    for (const session of this.sessions.values()) {
      if (session.adminId === admin.id && !session.revokedAt) this.revokeSession(session.id, 'MFA_DISABLED');
    }
    this.auditService.record({ actorId: admin.id, action: 'admin.auth.mfa_disabled', result: 'SUCCESS' });
    return { mfaEnabled: false, reauthenticationRequired: true };
  }

  rotateRefreshToken(sessionId, refreshToken) {
    const session = this.sessions.get(sessionId);
    if (!session || session.revokedAt || Date.now() > session.expiresAt) {
      throw createError('UNAUTHORIZED: Session invalid or revoked', 401);
    }
    const incomingHash = crypto.createHash('sha256').update(String(refreshToken || '')).digest('hex');
    if (incomingHash !== session.refreshTokenHash) {
      // Possible replay attack -> revoke entire session immediately
      this.revokeSession(sessionId, 'REFRESH_TOKEN_REUSE_DETECTED');
      throw createError('UNAUTHORIZED: Refresh token reuse detected; session revoked', 401);
    }
    const nextRefresh = crypto.randomBytes(32).toString('hex');
    session.refreshTokenHash = crypto.createHash('sha256').update(nextRefresh).digest('hex');
    const accessToken = this._signToken({
      sid: session.id,
      sub: session.adminId,
      type: 'ADMIN_ACCESS',
      exp: Date.now() + this.accessTtlMs,
    });
    return { accessToken, refreshToken: nextRefresh };
  }

  revokeSession(sessionId, reason = 'ADMIN_REVOKED') {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    session.revokedAt = new Date().toISOString();
    session.revokeReason = reason;
    this.auditService.record({
      actorId: session.adminId,
      action: 'admin.session.revoked',
      sessionId,
      reason,
      result: 'SUCCESS',
    });
    return true;
  }

  bumpPermissionEpoch(adminId) {
    const admin = this.admins.get(adminId);
    if (!admin) return;
    admin.permissionEpoch += 1;
  }

  toPublicAdmin(admin) {
    return {
      id: admin.id,
      username: admin.username,
      isSuperOwner: admin.isSuperOwner,
      isActive: admin.isActive,
      passwordStepUpEnabled: true,
      mfaEnabled: Boolean(admin.mfa?.enabled),
      permissionEpoch: admin.permissionEpoch,
    };
  }
}
