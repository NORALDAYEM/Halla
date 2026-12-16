# Deployment

## Server

1. Provision one server instance with a persistent disk for the SQLite database (`HALAA_DB`) and staged restores (`HALAA_BACKUP_RESTORE_DIR`). Do not run multiple writers against one SQLite file.
2. Copy `server/.env.example` into the hosting provider's environment settings and fill every required secret there. Never commit a filled `.env`.
3. Set `HALAA_TRUSTED_PROXY_HOPS=1` only when exactly one known proxy (for example Render) sits in front of the server.
4. Configure IDrive e2 credentials for media and encrypted SQLite backups.
5. Deploy, then check the health endpoint and admin login.
6. Create an encrypted backup from the admin backup endpoints, verify it, and stage a restore to prove recovery works.
7. Optional: enroll admin TOTP MFA, save recovery codes offline, then set `HALAA_REQUIRE_ADMIN_MFA=true` and redeploy. Leaving it `false` does not block launch readiness.

## Scheduled backups and restore drill

Encrypted SQLite backups to IDrive can run automatically inside the server
process:

- Set `HALAA_BACKUP_SCHEDULE_ENABLED=true`. It is off by default, and even
  when enabled it refuses to run unless IDrive credentials (`IDRIVE_*`) and
  `HALAA_BACKUP_ENCRYPTION_KEY` are configured; the unencrypted-backup opt-in
  never qualifies for scheduled runs.
- `HALAA_BACKUP_INTERVAL_HOURS` (default `24`) or `HALAA_BACKUP_INTERVAL_MS`
  (takes precedence, minimum 60s) sets the interval.
  `HALAA_BACKUP_INITIAL_DELAY_MS` (default `60000`) delays the first backup
  after boot. Runs never overlap within the process, the next run is chained
  from the previous run's completion, and shutdown (`SIGTERM`/`SIGINT`)
  cancels the timer and waits for an in-flight backup (25s hard deadline).
- The last run's result (time, snapshot id, size, checksum, or a scrubbed
  error code/message — never secrets) is in `GET /api/v1/admin/backup/status`
  under `backup.schedule`, and is also logged as `[backup-scheduler] ...`.
- Run exactly one server instance: the overlap guard is per-process, so
  multiple instances would each take their own backups (SQLite already
  requires a single writer).

Prove a backup is restorable without touching production:

```bash
cd server
# IDRIVE_* and HALAA_BACKUP_ENCRYPTION_KEY in the environment (secret store)
npm run backup:drill -- --max-age-hours 48
# options: --snapshot <uuid>  --dir <staging-dir>  --keep  --json
```

The drill decrypts the latest snapshot into a fresh staging directory, runs
`PRAGMA integrity_check` and table counts there, then deletes the staged
copy unless `--keep` is passed. It never opens, writes, or replaces the
production database (`HALAA_DB` is only compared as a path so a colliding
staging target is refused), and it never uploads or deletes anything in
IDrive. Exit code is non-zero if no snapshot exists, verification fails, or
the latest snapshot is older than `--max-age-hours`. Run it on a schedule
(e.g. a platform cron job with the same secret environment) and after any
backup-key or IDrive change. A passing drill is not a restore: restoring
stays manual — stage via the admin endpoint, stop the server, preserve the
current database, point `HALAA_DB` at the staged file, start, and run health
checks.

> **Ephemeral disk warning:** on the free tier `HALAA_DB=/tmp/halaa.sqlite`
> is temporary — every restart or redeploy wipes the live database.
> Scheduling backups does not fix that: it only bounds the loss to whatever
> was written since the last successful backup, and a restart before the
> first scheduled backup (initial delay) loses everything. Real users still
> require a persistent disk or the PostgreSQL cutover.

## Release versioning

Update `VERSION.json`, both Flutter `pubspec.yaml` files, and `app_version.json` together, then run:

```bash
node scripts/check-version-consistency.mjs
cd server && npm test
```

Release CI advances the published build in `app_version.json`; keep `VERSION.json` `releasedBuild` in sync with it.

## Push notifications

1. Create a Firebase project and add the Android/iOS apps.
2. Put `google-services.json` in the Android app folder and `GoogleService-Info.plist` in the iOS Runner; neither file is in this repository yet, so push stays inactive in the client until they are added.
3. Set `FCM_SERVICE_ACCOUNT_JSON` on the server to the Firebase service-account JSON (secret store only).
4. Devices register through `POST /api/push/devices`; admins send through `POST /api/push/send` with the notifications RBAC permission. Dead FCM tokens are removed automatically.

## PostgreSQL and Redis foundation

`docker-compose.yml` runs local PostgreSQL 16 and Redis 7. Set `DATABASE_URL` and `REDIS_URL` in the secret store. Copy existing SQLite data with:

```bash
cd server
DATABASE_URL=postgres://... HALAA_DB=/path/halaa.sqlite npm run migrate:postgres
```

The migration is idempotent (`ON CONFLICT DO NOTHING`) and transactional. SQLite remains the live store until the repository layer is cut over table by table and verified; do not point two live writers at both databases.
