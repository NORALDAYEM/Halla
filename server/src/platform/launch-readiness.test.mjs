import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { launchReadiness } from './launch-readiness.mjs';

test('launch readiness blocks missing production secrets', () => {
  const empty = launchReadiness({});
  assert.equal(empty.ready, false);
  assert.ok(empty.blockers.includes('guest-secret'));
  assert.ok(!empty.blockers.includes('mfa-key'));
  assert.ok(!empty.blockers.includes('mfa-required'));

  const key = crypto.randomBytes(32).toString('base64');
  const ready = launchReadiness({
    HALAA_GUEST_SESSION_SECRET: 'x'.repeat(32),
    HALAA_SUPER_OWNER_USER: 'owner',
    HALAA_SUPER_OWNER_PASS: 'secret',
    HALAA_ADMIN_TOKEN_SECRET: 'y'.repeat(32),
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'key',
    ZEGO_SERVER_SECRET: 'z'.repeat(32),
    IDRIVE_BUCKET: 'bucket',
    IDRIVE_ACCESS_KEY: 'access',
    IDRIVE_SECRET_KEY: 'secret',
    HALAA_BACKUP_ENCRYPTION_KEY: key,
    HALAA_BACKUP_RESTORE_DIR: '/data/restores',
  });
  assert.equal(ready.ready, true);
  assert.deepEqual(ready.blockers, []);
});

test('launch readiness recognizes an FCM Render secret file', () => {
  const result = launchReadiness(
    { FCM_SERVICE_ACCOUNT_FILE: '/etc/secrets/fcm-service-account.json' },
    {
      readFileSync: () => JSON.stringify({
        project_id: 'halaa-test',
        client_email: 'push@halaa-test.iam.gserviceaccount.com',
        private_key: 'test-private-key',
      }),
    },
  );
  assert.equal(result.checks.find((check) => check.id === 'push').ok, true);
});
