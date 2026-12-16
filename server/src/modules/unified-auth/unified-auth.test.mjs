import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initUsersDb, upsertUser } from '../../users-db.mjs';
import { initHalaaCoreDb } from '../../halaa-core-db.mjs';
import {
  initUnifiedAuthDb,
  createAuthSession,
  hashPassword,
  resolveCanonicalUserId,
  syncVerifiedIdentity,
  linkIdentityToUser,
  unlinkIdentityFromUser,
  loginUnified,
  deriveVerifiedIdentityFromSupabaseUser,
  issueVerificationCode,
  verifyCode,
  completeAccountRecovery,
  assertUserNotRestricted,
  adminSearchUsersByAnyIdentifier,
  adminGetAuthOverview,
  listUserSessions,
} from './unified-auth-service.mjs';

function setupDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  initUsersDb(db);
  initHalaaCoreDb(db);
  initUnifiedAuthDb(db);
  return db;
}

function seedUser(db, { id = 'u1', username = 'nora', email = 'nora@example.com', password = 'Password123!' } = {}) {
  upsertUser(db, { id, username, email, name: username });
  if (password) {
    const { hash, salt } = hashPassword(password);
    db.prepare(
      `INSERT INTO auth_credentials (user_id, password_hash, password_salt, mfa_secret_enc)
       VALUES (?, ?, ?, 'secret-enc-value')
       ON CONFLICT(user_id) DO UPDATE SET password_hash = excluded.password_hash, password_salt = excluded.password_salt`
    ).run(id, hash, salt);
  }
}

test('unifies login across email, username, verified phone, Google, and Facebook to the same user_id', () => {
  const db = setupDb();
  seedUser(db, { id: 'u1', username: 'nora_user', email: 'nora@example.com', password: 'Password123!' });

  syncVerifiedIdentity(db, { userId: 'u1', provider: 'email', providerUid: 'nora@example.com', identifier: 'nora@example.com', isVerified: true });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'username', providerUid: 'nora_user', identifier: 'nora_user', isVerified: true });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'phone', providerUid: '+966500000001', identifier: '+966500000001', isVerified: true });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'google', providerUid: 'google-uid-1', identifier: 'nora@example.com', isVerified: true });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'facebook', providerUid: 'fb-uid-1', identifier: 'nora@example.com', isVerified: true });

  assert.equal(loginUnified(db, { identifier: 'nora@example.com', password: 'Password123!' }).userId, 'u1');
  assert.equal(loginUnified(db, { identifier: 'nora_user', password: 'Password123!' }).userId, 'u1');
  const proof = (provider, providerUid, identifier = null) => ({ userId: 'u1', provider, providerUid, identifier, isVerified: true });
  assert.equal(loginUnified(db, { provider: 'phone', providerUid: '+966500000001', verifiedProof: proof('phone', '+966500000001', '+966500000001') }).userId, 'u1');
  assert.equal(loginUnified(db, { provider: 'google', providerUid: 'google-uid-1', verifiedProof: proof('google', 'google-uid-1', 'nora@example.com') }).userId, 'u1');
  assert.equal(loginUnified(db, { provider: 'facebook', providerUid: 'fb-uid-1', verifiedProof: proof('facebook', 'fb-uid-1', 'nora@example.com') }).userId, 'u1');
  assert.equal(resolveCanonicalUserId(db, { provider: 'google', providerUid: 'google-uid-1' }), 'u1');
});

test('rejects linking an identity already linked to another account without auto-merging', () => {
  const db = setupDb();
  seedUser(db, { id: 'u1', username: 'user1', email: 'u1@example.com' });
  seedUser(db, { id: 'u2', username: 'user2', email: 'u2@example.com' });

  syncVerifiedIdentity(db, { userId: 'u1', provider: 'email', providerUid: 'u1@example.com', identifier: 'u1@example.com', isVerified: true });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'phone', providerUid: '+966500000002', identifier: '+966500000002', isVerified: true });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'google', providerUid: 'g-u1', identifier: 'u1@example.com', isVerified: true });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'facebook', providerUid: 'fb-u1', identifier: 'u1@example.com', isVerified: true });

  for (const [provider, providerUid] of [
    ['email', 'u1@example.com'],
    ['phone', '+966500000002'],
    ['google', 'g-u1'],
    ['facebook', 'fb-u1'],
  ]) {
    assert.throws(
      () => linkIdentityToUser(db, { userId: 'u2', provider, providerUid, isVerified: true }),
      (err) => err.code === 'IDENTITY_ALREADY_LINKED'
    );
    assert.equal(resolveCanonicalUserId(db, { provider, providerUid }), 'u1');
  }
});

test('prevents unlinking the last available auth method for an account', () => {
  const db = setupDb();
  seedUser(db, { id: 'u1', username: 'solo', email: 'solo@example.com' });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'email', providerUid: 'solo@example.com', identifier: 'solo@example.com', isVerified: true });

  assert.throws(
    () => unlinkIdentityFromUser(db, { userId: 'u1', provider: 'email', providerUid: 'solo@example.com' }),
    (err) => err.code === 'CANNOT_UNLINK_LAST_AUTH_METHOD'
  );
});

