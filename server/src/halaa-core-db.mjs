import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';

const nowIso = () => new Date().toISOString();
const genId = (prefix) => `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
const toNum = (val, fallback = 0) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};
const safeJsonParse = (str, fallback) => {
  if (!str) return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
};

function tableExists(db, tableName) {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName);
  return Boolean(row);
}

const txDepthMap = new WeakMap();
function runInTransaction(db, fn) {
const depth = txDepthMap.get(db) || 0;
const isNested = depth > 0 || db.isTransaction === true;
const sp = `sp_halaa_${depth}`;
db.exec(isNested ? `SAVEPOINT ${sp};` : 'BEGIN IMMEDIATE;');
txDepthMap.set(db, depth + 1);
try {
const result = fn();
db.exec(isNested ? `RELEASE SAVEPOINT ${sp};` : 'COMMIT;');
return result;
} catch (err) {
try {
db.exec(isNested ? `ROLLBACK TO SAVEPOINT ${sp}; RELEASE SAVEPOINT ${sp};` : 'ROLLBACK;');
} catch {}
throw err;
} finally {
txDepthMap.set(db, depth);
}
}

function getNextHalaaNumber(db) {
  const rows = db
    .prepare("SELECT halaa_id FROM users WHERE halaa_id LIKE 'HL-%'")
    .all();
  let maxNum = 100000;
  for (const r of rows) {
    const m = String(r.halaa_id || '').match(/^HL-(\d+)$/);
    if (m) {
      const n = Number(m[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return maxNum + 1;
}

function formatHalaaId(num) {
  return `HL-${num}`;
}

const DEFAULT_BADGES = [
  { badge_code: 'VIP_GOLD', name_ar: 'عضوية ذهبية VIP', icon: '👑', price_gold: 500, is_permanent: 0, duration_days: 30 },
  { badge_code: 'FOUNDER', name_ar: 'مؤسس هلا', icon: '🛡️', price_gold: 0, is_permanent: 1, duration_days: null },
  { badge_code: 'ROYAL_CROWN', name_ar: 'التاج الملكي', icon: '💎', price_gold: 2000, is_permanent: 1, duration_days: null },
  { badge_code: 'VOICE_STAR', name_ar: 'نجم الصوت', icon: '🎙️', price_gold: 300, is_permanent: 0, duration_days: 15 },
  { badge_code: 'SUPPORTER', name_ar: 'داعم مميز', icon: '🌟', price_gold: 150, is_permanent: 0, duration_days: 7 }
];

const DEFAULT_GIFTS = [
  { gift_code: 'ROSE', name_ar: 'وردة حمراء', icon: '🌹', price_gold: 10, xp_value: 10 },
  { gift_code: 'HEART', name_ar: 'قلب ذهبي', icon: '💛', price_gold: 50, xp_value: 50 },
  { gift_code: 'CROWN', name_ar: 'تاج الفخامة', icon: '👑', price_gold: 200, xp_value: 250 },
  { gift_code: 'SPORT_CAR', name_ar: 'سيارة رياضية', icon: '🏎️', price_gold: 1000, xp_value: 1200 },
  { gift_code: 'CASTLE', name_ar: 'قصر الأحلام', icon: '🏰', price_gold: 5000, xp_value: 6500 }
];

const DEFAULT_LEVELS = [
  { level_number: 1, title_ar: 'مبتدئ', min_xp: 0, max_rooms: 1, max_mics: 4, badge_color: '#94a3b8', reward_gold: 0, reward_badge_code: null },
  { level_number: 2, title_ar: 'نشيط', min_xp: 100, max_rooms: 1, max_mics: 6, badge_color: '#38bdf8', reward_gold: 50, reward_badge_code: null },
  { level_number: 3, title_ar: 'متفاعل', min_xp: 500, max_rooms: 2, max_mics: 8, badge_color: '#34d399', reward_gold: 100, reward_badge_code: null },
  { level_number: 4, title_ar: 'مميز', min_xp: 1500, max_rooms: 3, max_mics: 10, badge_color: '#a78bfa', reward_gold: 250, reward_badge_code: 'SUPPORTER' },
  { level_number: 5, title_ar: 'نجم الغرف', min_xp: 4000, max_rooms: 5, max_mics: 12, badge_color: '#f59e0b', reward_gold: 500, reward_badge_code: 'VOICE_STAR' },
  { level_number: 6, title_ar: 'أسطوري', min_xp: 10000, max_rooms: 8, max_mics: 16, badge_color: '#ef4444', reward_gold: 1000, reward_badge_code: 'VIP_GOLD' }
];

export function initHalaaCoreDb(dbOrPath) {
  const db = typeof dbOrPath === 'string' ? new DatabaseSync(dbOrPath) : dbOrPath;
  db.exec('PRAGMA foreign_keys = ON;');

  // Ensure base tables exist when initialized standalone (non-destructive)
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE,
      display_name TEXT,
      email TEXT,
      phone TEXT,
      facebook_id TEXT,
      google_id TEXT,
      gmail_email TEXT,
      gender TEXT,
      country_code TEXT,
      country_name TEXT,
      level INTEGER NOT NULL DEFAULT 1,
      xp INTEGER NOT NULL DEFAULT 0,
      role TEXT NOT NULL DEFAULT 'user',
      status TEXT NOT NULL DEFAULT 'active',
      last_ip TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS user_levels (
      level_number INTEGER PRIMARY KEY,
      title_ar TEXT NOT NULL,
      min_xp INTEGER NOT NULL DEFAULT 0,
      max_rooms INTEGER NOT NULL DEFAULT 1,
      max_mics INTEGER NOT NULL DEFAULT 4,
      badge_color TEXT NOT NULL DEFAULT '#94a3b8'
    );
  `);

  try {
    db.exec('ALTER TABLE users ADD COLUMN halaa_id TEXT;');
  } catch {
    // column already exists
  }
  try {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_halaa_id ON users(halaa_id);');
  } catch {
    // index already exists
  }
  try {
    db.exec('ALTER TABLE user_levels ADD COLUMN reward_gold INTEGER NOT NULL DEFAULT 0;');
  } catch {
    // column already exists
  }
  try {
    db.exec('ALTER TABLE user_levels ADD COLUMN reward_badge_code TEXT;');
  } catch {
    // column already exists
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS linked_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      halaa_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      provider_account_id TEXT NOT NULL,
      provider_email TEXT,
      verified INTEGER NOT NULL DEFAULT 1,
      linked_at TEXT NOT NULL,
      UNIQUE(provider, provider_account_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_linked_accounts_user_id ON linked_accounts(user_id);
    CREATE INDEX IF NOT EXISTS idx_linked_accounts_halaa_id ON linked_accounts(halaa_id);

    CREATE TABLE IF NOT EXISTS account_merge_requests (
      merge_id TEXT PRIMARY KEY,
      source_user_id TEXT NOT NULL,
      target_user_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      conflict_summary_json TEXT NOT NULL DEFAULT '{}',
      verified_by TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      FOREIGN KEY (source_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_merge_req_source ON account_merge_requests(source_user_id);
    CREATE INDEX IF NOT EXISTS idx_merge_req_target ON account_merge_requests(target_user_id);
    CREATE INDEX IF NOT EXISTS idx_merge_req_status ON account_merge_requests(status);

    CREATE TABLE IF NOT EXISTS user_sessions (
      session_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      halaa_id TEXT NOT NULL,
      device_id TEXT,
      device_name TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_user_sessions_halaa_id ON user_sessions(halaa_id);

    CREATE TABLE IF NOT EXISTS wallets (
      wallet_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      halaa_id TEXT NOT NULL UNIQUE,
      gold_balance REAL NOT NULL DEFAULT 0 CHECK (gold_balance >= 0),
      locked_balance REAL NOT NULL DEFAULT 0 CHECK (locked_balance >= 0),
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON wallets(user_id);
    CREATE INDEX IF NOT EXISTS idx_wallets_halaa_id ON wallets(halaa_id);

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      tx_id TEXT PRIMARY KEY,
      idempotency_key TEXT UNIQUE,
      tx_type TEXT NOT NULL,
      from_user_id TEXT,
      to_user_id TEXT,
      amount REAL NOT NULL CHECK (amount >= 0),
      balance_before REAL NOT NULL,
      balance_after REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      reason TEXT,
      admin_actor_id TEXT,
      room_id TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wallet_tx_from ON wallet_transactions(from_user_id);
    CREATE INDEX IF NOT EXISTS idx_wallet_tx_to ON wallet_transactions(to_user_id);
    CREATE INDEX IF NOT EXISTS idx_wallet_tx_type ON wallet_transactions(tx_type);
    CREATE INDEX IF NOT EXISTS idx_wallet_tx_created ON wallet_transactions(created_at);

    CREATE TABLE IF NOT EXISTS ledger_entries (
      entry_id TEXT PRIMARY KEY,
      tx_id TEXT NOT NULL,
      account_code TEXT NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
      amount REAL NOT NULL CHECK (amount >= 0),
      balance_after REAL NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (tx_id) REFERENCES wallet_transactions(tx_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_ledger_tx_id ON ledger_entries(tx_id);
    CREATE INDEX IF NOT EXISTS idx_ledger_account_code ON ledger_entries(account_code);
    CREATE INDEX IF NOT EXISTS idx_ledger_created_at ON ledger_entries(created_at);

    CREATE TABLE IF NOT EXISTS user_experience (
      user_id TEXT PRIMARY KEY,
      halaa_id TEXT NOT NULL,
      xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
      level INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
      last_upgraded_at TEXT,
      history_json TEXT NOT NULL DEFAULT '[]',
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_user_exp_halaa_id ON user_experience(halaa_id);
    CREATE INDEX IF NOT EXISTS idx_user_exp_level ON user_experience(level);

    CREATE TABLE IF NOT EXISTS badges (
      badge_code TEXT PRIMARY KEY,
      name_ar TEXT NOT NULL,
      icon TEXT NOT NULL,
      price_gold REAL NOT NULL DEFAULT 0 CHECK (price_gold >= 0),
      is_permanent INTEGER NOT NULL DEFAULT 0,
      duration_days INTEGER,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_badges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      halaa_id TEXT NOT NULL,
      badge_code TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'purchase',
      granted_by TEXT,
      expires_at TEXT,
      revoked INTEGER NOT NULL DEFAULT 0,
      revoked_by TEXT,
      acquired_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (badge_code) REFERENCES badges(badge_code) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_user_badges_user_id ON user_badges(user_id);
    CREATE INDEX IF NOT EXISTS idx_user_badges_code ON user_badges(badge_code);

    CREATE TABLE IF NOT EXISTS gifts (
      gift_code TEXT PRIMARY KEY,
      name_ar TEXT NOT NULL,
      icon TEXT NOT NULL,
      price_gold REAL NOT NULL CHECK (price_gold >= 0),
      xp_value INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rooms (
      room_id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      owner_halaa_id TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'general',
      privacy TEXT NOT NULL DEFAULT 'public',
      max_members INTEGER NOT NULL DEFAULT 20,
      mic_count INTEGER NOT NULL DEFAULT 8,
      room_level INTEGER NOT NULL DEFAULT 1,
      subscription_plan TEXT DEFAULT 'free',
      subscription_start TEXT,
      subscription_end TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_rooms_owner_user ON rooms(owner_user_id);
    CREATE INDEX IF NOT EXISTS idx_rooms_owner_halaa ON rooms(owner_halaa_id);
    CREATE INDEX IF NOT EXISTS idx_rooms_status ON rooms(status);

    CREATE TABLE IF NOT EXISTS room_members (
      room_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      halaa_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      can_speak INTEGER NOT NULL DEFAULT 1,
      can_chat INTEGER NOT NULL DEFAULT 1,
      banned INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (room_id, user_id),
      FOREIGN KEY (room_id) REFERENCES rooms(room_id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_room_members_user_id ON room_members(user_id);

    CREATE TABLE IF NOT EXISTS room_roles (
      room_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      assigned_by TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (room_id, user_id),
      FOREIGN KEY (room_id) REFERENCES rooms(room_id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_room_roles_user_id ON room_roles(user_id);

    CREATE TABLE IF NOT EXISTS audit_logs (
      log_id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL DEFAULT 'system',
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      before_json TEXT,
      after_json TEXT,
      reason TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON audit_logs(target_type, target_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
  `);

  const roomColumns = new Set(db.prepare('PRAGMA table_info(rooms)').all().map((column) => column.name));
  if (!roomColumns.has('description')) db.exec("ALTER TABLE rooms ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  if (!roomColumns.has('max_members')) db.exec('ALTER TABLE rooms ADD COLUMN max_members INTEGER NOT NULL DEFAULT 20');

  const now = nowIso();
  const insertBadge = db.prepare(`
    INSERT OR IGNORE INTO badges (badge_code, name_ar, icon, price_gold, is_permanent, duration_days, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `);
  for (const b of DEFAULT_BADGES) {
    insertBadge.run(b.badge_code, b.name_ar, b.icon, b.price_gold, b.is_permanent, b.duration_days, now);
  }

  const insertGift = db.prepare(`
    INSERT OR IGNORE INTO gifts (gift_code, name_ar, icon, price_gold, xp_value, active, created_at)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `);
  for (const g of DEFAULT_GIFTS) {
    insertGift.run(g.gift_code, g.name_ar, g.icon, g.price_gold, g.xp_value, now);
  }

  const insertLevel = db.prepare(`
    INSERT OR IGNORE INTO user_levels (level_number, title_ar, min_xp, max_rooms, max_mics, badge_color, reward_gold, reward_badge_code)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const lvl of DEFAULT_LEVELS) {
    insertLevel.run(
      lvl.level_number,
      lvl.title_ar,
      lvl.min_xp,
      lvl.max_rooms,
      lvl.max_mics,
      lvl.badge_color,
      lvl.reward_gold,
      lvl.reward_badge_code
    );
  }

  return db;
}

export function writeAuditLog(db, entry) {
  const logId = entry.log_id || genId('log');
  const createdAt = entry.created_at || nowIso();
  db.prepare(`
    INSERT INTO audit_logs (
      log_id, actor_id, actor_role, action, target_type, target_id,
      before_json, after_json, reason, ip_address, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    logId,
    entry.actor_id || 'system',
    entry.actor_role || 'system',
    entry.action,
    entry.target_type,
    String(entry.target_id),
    entry.before_json ? (typeof entry.before_json === 'string' ? entry.before_json : JSON.stringify(entry.before_json)) : null,
    entry.after_json ? (typeof entry.after_json === 'string' ? entry.after_json : JSON.stringify(entry.after_json)) : null,
    entry.reason || null,
    entry.ip_address || null,
    createdAt
  );
  return db.prepare('SELECT * FROM audit_logs WHERE log_id = ?').get(logId);
}

export function migrateLegacyData(db) {
  return runInTransaction(db, () => {
    const now = nowIso();
    let nextNum = getNextHalaaNumber(db);
    let usersMigrated = 0;
    let walletsCreated = 0;
    let experienceCreated = 0;
    let identitiesMigrated = 0;
    let roomsMigrated = 0;

    const users = db.prepare('SELECT * FROM users').all();
    const updateHalaa = db.prepare('UPDATE users SET halaa_id = ?, updated_at = ? WHERE id = ?');
    const insertWallet = db.prepare(`
      INSERT OR IGNORE INTO wallets (wallet_id, user_id, halaa_id, gold_balance, locked_balance, updated_at)
      VALUES (?, ?, ?, 0, 0, ?)
    `);
    const insertExp = db.prepare(`
      INSERT OR IGNORE INTO user_experience (user_id, halaa_id, xp, level, last_upgraded_at, history_json)
      VALUES (?, ?, ?, ?, NULL, '[]')
    `);
    const insertLinked = db.prepare(`
      INSERT OR IGNORE INTO linked_accounts (id, user_id, halaa_id, provider, provider_account_id, provider_email, verified, linked_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    `);

    for (const u of users) {
      let halaaId = u.halaa_id;
      if (!halaaId) {
        halaaId = formatHalaaId(nextNum++);
        updateHalaa.run(halaaId, now, u.id);
        usersMigrated++;
      }

      const wRes = insertWallet.run(genId('wal'), u.id, halaaId, now);
      if (wRes.changes > 0) walletsCreated++;

      const eRes = insertExp.run(u.id, halaaId, toNum(u.xp, 0), Math.max(1, toNum(u.level, 1)));
      if (eRes.changes > 0) experienceCreated++;

      if (u.google_id) {
        const res = insertLinked.run(genId('lnk'), u.id, halaaId, 'google', String(u.google_id), u.gmail_email || u.email || null, now);
        if (res.changes > 0) identitiesMigrated++;
      }
      if (u.facebook_id) {
        const res = insertLinked.run(genId('lnk'), u.id, halaaId, 'facebook', String(u.facebook_id), u.email || null, now);
        if (res.changes > 0) identitiesMigrated++;
      }
      if (u.email) {
        const res = insertLinked.run(genId('lnk'), u.id, halaaId, 'email', String(u.email).toLowerCase(), u.email, now);
        if (res.changes > 0) identitiesMigrated++;
      }
      if (u.phone) {
        const res = insertLinked.run(genId('lnk'), u.id, halaaId, 'phone', String(u.phone), null, now);
        if (res.changes > 0) identitiesMigrated++;
      }
    }

    if (tableExists(db, 'user_auth_providers')) {
      const legacyProviders = db.prepare('SELECT * FROM user_auth_providers').all();
      for (const lp of legacyProviders) {
        const owner = db.prepare('SELECT id, halaa_id FROM users WHERE id = ?').get(lp.user_id);
        if (!owner || !owner.halaa_id) continue;
        const res = insertLinked.run(
          genId('lnk'),
          owner.id,
          owner.halaa_id,
          String(lp.provider).toLowerCase(),
          String(lp.provider_uid),
          lp.provider_email || null,
          lp.linked_at || now
        );
        if (res.changes > 0) identitiesMigrated++;
      }
    }

    if (tableExists(db, 'user_rooms')) {
      const legacyRooms = db.prepare('SELECT * FROM user_rooms').all();
      const insertRoom = db.prepare(`
        INSERT OR IGNORE INTO rooms (
          room_id, owner_user_id, owner_halaa_id, title_ar, category, privacy,
          mic_count, room_level, subscription_plan, subscription_start, subscription_end,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'public', ?, ?, 'free', NULL, NULL, ?, ?, ?)
      `);
      const insertMember = db.prepare(`
        INSERT OR IGNORE INTO room_members (room_id, user_id, halaa_id, role, can_speak, can_chat, banned, joined_at)
        VALUES (?, ?, ?, 'owner', 1, 1, 0, ?)
      `);
      const insertRole = db.prepare(`
        INSERT OR IGNORE INTO room_roles (room_id, user_id, role, assigned_by, updated_at)
        VALUES (?, ?, 'owner', ?, ?)
      `);

      for (const lr of legacyRooms) {
        const owner = db.prepare('SELECT id, halaa_id FROM users WHERE id = ?').get(lr.owner_user_id);
        if (!owner || !owner.halaa_id) continue;
        const rRes = insertRoom.run(
          lr.room_id,
          owner.id,
          owner.halaa_id,
          lr.title_ar || 'غرفة صوتية',
          lr.category || 'general',
          toNum(lr.mic_count, 8),
          toNum(lr.room_level, 1),
          lr.status || 'active',
          lr.created_at || now,
          lr.updated_at || now
        );
        if (rRes.changes > 0) roomsMigrated++;
        insertMember.run(lr.room_id, owner.id, owner.halaa_id, lr.created_at || now);
        insertRole.run(lr.room_id, owner.id, owner.id, lr.updated_at || now);
      }
    }

    return {
      usersMigrated,
      walletsCreated,
      experienceCreated,
      identitiesMigrated,
      roomsMigrated
    };
  });
}

export function ensureHalaaIdentity(db, input = {}) {
  return runInTransaction(db, () => {
    const now = nowIso();
    let user = null;

    if (input.user_id) {
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(input.user_id);
    }
    if (!user && input.halaa_id) {
      user = db.prepare('SELECT * FROM users WHERE halaa_id = ?').get(input.halaa_id);
    }
    if (!user && input.provider && input.provider_account_id) {
      const linked = db
        .prepare('SELECT user_id FROM linked_accounts WHERE provider = ? AND provider_account_id = ?')
        .get(String(input.provider).toLowerCase(), String(input.provider_account_id));
      if (linked) {
        user = db.prepare('SELECT * FROM users WHERE id = ?').get(linked.user_id);
      }
    }
    if (!user && input.email) {
      user = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(input.email);
    }
    if (!user && input.phone) {
      user = db.prepare('SELECT * FROM users WHERE phone = ?').get(input.phone);
    }

    if (!user) {
      const userId = input.user_id || genId('usr');
      const halaaId = input.halaa_id || formatHalaaId(getNextHalaaNumber(db));
      const username = input.username || `halaa_${halaaId.replace('HL-', '')}`;
      db.prepare(`
        INSERT INTO users (
          id, halaa_id, username, display_name, email, phone,
          level, xp, role, status, created_at, updated_at, last_login_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, 'active', ?, ?, ?)
      `).run(
        userId,
        halaaId,
        username,
        input.display_name || username,
        input.email || null,
        input.phone || null,
        input.role || 'user',
        now,
        now,
        now
      );
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    } else if (!user.halaa_id) {
      const halaaId = formatHalaaId(getNextHalaaNumber(db));
      db.prepare('UPDATE users SET halaa_id = ?, updated_at = ? WHERE id = ?').run(halaaId, now, user.id);
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    }

    db.prepare(`
      INSERT OR IGNORE INTO wallets (wallet_id, user_id, halaa_id, gold_balance, locked_balance, updated_at)
      VALUES (?, ?, ?, 0, 0, ?)
    `).run(genId('wal'), user.id, user.halaa_id, now);

    db.prepare(`
      INSERT OR IGNORE INTO user_experience (user_id, halaa_id, xp, level, last_upgraded_at, history_json)
      VALUES (?, ?, ?, ?, NULL, '[]')
    `).run(user.id, user.halaa_id, toNum(user.xp, 0), Math.max(1, toNum(user.level, 1)));

    if (input.provider && input.provider_account_id) {
      db.prepare(`
        INSERT OR IGNORE INTO linked_accounts (
          id, user_id, halaa_id, provider, provider_account_id, provider_email, verified, linked_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
      `).run(
        genId('lnk'),
        user.id,
        user.halaa_id,
        String(input.provider).toLowerCase(),
        String(input.provider_account_id),
        input.provider_email || input.email || null,
        now
      );
    }

    return user;
  });
}

export function loginWithIdentity(db, input = {}) {
  const user = ensureHalaaIdentity(db, input);
  const now = nowIso();
  const sessionId = genId('sess');

  db.prepare('UPDATE users SET last_login_at = ?, last_ip = COALESCE(?, last_ip), updated_at = ? WHERE id = ?')
    .run(now, input.ip_address || null, now, user.id);

  db.prepare(`
    INSERT INTO user_sessions (
      session_id, user_id, halaa_id, device_id, device_name, ip_address, created_at, last_seen_at, revoked
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
  `).run(
    sessionId,
    user.id,
    user.halaa_id,
    input.device_id || null,
    input.device_name || null,
    input.ip_address || null,
    now,
    now
  );

  const session = db.prepare('SELECT * FROM user_sessions WHERE session_id = ?').get(sessionId);
  const profile = getMeProfile(db, user.id);
  return { user, session, profile };
}

export function linkExternalAccount(db, input) {
  const { user_id, provider, provider_account_id, provider_email = null, verified = 1 } = input || {};
  if (!user_id || !provider || !provider_account_id) {
    throw new Error('user_id, provider, and provider_account_id are required');
  }
  const normProvider = String(provider).toLowerCase();
  const normAcctId = String(provider_account_id);

  return runInTransaction(db, () => {
    const user = ensureHalaaIdentity(db, { user_id });
    const existing = db
      .prepare('SELECT * FROM linked_accounts WHERE provider = ? AND provider_account_id = ?')
      .get(normProvider, normAcctId);

    if (existing && existing.user_id !== user.id) {
      const mergeId = genId('mrg');
      const now = nowIso();
      db.prepare(`
        INSERT INTO account_merge_requests (
          merge_id, source_user_id, target_user_id, provider, status, conflict_summary_json, verified_by, created_at, resolved_at
        ) VALUES (?, ?, ?, ?, 'pending', ?, NULL, ?, NULL)
      `).run(
        mergeId,
        existing.user_id,
        user.id,
        normProvider,
        JSON.stringify({ provider: normProvider, provider_account_id: normAcctId }),
        now
      );
      return {
        linked: false,
        conflict: true,
        merge_request: db.prepare('SELECT * FROM account_merge_requests WHERE merge_id = ?').get(mergeId)
      };
    }

    if (existing && existing.user_id === user.id) {
      return { linked: true, conflict: false, account: existing };
    }

    const id = genId('lnk');
    const now = nowIso();
    db.prepare(`
      INSERT INTO linked_accounts (
        id, user_id, halaa_id, provider, provider_account_id, provider_email, verified, linked_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, user.id, user.halaa_id, normProvider, normAcctId, provider_email, verified ? 1 : 0, now);

    return {
      linked: true,
      conflict: false,
      account: db.prepare('SELECT * FROM linked_accounts WHERE id = ?').get(id)
    };
  });
}

export function unlinkExternalAccount(db, input) {
  const { user_id, provider, provider_account_id } = input || {};
  if (!user_id || !provider) {
    throw new Error('user_id and provider are required');
  }
  const normProvider = String(provider).toLowerCase();
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM linked_accounts WHERE user_id = ?').get(user_id);
  if ((countRow?.cnt || 0) <= 1) {
    throw new Error('Cannot unlink the last remaining identity method');
  }

  let res;
  if (provider_account_id) {
    res = db
      .prepare('DELETE FROM linked_accounts WHERE user_id = ? AND provider = ? AND provider_account_id = ?')
      .run(user_id, normProvider, String(provider_account_id));
  } else {
    res = db
      .prepare('DELETE FROM linked_accounts WHERE user_id = ? AND provider = ?')
      .run(user_id, normProvider);
  }
  return { unlinked: res.changes > 0, changes: res.changes };
}

export function getMeProfile(db, userId) {
  const user = db.prepare('SELECT * FROM users WHERE id = ? OR halaa_id = ?').get(userId, userId);
  if (!user) return null;

  const wallet = getWalletBalance(db, user.id);
  const experience = getLevelProgress(db, user.id);
  const linked_accounts = db
    .prepare('SELECT * FROM linked_accounts WHERE user_id = ? ORDER BY linked_at ASC')
    .all(user.id);
  const badges = getUserBadges(db, user.id);
  const rooms = getUserRooms(db, user.id);

  return {
    user,
    halaa_id: user.halaa_id,
    wallet,
    experience,
    linked_accounts,
    badges,
    rooms
  };
}

export function getWalletBalance(db, userId) {
  const user = ensureHalaaIdentity(db, { user_id: userId });
  return db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(user.id);
}

export function getWalletTransactions(db, userId, limit = 50, offset = 0) {
  const safeLimit = Math.max(1, Math.min(500, toNum(limit, 50)));
  const safeOffset = Math.max(0, toNum(offset, 0));
  return db
    .prepare(`
      SELECT * FROM wallet_transactions
      WHERE from_user_id = ? OR to_user_id = ?
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `)
    .all(userId, userId, safeLimit, safeOffset);
}

export function transferGold(db, input) {
  const {
    from_user_id,
    to_user_id,
    amount,
    reason = 'transfer',
    room_id = null,
    idempotency_key = null,
    metadata = {}
  } = input || {};

  const numAmount = toNum(amount, 0);
  if (!from_user_id || !to_user_id) {
    throw new Error('from_user_id and to_user_id are required');
  }
  if (from_user_id === to_user_id) {
    throw new Error('Cannot transfer gold to the same user');
  }
  if (numAmount <= 0) {
    throw new Error('Transfer amount must be greater than 0');
  }

  return runInTransaction(db, () => {
    if (idempotency_key) {
      const existingTx = db
        .prepare('SELECT * FROM wallet_transactions WHERE idempotency_key = ?')
        .get(idempotency_key);
      if (existingTx) {
        return { transaction: existingTx, idempotent: true };
      }
    }

    const sender = ensureHalaaIdentity(db, { user_id: from_user_id });
    const receiver = ensureHalaaIdentity(db, { user_id: to_user_id });

    const senderWallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(sender.id);
    const receiverWallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(receiver.id);

    if (senderWallet.gold_balance < numAmount) {
      throw new Error('Insufficient gold balance');
    }

    const now = nowIso();
    const senderBefore = senderWallet.gold_balance;
    const senderAfter = senderBefore - numAmount;
    const receiverAfter = receiverWallet.gold_balance + numAmount;

    db.prepare('UPDATE wallets SET gold_balance = ?, updated_at = ? WHERE user_id = ?')
      .run(senderAfter, now, sender.id);
    db.prepare('UPDATE wallets SET gold_balance = ?, updated_at = ? WHERE user_id = ?')
      .run(receiverAfter, now, receiver.id);

    const txId = genId('tx');
    db.prepare(`
      INSERT INTO wallet_transactions (
        tx_id, idempotency_key, tx_type, from_user_id, to_user_id, amount,
        balance_before, balance_after, status, reason, admin_actor_id, room_id, metadata_json, created_at
      ) VALUES (?, ?, 'transfer', ?, ?, ?, ?, ?, 'completed', ?, NULL, ?, ?, ?)
    `).run(
      txId,
      idempotency_key || genId('idem'),
      sender.id,
      receiver.id,
      numAmount,
      senderBefore,
      senderAfter,
      reason,
      room_id,
      JSON.stringify(metadata || {}),
      now
    );

    const insertLedger = db.prepare(`
      INSERT INTO ledger_entries (entry_id, tx_id, account_code, direction, amount, balance_after, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertLedger.run(genId('led'), txId, `WALLET:${sender.id}`, 'DEBIT', numAmount, senderAfter, now);
    insertLedger.run(genId('led'), txId, `WALLET:${receiver.id}`, 'CREDIT', numAmount, receiverAfter, now);

    return {
      transaction: db.prepare('SELECT * FROM wallet_transactions WHERE tx_id = ?').get(txId),
      idempotent: false
    };
  });
}

export function adminAdjustGold(db, input) {
  const {
    user_id,
    amount_delta,
    reason = 'admin_adjustment',
    admin_actor_id = 'admin',
    idempotency_key = null,
    ip_address = null
  } = input || {};

  const delta = toNum(amount_delta, 0);
  if (!user_id || delta === 0) {
    throw new Error('user_id and non-zero amount_delta are required');
  }

  return runInTransaction(db, () => {
    if (idempotency_key) {
      const existingTx = db
        .prepare('SELECT * FROM wallet_transactions WHERE idempotency_key = ?')
        .get(idempotency_key);
      if (existingTx) {
        return { transaction: existingTx, idempotent: true };
      }
    }

    const user = ensureHalaaIdentity(db, { user_id });
    const wallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(user.id);
    const before = wallet.gold_balance;
    const after = before + delta;
    if (after < 0) {
      throw new Error('Resulting gold balance cannot be negative');
    }

    const now = nowIso();
    const absAmount = Math.abs(delta);
    db.prepare('UPDATE wallets SET gold_balance = ?, updated_at = ? WHERE user_id = ?')
      .run(after, now, user.id);

    const txId = genId('tx');
    const isCredit = delta > 0;
    db.prepare(`
      INSERT INTO wallet_transactions (
        tx_id, idempotency_key, tx_type, from_user_id, to_user_id, amount,
        balance_before, balance_after, status, reason, admin_actor_id, room_id, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, NULL, '{}', ?)
    `).run(
      txId,
      idempotency_key || genId('idem'),
      isCredit ? 'admin_credit' : 'admin_debit',
      isCredit ? null : user.id,
      isCredit ? user.id : null,
      absAmount,
      before,
      after,
      reason,
      admin_actor_id,
      now
    );

    const insertLedger = db.prepare(`
      INSERT INTO ledger_entries (entry_id, tx_id, account_code, direction, amount, balance_after, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    if (isCredit) {
      insertLedger.run(genId('led'), txId, 'SYSTEM:TREASURY', 'DEBIT', absAmount, 0, now);
      insertLedger.run(genId('led'), txId, `WALLET:${user.id}`, 'CREDIT', absAmount, after, now);
    } else {
      insertLedger.run(genId('led'), txId, `WALLET:${user.id}`, 'DEBIT', absAmount, after, now);
      insertLedger.run(genId('led'), txId, 'SYSTEM:TREASURY', 'CREDIT', absAmount, 0, now);
    }

    writeAuditLog(db, {
      actor_id: admin_actor_id,
      actor_role: 'admin',
      action: isCredit ? 'wallet.admin_credit' : 'wallet.admin_debit',
      target_type: 'wallet',
      target_id: user.id,
      before_json: { gold_balance: before },
      after_json: { gold_balance: after },
      reason,
      ip_address
    });

    return {
      transaction: db.prepare('SELECT * FROM wallet_transactions WHERE tx_id = ?').get(txId),
      idempotent: false
    };
  });
}

export function getLevelProgress(db, userId) {
  const user = ensureHalaaIdentity(db, { user_id: userId });
  const exp = db.prepare('SELECT * FROM user_experience WHERE user_id = ?').get(user.id);
  const levels = db.prepare('SELECT * FROM user_levels ORDER BY level_number ASC').all();
  const currentRule = levels.find((l) => l.level_number === exp.level) || levels[0] || null;
  const nextRule = levels.find((l) => l.level_number === exp.level + 1) || null;

  return {
    user_id: user.id,
    halaa_id: user.halaa_id,
    xp: exp.xp,
    level: exp.level,
    last_upgraded_at: exp.last_upgraded_at,
    current_rule: currentRule,
    next_rule: nextRule,
    xp_to_next: nextRule ? Math.max(0, nextRule.min_xp - exp.xp) : 0,
    history: safeJsonParse(exp.history_json, [])
  };
}

export function addUserXp(db, userId, xpDelta, reason = 'activity') {
  const delta = Math.max(0, toNum(xpDelta, 0));
  return runInTransaction(db, () => {
    const user = ensureHalaaIdentity(db, { user_id: userId });
    const exp = db.prepare('SELECT * FROM user_experience WHERE user_id = ?').get(user.id);
    const levels = db.prepare('SELECT * FROM user_levels ORDER BY level_number ASC').all();

    const newXp = exp.xp + delta;
    let newLevel = exp.level;
    for (const rule of levels) {
      if (newXp >= rule.min_xp && rule.level_number > newLevel) {
        newLevel = rule.level_number;
      }
    }

    const now = nowIso();
    const upgraded = newLevel > exp.level;
    const history = safeJsonParse(exp.history_json, []);
    history.push({ xp_delta: delta, reason, at: now, level_after: newLevel });
    const trimmedHistory = history.slice(-50);

    db.prepare(`
      UPDATE user_experience
      SET xp = ?, level = ?, last_upgraded_at = ?, history_json = ?
      WHERE user_id = ?
    `).run(newXp, newLevel, upgraded ? now : exp.last_upgraded_at, JSON.stringify(trimmedHistory), user.id);

    db.prepare('UPDATE users SET xp = ?, level = ?, updated_at = ? WHERE id = ?')
      .run(newXp, newLevel, now, user.id);

    if (upgraded) {
      for (const rule of levels) {
        if (rule.level_number > exp.level && rule.level_number <= newLevel) {
          if (toNum(rule.reward_gold, 0) > 0) {
            adminAdjustGold(db, {
              user_id: user.id,
              amount_delta: rule.reward_gold,
              reason: `level_up_reward:${rule.level_number}`,
              admin_actor_id: 'system'
            });
          }
          if (rule.reward_badge_code) {
            try {
              adminGrantBadge(db, {
                user_id: user.id,
                badge_code: rule.reward_badge_code,
                granted_by: 'system',
                source: 'level_reward'
              });
            } catch {
              // ignore if badge missing
            }
          }
        }
      }
    }

    return getLevelProgress(db, user.id);
  });
}

export function upsertLevelRule(db, rule) {
  if (!rule || !rule.level_number || !rule.title_ar) {
    throw new Error('level_number and title_ar are required');
  }
  db.prepare(`
    INSERT INTO user_levels (
      level_number, title_ar, min_xp, max_rooms, max_mics, badge_color, reward_gold, reward_badge_code
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(level_number) DO UPDATE SET
      title_ar = excluded.title_ar,
      min_xp = excluded.min_xp,
      max_rooms = excluded.max_rooms,
      max_mics = excluded.max_mics,
      badge_color = excluded.badge_color,
      reward_gold = excluded.reward_gold,
      reward_badge_code = excluded.reward_badge_code
  `).run(
    toNum(rule.level_number, 1),
    rule.title_ar,
    toNum(rule.min_xp, 0),
    toNum(rule.max_rooms, 1),
    toNum(rule.max_mics, 4),
    rule.badge_color || '#94a3b8',
    toNum(rule.reward_gold, 0),
    rule.reward_badge_code || null
  );
  return db.prepare('SELECT * FROM user_levels WHERE level_number = ?').get(toNum(rule.level_number, 1));
}

export function listBadges(db) {
  return db.prepare('SELECT * FROM badges ORDER BY price_gold ASC, created_at ASC').all();
}

export function getUserBadges(db, userId) {
  return db
    .prepare(`
      SELECT ub.*, b.name_ar, b.icon, b.price_gold, b.is_permanent, b.duration_days
      FROM user_badges ub
      JOIN badges b ON b.badge_code = ub.badge_code
      WHERE ub.user_id = ? AND ub.revoked = 0
      ORDER BY ub.acquired_at DESC
    `)
    .all(userId);
}

export function purchaseBadge(db, input) {
  const { user_id, badge_code, idempotency_key = null } = input || {};
  if (!user_id || !badge_code) {
    throw new Error('user_id and badge_code are required');
  }

  return runInTransaction(db, () => {
    const user = ensureHalaaIdentity(db, { user_id });
    const badge = db.prepare('SELECT * FROM badges WHERE badge_code = ? AND active = 1').get(badge_code);
    if (!badge) {
      throw new Error('Badge not found or inactive');
    }

    if (badge.price_gold > 0) {
      const wallet = db.prepare('SELECT * FROM wallets WHERE user_id = ?').get(user.id);
      if (wallet.gold_balance < badge.price_gold) {
        throw new Error('Insufficient gold balance to purchase badge');
      }
      const now = nowIso();
      const before = wallet.gold_balance;
      const after = before - badge.price_gold;
      db.prepare('UPDATE wallets SET gold_balance = ?, updated_at = ? WHERE user_id = ?')
        .run(after, now, user.id);

      const txId = genId('tx');
      db.prepare(`
        INSERT INTO wallet_transactions (
          tx_id, idempotency_key, tx_type, from_user_id, to_user_id, amount,
          balance_before, balance_after, status, reason, admin_actor_id, room_id, metadata_json, created_at
        ) VALUES (?, ?, 'badge_purchase', ?, NULL, ?, ?, ?, 'completed', ?, NULL, NULL, ?, ?)
      `).run(
        txId,
        idempotency_key || genId('idem'),
        user.id,
        badge.price_gold,
        before,
        after,
        `purchase_badge:${badge.badge_code}`,
        JSON.stringify({ badge_code: badge.badge_code }),
        now
      );

      const insertLedger = db.prepare(`
        INSERT INTO ledger_entries (entry_id, tx_id, account_code, direction, amount, balance_after, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      insertLedger.run(genId('led'), txId, `WALLET:${user.id}`, 'DEBIT', badge.price_gold, after, now);
      insertLedger.run(genId('led'), txId, 'SYSTEM:STORE_REVENUE', 'CREDIT', badge.price_gold, 0, now);
    }

    return adminGrantBadge(db, {
      user_id: user.id,
      badge_code: badge.badge_code,
      granted_by: user.id,
      source: 'purchase'
    });
  });
}

export function adminGrantBadge(db, input) {
  const { user_id, badge_code, granted_by = 'admin', source = 'admin_grant', duration_days = null } = input || {};
  if (!user_id || !badge_code) {
    throw new Error('user_id and badge_code are required');
  }
  const user = ensureHalaaIdentity(db, { user_id });
  const badge = db.prepare('SELECT * FROM badges WHERE badge_code = ?').get(badge_code);
  if (!badge) {
    throw new Error('Badge not found');
  }

  const now = new Date();
  const days = duration_days ?? badge.duration_days;
  const expiresAt =
    !badge.is_permanent && toNum(days, 0) > 0
      ? new Date(now.getTime() + toNum(days, 0) * 86400000).toISOString()
      : null;

  const id = genId('ubdg');
  db.prepare(`
    INSERT INTO user_badges (
      id, user_id, halaa_id, badge_code, source, granted_by, expires_at, revoked, revoked_by, acquired_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)
  `).run(id, user.id, user.halaa_id, badge.badge_code, source, granted_by, expiresAt, now.toISOString());

  return db.prepare('SELECT * FROM user_badges WHERE id = ?').get(id);
}

export function adminRevokeBadge(db, input) {
  const { user_id, badge_code, revoked_by = 'admin', reason = 'revoked_by_admin' } = input || {};
  if (!user_id || !badge_code) {
    throw new Error('user_id and badge_code are required');
  }
  const res = db
    .prepare('UPDATE user_badges SET revoked = 1, revoked_by = ? WHERE user_id = ? AND badge_code = ? AND revoked = 0')
    .run(revoked_by, user_id, badge_code);

  writeAuditLog(db, {
    actor_id: revoked_by,
    actor_role: 'admin',
    action: 'badge.revoke',
    target_type: 'user_badge',
    target_id: `${user_id}:${badge_code}`,
    reason
  });

  return { revoked: res.changes > 0, changes: res.changes };
}

export function upsertBadge(db, badge) {
  if (!badge || !badge.badge_code || !badge.name_ar) {
    throw new Error('badge_code and name_ar are required');
  }
  const now = nowIso();
  db.prepare(`
    INSERT INTO badges (badge_code, name_ar, icon, price_gold, is_permanent, duration_days, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(badge_code) DO UPDATE SET
      name_ar = excluded.name_ar,
      icon = excluded.icon,
      price_gold = excluded.price_gold,
      is_permanent = excluded.is_permanent,
      duration_days = excluded.duration_days,
      active = excluded.active
  `).run(
    badge.badge_code,
    badge.name_ar,
    badge.icon || '🏅',
    toNum(badge.price_gold, 0),
    badge.is_permanent ? 1 : 0,
    badge.duration_days ?? null,
    badge.active === 0 ? 0 : 1,
    now
  );
  return db.prepare('SELECT * FROM badges WHERE badge_code = ?').get(badge.badge_code);
}

export function createOrUpdatePrivateRoom(db, input) {
  const {
    room_id = genId('rm'),
    owner_user_id,
    title_ar,
    description = '',
    category = 'general',
    privacy = 'private',
    max_members = 20,
    mic_count = 8,
    room_level = 1,
    subscription_plan = 'free',
    subscription_start = null,
    subscription_end = null,
    status = 'active'
  } = input || {};

  if (!owner_user_id || !title_ar) {
    throw new Error('owner_user_id and title_ar are required');
  }
  const memberLimit = Number(max_members);
  if (typeof description !== 'string' || description.length > 500) {
    throw new Error('description must be 500 characters or fewer');
  }
  if (!Number.isInteger(memberLimit) || memberLimit < 2 || memberLimit > 500) {
    throw new Error('max_members must be an integer between 2 and 500');
  }

  return runInTransaction(db, () => {
    const owner = ensureHalaaIdentity(db, { user_id: owner_user_id });
    const existingRoom = db.prepare('SELECT owner_user_id FROM rooms WHERE room_id = ?').get(room_id);
    if (existingRoom && existingRoom.owner_user_id !== owner.id) {
      throw Object.assign(new Error('Only the room owner can update this room'), { status: 403 });
    }
    const now = nowIso();

    db.prepare(`
      INSERT INTO rooms (
        room_id, owner_user_id, owner_halaa_id, title_ar, description, category, privacy, max_members,
        mic_count, room_level, subscription_plan, subscription_start, subscription_end,
        status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(room_id) DO UPDATE SET
        title_ar = excluded.title_ar,
        description = excluded.description,
        category = excluded.category,
        privacy = excluded.privacy,
        max_members = excluded.max_members,
        mic_count = excluded.mic_count,
        room_level = excluded.room_level,
        subscription_plan = excluded.subscription_plan,
        subscription_start = excluded.subscription_start,
        subscription_end = excluded.subscription_end,
        status = excluded.status,
        updated_at = excluded.updated_at
    `).run(
      room_id,
      owner.id,
      owner.halaa_id,
      title_ar,
      description,
      category,
      privacy,
      memberLimit,
      toNum(mic_count, 8),
      toNum(room_level, 1),
      subscription_plan,
      subscription_start,
      subscription_end,
      status,
      now,
      now
    );

    db.prepare(`
      INSERT OR IGNORE INTO room_members (room_id, user_id, halaa_id, role, can_speak, can_chat, banned, joined_at)
      VALUES (?, ?, ?, 'owner', 1, 1, 0, ?)
    `).run(room_id, owner.id, owner.halaa_id, now);

    db.prepare(`
      INSERT OR IGNORE INTO room_roles (room_id, user_id, role, assigned_by, updated_at)
      VALUES (?, ?, 'owner', ?, ?)
    `).run(room_id, owner.id, owner.id, now);

    return db.prepare('SELECT * FROM rooms WHERE room_id = ?').get(room_id);
  });
}

export function getUserRooms(db, userId) {
  return db
    .prepare(`
      SELECT DISTINCT r.*
      FROM rooms r
      LEFT JOIN room_members rm ON rm.room_id = r.room_id AND rm.user_id = ?
      WHERE r.owner_user_id = ? OR (rm.user_id = ? AND rm.banned = 0)
      ORDER BY r.updated_at DESC
    `)
    .all(userId, userId, userId);
}

export function manageRoomMember(db, input) {
  const {
    room_id,
    user_id,
    role = 'member',
    can_speak = 1,
    can_chat = 1,
    banned = 0,
    assigned_by = 'owner',
    actor_user_id = assigned_by,
    is_admin = false,
  } = input || {};

  if (!room_id || !user_id) {
    throw new Error('room_id and user_id are required');
  }

  return runInTransaction(db, () => {
    const room = db.prepare('SELECT owner_user_id, max_members FROM rooms WHERE room_id = ?').get(room_id);
    if (!room) throw Object.assign(new Error('Room not found'), { status: 404 });
    if (room.owner_user_id !== actor_user_id && is_admin !== true) {
      throw Object.assign(new Error('Only the room owner or an authorized room administrator may manage members'), { status: 403 });
    }
    if (role === 'owner' && user_id !== room.owner_user_id) {
      throw Object.assign(new Error('The room owner role cannot be transferred through member management'), { status: 403 });
    }
    const isActiveMember = db.prepare(
      'SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ? AND banned = 0'
    ).get(room_id, user_id);
    if (!isActiveMember && !banned) {
      const activeMembers = db.prepare(
        'SELECT COUNT(*) AS count FROM room_members WHERE room_id = ? AND banned = 0'
      ).get(room_id).count;
      if (activeMembers >= room.max_members) {
        throw Object.assign(new Error('Room member limit reached'), { status: 409 });
      }
    }
    const user = ensureHalaaIdentity(db, { user_id });
    const now = nowIso();

    db.prepare(`
      INSERT INTO room_members (room_id, user_id, halaa_id, role, can_speak, can_chat, banned, joined_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(room_id, user_id) DO UPDATE SET
        role = excluded.role,
        can_speak = excluded.can_speak,
        can_chat = excluded.can_chat,
        banned = excluded.banned
    `).run(room_id, user.id, user.halaa_id, role, can_speak ? 1 : 0, can_chat ? 1 : 0, banned ? 1 : 0, now);

    db.prepare(`
      INSERT INTO room_roles (room_id, user_id, role, assigned_by, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(room_id, user_id) DO UPDATE SET
        role = excluded.role,
        assigned_by = excluded.assigned_by,
        updated_at = excluded.updated_at
    `).run(room_id, user.id, role, assigned_by, now);

    return db
      .prepare('SELECT * FROM room_members WHERE room_id = ? AND user_id = ?')
      .get(room_id, user.id);
  });
}

export function getAdminDashboardSummary(db) {
  const totalUsers = db.prepare('SELECT COUNT(*) AS cnt FROM users').get()?.cnt || 0;
  const totalGold = db.prepare('SELECT COALESCE(SUM(gold_balance), 0) AS total FROM wallets').get()?.total || 0;
  const totalRooms = db.prepare("SELECT COUNT(*) AS cnt FROM rooms WHERE status = 'active'").get()?.cnt || 0;
  const totalTransactions = db.prepare('SELECT COUNT(*) AS cnt FROM wallet_transactions').get()?.cnt || 0;
  const pendingMerges = db
    .prepare("SELECT COUNT(*) AS cnt FROM account_merge_requests WHERE status = 'pending'")
    .get()?.cnt || 0;
  const activeBadges = db.prepare('SELECT COUNT(*) AS cnt FROM user_badges WHERE revoked = 0').get()?.cnt || 0;

  return {
    total_users: totalUsers,
    total_gold_circulation: totalGold,
    active_rooms: totalRooms,
    total_transactions: totalTransactions,
    pending_merge_requests: pendingMerges,
    active_user_badges: activeBadges,
    generated_at: nowIso()
  };
}

export function getAuditLogs(db, limit = 100) {
  const safeLimit = Math.max(1, Math.min(500, toNum(limit, 100)));
  return db
    .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
    .all(safeLimit);
}
