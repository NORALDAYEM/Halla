# Deployment

## Server

1. Provision one server instance with a persistent disk for the SQLite database (`HALAA_DB`) and staged restores (`HALAA_BACKUP_RESTORE_DIR`). Do not run multiple writers against one SQLite file.
2. Copy `server/.env.example` into the hosting provider's environment settings and fill every required secret there. Never commit a filled `.env`.
3. Set `HALAA_TRUSTED_PROXY_HOPS=1` only when exactly one known proxy (for example Render) sits in front of the server.
4. Configure IDrive e2 credentials for media and encrypted SQLite backups.
5. Deploy, then check the health endpoint and admin login.
6. Create an encrypted backup from the admin backup endpoints, verify it, and stage a restore to prove recovery works.
7. Optional: enroll admin TOTP MFA, save recovery codes offline, then set `HALAA_REQUIRE_ADMIN_MFA=true` and redeploy. Leaving it `false` does not block launch readiness.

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

## Flutter platform config in CI

CI must not regenerate the user app's committed `android/` or `ios/`
platforms; regeneration can drop microphone permissions, the OAuth
deep link, and Firebase wiring. Run before building:

```bash
node scripts/check-flutter-platforms.mjs
```

The admin app has no committed Android/iOS platforms yet, so CI still
generates them and the check warns. Commit admin platforms generated
once with Flutter, review their manifests, then run the check with
`--strict-admin`. Verify the published APK/IPA manifest after release.

> Manual workflow step (the GitHub App lacks `workflows` permission):
> in `build-halaa-all-platforms.yml` and `android-user-release.yml`,
> guard user-app generation with `[ -d android ] ||` / `[ -d ios ] ||`
> before `flutter create`, and add a step running
> `node scripts/check-flutter-platforms.mjs` before Flutter analysis.
