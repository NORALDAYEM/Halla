import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import { HalaaRobotService, InMemoryRoomGateway, ROBOT_STATES } from './robot.service.mjs';
import { createRobotRouter, ROBOT_PERMISSIONS } from './robot.router.mjs';

function makeClock(utcIso) {
  let current = Date.parse(utcIso);
  const fn = () => current;
  fn.set = (iso) => {
    current = Date.parse(iso);
  };
  return fn;
}

async function invokeRouter(router, { method = 'GET', path = '/', headers = {}, body = null }) {
  const payload = body !== null ? JSON.stringify(body) : '';
  const req = Readable.from(payload ? [payload] : []);
  req.method = method;
  req.url = path;
  req.headers = headers;

  let statusCode = 200;
  let responseHeaders = {};
  let rawBody = '';

  const res = {
    writeHead(code, hdrs = {}) {
      statusCode = code;
      responseHeaders = hdrs;
    },
    end(chunk = '') {
      rawBody += String(chunk);
    },
  };

  const handled = await router.handleRequest(req, res, new URL(path, 'http://localhost'));
  return {
    handled,
    status: statusCode,
    headers: responseHeaders,
    json: rawBody ? JSON.parse(rawBody) : null,
  };
}

test('Scenario 1: Enters empty rooms automatically and takes mics outside peak hours', async () => {
  const clock = makeClock('2026-12-01T09:00:00Z');
  const gateway = new InMemoryRoomGateway();
  gateway.createRoom({ id: 'room-empty', name: 'غرفة فارغة', totalMics: 5, maxCapacity: 20 });

  const service = new HalaaRobotService({ roomGateway: gateway, clock });
  await service.createBot({ id: 'bot-1', displayName: 'سارة', priority: 10 });
  await service.createBot({ id: 'bot-2', displayName: 'فيصل', priority: 20 });

  const tickRes = await service.tick();
  assert.equal(tickRes.isPeak, false);
  assert.equal(tickRes.seededCount, 2);

  const snap = await gateway.getRoomSnapshot('room-empty');
  assert.equal(snap.botCount, 2);
  assert.equal(snap.occupiedMics, 2);
  assert.equal(service.getBot('bot-1').state, ROBOT_STATES.ON_MIC);
});

test('Scenario 2: Smart Mic-Yield steps down immediately when real user enters full-mic room', async () => {
  const clock = makeClock('2026-12-01T09:00:00Z');
  const gateway = new InMemoryRoomGateway();
  gateway.createRoom({ id: 'room-full', name: 'غرفة مايكاتها ممتلئة', totalMics: 2, maxCapacity: 20 });

  const service = new HalaaRobotService({ roomGateway: gateway, clock });
  await service.createBot({ id: 'bot-low', displayName: 'خالد', priority: 10 });
  await service.createBot({ id: 'bot-high', displayName: 'نورة', priority: 40 });

  await service.tick();
  let snap = await gateway.getRoomSnapshot('room-full');
  assert.equal(snap.freeMics, 0);

  gateway.addRealUser('room-full', 'real-u1', false);
  const res = await service.onRealUserJoinedRoom({
    roomId: 'room-full',
    userId: 'real-u1',
    userName: 'نور',
  });

  assert.equal(res.action, 'YIELDED_MIC');
  assert.deepEqual(res.yieldedBots, ['bot-low']);
  snap = await gateway.getRoomSnapshot('room-full');
  assert.equal(snap.freeMics, 1);
  assert.equal(service.getBot('bot-low').state, ROBOT_STATES.IN_ROOM_LISTENER);
  assert.equal(snap.messageCount, 1);
});

