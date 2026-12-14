import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initUsersDb, upsertUser, setUserPermission } from './users-db.mjs';

test('migrates legacy permission grantors to allow separate admin identities', () => {
  const db = new DatabaseSync(':memory:');
  initUsersDb(db);
  upsertUser(db, { id: 'target-user', username: 'target' });
  setUserPermission(db, 'target-user', 'user.view_profiles', true, 'target-user');

  db.exec(`
    PRAGMA foreign_keys = OFF;
    BEGIN IMMEDIATE;
    ALTER TABLE user_permissions RENAME TO user_permissions_without_grantor_fk;
    CREATE TABLE user_permissions (
      user_id TEXT NOT NULL,
      permission_code TEXT NOT NULL,
      granted INTEGER NOT NULL DEFAULT 1,
      granted_by TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, permission_code),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (permission_code) REFERENCES permissions(code) ON DELETE CASCADE,
      FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE SET NULL
    );
    INSERT INTO user_permissions SELECT * FROM user_permissions_without_grantor_fk;
    DROP TABLE user_permissions_without_grantor_fk;
    COMMIT;
    PRAGMA foreign_keys = ON;
  `);

  initUsersDb(db);
  const grantorForeignKey = db.prepare('PRAGMA foreign_key_list(user_permissions)').all()
    .some((foreignKey) => foreignKey.from === 'granted_by');
  assert.equal(grantorForeignKey, false);
  assert.equal(db.prepare('SELECT granted_by FROM user_permissions WHERE user_id = ?').get('target-user').granted_by, 'target-user');

  const grant = setUserPermission(db, 'target-user', 'user.manage_roles', true, 'central-admin-root');
  assert.equal(grant.granted_by, 'central-admin-root');
});
