import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSeatTake, evaluateVoiceRoomAccess } from './voice-access.mjs';

test('voice access enforces bans, password, private and guest entry', () => {
  const now = Date.parse('2026-12-16T12:00:00Z');
  assert.equal(evaluateVoiceRoomAccess({ room: { bannedUsers: { u1: { until: '2026-12-16T13:00:00Z' } } }, userId: 'u1', now }).code, 'ROOM_BANNED');
  assert.equal(evaluateVoiceRoomAccess({ room: { bannedUsers: { u1: { until: '2026-12-16T11:00:00Z' } } }, userId: 'u1', now }).allowed, true);
  assert.equal(evaluateVoiceRoomAccess({ room: { accessMode: 'password', passwordHash: 'hash' }, userId: 'u1' }).code, 'ROOM_PASSWORD_REQUIRED');
  assert.equal(evaluateVoiceRoomAccess({ room: { accessMode: 'password', passwordHash: 'hash' }, userId: 'u1', roomPassword: 'ok', verifyPassword: (p, h) => p === 'ok' && h === 'hash' }).allowed, true);
  assert.equal(evaluateVoiceRoomAccess({ room: { accessMode: 'private' }, userId: 'g1', isGuest: true }).code, 'ROOM_PRIVATE');
  assert.equal(evaluateVoiceRoomAccess({ room: {}, userId: 'g1', isGuest: true, allowGuestEntry: false }).code, 'GUEST_ENTRY_DISABLED');
});

test('publish privilege is granted up front and respects mic mute', () => {
  assert.equal(evaluateVoiceRoomAccess({ room: {}, userId: 'u1' }).canPublish, true);
  assert.equal(evaluateVoiceRoomAccess({ room: {}, userId: 'g1', isGuest: true }).canPublish, false);
  assert.equal(evaluateVoiceRoomAccess({ room: {}, userId: 'g1', isGuest: true, allowGuestMic: true }).canPublish, true);
  assert.equal(evaluateVoiceRoomAccess({ room: {}, userId: 'g1', isGuest: true, allowGuestMic: true, seated: true }).canPublish, true);
  const muted = evaluateVoiceRoomAccess({ room: { mutedMicUsers: ['u1'] }, userId: 'u1', seated: true });
  assert.equal(muted.canPublish, false);
  assert.equal(evaluateSeatTake({ room: { mutedMicUsers: ['u1'] }, userId: 'u1', index: 1, access: muted }).code, 'MIC_MUTED');
});

test('seat policy enforces locked seats and approval', () => {
  const access = evaluateVoiceRoomAccess({ room: {}, userId: 'u1' });
  assert.equal(evaluateSeatTake({ room: { lockedSeats: [2] }, userId: 'u1', index: 2, access }).code, 'SEAT_LOCKED');
  assert.equal(evaluateSeatTake({ room: { requireSeatApproval: true }, userId: 'u1', index: 1, access }).code, 'SEAT_APPROVAL_REQUIRED');
  assert.equal(evaluateSeatTake({ room: { requireSeatApproval: true, requests: [{ userId: 'u1', type: 'mic', status: 'accepted', seatIndex: 1 }] }, userId: 'u1', index: 1, access }).allowed, true);
});
