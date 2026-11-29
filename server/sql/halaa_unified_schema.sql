-- Halla Unified Core Database Schema (PostgreSQL / Supabase)
-- Phase 2: Non-destructive unified schema matching server/src/halaa-core-db.mjs

-- 1. Ensure base tables exist and extend them safely
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  halaa_id TEXT UNIQUE,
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS halaa_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_halaa_id ON users(halaa_id);

CREATE TABLE IF NOT EXISTS user_levels (
  level_number INTEGER PRIMARY KEY,
  title_ar TEXT NOT NULL,
  min_xp INTEGER NOT NULL DEFAULT 0,
  max_rooms INTEGER NOT NULL DEFAULT 1,
  max_mics INTEGER NOT NULL DEFAULT 4,
  badge_color TEXT NOT NULL DEFAULT '#94a3b8',
  reward_gold NUMERIC(18, 2) NOT NULL DEFAULT 0,
  reward_badge_code TEXT
);

ALTER TABLE user_levels ADD COLUMN IF NOT EXISTS reward_gold NUMERIC(18, 2) NOT NULL DEFAULT 0;
ALTER TABLE user_levels ADD COLUMN IF NOT EXISTS reward_badge_code TEXT;

-- 2. Linked External Accounts
CREATE TABLE IF NOT EXISTS linked_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  halaa_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_account_id TEXT NOT NULL,
  provider_email TEXT,
  verified BOOLEAN NOT NULL DEFAULT TRUE,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(provider, provider_account_id)
);
CREATE INDEX IF NOT EXISTS idx_linked_accounts_user_id ON linked_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_linked_accounts_halaa_id ON linked_accounts(halaa_id);

