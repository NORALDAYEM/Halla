-- 005_halaa_dynamic_gifts_effects.sql
-- Dynamic Gifts & Effects Engine Schema (PostgreSQL / Supabase)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. dynamic_effects: Core catalog with basic, kinetic, financial, and eligibility properties
CREATE TABLE IF NOT EXISTS dynamic_effects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(100) UNIQUE NOT NULL,
  name VARCHAR(200) NOT NULL,
  name_ar VARCHAR(200),
  description TEXT,
  description_ar TEXT,
  category VARCHAR(50) NOT NULL CHECK (category IN (
    'gift', 'vehicle', 'entrance_effect', 'frame', 'badge',
    'chat_bubble', 'mic_ring', 'room_effect', 'theme', 'other'
  )),
  rarity VARCHAR(30) NOT NULL DEFAULT 'common' CHECK (rarity IN (
    'common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'
  )),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- Kinetic / Animation properties
  animation_type VARCHAR(30) NOT NULL DEFAULT 'lottie' CHECK (animation_type IN (
    'lottie', 'svga', 'pag', 'webp', 'gif', 'mp4', 'css', 'particle', 'none'
  )),
  asset_url TEXT,
  preview_url TEXT,
  thumbnail_url TEXT,
  sound_url TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 3000 CHECK (duration_ms >= 0),
  fps INTEGER DEFAULT 30 CHECK (fps > 0),
  loop_count INTEGER NOT NULL DEFAULT 1,
  is_fullscreen BOOLEAN NOT NULL DEFAULT FALSE,
  layer_z_index INTEGER NOT NULL DEFAULT 10,
  scale_factor NUMERIC(6,3) NOT NULL DEFAULT 1.000,
  position_anchor VARCHAR(30) NOT NULL DEFAULT 'center',
  kinetic_config JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- Financial properties
  price_coins BIGINT NOT NULL DEFAULT 0 CHECK (price_coins >= 0),
  price_diamonds BIGINT NOT NULL DEFAULT 0 CHECK (price_diamonds >= 0),
  original_price_coins BIGINT CHECK (original_price_coins >= 0),
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (discount_percent >= 0 AND discount_percent <= 100),
  currency_type VARCHAR(20) NOT NULL DEFAULT 'coins' CHECK (currency_type IN ('coins', 'diamonds', 'free', 'reward_only')),
  is_purchasable BOOLEAN NOT NULL DEFAULT TRUE,
  is_giftable BOOLEAN NOT NULL DEFAULT TRUE,
  is_tradeable BOOLEAN NOT NULL DEFAULT FALSE,
  is_refundable BOOLEAN NOT NULL DEFAULT FALSE,
  cashback_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  creator_share_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00,

  -- Eligibility properties
  min_level INTEGER NOT NULL DEFAULT 0 CHECK (min_level >= 0),
  max_level INTEGER,
  min_vip_tier INTEGER NOT NULL DEFAULT 0 CHECK (min_vip_tier >= 0),
  required_badge_id UUID,
  required_membership VARCHAR(50),
  allowed_roles JSONB NOT NULL DEFAULT '[]'::jsonb,
  allowed_countries JSONB NOT NULL DEFAULT '[]'::jsonb,
  max_per_user INTEGER,
  total_supply INTEGER,
  remaining_supply INTEGER,
  valid_from TIMESTAMPTZ,
  valid_until TIMESTAMPTZ,
  eligibility_rules JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- Versioning & audit
  current_version INTEGER NOT NULL DEFAULT 1,
  created_by VARCHAR(120),
  updated_by VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dynamic_effects_category ON dynamic_effects(category, is_active);
CREATE INDEX IF NOT EXISTS idx_dynamic_effects_rarity ON dynamic_effects(rarity);
CREATE INDEX IF NOT EXISTS idx_dynamic_effects_validity ON dynamic_effects(valid_from, valid_until);

