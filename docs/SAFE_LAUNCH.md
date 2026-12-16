# Safe Launch Plan

## Gate 1 — closed trial

- [ ] Deploy one server instance with a persistent disk (`HALAA_DB`, `HALAA_BACKUP_RESTORE_DIR`).
- [ ] Set every required secret in the hosting secret store; run `npm run check:launch` in `server/` until it passes.
- [ ] Set `HALAA_TRUSTED_PROXY_HOPS` to the exact trusted proxy count.
- [ ] Optional: enroll admin TOTP MFA, save recovery codes offline, and set `HALAA_REQUIRE_ADMIN_MFA=true` if the owner wants MFA enforced. MFA is not a launch blocker.
- [ ] Create an encrypted backup, verify it, and stage a restore.
- [ ] Test voice, seats, gifts and guest entry on real Android/iOS devices.
- [ ] Verify Supabase RLS, IDrive bucket privacy, ZEGO quota and GitHub branch protection.
- [ ] Set `HALAA_RECOVERY_DELIVERY_URL`/`HALAA_RECOVERY_DELIVERY_TOKEN` (HTTPS email/SMS delivery webhook) and test account recovery end to end with a real mailbox/phone; without it recovery fails closed with `503`.

## Gate 2 — public launch

- [ ] Privacy policy, account/data deletion, support contact and refund terms published.
- [ ] Firebase config files added and `FCM_SERVICE_ACCOUNT_JSON` set or the `fcm-service-account.json` Render secret file uploaded; push tested on devices.
- [ ] Flutter analyze/test and signed builds pass in CI.
- [ ] Load test at expected peak rooms; error monitoring and alerts on.

## Gate 3 — selling coins

- [ ] Gate 1 and 2 complete.
- [ ] Penetration test and payment/refund reconciliation tested.
- [ ] Backup restore drilled end-to-end in a maintenance window.

Do not skip gates: selling coins before Gate 3 risks user money.
