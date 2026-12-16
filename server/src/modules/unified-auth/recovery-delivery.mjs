import {
  issueVerificationCode,
  invalidateVerificationCode,
  normalizeEmail,
  normalizePhoneE164,
  resolveCanonicalUserId,
} from './unified-auth-service.mjs';

// Password recovery has two delivery paths:
//
// 1. Email (primary): Supabase Auth `resetPasswordForEmail`, implemented
//    server-side as POST {SUPABASE_URL}/auth/v1/recover with the public
//    publishable/anon key. Supabase sends its hosted reset link; the app's
//    passwordRecovery handler completes the change. No local recovery code
//    is issued on this path, so there is no code to leak or complete with.
//    The request is made for every syntactically valid email address --
//    never gated on a local account lookup -- so the response cannot reveal
//    whether the account exists (the local SQLite copy may also be absent
//    or ephemeral while Supabase Auth remains the identity source).
// 2. Optional webhook (fallback for email, only path for phone): a local
//    recovery code is issued for a locally known target and sent ONLY to
//    the configured HTTPS delivery webhook. Codes must never appear in an
//    HTTP response or a log line.
//
// Every configured path answers with the same generic 202 whether the
// account exists, does not exist, the target is malformed, a resend
// cooldown applies, or delivery fails internally (failures are logged
// without the target or any secret). A generic 503 is returned only when
// no delivery path is configured for the channel, or when Supabase is the
// sole email path and it is unreachable -- both are configuration/provider
// states that are identical for existing and unknown addresses because the
// Supabase request is attempted either way.

export const RECOVERY_GENERIC_MESSAGE =
  'إذا كان الحساب موجوداً، فستصلك تعليمات الاسترداد عبر القناة المسجلة.';
export const RECOVERY_UNAVAILABLE_MESSAGE =
  'خدمة استرداد الحساب غير متاحة حالياً. حاول مرة أخرى لاحقاً.';

// Same deep link the Flutter app passes as redirectTo to
// resetPasswordForEmail; it must also be allow-listed in Supabase Auth
// redirect URLs. Operators may override it with an allow-listed HTTPS URL.
export const DEFAULT_PASSWORD_RESET_REDIRECT_URL =
  'com.halla.voiceclubs://auth/callback';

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

function parseUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return new URL(raw.trim());
  } catch {
    return null;
  }
}

const isLoopback = (hostname) =>
  hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';

/**
 * Returns { url, token } only when webhook delivery is safely configured:
 * an https:// URL without embedded credentials and a non-trivial token.
 * Anything else is treated as "not configured".
 */
export function recoveryDeliveryConfig(env = process.env) {
  const url = parseUrl(env?.HALAA_RECOVERY_DELIVERY_URL);
  const token = typeof env?.HALAA_RECOVERY_DELIVERY_TOKEN === 'string'
    ? env.HALAA_RECOVERY_DELIVERY_TOKEN.trim()
    : '';
  if (!url || token.length < MIN_TOKEN_LENGTH) return null;
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  return { url: url.toString(), token };
}

function validRedirectUrl(raw) {
  const url = parseUrl(raw);
  if (!url || url.username || url.password) return null;
  if (url.protocol === 'https:') return url.toString();
  if (url.protocol === 'http:' && isLoopback(url.hostname)) return url.toString();
  // The app's own deep link, exactly as the Flutter client uses it.
  if (url.toString() === DEFAULT_PASSWORD_RESET_REDIRECT_URL) return url.toString();
  return null;
}

/**
 * Returns { recoverUrl, apiKey, redirectTo } only when Supabase Auth email
 * recovery is safely configured: an https:// Supabase URL (http allowed
 * only for loopback development/tests), a public publishable/anon key
 * (never a secret/service-role key), and a valid reset redirect. The
 * redirect comes only from server configuration, never from the client,
 * so the endpoint cannot be turned into an open-redirect phishing relay.
 */
export function supabaseRecoveryConfig(env = process.env) {
  const base = parseUrl(env?.SUPABASE_URL);
  const apiKey = [env?.SUPABASE_PUBLISHABLE_KEY, env?.SUPABASE_ANON_KEY]
    .find((value) => typeof value === 'string' && value.trim())
    ?.trim() || '';
  if (!base || !apiKey || apiKey.startsWith('sb_secret_')) return null;
  if (base.username || base.password) return null;
  const secure = base.protocol === 'https:'
    || (base.protocol === 'http:' && isLoopback(base.hostname));
  if (!secure) return null;

  const rawRedirect = typeof env?.HALAA_PASSWORD_RESET_REDIRECT_URL === 'string'
    && env.HALAA_PASSWORD_RESET_REDIRECT_URL.trim()
    ? env.HALAA_PASSWORD_RESET_REDIRECT_URL
    : DEFAULT_PASSWORD_RESET_REDIRECT_URL;
  const redirectTo = validRedirectUrl(rawRedirect);
  if (!redirectTo) return null;

  const recoverUrl = new URL(
    `${base.pathname.replace(/\/+$/, '')}/auth/v1/recover`,
    base.origin,
  );
  recoverUrl.searchParams.set('redirect_to', redirectTo);
  return { recoverUrl: recoverUrl.toString(), apiKey, redirectTo };
}