-- 2. dynamic_effect_versions: Version history and rollback support
CREATE TABLE IF NOT EXISTS dynamic_effect_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  effect_id UUID NOT NULL REFERENCES dynamic_effects(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  snapshot JSONB NOT NULL,
  change_summary TEXT,
  changed_by VARCHAR(120),
  is_rollback BOOLEAN NOT NULL DEFAULT FALSE,
  rollback_from_version INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (effect_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_dynamic_effect_versions_effect ON dynamic_effect_versions(effect_id, version_number DESC);

-- 3. dynamic_effect_relations: One-to-Many and Many-to-Many relations
CREATE TABLE IF NOT EXISTS dynamic_effect_relations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  effect_id UUID NOT NULL REFERENCES dynamic_effects(id) ON DELETE CASCADE,
  target_type VARCHAR(40) NOT NULL CHECK (target_type IN (
    'level', 'badge', 'reward', 'room', 'membership', 'occasion', 'bundle', 'user_group'
  )),
  target_id VARCHAR(150) NOT NULL,
  relation_cardinality VARCHAR(20) NOT NULL DEFAULT 'many_to_many' CHECK (relation_cardinality IN (
    'one_to_many', 'many_to_many'
  )),
  relation_role VARCHAR(40) NOT NULL DEFAULT 'reward' CHECK (relation_role IN (
    'unlock', 'reward', 'exclusive', 'featured', 'discount', 'required', 'trigger'
  )),
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  duration_hours INTEGER,
  priority INTEGER NOT NULL DEFAULT 100,
  conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  valid_from TIMESTAMPTZ,
  valid_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (effect_id, target_type, target_id, relation_role)
);

CREATE INDEX IF NOT EXISTS idx_dynamic_effect_relations_target ON dynamic_effect_relations(target_type, target_id, is_active);

-- 4. dynamic_rules: Trigger, Conditions, Actions, Priority, Validity, Status
CREATE TABLE IF NOT EXISTS dynamic_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(100) UNIQUE NOT NULL,
  name VARCHAR(200) NOT NULL,
  description TEXT,
  trigger_event VARCHAR(80) NOT NULL,
  conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
  actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  priority INTEGER NOT NULL DEFAULT 100,
  valid_from TIMESTAMPTZ,
  valid_until TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'paused', 'archived')),
  max_executions_per_user INTEGER,
  cooldown_seconds INTEGER NOT NULL DEFAULT 0,
  execution_count BIGINT NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dynamic_rules_trigger_status ON dynamic_rules(trigger_event, status, priority DESC);
CREATE INDEX IF NOT EXISTS idx_dynamic_rules_validity ON dynamic_rules(valid_from, valid_until);

-- 5. user_dynamic_inventory: User owned/granted dynamic effects
CREATE TABLE IF NOT EXISTS user_dynamic_inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR(120) NOT NULL,
  effect_id UUID NOT NULL REFERENCES dynamic_effects(id) ON DELETE CASCADE,
  source_type VARCHAR(40) NOT NULL CHECK (source_type IN (
    'purchase', 'gift', 'rule_reward', 'level_up', 'admin_grant', 'occasion', 'membership', 'badge'
  )),
  source_rule_id UUID REFERENCES dynamic_rules(id) ON DELETE SET NULL,
  source_reference_id VARCHAR(150),
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  is_equipped BOOLEAN NOT NULL DEFAULT FALSE,
  equipped_slot VARCHAR(50),
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_dynamic_inventory_user ON user_dynamic_inventory(user_id, is_active, is_equipped);
CREATE INDEX IF NOT EXISTS idx_user_dynamic_inventory_effect ON user_dynamic_inventory(effect_id);

