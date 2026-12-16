import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { PushService } from './push.service.mjs';

test('push device registry and FCM send with dead-token cleanup', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes('oauth2.googleapis.com')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'access', expires_in: 3600 }) };
    }
    const token = JSON.parse(options.body).message.token;
    if (token.startsWith('dead')) {
      return { ok: false, status: 404, json: async () => ({ error: { status: 'UNREGISTERED' } }) };
    }
    return { ok: true, status: 200, json: async () => ({ name: 'projects/p/messages/1' }) };
  };
  const push = new PushService({
    db: new DatabaseSync(':memory:'),
    serviceAccount: {
      project_id: 'halaa-test',
      client_email: 'push@halaa-test.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    },
    fetchImpl,
  });
  push.registerDevice({ userId: 'u1', token: 'live-token-1234567890', platform: 'android' });
  push.registerDevice({ userId: 'u1', token: 'dead-token-1234567890', platform: 'ios' });
  const result = await push.sendToUser('u1', { title: 'هلا', body: 'رسالة جديدة', data: { roomId: 'r1' } });
  assert.deepEqual(result, { sent: 1, failed: 1, removed: 1 });
  assert.equal(push.devicesForUser('u1').length, 1);
  assert.equal(calls.filter((call) => call.url.includes('fcm.googleapis.com')).length, 2);
});
