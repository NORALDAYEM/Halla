// In-process scheduler for encrypted SQLite backups.
//
// Safe by default: it does nothing unless HALAA_BACKUP_SCHEDULE_ENABLED is
// exactly "true" AND external storage (IDrive) plus a backup encryption key
// are configured. An unencrypted-backup opt-in is NOT enough for scheduled
// runs. The overlap guard is per-process only; run a single server instance
// (as required for SQLite anyway) or backups may duplicate across instances.
//
// Scheduling does not make an ephemeral disk durable: if HALAA_DB lives on
// /tmp (e.g. a free-tier host), the live database is still lost on restart
// or redeploy, and everything written since the last successful backup is
// lost with it. See docs/DEPLOYMENT.md.

export const DEFAULT_BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_BACKUP_INITIAL_DELAY_MS = 60 * 1000;
const MIN_INTERVAL_MS = 60 * 1000;
const MAX_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
// setTimeout overflows above 2^31-1 ms; the interval cap stays well below it.

function parseMs(raw, fallback) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return { value: fallback };
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return { error: `not a non-negative number: ${String(raw).slice(0, 32)}` };
  return { value: Math.floor(value) };
}

export function parseBackupScheduleConfig(env = process.env) {
  const enabled = String(env.HALAA_BACKUP_SCHEDULE_ENABLED || '').trim() === 'true';
  const errors = [];

  let intervalMs = DEFAULT_BACKUP_INTERVAL_MS;
  if (String(env.HALAA_BACKUP_INTERVAL_MS || '').trim() !== '') {
    const parsed = parseMs(env.HALAA_BACKUP_INTERVAL_MS, DEFAULT_BACKUP_INTERVAL_MS);
    if (parsed.error) errors.push(`HALAA_BACKUP_INTERVAL_MS ${parsed.error}`);
    else intervalMs = parsed.value;
  } else if (String(env.HALAA_BACKUP_INTERVAL_HOURS || '').trim() !== '') {
    const hours = Number(env.HALAA_BACKUP_INTERVAL_HOURS);
    if (!Number.isFinite(hours) || hours <= 0) {
      errors.push(`HALAA_BACKUP_INTERVAL_HOURS not a positive number: ${String(env.HALAA_BACKUP_INTERVAL_HOURS).slice(0, 32)}`);
    } else {
      intervalMs = Math.floor(hours * 60 * 60 * 1000);
    }
  }
  if (intervalMs < MIN_INTERVAL_MS || intervalMs > MAX_INTERVAL_MS) {
    errors.push(`backup interval ${intervalMs}ms outside allowed ${MIN_INTERVAL_MS}-${MAX_INTERVAL_MS}ms`);
  }

  const initial = parseMs(env.HALAA_BACKUP_INITIAL_DELAY_MS, DEFAULT_BACKUP_INITIAL_DELAY_MS);
  if (initial.error) errors.push(`HALAA_BACKUP_INITIAL_DELAY_MS ${initial.error}`);
  const initialDelayMs = initial.value ?? DEFAULT_BACKUP_INITIAL_DELAY_MS;
  if (initialDelayMs > MAX_INTERVAL_MS) errors.push('HALAA_BACKUP_INITIAL_DELAY_MS too large');

  return { enabled, intervalMs, initialDelayMs, errors };
}

// Last-run records and logs must never carry credentials. Storage errors can
// embed provider response bodies, so strip URLs and long opaque tokens.
export function scrubBackupError(err) {
  const code = typeof err?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(err.code) ? err.code : 'BACKUP_FAILED';
  const message = String(err?.message || 'backup failed')
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/[A-Za-z0-9+/=_-]{32,}/g, '[redacted]')
    .slice(0, 200);
  return { code, message };
}

export class BackupScheduler {
  constructor({
    backupService,
    config = parseBackupScheduleConfig(),
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
    now = () => new Date(),
    logger = console,
  } = {}) {
    if (!backupService) throw new Error('BackupScheduler requires a backupService');
    this.backupService = backupService;
    this.config = config;
    this.setTimeoutFn = setTimeoutFn;
    this.clearTimeoutFn = clearTimeoutFn;
    this.now = now;
    this.logger = logger;
    this.state = 'idle'; // idle | disabled | blocked | scheduled | running | stopped
    this.blockedReason = null;
    this.timer = null;
    this.nextRunAt = null;
    this.running = null; // Promise of the in-flight run, or null
    this.lastRun = null;
    this.skippedOverlapCount = 0;
  }

  // Scheduled backups require encrypted storage: IDrive configured AND an
  // encryption key present. HALAA_ALLOW_UNENCRYPTED_BACKUP never qualifies.
  prerequisites() {
    const status = this.backupService.status?.() || {};
    const storageConfigured = status.storageConfigured ?? Boolean(this.backupService.configured?.());
    const encryptionConfigured = status.encryptionConfigured ?? false;
    if (!storageConfigured) return { ok: false, reason: 'backup-storage-not-configured' };
    if (!encryptionConfigured) return { ok: false, reason: 'backup-encryption-key-not-configured' };
    return { ok: true, reason: null };
  }

