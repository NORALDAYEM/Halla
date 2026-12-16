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

## Account recovery delivery

`POST /api/auth/recovery/request` never returns the recovery code and never
logs it. It issues a code only for a target linked to an account and sends it
solely to the configured delivery webhook:

1. Stand up an HTTPS endpoint at your email/SMS provider (or a Supabase Edge
   Function backed by Supabase SMTP / an SMS provider) that accepts
   `POST` JSON `{type, channel, target, code, expiresAt}` and sends the code
   to `target` by email (`channel=email`) or SMS (`channel=sms`/`phone`).
   It must verify `Authorization: Bearer <token>` and return 2xx only after
   accepting the message.
2. Set `HALAA_RECOVERY_DELIVERY_URL` (https, no embedded credentials) and
   `HALAA_RECOVERY_DELIVERY_TOKEN` (long random secret, at least 16
   characters) in the hosting secret store.
3. Until both are set, recovery requests fail closed: generic `503`, no code
   issued. If delivery fails, the issued code is invalidated, so recovery
   cannot be completed with an undelivered code.
4. Test end to end with a real mailbox/phone before launch. The response is
   a generic `202` whether or not the account exists.

Note: Supabase Auth `resetPasswordForEmail` is not a substitute here — it
sends a Supabase-hosted reset link for the Supabase password, not the local
code consumed by `POST /api/auth/recovery/complete`.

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
