import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { PushService } from './push.service.mjs';
import {
  DEFAULT_FCM_SERVICE_ACCOUNT_FILE,
  loadFcmServiceAccount,
} from './fcm-service-account.mjs';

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

const fileAccount = {
  project_id: 'file-project',
  client_email: 'push@file-project.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----\n',
};

test('FCM service account loads from FCM_SERVICE_ACCOUNT_FILE', () => {
  const reads = [];
  const push = PushService.fromEnv({
    db: new DatabaseSync(':memory:'),
    env: { FCM_SERVICE_ACCOUNT_FILE: '/etc/secrets/custom-fcm.json' },
    readFileSync: (path, encoding) => {
      reads.push([path, encoding]);
      return JSON.stringify(fileAccount);
    },
  });
  assert.equal(push.configured, true);
  assert.equal(push.serviceAccount.project_id, 'file-project');
  assert.deepEqual(reads, [['/etc/secrets/custom-fcm.json', 'utf8']]);
});

test('FCM service account defaults to the Render secret file when present', () => {
  const reads = [];
  const account = loadFcmServiceAccount({
    env: {},
    readFileSync: (path) => {
      reads.push(path);
      return JSON.stringify(fileAccount);
    },
  });
  assert.equal(account.project_id, 'file-project');
  assert.deepEqual(reads, [DEFAULT_FCM_SERVICE_ACCOUNT_FILE]);
  assert.equal(DEFAULT_FCM_SERVICE_ACCOUNT_FILE, '/etc/secrets/fcm-service-account.json');
});

test('FCM_SERVICE_ACCOUNT_JSON remains supported and takes precedence over the file', () => {
  let fileRead = false;
  const account = loadFcmServiceAccount({
    env: {
      FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({ ...fileAccount, project_id: 'inline-project' }),
      FCM_SERVICE_ACCOUNT_FILE: '/etc/secrets/custom-fcm.json',
    },
    readFileSync: () => {
      fileRead = true;
      return JSON.stringify(fileAccount);
    },
  });
  assert.equal(account.project_id, 'inline-project');
  assert.equal(fileRead, false);
});

test('missing or invalid FCM secret file leaves push safely unconfigured', () => {
  assert.equal(loadFcmServiceAccount({
    env: {},
    readFileSync: () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }); },
  }), null);
  assert.equal(loadFcmServiceAccount({
    env: { FCM_SERVICE_ACCOUNT_FILE: '/etc/secrets/bad.json' },
    readFileSync: () => '{"project_id":"incomplete"}',
  }), null);
  // An invalid inline value does not mask a valid secret file.
  assert.equal(loadFcmServiceAccount({
    env: { FCM_SERVICE_ACCOUNT_JSON: 'not-json' },
    readFileSync: () => JSON.stringify(fileAccount),
  }).project_id, 'file-project');
});
