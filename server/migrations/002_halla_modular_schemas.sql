CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS authentication;
CREATE SCHEMA IF NOT EXISTS users;
CREATE SCHEMA IF NOT EXISTS rooms;
CREATE SCHEMA IF NOT EXISTS voice;
CREATE SCHEMA IF NOT EXISTS wallet;
CREATE SCHEMA IF NOT EXISTS transactions;
CREATE SCHEMA IF NOT EXISTS gifts;
CREATE SCHEMA IF NOT EXISTS themes;
CREATE SCHEMA IF NOT EXISTS social;
CREATE SCHEMA IF NOT EXISTS games;
CREATE SCHEMA IF NOT EXISTS administration;
CREATE SCHEMA IF NOT EXISTS security;
CREATE SCHEMA IF NOT EXISTS notifications;

CREATE TABLE IF NOT EXISTS core.module_registry (
  module_id TEXT PRIMARY KEY,
  module_name TEXT NOT NULL,
  domain TEXT NOT NULL,
  current_version TEXT NOT NULL,
  db_schema TEXT NOT NULL,
  is_critical BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active',
  maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
  experimental_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  dependencies JSONB NOT NULL DEFAULT '[]'::jsonb,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS core.module_compatibility (
  module_id TEXT PRIMARY KEY REFERENCES core.module_registry(module_id) ON DELETE CASCADE,
  min_compatible_version TEXT NOT NULL,
  max_compatible_version TEXT NOT NULL,
  supported_mobile_app_min TEXT NOT NULL DEFAULT '3.0.0',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS core.domain_events_outbox (
  event_id UUID PRIMARY KEY,
  event_type TEXT NOT NULL,
  event_version TEXT NOT NULL DEFAULT '1.0.0',
  source_module TEXT NOT NULL,
  correlation_id UUID,
  idempotency_key TEXT UNIQUE NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_domain_events_status ON core.domain_events_outbox (status, created_at);

CREATE TABLE IF NOT EXISTS core.idempotency_keys (
  idempotency_key TEXT PRIMARY KEY,
  module_id TEXT NOT NULL,
  response_snapshot JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS core.storage_asset_references (
  asset_id TEXT NOT NULL,
  namespace TEXT NOT NULL,
  object_key TEXT NOT NULL,
  owner_module TEXT NOT NULL,
  referenced_by_module TEXT NOT NULL,
  access_policy TEXT NOT NULL DEFAULT 'private',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (asset_id, referenced_by_module)
);

CREATE TABLE IF NOT EXISTS games.game_catalog (
  game_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '1.0.0',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  required_permission TEXT NOT NULL DEFAULT 'games.play',
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS games.game_sessions (
  session_id UUID PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games.game_catalog(game_id),
  room_id TEXT,
  players JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active',
  result JSONB,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS administration.backup_snapshots (
  snapshot_id UUID PRIMARY KEY,
  scope TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  checksum_sha256 TEXT,
  dependency_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
