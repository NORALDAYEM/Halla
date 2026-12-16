import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { deleteAccount } from './account-deletion.mjs';

test('account deletion removes user data and anonymizes audit', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE push_devices(user_id TEXT, token TEXT);
    CREATE TABLE user_sessions(user_id TEXT);
    CREATE TABLE wallets(user_id TEXT, gold_balance INTEGER);
    CREATE TABLE audit_logs(actor_id TEXT, action TEXT);
    INSERT INTO users VALUES('u1'),('u2');
    INSERT INTO push_devices VALUES('u1','t1'),('u2','t2');
    INSERT INTO user_sessions VALUES('u1');
    INSERT INTO wallets VALUES('u1', 500);
    INSERT INTO audit_logs VALUES('u1','login'),('u2','login');
  `);
  const result = deleteAccount(db, 'u1');
  assert.equal(result.deleted.users, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM users WHERE id='u1'").get().c, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM push_devices WHERE user_id='u1'").get().c, 0);
  assert.equal(db.prepare("SELECT actor_id FROM audit_logs WHERE action='login' ORDER BY rowid").get().actor_id, 'deleted-user');
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM users WHERE id='u2'").get().c, 1);
});
