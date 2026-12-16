import fs from 'node:fs';

export const DEFAULT_FCM_SERVICE_ACCOUNT_FILE = '/etc/secrets/fcm-service-account.json';

function parseServiceAccount(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const required = ['project_id', 'client_email', 'private_key'];
    if (!required.every((key) => typeof parsed[key] === 'string' && parsed[key].trim())) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Load the Firebase service account without ever logging its contents.
 *
 * Precedence:
 * 1. FCM_SERVICE_ACCOUNT_JSON (existing inline secret-store configuration)
 * 2. FCM_SERVICE_ACCOUNT_FILE, when set
 * 3. /etc/secrets/fcm-service-account.json (Render Secret Files default),
 *    when that file exists
 *
 * Missing or invalid sources return null so push stays safely unconfigured
 * instead of preventing the rest of the server from starting.
 */
export function loadFcmServiceAccount({ env = process.env, readFileSync = fs.readFileSync } = {}) {
  const inline = parseServiceAccount(env.FCM_SERVICE_ACCOUNT_JSON);
  if (inline) return inline;

  const configuredPath = typeof env.FCM_SERVICE_ACCOUNT_FILE === 'string'
    ? env.FCM_SERVICE_ACCOUNT_FILE.trim()
    : '';
  const filePath = configuredPath || DEFAULT_FCM_SERVICE_ACCOUNT_FILE;

  try {
    return parseServiceAccount(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}