-- 6. effect_usage_stats: Daily aggregated analytics per effect
CREATE TABLE IF NOT EXISTS effect_usage_stats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  effect_id UUID NOT NULL REFERENCES dynamic_effects(id) ON DELETE CASCADE,
  stat_date DATE NOT NULL DEFAULT CURRENT_DATE,
  views_count BIGINT NOT NULL DEFAULT 0,
  purchases_count BIGINT NOT NULL DEFAULT 0,
  gifts_sent_count BIGINT NOT NULL DEFAULT 0,
  equips_count BIGINT NOT NULL DEFAULT 0,
  triggers_count BIGINT NOT NULL DEFAULT 0,
  total_coins_spent BIGINT NOT NULL DEFAULT 0,
  total_diamonds_spent BIGINT NOT NULL DEFAULT 0,
  unique_users_count BIGINT NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (effect_id, stat_date)
);

CREATE INDEX IF NOT EXISTS idx_effect_usage_stats_date ON effect_usage_stats(stat_date DESC, effect_id);

-- 7. effect_idempotency_keys: Atomic transactions and deduplication
CREATE TABLE IF NOT EXISTS effect_idempotency_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key VARCHAR(200) UNIQUE NOT NULL,
  operation_type VARCHAR(60) NOT NULL,
  user_id VARCHAR(120),
  effect_id UUID REFERENCES dynamic_effects(id) ON DELETE SET NULL,
  rule_id UUID REFERENCES dynamic_rules(id) ON DELETE SET NULL,
  request_hash VARCHAR(128),
  status VARCHAR(20) NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'completed', 'failed')),
  response_payload JSONB,
  error_message TEXT,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_effect_idempotency_expires ON effect_idempotency_keys(expires_at);

-- 8. IDrive e2 storage metadata columns (idempotent forward addition, safe with 001-004)
ALTER TABLE dynamic_effects ADD COLUMN IF NOT EXISTS storage_key TEXT;
ALTER TABLE dynamic_effects ADD COLUMN IF NOT EXISTS storage_bucket VARCHAR(120);
ALTER TABLE dynamic_effects ADD COLUMN IF NOT EXISTS cdn_url TEXT;
CREATE INDEX IF NOT EXISTS idx_dynamic_effects_storage_key ON dynamic_effects (storage_key) WHERE storage_key IS NOT NULL;

-- ============================================================================
-- ROLLBACK / DOWN (Safe standalone rollback for Migration 005 only)
-- Does NOT touch or affect any tables or objects from migrations 001-004.
-- Execute inside a transaction when rolling back migration 005:
--
-- BEGIN;
-- DROP INDEX IF EXISTS idx_dynamic_effects_storage_key;
-- DROP INDEX IF EXISTS idx_effect_idempotency_user;
-- DROP INDEX IF EXISTS idx_effect_idempotency_expires;
-- DROP TABLE IF EXISTS effect_idempotency_keys CASCADE;
-- DROP INDEX IF EXISTS idx_effect_usage_stats_date;
-- DROP TABLE IF EXISTS effect_usage_stats CASCADE;
-- DROP INDEX IF EXISTS idx_user_dynamic_inv_expires;
-- DROP INDEX IF EXISTS idx_user_dynamic_inv_active;
-- DROP INDEX IF EXISTS idx_user_dynamic_inv_user;
-- DROP TABLE IF EXISTS user_dynamic_inventory CASCADE;
-- DROP INDEX IF EXISTS idx_dynamic_rules_active_priority;
-- DROP INDEX IF EXISTS idx_dynamic_rules_trigger;
-- DROP TABLE IF EXISTS dynamic_rules CASCADE;
-- DROP TABLE IF EXISTS dynamic_effect_relations CASCADE;
-- DROP TABLE IF EXISTS dynamic_effect_versions CASCADE;
-- DROP INDEX IF EXISTS idx_dynamic_effects_category_active;
-- DROP INDEX IF EXISTS idx_dynamic_effects_code;
-- DROP TABLE IF EXISTS dynamic_effects CASCADE;
-- COMMIT;
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_effect_idempotency_user ON effect_idempotency_keys(user_id, operation_type);
