import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { deleteAccount, deleteLocalAccount } from './account-deletion.mjs';
import { createVoiceRoomsRouter } from '../voice-rooms/voice-rooms-router.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const count = (db, sql, ...params) => db.prepare(sql).get(...params).c;

function seedDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT, email TEXT, phone TEXT, halaa_id TEXT);
    CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE push_devices(user_id TEXT, token TEXT);
    CREATE TABLE user_sessions(user_id TEXT, halaa_id TEXT);
    CREATE TABLE linked_accounts(user_id TEXT, halaa_id TEXT, provider TEXT, provider_account_id TEXT, provider_email TEXT);
    CREATE TABLE user_auth_providers(user_id TEXT, provider TEXT, provider_uid TEXT, provider_email TEXT);
    CREATE TABLE user_ip_logs(user_id TEXT, ip_address TEXT);
    CREATE TABLE user_permissions(user_id TEXT, permission_code TEXT, granted_by TEXT);
    CREATE TABLE user_restrictions(user_id TEXT, issued_by TEXT);
    CREATE TABLE room_members(room_id TEXT, user_id TEXT, halaa_id TEXT);
    CREATE TABLE room_roles(room_id TEXT, user_id TEXT, assigned_by TEXT);
    CREATE TABLE room_permissions(room_id TEXT, subject_id TEXT, updated_by TEXT);
    CREATE TABLE rooms(room_id TEXT PRIMARY KEY, owner_user_id TEXT);
    CREATE TABLE user_rooms(room_id TEXT PRIMARY KEY, owner_user_id TEXT);
    CREATE TABLE user_badges(user_id TEXT, halaa_id TEXT, granted_by TEXT, revoked_by TEXT);
    CREATE TABLE user_experience(user_id TEXT, halaa_id TEXT);
    CREATE TABLE wallets(user_id TEXT, halaa_id TEXT, gold_balance INTEGER);
    CREATE TABLE wallet_transactions(from_user_id TEXT, to_user_id TEXT, admin_actor_id TEXT, amount INTEGER, metadata_json TEXT);
    CREATE TABLE ledger_entries(account_code TEXT, direction TEXT, amount INTEGER, balance_after INTEGER);
    CREATE TABLE audit_logs(actor_id TEXT, target_id TEXT, action TEXT, before_json TEXT, after_json TEXT, ip_address TEXT);
    CREATE TABLE commerce_accounts(user_id TEXT PRIMARY KEY);
    CREATE TABLE gift_admissions(room_id TEXT, user_id TEXT);
    CREATE TABLE gift_badges(user_id TEXT, code TEXT);
    CREATE TABLE gift_inventory(user_id TEXT, code TEXT, quantity INTEGER);
    CREATE TABLE gift_equipped(user_id TEXT, slot TEXT, code TEXT);
    CREATE TABLE gift_inbox(user_id TEXT, event_id TEXT);
    CREATE TABLE gift_progress(user_id TEXT, xp INTEGER);
    CREATE TABLE gift_rule_grants(user_id TEXT, rule_id TEXT);
    CREATE TABLE gift_operations(actor TEXT, request_key TEXT, fingerprint TEXT, tx TEXT, room_id TEXT, result TEXT, PRIMARY KEY(actor, request_key));
    CREATE TABLE gift_events(id TEXT, envelope TEXT);
    CREATE TABLE gift_store_archive(owner TEXT, target TEXT, record TEXT);
    CREATE TABLE dynamic_rule_grants(user_id TEXT);
    CREATE TABLE dynamic_rule_idempotency(idempotency_key TEXT, response_payload TEXT);
    CREATE TABLE gifts_store_state(store_key TEXT, payload TEXT);
    CREATE TABLE admin_scopes(admin_id TEXT);
    CREATE TABLE admin_sessions(admin_id TEXT);
    CREATE TABLE account_merge_requests(source_user_id TEXT, target_user_id TEXT, verified_by TEXT);
    CREATE TABLE auth_credentials(user_id TEXT, password_hash TEXT);
    CREATE TABLE auth_linked_accounts(user_id TEXT, provider TEXT, provider_uid TEXT, identifier_normalized TEXT);
    CREATE TABLE auth_sessions(user_id TEXT, refresh_token_hash TEXT);
    CREATE TABLE auth_devices(user_id TEXT, device_id TEXT);
    CREATE TABLE auth_verification_codes(user_id TEXT, code_hash TEXT);
    CREATE TABLE auth_login_logs(user_id TEXT, ip_address TEXT);
    CREATE TABLE auth_account_restrictions(user_id TEXT, issued_by TEXT);
    CREATE TABLE auth_security_notifications(user_id TEXT);
    CREATE TABLE auth_recovery_requests(user_id TEXT, target_normalized TEXT);
    CREATE TABLE auth_merge_audit_logs(primary_user_id TEXT, secondary_user_id TEXT, actor_id TEXT, details_json TEXT);
    CREATE TABLE auth_system_settings(setting_key TEXT, updated_by TEXT);
    CREATE TABLE auth_failed_attempts(key_hash TEXT PRIMARY KEY, key_type TEXT);
    CREATE TABLE auth_future_table(user_id TEXT, note TEXT);

    INSERT INTO users VALUES('u1','ahmed','a@example.com','+966500000000','H1'),('u2','sara','s@example.com','+966511111111','H2');
    INSERT INTO push_devices VALUES('u1','t1'),('u2','t2');
    INSERT INTO user_sessions VALUES('u1','H1'),('u2','H2');
    INSERT INTO linked_accounts VALUES('u1','H1','google','g1','a@example.com');
    INSERT INTO user_auth_providers VALUES('u1','google','g1','a@example.com');
    INSERT INTO user_ip_logs VALUES('u1','1.2.3.4');
    INSERT INTO user_permissions VALUES('u1','x','u2'),('u2','y','u1');
    INSERT INTO user_restrictions VALUES('u1','u2'),('u2','u1');
    INSERT INTO rooms VALUES('own1','u1'),('shared','u2');
    INSERT INTO user_rooms VALUES('own2','u1'),('shared','u2');
    INSERT INTO room_members VALUES('own1','u2','H2'),('shared','u1','H1'),('shared','u2','H2');
    INSERT INTO room_roles VALUES('own1','u2','u1'),('shared','u1','u2'),('shared','u2','u1');
    INSERT INTO room_permissions VALUES('own1','u2','u1'),('shared','u1','u2'),('shared','u2','u1');
    INSERT INTO user_badges VALUES('u1','H1','u2',NULL),('u2','H2','u1',NULL);
    INSERT INTO user_experience VALUES('u1','H1'),('u2','H2');
    INSERT INTO wallets VALUES('u1','H1',500),('u2','H2',700);
    INSERT INTO wallet_transactions VALUES('u1','u2',NULL,100,'{"note":"u1"}'),(NULL,'u1','admin',50,'{}'),('u2','u1',NULL,25,'{}');
    INSERT INTO ledger_entries VALUES('WALLET:u1','DEBIT',100,400),('WALLET:u2','CREDIT',100,700),('SYSTEM:TREASURY','CREDIT',50,0);
    INSERT INTO audit_logs VALUES('u1','u2','login','{"user":"u1"}','{}','1.2.3.4'),('u2','u1','view','{}','{"target":"u1"}','5.6.7.8');
    INSERT INTO commerce_accounts VALUES('u1'),('u2');
    INSERT INTO gift_admissions VALUES('own1','u2'),('shared','u1');
    INSERT INTO gift_badges VALUES('u1','first_gift');
    INSERT INTO gift_inventory VALUES('u1','rose',3),('u2','rose',1);
    INSERT INTO gift_equipped VALUES('u1','gift','rose');
    INSERT INTO gift_inbox VALUES('u1','e1');
    INSERT INTO gift_progress VALUES('u1',900),('u2',10);
    INSERT INTO gift_rule_grants VALUES('u1','r1');
    INSERT INTO gift_operations VALUES('u1','k1','["send","u2"]','tx1','shared','{"senderId":"u1","recipientId":"u2","wallet":{"userId":"u1"}}'),('u2','k1','["send","u1"]','tx2','shared','{"senderId":"u2","recipientId":"u1"}');
    INSERT INTO gift_events VALUES('e1','{"payload":{"senderId":"u1","recipientId":"u2"}}');
    INSERT INTO gift_store_archive VALUES('u1','u2','{"senderId":"u1"}'),('u2','u1','{"recipientId":"u1"}');
    INSERT INTO dynamic_rule_grants VALUES('u1');
    INSERT INTO dynamic_rule_idempotency VALUES('d1','{"userId":"u1"}');
    INSERT INTO gifts_store_state VALUES('main','{"users":["u1","u2"]}');
    INSERT INTO admin_scopes VALUES('u1'),('u2');
    INSERT INTO admin_sessions VALUES('u1');
    INSERT INTO account_merge_requests VALUES('u1','u2','u2'),('u2','u2','u1');
    INSERT INTO auth_credentials VALUES('u1','hash'),('u2','hash2');
    INSERT INTO auth_linked_accounts VALUES('u1','email','u1','a@example.com'),('u1','google','g1','a@example.com'),('u2','email','u2','s@example.com');
    INSERT INTO auth_sessions VALUES('u1','refresh'),('u2','refresh2');
    INSERT INTO auth_devices VALUES('u1','dev1');
    INSERT INTO auth_verification_codes VALUES('u1','code');
    INSERT INTO auth_login_logs VALUES('u1','1.2.3.4');
    INSERT INTO auth_account_restrictions VALUES('u1','u2'),('u2','u1');
    INSERT INTO auth_security_notifications VALUES('u1');
    INSERT INTO auth_recovery_requests VALUES('u1','a@example.com');
    INSERT INTO auth_merge_audit_logs VALUES('u1','u2','u1','{"merged":"u1"}');
    INSERT INTO auth_system_settings VALUES('x','u1'),('y','u2');
    INSERT INTO auth_future_table VALUES('u1','future'),('u2','keep');
  `);
  const attemptHash = (type, value) => crypto.createHash('sha256').update(`${type}:${value.toLowerCase()}`).digest('hex');
  db.prepare('INSERT INTO auth_failed_attempts VALUES(?,?)').run(attemptHash('email', 'a@example.com'), 'email');
  db.prepare('INSERT INTO auth_failed_attempts VALUES(?,?)').run(attemptHash('username', 'ahmed'), 'username');
  db.prepare('INSERT INTO auth_failed_attempts VALUES(?,?)').run(attemptHash('email', 's@example.com'), 'email');
  const ledger = {
    entries: [
      { accountId: 'u1', currency: 'COINS', entryType: 'CREDIT', amount: 1000 },
      { accountId: 'SYSTEM_TREASURY', currency: 'COINS', entryType: 'DEBIT', amount: 1000 },
      { accountId: 'u1', currency: 'COINS', entryType: 'DEBIT', amount: 100 },
      { accountId: 'SYSTEM_TREASURY', currency: 'COINS', entryType: 'CREDIT', amount: 100 },
      { accountId: 'u2', currency: 'DIAMONDS', entryType: 'CREDIT', amount: 5 },
      { accountId: 'SYSTEM_TREASURY', currency: 'DIAMONDS', entryType: 'DEBIT', amount: 5 },
      { accountId: 'u2', currency: 'COINS', entryType: 'CREDIT', amount: 40, actorAdminId: 'u1' },
      { accountId: 'SYSTEM_TREASURY', currency: 'COINS', entryType: 'DEBIT', amount: 40 },
    ],
    replays: [
      ['gift:u1:key1', { senderId: 'u1', recipientId: 'u2', roomId: 'shared' }],
      ['gift:u2:key2', { senderId: 'u2', recipientId: 'u1', roomId: 'shared' }],
      ['admin-adjust-1', { targetUserId: 'u2' }],
    ],
  };
  const writeSetting = db.prepare('INSERT INTO settings VALUES(?,?)');
  writeSetting.run('finance:ledger', JSON.stringify(ledger));
  writeSetting.run('member:u1', JSON.stringify({ id: 'u1' }));
  writeSetting.run('member:u2', JSON.stringify({ id: 'u2' }));
  writeSetting.run('role:shared:u1', JSON.stringify('moderator'));
  writeSetting.run('role:shared:u2', JSON.stringify('speaker'));
  writeSetting.run('zego-ban:shared:u1', 'true');
  writeSetting.run('room:own3', JSON.stringify({ id: 'own3', title: 'mine', owner: 'u1' }));
  writeSetting.run('room:shared', JSON.stringify({ id: 'shared', title: 'theirs', owner: 'u2' }));
  writeSetting.run('seats:shared', JSON.stringify({ 0: { userID: 'u2', expires: 9999999999999 }, 1: { userID: 'u1', expires: 9999999999999 } }));
  writeSetting.run('seats:own3', JSON.stringify({ 0: { userID: 'u2', expires: 9999999999999 } }));
  writeSetting.run('rooms-config:own3', JSON.stringify({ micCount: 9 }));
  writeSetting.run('guest-gifts:shared', JSON.stringify([{ senderId: 'u1', recipientId: 'u2' }, { senderId: 'u2', recipientId: 'u1' }]));
  writeSetting.run('role:own3:u2', JSON.stringify('moderator'));
  return db;
}

test('local deletion removes auth_* and related data, anonymizes finance without breaking balances', () => {
  const db = seedDb();
  const coinsBefore = JSON.parse(db.prepare("SELECT value FROM settings WHERE key='finance:ledger'").get().value)
    .entries.reduce((sum, e) => sum + (e.entryType === 'CREDIT' ? e.amount : -e.amount), 0);
  const result = deleteLocalAccount(db, 'u1');
  assert.equal(result.deleted.users, 1);
  assert.deepEqual(result.ownedRoomIds.sort(), ['own1', 'own2', 'own3']);
  assert.deepEqual(result.seatsClearedRooms, ['shared']);

  for (const table of [
    'push_devices', 'user_sessions', 'linked_accounts', 'user_auth_providers', 'user_ip_logs',
    'user_permissions', 'user_restrictions', 'room_members', 'room_roles', 'user_badges',
    'user_experience', 'wallets', 'commerce_accounts', 'gift_admissions', 'gift_badges',
    'gift_inventory', 'gift_equipped', 'gift_inbox', 'gift_progress', 'gift_rule_grants',
    'dynamic_rule_grants', 'admin_scopes', 'admin_sessions',
    'auth_credentials', 'auth_linked_accounts', 'auth_sessions', 'auth_devices',
    'auth_verification_codes', 'auth_login_logs', 'auth_account_restrictions',
    'auth_security_notifications', 'auth_recovery_requests', 'auth_future_table',
  ]) {
    const column = table.startsWith('admin_') ? 'admin_id' : 'user_id';
    assert.equal(count(db, `SELECT COUNT(*) AS c FROM ${table} WHERE ${column}='u1'`), 0, table);
  }
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM users WHERE id='u2'"), 1);
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM auth_credentials WHERE user_id='u2'"), 1);
  assert.equal(count(db, 'SELECT COUNT(*) AS c FROM auth_failed_attempts'), 1);
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM rooms WHERE room_id IN ('own1','own2')"), 0);
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM rooms WHERE room_id='shared'"), 1);
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM room_members WHERE room_id='own1'"), 0);
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM room_members WHERE room_id='shared' AND user_id='u2'"), 1);
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM account_merge_requests WHERE source_user_id='u1' OR target_user_id='u1'"), 0);

  // Settings room keys / memberships / seats.
  const keys = db.prepare('SELECT key FROM settings').all().map((r) => r.key);
  for (const gone of ['member:u1', 'role:shared:u1', 'zego-ban:shared:u1', 'room:own3', 'seats:own3', 'rooms-config:own3', 'role:own3:u2']) {
    assert.ok(!keys.includes(gone), gone);
  }
  for (const kept of ['member:u2', 'role:shared:u2', 'room:shared', 'seats:shared']) {
    assert.ok(keys.includes(kept), kept);
  }
  const seats = JSON.parse(db.prepare("SELECT value FROM settings WHERE key='seats:shared'").get().value);
  assert.deepEqual(Object.values(seats).map((s) => s.userID), ['u2']);
  assert.ok(!db.prepare("SELECT value FROM settings WHERE key='guest-gifts:shared'").get().value.includes('u1'));

  // Audit anonymized, ip cleared for the deleted actor only.
  const audit = db.prepare('SELECT * FROM audit_logs ORDER BY rowid').all();
  assert.equal(audit[0].actor_id, 'deleted-user');
  assert.equal(audit[0].ip_address, null);
  assert.ok(!audit[0].before_json.includes('u1'));
  assert.equal(audit[1].target_id, 'deleted-user');
  assert.equal(audit[1].ip_address, '5.6.7.8');
  assert.equal(db.prepare("SELECT granted_by FROM user_permissions WHERE user_id='u2'").get().granted_by, 'deleted-user');
  assert.equal(db.prepare("SELECT updated_by FROM auth_system_settings WHERE setting_key='x'").get().updated_by, 'deleted-user');

  // GOLD history anonymized, amounts untouched.
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM wallet_transactions WHERE from_user_id='u1' OR to_user_id='u1'"), 0);
  assert.equal(db.prepare('SELECT SUM(amount) AS c FROM wallet_transactions').get().c, 175);
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM ledger_entries WHERE account_code='WALLET:u1'"), 0);
  assert.equal(db.prepare("SELECT SUM(CASE WHEN direction='CREDIT' THEN amount ELSE -amount END) AS c FROM ledger_entries").get().c, 50);

  // COINS ledger: totals and the other user's balance unchanged, no u1 left.
  const ledger = JSON.parse(db.prepare("SELECT value FROM settings WHERE key='finance:ledger'").get().value);
  const coinsAfter = ledger.entries.reduce((sum, e) => sum + (e.entryType === 'CREDIT' ? e.amount : -e.amount), 0);
  assert.equal(coinsAfter, coinsBefore);
  assert.ok(!JSON.stringify(ledger).includes('u1'));
  const balance = (id, currency) => ledger.entries
    .filter((e) => e.accountId === id && e.currency === currency)
    .reduce((sum, e) => sum + (e.entryType === 'CREDIT' ? e.amount : -e.amount), 0);
  assert.equal(balance('u2', 'COINS'), 40);
  assert.equal(balance('u2', 'DIAMONDS'), 5);
  const tombstone = ledger.entries.find((e) => e.currency === 'COINS' && e.amount === 1000 && e.entryType === 'CREDIT').accountId;
  assert.match(tombstone, /^deleted-/);
  assert.equal(balance(tombstone, 'COINS'), 900);

  // Gift commerce history anonymized under the same tombstone.
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM gift_operations WHERE actor='u1'"), 0);
  assert.ok(!db.prepare('SELECT result FROM gift_operations ORDER BY rowid').all().some((r) => r.result.includes('"u1"')));
  assert.ok(!db.prepare('SELECT envelope FROM gift_events').get().envelope.includes('"u1"'));
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM gift_store_archive WHERE owner='u1' OR target='u1'"), 0);
  assert.ok(!db.prepare('SELECT response_payload FROM dynamic_rule_idempotency').get().response_payload.includes('u1'));
  assert.ok(!db.prepare('SELECT payload FROM gifts_store_state').get().payload.includes('u1'));

  // Idempotent: a second run (retry after a pending Supabase failure) works.
  const again = deleteLocalAccount(db, 'u1');
  assert.equal(again.deleted.users, 0);
});

test('missing service-role key fails before deleting anything', async () => {
  const db = seedDb();
  await assert.rejects(
    deleteAccount(db, 'u1', { supabaseUrl: 'https://example.supabase.co', serviceRoleKey: '' }),
    (error) => error.code === 'ACCOUNT_DELETION_NOT_CONFIGURED' && error.statusCode === 503 && error.pending === true && error.localDeleted === false,
  );
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM users WHERE id='u1'"), 1);
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM auth_credentials WHERE user_id='u1'"), 1);
});

test('supabase admin api deletion is called with the service-role key', async () => {
  const db = seedDb();
  const calls = [];
  const result = await deleteAccount(db, 'u1', {
    supabaseUrl: 'https://example.supabase.co/',
    serviceRoleKey: 'test-service-key',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return { status: 200 };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.supabase, 'deleted');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://example.supabase.co/auth/v1/admin/users/u1');
  assert.equal(calls[0].init.method, 'DELETE');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer test-service-key');
  assert.equal(calls[0].init.headers.apikey, 'test-service-key');
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM users WHERE id='u1'"), 0);
});

test('supabase 404 counts as already deleted', async () => {
  const db = seedDb();
  const result = await deleteAccount(db, 'u1', {
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: 'test-service-key',
    fetchImpl: async () => ({ status: 404 }),
  });
  assert.equal(result.supabase, 'already_deleted');
});

test('supabase failure reports pending after local deletion and can be retried', async () => {
  const db = seedDb();
  await assert.rejects(
    deleteAccount(db, 'u1', {
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'test-service-key',
      fetchImpl: async () => ({ status: 500 }),
    }),
    (error) => error.code === 'ACCOUNT_DELETION_SUPABASE_PENDING'
      && error.statusCode === 502
      && error.pending === true
      && error.localDeleted === true
      && error.supabaseStatus === 500,
  );
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM users WHERE id='u1'"), 0);
  const retry = await deleteAccount(db, 'u1', {
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: 'test-service-key',
    fetchImpl: async () => ({ status: 200 }),
  });
  assert.equal(retry.ok, true);
});

test('non-supabase identity deletes locally without the admin api', async () => {
  const db = seedDb();
  const result = await deleteAccount(db, 'u1', { supabaseUser: false });
  assert.equal(result.ok, true);
  assert.equal(result.supabase, 'not_applicable');
  assert.equal(count(db, "SELECT COUNT(*) AS c FROM users WHERE id='u1'"), 0);
});

test('voice-room state purge removes messages, blocks, memberships and owned rooms', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'halla-purge-'));
  try {
    const router = createVoiceRoomsRouter({ dataDir, sendJson: () => {}, readJsonBody: async () => ({}) });
    const state = router.state;
    state.privateMessages['u1::u2'] = { participants: ['u1', 'u2'], messages: [{ fromId: 'u1', text: 'hi' }] };
    state.privateMessages['u2::u3'] = { participants: ['u2', 'u3'], messages: [] };
    state.userBlocks = { u1: ['u2'], u2: ['u1', 'u3'] };
    state.treasure.claimsByUser = { u1: { count: 1 }, u2: { count: 2 } };
    state.reports = [
      { reporterId: 'u1', targetId: 'u2', reason: 'x' },
      { reporterId: 'u2', targetId: 'u1', reason: 'y' },
    ];
    const shared = router.getRoom('shared');
    shared.ownerId = 'u2';
    shared.followers = ['u1', 'u2'];
    shared.mutedChatUsers = ['u1'];
    shared.moderators = { u1: { userId: 'u1' } };
    shared.bannedUsers = { u1: { until: 'x' } };
    shared.chatMessages = [{ senderId: 'u1', text: 'a' }, { senderId: 'u2', text: 'b' }];
    shared.announcements = [{ senderId: 'u1', text: 'a' }];
    shared.pinnedMessage = { senderId: 'u1', text: 'a' };
    shared.auditLog = [{ actorId: 'u1', action: 'x' }, { actorId: 'u2', action: 'y', details: { targetId: 'u1' } }];
    shared.stats = { supporters: { u1: { points: 5 }, u2: { points: 3 } }, receivers: {}, activity: { u1: 1 } };
    const owned = router.getRoom('own1');
    owned.ownerId = 'u1';

    const result = router.purgeUser('u1', ['own1']);
    assert.equal(result.privateConversations, 1);
    assert.equal(result.roomsRemoved, 1);
    assert.ok(!('u1::u2' in state.privateMessages));
    assert.ok('u2::u3' in state.privateMessages);
    assert.deepEqual(state.userBlocks, { u2: ['u3'] });
    assert.ok(!('u1' in state.treasure.claimsByUser));
    assert.deepEqual(state.reports, [{ reporterId: 'u2', targetId: 'deleted-user', reason: 'y' }]);
    assert.ok(!('own1' in state.rooms));
    assert.deepEqual(shared.followers, ['u2']);
    assert.deepEqual(shared.mutedChatUsers, []);
    assert.deepEqual(shared.moderators, {});
    assert.deepEqual(shared.bannedUsers, {});
    assert.deepEqual(shared.chatMessages.map((m) => m.senderId), ['u2']);
    assert.deepEqual(shared.announcements, []);
    assert.equal(shared.pinnedMessage, null);
    assert.equal(shared.auditLog.length, 1);
    assert.equal(shared.auditLog[0].details.targetId, 'deleted-user');
    assert.deepEqual(Object.keys(shared.stats.supporters), ['u2']);
    const saved = fs.readFileSync(path.join(dataDir, 'voice-rooms-state.json'), 'utf8');
    assert.ok(!saved.includes('"u1"'));
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