  start() {
    if (this.state === 'scheduled' || this.state === 'running') return this.status();
    if (!this.config.enabled) {
      this.state = 'disabled';
      this.blockedReason = 'HALAA_BACKUP_SCHEDULE_ENABLED is not "true"';
      return this.status();
    }
    if (this.config.errors?.length) {
      this.state = 'blocked';
      this.blockedReason = `invalid schedule config: ${this.config.errors.join('; ')}`;
      this.logger.error?.(`[backup-scheduler] not starting: ${this.blockedReason}`);
      return this.status();
    }
    const prereq = this.prerequisites();
    if (!prereq.ok) {
      this.state = 'blocked';
      this.blockedReason = prereq.reason;
      this.logger.error?.(`[backup-scheduler] not starting: ${prereq.reason}`);
      return this.status();
    }
    this.blockedReason = null;
    this.#schedule(this.config.initialDelayMs);
    this.logger.log?.(
      `[backup-scheduler] enabled: first backup in ${this.config.initialDelayMs}ms, then every ${this.config.intervalMs}ms`,
    );
    return this.status();
  }

  #schedule(delayMs) {
    this.state = 'scheduled';
    this.nextRunAt = new Date(this.now().getTime() + delayMs).toISOString();
    this.timer = this.setTimeoutFn(() => {
      this.timer = null;
      this.nextRunAt = null;
      // runOnce never rejects; it records the outcome in lastRun.
      void this.runOnce('schedule');
    }, delayMs);
    // Never keep the process alive just for a backup timer.
    this.timer?.unref?.();
  }

  async runOnce(trigger = 'manual') {
    if (this.running) {
      this.skippedOverlapCount += 1;
      // A timer that fires during a manual run must not end the chain.
      if (this.config.enabled && this.state !== 'stopped' && !this.timer) {
        this.#schedule(this.config.intervalMs);
      }
      return { ok: false, skipped: true, reason: 'backup-already-running' };
    }
    if (this.state === 'stopped') return { ok: false, skipped: true, reason: 'scheduler-stopped' };
    const prereq = this.prerequisites();
    if (!prereq.ok) {
      this.lastRun = {
        trigger,
        startedAt: this.now().toISOString(),
        finishedAt: this.now().toISOString(),
        ok: false,
        errorCode: 'BACKUP_NOT_CONFIGURED',
        errorMessage: prereq.reason,
      };
      return { ok: false, skipped: true, reason: prereq.reason };
    }

    const startedAt = this.now();
    this.state = 'running';
    const run = (async () => {
      try {
        const snapshot = await this.backupService.createSnapshot({ createdBy: 'scheduler' });
        this.lastRun = {
          trigger,
          startedAt: startedAt.toISOString(),
          finishedAt: this.now().toISOString(),
          ok: true,
          snapshotId: snapshot.snapshotId,
          sizeBytes: snapshot.sizeBytes,
          checksumSha256: snapshot.checksumSha256,
        };
        this.logger.log?.(
          `[backup-scheduler] backup ok snapshot=${snapshot.snapshotId} sizeBytes=${snapshot.sizeBytes}`,
        );
        return { ok: true, snapshotId: snapshot.snapshotId };
      } catch (err) {
        const { code, message } = scrubBackupError(err);
        this.lastRun = {
          trigger,
          startedAt: startedAt.toISOString(),
          finishedAt: this.now().toISOString(),
          ok: false,
          errorCode: code,
          errorMessage: message,
        };
        this.logger.error?.(`[backup-scheduler] backup failed code=${code} message=${message}`);
        return { ok: false, errorCode: code };
      }
    })();
    this.running = run;
    try {
      return await run;
    } finally {
      this.running = null;
      // Chain the next run from completion time: a slow backup can never
      // pile up or overlap the following one.
      if (this.config.enabled && this.state !== 'stopped' && !this.timer) {
        this.#schedule(this.config.intervalMs);
      } else if (this.state === 'running') {
        this.state = this.config.enabled ? 'scheduled' : 'disabled';
      }
    }
  }

  // Clean shutdown: cancel the pending timer and wait for any in-flight
  // backup to finish (bounded by the caller's own shutdown deadline).
  async stop() {
    const wasRunning = this.running;
    this.state = 'stopped';
    if (this.timer) {
      this.clearTimeoutFn(this.timer);
      this.timer = null;
    }
    this.nextRunAt = null;
    if (wasRunning) await wasRunning.catch(() => {});
    return this.status();
  }

  status() {
    return {
      enabled: this.config.enabled,
      state: this.state,
      blockedReason: this.blockedReason,
      intervalMs: this.config.intervalMs,
      initialDelayMs: this.config.initialDelayMs,
      running: Boolean(this.running),
      nextRunAt: this.nextRunAt,
      skippedOverlapCount: this.skippedOverlapCount,
      lastRun: this.lastRun,
    };
  }
}
