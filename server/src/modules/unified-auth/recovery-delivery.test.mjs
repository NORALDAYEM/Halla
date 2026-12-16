import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initUsersDb, upsertUser } from '../../users-db.mjs';
import { initHalaaCoreDb } from '../../halaa-core-db.mjs';
import {
  initUnifiedAuthDb,
  syncVerifiedIdentity,
  completeAccountRecovery,
} from './unified-auth-service.mjs';
import {
  requestRecoveryCode,
  recoveryDeliveryConfig,
  supabaseRecoveryConfig,
  isRecoveryDeliveryConfigured,
  RECOVERY_GENERIC_MESSAGE,
  DEFAULT_PASSWORD_RESET_REDIRECT_URL,
} from './recovery-delivery.mjs';

const ENV = {
  HALAA_RECOVERY_DELIVERY_URL: 'https://delivery.example.test/recovery',
  HALAA_RECOVERY_DELIVERY_TOKEN: 'test-delivery-token-0123456789',
};
const SUPABASE_ENV = {
  SUPABASE_URL: 'https://project.example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
};

function setupDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  initUsersDb(db);
  initHalaaCoreDb(db);
  initUnifiedAuthDb(db);
  upsertUser(db, { id: 'u1', username: 'nora', email: 'nora@example.com', name: 'nora' });
  syncVerifiedIdentity(db, {
    userId: 'u1', provider: 'email', providerUid: 'nora@example.com',
    identifier: 'nora@example.com', isVerified: true,
  });
  syncVerifiedIdentity(db, {
    userId: 'u1', provider: 'phone', providerUid: '+966500000001',
    identifier: '+966500000001', isVerified: true,
  });
  return db;
}

const codeCount = (db) =>
  db.prepare("SELECT COUNT(*) AS n FROM auth_verification_codes WHERE purpose='recovery'").get().n;

function captureFetch({ ok = true } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options, payload: JSON.parse(options.body) });
    return { ok, status: ok ? 200 : 502, body: { cancel: async () => {} } };
  };
  return { calls, fetchImpl };
}

const silentLogger = { error: () => {} };

test('configured delivery sends the code only to the webhook, never in the response', async () => {
  const db = setupDb();
  const { calls, fetchImpl } = captureFetch();
  const result = await requestRecoveryCode({
    db, env: ENV, channel: 'email', target: ' Nora@Example.com ', fetchImpl, logger: silentLogger,
  });

  assert.equal(result.status, 202);
  assert.deepEqual(result.body, { ok: true, message: RECOVERY_GENERIC_MESSAGE });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, ENV.HALAA_RECOVERY_DELIVERY_URL);
  assert.equal(calls[0].options.headers.authorization, `Bearer ${ENV.HALAA_RECOVERY_DELIVERY_TOKEN}`);
  assert.equal(calls[0].options.redirect, 'error');
  assert.equal(calls[0].payload.channel, 'email');
  assert.equal(calls[0].payload.target, 'nora@example.com');
  assert.match(calls[0].payload.code, /^\d{6}$/);

  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes(calls[0].payload.code), false);
  assert.equal('code' in result.body, false);

  // The delivered code is the one that completes recovery.
  const completed = completeAccountRecovery(db, {
    channel: 'email', target: 'nora@example.com',
    code: calls[0].payload.code, newPassword: 'NewPassword2!',
  });
  assert.equal(completed.recovered, true);
});

test('generic response is identical for existing, unknown and malformed targets', async () => {
  const db = setupDb();
  const { calls, fetchImpl } = captureFetch();
  const existing = await requestRecoveryCode({
    db, env: ENV, channel: 'email', target: 'nora@example.com', fetchImpl, logger: silentLogger,
  });
  const unknown = await requestRecoveryCode({
    db, env: ENV, channel: 'email', target: 'ghost@example.com', fetchImpl, logger: silentLogger,
  });
  const malformed = await requestRecoveryCode({
    db, env: ENV, channel: 'email', target: 'not-an-email', fetchImpl, logger: silentLogger,
  });
  const cooldown = await requestRecoveryCode({
    db, env: ENV, channel: 'email', target: 'nora@example.com', fetchImpl, logger: silentLogger,
  });

  assert.deepEqual(unknown, existing);
  assert.deepEqual(malformed, existing);
  assert.deepEqual(cooldown, existing);
  // Only the real account triggered a delivery; no spam relay, no resend.
  assert.equal(calls.length, 1);
  assert.equal(codeCount(db), 1);
});

