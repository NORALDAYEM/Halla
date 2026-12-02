CREATE TABLE IF NOT EXISTS gift_catalog_versions (
  code TEXT NOT NULL, version INTEGER NOT NULL, definition TEXT NOT NULL,
  PRIMARY KEY(code, version)
);
CREATE TABLE IF NOT EXISTS commerce_accounts (user_id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS gift_admissions (
  room_id TEXT NOT NULL, user_id TEXT NOT NULL, guest INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  PRIMARY KEY(room_id,user_id)
);
CREATE TABLE IF NOT EXISTS gift_operations (
  actor TEXT NOT NULL, request_key TEXT NOT NULL, fingerprint TEXT NOT NULL,
  tx TEXT NOT NULL UNIQUE, room_id TEXT, result TEXT NOT NULL, PRIMARY KEY(actor,request_key)
);
CREATE INDEX IF NOT EXISTS gift_room_history ON gift_operations(room_id);
CREATE TABLE IF NOT EXISTS gift_inventory (
  user_id TEXT NOT NULL, code TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0),
  PRIMARY KEY(user_id,code)
);
CREATE TABLE IF NOT EXISTS gift_equipped (
  user_id TEXT NOT NULL, slot TEXT NOT NULL, code TEXT NOT NULL,
  PRIMARY KEY(user_id,slot), FOREIGN KEY(user_id,code) REFERENCES gift_inventory(user_id,code)
);
CREATE TABLE IF NOT EXISTS gift_progress (user_id TEXT PRIMARY KEY, xp INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS gift_rules (
  id TEXT PRIMARY KEY, min_level INTEGER NOT NULL CHECK(min_level>0), reward_code TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS gift_rule_grants (
  user_id TEXT NOT NULL, rule_id TEXT NOT NULL, transaction_id TEXT NOT NULL, PRIMARY KEY(user_id,rule_id)
);
CREATE TABLE IF NOT EXISTS gift_assets (
  id TEXT PRIMARY KEY, storage_key TEXT NOT NULL, filename TEXT NOT NULL, mime TEXT NOT NULL,
  digest TEXT NOT NULL, state TEXT NOT NULL, content BLOB, bucket TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS gift_events (
  id TEXT PRIMARY KEY, tx TEXT NOT NULL UNIQUE REFERENCES gift_operations(tx), envelope TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS gift_delivery (
  event_id TEXT NOT NULL REFERENCES gift_events(id), consumer TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
  due INTEGER NOT NULL DEFAULT 0, lease TEXT, last_error TEXT,
  PRIMARY KEY(event_id,consumer)
);
CREATE INDEX IF NOT EXISTS gift_delivery_due ON gift_delivery(state,due);
CREATE TABLE IF NOT EXISTS gift_inbox (
  user_id TEXT NOT NULL, event_id TEXT NOT NULL REFERENCES gift_events(id), PRIMARY KEY(user_id,event_id)
);
CREATE TABLE IF NOT EXISTS gift_audit (
  seq INTEGER PRIMARY KEY, target TEXT NOT NULL, action TEXT NOT NULL, timestamp TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS gift_usage (
  code TEXT NOT NULL, operation TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(code,operation)
);

CREATE TABLE IF NOT EXISTS gift_store_imports (
  archive_id TEXT PRIMARY KEY, digest TEXT NOT NULL, imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS gift_store_archive (
  source TEXT NOT NULL, id TEXT NOT NULL, owner TEXT NOT NULL, target TEXT, record TEXT NOT NULL,
  PRIMARY KEY(source,id)
);

CREATE TABLE IF NOT EXISTS gift_badges (
  user_id TEXT NOT NULL, code TEXT NOT NULL, PRIMARY KEY(user_id,code)
);
