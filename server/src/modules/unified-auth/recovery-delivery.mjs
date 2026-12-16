import {
  issueVerificationCode,
  invalidateVerificationCode,
  normalizeEmail,
  normalizePhoneE164,
  resolveCanonicalUserId,
} from './unified-auth-service.mjs';

// Account-recovery codes are secrets. They must only ever travel from this
// process to the configured delivery webhook (email/SMS provider) over HTTPS.
// They must never appear in an HTTP response or a log line.
//
// Supabase Auth `resetPasswordForEmail` is deliberately not used here: it
// sends a Supabase-hosted reset link that changes the Supabase password, it
// does not deliver the local code that POST /api/auth/recovery/complete
// consumes. The webhook may itself be a Supabase Edge Function (backed by
// Supabase SMTP / an SMS provider) or any email/SMS provider endpoint.

export const RECOVERY_GENERIC_MESSAGE =
  'إذا كان الحساب موجوداً، فسيصلك رمز الاسترداد عبر القناة المسجلة.';
export const RECOVERY_UNAVAILABLE_MESSAGE =
  'خدمة استرداد الحساب غير متاحة حالياً. حاول مرة أخرى لاحقاً.';

const CHANNELS = new Set(['email', 'sms', 'phone']);
const MIN_TOKEN_LENGTH = 16;

const genericAccepted = () => ({
  status: 202,
  body: { ok: true, message: RECOVERY_GENERIC_MESSAGE },
});
const unavailable = () => ({
  status: 503,
  body: { ok: false, error: RECOVERY_UNAVAILABLE_MESSAGE },
});

/**
 * Returns { url, token } only when delivery is safely configured:
 * an https:// URL without embedded credentials and a non-trivial token.
 * Anything else is treated as "not configured" and fails closed.
 */
export function recoveryDeliveryConfig(env = process.env) {
  const rawUrl = typeof env?.HALAA_RECOVERY_DELIVERY_URL === 'string'
    ? env.HALAA_RECOVERY_DELIVERY_URL.trim()
    : '';
  const token = typeof env?.HALAA_RECOVERY_DELIVERY_TOKEN === 'string'
    ? env.HALAA_RECOVERY_DELIVERY_TOKEN.trim()
    : '';
  if (!rawUrl || token.length < MIN_TOKEN_LENGTH) return null;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  return { url: url.toString(), token };
}

export function isRecoveryDeliveryConfigured(env = process.env) {
  return recoveryDeliveryConfig(env) !== null;
}

/**
 * Handle a recovery-code request without leaking the code or whether the
 * account exists.
 *
 * - Not configured: 503 generic, and no code is issued at all.
 * - Unknown/malformed target: same generic 202 as success, nothing issued
 *   or sent (also prevents using this endpoint as a spam relay).
 * - Known target: issue a code and deliver it only via the webhook.
 *   If delivery fails, the issued code is invalidated before responding,
 *   so recovery can never be completed with an undelivered code.
 * - Resend cooldown: same generic 202, no new code sent.
 */
export async function requestRecoveryCode({
  db,
  env = process.env,
  channel,
  target,
  fetchImpl = globalThis.fetch,
  logger = console,
} = {}) {
  const normChannel = String(channel || '').trim().toLowerCase();
  if (!CHANNELS.has(normChannel)) {
    return { status: 400, body: { ok: false, error: 'طلب غير صالح.' } };
  }

  const config = recoveryDeliveryConfig(env);
  if (!config) return unavailable();

  const provider = normChannel === 'sms' ? 'phone' : normChannel;
  const normalizedTarget = normChannel === 'email'
    ? normalizeEmail(target)
    : normalizePhoneE164(target);
  if (!normalizedTarget) return genericAccepted();

  let userId = null;
  try {
    userId = resolveCanonicalUserId(db, {
      provider,
      identifier: normalizedTarget,
      requireVerifiedPhone: false,
    });
  } catch {
    return unavailable();
  }
  if (!userId) return genericAccepted();

  let issued;
  try {
    issued = issueVerificationCode(db, {
      userId,
      channel: normChannel,
      target: normalizedTarget,
      purpose: 'recovery',
    });
  } catch (err) {
    if (err?.code === 'RESEND_COOLDOWN_ACTIVE') return genericAccepted();
    logger?.error?.('recovery code issue failed');
    return unavailable();
  }

  try {
    const response = await fetchImpl(config.url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        authorization: `Bearer ${config.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        type: 'account_recovery_code',
        channel: issued.channel,
        target: normalizedTarget,
        code: issued.code,
        expiresAt: issued.expiresAt,
      }),
    });
    // Drain/cancel so the socket is released; the body is never logged.
    try { await response?.body?.cancel?.(); } catch { /* ignore */ }
    if (!response?.ok) throw new Error('delivery rejected');
  } catch {
    // Fail safe: an undelivered code must not remain usable.
    try { invalidateVerificationCode(db, issued.id); } catch { /* ignore */ }
    logger?.error?.('recovery code delivery failed');
    return unavailable();
  }

  return genericAccepted();
}
