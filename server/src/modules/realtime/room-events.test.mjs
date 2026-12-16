import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { RoomEventHub } from './room-events.mjs';

test('room event hub replays missed events and streams live ones', () => {
  const hub = new RoomEventHub({ heartbeatMs: 60_000 });
  hub.publish('r1', 'gift', { giftId: 'rose' });
  const req = new EventEmitter();
  const res = new EventEmitter();
  const chunks = [];
  res.writeHead = () => {};
  res.write = (chunk) => chunks.push(chunk);
  const cleanup = hub.subscribe('r1', req, res, { sinceId: 0 });
  hub.publish('r1', 'seats', { seats: {} });
  const text = chunks.join('');
  assert.match(text, /event: ready/);
  assert.match(text, /event: gift/);
  assert.match(text, /event: seats/);
  assert.equal(hub.clientCount('r1'), 1);
  cleanup();
  assert.equal(hub.clientCount('r1'), 0);
});
