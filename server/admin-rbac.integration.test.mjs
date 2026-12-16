import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('admin user APIs and RBAC endpoints enforce authorization and persist grants', async (t) => {
  const auth = createServer((req, res) => {
    const id = req.headers.authorization?.slice(7);
    if (!['root', 'delegator', 'member'].includes(id)) {
      res.writeHead(401);
      return res.end();
    }
    res.setHeader('content-type', 'application/json');
    const isAdmin = id === 'root' || id === 'delegator';
    const appMetadata = { halaa_admin: isAdmin };
    if (id === 'root') appMetadata.halaa_super_admin = true;
    if (id === 'delegator') appMetadata.halaa_admin_role = 'limited_actor';
    res.end(JSON.stringify({
      id,
      email: `${id}@example.test`,
      phone: `+96650000000${id.length}`,
      email_confirmed_at: 'verified',
      app_metadata: appMetadata,
      user_metadata: { nickname: id },
    }));
  }).listen(0, '127.0.0.1');
  await once(auth, 'listening');
  t.after(() => auth.close());

  const portServer = createServer();
  portServer.listen(0, '127.0.0.1');
  await once(portServer, 'listening');
  const port = portServer.address().port;
  await new Promise((resolve, reject) => portServer.close((error) => error ? reject(error) : resolve()));

  const base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, ['app.mjs'], {
    env: {
      ...process.env,
      PORT: String(port),
      HALAA_DB: ':memory:',
      SUPABASE_URL: `http://127.0.0.1:${auth.address().port}`,
      SUPABASE_PUBLISHABLE_KEY: 'test',
      ZEGO_SERVER_SECRET: '0123456789abcdef0123456789abcdef',
      LIVEKIT_URL: 'wss://localhost',
      LIVEKIT_API_KEY: 'test',
      LIVEKIT_API_SECRET: 'test-secret-used-only-for-unit-tests',
    },
  });
  t.after(() => proc.kill());
  let logs = '';
  proc.stderr.on('data', (chunk) => { logs += chunk; });
  for (let i = 0; i < 60; i += 1) {
    if (proc.exitCode !== null) assert.fail(logs);
    try {
      await fetch(`${base}/health`);
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  const request = (path, { token, method = 'GET', data, headers = {} } = {}) => fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(data !== undefined ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });

  assert.equal((await request('/api/users')).status, 403);
  assert.equal((await request('/api/users', { headers: { 'x-admin-id': 'root' } })).status, 403);
  assert.equal((await request('/admin/rbac/catalog')).status, 403);
  assert.equal((await request('/api/users', { token: 'member' })).status, 403);
  assert.equal((await request('/api/users/member', { token: 'member' })).status, 403);

  const sync = await request('/api/users', {
    token: 'member',
    method: 'POST',
    data: {
      id: 'member',
      username: 'member',
      role: 'super_admin',
      status: 'banned',
      level: 10,
      xp: 999999,
      last_ip: '203.0.113.88',
      action: 'admin-create',
    },
  });
  assert.equal(sync.status, 200);
  const syncedProfile = await sync.json();
  assert.equal(syncedProfile.role, 'user');
  assert.equal(syncedProfile.status, 'active');
  assert.equal(syncedProfile.level, 1);
  assert.equal(syncedProfile.xp, 0);
  assert.notEqual(syncedProfile.last_ip, '203.0.113.88');
  assert.equal((await request('/api/users', { token: 'member', method: 'POST', data: { id: 'root' } })).status, 403);

  assert.equal((await request('/wallet/balance?user_id=member')).status, 401);
  const memberRoom = await request('/rooms/private', {
    token: 'member', method: 'POST', data: { name: 'My room', description: 'Room description', maxMembers: 30, owner_user_id: 'root' },
  });
  assert.equal(memberRoom.status, 201);
  const memberRoomBody = await memberRoom.json();
  assert.equal(memberRoomBody.owner_user_id, 'member');
  assert.equal(memberRoomBody.description, 'Room description');
  assert.equal(memberRoomBody.max_members, 30);
  assert.equal((await request('/rooms/private', { token: 'member', method: 'POST', data: { name: 'Second room' } })).status, 409);
  // Owner can enter own room, take host seat, then token can publish.
  const ownToken = await (await request('/api/zego-token', { token: 'member', method: 'POST', data: { room: memberRoomBody.room_id } })).json();
  assert.equal(ownToken.role, 'owner'); assert.equal(ownToken.canPublish, true);
  assert.equal((await request('/api/seat', { token: 'member', method: 'POST', data: { room: memberRoomBody.room_id, action: 'take', index: 0 } })).status, 200);
  // Registered member can take a normal seat in a public room and publish.
  assert.equal((await request('/api/seat', { token: 'member', method: 'POST', data: { room: 'r1', action: 'take', index: 1 } })).status, 200);
  const speakerToken = await (await request('/api/zego-token', { token: 'member', method: 'POST', data: { room: 'r1' } })).json();
  assert.equal(speakerToken.role, 'speaker'); assert.equal(speakerToken.canPublish, true);
  const rootRoomResponse = await request('/rooms/private', { token: 'root', method: 'POST', data: { name: 'Root room', maxMembers: 2 } });
  assert.equal(rootRoomResponse.status, 201);
  const rootRoom = await rootRoomResponse.json();
  assert.equal((await request('/rooms/members', {
    token: 'member', method: 'POST', data: { room_id: rootRoom.room_id, user_id: 'member', role: 'moderator' },
  })).status, 403);
  assert.equal((await request('/rooms/members', {
    token: 'root', method: 'POST', data: { room_id: rootRoom.room_id, user_id: 'member', role: 'member' },
  })).status, 200);
  assert.equal((await request('/rooms/members', {
    token: 'root', method: 'POST', data: { room_id: rootRoom.room_id, user_id: 'third-user', role: 'member' },
  })).status, 409);
  const idSafeBalance = await request('/wallet/balance?user_id=root', { token: 'member' });
  assert.equal(idSafeBalance.status, 200);
  assert.equal((await idSafeBalance.json()).user_id, 'member');

  const roles = await request('/admin/rbac/roles', { token: 'root' });
  assert.equal(roles.status, 200);
  const roleMatrix = [
    { section: 'users', operation: 'view', allowed: true },
    { section: 'users', operation: 'edit', allowed: false },
  ];
  const createRole = await request('/admin/rbac/roles', {
    token: 'root', method: 'POST',
    data: { role_key: 'limited_actor', name: 'Limited Actor', permissions: roleMatrix },
  });
  assert.equal(createRole.status, 200);
  const createdPermissions = (await createRole.json()).permissions;
  assert.equal(createdPermissions.find((permission) => permission.operation === 'view').allowed, true);
  assert.equal(createdPermissions.find((permission) => permission.operation === 'edit').allowed, false);

  const invalidMatrix = await request('/admin/rbac/roles', {
    token: 'root', method: 'POST',
    data: { role_key: 'bad_payload', name: 'Bad Payload', permissions: { users: ['view'] } },
  });
  assert.equal(invalidMatrix.status, 400);

  const delegatorList = await request('/api/users', { token: 'delegator' });
  assert.equal(delegatorList.status, 200);
  assert.equal((await request('/api/users/member', { token: 'delegator', method: 'PATCH', data: { status: 'banned' } })).status, 403);
  assert.equal((await request('/api/users/member/permissions', {
    token: 'delegator', method: 'POST', data: { permissionCode: 'user.manage_roles', granted: true },
  })).status, 403);
  assert.equal((await request('/api/users/missing/permissions', {
    token: 'root', method: 'POST', data: { permissionCode: 'room.create', granted: true },
  })).status, 404);
  assert.equal((await request('/api/users/member/permissions', {
    token: 'root', method: 'POST', data: { permissionCode: 'unknown.permission', granted: true },
  })).status, 400);
  assert.equal((await request('/api/users', { token: 'delegator', method: 'POST', data: { username: 'blocked-create' } })).status, 403);
  assert.equal((await request('/admin/rbac/scopes', {
    token: 'delegator', method: 'POST', data: { admin_id: 'delegator', role_key: 'limited_actor', scope_type: 'global' },
  })).status, 403);
  assert.equal((await request('/admin/rbac/roles', {
    token: 'delegator', method: 'POST', data: { role_key: 'escalation', name: 'Escalation', permissions: [{ section: 'dashboard', operation: 'edit', allowed: true }] },
  })).status, 403);

  const permissionGrant = await request('/api/users/member/permissions', {
    token: 'root', method: 'POST',
    data: { permissionCode: 'user.manage_roles', granted: true, grantedBy: 'forged-actor' },
  });
  const permissionGrantBody = await permissionGrant.json();
  assert.equal(permissionGrant.status, 200, `${JSON.stringify(permissionGrantBody)}\n${logs}`);
  const customGrant = permissionGrantBody.profile.custom_permissions.find((permission) => permission.code === 'user.manage_roles');
  assert.equal(customGrant.granted_by, 'root');
  const permissionRevoke = await request('/api/users/member/permissions', {
    token: 'root', method: 'POST', data: { permissionCode: 'user.manage_roles', granted: false },
  });
  assert.equal(permissionRevoke.status, 200);
  assert.equal((await permissionRevoke.json()).profile.permissions.some((permission) => permission.code === 'user.manage_roles'), false);

  const rootCredit = await request('/wallet/admin-adjustment', {
    token: 'root', method: 'POST', data: { user_id: 'root', amount: 50, reason: 'integration test', idempotency_key: 'root_credit_test' },
  });
  assert.equal(rootCredit.status, 200);
  const forgedTransfer = await request('/wallet/transfer', {
    token: 'member', method: 'POST',
    data: { from_user_id: 'root', to_user_id: 'victim', amount: 20, idempotency_key: 'forged_transfer_test' },
  });
  assert.equal(forgedTransfer.status, 409);
  const rootBalance = await request('/wallet/balance', { token: 'root' });
  assert.equal((await rootBalance.json()).gold_balance, 50);

  const flagUpdate = await request('/admin/feature-flags', {
    token: 'root', method: 'POST', data: { flagKey: 'gifts', enabled: false, reason: 'RBAC integration test' },
  });
  assert.equal(flagUpdate.status, 200);
  assert.equal((await flagUpdate.json()).enabled, false);

  const roomUpdate = await request('/api/rooms/config', {
    token: 'root', method: 'POST', data: { maxMics: 12, level: 3 },
  });
  assert.equal(roomUpdate.status, 200);
  const roomConfig = await roomUpdate.json();
  assert.equal(roomConfig.micCount, 12);
  assert.equal(roomConfig.maxMics, 12);
  assert.equal(roomConfig.roomLevel, 3);
  assert.equal(roomConfig.level, 3);
});
