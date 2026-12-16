import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createCentralAdminSystem } from './central-admin-router.mjs';

test('unified bootstrap, control center publish and public realtime are connected', async () => {
  const db = new DatabaseSync(':memory:');
  const sys = createCentralAdminSystem({
    db,
    tokenSecret: 'test-only-ephemeral-secret-for-unit-tests',
    superOwnerUser: 'owner_root',
    superOwnerPass: 'StrongOwner#2026!',
    identity: async () => ({ id: 'user-1', email: 'member@example.test', user_metadata: { display_name: 'عضو' } }),
  });
  const server = http.createServer((req, res) => { sys.handleRequest(req, res); });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const guest = await (await fetch(`${base}/api/v1/app/bootstrap`)).json();
    assert.equal(guest.schemaVersion, 1);
    assert.equal(guest.session.kind, 'guest');
    assert.equal(guest.app.roomsPlatforms.join(','), 'android,ios');
    assert.ok(guest.navigation.routes.some((r) => r.id === 'rooms'));
    assert.equal(guest.realtime.stream, '/api/v1/app/events/stream');
    assert.ok(guest.controlCenter.settings['rooms.maxSeats'] >= 2);
    assert.equal(guest.theme.themeId, guest.controlCenter.theme.id);

    const member = await (await fetch(`${base}/api/v1/app/bootstrap`, { headers: { Authorization: 'Bearer member-token' } })).json();
    assert.equal(member.session.kind, 'member');
    assert.equal(member.session.userId, 'user-1');

    const denied = await fetch(`${base}/api/v1/admin/control-center`);
    assert.equal(denied.status, 401);

    const login = sys.adminAuth.login({ username: 'owner_root', password: 'StrongOwner#2026!' });
    sys.adminAuth.verifyStepUp({ adminId: 'super_owner_root', sessionId: login.sessionId, password: 'StrongOwner#2026!' });
    const headers = { Authorization: `Bearer ${login.accessToken}`, 'Content-Type': 'application/json' };
    const catalogRes = await fetch(`${base}/api/v1/admin/control-center`, { headers });
    assert.equal(catalogRes.status, 200);
    const catalog = await catalogRes.json();
    assert.ok(catalog.schema.length >= 80);

    const write = await fetch(`${base}/api/v1/admin/control-center/settings`, {
      method: 'PATCH', headers,
      body: JSON.stringify({ reason: 'unified test', patch: { 'app.name': 'هلا الموحد', 'rooms.maxSeats': 20, 'rooms.enabled': true } }),
    });
    assert.equal(write.status, 200);
    const written = await write.json();
    assert.equal(written.settings['app.name'], 'هلا الموحد');
    assert.ok(written.syncEvent.version > guest.globalVersion);

    const after = await (await fetch(`${base}/api/v1/app/bootstrap`, { headers })).json();
    assert.equal(after.session.kind, 'admin');
    assert.equal(after.app.name, 'هلا الموحد');
    assert.equal(after.config.value.settings['rooms.maxSeats'], 20);
    assert.equal(after.config.value.features.voiceRooms, true);

    const events = await (await fetch(`${base}/api/v1/app/events?sinceVersion=${guest.globalVersion}`)).json();
    assert.ok(events.events.some((e) => e.event === 'config.updated' && e.resourceId === 'control-center'));
  } finally {
    server.close();
    db.close();
  }
});
