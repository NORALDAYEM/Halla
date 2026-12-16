const USER_TABLES = [
  ['push_devices', 'user_id'],
  ['user_sessions', 'user_id'],
  ['linked_accounts', 'user_id'],
  ['room_members', 'user_id'],
  ['room_roles', 'user_id'],
  ['user_badges', 'user_id'],
  ['user_experience', 'user_id'],
  ['user_levels', 'user_id'],
  ['wallets', 'user_id'],
];

function tableExists(db, name) {
  return Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name));
}

export function deleteAccount(db, userId) {
  if (!userId || typeof userId !== 'string') throw Object.assign(new Error('userId required'), { code: 'USER_REQUIRED', statusCode: 400 });
  const deleted = {};
  db.exec('BEGIN');
  try {
    for (const [table, column] of USER_TABLES) {
      if (!tableExists(db, table)) continue;
      deleted[table] = Number(db.prepare(`DELETE FROM ${table} WHERE ${column} = ?`).run(userId).changes);
    }
    if (tableExists(db, 'audit_logs')) {
      deleted.audit_logs_anonymized = Number(
        db.prepare("UPDATE audit_logs SET actor_id = 'deleted-user' WHERE actor_id = ?").run(userId).changes,
      );
    }
    deleted.users = tableExists(db, 'users')
      ? Number(db.prepare('DELETE FROM users WHERE id = ?').run(userId).changes)
      : 0;
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { ok: true, userId, deleted };
}
