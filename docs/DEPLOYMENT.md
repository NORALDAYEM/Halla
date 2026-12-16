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

## Account recovery delivery

`POST /api/auth/recovery/request` never reveals whether an account exists:
existing, unknown and malformed targets all receive the same generic `202`
whenever a delivery path is configured for the channel.

Email is the primary path and needs no extra secret: the server calls
Supabase Auth `resetPasswordForEmail` (`POST {SUPABASE_URL}/auth/v1/recover`)
with `SUPABASE_PUBLISHABLE_KEY`, and Supabase sends the hosted reset link.
No local recovery code is issued on this path. Requirements:

1. `SUPABASE_URL` (https) and `SUPABASE_PUBLISHABLE_KEY` are set (already
   required for auth). A secret/service-role key is never used here.
2. The reset redirect is allow-listed in Supabase Auth redirect URLs. It
   defaults to the app deep link `com.halla.voiceclubs://auth/callback`;
   set `HALAA_PASSWORD_RESET_REDIRECT_URL` to an allow-listed HTTPS URL
   for web recovery. The redirect comes only from server configuration,
   never from the client.
3. Supabase email templates/SMTP are configured so the reset mail is
   actually delivered, and the flow is tested end to end with a real
   mailbox before launch. The app completes the change from its
   `passwordRecovery` handler; `POST /api/auth/recovery/complete` is only
   for local webhook codes.

The delivery webhook is optional: it is the fallback for email when
Supabase Auth is unreachable, and the only path for phone/SMS recovery.
To enable it, stand up an HTTPS endpoint at your email/SMS provider (or a
Supabase Edge Function backed by Supabase SMTP / an SMS provider) that
accepts `POST` JSON `{type, channel, target, code, expiresAt}`, verifies
`Authorization: Bearer <token>`, sends the code to `target`, and returns
2xx only after accepting the message. Set `HALAA_RECOVERY_DELIVERY_URL`
(https, no embedded credentials) and `HALAA_RECOVERY_DELIVERY_TOKEN`
(long random secret, at least 16 characters) in the hosting secret store.
Codes are issued only for locally known targets, are never returned in an
HTTP response or logged, and an undelivered code is invalidated so it
cannot complete recovery. Without the webhook, phone recovery fails
closed with a generic `503`; email recovery still works via Supabase.

## Push notifications

Client wiring (user app): `PushNotificationService` is configured at startup
(callbacks only) and initialized **after sign-in** — never for guests. It
requests the notification permission (Android 13+ `POST_NOTIFICATIONS`,
declared in the AndroidManifest; iOS alert), installs a top-level background
handler plus foreground/opened-app handlers (foreground messages surface as
an in-app SnackBar), registers the FCM token through `POST /api/push/devices`
with the Supabase access token, re-registers on token refresh, and unregisters
through `DELETE /api/push/devices` before sign-out and account deletion. Any
failure (missing Firebase config, denied permission, offline) is silent and
the app keeps working without push.

External configuration still required before any real delivery — none of this
is in the repository and no delivery is claimed without it:

1. Firebase project with the Android/iOS apps; `google-services.json`
   (Android app folder) and `GoogleService-Info.plist` (iOS Runner) are
   present in the repo and must match that project.
2. Firebase service-account JSON supplied to the server, either as the
   `FCM_SERVICE_ACCOUNT_JSON` secret or as a Render Secret File named
   `fcm-service-account.json` (read by default from
   `/etc/secrets/fcm-service-account.json`; set `FCM_SERVICE_ACCOUNT_FILE`
   only for a different path). Never commit it. Without a valid inline value
   or file the server registers devices but cannot send (`configured:false`).
3. iOS only: an APNs auth key (`.p8`) uploaded to Firebase Cloud Messaging
   settings, plus the Push Notifications capability / `aps-environment`
   entitlement in the signed build. `UIBackgroundModes: remote-notification`
   is already declared in `Info.plist`.