test('locks account temporarily after 5 failed brute-force login attempts', () => {
  const db = setupDb();
  seedUser(db, { id: 'u1', username: 'brute', email: 'brute@example.com', password: 'CorrectPassword1!' });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'email', providerUid: 'brute@example.com', identifier: 'brute@example.com', isVerified: true });

  for (let i = 0; i < 5; i += 1) {
    assert.throws(
      () => loginUnified(db, { identifier: 'brute@example.com', password: 'WrongPassword!' }),
      (err) => err.code === 'INVALID_CREDENTIALS'
    );
  }

  assert.throws(
    () => loginUnified(db, { identifier: 'brute@example.com', password: 'CorrectPassword1!' }),
    (err) => err.code === 'ACCOUNT_TEMPORARILY_LOCKED'
  );
});

test('issues and verifies code, completes recovery, revokes untrusted sessions, and logs security notification', () => {
  const db = setupDb();
  seedUser(db, { id: 'u1', username: 'recover', email: 'recover@example.com', password: 'OldPassword1!' });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'email', providerUid: 'recover@example.com', identifier: 'recover@example.com', isVerified: true });

  const untrusted = loginUnified(db, { identifier: 'recover@example.com', password: 'OldPassword1!', rememberDevice: false });
  const trusted = createAuthSession(db, {userId:'u1',deviceId:'trusted-fixture-device',isTrusted:true});

  const issued = issueVerificationCode(db, { userId: 'u1', channel: 'email', target: 'recover@example.com', purpose: 'verification' });
  const verified = verifyCode(db, { channel: 'email', target: 'recover@example.com', purpose: 'verification', code: issued.code });
  assert.equal(verified.verified, true);

  const recCode = issueVerificationCode(db, { userId: 'u1', channel: 'email', target: 'recover@example.com', purpose: 'recovery' });
  completeAccountRecovery(db, { channel: 'email', target: 'recover@example.com', code: recCode.code, newPassword: 'NewPassword2!' });

  const sessions = listUserSessions(db, 'u1');
  const untrustedRow = sessions.find((s) => s.session_id === untrusted.session.sessionId);
  const trustedRow = sessions.find((s) => s.session_id === trusted.sessionId);
  assert.ok(trustedRow);
  assert.ok(untrustedRow?.revoked_at);
  assert.equal(trustedRow?.revoked_at ?? null, null);

  const notifCount = db.prepare('SELECT COUNT(*) AS cnt FROM auth_security_notifications WHERE user_id = ?').get('u1').cnt;
  assert.ok(notifCount >= 1);
});

test('enforces unified restriction across all login providers', () => {
  const db = setupDb();
  seedUser(db, { id: 'u1', username: 'banned_user', email: 'banned@example.com', password: 'Password123!' });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'email', providerUid: 'banned@example.com', identifier: 'banned@example.com', isVerified: true });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'google', providerUid: 'g-banned', identifier: 'banned@example.com', isVerified: true });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'facebook', providerUid: 'fb-banned', identifier: 'banned@example.com', isVerified: true });

  db.prepare(`UPDATE users SET status = 'banned' WHERE id = 'u1'`).run();

  assert.throws(() => assertUserNotRestricted(db, 'u1'), (err) => err.status === 403);
  assert.throws(() => loginUnified(db, { identifier: 'banned@example.com', password: 'Password123!' }), (err) => err.status === 403);
  const proof = (provider, providerUid) => ({ userId: 'u1', provider, providerUid, identifier: 'banned@example.com', isVerified: true });
  assert.throws(() => loginUnified(db, { provider: 'google', providerUid: 'g-banned', verifiedProof: proof('google', 'g-banned') }), (err) => err.status === 403);
  assert.throws(() => loginUnified(db, { provider: 'facebook', providerUid: 'fb-banned', verifiedProof: proof('facebook', 'fb-banned') }), (err) => err.status === 403);
});

test('adminSearchUsersByAnyIdentifier and adminGetAuthOverview never expose sensitive credential fields', () => {
  const db = setupDb();
  seedUser(db, { id: 'u1', username: 'admin_check', email: 'admincheck@example.com', password: 'Password123!' });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'email', providerUid: 'admincheck@example.com', identifier: 'admincheck@example.com', isVerified: true });

  const searchRes = adminSearchUsersByAnyIdentifier(db, 'admincheck@example.com');
  const overviewRes = adminGetAuthOverview(db, 'u1');

  const serialized = JSON.stringify({ searchRes, overviewRes });
  assert.equal(serialized.includes('password_hash'), false);
  assert.equal(serialized.includes('password_salt'), false);
  assert.equal(serialized.includes('mfa_secret_enc'), false);
  assert.equal(serialized.includes('secret-enc-value'), false);
});

