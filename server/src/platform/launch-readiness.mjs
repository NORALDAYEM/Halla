import { loadFcmServiceAccount } from '../modules/push/fcm-service-account.mjs';
import { isRecoveryDeliveryConfigured } from '../modules/unified-auth/recovery-delivery.mjs';

function isSet(env, name) {
  return typeof env[name] === 'string' && env[name].trim().length > 0;
}

function keyBytes(value) {
  if (!value) return 0;
  const clean = String(value).trim();
  if (/^[a-f0-9]+$/i.test(clean) && clean.length % 2 === 0) return clean.length / 2;
  try { return Buffer.from(clean, 'base64').length; } catch { return 0; }
}

export function launchReadiness(env = process.env, { readFileSync } = {}) {
  const checks = [
    { id: 'guest-secret', ok: (env.HALAA_GUEST_SESSION_SECRET || '').length >= 32, required: true },
    { id: 'admin-credentials', ok: isSet(env, 'HALAA_SUPER_OWNER_USER') && isSet(env, 'HALAA_SUPER_OWNER_PASS'), required: true },
    { id: 'admin-token-secret', ok: (env.HALAA_ADMIN_TOKEN_SECRET || '').length >= 32, required: true },
    { id: 'shared-admin-secret-disabled', ok: env.HALAA_ALLOW_SHARED_ADMIN_SECRET !== 'true', required: true },
    { id: 'supabase', ok: isSet(env, 'SUPABASE_URL') && isSet(env, 'SUPABASE_PUBLISHABLE_KEY'), required: true },
    { id: 'password-recovery-email', ok: isRecoveryDeliveryConfigured(env, 'email'), required: true },
    { id: 'zego', ok: (env.ZEGO_SERVER_SECRET || '').length === 32, required: true },
    { id: 'idrive', ok: isSet(env, 'IDRIVE_BUCKET') && isSet(env, 'IDRIVE_ACCESS_KEY') && isSet(env, 'IDRIVE_SECRET_KEY'), required: true },
    { id: 'backup-key', ok: keyBytes(env.HALAA_BACKUP_ENCRYPTION_KEY) === 32, required: true },
    { id: 'backup-encrypted', ok: env.HALAA_ALLOW_UNENCRYPTED_BACKUP !== 'true', required: true },
    { id: 'backup-restore-dir', ok: isSet(env, 'HALAA_BACKUP_RESTORE_DIR'), required: true },
    { id: 'mfa-key', ok: keyBytes(env.HALAA_ADMIN_MFA_ENCRYPTION_KEY) === 32, required: false },
    { id: 'mfa-required', ok: env.HALAA_REQUIRE_ADMIN_MFA === 'true', required: false },
    { id: 'push', ok: Boolean(loadFcmServiceAccount({ env, readFileSync })), required: false },
    { id: 'postgres', ok: isSet(env, 'DATABASE_URL'), required: false },
    { id: 'redis', ok: isSet(env, 'REDIS_URL'), required: false },
  ];
  const blockers = checks.filter((check) => check.required && !check.ok).map((check) => check.id);
  return { ready: blockers.length === 0, blockers, checks };
}
