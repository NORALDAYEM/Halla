import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BackupScheduler, parseBackupScheduleConfig } from './backup-scheduler.mjs';
import { SqliteBackupService } from './sqlite-backup.service.mjs';

const silent = { log() {}, error() {} };

function fakeTimers() {
  const pending = new Map();
  let seq = 0;
  return {
    pending,
    setTimeoutFn(fn, ms) {
      const id = ++seq;
      pending.set(id, { fn, ms, unref() {} });
      return { id, unref() {} };
    },
    clearTimeoutFn(timer) { pending.delete(timer?.id); },
    delays() { return [...pending.values()].map((t) => t.ms); },
    async fireNext() {
      const [id, timer] = [...pending.entries()][0];
      pending.delete(id);
      timer.fn();
      // Let the async run kicked off by the timer settle.
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

function stubService({ storageConfigured = true, encryptionConfigured = true, createSnapshot } = {}) {
  return {
    status: () => ({ storageConfigured, encryptionConfigured }),
    configured: () => storageConfigured && encryptionConfigured,
    createSnapshot: createSnapshot || (async () => ({
      snapshotId: crypto.randomUUID(), sizeBytes: 123, checksumSha256: 'a'.repeat(64),
    })),
  };
}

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

test('schedule config is disabled by default and validates interval', () => {
  const def = parseBackupScheduleConfig({});
  assert.equal(def.enabled, false);
  assert.equal(def.intervalMs, 24 * 60 * 60 * 1000);
  assert.deepEqual(def.errors, []);

  const hours = parseBackupScheduleConfig({ HALAA_BACKUP_SCHEDULE_ENABLED: 'true', HALAA_BACKUP_INTERVAL_HOURS: '6' });
  assert.equal(hours.enabled, true);
  assert.equal(hours.intervalMs, 6 * 60 * 60 * 1000);

  const bad = parseBackupScheduleConfig({ HALAA_BACKUP_SCHEDULE_ENABLED: 'true', HALAA_BACKUP_INTERVAL_MS: '1000' });
  assert.equal(bad.errors.length, 1);
  const garbage = parseBackupScheduleConfig({ HALAA_BACKUP_INTERVAL_HOURS: 'soon' });
  assert.equal(garbage.errors.length, 1);
});

test('scheduler stays off when disabled, unconfigured, or misconfigured', async () => {
  const timers = fakeTimers();
  const disabled = new BackupScheduler({
    backupService: stubService(),
    config: parseBackupScheduleConfig({}),
    ...timers, logger: silent,
  });
  assert.equal(disabled.start().state, 'disabled');
  assert.equal(timers.pending.size, 0);

  for (const stub of [
    stubService({ storageConfigured: false }),
    stubService({ encryptionConfigured: false }),
  ]) {
    const blocked = new BackupScheduler({
      backupService: stub,
      config: parseBackupScheduleConfig({ HALAA_BACKUP_SCHEDULE_ENABLED: 'true' }),
      ...timers, logger: silent,
    });
    const status = blocked.start();
    assert.equal(status.state, 'blocked');
    assert.ok(status.blockedReason);
    const run = await blocked.runOnce();
    assert.equal(run.skipped, true);
    assert.equal(blocked.status().lastRun.ok, false);
  }
  assert.equal(timers.pending.size, 0);

  const misconfigured = new BackupScheduler({
    backupService: stubService(),
    config: parseBackupScheduleConfig({ HALAA_BACKUP_SCHEDULE_ENABLED: 'true', HALAA_BACKUP_INTERVAL_MS: '5' }),
    ...timers, logger: silent,
  });
  assert.equal(misconfigured.start().state, 'blocked');
  assert.equal(timers.pending.size, 0);
});

test('scheduler runs after initial delay, records success, chains interval', async () => {
  const timers = fakeTimers();
  let calls = 0;
  const scheduler = new BackupScheduler({
    backupService: stubService({
      createSnapshot: async ({ createdBy }) => {
        calls += 1;
        assert.equal(createdBy, 'scheduler');
        return { snapshotId: crypto.randomUUID(), sizeBytes: 42, checksumSha256: 'b'.repeat(64) };
      },
    }),
    config: { enabled: true, intervalMs: 3600000, initialDelayMs: 60000, errors: [] },
    ...timers, logger: silent,
  });
  const started = scheduler.start();
  assert.equal(started.state, 'scheduled');
  assert.deepEqual(timers.delays(), [60000]);
  assert.ok(started.nextRunAt);

  await timers.fireNext();
  assert.equal(calls, 1);
  const after = scheduler.status();
  assert.equal(after.lastRun.ok, true);
  assert.equal(after.lastRun.trigger, 'schedule');
  assert.equal(after.lastRun.sizeBytes, 42);
  assert.deepEqual(timers.delays(), [3600000]);

  await timers.fireNext();
  assert.equal(calls, 2);
  await scheduler.stop();
  assert.equal(scheduler.status().state, 'stopped');
  assert.equal(timers.pending.size, 0);
});

test('scheduler records failure without leaking secrets and keeps chaining', async () => {
  const timers = fakeTimers();
  const secret = 'sk-live-abcdefghijklmnopqrstuvwxyz0123456789';
  const scheduler = new BackupScheduler({
    backupService: stubService({
      createSnapshot: async () => {
        throw Object.assign(new Error(`PUT https://s3.example.com/bucket?sig=${secret} failed with ${secret}`), { code: 'BACKUP_READBACK_FAILED' });
      },
    }),
    config: { enabled: true, intervalMs: 3600000, initialDelayMs: 0, errors: [] },
    ...timers, logger: silent,
  });
  scheduler.start();
  await timers.fireNext();
  const { lastRun } = scheduler.status();
  assert.equal(lastRun.ok, false);
  assert.equal(lastRun.errorCode, 'BACKUP_READBACK_FAILED');
  assert.ok(!JSON.stringify(lastRun).includes(secret));
  assert.deepEqual(timers.delays(), [3600000]);
  await scheduler.stop();
});

test('overlapping runs are skipped and stop waits for the in-flight backup', async () => {
  const timers = fakeTimers();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let calls = 0;
  const scheduler = new BackupScheduler({
    backupService: stubService({
      createSnapshot: async () => {
        calls += 1;
        await gate;
        return { snapshotId: crypto.randomUUID(), sizeBytes: 1, checksumSha256: 'c'.repeat(64) };
      },
    }),
    config: { enabled: true, intervalMs: 3600000, initialDelayMs: 0, errors: [] },
    ...timers, logger: silent,
  });
  scheduler.start();
  const first = scheduler.runOnce('manual');
  const second = await scheduler.runOnce('manual');
  assert.equal(second.skipped, true);
  assert.equal(second.reason, 'backup-already-running');
  assert.equal(scheduler.status().skippedOverlapCount, 1);

  let stopped = false;
  const stopping = scheduler.stop().then(() => { stopped = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stopped, false, 'stop must wait for the in-flight backup');
  release();
  assert.equal((await first).ok, true);
  await stopping;
  assert.equal(stopped, true);
  assert.equal(calls, 1);
  assert.equal(timers.pending.size, 0, 'no timer survives shutdown');
  assert.equal((await scheduler.runOnce()).reason, 'scheduler-stopped');
});

test('restore drill verifies latest snapshot without touching production db', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'halaa-drill-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const productionPath = path.join(dir, 'production.sqlite');
  const db = new DatabaseSync(productionPath);
  t.after(() => db.close());
  db.exec('CREATE TABLE users (id TEXT PRIMARY KEY, balance INTEGER NOT NULL)');
  db.prepare('INSERT INTO users VALUES (?, ?)').run('u1', 500);

  const storage = memoryStorage();
  const service = new SqliteBackupService({ db, storage, encryptionKey: crypto.randomBytes(32), restoreDir: dir });
  const snapshot = await service.createSnapshot({ createdBy: 'test' });

  // Production moves on after the backup; the drill must not rewind it.
  db.prepare('UPDATE users SET balance = 0 WHERE id = ?').run('u1');
  const productionBefore = await fs.readFile(productionPath);

  // Drill runs with no live db handle at all, like the CLI script.
  const drillService = new SqliteBackupService({ db: null, storage, encryptionKey: service.encryptionKey, restoreDir: dir });
  const stagingDir = path.join(dir, 'staging');
  const report = await drillService.drillRestore({ stagingDir, productionDbPath: productionPath });
  assert.equal(report.ok, true);
  assert.equal(report.snapshotId, snapshot.snapshotId);
  assert.equal(report.integrity, 'ok');
  assert.equal(report.tableCounts.users, 1);
  assert.equal(report.productionTouched, false);
  assert.equal(report.cleanedUp, true);
  assert.equal(report.stagedPath, null);
  assert.deepEqual(await fs.readdir(stagingDir), [], 'staged copy is removed');
  assert.ok((await fs.readFile(productionPath)).equals(productionBefore), 'production file unchanged');
  assert.equal(db.prepare('SELECT balance FROM users WHERE id = ?').get('u1').balance, 0);

  const kept = await drillService.drillRestore({ stagingDir, keep: true, productionDbPath: productionPath });
  assert.equal(kept.cleanedUp, false);
  const staged = new DatabaseSync(kept.stagedPath, { readOnly: true });
  try {
    assert.equal(staged.prepare('SELECT balance FROM users WHERE id = ?').get('u1').balance, 500);
  } finally {
    staged.close();
  }

  const stale = await drillService.drillRestore({ stagingDir, maxAgeMs: -1, productionDbPath: productionPath });
  assert.equal(stale.ok, false);
  assert.equal(stale.stale, true);

  await assert.rejects(
    () => drillService.drillRestore({ stagingDir: productionPath, productionDbPath: productionPath }),
    { code: 'DRILL_TARGET_UNSAFE' },
  );
});

test('restore drill fails clearly when there are no snapshots', async () => {
  const service = new SqliteBackupService({
    db: null,
    storage: memoryStorage(),
    encryptionKey: crypto.randomBytes(32),
  });
  await assert.rejects(() => service.drillRestore(), { code: 'NO_SNAPSHOTS' });
});
