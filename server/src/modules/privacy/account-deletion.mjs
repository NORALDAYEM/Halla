import crypto from 'node:crypto';

// Account deletion (privacy): remove every local record tied to the user,
// anonymize financial/audit history so ledger balances stay intact, then
// delete the Supabase Auth user through the Admin API. The service-role key
// is read from the environment by the caller and never stored or returned.

export const DELETED_USER = 'deleted-user';

// Rows that belong to the user and are deleted outright: [table, columns].
// auth_* tables are discovered from the schema instead (see below) so new
// auth tables with a user_id column are covered without code changes.
const DELETE_ROWS = [
  ['push_devices', ['user_id']],
  ['user_sessions', ['user_id']],
  ['linked_accounts', ['user_id']],
  ['user_auth_providers', ['user_id']],
  ['user_ip_logs', ['user_id']],
  ['user_permissions', ['user_id']],
  ['user_restrictions', ['user_id']],
  ['room_members', ['user_id']],
  ['room_roles', ['user_id']],
  ['room_permissions', ['subject_id']],
  ['user_badges', ['user_id']],
  ['user_experience', ['user_id']],
  ['wallets', ['user_id']],
  ['commerce_accounts', ['user_id']],
  ['gift_admissions', ['user_id']],
  ['gift_badges', ['user_id']],
  ['gift_equipped', ['user_id']],
  ['gift_inbox', ['user_id']],
  ['gift_inventory', ['user_id']],
  ['gift_progress', ['user_id']],
  ['gift_rule_grants', ['user_id']],
  ['dynamic_rule_grants', ['user_id']],
  ['admin_scopes', ['admin_id']],
  ['admin_sessions', ['admin_id']],
  ['account_merge_requests', ['source_user_id', 'target_user_id']],
];

// References from other people's rows / shared records: keep the row,
// replace the user id with a neutral marker.
const ANONYMIZE_REFS = [
  ['audit_logs', ['actor_id', 'target_id']],
  ['auth_merge_audit_logs', ['primary_user_id', 'secondary_user_id', 'actor_id']],
  ['auth_system_settings', ['updated_by']],
  ['economy_settings', ['updated_by']],
  ['feature_flags', ['updated_by']],
  ['remote_config', ['updated_by']],
  ['room_permissions', ['updated_by']],
  ['room_roles', ['assigned_by']],
  ['user_badges', ['granted_by', 'revoked_by']],
  ['user_permissions', ['granted_by']],
  ['user_restrictions', ['issued_by']],
  ['auth_account_restrictions', ['issued_by']],
  ['account_merge_requests', ['verified_by']],
];

function tableColumns(db, name) {
  return db.prepare(`PRAGMA table_info("${name}")`).all().map((row) => row.name);
}

function listTables(db) {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((row) => row.name);
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

// Deep-replace exact string values equal to `from` inside parsed JSON.
function scrubJsonValue(value, from, to) {
  if (value === from) return { value: to, changed: true };
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const scrubbed = scrubJsonValue(item, from, to);
      changed ||= scrubbed.changed;
      return scrubbed.value;
    });
    return { value: changed ? next : value, changed };
  }
  if (value && typeof value === 'object') {
    let changed = false;
    const next = {};
    for (const [key, item] of Object.entries(value)) {
      const scrubbed = scrubJsonValue(item, from, to);
      changed ||= scrubbed.changed;
      next[key] = scrubbed.value;
    }
    return { value: changed ? next : value, changed };
  }
  return { value, changed: false };
}

function scrubJsonText(text, from, to) {
  if (typeof text !== 'string' || !text.includes(from)) return { text, changed: false };
  try {
    const scrubbed = scrubJsonValue(JSON.parse(text), from, to);
    if (scrubbed.changed) return { text: JSON.stringify(scrubbed.value), changed: true };
  } catch {
    // Not JSON: fall through to plain replacement below.
  }
  return { text: text.split(from).join(to), changed: true };
}