test('unconfigured or unsafe delivery config fails closed with 503 and issues no code', async () => {
  const db = setupDb();
  const { calls, fetchImpl } = captureFetch();
  const badEnvs = [
    {},
    { HALAA_RECOVERY_DELIVERY_URL: ENV.HALAA_RECOVERY_DELIVERY_URL },
    { HALAA_RECOVERY_DELIVERY_TOKEN: ENV.HALAA_RECOVERY_DELIVERY_TOKEN },
    { ...ENV, HALAA_RECOVERY_DELIVERY_URL: 'http://delivery.example.test/recovery' },
    { ...ENV, HALAA_RECOVERY_DELIVERY_URL: 'https://user:pass@delivery.example.test/recovery' },
    { ...ENV, HALAA_RECOVERY_DELIVERY_URL: 'not a url' },
    { ...ENV, HALAA_RECOVERY_DELIVERY_TOKEN: 'short' },
  ];
  for (const env of badEnvs) {
    assert.equal(recoveryDeliveryConfig(env), null);
    const result = await requestRecoveryCode({
      db, env, channel: 'email', target: 'nora@example.com', fetchImpl, logger: silentLogger,
    });
    assert.equal(result.status, 503);
    assert.equal(result.body.ok, false);
    assert.equal('code' in result.body, false);
    assert.doesNotMatch(JSON.stringify(result), /\d{6}/);
  }
  assert.equal(calls.length, 0);
  assert.equal(codeCount(db), 0);
});

test('delivery failure invalidates the issued code and answers generically', async () => {
  const db = setupDb();
  const logs = [];
  const logger = { error: (...args) => logs.push(args.join(' ')) };
  const { calls, fetchImpl } = captureFetch({ ok: false });
  const result = await requestRecoveryCode({
    db, env: ENV, channel: 'sms', target: '+966500000001', fetchImpl, logger,
  });

  // Identical to success/unknown: a failed delivery for a known account
  // must not reveal that the account exists.
  assert.deepEqual(result, { status: 202, body: { ok: true, message: RECOVERY_GENERIC_MESSAGE } });
  assert.equal(calls.length, 1);
  const deliveredCode = calls[0].payload.code;
  assert.match(deliveredCode, /^\d{6}$/);
  assert.equal(JSON.stringify(result).includes(deliveredCode), false);
  assert.equal(logs.join(' ').includes(deliveredCode), false);
  assert.equal(logs.join(' ').includes('+966500000001'), false);
  // Undelivered code is gone: recovery cannot be completed with it.
  assert.equal(codeCount(db), 0);
  assert.throws(
    () => completeAccountRecovery(db, {
      channel: 'sms', target: '+966500000001', code: deliveredCode, newPassword: 'NewPassword2!',
    }),
    (err) => err.code === 'CODE_NOT_FOUND',
  );
});

test('delivery network error also invalidates the code', async () => {
  const db = setupDb();
  const result = await requestRecoveryCode({
    db, env: ENV, channel: 'email', target: 'nora@example.com',
    fetchImpl: async () => { throw new Error('network down'); },
    logger: silentLogger,
  });
  assert.equal(result.status, 202);
  assert.equal(codeCount(db), 0);
});

test('unsupported channel is rejected without issuing a code', async () => {
  const db = setupDb();
  const { calls, fetchImpl } = captureFetch();
  const result = await requestRecoveryCode({
    db, env: ENV, channel: 'username', target: 'nora', fetchImpl, logger: silentLogger,
  });
  assert.equal(result.status, 400);
  assert.equal('code' in result.body, false);
  assert.equal(calls.length, 0);
  assert.equal(codeCount(db), 0);
});


test('email recovery uses Supabase resetPasswordForEmail as the primary path', async () => {
  const db = setupDb();
  const { calls, fetchImpl } = captureFetch();
  // Webhook is also configured: it must stay unused while Supabase succeeds.
  const env = { ...SUPABASE_ENV, ...ENV };
  const existing = await requestRecoveryCode({
    db, env, channel: 'email', target: ' Nora@Example.com ', fetchImpl, logger: silentLogger,
  });
  const unknown = await requestRecoveryCode({
    db, env, channel: 'email', target: 'ghost@example.com', fetchImpl, logger: silentLogger,
  });
  const malformed = await requestRecoveryCode({
    db, env, channel: 'email', target: 'not-an-email', fetchImpl, logger: silentLogger,
  });

  assert.deepEqual(existing, { status: 202, body: { ok: true, message: RECOVERY_GENERIC_MESSAGE } });
  assert.deepEqual(unknown, existing);
  assert.deepEqual(malformed, existing);
  // Attempted for existing and unknown alike (no local-account gate, no
  // enumeration), never for a malformed target, and no local code issued.
  assert.equal(calls.length, 2);
  assert.equal(codeCount(db), 0);
  const url = new URL(calls[0].url);
  assert.equal(url.origin + url.pathname, 'https://project.example.supabase.co/auth/v1/recover');
  assert.equal(url.searchParams.get('redirect_to'), DEFAULT_PASSWORD_RESET_REDIRECT_URL);
  assert.equal(calls[0].options.headers.apikey, SUPABASE_ENV.SUPABASE_PUBLISHABLE_KEY);
  assert.equal(calls[0].options.headers.authorization, `Bearer ${SUPABASE_ENV.SUPABASE_PUBLISHABLE_KEY}`);
  assert.equal(calls[0].options.redirect, 'error');
  assert.deepEqual(calls[0].payload, { email: 'nora@example.com' });
  assert.deepEqual(calls[1].payload, { email: 'ghost@example.com' });
  assert.equal(JSON.stringify(existing).includes('nora@example.com'), false);
});

