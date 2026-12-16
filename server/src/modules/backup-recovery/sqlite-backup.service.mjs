import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PREFIX = 'backups/sqlite/v1/';
const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

function backupError(message, code, statusCode = 503) {
  return Object.assign(new Error(message), { code, statusCode, status: statusCode });
}

export function parseBackupEncryptionKey(raw) {
  if (!raw) return null;
  const value = String(raw).trim();
  const key = /^[a-f0-9]{64}$/i.test(value) ? Buffer.from(value, 'hex') : Buffer.from(value, 'base64');
  if (key.length !== 32) {
    throw backupError('HALAA_BACKUP_ENCRYPTION_KEY must encode exactly 32 bytes (base64 or hex)', 'BACKUP_KEY_INVALID', 500);
  }
  return key;
}

function encrypt(buffer, key, snapshotId) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(snapshotId));
  const ciphertext = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return { body: ciphertext, iv: iv.toString('base64'), authTag: cipher.getAuthTag().toString('base64') };
}

function decrypt(buffer, key, manifest) {
  if (!key) throw backupError('Backup encryption key is not configured', 'BACKUP_KEY_REQUIRED');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(manifest.encryption.iv, 'base64'));
  decipher.setAAD(Buffer.from(manifest.snapshotId));
  decipher.setAuthTag(Buffer.from(manifest.encryption.authTag, 'base64'));
  return Buffer.concat([decipher.update(buffer), decipher.final()]);
}

