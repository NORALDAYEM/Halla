import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';

export const RBAC_SECTIONS = [
  'dashboard',
  'users',
  'admins',
  'roles',
  'permissions',
  'voice_rooms',
  'gifts',
  'store',
  'frames',
  'economy',
  'transfers',
  'wallets',
  'tasks',
  'events',
  'moderation',
  'reports',
  'support',
  'content',
  'notifications',
  'messaging',
  'feature_flags',
  'remote_config',
  'audit_logs',
  'system_settings',
];

export const RBAC_OPERATIONS = [
  'view',
  'create',
  'edit',
  'delete',
  'enable',
  'disable',
  'hide',
  'show',
  'ban',
  'unban',
  'grant',
  'revoke',
  'transfer',
  'approve',
  'reject',
  'export',
  'import',
  'manage_settings',
];

export const DEFAULT_ROLES = [
  { role_key: 'super_admin', name: 'Super Admin', description: 'Protected root administrator', is_protected: 1, priority: 1000 },
  { role_key: 'owner', name: 'Owner', description: 'Platform owner', is_protected: 0, priority: 950 },
  { role_key: 'general_admin', name: 'General Admin', description: 'General operations administrator', is_protected: 0, priority: 900 },
  { role_key: 'technical_admin', name: 'Technical Admin', description: 'Technical and system administrator', is_protected: 0, priority: 850 },
  { role_key: 'financial_admin', name: 'Financial Admin', description: 'Finance, economy and transfers admin', is_protected: 0, priority: 800 },
  { role_key: 'room_admin', name: 'Room Admin', description: 'Voice rooms administrator', is_protected: 0, priority: 700 },
  { role_key: 'supervisor', name: 'Supervisor', description: 'Operations supervisor', is_protected: 0, priority: 650 },
  { role_key: 'moderator', name: 'Moderator', description: 'Community moderator', is_protected: 0, priority: 600 },
  { role_key: 'customer_support', name: 'Customer Support', description: 'Support and tickets specialist', is_protected: 0, priority: 550 },
  { role_key: 'event_manager', name: 'Event Manager', description: 'Events and tasks manager', is_protected: 0, priority: 500 },
  { role_key: 'content_manager', name: 'Content Manager', description: 'Store, frames and content manager', is_protected: 0, priority: 450 },
  { role_key: 'read_only', name: 'Read Only', description: 'Read-only auditor', is_protected: 0, priority: 100 },
];

export const DEFAULT_FEATURE_FLAGS = [
  { flag_key: 'registration', enabled: 1, warning_message: 'Disabling registration blocks new signups.', reason: 'Initial default' },
  { flag_key: 'voice_rooms', enabled: 1, warning_message: 'Disabling voice rooms closes active audio rooms.', reason: 'Initial default' },
  { flag_key: 'gifts', enabled: 1, warning_message: 'Disabling gifts pauses gift sending.', reason: 'Initial default' },
  { flag_key: 'transfers', enabled: 1, warning_message: 'Disabling transfers freezes coin/diamond transfers.', reason: 'Initial default' },
  { flag_key: 'store', enabled: 1, warning_message: 'Disabling store hides purchasable items.', reason: 'Initial default' },
  { flag_key: 'tasks', enabled: 1, warning_message: 'Disabling tasks pauses daily/event rewards.', reason: 'Initial default' },
  { flag_key: 'events', enabled: 1, warning_message: 'Disabling events hides seasonal events.', reason: 'Initial default' },
  { flag_key: 'maintenance_mode', enabled: 0, warning_message: 'Enabling maintenance mode restricts user access.', reason: 'Initial default' },
  { flag_key: 'messaging', enabled: 1, warning_message: 'Disabling messaging pauses direct messages.', reason: 'Initial default' },
  { flag_key: 'notifications', enabled: 1, warning_message: 'Disabling notifications pauses push alerts.', reason: 'Initial default' },
];

const VALID_SCOPES = new Set(['global', 'section', 'room', 'user_group']);

let defaultDb = null;