test('supabase recovery config rejects unsafe URLs, secret keys and redirects', () => {
  assert.ok(supabaseRecoveryConfig(SUPABASE_ENV));
  assert.ok(supabaseRecoveryConfig({
    SUPABASE_URL: 'http://127.0.0.1:54321', SUPABASE_ANON_KEY: 'anon-key',
    HALAA_PASSWORD_RESET_REDIRECT_URL: 'https://app.example.test/reset',
  }));
  const badEnvs = [
    {},
    { SUPABASE_URL: SUPABASE_ENV.SUPABASE_URL },
    { SUPABASE_PUBLISHABLE_KEY: SUPABASE_ENV.SUPABASE_PUBLISHABLE_KEY },
    { ...SUPABASE_ENV, SUPABASE_URL: 'http://project.example.supabase.co' },
    { ...SUPABASE_ENV, SUPABASE_URL: 'https://user:pass@project.example.supabase.co' },
    { ...SUPABASE_ENV, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_do_not_use' },
    { ...SUPABASE_ENV, HALAA_PASSWORD_RESET_REDIRECT_URL: 'javascript:alert(1)' },
    { ...SUPABASE_ENV, HALAA_PASSWORD_RESET_REDIRECT_URL: 'evil.app://auth/callback' },
    { ...SUPABASE_ENV, HALAA_PASSWORD_RESET_REDIRECT_URL: 'http://app.example.test/reset' },
  ];
  for (const env of badEnvs) assert.equal(supabaseRecoveryConfig(env), null);
  assert.equal(isRecoveryDeliveryConfigured(SUPABASE_ENV, 'email'), true);
  assert.equal(isRecoveryDeliveryConfigured(SUPABASE_ENV, 'sms'), false);
  assert.equal(isRecoveryDeliveryConfigured(ENV, 'sms'), true);
  assert.equal(isRecoveryDeliveryConfigured({}, 'email'), false);
});

test('supabase failure without webhook is a generic 503 for known and unknown alike', async () => {
  const db = setupDb();
  const { calls, fetchImpl } = captureFetch({ ok: false });
  const existing = await requestRecoveryCode({
    db, env: SUPABASE_ENV, channel: 'email', target: 'nora@example.com', fetchImpl, logger: silentLogger,
  });
  const unknown = await requestRecoveryCode({
    db, env: SUPABASE_ENV, channel: 'email', target: 'ghost@example.com', fetchImpl, logger: silentLogger,
  });
  assert.equal(existing.status, 503);
  assert.deepEqual(unknown, existing);
  assert.equal(calls.length, 2);
  assert.equal(codeCount(db), 0);
});

test('webhook is the optional fallback when supabase email recovery fails', async () => {
  const db = setupDb();
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options, payload: JSON.parse(options.body) });
    const ok = !String(url).includes('/auth/v1/recover');
    return { ok, status: ok ? 200 : 502, body: { cancel: async () => {} } };
  };
  const env = { ...SUPABASE_ENV, ...ENV };
  const existing = await requestRecoveryCode({
    db, env, channel: 'email', target: 'nora@example.com', fetchImpl, logger: silentLogger,
  });
  const unknown = await requestRecoveryCode({
    db, env, channel: 'email', target: 'ghost@example.com', fetchImpl, logger: silentLogger,
  });
  assert.deepEqual(unknown, existing);
  assert.equal(existing.status, 202);
  // Known: Supabase attempt, then webhook code. Unknown: Supabase only.
  assert.equal(calls.length, 3);
  assert.match(calls[1].payload.code, /^\d{6}$/);
  assert.equal(JSON.stringify(existing).includes(calls[1].payload.code), false);
  const completed = completeAccountRecovery(db, {
    channel: 'email', target: 'nora@example.com',
    code: calls[1].payload.code, newPassword: 'NewPassword2!',
  });
  assert.equal(completed.recovered, true);
});

test('phone recovery still uses only the optional webhook', async () => {
  const db = setupDb();
  const { calls, fetchImpl } = captureFetch();
  const result = await requestRecoveryCode({
    db, env: { ...SUPABASE_ENV, ...ENV }, channel: 'sms',
    target: '+966500000001', fetchImpl, logger: silentLogger,
  });
  assert.equal(result.status, 202);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, ENV.HALAA_RECOVERY_DELIVERY_URL);
  assert.equal(calls[0].payload.channel, 'sms');
});
