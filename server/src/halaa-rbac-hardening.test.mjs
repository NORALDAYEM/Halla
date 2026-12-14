import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  initAdminRbacDb,
  listRoles,
  createOrUpdateRole,
  assignScopedRole,
} from './halaa-admin-rbac-db.mjs';

function setupDb() {
  const db = new DatabaseSync(':memory:');
  initAdminRbacDb(db);
  return db;
}

test('role permission updates replace the full matrix and apply revocations', () => {
  const db = setupDb();
  createOrUpdateRole(db, {
    role_key: 'matrix_test',
    name: 'Matrix Test',
    permissions: [
      { section: 'users', operation: 'view', allowed: true },
      { section: 'users', operation: 'edit', allowed: true },
    ],
  });

  const updated = createOrUpdateRole(db, {
    role_key: 'matrix_test',
    name: 'Matrix Test',
    permissions: [
      { section: 'users', operation: 'view', allowed: true },
      { section: 'users', operation: 'edit', allowed: false },
    ],
  });
  assert.deepEqual(updated.permissions, [
    { section: 'users', operation: 'edit', allowed: false },
    { section: 'users', operation: 'view', allowed: true },
  ]);

  createOrUpdateRole(db, { role_key: 'matrix_test', name: 'Matrix Test', permissions: [] });
  assert.deepEqual(listRoles(db).find((role) => role.role_key === 'matrix_test').permissions, []);
});

test('invalid permission payloads fail before role data is changed', () => {
  const db = setupDb();
  createOrUpdateRole(db, {
    role_key: 'safe_role',
    name: 'Before',
    permissions: [{ section: 'dashboard', operation: 'view', allowed: true }],
  });

  assert.throws(() => createOrUpdateRole(db, {
    role_key: 'safe_role',
    name: 'After',
    permissions: { users: ['view'] },
  }), /permissions must be an array/);
  assert.equal(listRoles(db).find((role) => role.role_key === 'safe_role').name, 'Before');
});

test('editing permissions does not silently reactivate an inactive role', () => {
  const db = setupDb();
  createOrUpdateRole(db, {
    role_key: 'inactive_role', name: 'Inactive', description: 'Keep this description',
    priority: 900, is_active: false, permissions: [],
  });
  createOrUpdateRole(db, { role_key: 'inactive_role', name: 'Still Inactive', permissions: [] });
  const role = listRoles(db).find((entry) => entry.role_key === 'inactive_role');
  assert.equal(role.is_active, false);
  assert.equal(role.priority, 900);
  assert.equal(role.description, 'Keep this description');
});

test('scoped role grants reject invalid or inverted date windows', () => {
  const db = setupDb();
  assert.throws(() => assignScopedRole(db, {
    admin_id: 'target', role_key: 'moderator', scope_type: 'global',
    starts_at: 'not-a-date', granted_by: 'root',
  }), /starts_at must be a valid date string/);
  assert.throws(() => assignScopedRole(db, {
    admin_id: 'target', role_key: 'moderator', scope_type: 'global',
    starts_at: '2026-01-02T00:00:00.000Z', expires_at: '2026-01-01T00:00:00.000Z', granted_by: 'root',
  }), /expires_at must be after starts_at/);
  const valid = assignScopedRole(db, {
    admin_id: 'target', role_key: 'moderator', scope_type: 'global',
    starts_at: '2026-01-01T00:00:00.000Z', expires_at: '2026-01-02T00:00:00.000Z', granted_by: 'root',
  });
  assert.equal(valid.expires_at, '2026-01-02T00:00:00.000Z');
});
