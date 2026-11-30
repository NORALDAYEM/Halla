-- 004_halaa_unified_auth_security.sql
-- Unified authentication & security tables (non-destructive, preserves existing tables and accounts)

CREATE TABLE IF NOT EXISTS auth_credentials (
  user_id TEXT PRIMARY KEY,
  password_hash TEXT,
  password_salt TEXT,
  password_algo TEXT,
  password_updated_at TEXT,
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  mfa_secret_enc TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS auth_linked_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_uid TEXT NOT NULL,
  identifier_normalized TEXT,
  is_verified INTEGER NOT NULL DEFAULT 0,
  verified_at TEXT,
  linked_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(provider, provider_uid)
);

CREATE INDEX IF NOT EXISTS idx_auth_linked_accounts_user_id
  ON auth_linked_accounts(user_id);

CREATE INDEX IF NOT EXISTS idx_auth_linked_accounts_identifier_normalized
  ON auth_linked_accounts(identifier_normalized);

CREATE TABLE IF NOT EXISTS auth_verification_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  channel TEXT NOT NULL,
  target_normalized TEXT NOT NULL,
  purpose TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  resend_available_at TEXT,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_auth_verification_codes_user_id
  ON auth_verification_codes(user_id);

CREATE INDEX IF NOT EXISTS idx_auth_verification_codes_target_purpose
  ON auth_verification_codes(target_normalized, purpose);

CREATE TABLE IF NOT EXISTS auth_sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  refresh_token_hash TEXT NOT NULL,
  device_id TEXT,
  ip_address TEXT,
  user_agent TEXT,
  remember_me INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_seen_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id
  ON auth_sessions(user_id);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_device_id
  ON auth_sessions(device_id);

CREATE TABLE IF NOT EXISTS auth_devices (
  device_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  platform TEXT,
  device_name TEXT,
  is_trusted INTEGER NOT NULL DEFAULT 0,
  last_ip TEXT,
  last_seen_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_auth_devices_user_id
  ON auth_devices(user_id);

CREATE TABLE IF NOT EXISTS auth_login_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  identifier_masked TEXT,
  provider TEXT NOT NULL,
  outcome TEXT NOT NULL,
  failure_reason TEXT,
  ip_address TEXT,
  device_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_auth_login_logs_user_id
  ON auth_login_logs(user_id);

CREATE INDEX IF NOT EXISTS idx_auth_login_logs_created_at
  ON auth_login_logs(created_at);

CREATE TABLE IF NOT EXISTS auth_failed_attempts (
  key_hash TEXT PRIMARY KEY,
  key_type TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS auth_account_restrictions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  restriction_type TEXT NOT NULL,
  reason TEXT,
  issued_by TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_auth_account_restrictions_user_id
  ON auth_account_restrictions(user_id);

CREATE TABLE IF NOT EXISTS auth_security_notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  title_ar TEXT NOT NULL,
  title_en TEXT NOT NULL,
  body_ar TEXT NOT NULL,
  body_en TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_auth_security_notifications_user_id
  ON auth_security_notifications(user_id);

CREATE TABLE IF NOT EXISTS auth_recovery_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  channel TEXT NOT NULL,
  target_normalized TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_auth_recovery_requests_user_id
  ON auth_recovery_requests(user_id);

CREATE TABLE IF NOT EXISTS auth_merge_audit_logs (
  id TEXT PRIMARY KEY,
  primary_user_id TEXT NOT NULL,
  secondary_user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  verified_ownership INTEGER NOT NULL DEFAULT 0,
  actor_id TEXT,
  details_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_auth_merge_audit_logs_primary_user_id
  ON auth_merge_audit_logs(primary_user_id);

CREATE INDEX IF NOT EXISTS idx_auth_merge_audit_logs_secondary_user_id
  ON auth_merge_audit_logs(secondary_user_id);

CREATE TABLE IF NOT EXISTS auth_system_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO auth_system_settings (setting_key, setting_value, updated_by, updated_at) VALUES
  ('auth.login.email.enabled', 'true', 'system', datetime('now')),
  ('auth.login.username.enabled', 'true', 'system', datetime('now')),
  ('auth.login.phone.enabled', 'true', 'system', datetime('now')),
  ('auth.login.google.enabled', 'true', 'system', datetime('now')),
  ('auth.login.facebook.enabled', 'true', 'system', datetime('now')),
  ('auth.login.guest.enabled', 'true', 'system', datetime('now'));
