import crypto from 'node:crypto';

const b64url = (value) => Buffer.from(value).toString('base64url');

export function trustedProxyHops(env = process.env) {
  const hops = Number(env.HALAA_TRUSTED_PROXY_HOPS || 0);
  return Number.isInteger(hops) && hops >= 0 && hops <= 5 ? hops : 0;
}

/**
 * Resolve the client IP without trusting forwarding headers by default.
 * Set HALAA_TRUSTED_PROXY_HOPS=1 only when exactly one known reverse proxy
 * (for example Render) sits in front of this process and overwrites/appends
 * X-Forwarded-For. With N trusted hops, the client is N entries from the end
 * of the forwarded chain after appending the socket address.
 */
export function clientIp(req, { env = process.env, hops = trustedProxyHops(env) } = {}) {
  const socketIp = String(req?.socket?.remoteAddress || '').trim();
  if (!hops) return socketIp;
  const forwarded = String(req?.headers?.['x-forwarded-for'] || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const chain = [...forwarded, socketIp].filter(Boolean);
  return chain[Math.max(0, chain.length - 1 - hops)] || socketIp;
}

export class RateLimiter {
  constructor({ limit, windowMs = 60_000, maxKeys = 20_000, now = () => Date.now() } = {}) {
    if (!Number.isInteger(limit) || limit < 1) throw new TypeError('limit must be a positive integer');
    this.limit = limit;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
    this.now = now;
    this.buckets = new Map();
  }

  check(key) {
    const now = this.now();
    const bucketKey = String(key || 'unknown').slice(0, 256);
    let bucket = this.buckets.get(bucketKey);
    if (!bucket || now - bucket.startedAt >= this.windowMs) {
      bucket = { startedAt: now, count: 0 };
      this.buckets.set(bucketKey, bucket);
      if (this.buckets.size > this.maxKeys) this.prune(now);
    }
    bucket.count += 1;
    const allowed = bucket.count <= this.limit;
    return {
      allowed,
      limit: this.limit,
      remaining: Math.max(0, this.limit - bucket.count),
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((bucket.startedAt + this.windowMs - now) / 1000)),
    };
  }

  prune(now = this.now()) {
    for (const [key, bucket] of this.buckets) {
      if (now - bucket.startedAt >= this.windowMs) this.buckets.delete(key);
    }
    while (this.buckets.size > this.maxKeys) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
    }
  }
}

export function rateLimitError(result, message = 'طلبات كثيرة. حاول مرة أخرى بعد قليل.') {
  return Object.assign(new Error(message), {
    status: 429,
    statusCode: 429,
    code: 'RATE_LIMITED',
    retryAfterSeconds: result?.retryAfterSeconds || 60,
  });
}

export function timingSafeStringEqual(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string' || !expected) return false;
  const actualHash = crypto.createHash('sha256').update(actual).digest();
  const expectedHash = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(actualHash, expectedHash);
}

export function createGuestSession({ secret, ttlSeconds = 2 * 60 * 60, now = () => Date.now() } = {}) {
  if (!secret || String(secret).length < 32) throw new TypeError('guest session secret must be at least 32 characters');
  const issuedAt = Math.floor(now() / 1000);
  const payload = {
    sub: `guest_${crypto.randomBytes(16).toString('hex')}`,
    iat: issuedAt,
    exp: issuedAt + ttlSeconds,
    typ: 'halaa_guest',
  };
  const encoded = b64url(JSON.stringify(payload));
  const signature = crypto.createHmac('sha256', String(secret)).update(`v1.${encoded}`).digest('base64url');
  return { guestId: payload.sub, guestToken: `v1.${encoded}.${signature}`, expiresIn: ttlSeconds };
}

export function verifyGuestSession(token, { secret, now = () => Date.now() } = {}) {
  if (!secret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const expected = crypto.createHmac('sha256', String(secret)).update(`v1.${parts[1]}`).digest();
  let actual;
  try {
    actual = Buffer.from(parts[2], 'base64url');
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const nowSeconds = Math.floor(now() / 1000);
  if (payload?.typ !== 'halaa_guest'
    || typeof payload.sub !== 'string'
    || !/^guest_[a-f0-9]{32}$/.test(payload.sub)
    || !Number.isInteger(payload.exp)
    || payload.exp <= nowSeconds
    || !Number.isInteger(payload.iat)
    || payload.iat > nowSeconds + 60) return null;
  return { id: payload.sub, isGuest: true, user_metadata: { nickname: 'Guest' } };
}

const MEDIA_TYPES = [
  { mime: 'image/png', ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/gif', ext: 'gif', test: (b) => b.subarray(0, 6).toString('ascii') === 'GIF87a' || b.subarray(0, 6).toString('ascii') === 'GIF89a' },
  { mime: 'image/webp', ext: 'webp', test: (b) => b.length > 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP' },
  { mime: 'audio/mpeg', ext: 'mp3', test: (b) => b.subarray(0, 3).toString('ascii') === 'ID3' || (b.length > 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
  { mime: 'audio/ogg', ext: 'ogg', test: (b) => b.subarray(0, 4).toString('ascii') === 'OggS' },
  { mime: 'audio/wav', ext: 'wav', test: (b) => b.length > 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WAVE' },
  { mime: 'video/mp4', ext: 'mp4', test: (b) => b.length > 12 && b.subarray(4, 8).toString('ascii') === 'ftyp' },
  { mime: 'video/webm', ext: 'webm', test: (b) => b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 },
  { mime: 'application/pdf', ext: 'pdf', test: (b) => b.subarray(0, 5).toString('ascii') === '%PDF-' },
];

export function detectMediaType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;
  return MEDIA_TYPES.find((type) => type.test(buffer)) || null;
}

export function hashRoomPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyRoomPassword(password, stored) {
  if (typeof stored !== 'string' || !stored) return false;
  if (stored.startsWith('scrypt$')) {
    const [, salt, expectedHex] = stored.split('$');
    if (!salt || !/^[a-f0-9]{128}$/i.test(expectedHex || '')) return false;
    const derived = crypto.scryptSync(String(password), salt, 64);
    return crypto.timingSafeEqual(derived, Buffer.from(expectedHex, 'hex'));
  }
  // Legacy SHA-256 room passwords: verify once so callers can migrate on success.
  const legacy = crypto.createHash('sha256').update(String(password)).digest('hex');
  return timingSafeStringEqual(legacy, stored);
}

export function isLegacyRoomPasswordHash(stored) {
  return typeof stored === 'string' && /^[a-f0-9]{64}$/i.test(stored);
}
