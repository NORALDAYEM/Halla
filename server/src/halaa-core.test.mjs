import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initUsersDb } from './users-db.mjs';
import {
  initHalaaCoreDb,
  migrateLegacyData,
  loginWithIdentity,
  linkExternalAccount,
  unlinkExternalAccount,
  getMeProfile,
  getWalletBalance,
  getWalletTransactions,
  transferGold,
  adminAdjustGold,
  getLevelProgress,
  addUserXp,
  upsertBadge,
  purchaseBadge,
  adminGrantBadge,
  adminRevokeBadge,
  getUserBadges,
  createOrUpdatePrivateRoom,
  getUserRooms,
  manageRoomMember,
  getAuditLogs
} from './halaa-core-db.mjs';

function setupDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  initUsersDb(db);
  initHalaaCoreDb(db);
  return db;
}

test('HALAA ID generation, Facebook/Google linking, duplicate prevention, and unlinking', () => {
  const db = setupDb();
  const u1 = loginWithIdentity(db, { provider: 'email', email: 'u1@example.com', display_name: 'User One' });
  const u2 = loginWithIdentity(db, { provider: 'email', email: 'u2@example.com', display_name: 'User Two' });
  assert.ok(u1.profile?.halaa_id || u1.user?.halaa_id);
  linkExternalAccount(db, { user_id: u1.user.id, provider: 'facebook', provider_account_id: 'fb-100', provider_email: 'fb@example.com' });
  linkExternalAccount(db, { user_id: u1.user.id, provider: 'google', provider_account_id: 'gg-200', provider_email: 'gg@example.com' });
 const conflictRes = linkExternalAccount(db, { user_id: u2.user.id, provider: 'facebook', provider_account_id: 'fb-100' }); assert.equal(conflictRes.linked, false); assert.equal(conflictRes.conflict, true);
  unlinkExternalAccount(db, { user_id: u1.user.id, provider: 'facebook', provider_account_id: 'fb-100' });
  const me = getMeProfile(db, u1.user.id);
  assert.equal(me.linked_accounts.some((a) => a.provider === 'facebook'), false);
  assert.equal(me.linked_accounts.some((a) => a.provider === 'google'), true);
});

test('Gold wallet double-entry, idempotency keys, and negative balance prevention', () => {
  const db = setupDb();
  const u1 = loginWithIdentity(db, { provider: 'email', email: 'w1@example.com', display_name: 'W1' });
  const u2 = loginWithIdentity(db, { provider: 'email', email: 'w2@example.com', display_name: 'W2' });
  adminAdjustGold(db, { user_id: u1.user.id, amount_delta: 500, reason: 'seed', admin_actor_id: 'admin-1', idempotency_key: 'adj-1' });
  adminAdjustGold(db, { user_id: u1.user.id, amount_delta: 500, reason: 'seed', admin_actor_id: 'admin-1', idempotency_key: 'adj-1' });
  assert.equal(getWalletBalance(db, u1.user.id).gold_balance, 500);
  transferGold(db, { from_user_id: u1.user.id, to_user_id: u2.user.id, amount: 200, idempotency_key: 'tx-1' });
  transferGold(db, { from_user_id: u1.user.id, to_user_id: u2.user.id, amount: 200, idempotency_key: 'tx-1' });
  assert.equal(getWalletBalance(db, u1.user.id).gold_balance, 300);
  assert.equal(getWalletBalance(db, u2.user.id).gold_balance, 200);
  assert.ok(getWalletTransactions(db, u1.user.id).length >= 2);
  assert.throws(() => transferGold(db, { from_user_id: u1.user.id, to_user_id: u2.user.id, amount: 9999 }));
  assert.equal(getWalletBalance(db, u1.user.id).gold_balance, 300);
});

test('Automatic level progression, badges purchase/grant/revoke, private rooms, and audit logs', () => {
  const db = setupDb();
  const u1 = loginWithIdentity(db, { provider: 'email', email: 'p1@example.com', display_name: 'P1' });
  const u2 = loginWithIdentity(db, { provider: 'email', email: 'p2@example.com', display_name: 'P2' });
  addUserXp(db, u1.user.id, 1000, 'quest');
  assert.ok(getLevelProgress(db, u1.user.id).level > 1);
  adminAdjustGold(db, { user_id: u1.user.id, amount_delta: 300, reason: 'grant', admin_actor_id: 'admin-1' });
  upsertBadge(db, { badge_code: 'vip_gold', name_ar: 'VIP Gold', price_gold: 100, is_purchasable: 1 });
  purchaseBadge(db, { user_id: u1.user.id, badge_code: 'vip_gold', idempotency_key: 'buy-1' });
  assert.equal(getWalletBalance(db, u1.user.id).gold_balance, 200);
  assert.ok(getUserBadges(db, u1.user.id).some((b) => b.badge_code === 'vip_gold'));
  adminGrantBadge(db, { user_id: u2.user.id, badge_code: 'vip_gold', granted_by: 'admin-1' });
  assert.ok(getUserBadges(db, u2.user.id).some((b) => b.badge_code === 'vip_gold'));
  adminRevokeBadge(db, { user_id: u2.user.id, badge_code: 'vip_gold', revoked_by: 'admin-1' });
  assert.equal(getUserBadges(db, u2.user.id).some((b) => b.badge_code === 'vip_gold'), false);
  const room = createOrUpdatePrivateRoom(db, { owner_user_id: u1.user.id, title_ar: 'VIP Room', room_type: 'private' });
  manageRoomMember(db, { room_id: room.room_id, user_id: u2.user.id, role: 'moderator', can_speak: 1, can_chat: 1, assigned_by: u1.user.id });
  assert.ok(getUserRooms(db, u1.user.id).length >= 1);
  assert.ok(getAuditLogs(db, { limit: 50 }).length >= 1);
});

test('Legacy data migration preserves users without data loss', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  initUsersDb(db);
  const now = new Date().toISOString();
  db.prepare('INSERT INTO users (id, email, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run('legacy-1', 'legacy@example.com', 'Legacy User', now, now);
  initHalaaCoreDb(db);
  migrateLegacyData(db);
  const profile = getMeProfile(db, 'legacy-1');
  assert.ok(profile);
  assert.ok(profile.halaa_id || profile.user?.halaa_id);
});