test('rejects Google/Facebook/phone unified login without server-verified proof', () => {
  const db = setupDb();
  seedUser(db, { id: 'u1', username: 'victim', email: 'victim@example.com', password: 'Password123!' });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'phone', providerUid: '+966500000009', identifier: '+966500000009', isVerified: true });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'google', providerUid: 'g-victim', identifier: 'victim@example.com', isVerified: true });
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'facebook', providerUid: 'fb-victim', identifier: 'victim@example.com', isVerified: true });

  // Knowing the identifier is not proof, even with a claimed isVerified flag.
  for (const attempt of [
    { provider: 'google', providerUid: 'g-victim' },
    { provider: 'facebook', providerUid: 'fb-victim' },
    { provider: 'phone', providerUid: '+966500000009' },
    { identifier: '+966500000009' },
    { provider: 'google', providerUid: 'g-victim', isVerified: true },
    { provider: 'google', providerUid: 'g-victim', verifiedProof: { provider: 'google', providerUid: 'g-victim', isVerified: true } },
  ]) {
    assert.throws(() => loginUnified(db, attempt), (err) => err.code === 'IDENTITY_PROOF_REQUIRED' && err.status === 403);
  }

  // Proof belonging to a different user, or for a different provider uid, fails.
  assert.throws(
    () => loginUnified(db, { provider: 'google', providerUid: 'g-victim', verifiedProof: { userId: 'attacker', provider: 'google', providerUid: 'g-victim' } }),
    (err) => err.code === 'IDENTITY_NOT_VERIFIED' && err.status === 403
  );
  assert.throws(
    () => loginUnified(db, { provider: 'google', providerUid: 'g-victim', verifiedProof: { userId: 'u1', provider: 'google', providerUid: 'g-other' } }),
    (err) => err.code === 'IDENTITY_NOT_VERIFIED' && err.status === 403
  );
  assert.throws(
    () => loginUnified(db, { provider: 'apple', providerUid: 'apple-1' }),
    (err) => err.code === 'INVALID_IDENTIFIER'
  );

  // Password login is unaffected, and no session was minted by the rejections.
  assert.equal(listUserSessions(db, 'u1').length, 0);
  syncVerifiedIdentity(db, { userId: 'u1', provider: 'email', providerUid: 'victim@example.com', identifier: 'victim@example.com', isVerified: true });
  assert.equal(loginUnified(db, { identifier: 'victim@example.com', password: 'Password123!' }).userId, 'u1');
});

test('derives verified identity only from the server-verified Supabase user', () => {
  const googleUser = {
    id: 'u1', email: 'nora@example.com', email_confirmed_at: '2026-01-01T00:00:00Z',
    app_metadata: { provider: 'google' },
    identities: [{ provider: 'google', id: 'g-1', identity_data: { sub: 'g-1', email: 'nora@example.com' } }],
  };
  assert.deepEqual(deriveVerifiedIdentityFromSupabaseUser(googleUser, { provider: 'google' }),
    { userId: 'u1', provider: 'google', providerUid: 'g-1', identifier: 'nora@example.com', isVerified: true });
  // A claimed providerUid that differs from the token identity is rejected.
  assert.throws(() => deriveVerifiedIdentityFromSupabaseUser(googleUser, { provider: 'google', providerUid: 'g-victim' }),
    (err) => err.code === 'IDENTITY_NOT_VERIFIED' && err.status === 403);
  // No Facebook identity in the token: a client claim cannot create one.
  assert.throws(() => deriveVerifiedIdentityFromSupabaseUser(googleUser, { provider: 'facebook', providerUid: 'fb-1' }),
    (err) => err.code === 'IDENTITY_NOT_VERIFIED');

  const phoneUser = { id: 'u2', phone: '966500000002', phone_confirmed_at: '2026-01-01T00:00:00Z', identities: [] };
  assert.deepEqual(deriveVerifiedIdentityFromSupabaseUser(phoneUser, { provider: 'phone' }),
    { userId: 'u2', provider: 'phone', providerUid: '+966500000002', identifier: '+966500000002', isVerified: true });
  const unconfirmedPhone = { id: 'u2', phone: '+966500000002', phone_confirmed_at: null, identities: [] };
  assert.throws(() => deriveVerifiedIdentityFromSupabaseUser(unconfirmedPhone, { provider: 'phone' }),
    (err) => err.code === 'IDENTITY_NOT_VERIFIED');

  const unconfirmedEmail = { id: 'u3', email: 'x@example.com', email_confirmed_at: null, identities: [] };
  assert.throws(() => deriveVerifiedIdentityFromSupabaseUser(unconfirmedEmail, { provider: 'email' }),
    (err) => err.code === 'IDENTITY_NOT_VERIFIED');
  // Username lives in client-writable metadata, so it is never derived proof.
  assert.throws(() => deriveVerifiedIdentityFromSupabaseUser(
    { ...googleUser, user_metadata: { username: 'nora_user' } }, { provider: 'username' }),
    (err) => err.code === 'IDENTITY_NOT_VERIFIED');
});