4. Admins send through `POST /api/push/send` with the notifications RBAC
   permission. Dead FCM tokens are removed automatically. Verify on a real
   Android and a real iOS device (permission prompt, foreground, background,
   terminated, token refresh, logout) before announcing push as live.

## PostgreSQL and Redis foundation

`docker-compose.yml` runs local PostgreSQL 16 and Redis 7. Set `DATABASE_URL` and `REDIS_URL` in the secret store. Copy existing SQLite data with:

```bash
cd server
DATABASE_URL=postgres://... HALAA_DB=/path/halaa.sqlite npm run migrate:postgres
```

The migration is idempotent (`ON CONFLICT DO NOTHING`) and transactional. SQLite remains the live store until the repository layer is cut over table by table and verified; do not point two live writers at both databases.

## Flutter platform config in CI

CI must not regenerate the user app's committed `android/` or `ios/`
platforms; regeneration can drop microphone permissions, the OAuth
deep link, and Firebase wiring. Run before building:

```bash
node scripts/check-flutter-platforms.mjs
```

The admin app now has a committed Android platform
(`com.halla.halaa_admin_app`, label «إدارة هلا») and builds as an
installable standalone APK against the same API
(`https://halla-server.onrender.com`, override with
`--dart-define=HALAA_SERVER_URL=...`). It needs no Firebase config.
Build it with `bash scripts/build-admin-android.sh`, which produces
`installers/Halaa-Admin-Android.apk`. iOS admin platform is not
committed yet, so `--strict-admin` still warns/fails for iOS only.

> Manual workflow step (the GitHub App lacks `workflows` permission):
> in `build-halaa-all-platforms.yml` and `android-user-release.yml`,
> guard user-app generation with `[ -d android ] ||` / `[ -d ios ] ||`
> before `flutter create`, and add a step running
> `node scripts/check-flutter-platforms.mjs` before Flutter analysis.
> Also replace the inline APK verification in `android-user-release.yml`
> with `bash scripts/verify-android-installers.sh installers
> halaa-user-app-flutter/halaa_user_flutter/pubspec.yaml` (same strict
> checks, but strips CRLF from the pubspec version before comparing
> versionCode/versionName with `aapt` output).


## Mobile-only rooms

Voice rooms run only in the Android and iPhone apps. The user app's web
build renders a download-only screen (`MobileDownloadApp`), and
`index.html`, `404.html`, `halla-web/`, `halaa-web/`, and `zego-room.html`
redirect to `mobile-update.html` (app download). Admin web (`admin/`)
remains supported. Run `node scripts/check-mobile-only-rooms.mjs` to verify.
Note: CI still builds the user web bundle, but it can only show the
download screen; removing that CI step needs the `workflows` permission.


## Android emulator room video

The `verify-room` job runs `.github/scripts/record_room_scenario.py` after
`check_room_entry.py`. It records guest entry (or fills `HALAA_TEST_USERNAME`
when provided, without a password/secret), entering the room, tapping an
empty seat and taking/requesting the mic, then uploads
`emulator-room-video` artifact containing MP4, screenshots and logcat.
If guest mic is policy-blocked, that state is captured in the video.

Manual workflow step (GitHub App lacks `workflows` permission): in
`.github/workflows/android-user-release.yml`, after
`python3 .github/scripts/check_room_entry.py` add
`python3 .github/scripts/record_room_scenario.py`, then an
`actions/upload-artifact@v4` step with `if: always()`, name
`emulator-room-video`, path `emulator-artifacts/`.


## Admin Android APK

Manual workflow step (GitHub App lacks `workflows` permission): in
`android-user-release.yml` build job, after building the user APKs add
`bash scripts/build-admin-android.sh`, include
`installers/Halaa-Admin-Android.apk` in the `android-voice-installers`
artifact, and in `publish-signed-android.yml` sign it with the other
APKs and attach it to the GitHub release. Until that workflow edit is
made in the GitHub UI, build/sign the admin APK with the script above.