test('Scenario 3: Bots evacuate rooms automatically during configured peak hours', async () => {
  const clock = makeClock('2026-12-01T09:00:00Z');
  const gateway = new InMemoryRoomGateway();
  gateway.createRoom({ id: 'room-1', name: 'ديوانية هلا', totalMics: 5, maxCapacity: 20 });

  const service = new HalaaRobotService({ roomGateway: gateway, clock });
  await service.createBot({ id: 'bot-1', displayName: 'فهد', priority: 10 });
  await service.createBot({ id: 'bot-2', displayName: 'منى', priority: 20 });

  await service.tick();
  assert.equal((await gateway.getRoomSnapshot('room-1')).botCount, 2);

  clock.set('2026-12-01T18:00:00Z');
  const peakRes = await service.tick();

  assert.equal(peakRes.isPeak, true);
  assert.equal(peakRes.evacuated, 2);
  const snap = await gateway.getRoomSnapshot('room-1');
  assert.equal(snap.botCount, 0);
  assert.equal(snap.occupiedMics, 0);
});

test('Scenario 4: All bots exit completely when room becomes crowded and do not re-enter during cooldown', async () => {
  const clock = makeClock('2026-12-01T09:00:00Z');
  const gateway = new InMemoryRoomGateway();
  gateway.createRoom({ id: 'room-crowd', name: 'غرفة مزدحمة', totalMics: 5, maxCapacity: 20 });

  const service = new HalaaRobotService({
    roomGateway: gateway,
    clock,
    initialPolicy: { crowd: { crowdExitRealUsers: 5, roomEvacuationCooldownMs: 300_000 } },
  });
  await service.createBot({ id: 'bot-1', displayName: 'سعد', priority: 10 });
  await service.createBot({ id: 'bot-2', displayName: 'لينا', priority: 20 });

  await service.tick();
  assert.equal((await gateway.getRoomSnapshot('room-crowd')).botCount, 2);

  for (let i = 1; i <= 5; i++) {
    gateway.addRealUser('room-crowd', `real-${i}`, false);
  }
  const joinRes = await service.onRealUserJoinedRoom({
    roomId: 'room-crowd',
    userId: 'real-5',
    userName: 'زائر 5',
  });

  assert.equal(joinRes.action, 'EVACUATED_ROOM');
  assert.equal(joinRes.evacuated, 2);
  const snap = await gateway.getRoomSnapshot('room-crowd');
  assert.equal(snap.botCount, 0);
  assert.equal(snap.occupiedMics, 0);

  const nextTick = await service.tick();
  assert.equal(nextTick.seededCount, 0);
});

test('Scenario 5: Precise manual control manages join, mic, messages, and exit accurately', async () => {
  const clock = makeClock('2026-12-01T09:00:00Z');
  const gateway = new InMemoryRoomGateway();
  gateway.createRoom({ id: 'room-vip', name: 'غرفة VIP', totalMics: 5, maxCapacity: 20 });

  const service = new HalaaRobotService({ roomGateway: gateway, clock });
  await service.createBot({ id: 'bot-vip', displayName: 'المضيف', priority: 50 });

  await service.executeBotAction('bot-vip', { action: 'join_room', roomId: 'room-vip' }, 'admin-1');
  assert.equal(service.getBot('bot-vip').currentRoomId, 'room-vip');

  await service.executeBotAction('bot-vip', { action: 'mic_up', seatIndex: 2 }, 'admin-1');
  assert.equal(service.getBot('bot-vip').currentMicIndex, 2);

  await service.executeBotAction('bot-vip', { action: 'send_message', text: 'أهلاً بكم في غرفة VIP' }, 'admin-1');
  assert.equal((await gateway.getRoomSnapshot('room-vip')).messageCount, 1);

  await service.executeBotAction('bot-vip', { action: 'mic_down' }, 'admin-1');
  assert.equal(service.getBot('bot-vip').state, ROBOT_STATES.IN_ROOM_LISTENER);

  await service.executeBotAction('bot-vip', { action: 'leave_room' }, 'admin-1');
  assert.equal(service.getBot('bot-vip').state, ROBOT_STATES.IDLE);
  assert.equal((await gateway.getRoomSnapshot('room-vip')).botCount, 0);
});

