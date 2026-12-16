# Deployment

## Server

1. Provision one server instance with a persistent disk for the SQLite database (`HALAA_DB`) and staged restores (`HALAA_BACKUP_RESTORE_DIR`). Do not run multiple writers against one SQLite file.
2. Copy `server/.env.example` into the hosting provider's environment settings and fill every required secret there. Never commit a filled `.env`.
3. Set `HALAA_TRUSTED_PROXY_HOPS=1` only when exactly one known proxy (for example Render) sits in front of the server.
4. Configure IDrive e2 credentials for media and encrypted SQLite backups.
5. Deploy, then check the health endpoint and admin login.
6. Create an encrypted backup from the admin backup endpoints, verify it, and stage a restore to prove recovery works.
7. Enroll admin TOTP MFA, save recovery codes offline, then set `HALAA_REQUIRE_ADMIN_MFA=true` and redeploy.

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
