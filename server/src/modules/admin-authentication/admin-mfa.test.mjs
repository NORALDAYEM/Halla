import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { AdminAuthService } from './admin-auth.service.mjs';
import { totpCode } from './totp.mjs';

const audit = { record() {}, recordSecurityEvent() {} };

test('admin TOTP enrollment, login, replay protection and recovery code', () => {
  let saved = null;
  const auth = new AdminAuthService({
    tokenSecret: 'test-token-secret',
    auditService: audit,
    credentialStorage: { save: (value) => { saved = value; } },
    mfaEncryptionKey: crypto.randomBytes(32),
    requireMfa: true,
  });
  const admin = auth.registerAdmin({ id: 'owner', username: 'owner', password: 'Password123!', isSuperOwner: true });
  const first = auth.login({ username: 'owner', password: 'Password123!' });
  assert.equal(first.mfaEnrollmentRequired, true);

  const enrollment = auth.beginMfaEnrollment({ adminId: admin.id, password: 'Password123!' });
  assert.match(enrollment.otpauthUrl, /^otpauth:\/\/totp\//);
  const confirmed = auth.confirmMfaEnrollment({ adminId: admin.id, code: totpCode(enrollment.secret).code });
  assert.equal(confirmed.recoveryCodes.length, 8);
  assert.equal(saved.mfa.enabled, true);
  assert.ok(!JSON.stringify(saved).includes(enrollment.secret));

  assert.throws(
    () => auth.login({ username: 'owner', password: 'Password123!' }),
    { code: 'MFA_REQUIRED' },
  );
  const login = auth.login({
    username: 'owner',
    password: 'Password123!',
    mfaCode: confirmed.recoveryCodes[0],
  });
  assert.equal(login.mfaVerified, true);
  assert.throws(
    () => auth.login({ username: 'owner', password: 'Password123!', mfaCode: confirmed.recoveryCodes[0] }),
    { code: 'MFA_INVALID' },
  );
});
