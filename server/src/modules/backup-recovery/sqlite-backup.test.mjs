import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SqliteBackupService, parseBackupEncryptionKey } from './sqlite-backup.service.mjs';
// Scheduler/drill tests register alongside the backup tests (single test entry).
import './backup-scheduler.test.mjs';

function memoryStorage() {
  const objects = new Map();
  return {
    objects,
    isConfigured: () => true,
    upload: async ({ key, body }) => { objects.set(key, Buffer.from(body)); return { ok: true, key }; },
    get: async (key) => {
      if (!objects.has(key)) throw new Error(`not found: ${key}`);
      return { body: Buffer.from(objects.get(key)) };
    },
    list: async (prefix) => ({ items: [...objects.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })) }),
  };
}

test('encrypted SQLite backup uploads, verifies and stages a real restore', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE users (id TEXT PRIMARY KEY, balance INTEGER NOT NULL)');
  db.prepare('INSERT INTO users VALUES (?, ?)').run('u1', 500);
  const storage = memoryStorage();
  const restoreDir = await fs.mkdtemp(path.join(os.tmpdir(), 'halaa-restore-test-'));
  t.after(() => fs.rm(restoreDir, { recursive: true, force: true }));
  const service = new SqliteBackupService({
    db,
    storage,
    encryptionKey: crypto.randomBytes(32),
    restoreDir,
  });

  const snapshot = await service.createSnapshot({ createdBy: 'owner' });
  assert.equal(snapshot.integrity, 'ok');
  assert.equal(snapshot.tableCounts.users, 1);
  assert.match(snapshot.checksumSha256, /^[a-f0-9]{64}$/);
  assert.equal(storage.objects.size, 2);
  assert.notEqual(storage.objects.get(snapshot.storageKey).subarray(0, 15).toString(), 'SQLite format 3');

  db.prepare('UPDATE users SET balance = 0 WHERE id = ?').run('u1');
  const verified = await service.verifySnapshot(snapshot.snapshotId);
  assert.equal(verified.integrity, 'ok');
  assert.equal(verified.tableCounts.users, 1);

  const staged = await service.stageRestore(snapshot.snapshotId);
  const restored = new DatabaseSync(staged.stagedPath, { readOnly: true });
  try {
    assert.equal(restored.prepare('SELECT balance FROM users WHERE id = ?').get('u1').balance, 500);
  } finally {
    restored.close();
  }
  await assert.rejects(() => service.stageRestore(snapshot.snapshotId), { code: 'RESTORE_TARGET_EXISTS' });
  assert.equal((await service.listSnapshots()).length, 1);
});

test('backup fails closed without encryption key or explicit local opt-in', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    const service = new SqliteBackupService({ db, storage: memoryStorage(), encryptionKey: null, allowUnencrypted: false });
    assert.equal(service.configured(), false);
    await assert.rejects(() => service.createSnapshot(), { code: 'BACKUP_KEY_REQUIRED' });
  } finally {
    db.close();
  }
});

test('backup encryption key accepts 32-byte hex and base64 only', () => {
  assert.equal(parseBackupEncryptionKey('a'.repeat(64)).length, 32);
  assert.equal(parseBackupEncryptionKey(crypto.randomBytes(32).toString('base64')).length, 32);
  assert.throws(() => parseBackupEncryptionKey('too-short'), { code: 'BACKUP_KEY_INVALID' });
});
