import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { SecretVault } from './secret-vault.mjs';

test('secret vault encrypts, never lists values, rotates and deletes', () => {
  let stored = {};
  const changes = [];
  const vault = new SecretVault({
    masterKey: crypto.randomBytes(32), env: {},
    storage: { load: () => structuredClone(stored), save: value => { stored = structuredClone(value); } },
    onChange: (key, value) => changes.push([key, value]),
  });
  const secret = '12345678901234567890123456789012';
  const meta = vault.set('ZEGO_SERVER_SECRET', secret, 'owner');
  assert.equal(meta.configured, true);
  assert.equal(JSON.stringify(vault.list()).includes(secret), false);
  assert.equal(JSON.stringify(stored).includes(secret), false);
  assert.equal(vault.get('ZEGO_SERVER_SECRET'), secret);
  vault.set('ZEGO_SERVER_SECRET', 'abcdefghijklmnopqrstuvwxyz123456', 'owner');
  assert.equal(vault.list().find(x => x.key === 'ZEGO_SERVER_SECRET').version, 2);
  assert.equal(changes.length, 2);
  vault.delete('ZEGO_SERVER_SECRET');
  assert.equal(vault.get('ZEGO_SERVER_SECRET'), null);
  assert.throws(() => vault.set('HALAA_SECRETS_MASTER_KEY', secret, 'owner'), /غير مسموح/);
  assert.throws(() => vault.set('ZEGO_SERVER_SECRET', 'short', 'owner'), /غير صالحة/);
});

test('secret vault fails closed without master key and falls back to env for reads', () => {
  const vault = new SecretVault({ masterKey: null, env: { ZEGO_APP_ID: '123' }, storage: { load: () => ({}), save() {} } });
  assert.equal(vault.get('ZEGO_APP_ID'), '123');
  assert.throws(() => vault.set('ZEGO_APP_ID', '456', 'owner'), /MASTER_KEY/);
});
