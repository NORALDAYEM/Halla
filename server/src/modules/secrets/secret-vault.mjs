import crypto from 'node:crypto';

export const MANAGED_SECRET_KEYS = Object.freeze({
  ZEGO_APP_ID: { label: 'ZEGO App ID', hotApply: true, validate: v => /^\d{1,20}$/.test(v) },
  ZEGO_SERVER_SECRET: { label: 'ZEGO Server Secret', hotApply: true, validate: v => Buffer.byteLength(v) === 32 },
  LIVEKIT_URL: { label: 'LiveKit URL', hotApply: true, validate: v => /^wss:\/\//.test(v) },
  LIVEKIT_API_KEY: { label: 'LiveKit API Key', hotApply: true },
  LIVEKIT_API_SECRET: { label: 'LiveKit API Secret', hotApply: true },
  IDRIVE_BUCKET: { label: 'IDrive Bucket', hotApply: false },
  IDRIVE_ACCESS_KEY: { label: 'IDrive Access Key', hotApply: false },
  IDRIVE_SECRET_KEY: { label: 'IDrive Secret Key', hotApply: false },
  FCM_SERVICE_ACCOUNT_JSON: { label: 'FCM Service Account JSON', hotApply: false, validate: v => { try { return Boolean(JSON.parse(v).private_key); } catch { return false; } } },
});

export function parseMasterKey(raw = process.env.HALAA_SECRETS_MASTER_KEY || '') {
  const value = String(raw).trim();
  if (!value) return null;
  const bytes = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, 'hex') : Buffer.from(value, 'base64');
  return bytes.length === 32 ? bytes : null;
}

function fail(message, statusCode = 400, code = 'SECRET_INVALID') {
  throw Object.assign(new Error(message), { statusCode, code });
}

export class SecretVault {
  constructor({ storage, masterKey = parseMasterKey(), env = process.env, onChange = null } = {}) {
    this.storage = storage;
    this.masterKey = masterKey;
    this.env = env;
    this.onChange = onChange;
  }
  get configured() { return Boolean(this.masterKey && this.storage); }
  _records() { return this.storage?.load?.() || {}; }
  _save(records) { this.storage.save(records); }
  _assertKey(key) { if (!MANAGED_SECRET_KEYS[key]) fail('مفتاح إعداد غير مسموح', 400, 'SECRET_KEY_NOT_ALLOWED'); }
  _encrypt(key, value) {
    if (!this.configured) fail('HALAA_SECRETS_MASTER_KEY غير مهيأ على الخادم', 503, 'SECRETS_MASTER_KEY_REQUIRED');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.masterKey, iv);
    cipher.setAAD(Buffer.from(`halaa-secret:${key}`));
    const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return { v: 1, alg: 'aes-256-gcm', iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: ciphertext.toString('base64') };
  }
  _decrypt(key, record) {
    if (!this.masterKey || !record?.data) return null;
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.masterKey, Buffer.from(record.iv, 'base64'));
      decipher.setAAD(Buffer.from(`halaa-secret:${key}`));
      decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(record.data, 'base64')), decipher.final()]).toString('utf8');
    } catch { return null; }
  }
  get(key) {
    this._assertKey(key);
    return this._decrypt(key, this._records()[key]) ?? (this.env[key] || null);
  }
  list() {
    const records = this._records();
    return Object.entries(MANAGED_SECRET_KEYS).map(([key, meta]) => ({
      key, label: meta.label, hotApply: meta.hotApply, restartRequired: !meta.hotApply,
      configured: Boolean(records[key] || this.env[key]),
      source: records[key] ? 'vault' : (this.env[key] ? 'environment' : 'missing'),
      updatedAt: records[key]?.updatedAt || null,
      updatedBy: records[key]?.updatedBy || null,
      version: records[key]?.version || 0,
    }));
  }
  set(key, value, actorId) {
    this._assertKey(key);
    const clean = typeof value === 'string' ? value.trim() : '';
    if (!clean || clean.length > 16384) fail('قيمة السر غير صالحة');
    if (MANAGED_SECRET_KEYS[key].validate && !MANAGED_SECRET_KEYS[key].validate(clean)) fail(`قيمة ${key} غير صالحة`);
    const records = this._records();
    const version = Number(records[key]?.version || 0) + 1;
    records[key] = { ...this._encrypt(key, clean), version, updatedAt: new Date().toISOString(), updatedBy: actorId };
    this._save(records);
    this.onChange?.(key, clean);
    return this.list().find(item => item.key === key);
  }
  delete(key) {
    this._assertKey(key);
    const records = this._records();
    const existed = Boolean(records[key]);
    delete records[key];
    this._save(records);
    this.onChange?.(key, this.env[key] || null);
    return { ...this.list().find(item => item.key === key), deleted: existed };
  }
}