function collectIdentifiers(db, tables, userId) {
  const identifiers = new Set();
  const add = (type, value) => {
    if (typeof value === 'string' && value.trim()) identifiers.add(`${type}\n${value.trim()}`);
  };
  if (tables.has('users')) {
    const user = db.prepare('SELECT username, email, phone, halaa_id FROM users WHERE id = ?').get(userId);
    if (user) {
      add('username', user.username);
      add('email', user.email);
      add('phone', user.phone);
    }
  }
  if (tables.has('auth_linked_accounts')) {
    for (const row of db.prepare('SELECT provider, provider_uid, identifier_normalized FROM auth_linked_accounts WHERE user_id = ?').all(userId)) {
      add(row.provider, row.identifier_normalized);
      add(row.provider, row.provider_uid);
      add('email', row.identifier_normalized);
      add('phone', row.identifier_normalized);
      add('username', row.identifier_normalized);
    }
  }
  if (tables.has('linked_accounts')) {
    for (const row of db.prepare('SELECT provider, provider_account_id, provider_email FROM linked_accounts WHERE user_id = ?').all(userId)) {
      add(row.provider, row.provider_account_id);
      add(row.provider, row.provider_email);
      add('email', row.provider_email);
    }
  }
  if (tables.has('user_auth_providers')) {
    for (const row of db.prepare('SELECT provider, provider_uid, provider_email FROM user_auth_providers WHERE user_id = ?').all(userId)) {
      add(row.provider, row.provider_uid);
      add(row.provider, row.provider_email);
      add('email', row.provider_email);
    }
  }
  return identifiers;
}

function deleteFailedAttempts(db, tables, identifiers) {
  if (!tables.has('auth_failed_attempts')) return 0;
  const stmt = db.prepare('DELETE FROM auth_failed_attempts WHERE key_hash = ?');
  let changes = 0;
  for (const entry of identifiers) {
    const [keyType, value] = entry.split('\n');
    // Same hash as unified-auth getAttemptKeyHash().
    const keyHash = crypto.createHash('sha256').update(`${keyType || 'unknown'}:${value.trim().toLowerCase()}`).digest('hex');
    changes += Number(stmt.run(keyHash).changes);
  }
  return changes;
}

function anonymizeFinanceLedger(db, tables, userId, tombstone) {
  if (!tables.has('settings')) return 0;
  const row = db.prepare("SELECT value FROM settings WHERE key = 'finance:ledger'").get();
  if (!row) return 0;
  let ledger;
  try {
    ledger = JSON.parse(row.value);
  } catch {
    return 0;
  }
  if (!ledger || typeof ledger !== 'object') return 0;
  let changed = 0;
  // COINS/DIAMONDS double-entry rows: only the account id changes, amounts
  // and directions stay, so every currency total and other balances hold.
  if (Array.isArray(ledger.entries)) {
    for (const entry of ledger.entries) {
      if (entry && entry.accountId === userId) { entry.accountId = tombstone; changed += 1; }
      if (entry && entry.actorAdminId === userId) { entry.actorAdminId = DELETED_USER; changed += 1; }
    }
  }
  if (Array.isArray(ledger.replays)) {
    ledger.replays = ledger.replays.map((pair) => {
      if (!Array.isArray(pair)) return pair;
      let [key, result] = pair;
      if (typeof key === 'string' && key.includes(userId)) {
        key = key.split(userId).join(tombstone);
        changed += 1;
      }
      const scrubbed = scrubJsonValue(result, userId, tombstone);
      if (scrubbed.changed) { result = scrubbed.value; changed += 1; }
      return [key, result];
    });
  }
  if (changed) {
    db.prepare("UPDATE settings SET value = ? WHERE key = 'finance:ledger'").run(JSON.stringify(ledger));
  }
  return changed;
}