export function isRecoveryDeliveryConfigured(env = process.env, channel) {
  const normChannel = String(channel || '').trim().toLowerCase();
  if (normChannel === 'email') {
    return supabaseRecoveryConfig(env) !== null
      || recoveryDeliveryConfig(env) !== null;
  }
  if (normChannel === 'sms' || normChannel === 'phone') {
    return recoveryDeliveryConfig(env) !== null;
  }
  return supabaseRecoveryConfig(env) !== null
    || recoveryDeliveryConfig(env) !== null;
}

async function drain(response) {
  try { await response?.body?.cancel?.(); } catch { /* ignore */ }
}

/** Supabase Auth resetPasswordForEmail. Returns true only on a 2xx. */
async function requestSupabasePasswordReset({ config, email, fetchImpl, logger }) {
  try {
    const response = await fetchImpl(config.recoverUrl, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        apikey: config.apiKey,
        authorization: `Bearer ${config.apiKey}`,
        'content-type': 'application/json',
        'x-client-info': 'halla-server-recovery/1.0',
      },
      body: JSON.stringify({ email }),
    });
    await drain(response);
    if (!response?.ok) throw new Error('supabase recovery rejected');
    return true;
  } catch {
    // Never log the email, key, or provider response body.
    logger?.error?.('supabase password recovery request failed');
    return false;
  }
}

/**
 * Optional webhook path. Issues a local code only for a locally known
 * target and delivers it only via the webhook. The outcome is internal:
 * callers always answer generically so unknown targets, cooldowns and
 * delivery failures are indistinguishable from success. An undelivered
 * code is invalidated so it can never complete recovery.
 */
async function requestWebhookRecoveryCode({
  db, config, channel, normalizedTarget, fetchImpl, logger,
}) {
  const provider = channel === 'sms' ? 'phone' : channel;
  let userId = null;
  try {
    userId = resolveCanonicalUserId(db, {
      provider,
      identifier: normalizedTarget,
      requireVerifiedPhone: false,
    });
  } catch {
    logger?.error?.('recovery target lookup failed');
    return false;
  }
  if (!userId) return false;

  let issued;
  try {
    issued = issueVerificationCode(db, {
      userId,
      channel,
      target: normalizedTarget,
      purpose: 'recovery',
    });
  } catch (err) {
    if (err?.code !== 'RESEND_COOLDOWN_ACTIVE') {
      logger?.error?.('recovery code issue failed');
    }
    return false;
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
    await drain(response);
    if (!response?.ok) throw new Error('delivery rejected');
    return true;
  } catch {
    try { invalidateVerificationCode(db, issued.id); } catch { /* ignore */ }
    logger?.error?.('recovery code delivery failed');
    return false;
  }
}

/**
 * Handle a password-recovery request without leaking whether the account
 * exists. See the module header for the delivery paths and response rules.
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

  const supabase = normChannel === 'email' ? supabaseRecoveryConfig(env) : null;
  const webhook = recoveryDeliveryConfig(env);
  if (!supabase && !webhook) return unavailable();

  const normalizedTarget = normChannel === 'email'
    ? normalizeEmail(target)
    : normalizePhoneE164(target);
  if (!normalizedTarget) return genericAccepted();

  if (supabase) {
    const sent = await requestSupabasePasswordReset({
      config: supabase, email: normalizedTarget, fetchImpl, logger,
    });
    if (sent) return genericAccepted();
    if (!webhook) return unavailable();
    // Optional fallback: local code via webhook. The answer stays generic
    // either way, so a known account rescued by the fallback looks exactly
    // like an unknown address for which nothing was sent.
    await requestWebhookRecoveryCode({
      db, config: webhook, channel: normChannel, normalizedTarget, fetchImpl, logger,
    });
    return genericAccepted();
  }

  await requestWebhookRecoveryCode({
    db, config: webhook, channel: normChannel, normalizedTarget, fetchImpl, logger,
  });
  return genericAccepted();
}

// Clearer name for the combined Supabase-first flow; the original export
// remains for existing callers.
export const requestPasswordRecovery = requestRecoveryCode;