async function inspectSqlite(buffer) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'halaa-backup-verify-'));
  const file = path.join(dir, 'snapshot.sqlite');
  try {
    await fs.writeFile(file, buffer, { mode: 0o600 });
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const integrity = db.prepare('PRAGMA integrity_check').get();
      const integrityValue = Object.values(integrity || {})[0];
      if (integrityValue !== 'ok') throw backupError(`SQLite integrity_check failed: ${integrityValue}`, 'BACKUP_INTEGRITY_FAILED', 422);
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((row) => row.name);
      const tableCounts = {};
      for (const table of tables) {
        tableCounts[table] = Number(db.prepare(`SELECT COUNT(*) AS n FROM "${table.replaceAll('"', '""')}"`).get().n);
      }
      return { integrity: 'ok', tables, tableCounts };
    } finally {
      db.close();
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export class SqliteBackupService {
  constructor({
    db,
    storage,
    encryptionKey = parseBackupEncryptionKey(process.env.HALAA_BACKUP_ENCRYPTION_KEY),
    allowUnencrypted = process.env.HALAA_ALLOW_UNENCRYPTED_BACKUP === 'true',
    restoreDir = process.env.HALAA_BACKUP_RESTORE_DIR || path.join(os.tmpdir(), 'halaa-restores'),
    now = () => new Date(),
  } = {}) {
    this.db = db;
    this.storage = storage;
    this.encryptionKey = encryptionKey;
    this.allowUnencrypted = allowUnencrypted;
    this.restoreDir = restoreDir;
    this.now = now;
    this.scheduleStatusProvider = null;
  }

  // Wired by app.mjs so the admin backup status can report the scheduler's
  // last result alongside storage/encryption configuration.
  setScheduleStatusProvider(provider) {
    this.scheduleStatusProvider = provider;
  }

  configured() {
    return Boolean(this.db && this.storage?.isConfigured?.() && (this.encryptionKey || this.allowUnencrypted));
  }

  status() {
    return {
      configured: this.configured(),
      storageConfigured: Boolean(this.storage?.isConfigured?.()),
      encryptionConfigured: Boolean(this.encryptionKey),
      unencryptedAllowed: this.allowUnencrypted,
      restoreDir: this.restoreDir,
      schedule: this.scheduleStatusProvider ? this.scheduleStatusProvider() : null,
    };
  }

  // Read paths (list/verify/drill) need storage + key only. They must work
  // without opening the production database at all, so a restore drill can
  // never touch it.
  assertStorageConfigured() {
    if (!this.storage?.isConfigured?.()) throw backupError('External backup storage is not configured', 'BACKUP_STORAGE_UNCONFIGURED');
    if (!this.encryptionKey && !this.allowUnencrypted) {
      throw backupError('HALAA_BACKUP_ENCRYPTION_KEY is required before accessing a backup', 'BACKUP_KEY_REQUIRED');
    }
  }

  assertConfigured() {
    if (!this.db) throw backupError('Database is not available for backup', 'BACKUP_DB_UNAVAILABLE');
    this.assertStorageConfigured();
  }

  async createSnapshot({ createdBy = 'admin' } = {}) {
    this.assertConfigured();
    const snapshotId = crypto.randomUUID();
    const createdAt = this.now().toISOString();
    const stamp = createdAt.replace(/[:.]/g, '-');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'halaa-backup-'));
    const file = path.join(dir, 'snapshot.sqlite');
    try {
      // VACUUM INTO produces a transactionally consistent copy, including
      // for a WAL database or an in-memory database, without copying files
      // that may change underneath us.
      this.db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
      const plain = await fs.readFile(file);
      const inspection = await inspectSqlite(plain);
      const encrypted = this.encryptionKey ? encrypt(plain, this.encryptionKey, snapshotId) : null;
      const body = encrypted?.body || plain;
      const extension = encrypted ? 'sqlite.enc' : 'sqlite';
      const storageKey = `${PREFIX}${stamp}_${snapshotId}.${extension}`;
      const manifestKey = `${storageKey}.manifest.json`;
      const manifest = {
        version: 1,
        snapshotId,
        scope: 'full_system',
        createdAt,
        createdBy: String(createdBy).slice(0, 128),
        storageKey,
        manifestKey,
        sizeBytes: plain.length,
        storedSizeBytes: body.length,
        checksumSha256: sha256(plain),
        storedChecksumSha256: sha256(body),
        encryption: encrypted
          ? { algorithm: 'aes-256-gcm', iv: encrypted.iv, authTag: encrypted.authTag }
          : { algorithm: 'none' },
        integrity: inspection.integrity,
        tables: inspection.tables,
        tableCounts: inspection.tableCounts,
        dryRunVerified: false,
      };
      await this.storage.upload({ key: storageKey, body, contentType: 'application/octet-stream' });
      const readBack = await this.storage.get(storageKey);
      if (sha256(Buffer.from(readBack.body)) !== manifest.storedChecksumSha256) {
        throw backupError('Backup read-back checksum mismatch', 'BACKUP_READBACK_FAILED', 502);
      }
      await this.storage.upload({
        key: manifestKey,
        body: Buffer.from(JSON.stringify(manifest)),
        contentType: 'application/json',
      });
      return manifest;
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

  async listSnapshots() {
    this.assertStorageConfigured();
    const listed = await this.storage.list(PREFIX);
    const manifests = (listed.items || []).filter((item) => item.key.endsWith('.manifest.json'));
    const snapshots = [];
    for (const item of manifests) {
      try {
        const file = await this.storage.get(item.key);
        snapshots.push(JSON.parse(Buffer.from(file.body).toString('utf8')));
      } catch {
        // A corrupt manifest is reported by omission here and by verify()
        // when addressed directly; one bad object must not hide all backups.
      }
    }
    return snapshots.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  async loadManifest(snapshotId) {
    if (!/^[a-f0-9-]{36}$/i.test(String(snapshotId || ''))) {
      throw backupError('Invalid snapshot id', 'SNAPSHOT_NOT_FOUND', 404);
    }
    const snapshots = await this.listSnapshots();
    const manifest = snapshots.find((item) => item.snapshotId === snapshotId);
    if (!manifest) throw backupError(`Snapshot not found: ${snapshotId}`, 'SNAPSHOT_NOT_FOUND', 404);
    return manifest;
  }

  async downloadPlain(manifest) {
    const stored = Buffer.from((await this.storage.get(manifest.storageKey)).body);
    if (sha256(stored) !== manifest.storedChecksumSha256) {
      throw backupError('Stored backup checksum mismatch', 'BACKUP_CHECKSUM_MISMATCH', 422);
    }
    const plain = manifest.encryption?.algorithm === 'aes-256-gcm'
      ? decrypt(stored, this.encryptionKey, manifest)
      : stored;
    if (sha256(plain) !== manifest.checksumSha256) {
      throw backupError('Decrypted backup checksum mismatch', 'BACKUP_CHECKSUM_MISMATCH', 422);
    }
    return plain;
  }

  async verifySnapshot(snapshotId) {
    this.assertStorageConfigured();
    const manifest = await this.loadManifest(snapshotId);
    const plain = await this.downloadPlain(manifest);
    const inspection = await inspectSqlite(plain);
    return {
      ok: true,
      snapshotId,
      verifiedAt: this.now().toISOString(),
      checksumSha256: manifest.checksumSha256,
      sizeBytes: manifest.sizeBytes,
      ...inspection,
    };
  }

  async stageRestore(snapshotId, { overwrite = false } = {}) {
    this.assertConfigured();
    const manifest = await this.loadManifest(snapshotId);
    const plain = await this.downloadPlain(manifest);
    const inspection = await inspectSqlite(plain);
    await fs.mkdir(this.restoreDir, { recursive: true, mode: 0o700 });
    const target = path.join(this.restoreDir, `${snapshotId}.sqlite`);
    if (!overwrite) {
      try {
        await fs.access(target);
        throw backupError('Staged restore already exists; pass overwrite=true to replace it', 'RESTORE_TARGET_EXISTS', 409);
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }
    const temporary = `${target}.tmp-${crypto.randomBytes(6).toString('hex')}`;
    await fs.writeFile(temporary, plain, { mode: 0o600 });
    await fs.rename(temporary, target);
    return {
      ok: true,
      snapshotId,
      stagedPath: target,
      stagedAt: this.now().toISOString(),
      checksumSha256: manifest.checksumSha256,
      ...inspection,
      nextStep: 'Stop the server, preserve the current database, replace HALAA_DB with stagedPath, then start and run health checks.',
    };
  }

  // Safe restore drill: decrypt the latest (or named) snapshot into a fresh
  // staging directory, run PRAGMA integrity_check on the staged copy, then
  // delete it unless keep=true. The production database is never opened,
  // written, or replaced; a staging target that would collide with it is
  // refused outright. This proves a backup is restorable, it does not
  // perform a restore.
  async drillRestore({
    snapshotId = null,
    stagingDir = null,
    keep = false,
    maxAgeMs = null,
    productionDbPath = process.env.HALAA_DB || null,
  } = {}) {
    this.assertStorageConfigured();
    const snapshots = await this.listSnapshots();
    if (!snapshots.length) {
      throw backupError('No backup snapshots found to drill', 'NO_SNAPSHOTS', 404);
    }
    const manifest = snapshotId
      ? snapshots.find((item) => item.snapshotId === snapshotId)
      : snapshots[0];
    if (!manifest) throw backupError(`Snapshot not found: ${snapshotId}`, 'SNAPSHOT_NOT_FOUND', 404);

    const baseDir = stagingDir ? path.resolve(stagingDir) : os.tmpdir();
    const productionPath = productionDbPath && productionDbPath !== ':memory:'
      ? path.resolve(productionDbPath)
      : null;
    if (productionPath && (baseDir === productionPath || baseDir.startsWith(`${productionPath}${path.sep}`))) {
      throw backupError('Drill staging directory must not be the production database path', 'DRILL_TARGET_UNSAFE', 400);
    }

    const plain = await this.downloadPlain(manifest);
    await fs.mkdir(baseDir, { recursive: true, mode: 0o700 });
    const dir = await fs.mkdtemp(path.join(baseDir, 'halaa-restore-drill-'));
    const stagedPath = path.join(dir, `${manifest.snapshotId}.sqlite`);
    if (productionPath && path.resolve(stagedPath) === productionPath) {
      await fs.rm(dir, { recursive: true, force: true });
      throw backupError('Drill staged path would overwrite the production database', 'DRILL_TARGET_UNSAFE', 400);
    }
    try {
      await fs.writeFile(stagedPath, plain, { mode: 0o600, flag: 'wx' });
      const staged = new DatabaseSync(stagedPath, { readOnly: true });
      let inspection;
      try {
        const integrityValue = Object.values(staged.prepare('PRAGMA integrity_check').get() || {})[0];
        if (integrityValue !== 'ok') {
          throw backupError(`SQLite integrity_check failed: ${integrityValue}`, 'BACKUP_INTEGRITY_FAILED', 422);
        }
        const tables = staged.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((row) => row.name);
        const tableCounts = {};
        for (const table of tables) {
          tableCounts[table] = Number(staged.prepare(`SELECT COUNT(*) AS n FROM "${table.replaceAll('"', '""')}"`).get().n);
        }
        inspection = { integrity: 'ok', tables, tableCounts };
      } finally {
        staged.close();
      }
      const drilledAt = this.now();
      const ageMs = Math.max(0, drilledAt.getTime() - Date.parse(manifest.createdAt));
      const stale = maxAgeMs !== null && ageMs > maxAgeMs;
      return {
        ok: !stale,
        drill: true,
        productionTouched: false,
        snapshotId: manifest.snapshotId,
        snapshotCreatedAt: manifest.createdAt,
        drilledAt: drilledAt.toISOString(),
        ageMs,
        maxAgeMs,
        stale,
        checksumSha256: manifest.checksumSha256,
        sizeBytes: manifest.sizeBytes,
        ...inspection,
        stagedPath: keep ? stagedPath : null,
        cleanedUp: !keep,
      };
    } finally {
      if (!keep) await fs.rm(dir, { recursive: true, force: true });
    }
  }
}