-- 3. Account Merge Requests
CREATE TABLE IF NOT EXISTS account_merge_requests (
  merge_id TEXT PRIMARY KEY,
  source_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  conflict_summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  verified_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_merge_req_source ON account_merge_requests(source_user_id);
CREATE INDEX IF NOT EXISTS idx_merge_req_target ON account_merge_requests(target_user_id);
CREATE INDEX IF NOT EXISTS idx_merge_req_status ON account_merge_requests(status);

-- 4. User Sessions
CREATE TABLE IF NOT EXISTS user_sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  halaa_id TEXT NOT NULL,
  device_id TEXT,
  device_name TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_halaa_id ON user_sessions(halaa_id);

-- 5. Wallets
CREATE TABLE IF NOT EXISTS wallets (
  wallet_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  halaa_id TEXT NOT NULL UNIQUE,
  gold_balance NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (gold_balance >= 0),
  locked_balance NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (locked_balance >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON wallets(user_id);
CREATE INDEX IF NOT EXISTS idx_wallets_halaa_id ON wallets(halaa_id);

-- 6. Wallet Transactions
CREATE TABLE IF NOT EXISTS wallet_transactions (
  tx_id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE,
  tx_type TEXT NOT NULL,
  from_user_id TEXT,
  to_user_id TEXT,
  amount NUMERIC(18, 2) NOT NULL CHECK (amount >= 0),
  balance_before NUMERIC(18, 2) NOT NULL,
  balance_after NUMERIC(18, 2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  reason TEXT,
  admin_actor_id TEXT,
  room_id TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_from ON wallet_transactions(from_user_id);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_to ON wallet_transactions(to_user_id);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_type ON wallet_transactions(tx_type);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_created ON wallet_transactions(created_at);

-- 7. Double-Entry Ledger Entries
CREATE TABLE IF NOT EXISTS ledger_entries (
  entry_id TEXT PRIMARY KEY,
  tx_id TEXT NOT NULL REFERENCES wallet_transactions(tx_id) ON DELETE CASCADE,
  account_code TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
  amount NUMERIC(18, 2) NOT NULL CHECK (amount >= 0),
  balance_after NUMERIC(18, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_id ON ledger_entries(tx_id);
CREATE INDEX IF NOT EXISTS idx_ledger_account_code ON ledger_entries(account_code);
CREATE INDEX IF NOT EXISTS idx_ledger_created_at ON ledger_entries(created_at);

-- 8. User Experience & Levels
CREATE TABLE IF NOT EXISTS user_experience (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  halaa_id TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
  level INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
  last_upgraded_at TIMESTAMPTZ,
  history_json JSONB NOT NULL DEFAULT '[]'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_user_exp_halaa_id ON user_experience(halaa_id);
CREATE INDEX IF NOT EXISTS idx_user_exp_level ON user_experience(level);

-- 9. Badges & User Badges
CREATE TABLE IF NOT EXISTS badges (
  badge_code TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  icon TEXT NOT NULL,
  price_gold NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (price_gold >= 0),
  is_permanent BOOLEAN NOT NULL DEFAULT FALSE,
  duration_days INTEGER,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_badges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  halaa_id TEXT NOT NULL,
  badge_code TEXT NOT NULL REFERENCES badges(badge_code) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'purchase',
  granted_by TEXT,
  expires_at TIMESTAMPTZ,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  revoked_by TEXT,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_badges_user_id ON user_badges(user_id);
CREATE INDEX IF NOT EXISTS idx_user_badges_code ON user_badges(badge_code);

-- 10. Gifts
CREATE TABLE IF NOT EXISTS gifts (
  gift_code TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  icon TEXT NOT NULL,
  price_gold NUMERIC(18, 2) NOT NULL CHECK (price_gold >= 0),
  xp_value INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Rooms, Room Members & Room Roles
CREATE TABLE IF NOT EXISTS rooms (
  room_id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  owner_halaa_id TEXT NOT NULL,
  title_ar TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  privacy TEXT NOT NULL DEFAULT 'public',
  mic_count INTEGER NOT NULL DEFAULT 8,
  room_level INTEGER NOT NULL DEFAULT 1,
  subscription_plan TEXT DEFAULT 'free',
  subscription_start TIMESTAMPTZ,
  subscription_end TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rooms_owner_user ON rooms(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_rooms_owner_halaa ON rooms(owner_halaa_id);
CREATE INDEX IF NOT EXISTS idx_rooms_status ON rooms(status);

CREATE TABLE IF NOT EXISTS room_members (
  room_id TEXT NOT NULL REFERENCES rooms(room_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  halaa_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  can_speak BOOLEAN NOT NULL DEFAULT TRUE,
  can_chat BOOLEAN NOT NULL DEFAULT TRUE,
  banned BOOLEAN NOT NULL DEFAULT FALSE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_room_members_user_id ON room_members(user_id);

CREATE TABLE IF NOT EXISTS room_roles (
  room_id TEXT NOT NULL REFERENCES rooms(room_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  assigned_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_room_roles_user_id ON room_roles(user_id);

-- 12. Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  log_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  before_json JSONB,
  after_json JSONB,
  reason TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON audit_logs(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);

-- 13. Default Seed Data (Idempotent)
INSERT INTO badges (badge_code, name_ar, icon, price_gold, is_permanent, duration_days, active)
VALUES
  ('VIP_GOLD', 'عضوية ذهبية VIP', '👑', 500, FALSE, 30, TRUE),
  ('FOUNDER', 'مؤسس هلا', '🛡️', 0, TRUE, NULL, TRUE),
  ('ROYAL_CROWN', 'التاج الملكي', '💎', 2000, TRUE, NULL, TRUE),
  ('VOICE_STAR', 'نجم الصوت', '🎙️', 300, FALSE, 15, TRUE),
  ('SUPPORTER', 'داعم مميز', '🌟', 150, FALSE, 7, TRUE)
ON CONFLICT (badge_code) DO NOTHING;

INSERT INTO gifts (gift_code, name_ar, icon, price_gold, xp_value, active)
VALUES
  ('ROSE', 'وردة حمراء', '🌹', 10, 10, TRUE),
  ('HEART', 'قلب ذهبي', '💛', 50, 50, TRUE),
  ('CROWN', 'تاج الفخامة', '👑', 200, 250, TRUE),
  ('SPORT_CAR', 'سيارة رياضية', '🏎️', 1000, 1200, TRUE),
  ('CASTLE', 'قصر الأحلام', '🏰', 5000, 6500, TRUE)
ON CONFLICT (gift_code) DO NOTHING;

INSERT INTO user_levels (level_number, title_ar, min_xp, max_rooms, max_mics, badge_color, reward_gold, reward_badge_code)
VALUES
  (1, 'مبتدئ', 0, 1, 4, '#94a3b8', 0, NULL),
  (2, 'نشيط', 100, 1, 6, '#38bdf8', 50, NULL),
  (3, 'متفاعل', 500, 2, 8, '#34d399', 100, NULL),
  (4, 'مميز', 1500, 3, 10, '#a78bfa', 250, 'SUPPORTER'),
  (5, 'نجم الغرف', 4000, 5, 12, '#f59e0b', 500, 'VOICE_STAR'),
  (6, 'أسطوري', 10000, 8, 16, '#ef4444', 1000, 'VIP_GOLD')
ON CONFLICT (level_number) DO NOTHING;
