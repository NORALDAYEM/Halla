# Security Policy

## Reporting

Report suspected vulnerabilities privately to the repository owner. Do not open a public issue containing exploit details, credentials, personal data, or production identifiers.

## Production rules

- Keep all secrets in the hosting provider's secret store, never in Git.
- Set a stable `HALAA_GUEST_SESSION_SECRET` (at least 32 characters).
- Set `HALAA_TRUSTED_PROXY_HOPS` only to the exact number of trusted proxies in front of the server.
- Keep `HALAA_ALLOW_SHARED_ADMIN_SECRET=false` and `HALAA_ALLOW_UNENCRYPTED_BACKUP=false` in production.
- Set `HALAA_BACKUP_ENCRYPTION_KEY` to an independent 32-byte random value, stored outside the database and backup bucket. Losing it makes encrypted backups unrecoverable.
- Admin TOTP MFA is optional and supported: if enabled, set `HALAA_ADMIN_MFA_ENCRYPTION_KEY` to an independent stable 32-byte random value, enroll MFA, store recovery codes offline, then set `HALAA_REQUIRE_ADMIN_MFA=true`.
- Test encrypted backup verification and staged restore before relying on backups.
- Account-recovery codes are delivered only via the HTTPS webhook in `HALAA_RECOVERY_DELIVERY_URL`, authenticated by `HALAA_RECOVERY_DELIVERY_TOKEN` (secret store only); they are never returned in HTTP responses or logged, and recovery fails closed (`503`, no code issued) when delivery is not configured.
- Rotate any secret that appears in chat, logs, screenshots, or a commit.
- Unified login: email/username require the account password. Google/Facebook/phone require a Supabase access token (OAuth/OTP completed in the app) that the server verifies against Supabase; the linked identity and its `isVerified` flag are derived from that verified session only. Client-supplied `providerUid`, `identifier`, `isVerified`, or `verifiedProof` values are claims, never proof, and identifier-only social/phone login is rejected.
