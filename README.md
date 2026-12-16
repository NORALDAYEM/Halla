# Halla

Halla is an Arabic voice-rooms product made of:

- `halaa-user-app-flutter/` — Flutter user app.
- `halaa-admin-app-flutter/` — Flutter admin app.
- `server/` — Node.js API, SQLite core data, voice-token and admin services.
- Rooms are **mobile-only (Android and iPhone)**. `halaa-web/` is a download-only page; the user app's web build shows app download links and never opens rooms in a browser.
- `admin/` — generated Flutter Web admin build published by CI (admin web remains supported).
- `docs/` — architecture and integration documentation.

## Versioning

`VERSION.json` is the source of truth for version numbers:

- `version` and `sourceBuild` must match both Flutter `pubspec.yaml` files.
- `releasedBuild` and `minRequiredBuild` must match `app_version.json`, the published update manifest advanced by release CI.
- Run `node scripts/check-version-consistency.mjs` before a release or version change.

## Currencies

COINS and DIAMONDS live in the financial ledger. GOLD is an independent currency in the core SQLite wallets and must not be merged into COINS.

## Server

See `server/README.md`, `server/.env.example`, and `docs/DEPLOYMENT.md`. Run server tests with:

```bash
cd server
npm test
```

## Security

See `SECURITY.md`. Do not commit secrets, signing keys, production databases, or backup encryption keys.
