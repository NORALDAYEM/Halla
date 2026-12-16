import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RateLimiter,
  clientIp,
  createGuestSession,
  detectMediaType,
  hashRoomPassword,
  timingSafeStringEqual,
  verifyGuestSession,
  verifyRoomPassword,
} from './http-security.mjs';

const req = (headers = {}, remoteAddress = '203.0.113.10') => ({ headers, socket: { remoteAddress } });

test('clientIp ignores forwarding headers unless trusted hops are configured', () => {
  const request = req({ 'x-forwarded-for': '198.51.100.7, 10.0.0.2' });
  assert.equal(clientIp(request, { hops: 0 }), '203.0.113.10');
  assert.equal(clientIp(request, { hops: 1 }), '10.0.0.2');
  assert.equal(clientIp(request, { hops: 2 }), '198.51.100.7');
});

test('RateLimiter is scoped by key and reports retry delay', () => {
  let now = 1_000;
  const limiter = new RateLimiter({ limit: 2, windowMs: 60_000, now: () => now });
  assert.equal(limiter.check('a').allowed, true);
  assert.equal(limiter.check('a').allowed, true);
  const blocked = limiter.check('a');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 60);
  assert.equal(limiter.check('b').allowed, true);
  now += 60_000;
  assert.equal(limiter.check('a').allowed, true);
});

test('guest sessions are server-issued, signed and expiring', () => {
  const secret = 'test-guest-secret-with-at-least-32-chars';
  const session = createGuestSession({ secret, ttlSeconds: 60, now: () => 1_700_000_000_000 });
  assert.match(session.guestId, /^guest_[a-f0-9]{32}$/);
  assert.equal(verifyGuestSession(session.guestToken, { secret, now: () => 1_700_000_030_000 }).id, session.guestId);
  assert.equal(verifyGuestSession(`${session.guestToken}x`, { secret, now: () => 1_700_000_030_000 }), null);
  assert.equal(verifyGuestSession(session.guestToken, { secret, now: () => 1_700_000_061_000 }), null);
});

test('media detection trusts magic bytes, not a claimed content type', () => {
  assert.equal(detectMediaType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])).mime, 'image/png');
  assert.equal(detectMediaType(Buffer.from('<html><script>alert(1)</script>')), null);
  assert.equal(detectMediaType(Buffer.from('<svg onload=alert(1)>')), null);
});

test('room passwords use salted scrypt and legacy hashes still verify for migration', async () => {
  const stored = hashRoomPassword('room-pass');
  assert.match(stored, /^scrypt\$/);
  assert.equal(verifyRoomPassword('room-pass', stored), true);
  assert.equal(verifyRoomPassword('wrong', stored), false);
  const crypto = await import('node:crypto');
  const legacy = crypto.createHash('sha256').update('room-pass').digest('hex');
  assert.equal(verifyRoomPassword('room-pass', legacy), true);
});

test('timingSafeStringEqual rejects empty expected secrets', () => {
  assert.equal(timingSafeStringEqual('secret', 'secret'), true);
  assert.equal(timingSafeStringEqual('secret', 'other'), false);
  assert.equal(timingSafeStringEqual('', ''), false);
});
