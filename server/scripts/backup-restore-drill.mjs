#!/usr/bin/env node
// Safe restore drill: verifies the latest encrypted backup in IDrive by
// decrypting it into a staging directory and running integrity_check there.
//
// It NEVER opens, writes, or replaces the production database (HALAA_DB is
// only read as a path string so a colliding staging target can be refused),
// and it never uploads or deletes anything in IDrive. A passing drill proves
// the backup is restorable; actually restoring stays a manual, deliberate
// operation (see docs/DEPLOYMENT.md).
//
// Usage:
//   cd server
//   IDRIVE_* and HALAA_BACKUP_ENCRYPTION_KEY set in the environment, then:
//   node scripts/backup-restore-drill.mjs [--snapshot <uuid>]
//       [--dir <staging-dir>] [--keep] [--max-age-hours <n>] [--json]
//
// Exit codes: 0 drill passed, 1 drill failed/stale, 2 usage/config error.
import { isIdriveConfigured, uploadToIdrive, getFromIdrive, listFromIdrive } from '../idrive-storage.mjs';
import { SqliteBackupService } from '../src/modules/backup-recovery/sqlite-backup.service.mjs';
import { scrubBackupError } from '../src/modules/backup-recovery/backup-scheduler.mjs';

function parseArgs(argv) {
  const args = { snapshotId: null, dir: null, keep: false, maxAgeHours: null, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--keep') args.keep = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '--snapshot') args.snapshotId = argv[++i] || null;
    else if (arg === '--dir') args.dir = argv[++i] || null;
    else if (arg === '--max-age-hours') args.maxAgeHours = Number(argv[++i]);
    else if (arg === '--help' || arg === '-h') args.help = true;
    else throw Object.assign(new Error(`Unknown argument: ${arg}`), { usage: true });
  }
  if (args.maxAgeHours !== null && (!Number.isFinite(args.maxAgeHours) || args.maxAgeHours <= 0)) {
    throw Object.assign(new Error('--max-age-hours must be a positive number'), { usage: true });
  }
  return args;
}

const HELP = `Usage: node scripts/backup-restore-drill.mjs [--snapshot <uuid>] [--dir <staging-dir>] [--keep] [--max-age-hours <n>] [--json]
Decrypts the latest IDrive backup into a staging directory and runs
integrity_check. Never touches the production database.`;

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    console.error(HELP);
    process.exitCode = 2;
    return;
  }
  if (args.help) {
    console.log(HELP);
    return;
  }
  if (!isIdriveConfigured() || !process.env.HALAA_BACKUP_ENCRYPTION_KEY) {
    console.error('Drill needs IDrive credentials (IDRIVE_*) and HALAA_BACKUP_ENCRYPTION_KEY in the environment.');
    process.exitCode = 2;
    return;
  }

  // db is deliberately null: read paths need storage + key only, so the
  // production database file is never opened by this script.
  const service = new SqliteBackupService({
    db: null,
    storage: { isConfigured: isIdriveConfigured, upload: uploadToIdrive, get: getFromIdrive, list: listFromIdrive },
  });

  try {
    const report = await service.drillRestore({
      snapshotId: args.snapshotId,
      stagingDir: args.dir,
      keep: args.keep,
      maxAgeMs: args.maxAgeHours === null ? null : args.maxAgeHours * 60 * 60 * 1000,
      productionDbPath: process.env.HALAA_DB || null,
    });
    if (args.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`Restore drill ${report.ok ? 'PASSED' : 'FAILED (snapshot stale)'}`);
      console.log(`  snapshot:   ${report.snapshotId} created ${report.snapshotCreatedAt} (age ${Math.round(report.ageMs / 60000)} min)`);
      console.log(`  integrity:  ${report.integrity}, tables: ${report.tables.length}, size: ${report.sizeBytes} bytes`);
      console.log(`  checksum:   ${report.checksumSha256}`);
      console.log(`  staged:     ${report.cleanedUp ? 'removed after check' : report.stagedPath}`);
      console.log('  production database was not opened or modified.');
    }
    process.exitCode = report.ok ? 0 : 1;
  } catch (err) {
    const { code, message } = scrubBackupError(err);
    if (args.json) console.log(JSON.stringify({ ok: false, drill: true, errorCode: code, errorMessage: message }, null, 2));
    else console.error(`Restore drill FAILED code=${code} message=${message}`);
    process.exitCode = 1;
  }
}

await main();
