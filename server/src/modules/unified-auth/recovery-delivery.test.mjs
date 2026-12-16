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
  RECOVERY_GENERIC_MESSAGE,
} from './recovery-delivery.mjs';

const ENV = {
  HALAA_RECOVERY_DELIVERY_URL: 'https://delivery.example.test/recovery',
  HALAA_RECOVERY_DELIVERY_TOKEN: 'test-delivery-token-0123456789',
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

test('delivery failure invalidates the issued code and leaks nothing', async () => {
  const db = setupDb();
  const logs = [];
  const logger = { error: (...args) => logs.push(args.join(' ')) };
  const { calls, fetchImpl } = captureFetch({ ok: false });
  const result = await requestRecoveryCode({
    db, env: ENV, channel: 'sms', target: '+966500000001', fetchImpl, logger,
  });

  assert.equal(result.status, 503);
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
  assert.equal(result.status, 503);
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