test('Scenario 6: Admin Router enforces RBAC/ABAC (Deny By Default & Explicit DENY) on all routes', async () => {
  const clock = makeClock('2026-12-01T09:00:00Z');
  const gateway = new InMemoryRoomGateway();
  gateway.createRoom({ id: 'room-api', name: 'غرفة API', totalMics: 5, maxCapacity: 20 });
  const service = new HalaaRobotService({ roomGateway: gateway, clock });

  const ACTORS = {
    owner: { id: 'owner-1', role: 'SUPER_OWNER', status: 'ACTIVE', clearanceLevel: 5 },
    operator: { id: 'op-1', role: 'ROBOT_OPERATOR', status: 'ACTIVE', clearanceLevel: 2 },
    deniedAdmin: {
      id: 'admin-denied',
      role: 'ADMIN',
      status: 'ACTIVE',
      deniedPermissions: [ROBOT_PERMISSIONS.POLICY_WRITE],
    },
    regularUser: { id: 'u-1', role: 'USER', status: 'ACTIVE' },
    suspendedAdmin: { id: 'adm-2', role: 'ADMIN', status: 'SUSPENDED' },
  };

  const router = createRobotRouter({
    robotService: service,
    authenticateAdminRequest: async (req) => {
      const key = req.headers['x-actor-key'];
      const actor = key ? ACTORS[String(key)] : null;
      return actor ? { ok: true, actor } : { ok: false };
    },
  });

  let res = await invokeRouter(router, { method: 'GET', path: '/api/v1/admin/robot/bots' });
  assert.equal(res.status, 401);

  res = await invokeRouter(router, {
    method: 'GET',
    path: '/api/v1/admin/robot/bots',
    headers: { 'x-actor-key': 'regularUser' },
  });
  assert.equal(res.status, 403);

  res = await invokeRouter(router, {
    method: 'GET',
    path: '/api/v1/admin/robot/bots',
    headers: { 'x-actor-key': 'suspendedAdmin' },
  });
  assert.equal(res.status, 403);

  res = await invokeRouter(router, {
    method: 'POST',
    path: '/api/v1/admin/robot/bots',
    headers: { 'x-actor-key': 'owner' },
    body: { id: 'bot-api-1', displayName: 'روبوت API' },
  });
  assert.equal(res.status, 201);
  assert.equal(res.json.bot.id, 'bot-api-1');

  res = await invokeRouter(router, {
    method: 'PATCH',
    path: '/api/v1/admin/robot/bots/bot-api-1',
    headers: { 'x-actor-key': 'owner' },
    body: { priority: 15 },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.bot.priority, 15);

  res = await invokeRouter(router, {
    method: 'POST',
    path: '/api/v1/admin/robot/bots/bot-api-1/action',
    headers: { 'x-actor-key': 'operator' },
    body: { action: 'join_room', roomId: 'room-api' },
  });
  assert.equal(res.status, 200);

  res = await invokeRouter(router, {
    method: 'PUT',
    path: '/api/v1/admin/robot/policy',
    headers: { 'x-actor-key': 'operator' },
    body: { enabled: false },
  });
  assert.equal(res.status, 403);

  res = await invokeRouter(router, {
    method: 'PUT',
    path: '/api/v1/admin/robot/policy',
    headers: { 'x-actor-key': 'deniedAdmin' },
    body: { enabled: false },
  });
  assert.equal(res.status, 403);

  res = await invokeRouter(router, {
    method: 'PUT',
    path: '/api/v1/admin/robot/policy',
    headers: { 'x-actor-key': 'owner' },
    body: { crowd: { crowdExitRealUsers: 6 } },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.policy.crowd.crowdExitRealUsers, 6);

  res = await invokeRouter(router, {
    method: 'GET',
    path: '/api/v1/admin/robot/telemetry',
    headers: { 'x-actor-key': 'operator' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.telemetry.totals.totalBots, 1);
});
