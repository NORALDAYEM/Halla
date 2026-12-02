-- ============================================================================
-- Migration 006: Halaa Smart Robot Orchestrator Schema
-- Scope: Standalone virtual presence tables (ZERO changes to migrations 001-005)
-- Compatible with PostgreSQL and SQLite (ANSI SQL subset)
-- ============================================================================

-- 1. Virtual Bot Accounts Registry
CREATE TABLE IF NOT EXISTS robot_accounts (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  avatar_url TEXT DEFAULT '',
  persona TEXT NOT NULL DEFAULT 'friendly_host',
  language TEXT NOT NULL DEFAULT 'ar',
  priority INTEGER NOT NULL DEFAULT 50,
  enabled INTEGER NOT NULL DEFAULT 1,
  is_virtual INTEGER NOT NULL DEFAULT 1 CHECK (is_virtual = 1),
  state TEXT NOT NULL DEFAULT 'IDLE',
  current_room_id TEXT,
  current_mic_index INTEGER,
  manual_lock INTEGER NOT NULL DEFAULT 0,
  last_message_at BIGINT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_robot_accounts_state ON robot_accounts (state);
CREATE INDEX IF NOT EXISTS idx_robot_accounts_room ON robot_accounts (current_room_id);
CREATE INDEX IF NOT EXISTS idx_robot_accounts_enabled ON robot_accounts (enabled);

-- 2. Dynamic Orchestrator Policies (Global or Room-Scoped)
CREATE TABLE IF NOT EXISTS robot_policies (
  policy_key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  timezone_offset_hours INTEGER NOT NULL DEFAULT 3,
  peak_hours_json TEXT NOT NULL DEFAULT '[{"startHour":20,"endHour":1,"label":"Evening Peak"}]',
  peak_hour_behavior TEXT NOT NULL DEFAULT 'EVACUATE_ALL',
  seeding_config_json TEXT NOT NULL,
  mic_yield_config_json TEXT NOT NULL,
  crowd_config_json TEXT NOT NULL,
  messaging_config_json TEXT NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. Active & Historical Room Sessions for Virtual Bots
CREATE TABLE IF NOT EXISTS robot_room_sessions (
  session_id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  seat_index INTEGER,
  entry_reason TEXT NOT NULL DEFAULT 'empty_room_seeding',
  exit_reason TEXT,
  joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  mic_taken_at TIMESTAMP,
  mic_left_at TIMESTAMP,
  left_at TIMESTAMP,
  FOREIGN KEY (bot_id) REFERENCES robot_accounts (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_robot_sessions_bot ON robot_room_sessions (bot_id);
CREATE INDEX IF NOT EXISTS idx_robot_sessions_room ON robot_room_sessions (room_id);
CREATE INDEX IF NOT EXISTS idx_robot_sessions_active ON robot_room_sessions (room_id, left_at);

-- 4. Immutable Activity & Audit Logs for Robot Actions
CREATE TABLE IF NOT EXISTS robot_activity_logs (
  log_id TEXT PRIMARY KEY,
  bot_id TEXT,
  room_id TEXT,
  actor_id TEXT,
  action_type TEXT NOT NULL,
  reason TEXT,
  payload_json TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_robot_logs_bot ON robot_activity_logs (bot_id);
CREATE INDEX IF NOT EXISTS idx_robot_logs_room ON robot_activity_logs (room_id);
CREATE INDEX IF NOT EXISTS idx_robot_logs_action ON robot_activity_logs (action_type);

-- ============================================================================
-- SAFE ROLLBACK SECTION (Does NOT touch any table from migrations 001-005)
-- Execute only when reverting migration 006 cleanly:
--
-- DROP INDEX IF EXISTS idx_robot_logs_action;
-- DROP INDEX IF EXISTS idx_robot_logs_room;
-- DROP INDEX IF EXISTS idx_robot_logs_bot;
-- DROP TABLE IF EXISTS robot_activity_logs;
--
-- DROP INDEX IF EXISTS idx_robot_sessions_active;
-- DROP INDEX IF EXISTS idx_robot_sessions_room;
-- DROP INDEX IF EXISTS idx_robot_sessions_bot;
-- DROP TABLE IF EXISTS robot_room_sessions;
--
-- DROP TABLE IF EXISTS robot_policies;
--
-- DROP INDEX IF EXISTS idx_robot_accounts_enabled;
-- DROP INDEX IF EXISTS idx_robot_accounts_room;
-- DROP INDEX IF EXISTS idx_robot_accounts_state;
-- DROP TABLE IF EXISTS robot_accounts;
-- ============================================================================