function anonymizeJsonColumn(db, tables, table, column, userId, replacement, whereColumn = null) {
  if (!tables.has(table)) return 0;
  const columns = tableColumns(db, table);
  if (!columns.includes(column)) return 0;
  const rows = whereColumn && columns.includes(whereColumn)
    ? db.prepare(`SELECT rowid AS rid, "${column}" AS val FROM "${table}" WHERE "${whereColumn}" = ?`).all(userId)
    : db.prepare(`SELECT rowid AS rid, "${column}" AS val FROM "${table}" WHERE "${column}" LIKE ? ESCAPE '\\'`).all(`%${escapeLike(userId)}%`);
  const update = db.prepare(`UPDATE "${table}" SET "${column}" = ? WHERE rowid = ?`);
  let changed = 0;
  for (const row of rows) {
    const scrubbed = scrubJsonText(row.val, userId, replacement);
    if (scrubbed.changed) changed += Number(update.run(scrubbed.text, row.rid).changes);
  }
  return changed;
}

function deleteSettingsKeys(db, tables, userId, ownedRoomIds) {
  const result = { deletedKeys: 0, seatsClearedRooms: [], guestGiftsScrubbed: 0 };
  if (!tables.has('settings')) return result;
  const del = db.prepare('DELETE FROM settings WHERE key = ?');
  result.deletedKeys += Number(del.run(`member:${userId}`).changes);
  // role:<room>:<userId> and zego-ban:<room>:<userId>
  result.deletedKeys += Number(
    db.prepare("DELETE FROM settings WHERE (key LIKE 'role:%' OR key LIKE 'zego-ban:%') AND key LIKE ? ESCAPE '\\'")
      .run(`%:${escapeLike(userId)}`).changes,
  );
  for (const roomId of ownedRoomIds) {
    for (const key of [`room:${roomId}`, `seats:${roomId}`, `rooms-config:${roomId}`, `guest-gifts:${roomId}`]) {
      result.deletedKeys += Number(del.run(key).changes);
    }
    result.deletedKeys += Number(
      db.prepare("DELETE FROM settings WHERE key LIKE ? ESCAPE '\\' OR key LIKE ? ESCAPE '\\'")
        .run(`role:${escapeLike(roomId)}:%`, `zego-ban:${escapeLike(roomId)}:%`).changes,
    );
  }
  // seats:<room> maps seat index -> {userID, expires}; drop the user's seats.
  const seatRows = db.prepare("SELECT key, value FROM settings WHERE key LIKE 'seats:%'").all();
  const update = db.prepare('UPDATE settings SET value = ? WHERE key = ?');
  for (const row of seatRows) {
    let seats;
    try { seats = JSON.parse(row.value); } catch { continue; }
    if (!seats || typeof seats !== 'object') continue;
    let changed = false;
    for (const [index, seat] of Object.entries(seats)) {
      if (seat && seat.userID === userId) { delete seats[index]; changed = true; }
    }
    if (changed) {
      update.run(JSON.stringify(seats), row.key);
      result.seatsClearedRooms.push(row.key.slice('seats:'.length));
    }
  }
  // guest-gifts:<room> preview history: anonymize sender/recipient ids.
  const giftRows = db.prepare("SELECT key, value FROM settings WHERE key LIKE 'guest-gifts:%'").all();
  for (const row of giftRows) {
    const scrubbed = scrubJsonText(row.value, userId, DELETED_USER);
    if (scrubbed.changed) {
      update.run(scrubbed.text, row.key);
      result.guestGiftsScrubbed += 1;
    }
  }
  return result;
}

