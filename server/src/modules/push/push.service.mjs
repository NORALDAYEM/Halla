import crypto from 'node:crypto';

function pushError(message, code, statusCode = 400) {
  return Object.assign(new Error(message), { code, statusCode });
}

export class PushService {
  constructor({ db, serviceAccount = null, fetchImpl = fetch }) {
    this.db = db;
    this.fetchImpl = fetchImpl;
    this.serviceAccount = serviceAccount;
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
    this.db.exec(`CREATE TABLE IF NOT EXISTS push_devices (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_push_devices_user ON push_devices(user_id);`);
  }

  static fromEnv({ db, fetchImpl } = {}) {
    const raw = process.env.FCM_SERVICE_ACCOUNT_JSON;
    let serviceAccount = null;
    if (raw) {
      try { serviceAccount = JSON.parse(raw); } catch { serviceAccount = null; }
    }
    return new PushService({ db, serviceAccount, fetchImpl });
  }

  get configured() {
    return Boolean(this.serviceAccount?.project_id && this.serviceAccount?.client_email && this.serviceAccount?.private_key);
  }

  registerDevice({ userId, token, platform }) {
    const cleanToken = String(token || '').trim();
    const cleanPlatform = String(platform || '').trim().toLowerCase();
    if (!userId) throw pushError('User is required', 'PUSH_USER_REQUIRED', 401);
    if (cleanToken.length < 20 || cleanToken.length > 4096) throw pushError('Invalid push token', 'PUSH_TOKEN_INVALID');
    if (!['android', 'ios', 'web'].includes(cleanPlatform)) throw pushError('Invalid platform', 'PUSH_PLATFORM_INVALID');
    const now = new Date().toISOString();
    this.db.prepare(`INSERT INTO push_devices(token,user_id,platform,created_at,updated_at)
      VALUES(?,?,?,?,?) ON CONFLICT(token) DO UPDATE SET user_id=excluded.user_id,
      platform=excluded.platform, updated_at=excluded.updated_at`)
      .run(cleanToken, String(userId), cleanPlatform, now, now);
    return { registered: true, platform: cleanPlatform };
  }

  unregisterDevice({ userId, token }) {
    const result = this.db.prepare('DELETE FROM push_devices WHERE token=? AND user_id=?')
      .run(String(token || ''), String(userId || ''));
    return { removed: Number(result.changes || 0) };
  }

  devicesForUser(userId) {
    return this.db.prepare('SELECT token,platform FROM push_devices WHERE user_id=? ORDER BY updated_at DESC')
      .all(String(userId));
  }

  async _googleAccessToken() {
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt - 60_000) return this.accessToken;
    if (!this.configured) throw pushError('FCM is not configured', 'FCM_UNCONFIGURED', 503);
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claims = Buffer.from(JSON.stringify({
      iss: this.serviceAccount.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })).toString('base64url');
    const signature = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${claims}`), this.serviceAccount.private_key)
      .toString('base64url');
    const response = await this.fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${header}.${claims}.${signature}`,
      }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.access_token) throw pushError('FCM authentication failed', 'FCM_AUTH_FAILED', 503);
    this.accessToken = body.access_token;
    this.accessTokenExpiresAt = Date.now() + Number(body.expires_in || 3600) * 1000;
    return this.accessToken;
  }

  async sendToUser(userId, { title, body, data = {} } = {}) {
    const cleanTitle = String(title || '').trim().slice(0, 120);
    const cleanBody = String(body || '').trim().slice(0, 500);
    if (!cleanTitle || !cleanBody) throw pushError('Title and body are required', 'PUSH_MESSAGE_INVALID');
    const devices = this.devicesForUser(userId);
    if (!devices.length) return { sent: 0, failed: 0, removed: 0 };
    const accessToken = await this._googleAccessToken();
    const cleanData = Object.fromEntries(Object.entries(data || {})
      .slice(0, 20)
      .map(([key, value]) => [String(key).slice(0, 64), String(value).slice(0, 500)]));
    let sent = 0;
    let failed = 0;
    let removed = 0;
    for (const device of devices) {
      const response = await this.fetchImpl(
        `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.serviceAccount.project_id)}/messages:send`,
        {
          method: 'POST',
          headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
          body: JSON.stringify({ message: { token: device.token, notification: { title: cleanTitle, body: cleanBody }, data: cleanData } }),
        },
      );
      if (response.ok) { sent += 1; continue; }
      failed += 1;
      const payload = await response.json().catch(() => ({}));
      const status = payload?.error?.status || payload?.error?.details?.[0]?.errorCode;
      if (response.status === 404 || status === 'UNREGISTERED' || status === 'INVALID_ARGUMENT') {
        removed += Number(this.db.prepare('DELETE FROM push_devices WHERE token=?').run(device.token).changes || 0);
      }
    }
    return { sent, failed, removed };
  }
}