function resolveDb(db) {
  const target = db || defaultDb;
  if (!target) {
    throw new Error('Admin RBAC database is not initialized. Call initAdminRbacDb first.');
  }
  return target;
}

function nowIso() {
  return new Date().toISOString();
}

function parseJson(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function assertSuperAdminActor(db, actorAdminId, targetRoleKey) {
  if (targetRoleKey !== 'super_admin') return;
  if (!actorAdminId) {
    throw new Error('FORBIDDEN: Only super_admin can modify or bypass super_admin role.');
  }
  const now = nowIso();
  const row = db
    .prepare(
      `SELECT 1 FROM admin_scopes
       WHERE admin_id = ? AND role_key = 'super_admin' AND is_active = 1
         AND (starts_at IS NULL OR starts_at <= ?)
         AND (expires_at IS NULL OR expires_at > ?)
       LIMIT 1`
    )
    .get(String(actorAdminId), now, now);
  if (!row) {
    throw new Error('FORBIDDEN: Only super_admin can modify, delete, or assign super_admin.');
  }
}

export function initAdminRbacDb(dbOrPath = ':memory:') {
  const db = typeof dbOrPath === 'string' ? new DatabaseSync(dbOrPath) : dbOrPath;
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS rbac_roles (
      role_key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_protected INTEGER NOT NULL DEFAULT 0,
      priority INTEGER NOT NULL DEFAULT 100,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rbac_role_permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_key TEXT NOT NULL REFERENCES rbac_roles(role_key) ON DELETE CASCADE,
      section TEXT NOT NULL,
      operation TEXT NOT NULL,
      allowed INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      UNIQUE(role_key, section, operation)
    );

    CREATE TABLE IF NOT EXISTS admin_scopes (
      id TEXT PRIMARY KEY,
      admin_id TEXT NOT NULL,
      role_key TEXT NOT NULL REFERENCES rbac_roles(role_key) ON DELETE CASCADE,
      scope_type TEXT NOT NULL CHECK (scope_type IN ('global', 'section', 'room', 'user_group')),
      scope_target TEXT NOT NULL DEFAULT '*',
      starts_at TEXT,
      expires_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      granted_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_sessions (
      session_id TEXT PRIMARY KEY,
      admin_id TEXT NOT NULL,
      frozen INTEGER NOT NULL DEFAULT 0,
      freeze_reason TEXT DEFAULT '',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS feature_flags (
      flag_key TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      warning_message TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      updated_by TEXT,
      updated_at TEXT NOT NULL,
      history_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS remote_config (
      config_key TEXT PRIMARY KEY,
      config_value TEXT NOT NULL,
      value_type TEXT NOT NULL DEFAULT 'string',
      description TEXT NOT NULL DEFAULT '',
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS economy_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks_catalog (
      task_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      task_type TEXT NOT NULL DEFAULT 'daily',
      reward_coins INTEGER NOT NULL DEFAULT 0,
      reward_diamonds INTEGER NOT NULL DEFAULT 0,
      target_count INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS frames_catalog (
      frame_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      asset_url TEXT NOT NULL DEFAULT '',
      price_coins INTEGER NOT NULL DEFAULT 0,
      duration_days INTEGER NOT NULL DEFAULT 30,
      rarity TEXT NOT NULL DEFAULT 'common',
      is_active INTEGER NOT NULL DEFAULT 1,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_restrictions (
      restriction_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      restriction_type TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      starts_at TEXT NOT NULL,
      expires_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      issued_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS room_permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      permission_key TEXT NOT NULL,
      allowed INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(room_id, subject_id, permission_key)
    );
  `);

  const ts = nowIso();
  const insertRole = db.prepare(`
    INSERT OR IGNORE INTO rbac_roles (role_key, name, description, is_protected, priority, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, ?, ?)
  `);
  const insertPerm = db.prepare(`
    INSERT OR IGNORE INTO rbac_role_permissions (role_key, section, operation, allowed, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  for (const role of DEFAULT_ROLES) {
    insertRole.run(role.role_key, role.name, role.description, role.is_protected, role.priority, ts, ts);
  }

  for (const section of RBAC_SECTIONS) {
    for (const op of RBAC_OPERATIONS) {
      insertPerm.run('super_admin', section, op, 1, ts);
      if (op === 'view') {
        insertPerm.run('read_only', section, op, 1, ts);
      }
    }
  }

  const insertFlag = db.prepare(`
    INSERT OR IGNORE INTO feature_flags (flag_key, enabled, warning_message, reason, updated_by, updated_at, history_json)
    VALUES (?, ?, ?, ?, 'system', ?, ?)
  `);
  for (const flag of DEFAULT_FEATURE_FLAGS) {
    const history = [{ enabled: Boolean(flag.enabled), reason: flag.reason, updated_by: 'system', updated_at: ts }];
    insertFlag.run(flag.flag_key, flag.enabled, flag.warning_message, flag.reason, ts, JSON.stringify(history));
  }

  const defaultEconomy = {
    coin_to_diamond_rate: '1',
    gift_commission_percent: '15',
    transfer_fee_percent: '5',
    min_transfer_amount: '10',
    max_daily_transfer: '100000',
  };
  const insertEcon = db.prepare(`
    INSERT OR IGNORE INTO economy_settings (setting_key, setting_value, updated_by, updated_at)
    VALUES (?, ?, 'system', ?)
  `);
  for (const [k, v] of Object.entries(defaultEconomy)) {
    insertEcon.run(k, v, ts);
  }

  defaultDb = db;
  return db;
}

export function getRbacCatalog() {
  return {
    sections: [...RBAC_SECTIONS],
    operations: [...RBAC_OPERATIONS],
    defaultRoles: DEFAULT_ROLES.map((r) => ({ ...r })),
    defaultFeatureFlags: DEFAULT_FEATURE_FLAGS.map((f) => ({ ...f })),
  };
}

export function listRoles(db) {
  const conn = resolveDb(db);
  const roles = conn.prepare('SELECT * FROM rbac_roles ORDER BY priority DESC, role_key ASC').all();
  const permStmt = conn.prepare('SELECT section, operation, allowed FROM rbac_role_permissions WHERE role_key = ?');
  return roles.map((role) => ({
    ...role,
    is_protected: Boolean(role.is_protected),
    is_active: Boolean(role.is_active),
    permissions: permStmt.all(role.role_key).map((p) => ({ ...p, allowed: Boolean(p.allowed) })),
  }));
}

export function createOrUpdateRole(dbOrInput, maybeInput) {
  const conn = maybeInput ? resolveDb(dbOrInput) : resolveDb(null);
  const input = maybeInput || dbOrInput;
  const { role_key, name, description, priority, is_active, actor_admin_id = null } = input;
  const hasPermissions = Object.prototype.hasOwnProperty.call(input, 'permissions');
  const permissions = input.permissions;
  if (typeof role_key !== 'string' || !/^[a-z][a-z0-9_]{1,63}$/.test(role_key)) {
    throw new Error('role_key must be a valid lowercase identifier');
  }
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    throw new Error('name must contain 1 to 100 characters');
  }
  if (is_active !== undefined && ![true, false, 0, 1].includes(is_active)) {
    throw new Error('is_active must be a boolean');
  }
  if (hasPermissions && !Array.isArray(permissions)) {
    throw new Error('permissions must be an array of section/operation entries');
  }

  const normalizedPermissions = hasPermissions ? permissions.map((perm) => {
    if (!perm || typeof perm !== 'object' || Array.isArray(perm) ||
        !RBAC_SECTIONS.includes(perm.section) || !RBAC_OPERATIONS.includes(perm.operation) ||
        ![true, false, 0, 1].includes(perm.allowed)) {
      throw new Error(`Invalid permission entry: ${perm?.section}:${perm?.operation}`);
    }
    return { section: perm.section, operation: perm.operation, allowed: perm.allowed === true || perm.allowed === 1 };
  }) : [];
  const permissionKeys = normalizedPermissions.map((perm) => `${perm.section}:${perm.operation}`);
  if (new Set(permissionKeys).size !== permissionKeys.length) {
    throw new Error('permissions cannot contain duplicate section/operation entries');
  }

  const existing = conn.prepare('SELECT * FROM rbac_roles WHERE role_key = ?').get(role_key);
  const nextDescription = description === undefined ? (existing?.description ?? '') : description;
  const nextPriority = priority === undefined ? (existing?.priority ?? 100) : priority;
  const nextIsActive = is_active === undefined ? (existing?.is_active ?? 1) : is_active;
  if (typeof nextDescription !== 'string' || nextDescription.length > 500) {
    throw new Error('description must be 500 characters or fewer');
  }
  if (!Number.isInteger(nextPriority) || nextPriority < 0 || nextPriority > 1000) {
    throw new Error('priority must be an integer between 0 and 1000');
  }
  if (existing?.is_protected || role_key === 'super_admin') {
    assertSuperAdminActor(conn, actor_admin_id, 'super_admin');
  }

  const ts = nowIso();
  if (existing) {
    conn.prepare(
      'UPDATE rbac_roles SET name = ?, description = ?, priority = ?, is_active = ?, updated_at = ? WHERE role_key = ?'
    ).run(name, nextDescription, nextPriority, nextIsActive ? 1 : 0, ts, role_key);
  } else {
    conn.prepare(
      'INSERT INTO rbac_roles (role_key, name, description, is_protected, priority, is_active, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?)'
    ).run(role_key, name, nextDescription, nextPriority, nextIsActive ? 1 : 0, ts, ts);
  }

  if (hasPermissions) {
    const upsertPerm = conn.prepare(`
      INSERT INTO rbac_role_permissions (role_key, section, operation, allowed, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(role_key, section, operation) DO UPDATE SET allowed = excluded.allowed, updated_at = excluded.updated_at
    `);
    conn.prepare('DELETE FROM rbac_role_permissions WHERE role_key = ?').run(role_key);
    for (const perm of normalizedPermissions) {
      upsertPerm.run(role_key, perm.section, perm.operation, perm.allowed ? 1 : 0, ts);
    }
  }

  return listRoles(conn).find((r) => r.role_key === role_key);
}

export function cloneRole(dbOrSource, sourceOrTarget, maybeTarget, maybeOptions = {}) {
  const isDb = dbOrSource && typeof dbOrSource.prepare === 'function';
  const conn = resolveDb(isDb ? dbOrSource : null);
  const sourceRoleKey = isDb ? sourceOrTarget : dbOrSource;
  const targetRoleKey = isDb ? maybeTarget : sourceOrTarget;
  const options = isDb ? maybeOptions : (maybeTarget || {});

  if (targetRoleKey === 'super_admin') {
    assertSuperAdminActor(conn, options.actor_admin_id, 'super_admin');
  }
  const source = conn.prepare('SELECT * FROM rbac_roles WHERE role_key = ?').get(sourceRoleKey);
  if (!source) throw new Error(`Source role not found: ${sourceRoleKey}`);

  const perms = conn.prepare('SELECT section, operation, allowed FROM rbac_role_permissions WHERE role_key = ?').all(sourceRoleKey);
  return createOrUpdateRole(conn, {
    role_key: targetRoleKey,
    name: options.name || `${source.name} Copy`,
    description: options.description ?? source.description,
    priority: options.priority ?? source.priority,
    permissions: perms,
    actor_admin_id: options.actor_admin_id || null,
  });
}

export function compareRoles(dbOrA, roleAOrB, maybeRoleB) {
  const isDb = dbOrA && typeof dbOrA.prepare === 'function';
  const conn = resolveDb(isDb ? dbOrA : null);
  const roleA = isDb ? roleAOrB : dbOrA;
  const roleB = isDb ? maybeRoleB : roleAOrB;

  const getMap = (roleKey) => {
    const rows = conn.prepare('SELECT section, operation, allowed FROM rbac_role_permissions WHERE role_key = ?').all(roleKey);
    const map = new Map();
    for (const r of rows) {
      if (r.allowed) map.set(`${r.section}:${r.operation}`, true);
    }
    return map;
  };

  const mapA = getMap(roleA);
  const mapB = getMap(roleB);
  const onlyInA = [];
  const onlyInB = [];
  const shared = [];

  for (const key of mapA.keys()) {
    if (mapB.has(key)) shared.push(key);
    else onlyInA.push(key);
  }
  for (const key of mapB.keys()) {
    if (!mapA.has(key)) onlyInB.push(key);
  }
  return { roleA, roleB, shared, onlyInA, onlyInB };
}

export function deleteRole(dbOrKey, keyOrActor, maybeActor = null) {
  const isDb = dbOrKey && typeof dbOrKey.prepare === 'function';
  const conn = resolveDb(isDb ? dbOrKey : null);
  const roleKey = isDb ? keyOrActor : dbOrKey;
  const actorAdminId = isDb ? maybeActor : keyOrActor;

  const role = conn.prepare('SELECT * FROM rbac_roles WHERE role_key = ?').get(roleKey);
  if (!role) return { deleted: false, reason: 'not_found' };
  if (role.is_protected || roleKey === 'super_admin') {
    throw new Error('FORBIDDEN: Protected role super_admin cannot be deleted.');
  }
  if (actorAdminId && roleKey === 'super_admin') {
    assertSuperAdminActor(conn, actorAdminId, 'super_admin');
  }
  conn.prepare('DELETE FROM rbac_roles WHERE role_key = ?').run(roleKey);
  return { deleted: true, role_key: roleKey };
}

export function assignScopedRole(dbOrInput, maybeInput) {
  const conn = maybeInput ? resolveDb(dbOrInput) : resolveDb(null);
  const input = maybeInput || dbOrInput;
  const {
    admin_id,
    role_key,
    scope_type = 'global',
    scope_target = '*',
    starts_at = null,
    expires_at = null,
    granted_by = null,
  } = input;

  if (!admin_id || !role_key) throw new Error('admin_id and role_key are required');
  if (!VALID_SCOPES.has(scope_type)) throw new Error(`Invalid scope_type: ${scope_type}`);
  if (typeof scope_target !== 'string' || !scope_target.trim()) throw new Error('scope_target is required');
  const validateScopeDate = (value, field) => {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
      throw new Error(`${field} must be a valid date string`);
    }
    return new Date(value).toISOString();
  };
  const startsAt = validateScopeDate(starts_at, 'starts_at');
  const expiresAt = validateScopeDate(expires_at, 'expires_at');
  if (startsAt && expiresAt && Date.parse(expiresAt) <= Date.parse(startsAt)) {
    throw new Error('expires_at must be after starts_at');
  }
  if (role_key === 'super_admin' && granted_by !== 'system_bootstrap') {
    assertSuperAdminActor(conn, granted_by, 'super_admin');
  }

  const ts = nowIso();
  const id = crypto.randomUUID();
  conn.prepare(`
    INSERT INTO admin_scopes (id, admin_id, role_key, scope_type, scope_target, starts_at, expires_at, is_active, granted_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `).run(id, String(admin_id), role_key, scope_type, scope_target.trim(), startsAt, expiresAt, granted_by, ts, ts);

  return conn.prepare('SELECT * FROM admin_scopes WHERE id = ?').get(id);
}

export function checkAdminPermission(dbOrInput, maybeInput) {
  const conn = maybeInput ? resolveDb(dbOrInput) : resolveDb(null);
  const input = maybeInput || dbOrInput;
  const { admin_id, section, operation, scope_type = 'global', scope_target = '*' } = input;
  const now = nowIso();

  const frozenSession = conn
    .prepare('SELECT 1 FROM admin_sessions WHERE admin_id = ? AND frozen = 1 LIMIT 1')
    .get(String(admin_id));
  if (frozenSession) {
    return { allowed: false, reason: 'account_frozen' };
  }

  const activeSession = conn
    .prepare('SELECT 1 FROM admin_sessions WHERE admin_id = ? AND frozen = 0 AND expires_at > ? LIMIT 1')
    .get(String(admin_id), now);
  const anySession = conn.prepare('SELECT 1 FROM admin_sessions WHERE admin_id = ? LIMIT 1').get(String(admin_id));
  if (anySession && !activeSession) {
    return { allowed: false, reason: 'session_expired' };
  }

  const scopes = conn
    .prepare(`
      SELECT s.role_key, s.scope_type, s.scope_target
      FROM admin_scopes s
      JOIN rbac_roles r ON r.role_key = s.role_key
      WHERE s.admin_id = ? AND s.is_active = 1 AND r.is_active = 1
        AND (s.starts_at IS NULL OR s.starts_at <= ?)
        AND (s.expires_at IS NULL OR s.expires_at > ?)
    `)
    .all(String(admin_id), now, now);

  for (const s of scopes) {
    const scopeMatches =
      s.scope_type === 'global' ||
      (s.scope_type === scope_type && (s.scope_target === '*' || s.scope_target === String(scope_target))) ||
      (s.scope_type === 'section' && (s.scope_target === '*' || s.scope_target === section));
    if (!scopeMatches) continue;

    if (s.role_key === 'super_admin') {
      return { allowed: true, role_key: 'super_admin', reason: 'super_admin' };
    }
    const perm = conn
      .prepare('SELECT allowed FROM rbac_role_permissions WHERE role_key = ? AND section = ? AND operation = ?')
      .get(s.role_key ?? null, section ?? null, operation ?? null);
    if (perm?.allowed === 1) {
      return { allowed: true, role_key: s.role_key, reason: 'role_permission' };
    }
  }

  return { allowed: false, reason: 'permission_denied' };
}

export function freezeAdminAccount(dbOrInput, maybeInput) {
  const conn = maybeInput ? resolveDb(dbOrInput) : resolveDb(null);
  const input = maybeInput || dbOrInput;
  const { admin_id, frozen = true, reason = '', actor_admin_id = null, expires_at = null } = input;
  const now = nowIso();

  const isTargetSuper = conn
    .prepare("SELECT 1 FROM admin_scopes WHERE admin_id = ? AND role_key = 'super_admin' AND is_active = 1 LIMIT 1")
    .get(String(admin_id));
  if (isTargetSuper) {
    assertSuperAdminActor(conn, actor_admin_id, 'super_admin');
  }

  const existing = conn.prepare('SELECT * FROM admin_sessions WHERE admin_id = ?').all(String(admin_id));
  if (existing.length === 0) {
    const sid = crypto.randomUUID();
    const exp = expires_at || new Date(Date.now() + 86400000).toISOString();
    conn.prepare(
      'INSERT INTO admin_sessions (session_id, admin_id, frozen, freeze_reason, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(sid, String(admin_id), frozen ? 1 : 0, reason, exp, now, now);
  } else {
    conn.prepare('UPDATE admin_sessions SET frozen = ?, freeze_reason = ?, updated_at = ? WHERE admin_id = ?').run(
      frozen ? 1 : 0,
      reason,
      now,
      String(admin_id)
    );
  }

  return conn.prepare('SELECT * FROM admin_sessions WHERE admin_id = ?').all(String(admin_id));
}

export function listFeatureFlags(db) {
  const conn = resolveDb(db);
  return conn
    .prepare('SELECT * FROM feature_flags ORDER BY flag_key ASC')
    .all()
    .map((f) => ({
      ...f,
      enabled: Boolean(f.enabled),
      history: parseJson(f.history_json, []),
    }));
}

export function setFeatureFlag(dbOrInput, maybeInput) {
  const conn = maybeInput ? resolveDb(dbOrInput) : resolveDb(null);
  const input = maybeInput || dbOrInput;
  const { flag_key, enabled, warning_message, reason = '', updated_by = 'admin' } = input;
  const current = conn.prepare('SELECT * FROM feature_flags WHERE flag_key = ?').get(flag_key);
  if (!current) throw new Error(`Unknown feature flag: ${flag_key}`);

  const ts = nowIso();
  const history = parseJson(current.history_json, []);
  history.push({ enabled: Boolean(enabled), reason, updated_by, updated_at: ts });

  conn.prepare(
    'UPDATE feature_flags SET enabled = ?, warning_message = ?, reason = ?, updated_by = ?, updated_at = ?, history_json = ? WHERE flag_key = ?'
  ).run(enabled ? 1 : 0, warning_message ?? current.warning_message, reason, updated_by, ts, JSON.stringify(history), flag_key);

  return listFeatureFlags(conn).find((f) => f.flag_key === flag_key);
}

export function getEconomySettings(db) {
  const conn = resolveDb(db);
  const rows = conn.prepare('SELECT * FROM economy_settings ORDER BY setting_key ASC').all();
  const map = {};
  for (const r of rows) map[r.setting_key] = r.setting_value;
  return map;
}

export function updateEconomySettings(dbOrInput, maybeInput) {
  const conn = maybeInput ? resolveDb(dbOrInput) : resolveDb(null);
  const input = maybeInput || dbOrInput;
  const { settings = input, updated_by = 'admin' } = input.settings ? input : { settings: input, updated_by: 'admin' };
  const ts = nowIso();
  const stmt = conn.prepare(`
    INSERT INTO economy_settings (setting_key, setting_value, updated_by, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `);
  for (const [k, v] of Object.entries(settings)) {
    if (k === 'updated_by') continue;
    stmt.run(k, String(v), updated_by, ts);
  }
  return getEconomySettings(conn);
}

export function listTasks(db) {
  const conn = resolveDb(db);
  return conn.prepare('SELECT * FROM tasks_catalog ORDER BY created_at DESC').all().map((t) => ({
    ...t,
    is_active: Boolean(t.is_active),
    metadata: parseJson(t.metadata_json, {}),
  }));
}

export function upsertTask(dbOrInput, maybeInput) {
  const conn = maybeInput ? resolveDb(dbOrInput) : resolveDb(null);
  const input = maybeInput || dbOrInput;
  const ts = nowIso();
  const task_id = input.task_id || crypto.randomUUID();
  conn.prepare(`
    INSERT INTO tasks_catalog (task_id, title, description, task_type, reward_coins, reward_diamonds, target_count, is_active, metadata_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(task_id) DO UPDATE SET
      title = excluded.title,
      description = excluded.description,
      task_type = excluded.task_type,
      reward_coins = excluded.reward_coins,
      reward_diamonds = excluded.reward_diamonds,
      target_count = excluded.target_count,
      is_active = excluded.is_active,
      metadata_json = excluded.metadata_json,
      updated_at = excluded.updated_at
  `).run(
    task_id,
    input.title,
    input.description || '',
    input.task_type || 'daily',
    input.reward_coins ?? 0,
    input.reward_diamonds ?? 0,
    input.target_count ?? 1,
    input.is_active === false || input.is_active === 0 ? 0 : 1,
    JSON.stringify(input.metadata || {}),
    ts,
    ts
  );
  return listTasks(conn).find((t) => t.task_id === task_id);
}

export function listFrames(db) {
  const conn = resolveDb(db);
  return conn.prepare('SELECT * FROM frames_catalog ORDER BY created_at DESC').all().map((f) => ({
    ...f,
    is_active: Boolean(f.is_active),
    metadata: parseJson(f.metadata_json, {}),
  }));
}

export function upsertFrame(dbOrInput, maybeInput) {
  const conn = maybeInput ? resolveDb(dbOrInput) : resolveDb(null);
  const input = maybeInput || dbOrInput;
  const ts = nowIso();
  const frame_id = input.frame_id || crypto.randomUUID();
  conn.prepare(`
    INSERT INTO frames_catalog (frame_id, name, asset_url, price_coins, duration_days, rarity, is_active, metadata_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(frame_id) DO UPDATE SET
      name = excluded.name,
      asset_url = excluded.asset_url,
      price_coins = excluded.price_coins,
      duration_days = excluded.duration_days,
      rarity = excluded.rarity,
      is_active = excluded.is_active,
      metadata_json = excluded.metadata_json,
      updated_at = excluded.updated_at
  `).run(
    frame_id,
    input.name,
    input.asset_url || '',
    input.price_coins ?? 0,
    input.duration_days ?? 30,
    input.rarity || 'common',
    input.is_active === false || input.is_active === 0 ? 0 : 1,
    JSON.stringify(input.metadata || {}),
    ts,
    ts
  );
  return listFrames(conn).find((f) => f.frame_id === frame_id);
}

export function addUserRestriction(dbOrInput, maybeInput) {
  const conn = maybeInput ? resolveDb(dbOrInput) : resolveDb(null);
  const input = maybeInput || dbOrInput;
  const ts = nowIso();
  const restriction_id = input.restriction_id || crypto.randomUUID();
  conn.prepare(`
    INSERT INTO user_restrictions (restriction_id, user_id, restriction_type, reason, starts_at, expires_at, is_active, issued_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    restriction_id,
    String(input.user_id),
    input.restriction_type,
    input.reason || '',
    input.starts_at || ts,
    input.expires_at || null,
    input.is_active === false || input.is_active === 0 ? 0 : 1,
    input.issued_by || null,
    ts
  );
  return conn.prepare('SELECT * FROM user_restrictions WHERE restriction_id = ?').get(restriction_id);
}

export function listUserRestrictions(dbOrUserId, maybeUserId) {
  const isDb = dbOrUserId && typeof dbOrUserId.prepare === 'function';
  const conn = resolveDb(isDb ? dbOrUserId : null);
  const userId = isDb ? maybeUserId : dbOrUserId;
  if (userId) {
    return conn.prepare('SELECT * FROM user_restrictions WHERE user_id = ? ORDER BY created_at DESC').all(String(userId));
  }
  return conn.prepare('SELECT * FROM user_restrictions ORDER BY created_at DESC').all();
}

export function setRoomPermission(dbOrInput, maybeInput) {
  const conn = maybeInput ? resolveDb(dbOrInput) : resolveDb(null);
  const input = maybeInput || dbOrInput;
  const ts = nowIso();
  conn.prepare(`
    INSERT INTO room_permissions (room_id, subject_id, permission_key, allowed, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(room_id, subject_id, permission_key) DO UPDATE SET
      allowed = excluded.allowed,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(
    String(input.room_id),
    String(input.subject_id),
    input.permission_key,
    input.allowed === false || input.allowed === 0 ? 0 : 1,
    input.updated_by || null,
    ts
  );
  return conn
    .prepare('SELECT * FROM room_permissions WHERE room_id = ? AND subject_id = ? AND permission_key = ?')
    .get(String(input.room_id), String(input.subject_id), input.permission_key);
}

export function getRemoteConfig(dbOrKey, maybeKey) {
  const isDb = dbOrKey && typeof dbOrKey.prepare === 'function';
  const conn = resolveDb(isDb ? dbOrKey : null);
  const configKey = isDb ? maybeKey : dbOrKey;
  if (configKey) {
    return conn.prepare('SELECT * FROM remote_config WHERE config_key = ?').get(configKey) || null;
  }
  return conn.prepare('SELECT * FROM remote_config ORDER BY config_key ASC').all();
}

export function setRemoteConfig(dbOrInput, maybeInput) {
  const conn = maybeInput ? resolveDb(dbOrInput) : resolveDb(null);
  const input = maybeInput || dbOrInput;
  const ts = nowIso();
  conn.prepare(`
    INSERT INTO remote_config (config_key, config_value, value_type, description, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(config_key) DO UPDATE SET
      config_value = excluded.config_value,
      value_type = excluded.value_type,
      description = excluded.description,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(
    input.config_key,
    String(input.config_value),
    input.value_type || 'string',
    input.description || '',
    input.updated_by || null,
    ts
  );
  return getRemoteConfig(conn, input.config_key);
}