export function deleteLocalAccount(db, userId) {
  const tables = new Set(listTables(db));
  const columnsCache = new Map();
  const columnsOf = (table) => {
    if (!columnsCache.has(table)) columnsCache.set(table, tableColumns(db, table));
    return columnsCache.get(table);
  };
  // Financial history is kept under a random tombstone id so amounts and
  // balances are preserved without staying linkable to the deleted user,
  // and primary keys (gift_operations actor+request_key) cannot collide
  // between two deleted users.
  const tombstone = `deleted-${crypto.randomUUID()}`;
  const deleted = {};
  const anonymized = {};
  let ownedRoomIds = [];
  let seatsClearedRooms = [];

  db.exec('BEGIN IMMEDIATE');
  try {
    const identifiers = collectIdentifiers(db, tables, userId);
    const halaaId = tables.has('users')
      ? db.prepare('SELECT halaa_id FROM users WHERE id = ?').get(userId)?.halaa_id
      : null;

    // Rooms owned by the user are deleted with their memberships/keys;
    // there is no ownership-transfer mechanism to hand them over.
    const owned = new Set();
    if (tables.has('rooms')) {
      for (const row of db.prepare('SELECT room_id FROM rooms WHERE owner_user_id = ?').all(userId)) owned.add(row.room_id);
    }
    if (tables.has('user_rooms')) {
      for (const row of db.prepare('SELECT room_id FROM user_rooms WHERE owner_user_id = ?').all(userId)) owned.add(row.room_id);
    }
    if (tables.has('settings')) {
      for (const row of db.prepare("SELECT key, value FROM settings WHERE key LIKE 'room:%'").all()) {
        try {
          if (JSON.parse(row.value)?.owner === userId) owned.add(row.key.slice('room:'.length));
        } catch { /* ignore malformed room record */ }
      }
    }
    ownedRoomIds = [...owned];
    for (const roomId of ownedRoomIds) {
      for (const table of ['room_members', 'room_roles', 'room_permissions', 'gift_admissions']) {
        if (tables.has(table) && columnsOf(table).includes('room_id')) {
          deleted[`${table}_owned_rooms`] = (deleted[`${table}_owned_rooms`] || 0)
            + Number(db.prepare(`DELETE FROM "${table}" WHERE room_id = ?`).run(roomId).changes);
        }
      }
    }
    if (tables.has('rooms')) {
      deleted.rooms = Number(db.prepare('DELETE FROM rooms WHERE owner_user_id = ?').run(userId).changes);
    }
    if (tables.has('user_rooms')) {
      deleted.user_rooms = Number(db.prepare('DELETE FROM user_rooms WHERE owner_user_id = ?').run(userId).changes);
    }

    for (const [table, columns] of DELETE_ROWS) {
      if (!tables.has(table)) continue;
      const present = columns.filter((column) => columnsOf(table).includes(column));
      if (!present.length) continue;
      const where = present.map((column) => `"${column}" = ?`).join(' OR ');
      deleted[table] = Number(db.prepare(`DELETE FROM "${table}" WHERE ${where}`).run(...present.map(() => userId)).changes);
    }
    // Every auth_* table keyed by user_id: credentials, linked accounts,
    // sessions, devices, verification codes, login logs, restrictions,
    // security notifications, recovery requests, and future additions.
    for (const table of tables) {
      if (!table.startsWith('auth_') || deleted[table] !== undefined) continue;
      if (!columnsOf(table).includes('user_id')) continue;
      deleted[table] = Number(db.prepare(`DELETE FROM "${table}" WHERE user_id = ?`).run(userId).changes);
    }
    // Rows keyed only by the public halaa_id, if any drifted from user_id.
    if (halaaId) {
      for (const table of ['linked_accounts', 'room_members', 'user_badges', 'user_experience', 'user_sessions', 'wallets']) {
        if (tables.has(table) && columnsOf(table).includes('halaa_id')) {
          deleted[`${table}_by_halaa_id`] = Number(
            db.prepare(`DELETE FROM "${table}" WHERE halaa_id = ?`).run(halaaId).changes,
          );
        }
      }
    }
    deleted.auth_failed_attempts = deleteFailedAttempts(db, tables, identifiers);

    if (tables.has('audit_logs') && columnsOf('audit_logs').includes('ip_address')) {
      anonymized['audit_logs.ip_address'] = Number(
        db.prepare('UPDATE audit_logs SET ip_address = NULL WHERE actor_id = ?').run(userId).changes,
      );
    }
    for (const [table, columns] of ANONYMIZE_REFS) {
      if (!tables.has(table)) continue;
      for (const column of columns) {
        if (!columnsOf(table).includes(column)) continue;
        const changes = Number(
          db.prepare(`UPDATE "${table}" SET "${column}" = ? WHERE "${column}" = ?`).run(DELETED_USER, userId).changes,
        );
        if (changes) anonymized[`${table}.${column}`] = changes;
      }
    }
    anonymized['audit_logs.before_json'] = anonymizeJsonColumn(db, tables, 'audit_logs', 'before_json', userId, DELETED_USER);
    anonymized['audit_logs.after_json'] = anonymizeJsonColumn(db, tables, 'audit_logs', 'after_json', userId, DELETED_USER);
    anonymized['auth_merge_audit_logs.details_json'] = anonymizeJsonColumn(db, tables, 'auth_merge_audit_logs', 'details_json', userId, DELETED_USER);

    // GOLD wallet history + ledger: anonymize, never delete, so the
    // double-entry sums and other users' balances are unchanged.
    if (tables.has('wallet_transactions')) {
      for (const column of ['from_user_id', 'to_user_id', 'admin_actor_id']) {
        if (!columnsOf('wallet_transactions').includes(column)) continue;
        anonymized[`wallet_transactions.${column}`] = Number(
          db.prepare(`UPDATE wallet_transactions SET "${column}" = ? WHERE "${column}" = ?`).run(tombstone, userId).changes,
        );
      }
      anonymized['wallet_transactions.metadata_json'] = anonymizeJsonColumn(db, tables, 'wallet_transactions', 'metadata_json', userId, tombstone);
    }
    if (tables.has('ledger_entries') && columnsOf('ledger_entries').includes('account_code')) {
      anonymized['ledger_entries.account_code'] = Number(
        db.prepare('UPDATE ledger_entries SET account_code = ? WHERE account_code = ?')
          .run(`WALLET:${tombstone}`, `WALLET:${userId}`).changes,
      );
    }
    // COINS/DIAMONDS ledger + gift commerce history.
    anonymized['settings.finance:ledger'] = anonymizeFinanceLedger(db, tables, userId, tombstone);
    if (tables.has('gift_operations')) {
      anonymized['gift_operations.actor'] = Number(
        db.prepare('UPDATE gift_operations SET actor = ? WHERE actor = ?').run(tombstone, userId).changes,
      );
      anonymized['gift_operations.result'] = anonymizeJsonColumn(db, tables, 'gift_operations', 'result', userId, tombstone);
      anonymized['gift_operations.fingerprint'] = anonymizeJsonColumn(db, tables, 'gift_operations', 'fingerprint', userId, tombstone);
    }
    anonymized['gift_events.envelope'] = anonymizeJsonColumn(db, tables, 'gift_events', 'envelope', userId, tombstone);
    if (tables.has('gift_store_archive')) {
      for (const column of ['owner', 'target']) {
        if (!columnsOf('gift_store_archive').includes(column)) continue;
        anonymized[`gift_store_archive.${column}`] = Number(
          db.prepare(`UPDATE gift_store_archive SET "${column}" = ? WHERE "${column}" = ?`).run(tombstone, userId).changes,
        );
      }
      anonymized['gift_store_archive.record'] = anonymizeJsonColumn(db, tables, 'gift_store_archive', 'record', userId, tombstone);
    }
    anonymized['dynamic_rule_idempotency.response_payload'] = anonymizeJsonColumn(db, tables, 'dynamic_rule_idempotency', 'response_payload', userId, tombstone);
    anonymized['gifts_store_state.payload'] = anonymizeJsonColumn(db, tables, 'gifts_store_state', 'payload', userId, tombstone);

    const settingsResult = deleteSettingsKeys(db, tables, userId, ownedRoomIds);
    deleted.settings_keys = settingsResult.deletedKeys;
    anonymized['settings.guest-gifts'] = settingsResult.guestGiftsScrubbed;
    seatsClearedRooms = settingsResult.seatsClearedRooms;

    deleted.users = tables.has('users')
      ? Number(db.prepare('DELETE FROM users WHERE id = ?').run(userId).changes)
      : 0;
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { deleted, anonymized, ownedRoomIds, seatsClearedRooms };
}

async function deleteSupabaseAuthUser({ supabaseUrl, serviceRoleKey, userId, fetchImpl }) {
  const base = String(supabaseUrl).replace(/\/+$/, '');
  const response = await fetchImpl(`${base}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(10000),
  });
  if (response.status === 404) return 'already_deleted';
  if (response.status >= 200 && response.status < 300) return 'deleted';
  throw Object.assign(new Error(`Supabase Auth deletion failed with status ${response.status}`), {
    code: 'ACCOUNT_DELETION_SUPABASE_PENDING',
    statusCode: 502,
    pending: true,
    localDeleted: true,
    supabaseStatus: response.status,
  });
}

/**
 * Delete an account end to end.
 * options: { supabaseUrl, serviceRoleKey, supabaseUser = true, fetchImpl }
 * - Without SUPABASE_SERVICE_ROLE_KEY (or URL) nothing is deleted and a
 *   503 ACCOUNT_DELETION_NOT_CONFIGURED error is thrown: no false success.
 * - Local data is deleted first; if the Supabase Admin API then fails, a
 *   502 ACCOUNT_DELETION_SUPABASE_PENDING error reports the pending state
 *   and the still-valid Supabase session can retry the whole request
 *   (local deletion is idempotent).
 * - supabaseUser=false is for identities that never existed in Supabase
 *   Auth (central-admin sessions); only local data is removed.
 */
export async function deleteAccount(db, userId, options = {}) {
  if (!userId || typeof userId !== 'string') {
    throw Object.assign(new Error('userId required'), { code: 'USER_REQUIRED', statusCode: 400 });
  }
  const supabaseUser = options.supabaseUser !== false;
  const supabaseUrl = typeof options.supabaseUrl === 'string' ? options.supabaseUrl.trim() : '';
  const serviceRoleKey = typeof options.serviceRoleKey === 'string' ? options.serviceRoleKey.trim() : '';
  if (supabaseUser && (!supabaseUrl || !serviceRoleKey)) {
    throw Object.assign(
      new Error('Account deletion is not configured: SUPABASE_SERVICE_ROLE_KEY is missing on the server'),
      { code: 'ACCOUNT_DELETION_NOT_CONFIGURED', statusCode: 503, pending: true, localDeleted: false },
    );
  }
  const local = deleteLocalAccount(db, userId);
  if (!supabaseUser) {
    return { ok: true, status: 'deleted', supabase: 'not_applicable', ...local };
  }
  let supabase;
  try {
    supabase = await deleteSupabaseAuthUser({
      supabaseUrl,
      serviceRoleKey,
      userId,
      fetchImpl: options.fetchImpl || fetch,
    });
  } catch (error) {
    if (error?.code === 'ACCOUNT_DELETION_SUPABASE_PENDING') {
      error.local = local;
      throw error;
    }
    throw Object.assign(new Error('Supabase Auth deletion could not be completed'), {
      code: 'ACCOUNT_DELETION_SUPABASE_PENDING',
      statusCode: 502,
      pending: true,
      localDeleted: true,
      local,
      cause: error,
    });
  }
  return { ok: true, status: 'deleted', supabase, ...local };
}
