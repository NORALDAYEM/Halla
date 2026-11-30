CREATE TABLE IF NOT EXISTS users.users_mirror (
  user_id TEXT PRIMARY KEY,
  halla_id TEXT,
  display_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet.wallets_mirror (
  user_id TEXT PRIMARY KEY,
  gold_balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  diamond_balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transactions.wallet_transactions_mirror (
  tx_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  currency TEXT NOT NULL,
  amount NUMERIC(18, 2) NOT NULL,
  tx_type TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rooms.rooms_mirror (
  room_id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  theme_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS core.schema_sync_watermarks (
  sync_job TEXT PRIMARY KEY,
  source_table TEXT NOT NULL,
  target_table TEXT NOT NULL,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  rows_synced BIGINT NOT NULL DEFAULT 0,
  parity_verified BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE OR REPLACE FUNCTION core.sync_public_user_to_users_schema()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO users.users_mirror (user_id, halla_id, display_name, updated_at, synced_at)
  VALUES (NEW.id::text, COALESCE(NEW.halla_id::text, ''), COALESCE(NEW.display_name, ''), NOW(), NOW())
  ON CONFLICT (user_id) DO UPDATE SET
    halla_id = EXCLUDED.halla_id,
    display_name = EXCLUDED.display_name,
    updated_at = NOW(),
    synced_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
